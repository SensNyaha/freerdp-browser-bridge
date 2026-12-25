#pragma once
#include "../ipc/host_printers.hpp"
#include <optional>

namespace bridge::printers::rdpdr {
inline constexpr std::size_t maximum_cache_blob = 32768;
inline constexpr std::size_t maximum_pending_cache_events = 16;
inline constexpr std::size_t maximum_cache_name = 255;
inline constexpr std::size_t maximum_cache_unicode_name = 512;
inline constexpr std::size_t maximum_cache_pnp = 1024;
inline constexpr std::size_t maximum_cache_event =
    28 + maximum_cache_pnp + 2 * maximum_cache_unicode_name + maximum_cache_blob;
using CacheName = ipc::printers::Text<maximum_cache_name>;
enum class CacheEventKind : std::uint32_t { add = 1, update = 2, erase = 3, rename = 4 };
enum class CacheParseStatus { ok, invalid, limit, unsupported };
struct CacheEvent {
  CacheEventKind kind = CacheEventKind::update;
  std::uint16_t port = 0; // ADD only: zero-based owned PRN01..PRN16.
  CacheName name{}, driver{}, new_name{};
  compat::span<const std::uint8_t> config{}; // Borrowed only for this callback.
};
struct CacheParseResult { CacheParseStatus status = CacheParseStatus::invalid;CacheEvent event{}; };
// Strict terminated Unicode name, no controls/embedded NUL/padding. No allocation.
std::optional<CacheName> cache_unicode_name(compat::span<const std::uint8_t>) noexcept;
std::optional<CacheName> cache_utf8_name(std::string_view) noexcept;
// Body after the public SDK's component/packet header. Validate everything before
// exposing a borrowed BLOB; never load a driver, queue, path or backend from it.
CacheParseResult parse_cache_event(compat::span<const std::uint8_t>) noexcept;
}
