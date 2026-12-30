#include "../compat/ranges.hpp"
#include "../compat/span.hpp"
#include "capture.hpp"
#include <algorithm>
#include <catch2/catch_test_macros.hpp>
#include <deque>
#include <limits>
#include <vector>

using namespace bridge::audio;
namespace {
std::vector<std::uint8_t> samples(std::uint16_t left, std::uint16_t right) {
  std::vector<std::uint8_t> bytes(PcmCaptureSource::packet_bytes);
  for (std::size_t i = 0; i < PcmCaptureSource::packet_frames; ++i) {
    bytes[i * 4] = static_cast<std::uint8_t>(left);
    bytes[i * 4 + 1] = static_cast<std::uint8_t>(left >> 8);
    bytes[i * 4 + 2] = static_cast<std::uint8_t>(right);
    bytes[i * 4 + 3] = static_cast<std::uint8_t>(right >> 8);
  }
  return bytes;
}
bool silent(::bridge::compat::span<const std::uint8_t> bytes) {
  return std::all_of(bytes.begin(), bytes.end(), [](auto byte) { return byte == 0; });
}
} // namespace

TEST_CASE("Microphone source scheduling skips old PCM without reading or counting silence") {
  PcmCaptureSource source;
  REQUIRE(source.skip(1) == CaptureStatus::inactive);
  REQUIRE(source.configure({48000, 2, 16}, 960));
  REQUIRE(source.start(1));
  for (std::uint16_t packet = 0; packet < 6; ++packet)
    REQUIRE(source.submit({1, static_cast<std::uint64_t>(packet) * 20000, packet == 0,
                           samples(packet + 1, packet + 1)}) == CaptureStatus::accepted);
  REQUIRE(source.skip(2880) == CaptureStatus::accepted);
  REQUIRE(source.stats().queue.queued_frames == 2880);
  REQUIRE(source.stats().queue.playback_skipped_frames == 2880);
  REQUIRE(source.stats().queue.consumed_frames == 0);
  REQUIRE(source.stats().queue.silence_frames == 0);
  const auto fresh = source.read();
  REQUIRE(fresh.frames == 960);
  REQUIRE(fresh.discontinuity);
  REQUIRE(fresh.bytes[0] == 4);
  REQUIRE(source.skip((std::numeric_limits<std::uint64_t>::max)()) == CaptureStatus::accepted);
  REQUIRE(source.stats().queue.queued_frames == 0);
  REQUIRE(source.stats().queue.playback_skipped_frames == 4800);
  REQUIRE(source.stats().buffering);
  REQUIRE(source.read().silence_frames == 960);
  REQUIRE(source.submit({1, 120000, false, samples(7, 7)}) == CaptureStatus::accepted);
  REQUIRE(source.read().frames == 0); // Rebuffer instead of exposing one stale/partial packet.
  REQUIRE(source.stats().queue.queued_frames == 960);
  source.stop();
  REQUIRE(source.skip(0) == CaptureStatus::inactive);
}

TEST_CASE("Microphone source bounds capture format packet projection and exhausted generations") {
  PcmCaptureSource source;
  REQUIRE_FALSE(source.start(1));
  REQUIRE(source.read().status == CaptureStatus::inactive);
  for (const auto rate : {std::uint32_t{48000}, std::uint32_t{44100}})
    for (const auto channels : {std::uint16_t{1}, std::uint16_t{2}}) {
      for (const auto frames : {std::size_t{1}, std::size_t{960}, std::size_t{4800}}) {
        REQUIRE(source.configure({rate, channels, 16}, frames));
        REQUIRE(source.frames_per_packet() == frames);
        REQUIRE(source.format() == PcmFormat{rate, channels, 16});
      }
    }
  for (const auto format : {PcmFormat{32000, 2, 16}, PcmFormat{96000, 2, 16},
                            PcmFormat{48000, 0, 16}, PcmFormat{48000, 3, 16},
                            PcmFormat{48000, 2, 8}})
    REQUIRE_FALSE(source.configure(format, 960));
  for (const auto frames :
       {std::size_t{0}, std::size_t{4801}, (std::numeric_limits<std::size_t>::max)()})
    REQUIRE_FALSE(source.configure({48000, 2, 16}, frames));
  REQUIRE(source.frames_per_packet() == 4800);
  REQUIRE_FALSE(source.start(0));
  REQUIRE(source.start(1));
  REQUIRE_FALSE(source.configure({48000, 1, 16}, 960));
  const auto empty = source.read();
  REQUIRE(empty.status == CaptureStatus::accepted);
  REQUIRE(empty.bytes.size() == 19200);
  REQUIRE(empty.frames == 0);
  REQUIRE(empty.silence_frames == 4800);
  REQUIRE(silent(empty.bytes));
  source.stop();
  REQUIRE_FALSE(source.start(1));
  REQUIRE(source.start((std::numeric_limits<std::uint64_t>::max)()));
  source.stop();
  REQUIRE_FALSE(source.start(1));
}

