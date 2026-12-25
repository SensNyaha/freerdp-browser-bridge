#include "linux_serial.hpp"
#include "rdpdr_wire.hpp"
#include <cerrno>
#include <fcntl.h>
#include <poll.h>
#include <sys/ioctl.h>
#include <unistd.h>

namespace bridge::ports {
namespace {
struct Speed { std::uint32_t baud; speed_t native; };
constexpr Speed speeds[] = {{1200, B1200}, {2400, B2400}, {4800, B4800}, {9600, B9600},
                            {19200, B19200}, {38400, B38400}, {57600, B57600},
                            {115200, B115200}, {230400, B230400}};
constexpr std::uint32_t handle = 1;
constexpr tcflag_t widths[] = {CS5, CS6, CS7, CS8};
constexpr tcflag_t parity[] = {0, PARENB | PARODD, PARENB, PARENB | PARODD | CMSPAR, PARENB | CMSPAR};
constexpr tcflag_t line_mask = CSIZE | CSTOPB | PARENB | PARODD | CMSPAR;
ControlResult line_settings(int fd, const detail::SerialApi &api, termios &settings,
                            Control code, compat::span<const std::uint8_t> input,
                            compat::span<std::uint8_t> output) noexcept {
  const auto flags = settings.c_cflag;
  if (code == Control::get_line && input.empty() && output.size() == 3) {
    for (unsigned i = 0; i < 4; ++i)
      if ((flags & CSIZE) == widths[i]) output[2] = static_cast<std::uint8_t>(i + 5);
    output[0] = !(flags & CSTOPB) ? 0 : (output[2] == 5 ? 1 : 2);
    output[1] = !(flags & PARENB) ? 0 : static_cast<std::uint8_t>(
        ((flags & CMSPAR) ? 2 : 0) + ((flags & PARODD) ? 1 : 2));
    return valid_line(output) ? ControlResult{Outcome::ok, 3} : ControlResult{};
  }
  if (code != Control::set_line || !valid_line(input) || !output.empty()) return {};
  const auto desired = widths[input[2] - 5] | parity[input[1]] | (input[0] ? CSTOPB : 0);
  settings.c_cflag = (flags & ~line_mask) | desired;
  if (detail::serial_bounded([&] { return api.set(fd, TCSANOW, &settings); }) != 0)
    return {Outcome::uncertain, 0};
  // PTYs and physical drivers can silently coerce unsupported line profiles.
  termios actual{};
  if (detail::serial_bounded([&] { return api.get(fd, &actual); }) != 0 ||
      (actual.c_cflag & line_mask) != desired)
    return {Outcome::uncertain, 0};
  return {Outcome::ok, 0};
}
IoResult transferred(ssize_t n) noexcept {
  if (n >= 0) return {Outcome::ok, static_cast<std::size_t>(n)};
  if (errno == EAGAIN || errno == EWOULDBLOCK) return {Outcome::ok, 0};
  return {Outcome::uncertain, 0};
}
}

LinuxSerial::~LinuxSerial() { request_stop(); }
void LinuxSerial::request_stop() noexcept {
  stopped_ = true;
  if (active_) (void)close(handle);
  if (fd_ >= 0) {
    // TIOCNXCL affects the whole terminal, including other open descriptors.
    if (exclusive_) detail::serial_bounded([&] { return ::ioctl(fd_, TIOCNXCL); });
    (void)detail::serial_bounded([&] { return ::close(fd_); });
    fd_ = -1;
  }
}
OpenResult LinuxSerial::open() noexcept {
  if (fd_ < 0 || stopped_ || active_) return {};
  const auto flags = detail::serial_bounded([&] { return ::fcntl(fd_, F_GETFL); });
  const auto descriptor = detail::serial_bounded([&] { return ::fcntl(fd_, F_GETFD); });
  if (flags < 0 || descriptor < 0 || !(descriptor & FD_CLOEXEC) ||
      !(flags & O_NONBLOCK) || (flags & O_ACCMODE) != O_RDWR ||
      detail::serial_bounded([&] { return api_.get(fd_, &saved_); }) != 0)
    return {};
  auto raw = saved_;
  ::cfmakeraw(&raw);
  raw.c_cc[VMIN] = 0;
  raw.c_cc[VTIME] = 0;
  if (detail::serial_bounded([&] { return api_.set(fd_, TCSANOW, &raw); }) != 0)
    return {};
  active_ = true;
  return {Outcome::ok, handle};
}
bool LinuxSerial::ready(std::uint32_t id) const noexcept {
  return active_ && !stopped_ && id == handle;
}
IoResult LinuxSerial::read(std::uint32_t id, compat::span<std::uint8_t> bytes) noexcept {
  if (!ready(id) || bytes.size() > rdpdr::maximum_transfer) return {};
  pollfd state{fd_, POLLIN, 0};
  const auto result = ::poll(&state, 1, 0);
  if (result < 0 || (state.revents & (POLLERR | POLLHUP | POLLNVAL)))
    return {Outcome::uncertain, 0};
  if (!result) return {Outcome::ok, 0};
  return transferred(::read(fd_, bytes.data(), bytes.size()));
}
IoResult LinuxSerial::write(std::uint32_t id, compat::span<const std::uint8_t> bytes) noexcept {
  if (!ready(id) || bytes.size() > rdpdr::maximum_transfer) return {};
  return transferred(::write(fd_, bytes.data(), bytes.size()));
}
Outcome LinuxSerial::close(std::uint32_t id) noexcept {
  if (!active_ || id != handle) return Outcome::failed;
  active_ = false;
  if (detail::serial_bounded([&] { return api_.set(fd_, TCSANOW, &saved_); }) == 0)
    return Outcome::ok;
  stopped_ = true;
  return Outcome::uncertain;
}
ControlResult LinuxSerial::control(std::uint32_t id, Control code,
                                   compat::span<const std::uint8_t> input,
                                   compat::span<std::uint8_t> output) noexcept {
  if (!ready(id)) return {};
  termios settings{};
  if (detail::serial_bounded([&] { return api_.get(fd_, &settings); }) != 0)
    return {Outcome::uncertain, 0};
  if (code == Control::get_line || code == Control::set_line)
    return line_settings(fd_, api_, settings, code, input, output);
  if (code == Control::get_baud && input.empty() && output.size() == 4) {
    for (const auto speed : speeds) {
      if (speed.native != ::cfgetospeed(&settings)) continue;
      for (unsigned i = 0; i < 4; ++i)
        output[i] = static_cast<std::uint8_t>(speed.baud >> (8U * i));
      return {Outcome::ok, 4};
    }
  } else if (code == Control::set_baud && input.size() == 4 && output.empty()) {
    std::uint32_t baud = 0;
    for (unsigned i = 0; i < 4; ++i) baud |= std::uint32_t(input[i]) << (8U * i);
    for (const auto speed : speeds) {
      if (speed.baud != baud) continue;
      if (::cfsetispeed(&settings, speed.native) || ::cfsetospeed(&settings, speed.native))
        return {};
      if (detail::serial_bounded([&] { return api_.set(fd_, TCSANOW, &settings); }) != 0)
        return {Outcome::uncertain, 0};
      if (detail::serial_bounded([&] { return api_.get(fd_, &settings); }) != 0 ||
          ::cfgetospeed(&settings) != speed.native ||
          ::cfgetispeed(&settings) != speed.native) return {Outcome::uncertain, 0};
      return {Outcome::ok, 0};
    }
  }
  return {};
}
} // namespace bridge::ports
