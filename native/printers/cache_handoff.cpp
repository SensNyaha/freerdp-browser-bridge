#include "cache_handoff.hpp"
#include "../ipc/connection_config.hpp"

namespace bridge::printers::rdpdr {
namespace {
std::vector<std::uint8_t> bounded_copy(std::uint64_t id,compat::span<const std::uint8_t> input) {
  if (!id || input.size() < 84 || input.size() > maximum_cache_setup) throw ipc::ProtocolError();
  return {input.begin(),input.end()};
}
}
OwnedCacheSetup::OwnedCacheSetup(std::uint64_t id,compat::span<const std::uint8_t> input)
    : request(id),bytes(bounded_copy(id,input)) {
  try { setup = decode_cache_setup(bytes); }
  catch (...) { ipc::wipe(bytes);throw; }
}
OwnedCacheSetup::~OwnedCacheSetup() { ipc::wipe(bytes); }
bool CacheHandoff::prepare(std::uint32_t timeout) {
  std::lock_guard lock(mutex_);
  if (timeout < 100 || timeout > 10000 || timeout_ || stopping_ || ended_) return false;
  timeout_ = timeout;return true;
}
bool CacheHandoff::verified() {
  std::lock_guard lock(mutex_);
  if (!timeout_ || verified_ || stopping_ || ended_) return false;
  verified_ = true;deadline_ = std::chrono::steady_clock::now()+std::chrono::milliseconds(timeout_);
  return true;
}
bool CacheHandoff::supply(std::uint64_t id,compat::span<const std::uint8_t> bytes) {
  std::lock_guard lock(mutex_);
  if (!id || !verified_ || pending_ || taken_ || stopping_ || ended_ ||
      std::chrono::steady_clock::now() >= deadline_) return false;
  // The transport already checked its header before allocation. Recheck here
  // before making the single independent cross-thread copy.
  if (bytes.size() < 84 || bytes.size() > maximum_cache_setup) throw ipc::ProtocolError();
  pending_ = std::make_unique<OwnedCacheSetup>(id,bytes);
  if (std::chrono::steady_clock::now() >= deadline_) { pending_.reset();return false; }
  condition_.notify_all();return true;
}
std::unique_ptr<OwnedCacheSetup> CacheHandoff::take() {
  std::unique_lock lock(mutex_);
  if (!verified_ || taken_ || ended_) return {};
  condition_.wait_until(lock,deadline_,[&] { return pending_ || stopping_ || ended_; });
  taken_ = true;
  if (stopping_ || ended_ || std::chrono::steady_clock::now() >= deadline_) {
    pending_.reset();return {};
  }
  obtained_ = true;return std::move(pending_);
}
bool CacheHandoff::activate() {
  std::lock_guard lock(mutex_);
  if (!obtained_ || active_ || stopping_ || ended_ || std::chrono::steady_clock::now() >= deadline_) return false;
  active_ = true;return true;
}
bool CacheHandoff::commit(std::uint64_t id,CacheReceipt receipt) {
  std::lock_guard lock(mutex_);
  if (!active_ || ended_ || count_ == commits_.size() || !id ||
      last_commit_ == UINT64_MAX || id != last_commit_+1 || receipt.status > 1 || !receipt.revision) return false;
  commits_[(head_+count_)%commits_.size()] = CacheCommit{id,receipt};
  ++count_;last_commit_ = id;return true;
}
std::optional<CacheCommit> CacheHandoff::poll() {
  std::lock_guard lock(mutex_);
  if (!count_) return {};
  auto result = commits_[head_];commits_[head_].reset();
  head_ = (head_+1)%commits_.size();--count_;return result;
}
void CacheHandoff::stop() noexcept {
  std::lock_guard lock(mutex_);stopping_ = true;condition_.notify_all();
}
void CacheHandoff::finish() noexcept {
  std::lock_guard lock(mutex_);ended_ = true;pending_.reset();
  for (auto &entry : commits_) entry.reset();
  count_ = 0;condition_.notify_all();
}
}
