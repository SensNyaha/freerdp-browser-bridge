#include "cache_outbox.hpp"
#include <catch2/catch_test_macros.hpp>
#include <future>
namespace p = bridge::printers::rdpdr;
namespace ipc = bridge::ipc;
TEST_CASE("Printer cache outbox owns sixteen notices and preserves the first borrow across writer backpressure") {
  p::CacheOutbox box;
  std::vector<std::uint8_t> body{2,0,0,0,4,0,0,0,1,0,0,0,'P',0,0,0,0xa5};
  REQUIRE_FALSE(box.enqueue(0,body));REQUIRE_FALSE(box.enqueue(2,body));
  for (std::uint64_t n = 1; n <= 16; ++n) REQUIRE(box.enqueue(n,body));
  REQUIRE_FALSE(box.enqueue(17,body));REQUIRE(box.pending() == 16);
  REQUIRE(box.bytes() == body.size() * 16);body.back() = 0;
  for (const auto refusal : {ipc::DispatchAdmission::busy,ipc::DispatchAdmission::full}) {
    REQUIRE(box.flush_one([&](auto kind, auto seq, auto bytes) {
      REQUIRE((kind == ipc::Kind::printer_cache_event));REQUIRE((seq == 1));
      REQUIRE((bytes.back() == 0xa5));REQUIRE_FALSE(box.enqueue(17,body));
      REQUIRE((box.flush_one([](auto,auto,auto) { return ipc::DispatchAdmission::accepted; }) == p::CacheFlush::failed));
      REQUIRE((bytes.back() == 0xa5));return refusal;
    }) == p::CacheFlush::busy);
    REQUIRE(box.pending() == 16);REQUIRE_FALSE(box.failed());
  }
  for (std::uint64_t n = 1; n <= 16; ++n) {
    REQUIRE(box.flush_one([&](auto,auto seq,auto bytes) {
      REQUIRE((seq == n));REQUIRE((bytes.back() == 0xa5));return ipc::DispatchAdmission::accepted;
    }) == p::CacheFlush::sent);
  }
  REQUIRE(box.pending() == 0);REQUIRE(box.bytes() == 0);
  REQUIRE(box.flush_one([](auto,auto,auto) { return ipc::DispatchAdmission::accepted; }) == p::CacheFlush::idle);
  REQUIRE(box.enqueue(17,body));REQUIRE_FALSE(box.enqueue(17,body));
}
TEST_CASE("Printer cache outbox refuses malformed and foreign producer input before admission") {
  p::CacheOutbox box;
  const std::vector<std::uint8_t> body{3,0,0,0,4,0,0,0,'P',0,0,0};
  REQUIRE_FALSE(box.enqueue(1,{body.data(),body.size()-1}));
  REQUIRE_FALSE(std::async(std::launch::async,[&] { return box.enqueue(1,body); }).get());
  REQUIRE(box.pending() == 0);REQUIRE(box.enqueue(1,body));
}
TEST_CASE("Printer cache outbox terminal failures retain owned bytes until disposal and refuse further input") {
  for (unsigned profile = 0; profile < 3; ++profile) {
    p::CacheOutbox box;
    const std::vector<std::uint8_t> body{3,0,0,0,4,0,0,0,'P',0,0,0};
    REQUIRE(box.enqueue(1,body));
    REQUIRE(box.flush_one([&](auto,auto,auto) -> ipc::DispatchAdmission {
      if (profile == 0) throw ipc::ProtocolError();
      return profile == 1 ? ipc::DispatchAdmission::closed : ipc::DispatchAdmission::invalid;
    }) == p::CacheFlush::failed);
    REQUIRE(box.failed());REQUIRE(box.pending() == 1);REQUIRE(box.bytes() == body.size());
    REQUIRE_FALSE(box.enqueue(2,body));
  }
}
