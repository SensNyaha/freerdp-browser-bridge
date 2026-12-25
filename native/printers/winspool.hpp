#pragma once
#ifdef _WIN32
#include "jobs.hpp"
#include <cstdint>
#include <string>
namespace bridge::printers {
// Trusted local installation path only. Never configured through a session.
struct WinspoolOptions {
  std::wstring helper_executable;
  std::uint32_t timeout_ms = 2000, startup_ms = 5000;
};
using WinspoolSnapshot = BackendResourceSnapshot;
class WinspoolBackend final : public Backend {
  struct State;
  std::unique_ptr<State> state_;
public:
  explicit WinspoolBackend(const WinspoolOptions &);
  ~WinspoolBackend() override;
  WinspoolBackend(const WinspoolBackend &) = delete;
  WinspoolBackend &operator=(const WinspoolBackend &) = delete;
  OpenResult open(const ipc::printers::Descriptor &) noexcept override;
  WriteResult write(std::uint64_t, compat::span<const std::uint8_t>) noexcept override;
  Outcome finish(std::uint64_t) noexcept override;
  Outcome abort(std::uint64_t) noexcept override;
  // Serialized owner; a different thread may request_stop(). One cleanup budget
  // covers Jobs::shutdown(), followed by close(). No replay/restart after failure.
  void request_stop() noexcept;
  bool close() noexcept;
  // Owner-thread only; never race this with a backend call or close().
  WinspoolSnapshot snapshot() const noexcept;
  BackendResourceSnapshot resource_snapshot() const noexcept override { return snapshot(); }
};
} // namespace bridge::printers
#endif