TEST_CASE(
    "Microphone source epoch timestamp and length refusal preserves queued samples atomically") {
  PcmCaptureSource source;
  auto first = samples(123, 456);
  REQUIRE(source.submit({1, 0, true, first}) == CaptureStatus::inactive);
  REQUIRE(source.configure({48000, 2, 16}, 960));
  REQUIRE(source.start(2));
  REQUIRE(source.submit({1, 0, true, first}) == CaptureStatus::stale);
  REQUIRE(source.submit({3, 0, true, first}) == CaptureStatus::stale);
  REQUIRE(source.submit({2, 0, false, first}) == CaptureStatus::invalid);
  REQUIRE(source.submit({2, 0, true, first}) == CaptureStatus::accepted);
  auto second = samples(321, 654);
  for (const auto time : {std::uint64_t{0}, std::uint64_t{19999}, std::uint64_t{20001},
                          (std::numeric_limits<std::uint64_t>::max)()})
    REQUIRE(source.submit({2, time, false, second}) == CaptureStatus::invalid);
  for (const auto bytes :
       {std::size_t{0}, std::size_t{3839}, std::size_t{3841}, std::size_t{65536}}) {
    const std::vector<std::uint8_t> malformed(bytes);
    REQUIRE(source.submit({2, 20000, true, malformed}) == CaptureStatus::invalid);
  }
  REQUIRE(source.stats().queue.queued_frames == 960);
  REQUIRE(source.stats().discontinuities == 1);
  REQUIRE(source.submit({2, 20000, false, second}) == CaptureStatus::accepted);
  REQUIRE(::bridge::compat::ranges::equal(source.read().bytes, first));
  REQUIRE(::bridge::compat::ranges::equal(source.read().bytes, second));
  REQUIRE(source.stats().queue.underflows == 0);
}

TEST_CASE("Microphone source prebuffer underflow and explicit input gaps separate silence from "
          "real capture") {
  PcmCaptureSource source;
  REQUIRE(source.configure({48000, 2, 16}, 960));
  REQUIRE(source.start(1));
  const auto one = samples(111, 222), two = samples(333, 444);
  REQUIRE(source.submit({1, 0, true, one}) == CaptureStatus::accepted);
  REQUIRE(silent(source.read().bytes));
  REQUIRE(source.stats().queue.queued_frames == 960);
  REQUIRE(source.stats().buffering_silence_frames == 960);
  REQUIRE(source.submit({1, 20000, false, two}) == CaptureStatus::accepted);
  const auto initial = source.read();
  REQUIRE(initial.discontinuity);
  REQUIRE(::bridge::compat::ranges::equal(initial.bytes, one));
  REQUIRE_FALSE(source.read().discontinuity);
  const auto underflow = source.read();
  REQUIRE(silent(underflow.bytes));
  REQUIRE(underflow.silence_frames == 960);
  REQUIRE(source.stats().queue.underflows == 1);
  REQUIRE(source.stats().buffering);
  REQUIRE(source.submit({1, 40000, false, one}) == CaptureStatus::accepted);
  REQUIRE(silent(source.read().bytes));
  REQUIRE(source.stats().queue.underflows == 1);
  REQUIRE(source.submit({1, 80000, true, two}) == CaptureStatus::accepted);
  REQUIRE(source.stats().queue.reset_discarded_frames == 960);
  REQUIRE(source.submit({1, 100000, false, two}) == CaptureStatus::accepted);
  const auto gap = source.read();
  REQUIRE(gap.discontinuity);
  REQUIRE(::bridge::compat::ranges::equal(gap.bytes, two));
  const auto borrowed = gap.bytes;
  source.stop();
  REQUIRE(silent(borrowed));
  REQUIRE(source.stats().queue.queued_frames == 0);
  REQUIRE(source.submit({1, 120000, true, one}) == CaptureStatus::inactive);
  REQUIRE(source.start(2));
  REQUIRE(source.submit({1, 0, true, one}) == CaptureStatus::stale);
  REQUIRE(source.submit({2, 0, true, one}) == CaptureStatus::accepted);
}

