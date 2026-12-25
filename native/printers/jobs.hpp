#pragma once
#include "../ipc/host_printers.hpp"
#include <limits>
#include <memory>

namespace bridge::printers {
inline constexpr std::size_t maximum_write_bytes = 65536;
enum class Outcome { ok, failed, uncertain };
enum class Status { ok, invalid, quota, busy, unavailable, io, uncertain, closed };
struct OpenResult { Outcome outcome;std::uint64_t token = 0; };
struct WriteResult { Outcome outcome;std::size_t accepted_bytes = 0; };
// Fixed scalar-only backend state. It contains no queue names, document data,
// paths, diagnostics or OS-owned text. Backends may expose platform resources
// through this shape to their serialized owner; ordinary backends return the
// all-zero unsupported snapshot.
struct BackendResourceSnapshot {
  std::size_t retained = 0, uncertain_jobs = 0;
  std::uint32_t helper_pid = 0, resource_error = 0;
  std::uint64_t helper_working_set_bytes = 0, helper_cpu_micros = 0;
  bool supported = false, resource_sample_valid = false;
  bool started = false, retired = false, joined = false, forced = false;
};

// Adapter tokens are nonzero and unique among live jobs. Failed open creates
// no resource; any possibly created resource needs an uncertain result/token.
// Successful finish/abort confirms release of native ownership, not paper output.
// Adapters check their OS results, bound blocking IO and contain exceptions.
class Backend {
public:
  virtual ~Backend() = default;
  virtual OpenResult open(const ipc::printers::Descriptor &) noexcept = 0;
  virtual WriteResult write(std::uint64_t, compat::span<const std::uint8_t>) noexcept = 0;
  virtual Outcome finish(std::uint64_t) noexcept = 0;
  virtual Outcome abort(std::uint64_t) noexcept = 0;
  virtual BackendResourceSnapshot resource_snapshot() const noexcept { return {}; }
};
struct Result { Status status;std::uint32_t id = 0;std::size_t accepted_bytes = 0; };
struct Snapshot {
  std::size_t active_jobs = 0, uncertain_jobs = 0;
  std::uint64_t charged_bytes = 0;
  bool closed = false, retired = false;
};
struct ShutdownResult { Status status;std::size_t retained_jobs = 0; };
namespace detail {
inline std::uint32_t next_job_id(std::uint64_t &sequence) noexcept {
  if (!sequence || sequence > (std::numeric_limits<std::uint32_t>::max)()) return 0;
  return static_cast<std::uint32_t>(sequence++);
}
}

// One serialized owner. Backend and its native resources outlive Jobs and all
// calls. No concurrent/reentrant mutation; snapshots are allowed in a callback.
// This core stores metadata only, allocates no payload buffers and enables no
// RDP channel. A session's charged bytes are cumulative admitted write attempts;
// finish/abort never refunds already admitted IO, including partial/unknown IO.
class Jobs {
  enum class State { empty, active, failed, uncertain };
  struct Slot {
    State state = State::empty;
    std::uint16_t printer = 0;
    std::uint32_t id = 0;
    std::uint64_t token = 0, charged_bytes = 0;
  };
  std::unique_ptr<const ipc::printers::Selection> selection_;
  Backend &backend_;
  std::array<Slot, ipc::printers::maximum_devices> slots_{};
  std::uint64_t sequence_ = 1, charged_bytes_ = 0;
  std::size_t active_jobs_ = 0;
  bool closed_ = false, retired_ = false, in_backend_ = false;
  Slot *find(std::uint16_t printer, std::uint32_t id) noexcept;
  void release(Slot &) noexcept;
  Status abort(Slot &) noexcept;

public:
  Jobs(const ipc::printers::Selection &, Backend &);
  ~Jobs();
  Jobs(const Jobs &) = delete;
  Jobs &operator=(const Jobs &) = delete;
  Jobs(Jobs &&) = delete;
  Jobs &operator=(Jobs &&) = delete;
  Result open(std::uint16_t printer) noexcept;
  // Empty writes validate live ownership without backend IO or quota charge.
  Result write(std::uint16_t printer, std::uint32_t id, compat::span<const std::uint8_t>) noexcept;
  Result finish(std::uint16_t printer, std::uint32_t id) noexcept;
  Result cancel(std::uint16_t printer, std::uint32_t id) noexcept;
  ShutdownResult shutdown() noexcept;
  Snapshot snapshot() const noexcept;
};
} // namespace bridge::printers
