#pragma once
#include "rdpdr_wire.hpp"
#include "windows_serial.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <thread>

namespace bridge::ports::test {
inline bool dedicated_loopback(std::string_view flag, std::string_view port) noexcept {
  return flag == "--confirm-dedicated-loopback" && port.substr(0, 3) == "COM" && com_number(port);
}

// Test-only local probe. No peer supplies the device, profile or bytes.
// A changing suffix distinguishes the current echo from an earlier run.
inline const char *check_loopback(Backend &backend) {
  using namespace std::chrono;
  using rdpdr::Status;
  using Header = std::array<std::uint8_t, 32>;
  rdpdr::Wire wire(backend, rdpdr::Kind::serial);
  std::array<std::uint8_t, 32> out{};
  const auto create = [&](std::uint8_t id) {
    const auto reply = wire.request(0, 0, Header{}, out);
    return reply.status == Status::success && reply.size == 5 && out[0] == id;
  };
  const auto control = [&](std::uint8_t id, Control code, auto &value, bool get) {
    std::array<std::uint8_t, 36> packet{};
    packet[get ? 0 : 4] = static_cast<std::uint8_t>(value.size());
    for (unsigned i = 0; i < 4; ++i)
      packet[8 + i] = static_cast<std::uint8_t>(static_cast<std::uint32_t>(code) >> (8U * i));
    if (!get) std::copy(value.begin(), value.end(), packet.begin() + 32);
    const auto size = get ? 0 : value.size();
    const auto reply = wire.request(14, id, {packet.data(), 32 + size}, out);
    const auto expected = get ? value.size() : 0;
    if (reply.status != Status::success || reply.size != 4 + expected || out[0] != expected)
      return false;
    if (get) std::copy_n(out.begin() + 4, expected, value.begin());
    return true;
  };
  std::array<std::uint8_t, 4> saved_baud{}, baud{0x80, 0x25}, actual_baud{};
  std::array<std::uint8_t, 3> saved_line{}, line{0, 0, 8}, actual_line{};
  if (!create(1) || !control(1, Control::get_baud, saved_baud, true) ||
      !control(1, Control::get_line, saved_line, true)) return "initial profile";
  if (!control(1, Control::set_baud, baud, false) || !control(1, Control::set_line, line, false) ||
      !control(1, Control::get_baud, actual_baud, true) || actual_baud != baud ||
      !control(1, Control::get_line, actual_line, true) || actual_line != line)
    return "9600 8N1 profile";

  std::array<std::uint8_t, 16> bytes{0, 13, 10, 0x11, 0x13, 0x80, 0xfe, 0xff};
  const auto stamp = static_cast<std::uint64_t>(steady_clock::now().time_since_epoch().count());
  for (unsigned i = 0; i < 8; ++i) bytes[8 + i] = static_cast<std::uint8_t>(stamp >> (8U * i));
  std::array<std::uint8_t, 32 + bytes.size()> packet{16};
  std::copy(bytes.begin(), bytes.end(), packet.begin() + 32);
  const auto written = wire.request(4, 1, packet, out);
  if (written.status != Status::success || written.size != 5 || out[0] != bytes.size())
    return "write";
  const auto deadline = steady_clock::now() + seconds(2);
  std::size_t offset = 0;
  while (offset < bytes.size()) {
    if (steady_clock::now() >= deadline) return "echo timeout";
    const auto read = wire.request(3, 1, Header{17}, out);
    if (read.status != Status::success || read.size != 4U + out[0]) return "read";
    if (out[0] > bytes.size() - offset ||
        !std::equal(out.begin() + 4, out.begin() + 4 + out[0], bytes.data() + offset))
      return "echo mismatch";
    offset += out[0];
    if (!out[0]) std::this_thread::sleep_for(milliseconds(5));
  }
  if (wire.request(2, 1, Header{}, out).status != Status::success || !create(2) ||
      wire.request(3, 1, Header{1}, out).status != Status::invalid_handle)
    return "handle lifetime";
  if (!control(2, Control::get_baud, actual_baud, true) || actual_baud != saved_baud ||
      !control(2, Control::get_line, actual_line, true) || actual_line != saved_line ||
      wire.request(2, 2, Header{}, out).status != Status::success)
    return "profile restore";
  return nullptr;
}
} // namespace bridge::ports::test