TEST_CASE("Microphone source mono projection handles signed extrema and opposite channels without "
          "overflow") {
  for (const auto triple : {std::array<std::uint16_t, 3>{0x7fff, 0x7fff, 0x7fff},
                            std::array<std::uint16_t, 3>{0x8000, 0x8000, 0x8000},
                            std::array<std::uint16_t, 3>{0x8000, 0x7fff, 0},
                            std::array<std::uint16_t, 3>{0xffff, 0xfffe, 0xffff},
                            std::array<std::uint16_t, 3>{1000, 3000, 2000}}) {
    PcmCaptureSource source;
    REQUIRE(source.configure({48000, 1, 16}, 960));
    REQUIRE(source.start(1));
    const auto input = samples(triple[0], triple[1]);
    REQUIRE(source.submit({1, 0, true, input}) == CaptureStatus::accepted);
    REQUIRE(source.submit({1, 20000, false, input}) == CaptureStatus::accepted);
    const auto output = source.read();
    REQUIRE(output.bytes.size() == 1920);
    REQUIRE(output.frames == 960);
    REQUIRE(output.silence_frames == 0);
    for (std::size_t i = 0; i < 960; ++i) {
      REQUIRE(output.bytes[i * 2] == static_cast<std::uint8_t>(triple[2]));
      REQUIRE(output.bytes[i * 2 + 1] == static_cast<std::uint8_t>(triple[2] >> 8));
    }
  }
}

TEST_CASE("Microphone source newest FIFO matches independent partial-read model under sustained "
          "burst and wraps") {
  PcmCaptureSource source;
  REQUIRE(source.configure({48000, 2, 16}, 257));
  REQUIRE(source.start(1));
  std::deque<std::array<std::uint8_t, 4>> model;
  std::uint64_t skipped = 0;
  bool buffering = true;
  for (std::uint16_t index = 0; index < 80; ++index) {
    const auto input = samples(index, static_cast<std::uint16_t>(index + 100));
    REQUIRE(source.submit({1, static_cast<std::uint64_t>(index) * 20000, index == 0, input}) ==
            CaptureStatus::accepted);
    for (std::size_t i = 0; i < 960; ++i)
      model.push_back({input[i * 4], input[i * 4 + 1], input[i * 4 + 2], input[i * 4 + 3]});
    while (model.size() > 5760) {
      model.pop_front();
      skipped++;
    }
    for (unsigned repeat = 0; repeat < index % 5U; ++repeat) {
      const auto output = source.read();
      REQUIRE(output.bytes.size() == 257 * 4);
      if (buffering && model.size() < 1920) {
        REQUIRE(silent(output.bytes));
      } else {
        buffering = false;
        const auto available = (std::min)(model.size(), std::size_t{257});
        REQUIRE(output.frames == available);
        for (std::size_t i = 0; i < available; ++i) {
          REQUIRE(std::equal(model.front().begin(), model.front().end(),
                             output.bytes.begin() + static_cast<std::ptrdiff_t>(i * 4)));
          model.pop_front();
        }
        REQUIRE(silent(output.bytes.subspan(available * 4)));
        if (available < 257)
          buffering = true;
      }
      REQUIRE(source.stats().queue.queued_frames == model.size());
    }
    REQUIRE(source.stats().queue.queued_frames <= 5760);
  }
  REQUIRE(source.stats().queue.playback_skipped_frames == skipped);
  REQUIRE(skipped > 0);
  REQUIRE(source.stats().queue.dropped_packets == 0);
  source.stop();
  REQUIRE(source.stats().queue.queued_frames == 0);
}

TEST_CASE("Microphone source partial callback pads exactly and rebuffer restores a real boundary") {
  PcmCaptureSource source;
  REQUIRE(source.configure({48000, 2, 16}, 1001));
  REQUIRE(source.start(1));
  const auto one = samples(123, 321), two = samples(456, 654);
  REQUIRE(source.submit({1, 0, true, one}) == CaptureStatus::accepted);
  REQUIRE(source.submit({1, 20000, false, two}) == CaptureStatus::accepted);
  const auto first = source.read();
  REQUIRE(first.frames == 1001);
  REQUIRE(first.silence_frames == 0);
  REQUIRE(::bridge::compat::ranges::equal(first.bytes.first(3840), one));
  REQUIRE(::bridge::compat::ranges::equal(first.bytes.subspan(3840), ::bridge::compat::span(two).first(41 * 4)));
  const auto partial = source.read();
  REQUIRE(partial.frames == 919);
  REQUIRE(partial.silence_frames == 82);
  REQUIRE(::bridge::compat::ranges::equal(partial.bytes.first(919 * 4), ::bridge::compat::span(two).subspan(41 * 4)));
  REQUIRE(silent(partial.bytes.subspan(919 * 4)));
  REQUIRE(source.stats().queue.underflows == 1);
  REQUIRE(source.stats().queue.silence_frames == 82);
  REQUIRE(source.submit({1, 40000, false, one}) == CaptureStatus::accepted);
  REQUIRE(silent(source.read().bytes));
  REQUIRE(source.stats().queue.queued_frames == 960);
  REQUIRE(source.submit({1, 60000, false, two}) == CaptureStatus::accepted);
  REQUIRE(source.read().discontinuity);
}

