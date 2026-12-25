#pragma once
#include "dispatch.hpp"
#include "cache_seed.hpp"
#include <freerdp/channels/rdpdr.h>
#include <freerdp/freerdp.h>

namespace bridge::printers::rdpdr {
struct InputLeaseStats {
  std::uint64_t copies = 0, copied_bytes = 0, max_copy_us = 0;
  std::size_t current_bytes = 0, peak_bytes = 0;
};
struct CacheSink {
  // Main owner only, nonblocking. True admits an independently owned copy of
  // the complete bounded body; it is NOT a commit acknowledgment. Context and
  // its private IO queue outlive Registration. No SDK calls from this callback.
  bool (*send)(void *, std::uint64_t, compat::span<const std::uint8_t>) noexcept = nullptr;
  void *context = nullptr;
};
struct CacheStats {
  std::uint64_t emitted = 0, acknowledged = 0, revision = 0;
  std::size_t pending = 0;
  bool failed = false;
};
struct CacheFence { std::uint64_t sequence = 0, revision = 0; };
// Inactive public SDK adapter. Construct/pump/shutdown on the RDP owner thread;
// keep registration alive through every final DEVICE.Free. Backend and signal
// contexts outlive this object. request_stop alone is thread-safe.
// Legacy construction refuses cache/config messages. A cached instance requires
// a bound external client owner, private ACKs and a final fence. This library
// still activates no worker capability or OS backend.
class Registration {
  struct Impl;
  std::unique_ptr<Impl> impl_;
public:
  Registration(rdpContext &, const ipc::printers::Selection &, Backend &, Signal stop,
               Signal wake = {}, std::uint32_t join_ms = 3000);
  Registration(rdpContext &, const ipc::printers::Selection &, const CacheSeed &, CacheSink,
               Backend &, Signal stop, Signal wake = {}, std::uint32_t join_ms = 3000);
  ~Registration();
  Registration(const Registration &) = delete;
  Registration &operator=(const Registration &) = delete;
  UINT install(PDEVICE_SERVICE_ENTRY_POINTS) noexcept;
  bool pump() noexcept;
  // Coalesced request for a backend-owner-thread scalar resource sample.
  bool request_resource_snapshot() noexcept;
  void request_stop() noexcept;
  UINT shutdown() noexcept;
  bool released() const noexcept;
  bool for_context(const rdpContext &) const noexcept;
  DispatchSnapshot snapshot() const noexcept;
  std::optional<InputLeaseStats> input_stats() const noexcept;
  UINT configure_settings() noexcept;
  bool acknowledge_cache(std::uint64_t sequence, std::uint64_t revision, bool accepted) noexcept;
  std::optional<CacheStats> cache_stats() const noexcept;
  // Only after shutdown retires SDK callbacks and every notice has an ACK.
  // The caller also joins private IO before disposing the registration/owner.
  std::optional<CacheFence> cache_fence() const noexcept;
};
}
