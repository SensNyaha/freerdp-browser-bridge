#pragma once
#include "cache_wire.hpp"
#include "../ipc/output_dispatcher.hpp"
#include <thread>

namespace bridge::printers::rdpdr {
enum class CacheFlush { idle, sent, busy, failed };
// Serialized RDP-owner handoff. A sender may borrow bytes only for the duration
// of its call; accepted means an independent owned copy, not a cache commit.
class CacheOutbox {
  std::array<std::optional<ipc::Packet>, maximum_pending_cache_events> records_{};
  const std::thread::id thread_ = std::this_thread::get_id();
  std::size_t head_ = 0, count_ = 0, bytes_ = 0;
  std::uint64_t last_ = 0;
  bool busy_ = false, failed_ = false;
public:
  using Send = std::function<ipc::DispatchAdmission(ipc::Kind,std::uint64_t,compat::span<const std::uint8_t>)>;
  ~CacheOutbox();
  CacheOutbox() = default;
  CacheOutbox(const CacheOutbox &) = delete;
  CacheOutbox &operator=(const CacheOutbox &) = delete;
  bool enqueue(std::uint64_t, compat::span<const std::uint8_t>) noexcept;
  CacheFlush flush_one(const Send &) noexcept;
  std::size_t pending() const noexcept { return count_; }
  std::size_t bytes() const noexcept { return bytes_; }
  bool failed() const noexcept { return failed_; }
};
}
