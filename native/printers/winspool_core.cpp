#include "winspool_core.hpp"

namespace bridge::printers::spool {
bool valid_document(std::string_view value) noexcept {
  constexpr std::string_view prefix = "freerdp-bridge-";
  if (value.size() != prefix.size() + 32 || value.substr(0, prefix.size()) != prefix) return false;
  for (const auto ch : value.substr(prefix.size()))
    if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return false;
  return true;
}
Core::Slot *Core::find(std::uint64_t token) noexcept {
  for (auto &slot : slots_) if (token && slot.token == token) return &slot;
  return nullptr;
}
Result Core::release(Slot &slot) noexcept {
  const auto job = slot.job;
  // Do not retry ClosePrinter with a possibly invalidated opaque handle.
  if (slot.poisoned || !api_.close(slot.handle)) {
    slot.poisoned = true;return {Outcome::uncertain, 0, job};
  }
  slot = {};return {Outcome::ok, 0, job};
}
Result Core::open(std::uint64_t token, const ipc::printers::Descriptor &descriptor, std::string_view document) noexcept {
  if (retired_ || !token || token <= last_token_ || !valid_document(document)) return {};
  try {
    ipc::printers::Selection selection{};selection.count = selection.max_active_jobs = 1;
    selection.max_job_bytes = selection.max_total_bytes = 1;selection.printers[0] = descriptor;
    ipc::printers::validate(selection);
    if (descriptor.queue.view().find(',') != std::string_view::npos) return {};
  } catch (...) { return {}; }
  Slot *slot = nullptr;
  for (auto &entry : slots_) if (!entry.token) { slot = &entry;break; }
  if (!slot) return {};
  last_token_ = token;slot->token = token;slot->document.assign(document);
  const auto opened = api_.open(descriptor.queue.view());
  slot->handle = opened.handle;
  if (!opened.handle) {
    if (opened.ok) { retired_ = slot->poisoned = true;return {Outcome::uncertain}; }
    *slot = {};return {};
  }
  for (const auto &other : slots_) if (&other != slot && other.handle == opened.handle) {
    retired_ = true;
    // Shared opaque ownership is impossible to resolve safely in this process.
    for (auto &entry : slots_) if (entry.handle == opened.handle) entry.poisoned = true;
    return {Outcome::uncertain};
  }
  if (!opened.ok || !api_.spooling(slot->handle, descriptor.queue.view())) {
    const auto closed = release(*slot);
    return {closed.outcome == Outcome::ok ? Outcome::failed : Outcome::uncertain};
  }
  slot->job = api_.start(slot->handle, document);
  if (!slot->job) {
    // A missing StartDocPrinter ID does not prove that the spooler did not
    // create a job. Close the known handle once, but retain unknown OS ownership.
    // Without an ID there is no authority for GetJob/AbortPrinter or a replay.
    slot->failed = slot->poisoned = true;
    if (api_.close(slot->handle)) slot->handle = 0;
    return {Outcome::uncertain};
  }
  if (!api_.start_page(slot->handle)) { slot->failed = true;return {Outcome::uncertain, 0, slot->job}; }
  slot->page = true;return {Outcome::ok, 0, slot->job};
}
Result Core::write(std::uint64_t token, compat::span<const std::uint8_t> bytes) noexcept {
  auto *slot = find(token);
  if (!slot || slot->failed || slot->poisoned || slot->completed || !slot->page || retired_ ||
      bytes.empty() || bytes.size() > maximum_write_bytes) return {};
  if (bytes.size() > ipc::printers::maximum_job_bytes - slot->charged ||
      bytes.size() > ipc::printers::maximum_total_bytes - charged_) {
    slot->failed = true;return {Outcome::failed, 0, slot->job};
  }
  slot->charged += bytes.size();charged_ += bytes.size();
  const auto written = api_.write(slot->handle, bytes);
  if (written.bytes > bytes.size()) { retired_ = true;slot->failed = true;return {Outcome::uncertain, 0, slot->job}; }
  if (!written.ok || written.bytes != bytes.size()) {
    slot->failed = true;return {Outcome::failed, written.bytes, slot->job};
  }
  return {Outcome::ok, written.bytes, slot->job};
}
Result Core::finish(std::uint64_t token) noexcept {
  auto *slot = find(token);
  if (!slot) return {};
  if (slot->poisoned || retired_) return {Outcome::uncertain, 0, slot->job};
  if (slot->failed || slot->completed || !slot->page) return {Outcome::failed, 0, slot->job};
  slot->failed = true; // No second commit attempt after any OS completion result.
  if (!api_.end_page(slot->handle)) return {Outcome::failed, 0, slot->job};
  slot->page = false;
  if (!api_.end(slot->handle)) return {Outcome::uncertain, 0, slot->job};
  slot->completed = true;
  return release(*slot);
}
Result Core::abort(std::uint64_t token) noexcept {
  auto *slot = find(token);
  if (!slot) return {};
  if (slot->poisoned) return {Outcome::uncertain, 0, slot->job};
  slot->failed = true;
  if (!slot->job || slot->completed) return release(*slot);
  auto state = api_.identity(slot->handle, slot->job, slot->document.view());
  if (state == Identity::owned_active) {
    if (slot->cancel_attempted) return {Outcome::uncertain, 0, slot->job};
    slot->cancel_attempted = true;
    if (!api_.cancel(slot->handle)) return {Outcome::uncertain, 0, slot->job};
    state = api_.identity(slot->handle, slot->job, slot->document.view());
  }
  if (state == Identity::absent || state == Identity::owned_terminal) return release(*slot);
  return {Outcome::uncertain, 0, slot->job};
}
std::size_t Core::active() const noexcept {
  std::size_t result = 0;for (const auto &slot : slots_) if (slot.token) ++result;return result;
}
} // namespace bridge::printers::spool
