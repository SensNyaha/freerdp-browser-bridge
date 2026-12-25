#pragma once
#include "backend.hpp"
#include "linux_serial_api.hpp"
#include <string_view>
#include <termios.h>

namespace bridge::ports {
struct SerialAdmission;
// Takes exclusive ownership of an already authorized descriptor. No path
// resolution, permission changes or descriptor sharing with other sessions.
// The physical descriptor lives for the binding, not one remote CREATE.
class LinuxSerial final : public Backend {
  friend SerialAdmission admit_linux_serial(std::string_view) noexcept;
  int fd_;
  detail::SerialApi api_;
  termios saved_{};
  bool active_ = false, stopped_ = false, exclusive_ = false;
  bool ready(std::uint32_t) const noexcept;
public:
  explicit LinuxSerial(int owned_fd, detail::SerialApi api = {}) noexcept
      : fd_(owned_fd), api_(api) {}
  ~LinuxSerial() override;
  OpenResult open() noexcept override;
  IoResult read(std::uint32_t, compat::span<std::uint8_t>) noexcept override;
  IoResult write(std::uint32_t, compat::span<const std::uint8_t>) noexcept override;
  Outcome close(std::uint32_t) noexcept override;
  ControlResult control(std::uint32_t, Control, compat::span<const std::uint8_t>,
                        compat::span<std::uint8_t>) noexcept override;
  void request_stop() noexcept override;
};
} // namespace bridge::ports
