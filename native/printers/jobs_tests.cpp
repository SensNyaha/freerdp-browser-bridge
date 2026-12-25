#include "jobs.hpp"
#include <catch2/catch_test_macros.hpp>
#include <limits>
#include <memory>
#include <string>

namespace {
namespace p = bridge::printers;
namespace wire = bridge::ipc::printers;
std::unique_ptr<wire::Selection> selection() {
  auto value = std::make_unique<wire::Selection>();
  value->count = 2;value->max_active_jobs = 2;
  value->max_job_bytes = 8;value->max_total_bytes = 12;
  for (std::size_t i = 0; i < value->count; ++i) {
    auto &printer = value->printers[i];
    printer.name.assign(i == 0 ? "Alpha" : "Beta");
    printer.queue.assign(i == 0 ? "Owned A" : "Owned B");
    printer.driver.assign("Generic");
  }
  return value;
}
// A synchronous fake backend: these tests perform no printer, OS or RDP IO.
struct Fake final : p::Backend {
  p::Outcome opening = p::Outcome::ok, writing = p::Outcome::ok;
  p::Outcome finishing = p::Outcome::ok, aborting = p::Outcome::ok;
  std::uint64_t next = 100, forced_token = 0;
  bool force_token = false, force_written = false;
  std::size_t written = 0, opens = 0, writes = 0, finishes = 0, aborts = 0;
  std::size_t observed_active = 0;
  std::uint64_t observed_charged = 0;
  bool probe_reentry = false;
  p::Status reentry = p::Status::ok, shutdown_reentry = p::Status::ok;
  p::Jobs *owner = nullptr;
  std::array<char, 65> observed_alias{};
  p::OpenResult open(const wire::Descriptor &printer) noexcept override {
    ++opens;
    if (owner) observed_active = owner->snapshot().active_jobs;
    if (owner && probe_reentry) {
      reentry = owner->open(0).status;
      shutdown_reentry = owner->shutdown().status;
    }
    const auto name = printer.name.view();
    observed_alias.fill(0);
    std::copy(name.begin(), name.end(), observed_alias.begin());
    return {opening, force_token ? forced_token : opening == p::Outcome::failed ? 0 : next++};
  }
  p::WriteResult write(std::uint64_t, bridge::compat::span<const std::uint8_t> bytes) noexcept override {
    ++writes;
    if (owner) observed_charged = owner->snapshot().charged_bytes;
    return {writing, force_written ? written : bytes.size()};
  }
  p::Outcome finish(std::uint64_t) noexcept override { ++finishes;return finishing; }
  p::Outcome abort(std::uint64_t) noexcept override { ++aborts;return aborting; }
};
const std::array<std::uint8_t, 4> four{1, 2, 3, 4};
}

TEST_CASE("Host printer jobs reserve bounded slots before backend open and own selection", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);backend.owner = &jobs;
  policy->printers[0].name.assign("Changed");policy->max_active_jobs = 16;
  const auto first = jobs.open(0), second = jobs.open(1);
  REQUIRE(first.status == p::Status::ok);REQUIRE(second.status == p::Status::ok);
  REQUIRE(first.id != second.id);REQUIRE(backend.observed_active == 2);
  REQUIRE(jobs.snapshot().active_jobs == 2);
  REQUIRE(jobs.open(0).status == p::Status::busy);REQUIRE(backend.opens == 2);
  REQUIRE(jobs.open(2).status == p::Status::invalid);REQUIRE(backend.opens == 2);
  REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
  REQUIRE(jobs.finish(1, second.id).status == p::Status::ok);
  const auto fresh = jobs.open(0);
  REQUIRE(fresh.id > second.id);
  REQUIRE(std::string_view(backend.observed_alias.data()) == "Alpha");
  REQUIRE(jobs.finish(0, first.id).status == p::Status::invalid);
  REQUIRE(jobs.cancel(1, fresh.id).status == p::Status::invalid);
  REQUIRE(jobs.cancel(0, fresh.id).status == p::Status::ok);
}

