#pragma once
#include "backend.hpp"

namespace bridge::ports::rdpdr {
inline constexpr std::size_t maximum_transfer = 65536;
enum class Kind { serial, parallel };
enum class Status : std::uint32_t {
  success = 0, invalid_handle = 0xc0000008, invalid_parameter = 0xc000000d,
  access_denied = 0xc0000022, buffer_too_small = 0xc0000023,
  sharing_violation = 0xc0000043, device_not_ready = 0xc00000a3,
  not_supported = 0xc00000bb, io_device_error = 0xc0000185,
};
struct Reply {
  Status status;
  std::size_t size;
};

// Bounded counters for observed remote port activity. Access them only on
// the serialized owner or after channel retirement.
struct Activity {
  std::uint32_t opened = 0;
  std::uint32_t used = 0;
  std::uint32_t retired_on_io_error = 0;
  std::uint32_t closed = 0;
  std::uint32_t cancelled_io = 0;
};

// One serialized device view, borrowed backend, no queue or payload ownership.
// The caller supplies separate request and reply storage. Only reply.size
// bytes may be returned to the peer. The backend outlives this view.
class Wire {
  Backend &backend_;
  const Kind kind_;
  std::uint32_t handle_ = 0, generation_ = 0;
  bool stopped_ = false;
  bool is_open_ = false, used_ = false;
  Activity activity_{};
  void record_close() noexcept;
public:
  Wire(Backend &backend, Kind kind) noexcept : backend_(backend), kind_(kind) {}
  Wire(const Wire &) = delete;
  Wire &operator=(const Wire &) = delete;
  ~Wire() { shutdown(); }
  Activity activity() const noexcept { return activity_; }
  Reply request(std::uint32_t major, std::uint32_t file,
                compat::span<const std::uint8_t> input,
                compat::span<std::uint8_t> output) noexcept;
  // SERVER_ANNOUNCE starts a new device epoch. Never recycle a previous FileId.
  bool reset() noexcept;
  void shutdown() noexcept;
};
} // namespace bridge::ports::rdpdr
