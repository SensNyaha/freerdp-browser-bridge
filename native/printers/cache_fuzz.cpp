#include "cache_ipc.hpp"
#include <algorithm>
#include <cstdlib>

extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data, std::size_t size) {
  namespace p = bridge::printers::rdpdr;
  if (!size || size > p::maximum_cache_setup + 1) return 0;
  const auto selector = data[0] % 4U;
  const bridge::compat::span<const std::uint8_t> input{data + 1, size - 1};
  try {
    std::vector<std::uint8_t> output;
    if (selector == 0) {
      const auto result = p::parse_cache_event(input);
      if (result.status == p::CacheParseStatus::ok &&
          (result.event.config.size() > p::maximum_cache_blob || !result.event.name.size ||
           result.event.name.size > p::maximum_cache_name)) std::abort();
      return 0;
    }
    if (selector == 1) output = p::encode_cache_seed(p::decode_cache_seed(input));
    else if (selector == 2) {
      const auto setup = p::decode_cache_setup(input);
      output = p::encode_cache_setup(*setup.selection, *setup.seed);
    } else {
      const auto receipt = p::decode_cache_receipt(input, 3);
      const auto bytes = p::encode_cache_receipt(receipt.status, receipt.revision);
      output.assign(bytes.begin(), bytes.end());
    }
    if (!std::equal(output.begin(), output.end(), input.begin(), input.end())) std::abort();
  } catch (const bridge::ipc::ProtocolError &) {
  }
  return 0;
}
