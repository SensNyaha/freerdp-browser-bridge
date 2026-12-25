#include "rdpdr_device.hpp"
#include "rdpdr_input_lease.hpp"
#include "../clipboard/text.hpp"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdlib>
#include <limits>
#include <stdexcept>
#include <thread>
#include <freerdp/settings.h>
#include <winpr/error.h>

namespace bridge::printers::rdpdr {
namespace {
static_assert(static_cast<std::uint32_t>(NtStatus::success) == static_cast<std::uint32_t>(STATUS_SUCCESS));
static_assert(static_cast<std::uint32_t>(NtStatus::invalid_handle) == static_cast<std::uint32_t>(STATUS_INVALID_HANDLE));
static_assert(static_cast<std::uint32_t>(NtStatus::invalid_parameter) == static_cast<std::uint32_t>(STATUS_INVALID_PARAMETER));
static_assert(static_cast<std::uint32_t>(NtStatus::disk_full) == static_cast<std::uint32_t>(STATUS_DISK_FULL));
static_assert(static_cast<std::uint32_t>(NtStatus::device_not_ready) == static_cast<std::uint32_t>(STATUS_DEVICE_NOT_READY));
static_assert(static_cast<std::uint32_t>(NtStatus::not_supported) == static_cast<std::uint32_t>(STATUS_NOT_SUPPORTED));
static_assert(static_cast<std::uint32_t>(NtStatus::print_queue_full) == static_cast<std::uint32_t>(STATUS_PRINT_QUEUE_FULL));
static_assert(static_cast<std::uint32_t>(NtStatus::io_device_error) == static_cast<std::uint32_t>(STATUS_IO_DEVICE_ERROR));
static_assert(IRP_MJ_CREATE == 0 && IRP_MJ_CLOSE == 2 && IRP_MJ_WRITE == 4);
static_assert(printer_io_mask == (RDPDR_IRP_MJ_CREATE | RDPDR_IRP_MJ_CLOSE | RDPDR_IRP_MJ_WRITE));
constexpr std::size_t response_header_bytes = 16;
constexpr std::size_t maximum_announcement = 24 + 2 * maximum_cache_unicode_name + maximum_cache_blob;
struct StreamDelete {
  void operator()(wStream *stream) const noexcept {
    if (!stream) return;
    if (Stream_Buffer(stream)) std::fill_n(Stream_Buffer(stream), Stream_Capacity(stream), std::uint8_t{0});
    Stream_Free(stream, TRUE);
  }
};
using OwnedStream = std::unique_ptr<wStream, StreamDelete>;
struct DescriptorDelete { void operator()(RDPDR_DEVICE *device) const noexcept { freerdp_device_free(device); } };
[[noreturn]] void unsafe_lifetime() noexcept { std::_Exit(205); }
UINT discard(IRP *&irp, UINT reason) noexcept {
  if (!irp) return reason;
  const auto callback = irp->Discard;
  if (!callback) { irp = nullptr;return ERROR_INVALID_PARAMETER; }
  auto *transferred = irp;irp = nullptr;
  try { const auto result = callback(transferred);return result == CHANNEL_RC_OK ? reason : result; }
  catch (...) { return ERROR_INTERNAL_ERROR; }
}
UINT complete(IRP *&irp, const Reply &reply) noexcept {
  if (!irp || !irp->Complete || !irp->output || reply.size > maximum_reply_bytes ||
      Stream_GetPosition(irp->output) != response_header_bytes ||
      Stream_Capacity(irp->output) < response_header_bytes + reply.size)
    return discard(irp, ERROR_INVALID_DATA);
  irp->IoStatus = static_cast<NTSTATUS>(reply.status);
  if (reply.size) Stream_Write(irp->output, reply.bytes.data(), reply.size);
  const auto callback = irp->Complete;auto *transferred = irp;irp = nullptr;
  try { return callback(transferred); } catch (...) { return ERROR_INTERNAL_ERROR; }
}
Reply failure(NtStatus status, std::uint32_t major) noexcept {
  Reply result;result.status = status;
  result.size = major == IRP_MJ_WRITE ? 5 : 4;return result;
}
}
struct Registration::Impl {
  struct Device final : DEVICE {
    Impl &owner;
    const std::uint16_t printer;
    const std::uint16_t binding;
    const std::uint32_t logical_id;
    std::array<char, 65> title{};
    std::array<char, 8> port{};
    CacheName logical_name{}, driver_name{};
    std::array<std::uint8_t, maximum_cache_unicode_name> driver_unicode{};
    std::size_t driver_bytes = 0, cache_offset = 0, cache_size = 0;
    bool is_default = false;
    DEVMAN *manager = nullptr;
    bool attempted = false;
    std::atomic<bool> registered{false}, freed{false};
    Device(Impl &parent, std::uint16_t index, const ipc::printers::Descriptor &descriptor,
           std::uint16_t selected_binding, std::uint32_t queue_id, const CacheName &wire_name,
           compat::span<const std::uint8_t> config, bool cached)
        : DEVICE{}, owner(parent), printer(index), binding(selected_binding), logical_id(queue_id),
          is_default(descriptor.is_default) {
      const auto alias = descriptor.name.view(), driver = descriptor.driver.view();
      logical_name.assign(wire_name.view());driver_name.assign(driver);
      if (cached) {
        constexpr std::string_view prefix = ":BRIDGE-PRINTER-";
        std::copy(prefix.begin(), prefix.end(), title.begin());
        title[prefix.size()] = static_cast<char>('0' + (index + 1) / 10);
        title[prefix.size() + 1] = static_cast<char>('0' + (index + 1) % 10);
      } else std::copy(alias.begin(), alias.end(), title.begin());
      port[0] = 'P';port[1] = 'R';port[2] = 'N';
      port[3] = static_cast<char>('0' + (index + 1) / 10);
      port[4] = static_cast<char>('0' + (index + 1) % 10);
      const auto encoded = clipboard::encode_unicode_text(
          {reinterpret_cast<const std::uint8_t *>(driver.data()), driver.size()}, driver_unicode, driver_unicode.size());
      if (encoded.status != clipboard::TextStatus::ok) throw std::invalid_argument("Invalid printer metadata");
      driver_bytes = encoded.bytes;
      // Cached devices can be renamed/updated without growing SDK-owned metadata.
      OwnedStream owned(Stream_New(nullptr, cached ? maximum_announcement : 24 + driver_bytes + 130));
      if (!owned) throw std::bad_alloc{};
      const auto layout = make_data(owned.get(), logical_name, config);
      if (!layout) throw std::invalid_argument("Invalid printer metadata");
      cache_offset = *layout;cache_size = config.size();data = owned.release();
      type = RDPDR_DTYP_PRINT;this->name = port.data();
      Init = initialize;Free = release;IRPRequest = request;CustomComponentRequest = component;
    }
    ~Device() { StreamDelete{}(data); }
    std::optional<std::size_t> make_data(wStream *stream, const CacheName &display_name,
                                        compat::span<const std::uint8_t> config) const noexcept {
      if (!stream || display_name.size > maximum_cache_name || config.size() > maximum_cache_blob) return {};
      std::array<std::uint8_t, maximum_cache_unicode_name> encoded_name{};
      const auto encoded = clipboard::encode_unicode_text(
          {reinterpret_cast<const std::uint8_t *>(display_name.storage.data()), display_name.size}, encoded_name, encoded_name.size());
      const auto needed = 24 + driver_bytes + encoded.bytes + config.size();
      if (encoded.status != clipboard::TextStatus::ok || needed > Stream_Capacity(stream) || !Stream_SetPosition(stream, 0)) return {};
      std::fill_n(Stream_Buffer(stream), Stream_Capacity(stream), std::uint8_t{0});
      Stream_Write_UINT32(stream, is_default ? RDPDR_PRINTER_ANNOUNCE_FLAG_DEFAULTPRINTER : 0);
      Stream_Write_UINT32(stream, 0);Stream_Write_UINT32(stream, 0);
      Stream_Write_UINT32(stream, static_cast<std::uint32_t>(driver_bytes));
      Stream_Write_UINT32(stream, static_cast<std::uint32_t>(encoded.bytes));
      Stream_Write_UINT32(stream, static_cast<std::uint32_t>(config.size()));
      Stream_Write(stream, driver_unicode.data(), driver_bytes);Stream_Write(stream, encoded_name.data(), encoded.bytes);
      const auto offset = Stream_GetPosition(stream);
      if (!config.empty()) Stream_Write(stream, config.data(), config.size());
      Stream_SealLength(stream);return offset;
    }
    static UINT initialize(DEVICE *base) noexcept {
      if (!base) return ERROR_INVALID_PARAMETER;
      auto &self = *static_cast<Device *>(base);
      return self.registered.load() && !self.freed.load() && self.owner.on_thread() &&
          !self.owner.failed.load() && !self.owner.dispatch->snapshot().stopping ? CHANNEL_RC_OK : ERROR_INVALID_STATE;
    }
    static UINT release(DEVICE *base) noexcept {
      if (!base) return ERROR_INVALID_PARAMETER;
      auto &self = *static_cast<Device *>(base);
      if (self.freed.load()) return CHANNEL_RC_OK;
      // SDK ignores Free errors and proceeds to free its stream pool. A live
      // borrowed request may therefore never survive a failed final join.
      if (self.owner.shutdown() != CHANNEL_RC_OK) unsafe_lifetime();
      StreamDelete{}(self.data);self.data = nullptr;
      self.freed.store(true);return CHANNEL_RC_OK;
    }
    static UINT request(DEVICE *base, IRP *irp) noexcept {
      if (!base || !irp) return ERROR_INVALID_PARAMETER;
      return static_cast<Device *>(base)->owner.request(*static_cast<Device *>(base), irp);
    }
    static UINT component(DEVICE *base, UINT16 component, UINT16 packet, wStream *body) noexcept {
      if (!base) return ERROR_INVALID_PARAMETER;
      auto &self = *static_cast<Device *>(base);
      return self.owner.cache_request(self, component, packet, body);
    }
  };
  struct Owned {
    std::uintptr_t ticket = 0;
    IRP *irp = nullptr;
    Device *device = nullptr;
    QueuedIrpLease lease{};
  };
  rdpContext &context;
  const std::thread::id thread = std::this_thread::get_id();
  const std::uint32_t join_ms;
  const std::uint16_t count;
  const bool cache_enabled;
  const CacheSink cache_sink;
  std::array<std::unique_ptr<Device>, ipc::printers::maximum_devices> devices{};
  std::array<Owned, maximum_pending_requests> pending{};
  std::unique_ptr<Dispatch> dispatch;
  std::uintptr_t next = 1;
  std::atomic<bool> failed{false};
  InputLeaseStats input_stats{};
  OwnedStream cache_scratch;
  std::array<std::uint64_t, maximum_pending_cache_events> cache_pending{};
  std::uint64_t cache_next = 1, cache_emitted = 0, cache_acknowledged = 0, cache_revision = 0;
  std::size_t cache_head = 0, cache_count = 0;
  bool settings_attempted = false;
  bool busy = false, entering = false, closing = false, closed = false;
  Impl(rdpContext &ctx, const ipc::printers::Selection &selection, Backend &backend,
       Signal stop, Signal wake, std::uint32_t timeout, const CacheSeed *seed = nullptr, CacheSink sink = {})
      : context(ctx), join_ms(timeout), count(seed ? seed->count : selection.count),
        cache_enabled(seed != nullptr), cache_sink(sink) {
    ipc::printers::validate(selection);
    if (!ctx.settings || timeout < 1000 || timeout > 15000) throw std::invalid_argument("Invalid printer registration");
    std::unique_ptr<ipc::printers::Selection> derived;
    const auto *jobs = &selection;
    if (seed) {
      validate_cache_seed(*seed);
      if (seed->binding_count != selection.count || !sink.send) throw std::invalid_argument("Invalid printer cache owner");
      cache_revision = seed->revision;
      cache_scratch.reset(Stream_New(nullptr, maximum_announcement));
      if (!cache_scratch) throw std::bad_alloc{};
      derived = std::make_unique<ipc::printers::Selection>(selection);derived->count = count;
      for (std::uint16_t i = 0; i < count; ++i) {
        auto &printer = derived->printers[i];printer = selection.printers[seed->queues[i].binding];
        constexpr std::string_view prefix = "PRINT-";
        printer.name.assign(prefix);printer.name.storage[prefix.size()] = static_cast<char>('0' + (i + 1) / 10);
        printer.name.storage[prefix.size() + 1] = static_cast<char>('0' + (i + 1) % 10);
        printer.name.size = static_cast<std::uint16_t>(prefix.size() + 2);
        printer.is_default = printer.is_default && !seed->queues[i].manual;
      }
      jobs = derived.get();
    }
    for (std::uint16_t i = 0; i < count; ++i) {
      const auto name = seed ? std::optional<CacheName>{seed->queues[i].name} : cache_utf8_name(selection.printers[i].name.view());
      if (!name) throw std::invalid_argument("Invalid printer metadata");
      devices[i] = std::make_unique<Device>(*this, i, jobs->printers[i], seed ? seed->queues[i].binding : i,
          seed ? seed->queues[i].id : 0, *name, seed ? seed->queues[i].config : compat::span<const std::uint8_t>{}, cache_enabled);
    }
    dispatch = std::make_unique<Dispatch>(*jobs, backend, stop, wake);
  }
  bool on_thread() const noexcept { return thread == std::this_thread::get_id(); }
  void fail() noexcept { failed.store(true);dispatch->request_stop(); }
  UINT cache_request(Device &source, UINT16 component, UINT16 packet, wStream *stream) noexcept {
    const auto refuse = [&](UINT reason) { fail();return reason; };
    if (!on_thread()) return refuse(ERROR_INVALID_STATE);
    if (!cache_enabled || component != RDPDR_CTYP_PRN || packet != PAKID_PRN_CACHE_DATA)
      return refuse(ERROR_NOT_SUPPORTED);
    if (busy || entering || closing || closed || failed.load() || dispatch->snapshot().stopping ||
        !source.registered.load() || source.freed.load()) return refuse(ERROR_INVALID_STATE);
    if (!stream || Stream_Length(stream) > Stream_Capacity(stream) || Stream_GetPosition(stream) > Stream_Length(stream))
      return refuse(ERROR_INVALID_DATA);
    const auto size = Stream_GetRemainingLength(stream);
    if (size > maximum_cache_event) return refuse(ERROR_NOT_ENOUGH_MEMORY);
    const compat::span<const std::uint8_t> bytes(static_cast<const std::uint8_t *>(Stream_ConstPointer(stream)), size);
    const auto parsed = parse_cache_event(bytes);
    if (parsed.status != CacheParseStatus::ok) return refuse(parsed.status == CacheParseStatus::limit ? ERROR_NOT_ENOUGH_MEMORY : ERROR_INVALID_DATA);
    if (cache_count == cache_pending.size() || !cache_next) return refuse(ERROR_NOT_ENOUGH_MEMORY);
    busy = true;struct Done {
      Impl &self;
      ~Done() { std::fill_n(Stream_Buffer(self.cache_scratch.get()), Stream_Capacity(self.cache_scratch.get()), std::uint8_t{0});self.busy = false; }
    } done{*this};
    const auto &event = parsed.event;
    Device *target = nullptr;
    for (auto &device : devices)
      if (device && equal_cache_name(device->logical_name.view(), event.name.view())) target = device.get();
    if (event.kind == CacheEventKind::add) {
      if (event.port >= count || !devices[event.port] ||
          event.driver.view() != devices[event.port]->driver_name.view() ||
          (target && target->binding != devices[event.port]->binding)) return refuse(ERROR_ACCESS_DENIED);
    }
    if (target && event.kind == CacheEventKind::rename)
      for (const auto &device : devices)
        if (device && device.get() != target && equal_cache_name(device->logical_name.view(), event.new_name.view()))
          return refuse(ERROR_INVALID_DATA);
    const auto next_name = event.kind == CacheEventKind::rename ? event.new_name : target ? target->logical_name : CacheName{};
    compat::span<const std::uint8_t> config{};
    std::optional<std::size_t> offset;
    if (target) {
      if (!target->data || target->freed.load()) return refuse(ERROR_INVALID_STATE);
      if (event.kind == CacheEventKind::add || event.kind == CacheEventKind::update) config = event.config;
      else if (event.kind == CacheEventKind::rename)
        config = {Stream_Buffer(target->data) + target->cache_offset, target->cache_size};
      offset = target->make_data(cache_scratch.get(), next_name, config);
      if (!offset) return refuse(ERROR_INVALID_DATA);
    }
    if (!Stream_SetPosition(stream, Stream_Length(stream))) return refuse(ERROR_INVALID_DATA);
    if (!cache_sink.send(cache_sink.context, cache_next, bytes)) return refuse(ERROR_NOT_ENOUGH_MEMORY);
    cache_pending[(cache_head + cache_count) % cache_pending.size()] = cache_next;
    ++cache_count;cache_emitted = cache_next;cache_next = cache_next == (std::numeric_limits<std::uint64_t>::max)() ? 0 : cache_next + 1;
    if (target) {
      const auto length = Stream_Length(cache_scratch.get());
      if (length > Stream_Capacity(target->data) || !Stream_SetPosition(target->data, 0)) return refuse(ERROR_INVALID_DATA);
      std::fill_n(Stream_Buffer(target->data), Stream_Capacity(target->data), std::uint8_t{0});
      Stream_Write(target->data, Stream_Buffer(cache_scratch.get()), length);Stream_SealLength(target->data);
      target->logical_name = next_name;target->cache_offset = *offset;target->cache_size = config.size();
    }
    return CHANNEL_RC_OK; // One-way protocol admission; external commit is acknowledged separately.
  }
  bool acknowledge_cache(std::uint64_t sequence, std::uint64_t revision, bool accepted) noexcept {
    if (!on_thread()) { fail();return false; }
    if (!cache_enabled || busy || entering || closing || !cache_count || cache_pending[cache_head] != sequence ||
        (accepted ? cache_revision == (std::numeric_limits<std::uint64_t>::max)() || revision != cache_revision + 1
                  : revision != cache_revision)) { fail();return false; }
    cache_pending[cache_head] = 0;cache_head = (cache_head + 1) % cache_pending.size();--cache_count;
    cache_acknowledged = sequence;
    if (!accepted) { fail();return false; }
    cache_revision = revision;return !failed.load();
  }
  Owned *find(IRP *irp) noexcept {
    for (auto &item : pending) if (item.irp == irp) return &item;
    return nullptr;
  }
  Owned take(std::uintptr_t ticket) noexcept {
    for (auto &item : pending) if (item.ticket == ticket) { const auto result = item;item = {};return result; }
    unsafe_lifetime(); // A foreign completion must not become an SDK pointer.
  }
  void release_input(const Owned &owned, IRP &irp) noexcept {
    if (!owned.lease.wipe(irp)) unsafe_lifetime();
    const auto bytes = Stream_Capacity(owned.lease.input);
    if (bytes > input_stats.current_bytes) unsafe_lifetime();
    input_stats.current_bytes -= bytes;
  }
  UINT request(Device &device, IRP *irp) noexcept {
    if (!on_thread()) { fail();return ERROR_INVALID_STATE; } // No SDK callback on the foreign producer.
    if (find(irp)) { fail();return ERROR_INVALID_STATE; } // Never discard a still-borrowed duplicate.
    if (busy || entering || closing || closed || failed.load() || !device.registered.load() || device.freed.load()) {
      fail();return discard(irp, ERROR_INVALID_STATE);
    }
    busy = true;struct Done { bool &busy;~Done() { busy = false; } } done{busy};
    if (irp->device != &device || irp->devman != device.manager || !irp->input || !irp->output ||
        !irp->Complete || !irp->Discard || Stream_GetPosition(irp->input) > Stream_Length(irp->input) ||
        Stream_GetPosition(irp->output) != response_header_bytes || Stream_Capacity(irp->output) < response_header_bytes ||
        Stream_GetRemainingLength(irp->input) > maximum_request_bytes) {
      fail();return discard(irp, ERROR_INVALID_DATA);
    }
    if (!Stream_EnsureRemainingCapacity(irp->output, maximum_reply_bytes)) { fail();return discard(irp, ERROR_NOT_ENOUGH_MEMORY); }
    if (irp->cancelled) return discard(irp, CHANNEL_RC_OK);
    if (irp->MajorFunction != IRP_MJ_CREATE && irp->MajorFunction != IRP_MJ_WRITE && irp->MajorFunction != IRP_MJ_CLOSE) {
      Reply reply;reply.status = NtStatus::not_supported;
      reply.size = irp->MajorFunction == IRP_MJ_READ || irp->MajorFunction == IRP_MJ_DEVICE_CONTROL ? 4 : 0;
      const auto result = complete(irp, reply);if (result != CHANNEL_RC_OK) fail();return result;
    }
    Owned *slot = nullptr;for (auto &item : pending) if (!item.irp) { slot = &item;break; }
    if (!slot || !next) {
      const auto result = complete(irp, failure(NtStatus::print_queue_full, irp->MajorFunction));
      if (result != CHANNEL_RC_OK) fail();
      return result;
    }
    constexpr auto input_limit = maximum_pending_requests * maximum_request_bytes;
    const auto needed = (std::max)(std::size_t{1}, Stream_GetRemainingLength(irp->input));
    if (input_stats.current_bytes > input_limit || needed > input_limit - input_stats.current_bytes) {
      fail();return discard(irp, ERROR_NOT_ENOUGH_MEMORY);
    }
    const auto copy_start = std::chrono::steady_clock::now();
    const auto lease = QueuedIrpLease::detach(*irp);
    if (!lease) { fail();return discard(irp, ERROR_NOT_ENOUGH_MEMORY); }
    const auto elapsed = std::chrono::duration_cast<std::chrono::microseconds>(
        std::chrono::steady_clock::now() - copy_start).count();
    const auto bytes = Stream_Capacity(lease->input);
    const auto maximum_counter = (std::numeric_limits<std::uint64_t>::max)();
    if (input_stats.copies != maximum_counter) ++input_stats.copies;
    input_stats.copied_bytes += (std::min)(static_cast<std::uint64_t>(Stream_Length(lease->input)),
                                         maximum_counter - input_stats.copied_bytes);
    input_stats.current_bytes += bytes;
    input_stats.peak_bytes = (std::max)(input_stats.peak_bytes, input_stats.current_bytes);
    input_stats.max_copy_us = (std::max)(input_stats.max_copy_us, static_cast<std::uint64_t>(elapsed));
    const Owned owned{next, irp, &device, *lease};
    const Request request{next, device.printer, irp->MajorFunction, irp->MinorFunction, irp->FileId,
      {static_cast<const std::uint8_t *>(Stream_ConstPointer(irp->input)), Stream_GetRemainingLength(irp->input)}};
    const auto result = dispatch->submit(request);
    if (result != Admission::accepted) {
      release_input(owned, *irp);
      fail();return discard(irp, ERROR_INVALID_STATE);
    }
    *slot = owned;
    next = next == (std::numeric_limits<std::uintptr_t>::max)() ? 0 : next + 1;
    return CHANNEL_RC_OK;
  }
  bool pump() noexcept {
    if (!on_thread() || busy || entering || closing || closed || failed.load()) return false;
    busy = true;struct Done { bool &busy;~Done() { busy = false; } } done{busy};
    for (std::size_t i = 0; i < maximum_pending_requests; ++i) {
      auto completion = dispatch->poll();if (!completion) break;
      auto owned = take(completion->owner);auto *irp = owned.irp;owned.irp = nullptr;
      if (!irp) unsafe_lifetime();
      if (irp->device != owned.device || irp->devman != owned.device->manager ||
          !owned.lease.matches(*irp)) unsafe_lifetime();
      release_input(owned, *irp);
      if (completion->discard || completion->reply.malformed || irp->cancelled) {
        const auto result = discard(irp, CHANNEL_RC_OK);
        if (result != CHANNEL_RC_OK || completion->discard || completion->reply.malformed) { fail();return false; }
      } else {
        if (!owned.lease.prepare_reply(*irp)) { fail();(void)discard(irp, ERROR_NOT_ENOUGH_MEMORY);return false; }
        if (complete(irp, completion->reply) != CHANNEL_RC_OK) { fail();return false; }
      }
    }
    return !dispatch->snapshot().stopping;
  }
  UINT shutdown() noexcept {
    if (!on_thread() && !dispatch->snapshot().joined) return ERROR_BUSY;
    if (closed) return CHANNEL_RC_OK;
    if (busy || entering || closing) return ERROR_BUSY;
    closing = true;dispatch->request_stop();
    if (!dispatch->join(join_ms)) { closing = false;return ERROR_TIMEOUT; }
    UINT result = CHANNEL_RC_OK;
    while (auto completion = dispatch->poll()) {
      auto owned = take(completion->owner);auto *irp = owned.irp;owned.irp = nullptr;
      if (!irp) unsafe_lifetime();
      release_input(owned, *irp);
      const auto status = discard(irp, CHANNEL_RC_OK);if (status != CHANNEL_RC_OK) result = status;
    }
    for (const auto &item : pending) if (item.irp) unsafe_lifetime();
    closed = true;closing = false;return result;
  }
};
Registration::Registration(rdpContext &context, const ipc::printers::Selection &selection, Backend &backend,
                           Signal stop, Signal wake, std::uint32_t timeout)
    : impl_(std::make_unique<Impl>(context, selection, backend, stop, wake, timeout)) {}
Registration::Registration(rdpContext &context, const ipc::printers::Selection &selection, const CacheSeed &seed,
                           CacheSink sink, Backend &backend, Signal stop, Signal wake, std::uint32_t timeout)
    : impl_(std::make_unique<Impl>(context, selection, backend, stop, wake, timeout, &seed, sink)) {}
Registration::~Registration() {
  if (!released() || shutdown() != CHANNEL_RC_OK || impl_->cache_count) unsafe_lifetime();
}
bool Registration::released() const noexcept {
  for (const auto &device : impl_->devices) if (device && device->registered.load() && !device->freed.load()) return false;
  return !impl_->busy && !impl_->entering && !impl_->closing;
}
bool Registration::for_context(const rdpContext &context) const noexcept { return &impl_->context == &context; }
DispatchSnapshot Registration::snapshot() const noexcept { return impl_->dispatch->snapshot(); }
std::optional<InputLeaseStats> Registration::input_stats() const noexcept {
  if (!impl_->on_thread()) return {};
  return impl_->input_stats;
}
std::optional<CacheStats> Registration::cache_stats() const noexcept {
  const auto &self = *impl_;if (!self.on_thread() || !self.cache_enabled) return {};
  return CacheStats{self.cache_emitted, self.cache_acknowledged, self.cache_revision, self.cache_count, self.failed.load()};
}
std::optional<CacheFence> Registration::cache_fence() const noexcept {
  const auto &self = *impl_;
  if (!self.on_thread() || !self.cache_enabled || !self.closed || !released() || self.cache_count || self.failed.load()) return {};
  return CacheFence{self.cache_emitted, self.cache_revision};
}
bool Registration::acknowledge_cache(std::uint64_t sequence, std::uint64_t revision, bool accepted) noexcept {
  return impl_->acknowledge_cache(sequence, revision, accepted);
}
UINT Registration::configure_settings() noexcept {
  auto &self = *impl_;
  if (!self.on_thread() || !self.cache_enabled || self.busy || self.entering || self.closing || self.closed ||
      self.failed.load() || self.settings_attempted || self.dispatch->snapshot().stopping || !self.context.settings)
    return ERROR_INVALID_STATE;
  auto *settings = self.context.settings;
  if (freerdp_settings_get_bool(settings, FreeRDP_RedirectPrinters)) return ERROR_INVALID_PARAMETER;
  const auto existing = freerdp_settings_get_uint32(settings, FreeRDP_DeviceCount);
  if (existing > 32) return ERROR_INVALID_PARAMETER;
  for (UINT32 n = 0; n < existing; ++n) {
    const auto *device = static_cast<const RDPDR_DEVICE *>(freerdp_settings_get_pointer_array(settings, FreeRDP_DeviceArray, n));
    if (!device || device->Type != RDPDR_DTYP_FILESYSTEM) return ERROR_INVALID_PARAMETER;
  }
  for (const auto &device : self.devices)
    if (device && (device->attempted || freerdp_device_collection_find(settings, device->title.data()))) return ERROR_INVALID_STATE;
  self.entering = true;struct Done { bool &entering;~Done() { entering = false; } } done{self.entering};
  std::array<std::unique_ptr<RDPDR_DEVICE, DescriptorDelete>, ipc::printers::maximum_devices> prepared{};
  for (std::uint16_t n = 0; n < self.count; ++n) {
    const auto &device = *self.devices[n];
    const char *args[]{device.title.data(), device.driver_name.storage.data(), device.is_default ? "default" : ""};
    prepared[n].reset(freerdp_device_new(RDPDR_DTYP_PRINT, 3, args));
    if (!prepared[n]) return ERROR_NOT_ENOUGH_MEMORY;
  }
  // After the first settings mutation a failure is terminal for this setup;
  // context destruction owns added descriptors, prepared RAII owns the rest.
  self.settings_attempted = true;
  for (std::uint16_t n = 0; n < self.count; ++n) {
    if (!freerdp_device_collection_add(settings, prepared[n].get())) return ERROR_NOT_ENOUGH_MEMORY;
    (void)prepared[n].release();
  }
  return CHANNEL_RC_OK;
}
void Registration::request_stop() noexcept { impl_->dispatch->request_stop(); }
UINT Registration::shutdown() noexcept { return impl_->shutdown(); }
bool Registration::pump() noexcept { return impl_->pump(); }
bool Registration::request_resource_snapshot() noexcept { return impl_->dispatch->request_resource_snapshot(); }
UINT Registration::install(PDEVICE_SERVICE_ENTRY_POINTS points) noexcept {
  auto &self = *impl_;
  if (!self.on_thread() || self.busy || self.entering || self.closing || self.closed || self.failed.load()) return ERROR_INVALID_STATE;
  if (!points || points->rdpcontext != &self.context || !points->devman || !points->RegisterDevice ||
      !points->device || points->device->Type != RDPDR_DTYP_PRINT || !points->device->Name ||
      !freerdp_settings_get_bool(self.context.settings, FreeRDP_SynchronousStaticChannels) ||
      freerdp_settings_get_bool(self.context.settings, FreeRDP_AsyncChannels) ||
      freerdp_settings_get_bool(self.context.settings, FreeRDP_AsyncUpdate)) return ERROR_INVALID_PARAMETER;
  std::size_t length = 0;while (length <= 64 && points->device->Name[length]) ++length;
  if (!length || length > 64) return ERROR_INVALID_PARAMETER;
  Impl::Device *device = nullptr;
  for (auto &item : self.devices)
    if (item && std::string_view(item->title.data()) == std::string_view(points->device->Name, length)) device = item.get();
  if (!device || device->attempted) return ERROR_INVALID_STATE;
  device->attempted = true;device->manager = points->devman;self.entering = true;
  UINT result = ERROR_INTERNAL_ERROR;
  try { result = points->RegisterDevice(points->devman, device); }
  catch (...) { device->registered.store(true);self.entering = false;self.fail();return ERROR_INTERNAL_ERROR; }
  self.entering = false;if (result != CHANNEL_RC_OK) return result;
  device->registered.store(true);points->device->Id = device->id;
  if (!device->id) { self.fail();return ERROR_INVALID_DATA; }
  return CHANNEL_RC_OK;
}
}
