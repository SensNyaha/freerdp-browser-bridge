#ifndef _WIN32
#ifndef _GNU_SOURCE
#define _GNU_SOURCE
#endif
#endif
#include "dispatch.hpp"
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <limits>
#include <mutex>
#include <stdexcept>
#include <thread>
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <process.h>
#else
#include <cerrno>
#include <pthread.h>
#endif

namespace bridge::printers::rdpdr {
namespace {
[[noreturn]] void unsafe_lifetime() noexcept { std::_Exit(205); }
// Native termination, rather than an about-to-exit flag, proves the join.
// Old glibc uses nonblocking tryjoin + a monotonic deadline, not realtime join.
class Thread {
  void (*call_)(void *) noexcept = nullptr;
  void *context_ = nullptr;
#ifdef _WIN32
  HANDLE thread_ = nullptr;
  static unsigned __stdcall enter(void *raw) noexcept {
    auto &self = *static_cast<Thread *>(raw);self.call_(self.context_);return 0;
  }
#else
  pthread_t thread_{};
  static void *enter(void *raw) noexcept {
    auto &self = *static_cast<Thread *>(raw);self.call_(self.context_);return nullptr;
  }
#endif
  bool active_ = false;
public:
  Thread() = default;
  Thread(const Thread &) = delete;
  Thread &operator=(const Thread &) = delete;
  ~Thread() { if (active_) unsafe_lifetime(); }
  void start(void (*call)(void *) noexcept, void *context) {
    call_ = call;context_ = context;
#ifdef _WIN32
    const auto raw = _beginthreadex(nullptr, 0, enter, this, 0, nullptr);
    if (!raw) throw std::runtime_error("Printer thread unavailable");
    thread_ = reinterpret_cast<HANDLE>(raw);
#else
    if (pthread_create(&thread_, nullptr, enter, this))
      throw std::runtime_error("Printer thread unavailable");
#endif
    active_ = true;
  }
  bool join(std::uint32_t timeout_ms) noexcept {
    if (!active_) return true;
#ifdef _WIN32
    if (WaitForSingleObject(thread_, timeout_ms) != WAIT_OBJECT_0) return false;
    if (!CloseHandle(thread_)) return false;
    thread_ = nullptr;
#else
    const auto end = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout_ms);
    for (;;) {
      const auto result = pthread_tryjoin_np(thread_, nullptr);
      if (!result) break;
      if (result != EBUSY || std::chrono::steady_clock::now() >= end) return false;
      std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
#endif
    active_ = false;return true;
  }
};
}
struct Dispatch::State {
  enum class Phase { empty, queued, active, complete };
  struct Slot { Phase phase = Phase::empty;std::uint64_t sequence = 0;Request request{};Reply reply{}; };
  Backend &backend_owner;
  Jobs jobs;
  const std::uint16_t count;
  const Signal stop, wake;
  const std::thread::id owner = std::this_thread::get_id();
  std::array<std::unique_ptr<Wire>, ipc::printers::maximum_devices> wires{};
  mutable std::mutex mutex;
  std::condition_variable changed;
  std::array<Slot, maximum_pending_requests> slots{};
  std::uint64_t next = 1;
  DispatchSnapshot published{};
  bool stop_ready = false, resource_sample_pending = false;
  std::uint64_t resource_sample_sequence = 0;
  Thread thread;
  State(const ipc::printers::Selection &selection, Backend &backend, Signal stopper, Signal waker)
      : backend_owner(backend), jobs(selection, backend), count(selection.count), stop(stopper), wake(waker) {
    if (!stop.call) throw std::invalid_argument("Printer stop signal required");
    for (std::uint16_t i = 0; i < count; ++i) wires[i] = std::make_unique<Wire>(jobs, i);
    thread.start(run, this); // No throwing construction follows thread creation.
  }
  ~State() {
    request_stop();
    if (!join(15000)) unsafe_lifetime();
    std::lock_guard lock(mutex);
    if (published.pending) unsafe_lifetime();
  }
  void notify() noexcept { if (wake.call) wake.call(wake.context); }
  std::size_t first(Phase phase) const noexcept {
    std::size_t found = slots.size();
    for (std::size_t i = 0; i < slots.size(); ++i)
      if (slots[i].phase == phase && (found == slots.size() || slots[i].sequence < slots[found].sequence)) found = i;
    return found;
  }
  void request_stop() noexcept {
    bool initial = false;
    {
      std::lock_guard lock(mutex);
      initial = !published.stopping;published.stopping = true;
    }
    if (initial) {
      stop.call(stop.context);
      std::lock_guard lock(mutex);stop_ready = true;
    }
    changed.notify_one();
  }
  bool join(std::uint32_t timeout_ms) noexcept {
    if (timeout_ms > 15000) return false;
    {
      std::lock_guard lock(mutex);
      if (published.joined) return true;
      if (!published.stopping || std::this_thread::get_id() != owner) return false;
    }
    if (!thread.join(timeout_ms)) return false;
    std::lock_guard lock(mutex);published.joined = true;return true;
  }
  static void run(void *raw) noexcept { static_cast<State *>(raw)->run(); }
  void run() noexcept {
    for (;;) {
      std::size_t index = slots.size();Request request;bool stopping = false, sample_resources = false;
      {
        std::unique_lock lock(mutex);
        changed.wait(lock, [&] {
          return published.stopping ? stop_ready : first(Phase::queued) != slots.size() || resource_sample_pending;
        });
        index = first(Phase::queued);stopping = published.stopping;
        if (resource_sample_pending && !stopping) {
          resource_sample_pending = false;sample_resources = true;
        } else if (index == slots.size()) {
          if (stopping) break;
          continue;
        } else {
          slots[index].phase = Phase::active;request = slots[index].request;
        }
      }
      if (sample_resources) {
        const auto resources = backend_owner.resource_snapshot();
        {
          std::lock_guard lock(mutex);
          published.backend_resources = resources;
          if (resource_sample_sequence != (std::numeric_limits<std::uint64_t>::max)())
            ++resource_sample_sequence;
          published.backend_resource_sequence = resource_sample_sequence;
        }
        notify();continue;
      }
      Reply reply;
      if (stopping) { reply.status = NtStatus::device_not_ready;reply.size = request.major == 4 ? 5 : 4; }
      else reply = wires[request.printer]->request(request.major, request.minor, request.file, request.body);
      const auto snapshot = jobs.snapshot();
      {
        std::lock_guard lock(mutex);
        slots[index].reply = reply;slots[index].phase = Phase::complete;published.jobs = snapshot;
        if (reply.malformed) published.failed = true;
      }
      if (reply.malformed) request_stop();
      notify();
    }
    for (auto &wire : wires) if (wire) wire->close();
    (void)jobs.shutdown();
    {
      std::lock_guard lock(mutex);published.jobs = jobs.snapshot();
    }
    notify();
  }
};
Dispatch::Dispatch(const ipc::printers::Selection &selection, Backend &backend, Signal stop, Signal wake)
    : state_(std::make_unique<State>(selection, backend, stop, wake)) {}
Dispatch::~Dispatch() = default;
Admission Dispatch::submit(Request request) noexcept {
  auto &self = *state_;
  if (std::this_thread::get_id() != self.owner || !request.owner || request.printer >= self.count ||
      request.body.size() > maximum_request_bytes || (!request.body.empty() && !request.body.data())) return Admission::invalid;
  {
    std::lock_guard lock(self.mutex);
    if (self.published.stopping || !self.next) return Admission::closed;
    for (const auto &slot : self.slots)
      if (slot.phase != State::Phase::empty && slot.request.owner == request.owner) return Admission::invalid;
    const auto index = self.first(State::Phase::empty);
    if (index == self.slots.size()) return Admission::full;
    auto &slot = self.slots[index];slot.request = request;slot.phase = State::Phase::queued;
    slot.sequence = self.next;
    self.next = self.next == std::numeric_limits<std::uint64_t>::max() ? 0 : self.next + 1;
    ++self.published.pending;
  }
  self.changed.notify_one();return Admission::accepted;
}
std::optional<Completion> Dispatch::poll() noexcept {
  auto &self = *state_;std::lock_guard lock(self.mutex);
  if (std::this_thread::get_id() != self.owner && !self.published.joined) return {};
  const auto index = self.first(State::Phase::complete);
  if (index == self.slots.size()) return {};
  const Completion result{self.slots[index].request.owner, self.slots[index].reply,
                          self.published.stopping || self.slots[index].reply.malformed};
  self.slots[index] = {};--self.published.pending;return result;
}
bool Dispatch::request_resource_snapshot() noexcept {
  auto &self = *state_;
  {
    std::lock_guard lock(self.mutex);
    if (self.published.stopping || self.published.joined) return false;
    self.resource_sample_pending = true;
  }
  self.changed.notify_one();return true;
}
void Dispatch::request_stop() noexcept { state_->request_stop(); }
bool Dispatch::join(std::uint32_t timeout_ms) noexcept { return state_->join(timeout_ms); }
DispatchSnapshot Dispatch::snapshot() const noexcept {
  std::lock_guard lock(state_->mutex);return state_->published;
}
}
