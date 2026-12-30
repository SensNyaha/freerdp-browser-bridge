#include "../compat/bit.hpp"
#include "../compat/span.hpp"
#include "capture.hpp"
#include <algorithm>
#include <limits>

namespace bridge::audio {
namespace {
void add(std::uint64_t &counter, std::size_t amount) noexcept {
  const auto value = static_cast<std::uint64_t>(amount);
  const auto limit = (std::numeric_limits<std::uint64_t>::max)();
  counter = value > limit - counter ? limit : counter + value;
}
std::int16_t sample(const std::uint8_t *bytes) noexcept {
  const auto value = static_cast<std::uint16_t>(static_cast<std::uint16_t>(bytes[0]) |
                                                (static_cast<std::uint16_t>(bytes[1]) << 8));
  return ::bridge::compat::bit_cast<std::int16_t>(value);
}
void write_sample(std::uint8_t *bytes, std::int16_t value) noexcept {
  const auto bits = static_cast<std::uint16_t>(value);
  bytes[0] = static_cast<std::uint8_t>(bits);
  bytes[1] = static_cast<std::uint8_t>(bits >> 8);
}
// 48 kHz input packets are exactly 960 stereo frames; 44.1 kHz output is
// 882 frames per packet (ratio 147/160). Positions land within the packet:
// the last output sample (881) interpolates frames 958..959, so no lookahead
// across packet boundaries is needed and phase returns to zero every packet.
void resample_48k_to_44100(::bridge::compat::span<const std::uint8_t> input,
                           ::bridge::compat::span<std::uint8_t> output) noexcept {
  constexpr std::uint32_t frames = 882, step_num = 160, step_den = 147;
  for (std::uint32_t i = 0; i < frames; ++i) {
    const auto position = i * step_num;
    const auto frame = position / step_den;
    const auto fraction = position % step_den;
    for (std::size_t channel = 0; channel < 2; ++channel) {
      const auto first = static_cast<std::int32_t>(sample(input.data() + frame * 4 + channel * 2));
      const auto second =
          static_cast<std::int32_t>(sample(input.data() + (frame + 1) * 4 + channel * 2));
      const auto value =
          first + (second - first) * static_cast<std::int32_t>(fraction) /
                      static_cast<std::int32_t>(step_den);
      write_sample(output.data() + i * 4 + channel * 2, static_cast<std::int16_t>(value));
    }
  }
}
} // namespace
PcmCaptureSource::PcmCaptureSource()
    : scratch_(std::make_unique<std::array<std::uint8_t, PcmNormalizer::max_output_bytes>>()) {}
bool PcmCaptureSource::configure(PcmFormat format, std::size_t frames) noexcept {
  if (stats_.active || (format.rate != 48000 && format.rate != 44100) || format.bits != 16 ||
      (format.channels != 1 && format.channels != 2) || frames == 0 ||
      frames > PcmNormalizer::max_output_frames) {
    add(stats_.invalid_calls, 1);
    return false;
  }
  format_ = format;
  frames_per_packet_ = frames;
  prebuffer_frames_ = format.rate / 25; // 40 ms at the negotiated output rate.
  queue_.reset();
  scratch_->fill(0);
  resampled_.fill(0);
  stats_.buffering = true;
  return true;
}
bool PcmCaptureSource::start(std::uint64_t epoch) noexcept {
  if (!format_ || epoch == 0 || epoch <= epoch_) {
    add(stats_.invalid_calls, 1);
    return false;
  }
  queue_.reset();
  scratch_->fill(0);
  resampled_.fill(0);
  timestamp_.reset();
  epoch_ = epoch;
  stats_.active = stats_.buffering = true;
  return true;
}
void PcmCaptureSource::stop() noexcept {
  queue_.reset();
  scratch_->fill(0);
  resampled_.fill(0);
  timestamp_.reset();
  stats_.active = false;
  stats_.buffering = true;
}
CaptureStatus PcmCaptureSource::submit(const CapturePacket &packet) noexcept {
  if (!stats_.active)
    return CaptureStatus::inactive;
  if (packet.epoch != epoch_) {
    add(stats_.stale_packets, 1);
    return CaptureStatus::stale;
  }
  constexpr auto max_time = (std::numeric_limits<std::uint64_t>::max)() - 20000;
  if (packet.stereo.size() != packet_bytes || packet.timestamp_us > max_time ||
      (!timestamp_ && !packet.discontinuity) ||
      (timestamp_ && (packet.timestamp_us <= *timestamp_ ||
                      (!packet.discontinuity && packet.timestamp_us != *timestamp_ + 20000)))) {
    add(stats_.invalid_calls, 1);
    return CaptureStatus::invalid;
  }
  if (packet.discontinuity) {
    queue_.reset();
    stats_.buffering = true;
    add(stats_.discontinuities, 1);
  }
  const bool resample = format_->rate == 44100;
  const auto output_frames = resample ? std::size_t{882} : packet_frames;
  auto input = packet.stereo;
  if (resample) {
    resample_48k_to_44100(input, ::bridge::compat::span(resampled_).first(output_frames * 4));
    input = ::bridge::compat::span(resampled_).first(output_frames * 4);
  }
  const auto queued = queue_.stats().queued_frames;
  if (queued + output_frames > PcmQueue::capacity_frames)
    queue_.discard(queued + output_frames - PcmQueue::capacity_frames);
  if (queue_.push(input) != QueueStatus::accepted) {
    add(stats_.invalid_calls, 1);
    return CaptureStatus::invalid;
  }
  timestamp_ = packet.timestamp_us;
  return CaptureStatus::accepted;
}
CaptureStatus PcmCaptureSource::skip(std::uint64_t frames) noexcept {
  if (!stats_.active)
    return CaptureStatus::inactive;
  const auto bounded = static_cast<std::size_t>(
      (std::min)(frames, static_cast<std::uint64_t>(PcmQueue::capacity_frames)));
  if (queue_.discard(bounded) && !queue_.stats().queued_frames)
    stats_.buffering = true;
  return CaptureStatus::accepted;
}
CaptureRead PcmCaptureSource::read() noexcept {
  if (!stats_.active || !format_)
    return {CaptureStatus::inactive, {}};
  const auto stereo_bytes = frames_per_packet_ * 4;
  ::bridge::compat::span<std::uint8_t> output(scratch_->data(), stereo_bytes);
  const auto threshold = (std::max)(prebuffer_frames_, frames_per_packet_);
  if (stats_.buffering && queue_.stats().queued_frames < threshold) {
    std::fill(output.begin(), output.end(), 0);
    add(stats_.buffering_silence_frames, frames_per_packet_);
    return {CaptureStatus::accepted, output.first(frames_per_packet_ * format_->channels * 2), 0,
            frames_per_packet_, false};
  }
  stats_.buffering = false;
  const auto result = queue_.read(output);
  if (result.status != QueueStatus::accepted) {
    add(stats_.invalid_calls, 1);
    return {CaptureStatus::invalid, {}};
  }
  if (result.silence_frames) {
    stats_.buffering = true;
    queue_.reset(); // Empty after padding; mark the next real capture boundary.
  }
  if (format_->channels == 1) {
    for (std::size_t i = 0; i < frames_per_packet_; ++i) {
      const auto left = static_cast<std::int32_t>(sample(output.data() + i * 4));
      const auto right = static_cast<std::int32_t>(sample(output.data() + i * 4 + 2));
      const auto mono = static_cast<std::uint16_t>((left + right) / 2);
      output[i * 2] = static_cast<std::uint8_t>(mono);
      output[i * 2 + 1] = static_cast<std::uint8_t>(mono >> 8);
    }
    std::fill(output.begin() + static_cast<std::ptrdiff_t>(frames_per_packet_ * 2), output.end(),
              0);
  }
  return {CaptureStatus::accepted, output.first(frames_per_packet_ * format_->channels * 2),
          result.frames, result.silence_frames, result.discontinuity};
}
CaptureStats PcmCaptureSource::stats() const noexcept {
  auto value = stats_;
  value.queue = queue_.stats();
  return value;
}
} // namespace bridge::audio
