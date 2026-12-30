#include "../compat/span.hpp"
#include "audio.hpp"
#include "cursor.hpp"
#include "output_queue.hpp"
#include "files.hpp"
#include "host_printers.hpp"
#include "device_inventory.hpp"
#include <catch2/catch_test_macros.hpp>
#include <memory>
using namespace bridge::ipc;
TEST_CASE("Host inventory uses the one bounded private-result slot and validates before copying") {
  const auto queue = std::make_unique<OutputQueue>();
  const std::vector<std::uint8_t> report{0,1,0,1,0,0,0,0, 0,1,0,0,0,0,0,0};
  REQUIRE(queue->push(Kind::host_inventory_result, 11, report) == EnqueueStatus::accepted);
  REQUIRE(queue->push(Kind::host_inventory_result, 12, report) == EnqueueStatus::full);
  const auto packet = queue->take();
  REQUIRE(packet);
  REQUIRE(packet->kind == Kind::host_inventory_result);
  REQUIRE(packet->request_id == 11);
  REQUIRE(packet->payload == report);
  REQUIRE(queue->push(Kind::host_inventory_result, 0, report) == EnqueueStatus::invalid);
  auto invalid = report;invalid[15] = 1;
  REQUIRE(queue->push(Kind::host_inventory_result, 12, invalid) == EnqueueStatus::invalid);
  REQUIRE_FALSE(queue->take());
}
namespace {
EnqueueStatus push(OutputQueue &queue, const Packet &packet) {
  return queue.push(packet.kind, packet.request_id, packet.payload);
}
Packet config(std::uint64_t epoch) {
  const auto bytes = audio::encode_config({epoch});
  return {Kind::audio_config, 0, {bytes.begin(), bytes.end()}};
}
Packet pcm(std::uint64_t epoch, std::uint64_t pts, bool discontinuity = false) {
  std::array<std::uint8_t, audio::pcm_bytes> samples{};
  samples[0] = static_cast<std::uint8_t>(pts / audio::interval_us);
  const auto bytes = audio::encode_packet({epoch, pts, 960, 0, discontinuity, samples});
  return {Kind::audio_pcm, 0, {bytes.begin(), bytes.end()}};
}
} // namespace
TEST_CASE("Output priority preserves control FIFO, audio configuration and correlated video") {
  OutputQueue queue;
  REQUIRE(push(queue, {Kind::frame, 100, std::vector<std::uint8_t>(24)}) ==
          EnqueueStatus::accepted);
  REQUIRE(push(queue, {Kind::frame_avc, 101, std::vector<std::uint8_t>(28)}) ==
          EnqueueStatus::full);
  REQUIRE(push(queue, config(1)) == EnqueueStatus::accepted);
  REQUIRE(push(queue, pcm(1, 100, true)) == EnqueueStatus::accepted);
  REQUIRE(push(queue, {Kind::heartbeat_ack, 1, {}}) == EnqueueStatus::accepted);
  REQUIRE(push(queue, {Kind::input_ack, 2, {}}) == EnqueueStatus::accepted);
  REQUIRE(queue.take()->request_id == 1);
  REQUIRE(queue.take()->request_id == 2);
  REQUIRE(queue.take()->kind == Kind::audio_config);
  REQUIRE(queue.take()->kind == Kind::audio_pcm);
  const auto video = queue.take();
  REQUIRE(video->kind == Kind::frame);
  REQUIRE(video->request_id == 100);
  REQUIRE_FALSE(queue.take());
  REQUIRE(queue.stats().records == 0);
  REQUIRE(queue.stats().bytes == 0);
}
TEST_CASE("Output control capacity rejects without overwriting and wraps FIFO storage") {
  OutputQueue queue;
  for (unsigned round = 0; round < 3; ++round) {
    for (std::size_t i = 0; i < OutputQueue::control_capacity; ++i)
      REQUIRE(queue.push(Kind::hello_ack, i, std::array<std::uint8_t, 4096>{}) ==
              EnqueueStatus::accepted);
    const auto before = queue.stats();
    REQUIRE(queue.push(Kind::shutdown_ack, 999, {}) == EnqueueStatus::full);
    REQUIRE(queue.stats().records == before.records);
    REQUIRE(queue.stats().bytes == before.bytes);
    REQUIRE(before.bytes == OutputQueue::control_capacity * (4096 + header_bytes));
    for (std::size_t i = 0; i < OutputQueue::control_capacity; ++i)
      REQUIRE(queue.take()->request_id == i);
  }
}
TEST_CASE("Virtual printer notices use a bounded uncorrelated control slot") {
  OutputQueue queue;
  std::array<std::uint8_t, 24> job{};
  job[1] = 1;
  job[7] = 1;
  job[15] = 17;
  job[23] = 4;
  REQUIRE(queue.push(Kind::printer_job_ready, 0, job) == EnqueueStatus::accepted);
  REQUIRE(queue.push(Kind::printer_job_ready, 1, job) == EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::printer_job_ready, 0, {}) == EnqueueStatus::invalid);
  for (const auto offset : {1U, 7U, 15U}) {
    auto invalid = job;
    invalid[offset] = 0;
    REQUIRE(queue.push(Kind::printer_job_ready, 0, invalid) == EnqueueStatus::invalid);
  }
  job[7] = 65;
  REQUIRE(queue.push(Kind::printer_job_ready, 0, job) == EnqueueStatus::invalid);
  job[7] = 1;
  job[16] = 1;
  REQUIRE(queue.push(Kind::printer_job_ready, 0, job) == EnqueueStatus::invalid);
  REQUIRE(queue.stats().records == 1);
  REQUIRE(queue.take()->kind == Kind::printer_job_ready);
}
TEST_CASE("Printer resource snapshots require a valid correlated control record") {
  OutputQueue queue;
  printers::ResourceSnapshot snapshot{};
  snapshot.sequence = 42;
  snapshot.active_jobs = 1;
  auto bytes = printers::encode_resource_snapshot(snapshot);
  REQUIRE(queue.push(Kind::printer_resource_snapshot, 0, bytes) == EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::printer_resource_snapshot, 8, {}) == EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::printer_resource_snapshot, 8, bytes) == EnqueueStatus::accepted);
  bytes.back() = 1;
  REQUIRE(queue.push(Kind::printer_resource_snapshot, 9, bytes) == EnqueueStatus::invalid);
  const auto packet = queue.take();
  REQUIRE(packet);
  REQUIRE(packet->kind == Kind::printer_resource_snapshot);
  REQUIRE(packet->request_id == 8);
  REQUIRE(printers::decode_resource_snapshot(packet->payload).sequence == 42);
  REQUIRE_FALSE(queue.take());
}
TEST_CASE("Printer cache prepare and drain receipts use bounded correlated control slots") {
  OutputQueue queue;
  const std::array<std::uint8_t,16> receipt{};
  REQUIRE(queue.push(Kind::printer_cache_prepare_result, 31, receipt) == EnqueueStatus::accepted);
  REQUIRE(queue.push(Kind::printer_cache_drain_result, 32, receipt) == EnqueueStatus::accepted);
  REQUIRE(queue.stats().records == 2);
  const auto prepare = queue.take();
  REQUIRE(prepare);
  REQUIRE(prepare->kind == Kind::printer_cache_prepare_result);
  REQUIRE(prepare->request_id == 31);
  const auto drain = queue.take();
  REQUIRE(drain);
  REQUIRE(drain->kind == Kind::printer_cache_drain_result);
  REQUIRE(drain->request_id == 32);
  REQUIRE_FALSE(queue.take());
}
TEST_CASE("Printer cache output owns bounded FIFO copies and its final fence cannot overtake events") {
  const auto queue = std::make_unique<OutputQueue>();
  std::vector<std::uint8_t> event{2,0,0,0,4,0,0,0,1,0,0,0,'P',0,0,0,0xa5};
  REQUIRE(queue->push(Kind::printer_cache_event, 0, event) == EnqueueStatus::invalid);
  auto bad = event;bad[8] = 2;
  REQUIRE(queue->push(Kind::printer_cache_event, 1, bad) == EnqueueStatus::invalid);
  for (unsigned round = 0; round < 3; ++round) {
    for (std::size_t n = 1; n <= OutputQueue::cache_capacity; ++n)
      REQUIRE(queue->push(Kind::printer_cache_event, n, event) == EnqueueStatus::accepted);
    REQUIRE(queue->push(Kind::printer_cache_event, 17, event) == EnqueueStatus::full);
    REQUIRE(queue->push(Kind::heartbeat_ack, 99, {}) == EnqueueStatus::accepted);
    REQUIRE(queue->push(Kind::printer_cache_fence, 16, std::array<std::uint8_t,16>{}) == EnqueueStatus::accepted);
    event.back() = 0;
    REQUIRE(queue->take()->kind == Kind::heartbeat_ack);
    for (std::size_t n = 1; n <= OutputQueue::cache_capacity; ++n) {
      const auto packet = queue->take();
      REQUIRE(packet->kind == Kind::printer_cache_event);
      REQUIRE(packet->request_id == n);
      REQUIRE(packet->payload.back() == 0xa5);
    }
    REQUIRE(queue->take()->kind == Kind::printer_cache_fence);
    REQUIRE_FALSE(queue->take());
    event.back() = 0xa5;
  }
  REQUIRE(queue->push(Kind::printer_cache_event, 1, event) == EnqueueStatus::accepted);
  queue->discard_all();
  REQUIRE(queue->stats().records == 0);
  REQUIRE(queue->stats().bytes == 0);
  REQUIRE_FALSE(queue->take());
}
TEST_CASE("Media dirty wakeups validate revisions and coalesce in one bounded latest slot") {
  OutputQueue queue;
  std::array<std::uint8_t, 8> first{}, second{};
  first[7] = 4;
  second[7] = 9;
  REQUIRE(queue.push(Kind::media_dirty, 1, first) == EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::media_dirty, 0, std::array<std::uint8_t, 7>{}) ==
          EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::media_dirty, 0, std::array<std::uint8_t, 8>{}) ==
          EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::media_dirty, 0, first) == EnqueueStatus::accepted);
  REQUIRE(queue.push(Kind::media_dirty, 0, second) == EnqueueStatus::accepted);
  REQUIRE(queue.stats().replaced_media_dirty == 1);
  REQUIRE(queue.stats().records == 1);
  const auto packet = queue.take();
  REQUIRE(packet);
  REQUIRE(packet->request_id == 0);
  REQUIRE(packet->payload == std::vector<std::uint8_t>(second.begin(), second.end()));
  REQUIRE_FALSE(queue.take());
}
TEST_CASE("Output latest audio replaces with discontinuity and removes stale epochs atomically") {
  OutputQueue queue;
  REQUIRE(push(queue, pcm(1, 0, true)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, config(1)) == EnqueueStatus::accepted);
  REQUIRE(push(queue, pcm(1, 0)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, pcm(1, 0, true)) == EnqueueStatus::accepted);
  for (std::uint64_t i = 1; i <= 100; ++i)
    REQUIRE(push(queue, pcm(1, i * audio::interval_us)) == EnqueueStatus::accepted);
  REQUIRE(queue.stats().replaced_audio == 100);
  REQUIRE(queue.stats().records == 2);
  REQUIRE(queue.stats().bytes == audio::config_bytes + audio::packet_bytes + 2 * header_bytes);
  REQUIRE(queue.take()->kind == Kind::audio_config);
  auto latest = queue.take();
  const auto decoded = audio::decode_packet(latest->payload);
  REQUIRE(decoded.timestamp_us == 2000000);
  REQUIRE(decoded.discontinuity);
  REQUIRE(decoded.pcm[0] == 100);
  REQUIRE(push(queue, pcm(1, 2020000)) == EnqueueStatus::accepted);
  REQUIRE(push(queue, config(2)) == EnqueueStatus::accepted);
  REQUIRE(queue.stats().discarded_audio == 1);
  REQUIRE(queue.stats().records == 1);
  REQUIRE(push(queue, pcm(1, 2040000, true)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, config(1)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, pcm(2, 2000000, true)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, pcm(2, 2040000, true)) == EnqueueStatus::accepted);
  REQUIRE(audio::decode_config(queue.take()->payload).epoch == 2);
  REQUIRE(audio::decode_packet(queue.take()->payload).epoch == 2);
  REQUIRE(push(queue, pcm(2, 2060001)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, pcm(2, 2060000)) == EnqueueStatus::accepted);
  queue.discard_audio();
  REQUIRE(queue.stats().records == 0);
  REQUIRE(queue.stats().discarded_audio == 2);
  REQUIRE(push(queue, pcm(2, 2080000)) == EnqueueStatus::invalid);
  REQUIRE(push(queue, config(3)) == EnqueueStatus::accepted);
  REQUIRE(push(queue, pcm(3, 2080000, true)) == EnqueueStatus::accepted);
}
TEST_CASE(
    "Output cursor coalescing retains shape before latest metadata and default clears shape") {
  OutputQueue queue;
  Packet last{Kind::cursor_update, 0, {}};
  bridge::cursor::State state([&](const Packet &packet) {
    last = packet;
    REQUIRE(push(queue, packet) == EnqueueStatus::accepted);
  });
  state.initialize();
  state.shape({7, 2, 1, 1, 0, {255, 0, 0, 255, 0, 0, 255, 0}});
  for (std::uint32_t i = 1; i <= 100; ++i)
    state.position(i, i);
  REQUIRE(queue.stats().records == 2);
  REQUIRE(queue.stats().bytes == 48 + 40 + 2 * header_bytes);
  REQUIRE(read_be(::bridge::compat::span(queue.take()->payload).subspan(2, 2)) == 9);
  auto metadata = queue.take();
  REQUIRE(read_be(::bridge::compat::span(metadata->payload).subspan(28, 2)) == 100);
  REQUIRE(push(queue, last) == EnqueueStatus::invalid);
  state.shape({8, 1, 1, 0, 0, {1, 2, 3, 4}});
  state.position(101, 101);
  state.default_shape();
  REQUIRE(queue.stats().records == 1);
  auto default_packet = queue.take();
  REQUIRE(read_be(::bridge::compat::span(default_packet->payload).subspan(12, 8)) == 0);
  auto missing_shape = last;
  missing_shape.payload[19] = 9;
  missing_shape.payload[35] = 1;
  missing_shape.payload[33] = 1;
  missing_shape.payload[2] = 0;
  missing_shape.payload[3] = 5;
  missing_shape.payload[11] += 1;
  REQUIRE(push(queue, missing_shape) == EnqueueStatus::invalid);
}
TEST_CASE("Output refusal validates limits and direction before ownership; exact maximum remains "
          "bounded") {
  auto queue = std::make_unique<OutputQueue>();
  REQUIRE(queue->push(Kind::secret, 1, std::array<std::uint8_t, 4096>{}) == EnqueueStatus::invalid);
  REQUIRE(queue->push(Kind::configure, 1, {}) == EnqueueStatus::invalid);
  REQUIRE(queue->push(Kind::heartbeat, 1, {}) == EnqueueStatus::invalid);
  REQUIRE(queue->push(static_cast<Kind>(999), 0, {}) == EnqueueStatus::invalid);
  REQUIRE(queue->push(Kind::heartbeat_ack, 1, std::array<std::uint8_t, 1>{}) ==
          EnqueueStatus::invalid);
  REQUIRE(queue->push(Kind::cursor_update, 0, std::array<std::uint8_t, 40>{}) ==
          EnqueueStatus::invalid);
  auto bad = config(1);
  bad.payload[10] = 1;
  REQUIRE(push(*queue, bad) == EnqueueStatus::invalid);
  REQUIRE(queue->stats().records == 0);
  auto oversized =
      std::vector<std::uint8_t>(max_jpeg_bytes + avc_metadata_bytes + max_avc_config_bytes + 1);
  REQUIRE(queue->push(Kind::frame_avc, 1, oversized) == EnqueueStatus::invalid);
  oversized.pop_back();
  REQUIRE(queue->push(Kind::frame_avc, 1, oversized) == EnqueueStatus::accepted);
  oversized[0] = 123;
  bridge::cursor::State cursor(
      [&](const Packet &packet) { REQUIRE(push(*queue, packet) == EnqueueStatus::accepted); });
  cursor.shape({1, 384, 384, 0, 0, std::vector<std::uint8_t>(bridge::cursor::max_rgba_bytes)});
  cursor.position(1, 1);
  REQUIRE(push(*queue, config(1)) == EnqueueStatus::accepted);
  REQUIRE(push(*queue, pcm(1, 0, true)) == EnqueueStatus::accepted);
  const auto clipboard_state =
      clipboard::encode_state({1, 1, static_cast<std::uint32_t>(clipboard::max_text_bytes), true,
                               true, true, true, false, false, false});
  REQUIRE(queue->push(Kind::clipboard_state, 0, clipboard_state) == EnqueueStatus::accepted);
  std::vector<std::uint8_t> text(clipboard::max_text_bytes);
  constexpr std::uint8_t han[]{0xe4, 0xb8, 0xad};
  for (std::size_t i = 0; i + 1 < text.size(); ++i)
    text[i] = han[i % 3];
  text.back() = 65;
  const auto clipboard_reply = clipboard::encode_result(
      {clipboard::Operation::read, clipboard::Status::accepted, 1, 1, text});
  REQUIRE(queue->push(Kind::clipboard_result, 77, clipboard_reply) == EnqueueStatus::accepted);
  const auto file_reply = files::encode({files::Operation::read, bridge::files::StoreStatus::ok,
                                         0, 1, 0, 65536, std::vector<std::uint8_t>(65536)}, true);
  REQUIRE(queue->push(Kind::file_result, 78, file_reply) == EnqueueStatus::accepted);
  REQUIRE(queue->push(Kind::file_result, 79, file_reply) == EnqueueStatus::full);
  REQUIRE(queue->push(Kind::media_dirty, 0, std::array<std::uint8_t, 8>{0, 0, 0, 0, 0, 0, 0, 1}) ==
          EnqueueStatus::accepted);
  // Exercise all independently bounded lanes, including full-size cache Add.
  std::vector<std::uint8_t> cached;
  const auto le32 = [&](std::uint32_t value) {
    for (unsigned n = 0; n < 4; ++n)
      cached.push_back(static_cast<std::uint8_t>(value >> (8U * n)));
  };
  le32(1);
  cached.insert(cached.end(), {'P','R','N','0','1',0,0,0});
  le32(1024);le32(512);le32(512);le32(32768);
  cached.insert(cached.end(), 1024, 0xff);
  for (unsigned title = 0; title < 2; ++title) {
    for (unsigned n = 0; n < 255; ++n) cached.insert(cached.end(), {'x',0});
    cached.insert(cached.end(), {0,0});
  }
  cached.insert(cached.end(), 32768, 0xa5);
  REQUIRE(cached.size() == ::bridge::printers::rdpdr::maximum_cache_event);
  for (std::size_t n = 0; n < OutputQueue::cache_capacity; ++n)
    REQUIRE(queue->push(Kind::printer_cache_event, n + 1, cached) == EnqueueStatus::accepted);
  REQUIRE(queue->push(Kind::printer_cache_event, 17, cached) == EnqueueStatus::full);
  for (std::size_t i = 0; i < OutputQueue::control_capacity; ++i)
    REQUIRE(queue->push(Kind::hello_ack, i, std::array<std::uint8_t, 4096>{}) ==
            EnqueueStatus::accepted);
  REQUIRE(queue->stats().records == OutputQueue::max_records);
  constexpr auto maximum_bytes = 26091195 + 8 + header_bytes + OutputQueue::cache_capacity *
      (::bridge::printers::rdpdr::maximum_cache_event + header_bytes);
  REQUIRE(queue->stats().bytes == maximum_bytes);
  REQUIRE(queue->stats().high_water_bytes == maximum_bytes);
  std::optional<Packet> final;
  while (auto record = queue->take())
    final = std::move(record);
  REQUIRE(final->kind == Kind::frame_avc);
  REQUIRE(final->payload[0] == 0); // Producer mutation did not change owned output.
  REQUIRE(queue->stats().bytes == 0);
  REQUIRE(queue->stats().high_water_bytes == maximum_bytes);
}
TEST_CASE("Clipboard output owns one correlated result and latest scalar state outside control "
          "capacity") {
  OutputQueue queue;
  const auto state = clipboard::State{1, 1, 1024, true, true, true, true, false, false, false};
  REQUIRE(queue.push(Kind::clipboard_state, 0, clipboard::encode_state(state)) ==
          EnqueueStatus::accepted);
  auto next = state;
  next.revision = 2;
  REQUIRE(queue.push(Kind::clipboard_state, 0, clipboard::encode_state(next)) ==
          EnqueueStatus::accepted);
  REQUIRE(queue.stats().records == 1);
  for (auto bad : {state, next}) {
    if (bad.revision == 1)
      bad.generation = 2;
    else
      bad.maximum = 2048;
    REQUIRE(queue.push(Kind::clipboard_state, 0, clipboard::encode_state(bad)) ==
            EnqueueStatus::invalid);
  }
  REQUIRE(queue.push(Kind::clipboard_state, 0, clipboard::encode_state(state)) ==
          EnqueueStatus::invalid);
  const std::vector<std::uint8_t> text{0xd0, 0x96};
  auto result = clipboard::encode_result(
      {clipboard::Operation::read, clipboard::Status::accepted, 1, 2, text});
  REQUIRE(queue.push(Kind::clipboard_result, 7, result) == EnqueueStatus::accepted);
  result.back() = 65;
  REQUIRE(queue.push(Kind::clipboard_result, 8,
                     clipboard::encode_result(
                         {clipboard::Operation::read, clipboard::Status::refused, 1, 2, {}})) ==
          EnqueueStatus::full);
  REQUIRE(queue.push(Kind::heartbeat_ack, 99, {}) == EnqueueStatus::accepted);
  REQUIRE(queue.take()->kind == Kind::heartbeat_ack);
  const auto observed = queue.take();
  REQUIRE(observed->kind == Kind::clipboard_state);
  REQUIRE(clipboard::decode_state(observed->payload).revision == 2);
  const auto reply = queue.take();
  REQUIRE(reply->request_id == 7);
  const auto decoded = clipboard::decode_result(reply->payload);
  REQUIRE(std::equal(decoded.text.begin(), decoded.text.end(), text.begin(), text.end()));
  REQUIRE(queue.stats().bytes == 0);
  REQUIRE(queue.push(Kind::clipboard_command, 1,
                     clipboard::encode_command({clipboard::Operation::read, 1, 2, {}})) ==
          EnqueueStatus::invalid);
  REQUIRE(queue.push(Kind::clipboard_result, 0, reply->payload) == EnqueueStatus::invalid);
}
