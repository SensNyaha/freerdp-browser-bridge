#include "cache_wire.hpp"
#include "../clipboard/text.hpp"
#include <algorithm>

namespace bridge::printers::rdpdr {
namespace {
using Bytes = compat::span<const std::uint8_t>;
std::uint32_t little(Bytes bytes, std::size_t offset) noexcept {
  return std::uint32_t(bytes[offset]) | std::uint32_t(bytes[offset + 1]) << 8U |
      std::uint32_t(bytes[offset + 2]) << 16U | std::uint32_t(bytes[offset + 3]) << 24U;
}
class Reader {
  const Bytes bytes_;
  std::size_t offset_ = 0;
public:
  explicit Reader(Bytes bytes) : bytes_(bytes) {}
  std::optional<Bytes> take(std::size_t size) noexcept {
    if (size > bytes_.size() - offset_) return {};
    const auto result = bytes_.subspan(offset_, size);offset_ += size;return result;
  }
  bool done() const noexcept { return offset_ == bytes_.size(); }
};
bool assign_name(std::optional<Bytes> bytes, CacheName &name) noexcept {
  if (!bytes) return false;
  const auto parsed = cache_unicode_name(*bytes);
  if (!parsed) return false;
  name = *parsed;return true;
}
std::optional<std::uint16_t> port_index(Bytes bytes) noexcept {
  for (std::uint16_t n = 0; n < ipc::printers::maximum_devices; ++n) {
    const std::array<std::uint8_t, 8> expected{
        'P', 'R', 'N', static_cast<std::uint8_t>('0' + (n + 1) / 10),
        static_cast<std::uint8_t>('0' + (n + 1) % 10), 0, 0, 0};
    if (std::equal(bytes.begin(), bytes.end(), expected.begin(), expected.end())) return n;
  }
  return {};
}
}
std::optional<CacheName> cache_unicode_name(Bytes bytes) noexcept {
  if (bytes.size() < 4 || bytes.size() > maximum_cache_unicode_name || bytes.size() % 2 ||
      bytes[bytes.size() - 2] || bytes.back()) return {};
  for (std::size_t n = 0; n + 2 < bytes.size(); n += 2) {
    const auto word = std::uint32_t(bytes[n]) | std::uint32_t(bytes[n + 1]) << 8U;
    if (word < 32 || (word >= 127 && word <= 159)) return {};
  }
  CacheName result{};
  const auto decoded = clipboard::decode_unicode_text(bytes,
      {reinterpret_cast<std::uint8_t *>(result.storage.data()), maximum_cache_name}, maximum_cache_unicode_name);
  if (decoded.status != clipboard::TextStatus::ok || !decoded.bytes) return {};
  result.size = static_cast<std::uint16_t>(decoded.bytes);
  return result;
}
std::optional<CacheName> cache_utf8_name(std::string_view text) noexcept {
  if (text.empty() || text.size() > maximum_cache_name) return {};
  std::array<std::uint8_t, maximum_cache_unicode_name> encoded{};
  const auto result = clipboard::encode_unicode_text(
      {reinterpret_cast<const std::uint8_t *>(text.data()), text.size()}, encoded, encoded.size());
  if (result.status != clipboard::TextStatus::ok) return {};
  return cache_unicode_name({encoded.data(), result.bytes});
}
CacheParseResult parse_cache_event(Bytes bytes) noexcept {
  if (bytes.size() > maximum_cache_event) return {CacheParseStatus::limit, {}};
  if (bytes.size() < 4) return {};
  const auto kind = little(bytes, 0);
  if (kind < 1 || kind > 4) return {CacheParseStatus::unsupported, {}};
  CacheEvent event;event.kind = static_cast<CacheEventKind>(kind);
  Reader reader(bytes.subspan(4));
  if (event.kind == CacheEventKind::add) {
    const auto header = reader.take(24);if (!header) return {};
    const auto port = port_index(header->subspan(0, 8));if (!port) return {};
    event.port = *port;
    const auto pnp = little(*header, 8), driver = little(*header, 12),
               name = little(*header, 16), config = little(*header, 20);
    if (pnp > maximum_cache_pnp || driver > maximum_cache_unicode_name ||
        name > maximum_cache_unicode_name || config > maximum_cache_blob)
      return {CacheParseStatus::limit, {}};
    if (!reader.take(pnp) || !assign_name(reader.take(driver), event.driver) ||
        !assign_name(reader.take(name), event.name)) return {};
    const auto blob = reader.take(config);if (!blob || !reader.done()) return {};
    event.config = *blob;
  } else {
    const auto header = reader.take(event.kind == CacheEventKind::erase ? 4 : 8);
    if (!header) return {};
    const auto name = little(*header, 0);
    const auto second = event.kind == CacheEventKind::erase ? 0U : little(*header, 4);
    if (name > maximum_cache_unicode_name ||
        (event.kind == CacheEventKind::rename ? second > maximum_cache_unicode_name : second > maximum_cache_blob))
      return {CacheParseStatus::limit, {}};
    if (!assign_name(reader.take(name), event.name)) return {};
    if (event.kind == CacheEventKind::rename) {
      if (!assign_name(reader.take(second), event.new_name)) return {};
    } else if (event.kind == CacheEventKind::update) {
      const auto blob = reader.take(second);if (!blob) return {};
      event.config = *blob;
    }
    if (!reader.done()) return {};
  }
  return {CacheParseStatus::ok, event};
}
}