TEST_CASE("Host printer jobs charge shared session bytes before write and retain cumulative charges", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);backend.owner = &jobs;
  const auto a = jobs.open(0), b = jobs.open(1);
  REQUIRE(jobs.write(0, a.id, four).status == p::Status::ok);
  REQUIRE(backend.observed_charged == 4);
  REQUIRE(jobs.write(1, b.id, four).status == p::Status::ok);
  REQUIRE(jobs.finish(0, a.id).status == p::Status::ok);
  REQUIRE(jobs.snapshot().charged_bytes == 8);
  REQUIRE(jobs.write(1, b.id, four).status == p::Status::ok);
  REQUIRE(backend.observed_charged == 12);
  REQUIRE(jobs.finish(1, b.id).status == p::Status::ok);
  const auto c = jobs.open(0);
  REQUIRE(jobs.write(0, c.id, four).status == p::Status::quota);
  REQUIRE(backend.writes == 3);
  REQUIRE(jobs.finish(0, c.id).status == p::Status::io);
  REQUIRE(backend.finishes == 2);REQUIRE(backend.aborts == 1);
  REQUIRE(jobs.snapshot().active_jobs == 0);
}

TEST_CASE("Host printer job quota refusal cannot commit truncated output", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  const auto job = jobs.open(0);
  REQUIRE(jobs.write(1, job.id, four).status == p::Status::invalid);
  REQUIRE(jobs.write(0, 0, four).status == p::Status::invalid);
  REQUIRE(jobs.write(1, job.id, {}).status == p::Status::invalid);
  REQUIRE(jobs.write(0, 0, {}).status == p::Status::invalid);
  REQUIRE(jobs.write(0, job.id, {}).status == p::Status::ok);
  REQUIRE(backend.writes == 0);REQUIRE(jobs.snapshot().charged_bytes == 0);
  REQUIRE(jobs.write(0, job.id, four).status == p::Status::ok);
  REQUIRE(jobs.write(0, job.id, four).status == p::Status::ok);
  REQUIRE(jobs.write(0, job.id, {}).status == p::Status::ok); // No bytes need admission at the exact quota.
  REQUIRE(jobs.write(0, job.id, four).status == p::Status::quota);
  REQUIRE(jobs.write(0, job.id, four).status == p::Status::io);
  REQUIRE(jobs.write(0, job.id, {}).status == p::Status::io);
  REQUIRE(jobs.finish(0, job.id).status == p::Status::io);
  REQUIRE(backend.writes == 2);REQUIRE(backend.finishes == 0);REQUIRE(backend.aborts == 1);
  REQUIRE(jobs.snapshot().charged_bytes == 8);
}

TEST_CASE("Host printer open failures distinguish no resource from uncertain retained ownership", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  backend.opening = p::Outcome::failed;
  REQUIRE(jobs.open(0).status == p::Status::io);
  REQUIRE(jobs.snapshot().active_jobs == 0);
  backend.opening = p::Outcome::uncertain;
  const auto uncertain = jobs.open(0);
  REQUIRE(uncertain.status == p::Status::uncertain);REQUIRE(uncertain.id != 0);
  REQUIRE(jobs.snapshot().uncertain_jobs == 1);
  REQUIRE(jobs.write(0, uncertain.id, four).status == p::Status::uncertain);
  backend.aborting = p::Outcome::failed;
  REQUIRE(jobs.cancel(0, uncertain.id).status == p::Status::uncertain);
  REQUIRE(jobs.snapshot().active_jobs == 1);
  backend.aborting = p::Outcome::ok;
  REQUIRE(jobs.cancel(0, uncertain.id).status == p::Status::ok);
  REQUIRE(jobs.snapshot().active_jobs == 0);
}

TEST_CASE("Host printer partial or failed writes never become successful commits", "[host-printer-jobs][fake-backend]") {
  for (const auto outcome : {p::Outcome::ok, p::Outcome::failed, p::Outcome::uncertain}) {
    auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
    backend.writing = outcome;backend.force_written = true;backend.written = 2;
    const auto job = jobs.open(0);
    const auto result = jobs.write(0, job.id, four);
    REQUIRE(result.status == (outcome == p::Outcome::uncertain ? p::Status::uncertain : p::Status::io));
    REQUIRE(result.accepted_bytes == 2);REQUIRE(jobs.snapshot().charged_bytes == 4);
    REQUIRE(jobs.finish(0, job.id).status == (outcome == p::Outcome::uncertain ? p::Status::uncertain : p::Status::io));
    REQUIRE(backend.finishes == 0);
  }
}