TEST_CASE("Microphone source resamples 48 kHz browser packets to 44.1 kHz AUDIN projection") {
  auto ramp = [](std::int16_t base, std::int16_t step) {
    std::vector<std::uint8_t> bytes(PcmCaptureSource::packet_bytes);
    for (std::size_t i = 0; i < PcmCaptureSource::packet_frames; ++i) {
      const auto left = static_cast<std::int16_t>(base + static_cast<std::int32_t>(i) * step);
      const auto right = static_cast<std::int16_t>(-base - static_cast<std::int32_t>(i) * step);
      bytes[i * 4] = static_cast<std::uint8_t>(left);
      bytes[i * 4 + 1] = static_cast<std::uint8_t>(static_cast<std::uint16_t>(left) >> 8);
      bytes[i * 4 + 2] = static_cast<std::uint8_t>(right);
      bytes[i * 4 + 3] = static_cast<std::uint8_t>(static_cast<std::uint16_t>(right) >> 8);
    }
    return bytes;
  };
  const auto expected = [](std::size_t n, std::int16_t base, std::int16_t step) {
    const auto position = n * 160U;
    const auto frame = position / 147U;
    const auto fraction = position % 147U;
    const auto first = static_cast<std::int32_t>(base) + static_cast<std::int32_t>(frame) * step;
    const auto difference = static_cast<std::int32_t>(step);
    const auto value = first + difference * static_cast<std::int32_t>(fraction) / 147;
    return static_cast<std::int16_t>(value);
  };
  PcmCaptureSource source;
  REQUIRE(source.configure({44100, 2, 16}, 882));
  REQUIRE(source.format() == PcmFormat{44100, 2, 16});
  REQUIRE(source.start(1));
  REQUIRE(source.submit({1, 0, true, ramp(1000, 20)}) == CaptureStatus::accepted);
  REQUIRE(source.submit({1, 20000, false, ramp(2000, 15)}) == CaptureStatus::accepted);
  REQUIRE(source.stats().queue.queued_frames == 1764);
  for (std::uint16_t packet = 0; packet < 2; ++packet) {
    const auto output = source.read();
    REQUIRE(output.bytes.size() == 882 * 4);
    REQUIRE(output.frames == 882);
    REQUIRE(output.silence_frames == 0);
    REQUIRE(output.discontinuity == (packet == 0));
    for (std::size_t i = 0; i < 882; ++i) {
      const auto left = static_cast<std::uint16_t>(expected(i, packet == 0 ? 1000 : 2000,
                                                           packet == 0 ? 20 : 15));
      const auto right = static_cast<std::uint16_t>(static_cast<std::int16_t>(
          -(packet == 0 ? 1000 : 2000) - expected(i, 0, packet == 0 ? 20 : 15)));
      const auto at = i * 4;
      REQUIRE((static_cast<std::uint16_t>(output.bytes[at]) |
               (static_cast<std::uint16_t>(output.bytes[at + 1]) << 8)) == left);
      REQUIRE((static_cast<std::uint16_t>(output.bytes[at + 2]) |
               (static_cast<std::uint16_t>(output.bytes[at + 3]) << 8)) == right);
    }
  }
  REQUIRE(source.stats().queue.queued_frames == 0);
  source.stop();

  PcmCaptureSource mono;
  REQUIRE(mono.configure({44100, 1, 16}, 882));
  REQUIRE(mono.start(1));
  REQUIRE(mono.submit({1, 0, true, samples(1000, 3000)}) == CaptureStatus::accepted);
  REQUIRE(mono.submit({1, 20000, false, samples(1000, 3000)}) == CaptureStatus::accepted);
  const auto output = mono.read();
  REQUIRE(output.bytes.size() == 882 * 2);
  REQUIRE(output.frames == 882);
  for (std::size_t i = 0; i < 882; ++i) {
    REQUIRE((static_cast<std::uint16_t>(output.bytes[i * 2]) |
             (static_cast<std::uint16_t>(output.bytes[i * 2 + 1]) << 8)) == 2000);
  }
  mono.stop();
}
