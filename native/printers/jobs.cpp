#include "jobs.hpp"

namespace bridge::printers {
namespace {
struct BackendCall {
  bool &active;
  explicit BackendCall(bool &value) noexcept : active(value) { active = true; }
  ~BackendCall() { active = false; }
  BackendCall(const BackendCall &) = delete;
  BackendCall &operator=(const BackendCall &) = delete;
};
}
Jobs::Jobs(const ipc::printers::Selection &selection, Backend &backend) : backend_(backend) {
  ipc::printers::validate(selection);
  selection_ = std::make_unique<const ipc::printers::Selection>(selection);
}
Jobs::~Jobs() { (void)shutdown(); }
Jobs::Slot *Jobs::find(std::uint16_t printer, std::uint32_t id) noexcept {
  if (printer >= selection_->count || !id) return nullptr;
  for (auto &slot : slots_)
    if (slot.state != State::empty && slot.printer == printer && slot.id == id) return &slot;
  return nullptr;
}
void Jobs::release(Slot &slot) noexcept {
  slot = {};
  --active_jobs_;
}
Status Jobs::abort(Slot &slot) noexcept {
  if (slot.token) {
    BackendCall call(in_backend_);
    if (backend_.abort(slot.token) == Outcome::ok) {
      release(slot);
      return Status::ok;
    }
  }
  slot.state = State::uncertain;
  return Status::uncertain;
}
Result Jobs::open(std::uint16_t printer) noexcept {
  if (closed_) return {Status::closed};
  if (in_backend_) return {Status::busy};
  if (printer >= selection_->count) return {Status::invalid};
  if (retired_) return {Status::unavailable};
  if (active_jobs_ >= selection_->max_active_jobs) return {Status::busy};
  Slot *reserved = nullptr;
  for (auto &slot : slots_) if (slot.state == State::empty) { reserved = &slot;break; }
  if (!reserved) return {Status::busy};
  const auto id = detail::next_job_id(sequence_);
  if (!id) return {Status::unavailable};
  *reserved = {State::active, printer, id, 0, 0};
  ++active_jobs_; // Ownership is reserved before an OS job may be created.
  OpenResult opened{Outcome::uncertain, 0};
  {
    BackendCall call(in_backend_);
    opened = backend_.open(selection_->printers[printer]);
  }
  if (opened.outcome == Outcome::failed && !opened.token) {
    release(*reserved);
    return {Status::io};
  }
  bool duplicate = false;
  for (const auto &slot : slots_)
    if (&slot != reserved && slot.state != State::empty && opened.token && slot.token == opened.token)
      duplicate = true;
  if (!opened.token || duplicate) {
    // No safe token exists for cleanup; never abort somebody else's live job.
    reserved->state = State::uncertain;
    retired_ = true;
    return {Status::uncertain, id};
  }
  reserved->token = opened.token;
  if (opened.outcome != Outcome::ok) {
    reserved->state = State::uncertain;
    return {Status::uncertain, id};
  }
  return {Status::ok, id};
}
Result Jobs::write(std::uint16_t printer, std::uint32_t id, compat::span<const std::uint8_t> bytes) noexcept {
  if (closed_) return {Status::closed};
  if (in_backend_) return {Status::busy};
  auto *slot = find(printer, id);
  if (!slot || bytes.size() > maximum_write_bytes) return {Status::invalid};
  if (retired_) return {Status::unavailable, id};
  if (slot->state == State::uncertain) return {Status::uncertain, id};
  if (slot->state != State::active) return {Status::io, id};
  if (bytes.empty()) return {Status::ok, id}; // Validate authority, without an OS mutation or charge.
  if (bytes.size() > selection_->max_job_bytes - slot->charged_bytes ||
      bytes.size() > selection_->max_total_bytes - charged_bytes_) {
    slot->state = State::failed;
    return {Status::quota, id};
  }
  slot->charged_bytes += bytes.size();
  charged_bytes_ += bytes.size(); // Admit the full attempt before OS IO.
  WriteResult written{Outcome::uncertain, 0};
  {
    BackendCall call(in_backend_);
    written = backend_.write(slot->token, bytes);
  }
  if (written.accepted_bytes > bytes.size()) {
    retired_ = true;
    slot->state = State::uncertain;
    return {Status::uncertain, id};
  }
  if (written.outcome == Outcome::ok && written.accepted_bytes == bytes.size())
    return {Status::ok, id, written.accepted_bytes};
  if (written.outcome == Outcome::ok || written.outcome == Outcome::failed) {
    slot->state = State::failed;
    return {Status::io, id, written.accepted_bytes};
  }
  slot->state = State::uncertain;
  return {Status::uncertain, id, written.accepted_bytes};
}
Result Jobs::finish(std::uint16_t printer, std::uint32_t id) noexcept {
  if (closed_) return {Status::closed};
  if (in_backend_) return {Status::busy};
  auto *slot = find(printer, id);
  if (!slot) return {Status::invalid};
  if (slot->state == State::uncertain) return {Status::uncertain, id};
  if (retired_ && slot->state == State::active) slot->state = State::failed;
  if (slot->state == State::failed) return {abort(*slot) == Status::ok ? Status::io : Status::uncertain, id};
  Outcome finished = Outcome::uncertain;
  {
    BackendCall call(in_backend_);
    finished = backend_.finish(slot->token);
  }
  if (finished == Outcome::ok) { release(*slot);return {Status::ok, id}; }
  if (finished == Outcome::failed) {
    slot->state = State::failed;
    return {abort(*slot) == Status::ok ? Status::io : Status::uncertain, id};
  }
  slot->state = State::uncertain;
  return {Status::uncertain, id};
}
Result Jobs::cancel(std::uint16_t printer, std::uint32_t id) noexcept {
  if (closed_) return {Status::closed};
  if (in_backend_) return {Status::busy};
  auto *slot = find(printer, id);
  return slot ? Result{abort(*slot), id} : Result{Status::invalid};
}
ShutdownResult Jobs::shutdown() noexcept {
  if (in_backend_) return {Status::busy, active_jobs_};
  if (!closed_) {
    closed_ = true;
    for (auto &slot : slots_) if (slot.state != State::empty) (void)abort(slot);
  }
  return {active_jobs_ ? Status::uncertain : Status::ok, active_jobs_};
}
Snapshot Jobs::snapshot() const noexcept {
  std::size_t uncertain = 0;
  for (const auto &slot : slots_) if (slot.state == State::uncertain) ++uncertain;
  return {active_jobs_, uncertain, charged_bytes_, closed_, retired_};
}
} // namespace bridge::printers
