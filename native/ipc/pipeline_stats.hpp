#pragma once
#include <algorithm>
#include <array>
#include <cstdint>
#include <mutex>

namespace bridge {
// Fixed-size recent timing windows; no frame pixels, identifiers or input values.
class PipelineStats {
  std::mutex mutex_;
  std::uint64_t checks_{}, paints_{}, captures_{}, total_us_{}, max_us_{};
  std::uint64_t paint_send_count_{}, paint_send_total_us_{}, paint_send_max_us_{};
  std::uint64_t max_batch_{}, max_batch_us_{};
  std::array<std::uint64_t, 128> recent_{};
  std::array<std::uint64_t, 128> recent_paint_send_{};

  static std::uint64_t p95(std::array<std::uint64_t, 128> values, std::uint64_t count) {
    const auto size = static_cast<std::size_t>(std::min<std::uint64_t>(count, values.size()));
    std::sort(values.begin(), values.begin() + static_cast<std::ptrdiff_t>(size));
    return size ? values[(size * 95 + 99) / 100 - 1] : 0;
  }

public:
  void paint() {
    std::lock_guard lock(mutex_);
    ++paints_;
  }
  void encode(std::uint64_t us) {
    std::lock_guard lock(mutex_);
    recent_[captures_ % recent_.size()] = us;
    ++captures_;
    total_us_ += us;
    max_us_ = (std::max)(max_us_, us);
  }
  void paint_send(std::uint64_t us) {
    std::lock_guard lock(mutex_);
    recent_paint_send_[paint_send_count_ % recent_paint_send_.size()] = us;
    ++paint_send_count_;
    paint_send_total_us_ += us;
    paint_send_max_us_ = (std::max)(paint_send_max_us_, us);
  }
  void read(std::uint64_t count, std::uint64_t us) {
    std::lock_guard lock(mutex_);
    checks_ += count;
    max_batch_ = (std::max)(max_batch_, count);
    max_batch_us_ = (std::max)(max_batch_us_, us);
  }
  std::array<std::uint64_t, 12> snapshot() {
    std::lock_guard lock(mutex_);
    return {checks_,
            paints_,
            captures_,
            captures_ ? total_us_ / captures_ : 0,
            p95(recent_, captures_),
            max_us_,
            max_batch_,
            max_batch_us_,
            paint_send_count_,
            paint_send_count_ ? paint_send_total_us_ / paint_send_count_ : 0,
            p95(recent_paint_send_, paint_send_count_),
            paint_send_max_us_};
  }
};
} // namespace bridge
