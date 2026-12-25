#include "cache_ipc.hpp"

namespace bridge::printers::rdpdr {
std::uint32_t decode_cache_prepare(compat::span<const std::uint8_t> bytes) {
  if (bytes.size() != 8 || ipc::read_be(bytes.first(2)) != 1 ||
      ipc::read_be(bytes.subspan(2,2)) != 0) throw ipc::ProtocolError();
  const auto timeout = static_cast<std::uint32_t>(ipc::read_be(bytes.subspan(4,4)));
  if (timeout < 100 || timeout > 10000) throw ipc::ProtocolError();
  return timeout;
}
CacheSetup decode_cache_setup(compat::span<const std::uint8_t> bytes) {
  if (bytes.size() < 84 || bytes.size() > maximum_cache_setup || ipc::read_be(bytes.subspan(0, 2)) != 1 ||
      ipc::read_be(bytes.subspan(2, 2)) || ipc::read_be(bytes.subspan(12, 4))) throw ipc::ProtocolError();
  const auto selection = ipc::read_be(bytes.subspan(4, 4)), seed = ipc::read_be(bytes.subspan(8, 4));
  if (selection < 35 || selection > ipc::printers::maximum_bytes || seed < 33 || seed > maximum_cache_seed ||
      selection + seed != bytes.size() - 16) throw ipc::ProtocolError();
  CacheSetup value;
  value.selection = std::make_unique<ipc::printers::Selection>(ipc::printers::decode_selection(bytes.subspan(16, static_cast<std::size_t>(selection))));
  value.seed = std::make_unique<CacheSeed>(decode_cache_seed(bytes.subspan(16 + static_cast<std::size_t>(selection), static_cast<std::size_t>(seed))));
  if (value.selection->count != value.seed->binding_count) throw ipc::ProtocolError();
  return value;
}
std::vector<std::uint8_t> encode_cache_setup(const ipc::printers::Selection &selection, const CacheSeed &seed) {
  ipc::printers::validate(selection);validate_cache_seed(seed);
  if (selection.count != seed.binding_count) throw ipc::ProtocolError();
  auto selected = ipc::printers::encode_selection(selection);
  auto cached = encode_cache_seed(seed);
  struct Wipe {
    std::vector<std::uint8_t> &a, &b;
    ~Wipe() { std::fill(a.begin(), a.end(), 0);std::fill(b.begin(), b.end(), 0); }
  } wipe{selected, cached};
  std::vector<std::uint8_t> bytes;bytes.reserve(16 + selected.size() + cached.size());
  ipc::append_be(bytes, 1, 2);ipc::append_be(bytes, 0, 2);
  ipc::append_be(bytes, selected.size(), 4);ipc::append_be(bytes, cached.size(), 4);ipc::append_be(bytes, 0, 4);
  bytes.insert(bytes.end(), selected.begin(), selected.end());bytes.insert(bytes.end(), cached.begin(), cached.end());return bytes;
}
std::array<std::uint8_t, 16> encode_cache_receipt(std::uint16_t status, std::uint64_t revision) {
  if (status > 3) throw ipc::ProtocolError();
  std::array<std::uint8_t, 16> bytes{};bytes[1] = 1;bytes[3] = static_cast<std::uint8_t>(status);
  for (unsigned n = 0; n < 8; ++n) bytes[8 + n] = static_cast<std::uint8_t>(revision >> ((7U - n) * 8U));
  return bytes;
}
CacheReceipt decode_cache_receipt(compat::span<const std::uint8_t> bytes, std::uint16_t maximum_status) {
  if (bytes.size() != 16 || maximum_status > 3 || ipc::read_be(bytes.first(2)) != 1 || ipc::read_be(bytes.subspan(4, 4)))
    throw ipc::ProtocolError();
  const auto status = ipc::read_be(bytes.subspan(2, 2));if (status > maximum_status) throw ipc::ProtocolError();
  return {static_cast<std::uint16_t>(status), ipc::read_be(bytes.subspan(8, 8))};
}
}
