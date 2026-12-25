#pragma once

#include "jobs.hpp"
#include "../files/sandbox.hpp"
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <mutex>

namespace bridge::printers {

inline constexpr std::size_t maximum_browser_spool_jobs = 64;

struct BrowserSpoolJob {
  files::NativeFileId file_id = 0;
  std::uint64_t size = 0;
  std::uint32_t sequence = 0;
};

struct BrowserSpoolLimits {
  std::uint32_t max_jobs = 64;
  std::uint64_t max_job_bytes = 64 * 1024 * 1024;
  std::uint64_t max_total_bytes = 256 * 1024 * 1024;
};

// Stores completed print jobs in a private, per-session sandbox supplied by the
// worker. It never accepts a host path or a remote filename. Completion notices
// are fixed-size metadata; the job body stays in the file service until the
// session runtime is retired.
class BrowserSpoolBackend final : public Backend {
  struct Slot {
    std::uint64_t token = 0;
    std::uint64_t offset = 0;
    files::FileView view{};
  };

  std::weak_ptr<files::Sandbox> spool_;
  BrowserSpoolLimits limits_;
  std::array<Slot, ipc::printers::maximum_devices> slots_{};
  std::array<BrowserSpoolJob, maximum_browser_spool_jobs> completed_{};
  mutable std::mutex completed_mutex_;
  std::atomic<bool> stopping_{false};
  std::uint32_t next_sequence_ = 1;
  std::uint32_t retained_jobs_ = 0;
  std::uint64_t charged_bytes_ = 0;
  std::size_t completed_head_ = 0;
  std::size_t completed_count_ = 0;
  bool retired_ = false;

  Slot *find(std::uint64_t) noexcept;

public:
  explicit BrowserSpoolBackend(std::weak_ptr<files::Sandbox>, BrowserSpoolLimits = {});
  ~BrowserSpoolBackend() override;
  BrowserSpoolBackend(const BrowserSpoolBackend &) = delete;
  BrowserSpoolBackend &operator=(const BrowserSpoolBackend &) = delete;

  OpenResult open(const ipc::printers::Descriptor &) noexcept override;
  WriteResult write(std::uint64_t, compat::span<const std::uint8_t>) noexcept override;
  Outcome finish(std::uint64_t) noexcept override;
  Outcome abort(std::uint64_t) noexcept override;
  void request_stop() noexcept { stopping_.store(true, std::memory_order_release); }

  // Peek/ack keeps a notice owned until the worker IPC queue accepted it.
  bool peek_completed(BrowserSpoolJob &) const noexcept;
  bool acknowledge_completed(std::uint32_t sequence) noexcept;
  std::uint32_t retained_jobs() const noexcept { return retained_jobs_; }
  std::uint64_t charged_bytes() const noexcept { return charged_bytes_; }
};

} // namespace bridge::printers
