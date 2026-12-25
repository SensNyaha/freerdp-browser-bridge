#include "browser_spool.hpp"

namespace bridge::printers {
namespace {
bool valid_limits(const BrowserSpoolLimits &limits) noexcept {
  return limits.max_jobs > 0 && limits.max_jobs <= maximum_browser_spool_jobs &&
         limits.max_job_bytes > 0 && limits.max_total_bytes >= limits.max_job_bytes &&
         limits.max_job_bytes <= ipc::printers::maximum_job_bytes &&
         limits.max_total_bytes <= ipc::printers::maximum_total_bytes;
}
}

BrowserSpoolBackend::BrowserSpoolBackend(std::weak_ptr<files::Sandbox> spool, BrowserSpoolLimits limits)
    : spool_(std::move(spool)), limits_(limits) {
  if (spool_.expired() || !valid_limits(limits_))
    throw ipc::ProtocolError();
}

BrowserSpoolBackend::~BrowserSpoolBackend() {
  request_stop();
  for (auto &slot : slots_)
    if (slot.token) (void)abort(slot.token);
}

BrowserSpoolBackend::Slot *BrowserSpoolBackend::find(std::uint64_t token) noexcept {
  if (!token) return nullptr;
  for (auto &slot : slots_)
    if (slot.token == token) return &slot;
  return nullptr;
}

OpenResult BrowserSpoolBackend::open(const ipc::printers::Descriptor &) noexcept {
  if (stopping_.load(std::memory_order_acquire) || retired_ || retained_jobs_ >= limits_.max_jobs)
    return {Outcome::failed, 0};
  Slot *slot = nullptr;
  for (auto &candidate : slots_)
    if (!candidate.token) { slot = &candidate; break; }
  auto store = spool_.lock();
  if (!slot || !store) return {Outcome::failed, 0};
  files::ViewResult opened{};
  try {
    const auto created = store->begin_spool();
    if (created.status != files::StoreStatus::ok) return {Outcome::failed, 0};
    slot->token = created.info.id;
    ++retained_jobs_;
    opened = store->open_spool_writer(slot->token);
  } catch (...) {
    retired_ = true;
    return {Outcome::uncertain, slot->token};
  }
  if (opened.status != files::StoreStatus::ok) {
    if (abort(slot->token) != Outcome::ok) return {Outcome::uncertain, slot->token};
    return {Outcome::failed, 0};
  }
  slot->view = std::move(opened.view);
  return {Outcome::ok, slot->token};
}

WriteResult BrowserSpoolBackend::write(std::uint64_t token,
                                       compat::span<const std::uint8_t> bytes) noexcept {
  auto *slot = find(token);
  if (!slot || bytes.size() > maximum_write_bytes) return {Outcome::failed, 0};
  if (stopping_.load(std::memory_order_acquire) || retired_) return {Outcome::failed, 0};
  if (bytes.empty()) return {Outcome::ok, 0};
  if (bytes.size() > limits_.max_job_bytes - slot->offset ||
      bytes.size() > limits_.max_total_bytes - charged_bytes_)
    return {Outcome::failed, 0};
  charged_bytes_ += bytes.size();
  try {
    const auto result = slot->view.write(slot->offset, bytes);
    slot->offset += result.bytes;
    if (result.status == files::StoreStatus::ok && result.bytes == bytes.size())
      return {Outcome::ok, result.bytes};
    if (result.status == files::StoreStatus::disk_full || result.status == files::StoreStatus::limit ||
        result.status == files::StoreStatus::busy || result.status == files::StoreStatus::denied)
      return {Outcome::failed, result.bytes};
    retired_ = true;
    return {Outcome::uncertain, result.bytes};
  } catch (...) {
    retired_ = true;
    return {Outcome::uncertain, 0};
  }
}

Outcome BrowserSpoolBackend::finish(std::uint64_t token) noexcept {
  auto *slot = find(token);
  if (!slot) return Outcome::failed;
  if (stopping_.load(std::memory_order_acquire) || retired_) return Outcome::failed;
  slot->view.close();
  try {
    auto store = spool_.lock();
    if (!store || store->seal_spool(token, slot->offset) != files::StoreStatus::ok) {
      retired_ = true;
      return Outcome::uncertain;
    }
    std::lock_guard lock(completed_mutex_);
    if (completed_count_ >= limits_.max_jobs || !next_sequence_) {
      retired_ = true;
      return Outcome::uncertain;
    }
    const auto tail = (completed_head_ + completed_count_) % completed_.size();
    completed_[tail] = {token, slot->offset, next_sequence_++};
    ++completed_count_;
    *slot = {};
    return Outcome::ok;
  } catch (...) {
    retired_ = true;
    return Outcome::uncertain;
  }
}

Outcome BrowserSpoolBackend::abort(std::uint64_t token) noexcept {
  auto *slot = find(token);
  if (!slot) return Outcome::failed;
  slot->view.close();
  try {
    auto store = spool_.lock();
    if (!store || store->abort_spool(token) != files::StoreStatus::ok) {
      retired_ = true;
      return Outcome::uncertain;
    }
    *slot = {};
    --retained_jobs_;
    return Outcome::ok;
  } catch (...) {
    retired_ = true;
    return Outcome::uncertain;
  }
}

bool BrowserSpoolBackend::peek_completed(BrowserSpoolJob &job) const noexcept {
  std::lock_guard lock(completed_mutex_);
  if (!completed_count_) return false;
  job = completed_[completed_head_];
  return true;
}

bool BrowserSpoolBackend::acknowledge_completed(std::uint32_t sequence) noexcept {
  std::lock_guard lock(completed_mutex_);
  if (!completed_count_ || completed_[completed_head_].sequence != sequence) return false;
  completed_[completed_head_] = {};
  completed_head_ = (completed_head_ + 1) % completed_.size();
  --completed_count_;
  return true;
}

} // namespace bridge::printers
