#pragma once
#include "cache_seed.hpp"
#include <memory>

namespace bridge::printers::rdpdr {
inline constexpr std::size_t maximum_cache_setup = 16 + ipc::printers::maximum_bytes + maximum_cache_seed;
struct CacheSetup {
  std::unique_ptr<ipc::printers::Selection> selection;
  std::unique_ptr<CacheSeed> seed;
};
enum class CacheSetupStatus : std::uint16_t { accepted = 0, unavailable = 1, refused = 2, busy = 3 };
struct CacheReceipt { std::uint16_t status = 0;std::uint64_t revision = 0; };
CacheSetup decode_cache_setup(compat::span<const std::uint8_t>);
std::vector<std::uint8_t> encode_cache_setup(const ipc::printers::Selection &, const CacheSeed &);
std::array<std::uint8_t, 16> encode_cache_receipt(std::uint16_t status, std::uint64_t revision);
CacheReceipt decode_cache_receipt(compat::span<const std::uint8_t>, std::uint16_t maximum_status);
// Descriptor-free arming of the deferred RDPDR slot, before connect/TLS.
std::uint32_t decode_cache_prepare(compat::span<const std::uint8_t>);
}
