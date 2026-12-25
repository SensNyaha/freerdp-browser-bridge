#pragma once
#include "cache_ipc.hpp"
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <optional>

namespace bridge::printers::rdpdr {
struct OwnedCacheSetup {
  const std::uint64_t request;
  std::vector<std::uint8_t> bytes;
  CacheSetup setup;
  OwnedCacheSetup(std::uint64_t, compat::span<const std::uint8_t>);
  ~OwnedCacheSetup();
  OwnedCacheSetup(const OwnedCacheSetup &) = delete;
  OwnedCacheSetup &operator=(const OwnedCacheSetup &) = delete;
};
struct CacheCommit { std::uint64_t sequence; CacheReceipt receipt; };
// Control thread supplies one bounded copied setup only after the RDP owner
// verifies TLS. The RDP owner consumes it and all commits. Stop wakes setup
// waiters but keeps bounded commit delivery alive through graceful drain.
class CacheHandoff {
  mutable std::mutex mutex_;
  std::condition_variable condition_;
  std::unique_ptr<OwnedCacheSetup> pending_;
  std::array<std::optional<CacheCommit>,maximum_pending_cache_events> commits_{};
  std::size_t head_ = 0, count_ = 0;
  std::uint64_t last_commit_ = 0;
  std::uint32_t timeout_ = 0;
  std::chrono::steady_clock::time_point deadline_{};
  bool verified_ = false, taken_ = false, obtained_ = false, active_ = false, stopping_ = false, ended_ = false;
public:
  bool prepare(std::uint32_t);
  bool verified();
  bool supply(std::uint64_t,compat::span<const std::uint8_t>);
  std::unique_ptr<OwnedCacheSetup> take();
  bool activate();
  bool commit(std::uint64_t,CacheReceipt);
  std::optional<CacheCommit> poll();
  void stop() noexcept;
  void finish() noexcept;
};
}
