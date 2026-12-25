#include "cache_handoff.hpp"
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <future>
#include <thread>

namespace {
namespace p = bridge::printers::rdpdr;
namespace ipc = bridge::ipc;

std::vector<std::uint8_t> setup_bytes() {
  ipc::printers::Selection selection;
  selection.count = 1;
  selection.max_active_jobs = 1;
  selection.max_job_bytes = 4096;
  selection.max_total_bytes = 8192;
  auto &printer = selection.printers[0];
  printer.name.assign("Office");
  printer.queue.assign("PRIVATE-QUEUE");
  printer.driver.assign("Generic");

  const std::array<std::uint8_t, 3> config{0, 17, 255};
  p::CacheSeed seed;
  seed.revision = 19;
  seed.count = 1;
  seed.binding_count = 1;
  seed.queues[0].id = 1;
  seed.queues[0].binding = 0;
  seed.queues[0].name.assign("Office");
  seed.queues[0].config = config;
  return p::encode_cache_setup(selection, seed);
}
} // namespace

TEST_CASE("Printer cache handoff requires a prepared, verified, single setup before activation") {
  p::CacheHandoff handoff;
  const auto bytes = setup_bytes();
  REQUIRE_FALSE(handoff.verified());
  REQUIRE_FALSE(handoff.supply(1, bytes));
  REQUIRE_FALSE(handoff.prepare(99));
  REQUIRE_FALSE(handoff.prepare(10001));
  REQUIRE(handoff.prepare(1000));
  REQUIRE_FALSE(handoff.prepare(1000));
  REQUIRE_FALSE(handoff.supply(1, bytes));
  REQUIRE(handoff.verified());
  REQUIRE_FALSE(handoff.verified());

  auto malformed = bytes;
  malformed[0] = 2;
  REQUIRE_THROWS_AS(handoff.supply(7, malformed), ipc::ProtocolError);
  REQUIRE_FALSE(handoff.supply(0, bytes));
  REQUIRE(handoff.supply(7, bytes));
  REQUIRE_FALSE(handoff.supply(8, bytes));

  auto owned = handoff.take();
  REQUIRE(owned);
  REQUIRE(owned->request == 7);
  REQUIRE(owned->setup.selection->printers[0].queue.view() == "PRIVATE-QUEUE");
  REQUIRE(owned->setup.seed->revision == 19);
  REQUIRE(owned->setup.seed->queues[0].config.size() == 3);
  REQUIRE(owned->setup.seed->queues[0].config[1] == 17);
  REQUIRE_FALSE(handoff.take());
  REQUIRE(handoff.activate());
  REQUIRE_FALSE(handoff.activate());
}

TEST_CASE("Printer cache handoff bounds ordered commits and drains them after stop") {
  p::CacheHandoff handoff;
  const auto bytes = setup_bytes();
  REQUIRE(handoff.prepare(1000));
  REQUIRE(handoff.verified());
  REQUIRE(handoff.supply(3, bytes));
  REQUIRE(handoff.take());
  REQUIRE(handoff.activate());
  REQUIRE_FALSE(handoff.commit(0, {0, 2}));
  REQUIRE_FALSE(handoff.commit(1, {0, 0}));
  REQUIRE_FALSE(handoff.commit(1, {2, 2}));
  REQUIRE(handoff.commit(1, {0, 20}));
  REQUIRE_FALSE(handoff.commit(1, {0, 21}));
  REQUIRE_FALSE(handoff.commit(3, {0, 22}));
  for (std::uint64_t id = 2; id <= 16; ++id)
    REQUIRE(handoff.commit(id, {static_cast<std::uint16_t>(id % 2), 19 + id}));
  REQUIRE_FALSE(handoff.commit(17, {0, 36}));

  handoff.stop();
  for (std::uint64_t id = 1; id <= 16; ++id) {
    const auto item = handoff.poll();
    REQUIRE(item);
    REQUIRE(item->sequence == id);
    REQUIRE(item->receipt.revision == 19 + id);
  }
  REQUIRE_FALSE(handoff.poll());
  REQUIRE(handoff.commit(17, {0, 36}));
  REQUIRE(handoff.poll()->sequence == 17);
  handoff.finish();
  REQUIRE_FALSE(handoff.commit(18, {0, 37}));
  REQUIRE_FALSE(handoff.poll());
}

TEST_CASE("Printer cache handoff deadline and stop wake a pending setup without leaking it") {
  p::CacheHandoff expired;
  const auto bytes = setup_bytes();
  REQUIRE(expired.prepare(100));
  REQUIRE(expired.verified());
  std::this_thread::sleep_for(std::chrono::milliseconds(120));
  REQUIRE_FALSE(expired.supply(1, bytes));
  REQUIRE_FALSE(expired.take());

  p::CacheHandoff cancelled;
  REQUIRE(cancelled.prepare(1000));
  REQUIRE(cancelled.verified());
  auto waiter = std::async(std::launch::async, [&] { return cancelled.take(); });
  std::this_thread::sleep_for(std::chrono::milliseconds(5));
  cancelled.stop();
  REQUIRE(waiter.wait_for(std::chrono::seconds(1)) == std::future_status::ready);
  REQUIRE_FALSE(waiter.get());
  REQUIRE_FALSE(cancelled.supply(1, bytes));
  cancelled.finish();
}
