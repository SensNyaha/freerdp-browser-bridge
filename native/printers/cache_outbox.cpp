#include "cache_outbox.hpp"

namespace bridge::printers::rdpdr {
namespace {
void wipe(ipc::Packet &record) noexcept {
  volatile std::uint8_t *data = record.payload.data();
  for (std::size_t n = 0; n < record.payload.size(); ++n) data[n] = 0;
}
}
CacheOutbox::~CacheOutbox() {
  for (auto &record : records_) if (record) wipe(*record);
}
bool CacheOutbox::enqueue(std::uint64_t sequence, compat::span<const std::uint8_t> body) noexcept {
  if (thread_ != std::this_thread::get_id() || busy_ || failed_ || !sequence ||
      last_ == UINT64_MAX || sequence != last_ + 1 || count_ == records_.size()) return false;
  if (parse_cache_event(body).status != CacheParseStatus::ok) return false;
  try {
    records_[(head_ + count_) % records_.size()] = ipc::Packet{ipc::Kind::printer_cache_event,sequence,{body.begin(),body.end()}};
    ++count_;bytes_ += body.size();last_ = sequence;return true;
  } catch (...) { failed_ = true;return false; }
}
CacheFlush CacheOutbox::flush_one(const Send &send) noexcept {
  if (thread_ != std::this_thread::get_id() || busy_ || failed_ || !send) return CacheFlush::failed;
  if (!count_) return CacheFlush::idle;
  busy_ = true;struct Join { bool &value;~Join() { value = false; } } join{busy_};
  auto &record = *records_[head_];
  try {
    const auto result = send(record.kind, record.request_id, record.payload);
    if (result == ipc::DispatchAdmission::busy || result == ipc::DispatchAdmission::full) return CacheFlush::busy;
    if (result != ipc::DispatchAdmission::accepted) { failed_ = true;return CacheFlush::failed; }
    bytes_ -= record.payload.size();wipe(record);records_[head_].reset();
    head_ = (head_ + 1) % records_.size();--count_;return CacheFlush::sent;
  } catch (...) { failed_ = true;return CacheFlush::failed; }
}
}
