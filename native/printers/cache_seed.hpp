#pragma once
#include "cache_wire.hpp"

namespace bridge::printers::rdpdr {
inline constexpr std::size_t maximum_cache_seed = 16 + 16 * (16 + maximum_cache_name + maximum_cache_blob);
struct CacheQueue {
  std::uint32_t id = 0;
  std::uint16_t binding = 0;
  bool manual = false;
  CacheName name{};
  compat::span<const std::uint8_t> config{};
};
struct CacheSeed {
  std::uint64_t revision = 0;
  std::uint16_t binding_count = 0, count = 0;
  std::array<CacheQueue, ipc::printers::maximum_devices> queues{};
};
// ASCII case-insensitive, all other UTF8 bytes exact; names never authorize IO.
bool equal_cache_name(std::string_view, std::string_view) noexcept;
void validate_cache_seed(const CacheSeed &);
// Fixed metadata and borrowed BLOBs. Caller copies them before releasing IPC input.
CacheSeed decode_cache_seed(compat::span<const std::uint8_t>);
std::vector<std::uint8_t> encode_cache_seed(const CacheSeed &);
}
