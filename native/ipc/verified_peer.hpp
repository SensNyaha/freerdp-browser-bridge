#pragma once
#include "protocol.hpp"

namespace bridge::ipc {
constexpr std::size_t verified_peer_bytes = 40;
// Direct configured endpoint only. Flags retain certificate-check failures:
// 0 means PKI validation; bits 0/1 require explicit session-only acceptance.
// A decoded record alone is not a trust grant: the session owner checks origin,
// lifecycle, configured port and any exact accepted prompt before using it.
struct VerifiedPeer {
  std::uint16_t port = 0, certificate_flags = 0;
  std::array<std::uint8_t, 32> fingerprint{};
};
VerifiedPeer decode_verified_peer(compat::span<const std::uint8_t>);
std::array<std::uint8_t, verified_peer_bytes> encode_verified_peer(const VerifiedPeer &);
}
