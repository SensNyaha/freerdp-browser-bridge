#pragma once
#include "jobs.hpp"

namespace bridge::printers::rdpdr {
inline constexpr std::size_t maximum_transfer_bytes = 1024 * 1024;
inline constexpr std::size_t maximum_request_bytes = maximum_transfer_bytes + 32;
inline constexpr std::size_t maximum_reply_bytes = 5;
inline constexpr std::uint32_t printer_io_mask = 0x00000015;
enum class NtStatus : std::uint32_t {
  success = 0, unsuccessful = 0xc0000001, invalid_handle = 0xc0000008,
  invalid_parameter = 0xc000000d, disk_full = 0xc000007f,
  device_not_ready = 0xc00000a3, not_supported = 0xc00000bb,
  print_queue_full = 0xc00000c6, io_device_error = 0xc0000185,
};
struct Reply {
  NtStatus status = NtStatus::not_supported;
  std::array<std::uint8_t, maximum_reply_bytes> bytes{};
  std::size_t size = 0;
  bool malformed = false;
};
// One serialized RDP printer-device view. Requests/replies contain no host path.
// The core owns OS resources, including failed creates and uncertain closes.
// RDP FileIds reuse bounded slots after CLOSE; private core IDs never do.
// Lifecycle owner stops the backend and joins callbacks before Jobs::shutdown.
class Wire {
  Jobs &jobs_;
  const std::uint16_t printer_;
  std::array<std::uint32_t, ipc::printers::maximum_devices> handles_{};
  bool closed_ = false, failed_ = false, busy_ = false;
  Reply malformed() noexcept;
  Reply perform(std::uint32_t major, std::uint32_t file,
                compat::span<const std::uint8_t>) noexcept;
public:
  Wire(Jobs &jobs, std::uint16_t printer) noexcept : jobs_(jobs), printer_(printer) {}
  Wire(const Wire &) = delete;
  Wire &operator=(const Wire &) = delete;
  Reply request(std::uint32_t major, std::uint32_t minor, std::uint32_t file,
                compat::span<const std::uint8_t>) noexcept;
  // No OS IO or commit in the view's teardown. Jobs' lifecycle owner joins it.
  void close() noexcept { closed_ = true; }
};
}
