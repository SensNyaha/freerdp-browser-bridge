#include "rdpdr_print_wire.hpp"
#include <algorithm>

namespace bridge::printers::rdpdr {
namespace {
std::uint32_t little(compat::span<const std::uint8_t> bytes, std::size_t at) noexcept {
  return std::uint32_t(bytes[at]) | std::uint32_t(bytes[at + 1]) << 8U |
      std::uint32_t(bytes[at + 2]) << 16U | std::uint32_t(bytes[at + 3]) << 24U;
}
Reply response(NtStatus status, std::size_t size, std::uint32_t value = 0) noexcept {
  Reply result;result.status = status;result.size = size;
  if (size >= 4) for (unsigned i = 0; i < 4; ++i) result.bytes[i] = static_cast<std::uint8_t>(value >> (i * 8U));
  return result;
}
NtStatus mapped(Status status) noexcept {
  switch (status) {
  case Status::ok: return NtStatus::success;
  case Status::invalid: return NtStatus::invalid_handle;
  case Status::quota: return NtStatus::disk_full;
  case Status::busy: return NtStatus::print_queue_full;
  case Status::closed:
  case Status::unavailable: return NtStatus::device_not_ready;
  case Status::io:
  case Status::uncertain: return NtStatus::io_device_error;
  }
  return NtStatus::unsuccessful;
}
}
Reply Wire::malformed() noexcept {
  failed_ = true;Reply reply;reply.status = NtStatus::invalid_parameter;reply.malformed = true;return reply;
}
Reply Wire::request(std::uint32_t major, std::uint32_t minor, std::uint32_t file,
                    compat::span<const std::uint8_t> bytes) noexcept {
  // MinorFunction has no printer operation meaning (MS-RDPEFS 2.2.1.4).
  (void)minor;
  if (closed_ || failed_ || busy_) return response(NtStatus::device_not_ready, major == 4 ? 5 : 4);
  if (bytes.size() > maximum_request_bytes) return malformed();
  busy_ = true;
  struct Done { bool &busy;~Done() { busy = false; } } done{busy_};
  return perform(major, file, bytes);
}
Reply Wire::perform(std::uint32_t major, std::uint32_t file,
                    compat::span<const std::uint8_t> bytes) noexcept {
  if (major == 0) {
    // MS-RDPEPC 2.2.2.7: the six unused fields accept arbitrary values;
    // PathLength is zero. Never interpret one as a queue, path or backend.
    if (bytes.size() != 32 || little(bytes, 28)) return malformed();
    std::size_t slot = 0;
    while (slot < handles_.size() && handles_[slot]) ++slot;
    if (slot == handles_.size()) return response(NtStatus::print_queue_full, 4);
    const auto opened = jobs_.open(printer_);
    if (opened.status != Status::ok) return response(mapped(opened.status), 4);
    handles_[slot] = opened.id;
    return response(NtStatus::success, 4, static_cast<std::uint32_t>(slot + 1));
  }
  if (major == 2 || major == 4) {
    if (bytes.size() < 32) return malformed();
    std::uint32_t length = 0;
    if (major == 2) {
      if (bytes.size() != 32) return malformed(); // CLOSE padding is ignored.
    } else {
      length = little(bytes, 0);
      if (length > maximum_transfer_bytes || bytes.size() != 32 + length) return malformed();
      // Printer Offset and 20-byte padding are unused, even when nonzero.
    }
    const auto width = major == 4 ? std::size_t{5} : std::size_t{4};
    if (!file || file > handles_.size() || !handles_[file - 1]) return response(NtStatus::invalid_handle, width);
    const auto id = handles_[file - 1];
    if (major == 2) {
      const auto finished = jobs_.finish(printer_, id);
      handles_[file - 1] = 0; // The core retains any unconfirmed OS resource.
      return response(mapped(finished.status), 4);
    }
    if (!length) return response(mapped(jobs_.write(printer_, id, {}).status), 5);
    std::size_t accepted = 0;
    while (accepted < length) {
      const auto count = (std::min)(maximum_write_bytes, static_cast<std::size_t>(length) - accepted);
      const auto written = jobs_.write(printer_, id, bytes.subspan(32 + accepted, count));
      accepted += written.accepted_bytes;
      if (written.status != Status::ok) return response(mapped(written.status), 5, static_cast<std::uint32_t>(accepted));
    }
    return response(NtStatus::success, 5, static_cast<std::uint32_t>(accepted));
  }
  return response(NtStatus::not_supported, major == 14 || major == 3 ? 4 : 0);
}
}
