#include "verified_peer.hpp"
#include "output_queue.hpp"
#include <catch2/catch_test_macros.hpp>
#include <algorithm>
#include <fstream>
#include <memory>
#include <string_view>

using namespace bridge::ipc;
namespace {
std::vector<std::uint8_t> verified_vector() {
  std::ifstream input(BRIDGE_VERIFIED_PEER_VECTOR_FILE);
  std::array<char, 256> line{};input.getline(line.data(), static_cast<std::streamsize>(line.size()));
  REQUIRE(input.good());std::string_view hex(line.data());
  if (!hex.empty() && hex.back() == '\r') hex.remove_suffix(1);
  REQUIRE(hex.size() == 128);
  const auto digit = [](char ch) -> std::uint8_t {
    if (ch >= '0' && ch <= '9') return static_cast<std::uint8_t>(ch - '0');
    if (ch >= 'a' && ch <= 'f') return static_cast<std::uint8_t>(ch - 'a' + 10);
    throw std::runtime_error("Invalid owned peer vector");
  };
  std::vector<std::uint8_t> bytes;
  for (std::size_t n = 0; n < hex.size(); n += 2)
    bytes.push_back(static_cast<std::uint8_t>((digit(hex[n]) << 4U) | digit(hex[n + 1])));
  return bytes;
}
}
TEST_CASE("Verified peer shares a fixed independent TypeScript vector and owns its fingerprint", "[verified-peer]") {
  auto bytes = verified_vector();const auto view = bridge::compat::span<const std::uint8_t>(bytes);
  const auto header = decode_header(view.first(header_bytes));
  REQUIRE(header.kind == Kind::verified_peer);REQUIRE(header.request_id == 0);REQUIRE(header.length == 40);
  auto peer = decode_verified_peer(view.subspan(header_bytes));
  REQUIRE(peer.port == 3389);REQUIRE(peer.certificate_flags == 3);
  for (std::size_t n = 0; n < 32; ++n) REQUIRE(peer.fingerprint[n] == n);
  const auto body = encode_verified_peer(peer);
  REQUIRE(std::equal(body.begin(), body.end(), bytes.begin() + header_bytes));
  REQUIRE(encode({Kind::verified_peer, 0, {body.begin(), body.end()}}) == bytes);
  std::fill(bytes.begin(), bytes.end(), 0);
  REQUIRE(peer.fingerprint[31] == 31);
  for (std::uint16_t flags = 0; flags < 4; ++flags) {
    for (const std::uint16_t port : {std::uint16_t{1}, std::uint16_t{65535}}) {
      peer.certificate_flags = flags;peer.port = port;
      const auto decoded = decode_verified_peer(encode_verified_peer(peer));
      REQUIRE(decoded.port == port);REQUIRE(decoded.certificate_flags == flags);REQUIRE(decoded.fingerprint == peer.fingerprint);
    }
  }
}
TEST_CASE("Verified peer rejects malformed metadata and header claims before body allocation", "[verified-peer]") {
  auto packet = verified_vector();
  const auto source = std::vector<std::uint8_t>(packet.begin() + header_bytes, packet.end());
  for (std::size_t n = 0; n < source.size(); ++n)
    REQUIRE_THROWS_AS(decode_verified_peer({source.data(), n}), ProtocolError);
  auto extra = source;extra.push_back(0);REQUIRE_THROWS_AS(decode_verified_peer(extra), ProtocolError);
  for (const auto offset : {0U, 1U, 2U, 3U, 6U, 7U}) {
    auto bad = source;bad[offset] ^= 0x80;
    REQUIRE_THROWS_AS(decode_verified_peer(bad), ProtocolError);
  }
  auto zero_port = source;zero_port[4] = zero_port[5] = 0;
  REQUIRE_THROWS_AS(decode_verified_peer(zero_port), ProtocolError);
  VerifiedPeer invalid;REQUIRE_THROWS_AS(encode_verified_peer(invalid), ProtocolError);
  invalid.port = 3389;invalid.certificate_flags = 4;
  REQUIRE_THROWS_AS(encode_verified_peer(invalid), ProtocolError);
  for (const auto length : {0U, 39U, 41U, 0xffffffffU})
    REQUIRE_THROWS_AS(encode_header({Kind::verified_peer, 0, length}), ProtocolError);
  REQUIRE_THROWS_AS(encode_header({Kind::verified_peer, 1, 40}), ProtocolError);
  packet[23] = 0xff;
  REQUIRE_THROWS_AS(decode_header({packet.data(), header_bytes}), ProtocolError);
}
TEST_CASE("Verified peer uses bounded ordered control storage and copies the producer bytes", "[verified-peer]") {
  const auto queue = std::make_unique<OutputQueue>();
  auto source = verified_vector();const auto body = bridge::compat::span<const std::uint8_t>(source).subspan(header_bytes);
  REQUIRE(queue->push(Kind::verified_peer, 1, body) == EnqueueStatus::invalid);
  REQUIRE(queue->push(Kind::verified_peer, 0, body.first(39)) == EnqueueStatus::invalid);
  for (std::size_t n = 0; n < OutputQueue::control_capacity; ++n)
    REQUIRE(queue->push(Kind::verified_peer, 0, body) == EnqueueStatus::accepted);
  REQUIRE(queue->push(Kind::verified_peer, 0, body) == EnqueueStatus::full);
  std::fill(source.begin(), source.end(), 0);
  for (std::size_t n = 0; n < OutputQueue::control_capacity; ++n) {
    const auto packet = queue->take();REQUIRE(packet);REQUIRE(packet->kind == Kind::verified_peer);
    const auto peer = decode_verified_peer(packet->payload);REQUIRE(peer.port == 3389);REQUIRE(peer.fingerprint[31] == 31);
  }
  REQUIRE_FALSE(queue->take());REQUIRE(queue->stats().bytes == 0);
}
