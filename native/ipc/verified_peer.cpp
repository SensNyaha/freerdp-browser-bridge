#include "verified_peer.hpp"
#include <algorithm>

namespace bridge::ipc {
VerifiedPeer decode_verified_peer(compat::span<const std::uint8_t> bytes) {
  if (bytes.size() != verified_peer_bytes || read_be(bytes.first(2)) != 1 ||
      read_be(bytes.subspan(2, 2)) > 3 || !read_be(bytes.subspan(4, 2)) ||
      read_be(bytes.subspan(6, 2))) throw ProtocolError();
  VerifiedPeer peer;
  peer.port = static_cast<std::uint16_t>(read_be(bytes.subspan(4, 2)));
  peer.certificate_flags = static_cast<std::uint16_t>(read_be(bytes.subspan(2, 2)));
  std::copy(bytes.begin() + 8, bytes.end(), peer.fingerprint.begin());
  return peer;
}
std::array<std::uint8_t, verified_peer_bytes> encode_verified_peer(const VerifiedPeer &peer) {
  if (!peer.port || peer.certificate_flags > 3) throw ProtocolError();
  std::array<std::uint8_t, verified_peer_bytes> bytes{};
  bytes[1] = 1;bytes[3] = static_cast<std::uint8_t>(peer.certificate_flags);
  bytes[4] = static_cast<std::uint8_t>(peer.port >> 8);bytes[5] = static_cast<std::uint8_t>(peer.port);
  std::copy(peer.fingerprint.begin(), peer.fingerprint.end(), bytes.begin() + 8);
  return bytes;
}
}
