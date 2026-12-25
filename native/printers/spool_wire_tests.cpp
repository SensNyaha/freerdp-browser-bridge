#include "spool_wire.hpp"
#include <catch2/catch_test_macros.hpp>
#include <string>

namespace {
namespace w = bridge::printers::spool::wire;
namespace p = bridge::printers;
constexpr std::string_view document = "freerdp-bridge-0123456789abcdef0123456789abcdef";
}
TEST_CASE("Print-helper header binds direction operation length serial and ownership before body", "[spool-wire]") {
  for (const auto op : {w::Op::open, w::Op::write, w::Op::finish, w::Op::abort, w::Op::stop}) {
    const w::Header request{op, false, op == w::Op::open ? 100U : op == w::Op::write ? 65536U : 0U, 42, op == w::Op::stop ? 0ULL : 99ULL};
    const auto bytes = w::encode_header(request);const auto parsed = w::decode_header(bytes, false);
    REQUIRE(parsed.op == op);REQUIRE(parsed.length == request.length);REQUIRE(parsed.serial == 42);REQUIRE(parsed.token == request.token);
    REQUIRE_THROWS(w::decode_header(bytes, true));
    for (const auto length : {0U, 1U, 31U}) REQUIRE_THROWS(w::decode_header({bytes.data(), length}, false));
    for (const auto index : {0U, 4U, 6U, 12U}) {
      auto bad = bytes;bad[index] ^= 255;REQUIRE_THROWS(w::decode_header(bad, false));
    }
  }
  REQUIRE_THROWS(w::encode_header({w::Op::write, false, 65537, 1, 1}));
  REQUIRE_THROWS(w::encode_header({w::Op::write, false, 0, 1, 1}));
  REQUIRE_THROWS(w::encode_header({w::Op::finish, false, 1, 1, 1}));
  REQUIRE_THROWS(w::encode_header({w::Op::stop, false, 0, 1, 1}));
  REQUIRE_THROWS(w::encode_header({w::Op::open, false, 100, 0, 1}));
  REQUIRE_THROWS(w::encode_header({w::Op::hello, false, 0, 0, 0}));
  const auto hello = w::encode_header({w::Op::hello, true, 16, 0, 0});
  REQUIRE(w::decode_header(hello, true).op == w::Op::hello);
}
TEST_CASE("Print-helper metadata is bounded owned Unicode and refuses object selectors", "[spool-wire]") {
  bridge::ipc::printers::Descriptor value;value.name.assign("host");value.queue.assign("Owned \xd0\x96\xe6\x97\xa5\xf0\x9f\x98\x80");value.driver.assign("Generic");
  auto body = w::encode_open(value, document);
  bridge::ipc::printers::Descriptor parsed;bridge::ipc::printers::Text<64> marker;
  w::decode_open({body.bytes.data(), body.size}, parsed, marker);
  REQUIRE(parsed.queue.view() == value.queue.view());REQUIRE(marker.view() == document);
  body.bytes.fill(0);REQUIRE(parsed.queue.view() == value.queue.view());REQUIRE(marker.view() == document);
  body = w::encode_open(value, document);
  for (std::size_t length = 0; length < body.size; ++length)
    REQUIRE_THROWS(w::decode_open({body.bytes.data(), length}, parsed, marker));
  for (const auto name : {"Owned, Job 1", "Owned, XcvPort FILE:", "Owned, XcvMonitor Local Port"}) {
    value.queue.assign(name);REQUIRE_THROWS(w::encode_open(value, document));
  }
  value.queue.assign("Owned");REQUIRE_THROWS(w::encode_open(value, "foreign"));
  body = w::encode_open(value, document);body.bytes[4] = 1;
  REQUIRE_THROWS(w::decode_open({body.bytes.data(), body.size}, parsed, marker));
}
TEST_CASE("Print-helper results reject impossible outcome count reserved and open identity", "[spool-wire]") {
  const auto bytes = w::encode_result(w::Op::write, {p::Outcome::failed, 2, 41});
  const auto decoded = w::decode_result(w::Op::write, bytes);
  REQUIRE(decoded.outcome == p::Outcome::failed);REQUIRE(decoded.bytes == 2);REQUIRE(decoded.job == 41);
  const auto retired = w::encode_result(w::Op::write, {p::Outcome::uncertain, 0, 41, true});
  REQUIRE(w::decode_result(w::Op::write, retired).retired);
  for (const auto index : {0U, 4U, 12U}) {
    auto bad = bytes;bad[index] = 255;REQUIRE_THROWS(w::decode_result(w::Op::write, bad));
  }
  REQUIRE_THROWS(w::encode_result(w::Op::open, {p::Outcome::ok, 0, 0}));
  REQUIRE_THROWS(w::encode_result(w::Op::open, {p::Outcome::failed, 0, 42}));
  REQUIRE_THROWS(w::encode_result(w::Op::finish, {p::Outcome::ok, 1, 42}));
  REQUIRE_THROWS(w::encode_result(w::Op::hello, {p::Outcome::uncertain}));
}