TEST_CASE("Host printer commit failures preserve failure and join only confirmed abort", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  backend.finishing = p::Outcome::failed;
  const auto failed = jobs.open(0);
  REQUIRE(jobs.finish(0, failed.id).status == p::Status::io);
  REQUIRE(backend.aborts == 1);REQUIRE(jobs.snapshot().active_jobs == 0);
  backend.finishing = p::Outcome::uncertain;
  const auto uncertain = jobs.open(1);
  REQUIRE(jobs.finish(1, uncertain.id).status == p::Status::uncertain);
  REQUIRE(jobs.finish(1, uncertain.id).status == p::Status::uncertain);
  REQUIRE(backend.finishes == 2);REQUIRE(backend.aborts == 1);
  REQUIRE(jobs.snapshot().active_jobs == 1);
  REQUIRE(jobs.cancel(1, uncertain.id).status == p::Status::ok);
}

TEST_CASE("Host printer impossible backend results retire admission without recycling uncertain ownership", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  backend.force_token = true;backend.forced_token = 0;
  const auto unknown = jobs.open(0);
  REQUIRE(unknown.status == p::Status::uncertain);
  REQUIRE(jobs.snapshot().retired);REQUIRE(jobs.snapshot().active_jobs == 1);
  REQUIRE(jobs.open(1).status == p::Status::unavailable);
  REQUIRE(jobs.cancel(0, unknown.id).status == p::Status::uncertain);
  REQUIRE(backend.aborts == 0);
  REQUIRE(jobs.shutdown().retained_jobs == 1);
}

TEST_CASE("Host printer duplicate backend tokens cannot abort a different live job", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  backend.force_token = true;backend.forced_token = 123;
  const auto first = jobs.open(0), duplicate = jobs.open(1);
  REQUIRE(first.status == p::Status::ok);REQUIRE(duplicate.status == p::Status::uncertain);
  REQUIRE(jobs.cancel(1, duplicate.id).status == p::Status::uncertain);
  REQUIRE(backend.aborts == 0);
  REQUIRE(jobs.cancel(0, first.id).status == p::Status::ok);
  REQUIRE(backend.aborts == 1);REQUIRE(jobs.snapshot().active_jobs == 1);
}

TEST_CASE("Host printer shutdown is bounded idempotent and retains unresolved native ownership", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;
  {
    p::Jobs jobs(*policy, backend);
    const auto a = jobs.open(0), b = jobs.open(1);
    backend.aborting = p::Outcome::uncertain;
    const auto stopped = jobs.shutdown();
    REQUIRE(stopped.status == p::Status::uncertain);REQUIRE(stopped.retained_jobs == 2);
    REQUIRE(backend.aborts == 2);
    REQUIRE(jobs.shutdown().retained_jobs == 2);REQUIRE(backend.aborts == 2);
    REQUIRE(jobs.open(0).status == p::Status::closed);
    REQUIRE(jobs.write(0, a.id, four).status == p::Status::closed);
    REQUIRE(jobs.finish(1, b.id).status == p::Status::closed);
    REQUIRE(jobs.cancel(0, a.id).status == p::Status::closed);
  }
  REQUIRE(backend.aborts == 2);
}

TEST_CASE("Host printer destruction cancels each remaining job once", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;
  { p::Jobs jobs(*policy, backend);REQUIRE(jobs.open(0).status == p::Status::ok);REQUIRE(jobs.open(1).status == p::Status::ok); }
  REQUIRE(backend.aborts == 2);REQUIRE(backend.finishes == 0);
}

TEST_CASE("Host printer job IDs refuse exhaustion and never wrap", "[host-printer-jobs][fake-backend]") {
  std::uint64_t sequence = std::numeric_limits<std::uint32_t>::max();
  REQUIRE(p::detail::next_job_id(sequence) == std::numeric_limits<std::uint32_t>::max());
  REQUIRE(p::detail::next_job_id(sequence) == 0);
  REQUIRE(p::detail::next_job_id(sequence) == 0);
  REQUIRE(sequence == std::uint64_t{std::numeric_limits<std::uint32_t>::max()} + 1);
  sequence = 0;REQUIRE(p::detail::next_job_id(sequence) == 0);
}

TEST_CASE("Host printer admission validates policy before backend IO and protects reentry", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;
  policy->max_active_jobs = 17;
  REQUIRE_THROWS_AS(p::Jobs(*policy, backend), bridge::ipc::ProtocolError);
  REQUIRE(backend.opens == 0);
  policy->max_active_jobs = 2;
  p::Jobs jobs(*policy, backend);backend.owner = &jobs;backend.probe_reentry = true;
  REQUIRE(jobs.open(0).status == p::Status::ok);
  REQUIRE(backend.reentry == p::Status::busy);REQUIRE(backend.shutdown_reentry == p::Status::busy);
  REQUIRE(backend.opens == 1);REQUIRE_FALSE(jobs.snapshot().closed);
  REQUIRE(jobs.shutdown().status == p::Status::ok);
  REQUIRE(jobs.snapshot().active_jobs == 0);
}

