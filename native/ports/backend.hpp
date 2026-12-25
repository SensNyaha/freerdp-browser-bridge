#pragma once
#include "../compat/span.hpp"
#include <cstdint>

namespace bridge::ports {
// One pre-bound port. The owner serializes operations and teardown.
// No request supplies an OS path. Implementations must bound their own IO.
enum class Outcome : std::uint8_t { ok = 0, failed = 1, uncertain = 2, cancelled = 3 };
// Only these wire controls from WinPR comm.h may reach a serial backend.
enum class Control : std::uint32_t {
  set_baud = 0x001b0004, get_baud = 0x001b0050,
  set_line = 0x001b000c, get_line = 0x001b0054
};
// SERIAL_LINE_CONTROL consists of StopBits, Parity and WordLength, in order.
// 1.5 stop bits apply only to 5-bit data, 2 only to 6..8-bit data.
inline bool valid_line(compat::span<const std::uint8_t> line) noexcept {
  return line.size() == 3 && line[0] <= 2 && line[1] <= 4 && line[2] >= 5 && line[2] <= 8 &&
         (line[0] == 0 || (line[2] == 5 ? line[0] == 1 : line[0] == 2));
}

struct OpenResult {
  Outcome outcome = Outcome::failed;
  std::uint32_t file_id = 0;
};

struct IoResult {
  Outcome outcome = Outcome::failed;
  std::size_t bytes = 0;
};

struct ControlResult {
  Outcome outcome = Outcome::failed;
  std::size_t bytes = 0;
};

class Backend {
public:
  virtual ~Backend() = default;
  Backend(const Backend &) = delete;
  Backend &operator=(const Backend &) = delete;
  // The backend's nonzero handle is private. Wire assigns its own FileId.
  virtual OpenResult open() noexcept = 0;
  virtual IoResult read(std::uint32_t file_id,
                        compat::span<std::uint8_t> bytes) noexcept = 0;
  virtual IoResult write(std::uint32_t file_id,
                         compat::span<const std::uint8_t> bytes) noexcept = 0;
  virtual Outcome close(std::uint32_t file_id) noexcept = 0;
  // Serial ioctl subset. Input/output layouts are owned by the device service;
  // unsupported codes return failed without touching the port.
  virtual ControlResult control(std::uint32_t file_id, Control code,
                                compat::span<const std::uint8_t> input,
                                compat::span<std::uint8_t> output) noexcept = 0;
  virtual void request_stop() noexcept = 0;

protected:
  Backend() = default;
};

// Default backend used until a platform port backend passes its own gates.
// Every operation refuses; no host path is opened. Construction is trivial.
class RefusingBackend final : public Backend {
public:
  OpenResult open() noexcept override;
  IoResult read(std::uint32_t, compat::span<std::uint8_t>) noexcept override;
  IoResult write(std::uint32_t, compat::span<const std::uint8_t>) noexcept override;
  Outcome close(std::uint32_t) noexcept override;
  ControlResult control(std::uint32_t, Control,
                        compat::span<const std::uint8_t>,
                        compat::span<std::uint8_t>) noexcept override;
  void request_stop() noexcept override {}
};
} // namespace bridge::ports
