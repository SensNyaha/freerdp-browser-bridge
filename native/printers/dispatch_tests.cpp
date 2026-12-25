#include "dispatch.hpp"
#include <catch2/catch_test_macros.hpp>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>
#include <vector>

namespace {
namespace p = bridge::printers;
namespace r = p::rdpdr;
using namespace std::chrono_literals;
auto policy() {
  auto config = std::make_unique<bridge::ipc::printers::Selection>();
  config->count = 2;config->max_active_jobs = 16;
  config->max_job_bytes = 65536;config->max_total_bytes = 131072;
  for (std::size_t i = 0; i < config->count; ++i) {
    auto &item = config->printers[i];item.name.assign(i ? "B" : "A");
    item.queue.assign(i ? "Owned B" : "Owned A");item.driver.assign("Generic");
  }
  return config;
}
struct Fake final : p::Backend {
  std::atomic<unsigned> opens{0}, writes{0}, finishes{0}, aborts{0}, stops{0}, wakes{0};
  std::atomic<bool> blocked{false}, entered{false};
  std::atomic<bool> block_write{false}, block_finish{false}, hold_wake{false}, wake_entered{false};
  std::atomic<bool> hold_stop{false}, stop_entered{false};
  mutable std::atomic<unsigned> resource_samples{0};
  mutable std::atomic<bool> block_resource{false}, resource_entered{false};
  mutable std::mutex resource_mutex;
  mutable std::condition_variable resource_changed;
  mutable std::thread::id resource_thread{};
  bool retain = false;
  std::mutex mutex;
  std::condition_variable changed;
  static void stop(void *raw) noexcept {
    auto &self = *static_cast<Fake *>(raw);++self.stops;self.stop_entered = true;
    { std::unique_lock lock(self.mutex);self.changed.wait(lock, [&] { return !self.hold_stop.load(); }); }
    self.release();
  }
  static void wake(void *raw) noexcept {
    auto &self = *static_cast<Fake *>(raw);++self.wakes;self.wake_entered = true;
    std::unique_lock lock(self.mutex);self.changed.wait(lock, [&] { return !self.hold_wake.load(); });
  }
  void release() noexcept {
    { std::lock_guard lock(mutex);blocked = false;block_write = false;block_finish = false; }
    changed.notify_one();
  }
  p::OpenResult open(const bridge::ipc::printers::Descriptor &) noexcept override {
    ++opens;entered = true;
    std::unique_lock lock(mutex);changed.wait(lock, [&] { return !blocked.load(); });
    return {p::Outcome::ok, opens.load()};
  }
  p::WriteResult write(std::uint64_t, bridge::compat::span<const std::uint8_t> body) noexcept override {
    ++writes;entered = true;
    std::unique_lock lock(mutex);changed.wait(lock, [&] { return !block_write.load(); });
    return retain && stops ? p::WriteResult{p::Outcome::uncertain, 0} : p::WriteResult{p::Outcome::ok, body.size()};
  }
  p::Outcome finish(std::uint64_t) noexcept override {
    ++finishes;entered = true;
    std::unique_lock lock(mutex);changed.wait(lock, [&] { return !block_finish.load(); });
    return retain && stops ? p::Outcome::uncertain : p::Outcome::ok;
  }
  p::Outcome abort(std::uint64_t) noexcept override { ++aborts;return retain ? p::Outcome::uncertain : p::Outcome::ok; }
  p::BackendResourceSnapshot resource_snapshot() const noexcept override {
    ++resource_samples;resource_entered = true;
    std::unique_lock lock(resource_mutex);
    resource_changed.wait(lock, [&] { return !block_resource.load(); });
    resource_thread = std::this_thread::get_id();
    p::BackendResourceSnapshot result;
    result.retained = 2;result.uncertain_jobs = 1;result.helper_pid = 4242;
    result.helper_working_set_bytes = 65536;result.helper_cpu_micros = 123456;
    result.supported = true;result.resource_sample_valid = true;result.started = true;
    return result;
  }
  r::Signal stopper() noexcept { return {stop, this}; }
  r::Signal waker() noexcept { return {wake, this}; }
};
template<class Predicate> bool wait(const Predicate &ready) {
  const auto deadline = std::chrono::steady_clock::now() + 2s;
  while (!ready()) {
    if (std::chrono::steady_clock::now() >= deadline) return false;
    std::this_thread::sleep_for(1ms);
  }
  return true;
}
struct Harness {
  std::unique_ptr<bridge::ipc::printers::Selection> config = policy();
  Fake backend;
  r::Dispatch dispatch{*config, backend, backend.stopper(), backend.waker()};
  std::array<std::uint8_t, 32> create{};
  ~Harness() {
    { std::lock_guard lock(backend.mutex);backend.hold_wake = false; }
    backend.changed.notify_all();
    dispatch.request_stop();
    if (!dispatch.join(3000)) std::terminate();
    while (dispatch.poll()) {}
  }
  r::Request request(std::uintptr_t token = 1, std::uint16_t printer = 0) {
    return {token, printer, 0, 0, 0, create};
  }
  std::optional<r::Completion> completion() {
    std::optional<r::Completion> result;
    if (!wait([&] { result = dispatch.poll();return result.has_value(); })) return {};
    return result;
  }
};
}
TEST_CASE("Print dispatch admits without waiting for blocked IO and counts all 16 owned requests") {
  Harness h;h.backend.blocked = true;
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);
  REQUIRE(wait([&] { return h.backend.entered.load(); }));
  for (std::uintptr_t i = 2; i <= 16; ++i) REQUIRE(h.dispatch.submit(h.request(i)) == r::Admission::accepted);
  REQUIRE(h.dispatch.submit(h.request(17)) == r::Admission::full);
  REQUIRE(h.dispatch.snapshot().pending == 16);
  REQUIRE(h.backend.opens == 1);
  REQUIRE_FALSE(h.dispatch.poll());
  // Owner services work while the fake spooler is deliberately blocked.
  unsigned serviced = 0;
  for (; serviced < 20; ++serviced) REQUIRE(h.dispatch.snapshot().pending == 16);
  REQUIRE(serviced == 20);
  REQUIRE_FALSE(h.dispatch.join(0)); // Stop is mandatory before join.
  h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
  REQUIRE(h.backend.stops == 1);REQUIRE(h.backend.opens == 1);REQUIRE(h.backend.aborts == 1);
  for (std::uintptr_t i = 1; i <= 16; ++i) {
    auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->owner == i);
    REQUIRE(result->discard);
    REQUIRE(result->reply.status == (i == 1 ? r::NtStatus::success : r::NtStatus::device_not_ready));
  }
  REQUIRE_FALSE(h.dispatch.poll());REQUIRE(h.dispatch.snapshot().pending == 0);
  REQUIRE(h.dispatch.snapshot().jobs.closed);REQUIRE(h.dispatch.snapshot().jobs.active_jobs == 0);
  h.dispatch.request_stop();REQUIRE(h.backend.stops == 1);
}
TEST_CASE("Undrained print completions keep capacity and owner identities before OS admission") {
  Harness h;
  for (std::uintptr_t i = 1; i <= 16; ++i) REQUIRE(h.dispatch.submit(h.request(i, static_cast<std::uint16_t>(i % 2))) == r::Admission::accepted);
  REQUIRE(wait([&] { return h.backend.wakes >= 16; }));
  REQUIRE(h.dispatch.snapshot().pending == 16);
  REQUIRE(h.dispatch.submit(h.request(1)) == r::Admission::invalid);
  REQUIRE(h.dispatch.submit(h.request(17)) == r::Admission::full);
  auto first = h.dispatch.poll();REQUIRE(first);REQUIRE(first->owner == 1);
  REQUIRE(h.dispatch.submit(h.request(17)) == r::Admission::accepted);
  h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
  for (std::uintptr_t i = 2; i <= 17; ++i) {
    auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->owner == i);
  }
  REQUIRE(h.backend.finishes == 0);REQUIRE(h.backend.aborts == 16);
}
TEST_CASE("Print dispatch rejects foreign producers and invalid bounds before backend mutation") {
  Harness h;
  REQUIRE(h.dispatch.submit(h.request(0)) == r::Admission::invalid);
  REQUIRE(h.dispatch.submit(h.request(1, 2)) == r::Admission::invalid);
  const std::vector<std::uint8_t> oversized(r::maximum_request_bytes + 1);
  auto request = h.request();request.body = oversized;
  REQUIRE(h.dispatch.submit(request) == r::Admission::invalid);
  r::Admission foreign = r::Admission::accepted;bool joined = true;
  std::thread producer([&] { foreign = h.dispatch.submit(h.request());joined = h.dispatch.join(0); });producer.join();
  REQUIRE(foreign == r::Admission::invalid);REQUIRE_FALSE(joined);
  REQUIRE(h.backend.opens == 0);REQUIRE(h.dispatch.snapshot().pending == 0);
  h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::closed);
}
TEST_CASE("Malformed printer work retires queued admission and joins uncertain ownership") {
  Harness h;h.backend.retain = true;
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);
  auto created = h.completion();REQUIRE(created);REQUIRE(created->reply.status == r::NtStatus::success);
  REQUIRE_FALSE(created->discard);
  auto malformed = h.request(2);malformed.body = {};
  REQUIRE(h.dispatch.submit(malformed) == r::Admission::accepted);
  REQUIRE(wait([&] { return h.dispatch.snapshot().stopping; }));
  REQUIRE(h.dispatch.join(3000));auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->reply.malformed);
  REQUIRE(h.dispatch.snapshot().failed);REQUIRE(h.dispatch.snapshot().joined);
  REQUIRE(h.dispatch.snapshot().jobs.uncertain_jobs == 1);
  REQUIRE(h.dispatch.snapshot().jobs.active_jobs == 1);
  REQUIRE(h.backend.stops == 1);REQUIRE(h.backend.aborts == 1);REQUIRE(h.backend.finishes == 0);
  REQUIRE(h.dispatch.submit(h.request(3)) == r::Admission::closed);
}
TEST_CASE("Print dispatch preserves borrowed WRITE bodies and truthful correlated CLOSE replies") {
  Harness h;
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);
  auto opened = h.completion();REQUIRE(opened);REQUIRE_FALSE(opened->discard);
  REQUIRE(opened->reply.size == 4);REQUIRE(opened->reply.bytes[0] == 1);
  std::array<std::uint8_t, 39> body{};body.fill(0x7d);body[0] = 7;body[1] = body[2] = body[3] = 0;
  auto write = h.request(2);write.major = 4;write.file = 1;write.body = body;
  REQUIRE(h.dispatch.submit(write) == r::Admission::accepted);
  auto written = h.completion();REQUIRE(written);REQUIRE(written->owner == 2);
  REQUIRE(written->reply.status == r::NtStatus::success);REQUIRE(written->reply.bytes[0] == 7);
  REQUIRE(body.back() == 0x7d);REQUIRE(h.backend.writes == 1);
  auto close = h.request(3);close.major = 2;close.file = 1;
  REQUIRE(h.dispatch.submit(close) == r::Admission::accepted);
  auto closed = h.completion();REQUIRE(closed);REQUIRE(closed->owner == 3);
  REQUIRE(closed->reply.status == r::NtStatus::success);REQUIRE(h.backend.finishes == 1);
  REQUIRE(h.dispatch.snapshot().jobs.charged_bytes == 7);
  REQUIRE(h.dispatch.snapshot().jobs.active_jobs == 0);
}
TEST_CASE("Stopping active print WRITE and CLOSE retains unknown ownership and skips queued OS IO") {
  for (const bool closing : {false, true}) {
    Harness h;h.backend.retain = true;
    REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);REQUIRE(h.completion());
    h.backend.entered = false;h.backend.block_write = !closing;h.backend.block_finish = closing;
    std::array<std::uint8_t, 33> body{};body[0] = 1;
    auto operation = h.request(2);operation.major = closing ? 2U : 4U;operation.file = 1;
    if (!closing) operation.body = body;
    REQUIRE(h.dispatch.submit(operation) == r::Admission::accepted);
    REQUIRE(wait([&] { return h.backend.entered.load(); }));
    REQUIRE(h.dispatch.submit(h.request(3, 1)) == r::Admission::accepted);
    h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
    auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->owner == 2);REQUIRE(result->discard);
    REQUIRE(result->reply.status == r::NtStatus::io_device_error);
    result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->owner == 3);REQUIRE(result->discard);
    REQUIRE(result->reply.status == r::NtStatus::device_not_ready);
    REQUIRE(h.backend.opens == 1);REQUIRE(h.backend.aborts == 1);
    REQUIRE(h.dispatch.snapshot().jobs.active_jobs == 1);
    REQUIRE(h.dispatch.snapshot().jobs.uncertain_jobs == 1);
  }
}
TEST_CASE("Print thread join timeout retains callback lifetime until actual native termination") {
  Harness h;h.backend.hold_wake = true;
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);
  REQUIRE(wait([&] { return h.backend.wake_entered.load(); }));
  h.dispatch.request_stop();REQUIRE_FALSE(h.dispatch.join(5));
  REQUIRE_FALSE(h.dispatch.snapshot().joined);REQUIRE(h.dispatch.snapshot().pending == 1);
  { std::lock_guard lock(h.backend.mutex);h.backend.hold_wake = false; }
  h.backend.changed.notify_all();REQUIRE(h.dispatch.join(3000));
  auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->discard);
  REQUIRE(h.dispatch.snapshot().joined);REQUIRE(h.backend.aborts == 1);
  REQUIRE_FALSE(h.dispatch.join(15001));
}
TEST_CASE("Print dispatch stops before first request without opening a native job") {
  Harness h;h.dispatch.request_stop();h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
  REQUIRE(h.backend.stops == 1);REQUIRE(h.backend.opens == 0);REQUIRE(h.backend.aborts == 0);
  REQUIRE(h.dispatch.snapshot().jobs.closed);REQUIRE(h.dispatch.snapshot().pending == 0);
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::closed);REQUIRE_FALSE(h.dispatch.poll());
}
TEST_CASE("Print backend resource samples are coalesced, scalar-only and run on the backend owner") {
  Harness h;h.backend.block_resource = true;
  REQUIRE(h.dispatch.request_resource_snapshot());
  REQUIRE(wait([&] { return h.backend.resource_entered.load(); }));
  for (unsigned i = 0; i < 32; ++i) REQUIRE(h.dispatch.request_resource_snapshot());
  {
    std::lock_guard lock(h.backend.resource_mutex);h.backend.block_resource = false;
  }
  h.backend.resource_changed.notify_all();
  REQUIRE(wait([&] { return h.dispatch.snapshot().backend_resource_sequence == 2; }));
  const auto snapshot = h.dispatch.snapshot();
  REQUIRE(h.backend.resource_samples == 2);
  REQUIRE(snapshot.backend_resource_sequence == 2);
  REQUIRE(snapshot.backend_resources.supported);
  REQUIRE(snapshot.backend_resources.resource_sample_valid);
  REQUIRE(snapshot.backend_resources.helper_pid == 4242);
  REQUIRE(snapshot.backend_resources.helper_working_set_bytes == 65536);
  REQUIRE(snapshot.backend_resources.helper_cpu_micros == 123456);
  REQUIRE(snapshot.backend_resources.retained == 2);
  REQUIRE(snapshot.backend_resources.uncertain_jobs == 1);
  {
    std::lock_guard lock(h.backend.resource_mutex);
    REQUIRE(h.backend.resource_thread != std::this_thread::get_id());
  }
  h.dispatch.request_stop();REQUIRE(h.dispatch.join(3000));
  REQUIRE_FALSE(h.dispatch.request_resource_snapshot());
}
TEST_CASE("Print cleanup waits for the stop callback to establish its shared backend budget") {
  Harness h;h.backend.blocked = true;h.backend.hold_stop = true;
  REQUIRE(h.dispatch.submit(h.request()) == r::Admission::accepted);
  REQUIRE(wait([&] { return h.backend.entered.load(); }));
  std::thread stopping([&] { h.dispatch.request_stop(); });
  // Collect evidence without throwing while this test owns a joinable caller.
  const bool stop_entered = wait([&] { return h.backend.stop_entered.load(); });
  h.backend.release(); // Active IO finishes before the deliberately held stop callback.
  const bool completed = wait([&] { return h.backend.wakes.load() != 0; });
  const bool joined_early = h.dispatch.join(20);
  const auto early_aborts = h.backend.aborts.load();
  { std::lock_guard lock(h.backend.mutex);h.backend.hold_stop = false; }
  h.backend.changed.notify_all();stopping.join();
  REQUIRE(stop_entered);REQUIRE(completed);REQUIRE_FALSE(joined_early);REQUIRE(early_aborts == 0);
  REQUIRE(h.dispatch.join(3000));REQUIRE(h.backend.aborts == 1);
  auto result = h.dispatch.poll();REQUIRE(result);REQUIRE(result->discard);
}
