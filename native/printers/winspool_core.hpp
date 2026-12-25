#pragma once
#include "jobs.hpp"

namespace bridge::printers::spool {
inline constexpr std::size_t helper_memory_bytes = 64U * 1024U * 1024U;
inline constexpr std::uint32_t helper_cpu_rate = 2000;
using Handle = std::uintptr_t;
struct Open { bool ok = false; Handle handle = 0; };
struct Written { bool ok = false; std::size_t bytes = 0; };
enum class Identity { owned_active, owned_terminal, absent, foreign, unknown };
// Blocking OS calls. Only the disposable print helper may own this interface.
// This is deliberately not a Backend: it does not provide an IO deadline.
class Api {
public:
  virtual ~Api() = default;
  virtual Open open(std::string_view queue) noexcept = 0;
  virtual bool spooling(Handle, std::string_view queue) noexcept = 0;
  // Zero does not confirm absence of a possibly created OS job.
  virtual std::uint32_t start(Handle, std::string_view document) noexcept = 0;
  virtual bool start_page(Handle) noexcept = 0;
  virtual Written write(Handle, compat::span<const std::uint8_t>) noexcept = 0;
  virtual bool end_page(Handle) noexcept = 0;
  virtual bool end(Handle) noexcept = 0;
  virtual Identity identity(Handle, std::uint32_t, std::string_view document) noexcept = 0;
  virtual bool cancel(Handle) noexcept = 0;
  virtual bool close(Handle) noexcept = 0;
};
struct Result { Outcome outcome = Outcome::failed; std::size_t bytes = 0; std::uint32_t job = 0; bool retired = false; };
bool valid_document(std::string_view) noexcept;
class Core {
  struct Slot {
    std::uint64_t token = 0, charged = 0;
    Handle handle = 0;
    std::uint32_t job = 0;
    ipc::printers::Text<64> document;
    bool failed = false, page = false, completed = false, poisoned = false, cancel_attempted = false;
  };
  Api &api_;
  std::array<Slot, 16> slots_{};
  std::uint64_t last_token_ = 0, charged_ = 0;
  bool retired_ = false;
  Slot *find(std::uint64_t) noexcept;
  Result release(Slot &) noexcept;
public:
  explicit Core(Api &api) noexcept : api_(api) {}
  // Process-scoped handles: destruction performs no potentially blocking OS IO.
  ~Core() = default;
  Core(const Core &) = delete;
  Core &operator=(const Core &) = delete;
  Result open(std::uint64_t token, const ipc::printers::Descriptor &, std::string_view document) noexcept;
  Result write(std::uint64_t, compat::span<const std::uint8_t>) noexcept;
  Result finish(std::uint64_t) noexcept;
  Result abort(std::uint64_t) noexcept;
  std::size_t active() const noexcept;
  bool retired() const noexcept { return retired_; }
  std::uint64_t charged() const noexcept { return charged_; }
};
} // namespace bridge::printers::spool
