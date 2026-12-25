#pragma once
#include "jobs.hpp"
#include <atomic>
#include <string>

namespace bridge::printers {
// Trusted process configuration only; never supplied by session JSON/RDP peers.
struct CupsOptions {
  std::string socket_path = "/run/cups/cups.sock";
  std::string user;
  std::uint32_t peer_uid = 0;
  std::uint32_t timeout_ms = 2000;
};
// Linux local scheduler adapter. A serialized owner performs operations; another
// thread may request_stop(). No implicit auth, redirect, replay or reconnect.
class CupsBackend final : public Backend {
  struct State;
  std::unique_ptr<State> state_;
public:
  explicit CupsBackend(const CupsOptions &);
  ~CupsBackend() override;
  CupsBackend(const CupsBackend &) = delete;
  CupsBackend &operator=(const CupsBackend &) = delete;
  OpenResult open(const ipc::printers::Descriptor &) noexcept override;
  WriteResult write(std::uint64_t, compat::span<const std::uint8_t>) noexcept override;
  Outcome finish(std::uint64_t) noexcept override;
  Outcome abort(std::uint64_t) noexcept override;
  // Interrupt normal IO and start one shared cleanup budget for all remaining
  // jobs. Repeated requests do not extend it; call before Jobs::shutdown().
  void request_stop() noexcept;
};
} // namespace bridge::printers
