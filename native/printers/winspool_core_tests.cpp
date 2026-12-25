#include "winspool_core.hpp"
#include <catch2/catch_test_macros.hpp>
#include <memory>
#include <string>

namespace {
namespace p = bridge::printers;
namespace s = p::spool;
constexpr std::string_view document = "freerdp-bridge-0123456789abcdef0123456789abcdef";
const std::array<std::uint8_t, 4> bytes{1, 2, 3, 4};
bridge::ipc::printers::Descriptor descriptor() {
  bridge::ipc::printers::Descriptor result;result.name.assign("Owned");result.queue.assign("Owned queue");result.driver.assign("Generic");return result;
}
// Native state controls only. No Windows API, real spooler, printer or RDP.
struct Fake final : s::Api {
  s::Core *owner = nullptr;
  s::Handle sequence = 1, forced_handle = 0;
  bool open_ok = true, force_handle = false, spool_ok = true, start_ok = true, page_ok = true;
  bool write_ok = true, force_bytes = false, end_page_ok = true, end_ok = true, close_ok = true, cancel_ok = true, cancel_ack_only = false;
  std::size_t written = 0, opens = 0, checks = 0, starts = 0, pages = 0, writes = 0, end_pages = 0, ends = 0, cancels = 0, closes = 0, identities = 0;
  std::size_t observed_active = 0;std::uint64_t observed_charged = 0;
  s::Identity state = s::Identity::owned_active;
  s::Open open(std::string_view) noexcept override {
    ++opens;if (owner) observed_active = owner->active();
    return {open_ok, force_handle ? forced_handle : open_ok ? sequence++ : 0};
  }
  bool spooling(s::Handle, std::string_view) noexcept override { ++checks;return spool_ok; }
  std::uint32_t start(s::Handle handle, std::string_view name) noexcept override {
    ++starts;if (name != document) return 0;return start_ok ? static_cast<std::uint32_t>(handle + 100) : 0;
  }
  bool start_page(s::Handle) noexcept override { ++pages;return page_ok; }
  s::Written write(s::Handle, bridge::compat::span<const std::uint8_t> data) noexcept override {
    ++writes;if (owner) observed_charged = owner->charged();return {write_ok, force_bytes ? written : data.size()};
  }
  bool end_page(s::Handle) noexcept override { ++end_pages;return end_page_ok; }
  bool end(s::Handle) noexcept override { ++ends;return end_ok; }
  s::Identity identity(s::Handle, std::uint32_t, std::string_view name) noexcept override {
    ++identities;return name == document ? state : s::Identity::foreign;
  }
  bool cancel(s::Handle) noexcept override { ++cancels;if (cancel_ok && !cancel_ack_only) state = s::Identity::absent;return cancel_ok; }
  bool close(s::Handle) noexcept override { ++closes;return close_ok; }
};
}
TEST_CASE("Spool helper reserves ownership and charges full attempts before OS calls", "[spool-core][fake-api]") {
  Fake api;s::Core core(api);api.owner = &core;
  const auto opened = core.open(1, descriptor(), document);
  REQUIRE(opened.outcome == p::Outcome::ok);REQUIRE(opened.job == 101);
  REQUIRE(api.observed_active == 1);REQUIRE(core.active() == 1);
  const auto written = core.write(1, bytes);REQUIRE(written.outcome == p::Outcome::ok);REQUIRE(written.bytes == 4);
  REQUIRE(api.observed_charged == 4);REQUIRE(core.charged() == 4);
  REQUIRE(core.finish(1).outcome == p::Outcome::ok);REQUIRE(core.active() == 0);
  REQUIRE(api.end_pages == 1);REQUIRE(api.ends == 1);REQUIRE(api.closes == 1);
  REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::failed);
  REQUIRE(core.open(2, descriptor(), document).outcome == p::Outcome::ok);
  REQUIRE(core.charged() == 4);
}
TEST_CASE("Spool helper rejects invalid metadata and object postfix before OS access", "[spool-core][fake-api]") {
  Fake api;s::Core core(api);
  REQUIRE(core.open(0, descriptor(), document).outcome == p::Outcome::failed);
  REQUIRE(core.open(1, descriptor(), "foreign").outcome == p::Outcome::failed);
  auto invalid = descriptor();invalid.queue.size = 256;
  REQUIRE(core.open(1, invalid, document).outcome == p::Outcome::failed);
  for (const auto name : {"Owned, Job 1", "Owned, XcvPort FILE:", "Owned, XcvMonitor Local Port", "Owned, Port"}) {
    invalid = descriptor();invalid.queue.assign(name);
    REQUIRE(core.open(1, invalid, document).outcome == p::Outcome::failed);
  }
  REQUIRE(api.opens == 0);REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
  REQUIRE(core.write(2, bytes).outcome == p::Outcome::failed);REQUIRE(api.writes == 0);
  REQUIRE(core.write(1, {}).outcome == p::Outcome::failed);REQUIRE(api.writes == 0);
}
TEST_CASE("Spool helper bounds live handles and never reuses admitted tokens", "[spool-core][fake-api]") {
  Fake api;s::Core core(api);
  for (std::uint64_t token = 1; token <= 16; ++token) REQUIRE(core.open(token, descriptor(), document).outcome == p::Outcome::ok);
  REQUIRE(core.active() == 16);REQUIRE(api.opens == 16);
  REQUIRE(core.open(17, descriptor(), document).outcome == p::Outcome::failed);REQUIRE(api.opens == 16);
  REQUIRE(core.abort(8).outcome == p::Outcome::ok);REQUIRE(core.active() == 15);
  REQUIRE(core.open(8, descriptor(), document).outcome == p::Outcome::failed);
  REQUIRE(core.open(17, descriptor(), document).outcome == p::Outcome::ok);
}
TEST_CASE("Spool helper closes failed admissions and retains ambiguous close ownership", "[spool-core][fake-api]") {
  SECTION("open failed without a handle") {
    Fake api;api.open_ok = false;s::Core core(api);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::failed);REQUIRE(core.active() == 0);REQUIRE(api.closes == 0);
  }
  for (const auto stage : {0, 1}) {
    Fake api;s::Core core(api);
    if (stage == 0) { api.open_ok = false;api.force_handle = true;api.forced_handle = 1; }
    else api.spool_ok = false;
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::failed);
    REQUIRE(core.active() == 0);REQUIRE(api.closes == 1);
    api.close_ok = false;
    REQUIRE(core.open(2, descriptor(), document).outcome == p::Outcome::uncertain);
    REQUIRE(core.active() == 1);const auto closes = api.closes;
    REQUIRE(core.abort(2).outcome == p::Outcome::uncertain);REQUIRE(api.closes == closes);
  }
}
TEST_CASE("Spool helper retains unreported start identity without replay or blind cancellation", "[spool-core][fake-api]") {
  for (const bool close_ok : {true, false}) {
    Fake api;api.start_ok = false;api.close_ok = close_ok;api.force_handle = true;api.forced_handle = 1;
    s::Core core(api);
    const auto opened = core.open(1, descriptor(), document);
    REQUIRE(opened.outcome == p::Outcome::uncertain);
    REQUIRE(opened.job == 0);REQUIRE(core.active() == 1);REQUIRE(api.starts == 1);REQUIRE(api.closes == 1);
    REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);
    REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);
    REQUIRE(core.finish(1).outcome == p::Outcome::uncertain);
    REQUIRE(core.write(1, bytes).outcome != p::Outcome::ok);
    REQUIRE(api.writes == 0);REQUIRE(api.identities == 0);REQUIRE(api.cancels == 0);REQUIRE(api.closes == 1);
    REQUIRE(api.pages == 0);REQUIRE(api.end_pages == 0);REQUIRE(api.ends == 0);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::failed);
    REQUIRE(api.starts == 1);REQUIRE(core.active() == 1);
    if (close_ok) {
      api.start_ok = true;
      // The closed native handle can be reused, while unknown OS ownership
      // remains reserved separately until the helper process is retired.
      REQUIRE(core.open(2, descriptor(), document).outcome == p::Outcome::ok);
      REQUIRE(core.active() == 2);
      REQUIRE(core.abort(2).outcome == p::Outcome::ok);
      REQUIRE(core.active() == 1);REQUIRE(api.closes == 2);
    }
  }
}
TEST_CASE("Spool helper retains created job after page failure and confirms cancellation", "[spool-core][fake-api]") {
  Fake api;api.page_ok = false;s::Core core(api);
  const auto result = core.open(1, descriptor(), document);REQUIRE(result.outcome == p::Outcome::uncertain);REQUIRE(result.job == 101);
  REQUIRE(core.finish(1).outcome == p::Outcome::failed);REQUIRE(api.ends == 0);
  REQUIRE(core.abort(1).outcome == p::Outcome::ok);REQUIRE(core.active() == 0);
  REQUIRE(api.cancels == 1);REQUIRE(api.identities == 2);REQUIRE(api.closes == 1);
}
TEST_CASE("Spool helper never commits partial or failed writes", "[spool-core][fake-api]") {
  for (const auto success : {false, true}) for (const auto count : {0U, 2U, 4U}) {
    if (success && count == 4) continue;
    Fake api;api.write_ok = success;api.force_bytes = true;api.written = count;s::Core core(api);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
    const auto result = core.write(1, bytes);REQUIRE(result.outcome == p::Outcome::failed);REQUIRE(result.bytes == count);
    REQUIRE(core.finish(1).outcome == p::Outcome::failed);REQUIRE(api.end_pages == 0);REQUIRE(api.ends == 0);
    REQUIRE(core.charged() == 4);REQUIRE(core.abort(1).outcome == p::Outcome::ok);REQUIRE(core.charged() == 4);
  }
}
TEST_CASE("Spool helper retires impossible handle and write-count authority", "[spool-core][fake-api]") {
  SECTION("impossible successful null handle") {
    Fake api;api.force_handle = true;s::Core core(api);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::uncertain);
    REQUIRE(core.retired());REQUIRE(core.active() == 1);REQUIRE(api.closes == 0);
  }
  SECTION("duplicate native handle") {
    Fake api;api.force_handle = true;api.forced_handle = 1;s::Core core(api);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
    REQUIRE(core.open(2, descriptor(), document).outcome == p::Outcome::uncertain);
    REQUIRE(core.retired());REQUIRE(core.active() == 2);
    REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);REQUIRE(api.cancels == 0);REQUIRE(api.closes == 0);
  }
  SECTION("impossible byte count") {
    Fake api;api.force_bytes = true;api.written = 5;s::Core core(api);
    REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
    REQUIRE(core.write(1, bytes).outcome == p::Outcome::uncertain);REQUIRE(core.retired());
    REQUIRE(core.open(2, descriptor(), document).outcome == p::Outcome::failed);
    REQUIRE(core.finish(1).outcome == p::Outcome::uncertain);REQUIRE(api.ends == 0);
    REQUIRE(core.abort(1).outcome == p::Outcome::ok);
  }
}
TEST_CASE("Spool helper checks each completion result without commit or close replay", "[spool-core][fake-api]") {
  for (const auto stage : {0, 1, 2}) {
    Fake api;s::Core core(api);REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
    if (stage == 0) api.end_page_ok = false;
    if (stage == 1) api.end_ok = false;
    if (stage == 2) api.close_ok = false;
    REQUIRE(core.finish(1).outcome == (stage == 0 ? p::Outcome::failed : p::Outcome::uncertain));
    const auto end_pages = api.end_pages, ends = api.ends, closes = api.closes;
    REQUIRE(core.finish(1).outcome != p::Outcome::ok);
    REQUIRE(api.end_pages == end_pages);REQUIRE(api.ends == ends);REQUIRE(api.closes == closes);
    REQUIRE(core.active() == 1);
    if (stage == 2) { REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);REQUIRE(api.closes == closes); }
    else REQUIRE(core.abort(1).outcome == p::Outcome::ok);
  }
}
TEST_CASE("Spool helper requires owned terminal state after cancellation and never replays cancel", "[spool-core][fake-api]") {
  Fake api;api.cancel_ack_only = true;s::Core core(api);
  REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
  REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);REQUIRE(core.active() == 1);
  REQUIRE(core.abort(1).outcome == p::Outcome::uncertain);REQUIRE(api.cancels == 1);REQUIRE(api.closes == 0);
  api.state = s::Identity::absent;
  REQUIRE(core.abort(1).outcome == p::Outcome::ok);REQUIRE(core.active() == 0);REQUIRE(api.cancels == 1);
}
TEST_CASE("Spool helper refuses foreign or unknown jobs and closes confirmed terminal ownership", "[spool-core][fake-api]") {
  for (const auto identity : {s::Identity::foreign, s::Identity::unknown, s::Identity::absent, s::Identity::owned_terminal}) {
    Fake api;api.state = identity;s::Core core(api);REQUIRE(core.open(1, descriptor(), document).outcome == p::Outcome::ok);
    const bool released = identity == s::Identity::absent || identity == s::Identity::owned_terminal;
    REQUIRE(core.abort(1).outcome == (released ? p::Outcome::ok : p::Outcome::uncertain));
    REQUIRE(core.active() == (released ? 0 : 1));REQUIRE(api.cancels == 0);REQUIRE(api.closes == (released ? 1 : 0));
  }
}
TEST_CASE("Spool helper independently enforces cumulative hard job and session byte ceilings", "[spool-core][fake-api]") {
  Fake api;s::Core core(api);
  const auto block = std::make_unique<std::array<std::uint8_t, p::maximum_write_bytes>>();
  for (std::uint64_t token = 1; token <= 4; ++token) {
    REQUIRE(core.open(token, descriptor(), document).outcome == p::Outcome::ok);
    bool complete = true;
    for (std::uint64_t used = 0; used < bridge::ipc::printers::maximum_job_bytes; used += block->size())
      if (core.write(token, *block).outcome != p::Outcome::ok) { complete = false;break; }
    REQUIRE(complete);
    if (token == 1) {
      const auto writes = api.writes;
      REQUIRE(core.write(token, bytes).outcome == p::Outcome::failed);REQUIRE(api.writes == writes);
      REQUIRE(core.finish(token).outcome == p::Outcome::failed);REQUIRE(core.abort(token).outcome == p::Outcome::ok);
    } else REQUIRE(core.finish(token).outcome == p::Outcome::ok);
  }
  REQUIRE(core.charged() == bridge::ipc::printers::maximum_total_bytes);
  REQUIRE(core.open(5, descriptor(), document).outcome == p::Outcome::ok);
  const auto writes = api.writes;
  REQUIRE(core.write(5, bytes).outcome == p::Outcome::failed);REQUIRE(api.writes == writes);
  REQUIRE(core.finish(5).outcome == p::Outcome::failed);REQUIRE(core.charged() == bridge::ipc::printers::maximum_total_bytes);
}
