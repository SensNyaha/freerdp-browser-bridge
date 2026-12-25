#include "host_printers.hpp"
#include <algorithm>
#include <cstdlib>
extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data, std::size_t size) {
  using namespace bridge::ipc::printers;
  if (size > maximum_bytes) return 0;
  const bridge::compat::span<const std::uint8_t> input{data, size};
  try {
    const auto output = encode_selection(decode_selection(input));
    if (!std::equal(output.begin(), output.end(), input.begin(), input.end())) std::abort();
  } catch (const bridge::ipc::ProtocolError &) {
  }
  return 0;
}
