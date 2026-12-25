#pragma once
#include "linux_serial.hpp"
#include <cstdint>
#include <memory>
#include <string_view>

namespace bridge::ports {
// Why an allowlisted host device path was refused. Stable codes keep paths
// out of diagnostics and future audit events.
enum class AdmissionFailure : std::uint8_t {
  none = 0,
  invalid_path,
  not_found,
  not_directory,
  symlink,
  not_character_device,
  not_terminal,
  permission_denied,
  busy,
  io_error
};

struct SerialAdmission {
  std::unique_ptr<LinuxSerial> serial;
  AdmissionFailure failure = AdmissionFailure::none;
  explicit operator bool() const noexcept { return serial != nullptr; }
};

bool valid_linux_serial_path(std::string_view path) noexcept;
// Open one trusted absolute device path without following symlinks in any
// component. The path must name a terminal character device. Admission takes
// an exclusive advisory lock and TIOCEXCL hold for the lifetime of the
// returned backend, so a second session or cooperating process cannot open
// the same port. The caller owns the result; no path is stored or logged.
SerialAdmission admit_linux_serial(std::string_view path) noexcept;
} // namespace bridge::ports
