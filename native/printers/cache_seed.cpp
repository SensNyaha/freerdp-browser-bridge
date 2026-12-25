#include "cache_seed.hpp"

namespace bridge::printers::rdpdr {
namespace {
using Bytes = compat::span<const std::uint8_t>;
std::size_t admitted_size(const CacheSeed &seed) {
  if (!seed.revision || !seed.binding_count || seed.binding_count > ipc::printers::maximum_devices ||
      seed.count < seed.binding_count || seed.count > ipc::printers::maximum_devices) throw ipc::ProtocolError();
  std::array<std::uint16_t, ipc::printers::maximum_devices> bases{};
  std::size_t size = 16;
  for (std::size_t n = 0; n < seed.count; ++n) {
    const auto &queue = seed.queues[n];
    if (!queue.id || queue.binding >= seed.binding_count || !queue.name.size ||
        queue.name.size > maximum_cache_name || queue.config.size() > maximum_cache_blob ||
        !cache_utf8_name(queue.name.view())) throw ipc::ProtocolError();
    if (!queue.manual && ++bases[queue.binding] != 1) throw ipc::ProtocolError();
    for (std::size_t j = 0; j < n; ++j)
      if (queue.id == seed.queues[j].id || equal_cache_name(queue.name.view(), seed.queues[j].name.view()))
        throw ipc::ProtocolError();
    const auto needed = 16 + queue.name.size + queue.config.size();
    if (needed > maximum_cache_seed - size) throw ipc::ProtocolError();
    size += needed;
  }
  for (std::size_t n = 0; n < seed.binding_count; ++n) if (bases[n] != 1) throw ipc::ProtocolError();
  return size;
}
}
bool equal_cache_name(std::string_view a, std::string_view b) noexcept {
  if (a.size() != b.size()) return false;
  const auto fold = [](unsigned char ch) { return ch >= 'A' && ch <= 'Z' ? ch + ('a' - 'A') : unsigned(ch); };
  for (std::size_t n = 0; n < a.size(); ++n)
    if (fold(static_cast<unsigned char>(a[n])) != fold(static_cast<unsigned char>(b[n]))) return false;
  return true;
}
void validate_cache_seed(const CacheSeed &seed) { (void)admitted_size(seed); }
CacheSeed decode_cache_seed(Bytes bytes) {
  if (bytes.size() < 16 || bytes.size() > maximum_cache_seed || ipc::read_be(bytes.subspan(0, 2)) != 1 ||
      ipc::read_be(bytes.subspan(6, 2))) throw ipc::ProtocolError();
  CacheSeed seed;
  seed.count = static_cast<std::uint16_t>(ipc::read_be(bytes.subspan(2, 2)));
  seed.binding_count = static_cast<std::uint16_t>(ipc::read_be(bytes.subspan(4, 2)));
  seed.revision = ipc::read_be(bytes.subspan(8, 8));
  if (!seed.revision || !seed.binding_count || seed.count < seed.binding_count ||
      seed.count > ipc::printers::maximum_devices) throw ipc::ProtocolError();
  std::size_t offset = 16;
  for (std::size_t n = 0; n < seed.count; ++n) {
    if (bytes.size() - offset < 16) throw ipc::ProtocolError();
    auto &queue = seed.queues[n];
    queue.id = static_cast<std::uint32_t>(ipc::read_be(bytes.subspan(offset, 4)));
    queue.binding = static_cast<std::uint16_t>(ipc::read_be(bytes.subspan(offset + 4, 2)));
    const auto flags = ipc::read_be(bytes.subspan(offset + 6, 2));
    const auto name = ipc::read_be(bytes.subspan(offset + 8, 2)), config = ipc::read_be(bytes.subspan(offset + 12, 4));
    if (flags > 1 || ipc::read_be(bytes.subspan(offset + 10, 2)) || !name || name > maximum_cache_name ||
        config > maximum_cache_blob || name + config > bytes.size() - offset - 16) throw ipc::ProtocolError();
    offset += 16;queue.manual = flags == 1;
    const auto parsed = cache_utf8_name({reinterpret_cast<const char *>(bytes.data() + offset), static_cast<std::size_t>(name)});
    if (!parsed) throw ipc::ProtocolError();
    queue.name = *parsed;offset += static_cast<std::size_t>(name);
    queue.config = bytes.subspan(offset, static_cast<std::size_t>(config));offset += static_cast<std::size_t>(config);
  }
  if (offset != bytes.size() || admitted_size(seed) != bytes.size()) throw ipc::ProtocolError();
  return seed;
}
std::vector<std::uint8_t> encode_cache_seed(const CacheSeed &seed) {
  const auto size = admitted_size(seed);
  std::vector<std::uint8_t> bytes;bytes.reserve(size);
  ipc::append_be(bytes, 1, 2);ipc::append_be(bytes, seed.count, 2);ipc::append_be(bytes, seed.binding_count, 2);
  ipc::append_be(bytes, 0, 2);ipc::append_be(bytes, seed.revision, 8);
  for (std::size_t n = 0; n < seed.count; ++n) {
    const auto &queue = seed.queues[n];
    ipc::append_be(bytes, queue.id, 4);ipc::append_be(bytes, queue.binding, 2);ipc::append_be(bytes, queue.manual ? 1 : 0, 2);
    ipc::append_be(bytes, queue.name.size, 2);ipc::append_be(bytes, 0, 2);ipc::append_be(bytes, queue.config.size(), 4);
    for (const auto ch : queue.name.view()) bytes.push_back(static_cast<std::uint8_t>(ch));
    if (!queue.config.empty()) bytes.insert(bytes.end(), queue.config.begin(), queue.config.end());
  }
  return bytes;
}
}