TEST_CASE("Host printer core bounds all sixteen active jobs and exact 64 KiB writes", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();policy->max_active_jobs = 16;
  policy->max_job_bytes = 131072;policy->max_total_bytes = 131072;
  Fake backend;p::Jobs jobs(*policy, backend);
  std::array<std::uint32_t, 16> ids{};
  for (auto &id : ids) { const auto opened = jobs.open(0);REQUIRE(opened.status == p::Status::ok);id = opened.id; }
  REQUIRE(jobs.open(0).status == p::Status::busy);REQUIRE(backend.opens == 16);
  std::vector<std::uint8_t> bytes(p::maximum_write_bytes + 1, 1);
  REQUIRE(jobs.write(0, ids[0], bytes).status == p::Status::invalid);REQUIRE(backend.writes == 0);
  bytes.pop_back();REQUIRE(jobs.write(0, ids[0], bytes).status == p::Status::ok);
  REQUIRE(jobs.write(0, ids[1], bytes).status == p::Status::ok);
  REQUIRE(jobs.snapshot().charged_bytes == 131072);
  REQUIRE(jobs.shutdown().status == p::Status::ok);REQUIRE(backend.aborts == 16);
}

TEST_CASE("Host printer session accounting admits exactly four GiB without 32-bit wrap", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();policy->max_job_bytes = wire::maximum_job_bytes;
  policy->max_total_bytes = wire::maximum_total_bytes;
  Fake backend;p::Jobs jobs(*policy, backend);
  std::vector<std::uint8_t> bytes(p::maximum_write_bytes, 1);
  bool all_accepted = true;
  for (unsigned job = 0; job < 4; ++job) {
    const auto opened = jobs.open(0);REQUIRE(opened.status == p::Status::ok);
    for (unsigned write = 0; write < 16384; ++write)
      all_accepted = (jobs.write(0, opened.id, bytes).status == p::Status::ok) && all_accepted;
    REQUIRE(jobs.finish(0, opened.id).status == p::Status::ok);
  }
  REQUIRE(all_accepted);REQUIRE(backend.writes == 65536);
  REQUIRE(jobs.snapshot().charged_bytes == 4294967296ULL);
  const auto extra = jobs.open(1);
  REQUIRE(jobs.write(1, extra.id, four).status == p::Status::quota);
  REQUIRE(backend.writes == 65536);REQUIRE(jobs.cancel(1, extra.id).status == p::Status::ok);
}

TEST_CASE("Host printer impossible write counts remain owned and retire new admission", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  backend.force_written = true;backend.written = 5;
  const auto job = jobs.open(0);
  REQUIRE(jobs.write(0, job.id, four).status == p::Status::uncertain);
  REQUIRE(jobs.snapshot().charged_bytes == 4);REQUIRE(jobs.snapshot().retired);
  REQUIRE(jobs.open(1).status == p::Status::unavailable);
  REQUIRE(jobs.finish(0, job.id).status == p::Status::uncertain);REQUIRE(backend.finishes == 0);
  REQUIRE(jobs.cancel(0, job.id).status == p::Status::ok);
}

TEST_CASE("Retired printer authority refuses existing writes and aborts instead of committing", "[host-printer-jobs][fake-backend]") {
  auto policy = selection();Fake backend;p::Jobs jobs(*policy, backend);
  const auto first = jobs.open(0), second = jobs.open(1);
  backend.force_written = true;backend.written = 5;
  REQUIRE(jobs.write(0, first.id, four).status == p::Status::uncertain);
  backend.force_written = false;
  REQUIRE(jobs.write(1, second.id, four).status == p::Status::unavailable);
  REQUIRE(backend.writes == 1);
  REQUIRE(jobs.finish(1, second.id).status == p::Status::io);
  REQUIRE(backend.finishes == 0);REQUIRE(backend.aborts == 1);
  REQUIRE(jobs.snapshot().charged_bytes == 4);
  REQUIRE(jobs.cancel(0, first.id).status == p::Status::ok);
  REQUIRE(jobs.snapshot().active_jobs == 0);
}
