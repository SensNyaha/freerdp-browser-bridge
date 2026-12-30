#include "capture_cadence.hpp"
#include <limits>

namespace bridge::audio {
namespace {
constexpr auto limit = (std::numeric_limits<std::uint64_t>::max)();
constexpr auto rate_scale = 1000000U;
void add(std::uint64_t &value, std::uint64_t amount) noexcept {
  value = amount > limit - value ? limit : value + amount;
}
std::uint32_t gcd(std::uint32_t first, std::uint32_t second) noexcept {
  while (second) {
    const auto remainder = first % second;
    first = second;
    second = remainder;
  }
  return first;
}
} // namespace
bool CaptureCadence::start(std::uint64_t epoch, std::uint32_t frames, std::uint64_t now,
                           std::uint32_t rate) noexcept {
  if (active_ || !epoch || epoch <= epoch_ || !frames || frames > 4800 ||
      (rate != 48000 && rate != 44100))
    return false;
  const auto divisor = gcd(rate, rate_scale);
  multiplier_ = rate / divisor;
  epoch_ = epoch;
  frames_ = frames;
  // units = 1/(multiplier*rate_scale) seconds; one packet = frames*rate_scale units.
  ticks_ = frames * (rate_scale / divisor);
  floor_ = observed_ = now;
  phase_ = 0;
  active_ = true;
  return true;
}
std::optional<std::uint64_t> CaptureCadence::deadline() const noexcept {
  if (!active_)
    return {};
  return floor_ + (phase_ != 0 ? 1U : 0U);
}
CaptureTick CaptureCadence::poll(std::uint64_t now) noexcept {
  if (!active_)
    return {CaptureTickStatus::inactive};
  if (now < observed_)
    return {CaptureTickStatus::invalid};
  observed_ = now;
  if (now < *deadline())
    return {CaptureTickStatus::waiting};
  const auto elapsed = now - floor_;
  // Divide before multiplying. ticks >= 125 and multiplier <= 441, so neither
  // quotient nor remainder products overflow across the uint64_t clock range.
  auto intervals = (elapsed / ticks_) * multiplier_;
  auto remainder = (elapsed % ticks_) * multiplier_;
  if (remainder < phase_) {
    --intervals; // elapsed >= ceil(phase/multiplier); a borrow has a quotient.
    remainder += ticks_;
  }
  remainder -= phase_;
  intervals += remainder / ticks_;
  remainder %= ticks_;
  const auto distance = ticks_ - remainder;
  const auto whole = distance / multiplier_;
  const auto fraction = static_cast<std::uint32_t>(distance % multiplier_);
  if (whole > limit - now || (fraction && whole == limit - now)) {
    active_ = false;
    return {CaptureTickStatus::exhausted};
  }
  floor_ = now + whole;
  phase_ = fraction;
  // At most elapsed*48000/1e6 skipped frames: the product is bounded.
  const auto skipped = intervals * frames_;
  add(stats_.callbacks, 1);
  add(stats_.skipped_frames, skipped);
  return {CaptureTickStatus::due, skipped};
}
} // namespace bridge::audio
