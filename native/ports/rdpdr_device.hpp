#pragma once
#include "rdpdr_wire.hpp"
#include <array>
#include <atomic>
#include <memory>
#include <optional>
#include <string_view>
#include <thread>
#include <freerdp/channels/rdpdr.h>
#include <freerdp/freerdp.h>

namespace bridge::ports::rdpdr {
// One pre-bound device. The owner must retain the backend and this wrapper
// through the SDK's final Free. No path or driver is read from the SDK.
class Device final : private DEVICE {
  friend class Registration;
  rdpContext &context_;
  Wire wire_;
  std::array<char, 8> alias_{};
  const std::thread::id owner_;
  DEVMAN *manager_ = nullptr;
  std::atomic<bool> bound_{false}, busy_{false}, freed_{false};
  bool failed_ = false;
  const std::atomic<bool> *announced_ = nullptr;
  static UINT initialize(DEVICE *) noexcept;
  static UINT release(DEVICE *) noexcept;
  static UINT request(DEVICE *, IRP *) noexcept;
public:
  Device(rdpContext &, Backend &, Kind, std::string_view);
  ~Device();
  Device(const Device &) = delete;
  Device &operator=(const Device &) = delete;
  UINT install(PDEVICE_SERVICE_ENTRY_POINTS) noexcept;
  bool released() const noexcept { return !busy_ && (!bound_ || freed_); }
};

struct Binding {
  Kind kind;
  std::string_view alias;
  Backend &backend;
};

struct ActivitySummary {
  Activity serial;
  Activity parallel;
};

// Immutable roster for one SDK context. Backends and the announcement flag
// must outlive all registered callbacks, including final DEVICE.Free.
class Registration {
  struct Slot {
    std::unique_ptr<Device> device;
    RDPDR_DEVICE *descriptor = nullptr;
  };
  std::array<Slot, 32> slots_{};
  rdpContext &context_;
  const std::thread::id owner_;
  std::size_t count_ = 0, serial_ = 0;
  bool attempted_ = false, prepared_ = false;
  DEVMAN *manager_ = nullptr;
public:
  Registration(rdpContext &, compat::span<const Binding>);
  Registration(const Registration &) = delete;
  Registration &operator=(const Registration &) = delete;
  bool serial() const noexcept { return serial_ != 0; }
  bool parallel() const noexcept { return serial_ != count_; }
  bool released() const noexcept;
  // Read on the serialized owner after all registered devices are freed.
  // The report contains no aliases, FileIds or transferred data.
  std::optional<ActivitySummary> activity_after_release() const noexcept;
  bool ready_for(const rdpContext &) const noexcept;
  UINT configure_settings(const std::atomic<bool> &announced) noexcept;
  UINT configure_settings(const std::atomic<bool> &&) = delete;
  UINT install(Kind, PDEVICE_SERVICE_ENTRY_POINTS) noexcept;
};
} // namespace bridge::ports::rdpdr
