#include "rdpdr_device.hpp"
#include "../clipboard/text.hpp"
#include <catch2/catch_test_macros.hpp>
#include <freerdp/client.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <future>
#include <cstdio>
#include <mutex>
#include <stdexcept>
#include <thread>
#include <vector>

namespace {
namespace p = bridge::printers;
namespace r = p::rdpdr;
using namespace std::chrono_literals;
auto selection() {
  auto value = std::make_unique<bridge::ipc::printers::Selection>();
  value->count = 2;value->max_active_jobs = 16;value->max_job_bytes = 65536;value->max_total_bytes = 131072;
  for (std::size_t i = 0; i < 2; ++i) {
    auto &item = value->printers[i];item.name.assign(i ? "Beta" : "Alpha");
    item.queue.assign(i ? "PRIVATE-QUEUE-B" : "PRIVATE-QUEUE-A");item.driver.assign("Generic");item.is_default = i == 0;
  }
  return value;
}
template<class Predicate> bool wait(const Predicate &ready) {
  const auto end = std::chrono::steady_clock::now() + 2s;
  while (!ready()) {
    if (std::chrono::steady_clock::now() >= end) return false;
    std::this_thread::sleep_for(1ms);
  }
  return true;
}
struct Backend final : p::Backend {
  std::atomic<unsigned> opens{0}, writes{0}, finishes{0}, aborts{0}, stops{0};
  std::atomic<bool> blocked{false}, entered{false};
  std::atomic<bool> block_write{false}, write_entered{false};
  std::atomic<unsigned> last_byte{0};
  std::array<char, 256> last_queue{};
  std::mutex mutex;std::condition_variable changed;
  static void stop(void *raw) noexcept {
    auto &self = *static_cast<Backend *>(raw);++self.stops;
    { std::lock_guard lock(self.mutex);self.blocked = false;self.block_write = false; }self.changed.notify_one();
  }
  p::OpenResult open(const bridge::ipc::printers::Descriptor &descriptor) noexcept override {
    const auto id = ++opens;entered = true;
    std::unique_lock lock(mutex);last_queue.fill(0);
    const auto queue = descriptor.queue.view();std::copy(queue.begin(), queue.end(), last_queue.begin());
    changed.wait(lock, [&] { return !blocked.load(); });return {p::Outcome::ok, id};
  }
  p::WriteResult write(std::uint64_t, bridge::compat::span<const std::uint8_t> bytes) noexcept override {
    ++writes;write_entered = true;
    std::unique_lock lock(mutex);changed.wait(lock, [&] { return !block_write.load(); });
    if (!bytes.empty()) last_byte = bytes.back();
    return {p::Outcome::ok, bytes.size()};
  }
  p::Outcome finish(std::uint64_t) noexcept override { ++finishes;return p::Outcome::ok; }
  p::Outcome abort(std::uint64_t) noexcept override { ++aborts;return p::Outcome::ok; }
};
struct Host : DEVMAN {
  std::vector<DEVICE *> owned;
  bool refuse = false, throw_after_add = false;
  static UINT add(DEVMAN *base, DEVICE *device) {
    auto &self = *static_cast<Host *>(base);
    if (self.refuse) return ERROR_NOT_ENOUGH_MEMORY;
    device->id = static_cast<std::uint32_t>(17 + self.owned.size());self.owned.push_back(device);
    if (self.throw_after_add) throw std::runtime_error("Synthetic registration failure");
    return CHANNEL_RC_OK;
  }
  void close() {
    for (auto *device : owned) if (device->Free(device) != CHANNEL_RC_OK) std::terminate();
    owned.clear();
  }
};
struct Receipt {
  unsigned complete = 0, discard = 0;
  NTSTATUS status = STATUS_SUCCESS;
  std::vector<std::uint8_t> bytes;
  std::thread::id thread{};
  bool destroyed = false, throw_complete = false, throw_discard = false;
  bool input_wiped = false, output_pooled = false;
  std::array<std::uint8_t, 16> header{};
  UINT complete_result = CHANNEL_RC_OK;
};
struct Call final : IRP {
  std::shared_ptr<Receipt> receipt;
  Call(DEVICE &target, Host &host, std::uint32_t major, std::uint32_t file,
       bridge::compat::span<const std::uint8_t> body, std::shared_ptr<Receipt> result, wStreamPool *pool = nullptr)
      : IRP{}, receipt(std::move(result)) {
    device = &target;devman = &host;MajorFunction = major;FileId = file;
    const auto size = (std::max)(std::size_t{64}, body.size());
    input = pool ? StreamPool_Take(pool, size) : Stream_New(nullptr, size);
    output = pool ? StreamPool_Take(pool, 32) : Stream_New(nullptr, 32);
    if (!input || !output) throw std::bad_alloc{};
    if (!body.empty()) Stream_Write(input, body.data(), body.size());
    Stream_SealLength(input);if (!Stream_SetPosition(input, 0)) std::terminate();
    Stream_Zero(output, 16);Stream_SealLength(output);
    Complete = [](IRP *base) -> UINT {
      auto &self = *static_cast<Call *>(base);auto result = self.receipt;
      ++result->complete;result->status = self.IoStatus;result->thread = std::this_thread::get_id();
      const auto *bytes = Stream_Buffer(self.output);
      std::copy_n(bytes, result->header.size(), result->header.begin());result->output_pooled = self.output->pool != nullptr;
      result->bytes.assign(bytes + 16, bytes + Stream_GetPosition(self.output));delete &self;
      if (result->throw_complete) throw std::runtime_error("Synthetic freed completion failure");
      return result->complete_result;
    };
    Discard = [](IRP *base) -> UINT {
      auto &self = *static_cast<Call *>(base);auto result = self.receipt;
      ++result->discard;result->thread = std::this_thread::get_id();delete &self;
      if (result->throw_discard) throw std::runtime_error("Synthetic freed discard failure");
      return CHANNEL_RC_OK;
    };
  }
  ~Call() {
    if (input) {
      receipt->input_wiped = std::all_of(Stream_Buffer(input), Stream_Buffer(input) + Stream_Length(input),
                                       [](auto byte) { return byte == 0; });
      Stream_Release(input);
    }
    if (output) Stream_Release(output);
    receipt->destroyed = true;
  }
};
struct Fixture {
  std::unique_ptr<bridge::ipc::printers::Selection> policy = selection();
  Backend backend;
  std::unique_ptr<rdpContext, decltype(&freerdp_client_context_free)> context{nullptr, freerdp_client_context_free};
  Host host{};
  std::vector<std::pair<Call *, std::shared_ptr<Receipt>>> calls;
  std::unique_ptr<wStreamPool, decltype(&StreamPool_Free)> stream_pool{nullptr, StreamPool_Free};
  std::unique_ptr<r::Registration> registration;
  explicit Fixture(std::string_view driver = "Generic", bool pooled = false, std::uint64_t job_limit = 65536,
                   const r::CacheSeed *seed = nullptr, r::CacheSink sink = {}) {
    policy->max_job_bytes = job_limit;policy->max_total_bytes = job_limit * 2;
    if (pooled) { stream_pool.reset(StreamPool_New(TRUE, 256));REQUIRE(stream_pool); }
    for (std::size_t i = 0; i < policy->count; ++i) policy->printers[i].driver.assign(driver);
    RDP_CLIENT_ENTRY_POINTS points{};points.Size = sizeof(points);points.Version = RDP_CLIENT_INTERFACE_VERSION;
    points.ContextSize = sizeof(rdpClientContext);context.reset(freerdp_client_context_new(&points));REQUIRE(context);
    REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_SynchronousStaticChannels, TRUE));
    REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_AsyncChannels, FALSE));
    REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_AsyncUpdate, FALSE));
    if (seed) registration = std::make_unique<r::Registration>(*context, *policy, *seed, sink, backend, r::Signal{Backend::stop, &backend});
    else registration = std::make_unique<r::Registration>(*context, *policy, backend, r::Signal{Backend::stop, &backend});
  }
  ~Fixture() {
    host.close();if (registration->shutdown() != CHANNEL_RC_OK) std::terminate();registration.reset();
    for (auto &item : calls) if (!item.second->destroyed) delete item.first;
  }
  UINT install(const char *name = "Alpha", std::uint32_t type = RDPDR_DTYP_PRINT, rdpContext *ctx = nullptr) {
    RDPDR_DEVICE device{};device.Type = type;device.Name = const_cast<char *>(name);
    DEVICE_SERVICE_ENTRY_POINTS points{&host, Host::add, &device, ctx ? ctx : context.get()};
    return registration->install(&points);
  }
  auto make(std::size_t printer, std::uint32_t major, std::uint32_t file,
            bridge::compat::span<const std::uint8_t> body) {
    auto result = std::make_shared<Receipt>();auto *call = new Call(*host.owned.at(printer), host, major, file, body, result, stream_pool.get());
    calls.emplace_back(call, result);return std::make_pair(call, result);
  }
  bool pump_until(const std::shared_ptr<Receipt> &receipt) {
    return wait([&] { (void)registration->pump();return receipt->destroyed; });
  }
};
std::uint32_t little(bridge::compat::span<const std::uint8_t> bytes, std::size_t offset = 0) {
  REQUIRE(bytes.size() >= offset + 4);
  return std::uint32_t(bytes[offset]) | std::uint32_t(bytes[offset + 1]) << 8U |
      std::uint32_t(bytes[offset + 2]) << 16U | std::uint32_t(bytes[offset + 3]) << 24U;
}
std::string unicode(bridge::compat::span<const std::uint8_t> bytes) {
  std::array<std::uint8_t, 1024> output{};
  const auto result = bridge::clipboard::decode_unicode_text(bytes, output, output.size());
  REQUIRE(result.status == bridge::clipboard::TextStatus::ok);
  return {reinterpret_cast<const char *>(output.data()), result.bytes};
}
struct CacheRecorder {
  struct Notice { std::uint64_t sequence;std::vector<std::uint8_t> body; };
  std::vector<Notice> notices;
  bool refuse = false;
  static bool send(void *raw, std::uint64_t sequence, bridge::compat::span<const std::uint8_t> body) noexcept {
    auto &self = *static_cast<CacheRecorder *>(raw);if (self.refuse) return false;
    try { self.notices.push_back({sequence, {body.begin(), body.end()}});return true; }
    catch (...) { return false; }
  }
  void drain(r::Registration &registration) {
    for (auto &notice : notices) {
      const auto stats = registration.cache_stats();REQUIRE(stats);
      if (notice.sequence > stats->acknowledged)
        (void)registration.acknowledge_cache(notice.sequence, stats->revision + 1, true);
      std::fill(notice.body.begin(), notice.body.end(), 0);
    }
  }
};
auto cached_seed() {
  auto seed = std::make_unique<r::CacheSeed>();seed->revision = 7;seed->binding_count = 2;seed->count = 3;
  const std::array<std::uint32_t, 3> ids{41,73,19};
  for (std::size_t i = 0; i < 3; ++i) {
    auto &queue = seed->queues[i];queue.id = ids[i];queue.binding = i == 2 ? 1 : 0;queue.manual = i == 1;
    queue.name.assign(i == 0 ? "Alpha Ж😀" : i == 1 ? "Manual Alpha" : "Beta");
  }
  return seed;
}
struct CachedFixture {
  std::unique_ptr<r::CacheSeed> seed = cached_seed();
  CacheRecorder recorder;
  Fixture fixture{"Generic", false, 65536, seed.get(), {CacheRecorder::send, &recorder}};
  CachedFixture() {
    REQUIRE(freerdp_settings_set_bool(fixture.context->settings, FreeRDP_RedirectPrinters, FALSE));
    REQUIRE(fixture.registration->configure_settings() == CHANNEL_RC_OK);
    for (UINT32 i = 0; i < freerdp_settings_get_uint32(fixture.context->settings, FreeRDP_DeviceCount); ++i) {
      auto *device = static_cast<RDPDR_DEVICE *>(freerdp_settings_get_pointer_array_writable(fixture.context->settings, FreeRDP_DeviceArray, i));
      REQUIRE(device);REQUIRE(device->Type == RDPDR_DTYP_PRINT);
      DEVICE_SERVICE_ENTRY_POINTS points{&fixture.host, Host::add, device, fixture.context.get()};
      REQUIRE(fixture.registration->install(&points) == CHANNEL_RC_OK);REQUIRE(device->Id != 0);
    }
  }
  ~CachedFixture() { recorder.drain(*fixture.registration); }
  UINT send(const std::vector<std::uint8_t> &bytes, UINT16 packet = PAKID_PRN_CACHE_DATA) {
    const auto cleanup = [](wStream *stream) { Stream_Free(stream, TRUE); };
    std::unique_ptr<wStream, decltype(cleanup)> stream(Stream_New(nullptr, (std::max)(std::size_t{1}, bytes.size())), cleanup);
    REQUIRE(stream);if (!bytes.empty()) Stream_Write(stream.get(), bytes.data(), bytes.size());
    Stream_SealLength(stream.get());REQUIRE(Stream_SetPosition(stream.get(), 0));
    auto *device = fixture.host.owned[0];
    const auto result = device->CustomComponentRequest(device, RDPDR_CTYP_PRN, packet, stream.get());
    if (result == CHANNEL_RC_OK) REQUIRE(Stream_GetRemainingLength(stream.get()) == 0);
    return result;
  }
};
void cache_word(std::vector<std::uint8_t> &bytes, std::uint32_t value) {
  for (unsigned i = 0; i < 4; ++i) bytes.push_back(static_cast<std::uint8_t>(value >> (i * 8U)));
}
std::vector<std::uint8_t> cache_text(std::string_view text) {
  std::array<std::uint8_t, r::maximum_cache_unicode_name> bytes{};
  const auto result = bridge::clipboard::encode_unicode_text(
      {reinterpret_cast<const std::uint8_t *>(text.data()), text.size()}, bytes, bytes.size());
  REQUIRE(result.status == bridge::clipboard::TextStatus::ok);
  return {bytes.begin(), bytes.begin() + result.bytes};
}
std::vector<std::uint8_t> cache_body(std::uint32_t kind, std::string_view title = "Alpha Ж😀",
                                   std::string_view renamed = {}, const std::vector<std::uint8_t> &config = {},
                                   unsigned port = 0, std::string_view driver = "Generic") {
  std::vector<std::uint8_t> bytes;cache_word(bytes, kind);const auto name = cache_text(title);
  if (kind == 1) {
    bytes.insert(bytes.end(), {'P','R','N',static_cast<std::uint8_t>('0' + (port + 1) / 10),static_cast<std::uint8_t>('0' + (port + 1) % 10),0,0,0});
    const auto encoded_driver = cache_text(driver);
    cache_word(bytes, 0);cache_word(bytes, static_cast<std::uint32_t>(encoded_driver.size()));
    cache_word(bytes, static_cast<std::uint32_t>(name.size()));cache_word(bytes, static_cast<std::uint32_t>(config.size()));
    bytes.insert(bytes.end(), encoded_driver.begin(), encoded_driver.end());
  } else {
    cache_word(bytes, static_cast<std::uint32_t>(name.size()));
    if (kind != 3) cache_word(bytes, kind == 4 ? static_cast<std::uint32_t>(cache_text(renamed).size()) : static_cast<std::uint32_t>(config.size()));
  }
  bytes.insert(bytes.end(), name.begin(), name.end());
  if (kind == 4) { const auto next = cache_text(renamed);bytes.insert(bytes.end(), next.begin(), next.end()); }
  else if (kind != 3) bytes.insert(bytes.end(), config.begin(), config.end());
  return bytes;
}
std::vector<std::uint8_t> metadata(const DEVICE &device) {
  return {Stream_Buffer(device.data), Stream_Buffer(device.data) + Stream_Length(device.data)};
}
std::string wire_title(const DEVICE &device) {
  const auto data = metadata(device);const auto offset = 24 + little(data, 12);
  return unicode({data.data() + offset, little(data, 16)});
}
}
TEST_CASE("Printer SDK registration exports only bounded alias driver and PRN port metadata") {
  Fixture f;REQUIRE(f.registration->released());REQUIRE(f.install() == CHANNEL_RC_OK);
  REQUIRE_FALSE(f.registration->released());REQUIRE(f.install("Beta") == CHANNEL_RC_OK);
  for (std::size_t i = 0; i < 2; ++i) {
    auto &device = *f.host.owned[i];REQUIRE(device.type == RDPDR_DTYP_PRINT);
    REQUIRE(std::string_view(device.name) == (i ? "PRN02" : "PRN01"));
    REQUIRE(device.Init(&device) == CHANNEL_RC_OK);
    const bridge::compat::span<const std::uint8_t> data{Stream_Buffer(device.data), Stream_Length(device.data)};
    REQUIRE(little(data) == (i ? 0U : 2U));REQUIRE(little(data, 4) == 0);
    REQUIRE(little(data, 8) == 0);REQUIRE(little(data, 20) == 0);
    REQUIRE(data.size() == 24 + little(data, 12) + little(data, 16));
    REQUIRE(unicode(data.subspan(24, little(data, 12))) == "Generic");
    REQUIRE(unicode(data.subspan(24 + little(data, 12), little(data, 16))) == (i ? "Beta" : "Alpha"));
    const std::string raw(reinterpret_cast<const char *>(data.data()), data.size());
    REQUIRE(raw.find("PRIVATE") == std::string::npos);
  }
  REQUIRE(f.backend.opens == 0);REQUIRE(f.install() == ERROR_INVALID_STATE);
}
TEST_CASE("Printer SDK cached seeds separate logical names from immutable backend grants and default flags") {
  CachedFixture cached;auto &f = cached.fixture;
  REQUIRE(f.host.owned.size() == 3);REQUIRE(f.registration->configure_settings() == ERROR_INVALID_STATE);
  REQUIRE(wire_title(*f.host.owned[0]) == "Alpha Ж😀");REQUIRE(wire_title(*f.host.owned[1]) == "Manual Alpha");
  REQUIRE(little(metadata(*f.host.owned[0]), 0) == RDPDR_PRINTER_ANNOUNCE_FLAG_DEFAULTPRINTER);
  REQUIRE(little(metadata(*f.host.owned[1]), 0) == 0);REQUIRE(little(metadata(*f.host.owned[2]), 0) == 0);
  std::array<std::uint8_t, 32> body{};
  auto create = f.make(1, IRP_MJ_CREATE, 0, body);
  REQUIRE(f.host.owned[1]->IRPRequest(f.host.owned[1], create.first) == CHANNEL_RC_OK);
  REQUIRE(f.pump_until(create.second));REQUIRE(create.second->status == STATUS_SUCCESS);
  REQUIRE(std::string_view(f.backend.last_queue.data()) == "PRIVATE-QUEUE-A");
  const auto key = little(create.second->bytes);
  auto close = f.make(1, IRP_MJ_CLOSE, key, body);
  REQUIRE(f.host.owned[1]->IRPRequest(f.host.owned[1], close.first) == CHANNEL_RC_OK);
  REQUIRE(f.pump_until(close.second));REQUIRE(close.second->status == STATUS_SUCCESS);
  REQUIRE(f.backend.finishes == 1);
  REQUIRE_FALSE(f.registration->cache_fence());REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);
  REQUIRE_FALSE(f.registration->cache_fence());f.host.close();
  const auto fence = f.registration->cache_fence();REQUIRE(fence);REQUIRE(fence->sequence == 0);REQUIRE(fence->revision == 7);
}
TEST_CASE("Printer SDK cache update rename and delete consume their bodies preserve opaque bytes and wait for commits") {
  CachedFixture cached;auto &f = cached.fixture;auto &device = *f.host.owned[0];
  const std::vector<std::uint8_t> config(r::maximum_cache_blob, 0xe3);
  REQUIRE(cached.send(cache_body(2, "Alpha Ж😀", {}, config)) == CHANNEL_RC_OK);
  REQUIRE(f.registration->cache_stats()->pending == 1);REQUIRE(f.registration->cache_stats()->revision == 7);
  REQUIRE(little(metadata(device), 20) == r::maximum_cache_blob);
  REQUIRE(cached.recorder.notices.size() == 1);
  const auto received = r::parse_cache_event(cached.recorder.notices[0].body);
  REQUIRE(received.status == r::CacheParseStatus::ok);REQUIRE(received.event.config.size() == config.size());
  REQUIRE(std::equal(received.event.config.begin(), received.event.config.end(), config.begin(), config.end()));
  REQUIRE(cached.send(cache_body(4, "Alpha Ж😀", "Renamed 日本語😀")) == CHANNEL_RC_OK);
  REQUIRE(wire_title(device) == "Renamed 日本語😀");REQUIRE(little(metadata(device), 20) == config.size());
  REQUIRE(f.backend.opens == 0);cached.recorder.drain(*f.registration);
  REQUIRE(f.registration->cache_stats()->pending == 0);REQUIRE(f.registration->cache_stats()->revision == 9);
  const auto renamed = metadata(device);
  REQUIRE(std::all_of(renamed.end() - config.size(), renamed.end(), [](auto byte) { return byte == 0xe3; }));
  REQUIRE(cached.send(cache_body(3, "Renamed 日本語😀")) == CHANNEL_RC_OK);
  REQUIRE(wire_title(device) == "Renamed 日本語😀");REQUIRE(little(metadata(device), 20) == 0);
  REQUIRE(std::all_of(Stream_Buffer(device.data) + Stream_Length(device.data), Stream_Buffer(device.data) + Stream_Capacity(device.data), [](auto byte) { return byte == 0; }));
  cached.recorder.drain(*f.registration);REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);
  REQUIRE_FALSE(f.registration->cache_fence());f.host.close();
  const auto fence = f.registration->cache_fence();REQUIRE(fence);REQUIRE(fence->sequence == 3);REQUIRE(fence->revision == 10);
}
TEST_CASE("Printer SDK cache admission refuses full notice queues and does not mutate metadata after refusal") {
  CachedFixture cached;auto &f = cached.fixture;
  for (unsigned n = 0; n < 16; ++n)
    REQUIRE(cached.send(cache_body(2, "Alpha Ж😀", {}, {static_cast<std::uint8_t>(n)})) == CHANNEL_RC_OK);
  REQUIRE(cached.recorder.notices.size() == 16);REQUIRE(f.registration->cache_stats()->pending == 16);
  const auto before = metadata(*f.host.owned[0]);
  REQUIRE(cached.send(cache_body(2, "Alpha Ж😀", {}, {99})) == ERROR_NOT_ENOUGH_MEMORY);
  REQUIRE(metadata(*f.host.owned[0]) == before);REQUIRE(cached.recorder.notices.size() == 16);
  cached.recorder.drain(*f.registration);REQUIRE(f.registration->cache_stats()->pending == 0);
  REQUIRE(f.registration->cache_stats()->failed);REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);
  REQUIRE_FALSE(f.registration->cache_fence());REQUIRE(f.backend.opens == 0);
}
TEST_CASE("Printer SDK cache requires ordered exact external commit receipts and never grants a fence after failure") {
  for (const unsigned profile : {0U,1U,2U,3U}) {
    CachedFixture cached;auto &f = cached.fixture;
    REQUIRE(cached.send(cache_body(2)) == CHANNEL_RC_OK);
    if (profile == 0) REQUIRE_FALSE(f.registration->acknowledge_cache(2, 8, true));
    if (profile == 1) REQUIRE_FALSE(f.registration->acknowledge_cache(1, 9, true));
    if (profile == 2) REQUIRE_FALSE(f.registration->acknowledge_cache(1, 7, false));
    if (profile == 3) REQUIRE_FALSE(std::async(std::launch::async, [&] { return f.registration->acknowledge_cache(1, 8, true); }).get());
    cached.recorder.drain(*f.registration);REQUIRE(f.registration->cache_stats()->pending == 0);
    REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);REQUIRE_FALSE(f.registration->cache_fence());
  }
}
TEST_CASE("Printer SDK cache transport refusal is atomic and XPS or foreign driver data cannot reach a backend") {
  for (const unsigned profile : {0U,1U,2U,3U}) {
    CachedFixture cached;auto &f = cached.fixture;const auto before = metadata(*f.host.owned[0]);
    if (profile == 0) {
      cached.recorder.refuse = true;
      REQUIRE(cached.send(cache_body(2, "Alpha Ж😀", {}, {17,128})) == ERROR_NOT_ENOUGH_MEMORY);
    }
    if (profile == 1) REQUIRE(cached.send(cache_body(1, "Other", {}, {}, 0, "Foreign Driver")) == ERROR_ACCESS_DENIED);
    if (profile == 2) REQUIRE(cached.send(cache_body(4, "Alpha Ж😀", "beta")) == ERROR_INVALID_DATA);
    if (profile == 3) REQUIRE(cached.send({}, PAKID_PRN_USING_XPS) == ERROR_NOT_SUPPORTED);
    REQUIRE(metadata(*f.host.owned[0]) == before);REQUIRE(cached.recorder.notices.empty());
    REQUIRE(f.registration->cache_stats()->emitted == 0);REQUIRE(f.backend.opens == 0);
  }
}
TEST_CASE("Printer SDK async job replies are correlated and only complete on the main owner thread") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);std::array<std::uint8_t, 32> create{};
  auto opened = f.make(0, IRP_MJ_CREATE, 0, create);auto *device = f.host.owned[0];
  REQUIRE(device->IRPRequest(device, opened.first) == CHANNEL_RC_OK);
  REQUIRE(opened.second->complete == 0);REQUIRE(f.pump_until(opened.second));
  REQUIRE(opened.second->complete == 1);REQUIRE(opened.second->discard == 0);
  REQUIRE(opened.second->thread == std::this_thread::get_id());REQUIRE(opened.second->status == STATUS_SUCCESS);
  const auto key = little(opened.second->bytes);REQUIRE(key == 1);
  std::array<std::uint8_t, 35> body{};body[0] = 3;body[32] = 'a';body[33] = 'b';body[34] = 'c';
  auto written = f.make(0, IRP_MJ_WRITE, key, body);
  REQUIRE(device->IRPRequest(device, written.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(written.second));
  REQUIRE(written.second->status == STATUS_SUCCESS);REQUIRE(little(written.second->bytes) == 3);
  auto closed = f.make(0, IRP_MJ_CLOSE, key, create);
  REQUIRE(device->IRPRequest(device, closed.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(closed.second));
  REQUIRE(closed.second->status == STATUS_SUCCESS);REQUIRE(f.backend.finishes == 1);
  REQUIRE(f.registration->snapshot().jobs.active_jobs == 0);
}
TEST_CASE("Printer SDK full admission completes refusal before any additional backend mutation") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);f.backend.blocked = true;
  std::array<std::uint8_t, 32> body{};auto *device = f.host.owned[0];
  for (unsigned i = 0; i < 17; ++i) {
    auto call = f.make(0, IRP_MJ_CREATE, 0, body);REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);
  }
  REQUIRE(wait([&] { return f.backend.entered.load(); }));
  REQUIRE(f.registration->snapshot().pending == 16);REQUIRE(f.backend.opens == 1);
  REQUIRE(f.calls[16].second->status == STATUS_PRINT_QUEUE_FULL);REQUIRE(f.calls[16].second->complete == 1);
  f.host.close();REQUIRE(f.registration->released());REQUIRE(f.registration->snapshot().joined);
  for (unsigned i = 0; i < 16; ++i) { REQUIRE(f.calls[i].second->discard == 1);REQUIRE(f.calls[i].second->destroyed); }
  REQUIRE(f.backend.opens == 1);REQUIRE(f.backend.aborts == 1);REQUIRE(f.backend.stops == 1);
}
TEST_CASE("Printer SDK refuses duplicate borrowed IRPs without prematurely freeing their input") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);f.backend.blocked = true;
  std::array<std::uint8_t, 32> body{};auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];
  REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);
  REQUIRE(device->IRPRequest(device, call.first) == ERROR_INVALID_STATE);
  REQUIRE_FALSE(call.second->destroyed);REQUIRE(call.second->discard == 0);
  REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);REQUIRE(call.second->discard == 1);
  REQUIRE(call.second->destroyed);REQUIRE(f.registration->snapshot().pending == 0);
}
TEST_CASE("Printer SDK malformed bodies are discarded without a host print job") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);std::array<std::uint8_t, 31> body{};
  auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];
  REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(call.second));
  REQUIRE(call.second->complete == 0);REQUIRE(call.second->discard == 1);REQUIRE(f.backend.opens == 0);
  REQUIRE_FALSE(f.registration->pump());REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);
}
TEST_CASE("Printer SDK callback failures after freeing an IRP are never retried or dereferenced") {
  for (const bool throwing : {false, true}) {
    Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);std::array<std::uint8_t, 32> body{};
    auto call = f.make(0, IRP_MJ_CREATE, 0, body);call.second->throw_complete = throwing;
    call.second->complete_result = ERROR_INTERNAL_ERROR;auto *device = f.host.owned[0];
    REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(call.second));
    REQUIRE(call.second->complete == 1);REQUIRE(call.second->destroyed);REQUIRE(call.second->discard == 0);
    REQUIRE_FALSE(f.registration->pump());REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);
  }
}
TEST_CASE("Printer SDK rejects foreign contexts names async flags and unsupported printer cache without an ACK") {
  Fixture f;REQUIRE(f.install("Other") == ERROR_INVALID_STATE);
  REQUIRE(f.install("Alpha", RDPDR_DTYP_FILESYSTEM) == ERROR_INVALID_PARAMETER);
  REQUIRE(freerdp_settings_set_bool(f.context->settings, FreeRDP_AsyncChannels, TRUE));
  REQUIRE(f.install() == ERROR_INVALID_PARAMETER);
  REQUIRE(freerdp_settings_set_bool(f.context->settings, FreeRDP_AsyncChannels, FALSE));
  REQUIRE(f.install() == CHANNEL_RC_OK);auto *device = f.host.owned[0];
  REQUIRE(device->CustomComponentRequest(device, RDPDR_CTYP_PRN, PAKID_PRN_CACHE_DATA, nullptr) == ERROR_NOT_SUPPORTED);
  REQUIRE_FALSE(f.registration->pump());REQUIRE(f.backend.opens == 0);
}
TEST_CASE("Throwing SDK registration retains wrappers through the host final Free acknowledgement") {
  Fixture f;f.host.throw_after_add = true;REQUIRE(f.install() == ERROR_INTERNAL_ERROR);
  REQUIRE_FALSE(f.registration->released());REQUIRE(f.host.owned.size() == 1);
  f.host.close();REQUIRE(f.registration->released());REQUIRE(f.registration->snapshot().joined);
}
TEST_CASE("Printer SDK advertisement preserves bounded non-ASCII driver scalars without host queue leakage") {
  const std::string driver = "Generic \xD0\x96\xE6\x97\xA5\xF0\x9F\x98\x80";
  Fixture f(driver);REQUIRE(f.install() == CHANNEL_RC_OK);auto &device = *f.host.owned[0];
  const bridge::compat::span<const std::uint8_t> data{Stream_Buffer(device.data), Stream_Length(device.data)};
  REQUIRE(unicode(data.subspan(24, little(data, 12))) == driver);
  REQUIRE(unicode(data.subspan(24 + little(data, 12), little(data, 16))) == "Alpha");
  REQUIRE(data.size() <= 666);REQUIRE(f.backend.opens == 0);
}
TEST_CASE("Printer SDK validates metadata before borrowing streams or mutating the print backend") {
  for (const unsigned mode : {0U, 1U, 2U, 3U}) {
    Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);std::array<std::uint8_t, 32> body{};
    auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];
    if (mode == 0) REQUIRE(Stream_SetPosition(call.first->output, 15));
    if (mode == 1) call.first->devman = nullptr;
    if (mode == 2) REQUIRE(Stream_SetPosition(call.first->input, 33));
    if (mode == 3) call.first->Complete = nullptr;
    REQUIRE(device->IRPRequest(device, call.first) != CHANNEL_RC_OK);
    REQUIRE(call.second->discard == 1);REQUIRE(call.second->destroyed);
    REQUIRE(f.registration->snapshot().pending == 0);REQUIRE(f.backend.opens == 0);
  }
}
TEST_CASE("Printer SDK foreign producer calls no SDK completion and borrows no document") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);std::array<std::uint8_t, 32> body{};
  auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];UINT result = CHANNEL_RC_OK;
  std::thread other([&] { result = device->IRPRequest(device, call.first); });other.join();
  REQUIRE(result == ERROR_INVALID_STATE);REQUIRE_FALSE(call.second->destroyed);
  REQUIRE(call.second->complete == 0);REQUIRE(call.second->discard == 0);
  REQUIRE(f.registration->snapshot().pending == 0);REQUIRE(f.backend.opens == 0);
}
TEST_CASE("Printer SDK stop followed by Free drains owned IRPs once before stream metadata release") {
  Fixture f;REQUIRE(f.install() == CHANNEL_RC_OK);f.backend.blocked = true;
  std::array<std::uint8_t, 32> body{};auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];
  REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);
  REQUIRE(wait([&] { return f.backend.entered.load(); }));
  f.registration->request_stop();REQUIRE(device->Free(device) == CHANNEL_RC_OK);
  REQUIRE(call.second->discard == 1);REQUIRE(call.second->destroyed);REQUIRE(device->data == nullptr);
  REQUIRE(device->Free(device) == CHANNEL_RC_OK);REQUIRE(call.second->discard == 1);
  REQUIRE(f.registration->snapshot().joined);REQUIRE(f.registration->snapshot().pending == 0);
}
TEST_CASE("Queued printer IO never retains SDK pool streams across an idle trim") {
  Fixture f("Generic", true);REQUIRE(f.install() == CHANNEL_RC_OK);f.backend.blocked = true;
  std::array<std::uint8_t, 32> body{};auto call = f.make(0, IRP_MJ_CREATE, 0, body);auto *device = f.host.owned[0];
  REQUIRE(StreamPool_UsedCount(f.stream_pool.get()) == 2);
  REQUIRE(device->IRPRequest(device, call.first) == CHANNEL_RC_OK);
  REQUIRE(wait([&] { return f.backend.entered.load(); }));
  REQUIRE(StreamPool_UsedCount(f.stream_pool.get()) == 0);
  StreamPool_Clear(f.stream_pool.get()); // Safe only after the preceding zero-use proof.
  REQUIRE_FALSE(call.second->destroyed);f.registration->request_stop();
  REQUIRE(f.registration->shutdown() == CHANNEL_RC_OK);REQUIRE(call.second->discard == 1);
  REQUIRE(call.second->destroyed);REQUIRE(StreamPool_UsedCount(f.stream_pool.get()) == 0);
}
TEST_CASE("One MiB printer writes survive SDK pool reclamation and restore their exact response header") {
  Fixture f("Generic", true, 2 * 1024 * 1024);REQUIRE(f.install() == CHANNEL_RC_OK);
  auto *device = f.host.owned[0];std::array<std::uint8_t, 32> empty{};
  auto opened = f.make(0, IRP_MJ_CREATE, 0, empty);
  REQUIRE(device->IRPRequest(device, opened.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(opened.second));
  const auto key = little(opened.second->bytes);
  std::vector<std::uint8_t> body(32 + r::maximum_transfer_bytes, 0xa7);
  body[0] = body[1] = body[3] = 0;body[2] = 16;
  f.backend.block_write = true;auto written = f.make(0, IRP_MJ_WRITE, key, body);
  for (unsigned i = 0; i < 12; ++i) Stream_Buffer(written.first->output)[i] = static_cast<std::uint8_t>(i + 1);
  REQUIRE(device->IRPRequest(device, written.first) == CHANNEL_RC_OK);
  REQUIRE(wait([&] { return f.backend.write_entered.load(); }));
  REQUIRE(StreamPool_UsedCount(f.stream_pool.get()) == 0);StreamPool_Clear(f.stream_pool.get());
  REQUIRE_FALSE(written.second->destroyed);
  { std::lock_guard lock(f.backend.mutex);f.backend.block_write = false; }f.backend.changed.notify_one();
  REQUIRE(f.pump_until(written.second));REQUIRE(written.second->status == STATUS_SUCCESS);
  REQUIRE(little(written.second->bytes) == r::maximum_transfer_bytes);REQUIRE(f.backend.writes == 16);
  REQUIRE(f.backend.last_byte == 0xa7);REQUIRE(written.second->input_wiped);REQUIRE(written.second->output_pooled);
  for (unsigned i = 0; i < 12; ++i) REQUIRE(written.second->header[i] == static_cast<std::uint8_t>(i + 1));
  REQUIRE(StreamPool_UsedCount(f.stream_pool.get()) == 0);
  auto closed = f.make(0, IRP_MJ_CLOSE, key, empty);
  REQUIRE(device->IRPRequest(device, closed.first) == CHANNEL_RC_OK);REQUIRE(f.pump_until(closed.second));
  const auto stats = f.registration->input_stats();REQUIRE(stats);
  REQUIRE(stats->copies == 3);REQUIRE(stats->copied_bytes == body.size() + 64);
  REQUIRE(stats->current_bytes == 0);REQUIRE(stats->peak_bytes == body.size());
  std::printf("{\"scope\":\"owned-printer-input-copy\",\"copies\":%llu,\"bytes\":%llu,\"peakBytes\":%llu,\"maxCopyUs\":%llu}\n",
    static_cast<unsigned long long>(stats->copies), static_cast<unsigned long long>(stats->copied_bytes),
    static_cast<unsigned long long>(stats->peak_bytes), static_cast<unsigned long long>(stats->max_copy_us));
}
