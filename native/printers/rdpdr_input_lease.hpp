#pragma once
#include "rdpdr_print_wire.hpp"
#include <freerdp/channels/rdpdr.h>
#include <algorithm>
#include <optional>

namespace bridge::printers::rdpdr {
struct QueuedIrpLease {
  wStream *input = nullptr;
  wStreamPool *reply_pool = nullptr;
  std::array<std::uint8_t, 16> header{};

  // Caller first validates the SDK graph and reserves a bounded ledger slot.
  // Originals remain unchanged until every allocation/copy has succeeded.
  static std::optional<QueuedIrpLease> detach(IRP &irp) noexcept {
    if (!irp.input || !irp.output || irp.input == irp.output || !irp.input->count || !irp.output->count ||
        Stream_GetPosition(irp.input) > Stream_Length(irp.input) ||
        Stream_GetPosition(irp.output) != 16 || Stream_Capacity(irp.output) < 16) return {};
    const auto size = Stream_GetRemainingLength(irp.input);
    if (size > maximum_request_bytes) return {};
    auto *owned = Stream_New(nullptr, (std::max)(std::size_t{1}, size));
    if (!owned) return {};
    if (size) Stream_Write(owned, Stream_ConstPointer(irp.input), size);
    Stream_SealLength(owned);
    if (!Stream_SetPosition(owned, 0)) {
      std::fill_n(Stream_Buffer(owned), Stream_Capacity(owned), std::uint8_t{0});
      Stream_Free(owned, TRUE);return {};
    }
    QueuedIrpLease result;result.input = owned;result.reply_pool = irp.output->pool;
    std::copy_n(Stream_Buffer(irp.output), result.header.size(), result.header.begin());
    // Pinned Stream_New starts at count 1: transfer it, do not add another ref.
    auto *original_input = irp.input;auto *original_output = irp.output;
    irp.input = owned;irp.output = nullptr;
    Stream_Release(original_input);Stream_Release(original_output);
    return result;
  }
  bool matches(const IRP &irp) const noexcept { return input && irp.input == input && !irp.output; }
  // Only after dispatcher completion or actual IO-thread join.
  bool wipe(const IRP &irp) const noexcept {
    if (!matches(irp)) return false;
    std::fill_n(Stream_Buffer(input), Stream_Capacity(input), std::uint8_t{0});return true;
  }
  // Called on the main owner while the original SDK pool is still alive.
  bool prepare_reply(IRP &irp) const noexcept {
    if (!matches(irp)) return false;
    auto *output = reply_pool ? StreamPool_Take(reply_pool, 16 + maximum_reply_bytes)
                              : Stream_New(nullptr, 16 + maximum_reply_bytes);
    if (!output) return false;
    if (Stream_Capacity(output) < 16 + maximum_reply_bytes || !Stream_SetPosition(output, 0)) {
      Stream_Release(output);return false;
    }
    Stream_Write(output, header.data(), header.size());irp.output = output;return true;
  }
};
}
