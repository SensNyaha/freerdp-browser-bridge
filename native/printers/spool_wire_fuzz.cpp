#include "spool_wire.hpp"
#include <algorithm>
#include <cstdlib>
extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data, std::size_t size) {
  namespace w = bridge::printers::spool::wire;
  if (!size || size > w::maximum_body + 1) return 0;
  const auto mode = data[0];const bridge::compat::span<const std::uint8_t> bytes(data + 1, size - 1);
  bridge::ipc::printers::Descriptor descriptor;bridge::ipc::printers::Text<64> document;
  try {
    if (mode < 2) {
      const auto header = w::decode_header(bytes, mode == 1);const auto encoded = w::encode_header(header);
      if (!std::equal(encoded.begin(), encoded.end(), bytes.begin(), bytes.end())) std::abort();
    } else if (mode == 2) {
      w::decode_open(bytes, descriptor, document);const auto encoded = w::encode_open(descriptor, document.view());
      if (encoded.size != bytes.size() || !std::equal(bytes.begin(), bytes.end(), encoded.bytes.begin())) std::abort();
    } else if (mode <= 8) {
      const auto op = static_cast<w::Op>(mode - 2);const auto result = w::decode_result(op, bytes);const auto encoded = w::encode_result(op, result);
      if (!std::equal(encoded.begin(), encoded.end(), bytes.begin(), bytes.end())) std::abort();
    }
  } catch (const bridge::ipc::ProtocolError &) {
    if (mode == 2 && (descriptor.queue.size || document.size)) std::abort();
  }
  return 0;
}
