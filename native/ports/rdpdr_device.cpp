#include "rdpdr_device.hpp"
#include <algorithm>
#include <limits>
#include <stdexcept>
#include <winpr/error.h>

namespace bridge::ports::rdpdr {
namespace {
static_assert(IRP_MJ_CREATE == 0 && IRP_MJ_CLOSE == 2 && IRP_MJ_READ == 3 &&
              IRP_MJ_WRITE == 4 && IRP_MJ_DEVICE_CONTROL == 14);
static_assert(static_cast<NTSTATUS>(Status::invalid_handle) == STATUS_INVALID_HANDLE);
static_assert(static_cast<NTSTATUS>(Status::io_device_error) == STATUS_IO_DEVICE_ERROR);
constexpr std::size_t response_header = 16;
UINT discard(IRP *irp, UINT reason) noexcept {
  if (!irp || !irp->Discard) return ERROR_INVALID_PARAMETER;
  try {
    const auto rc = irp->Discard(irp);
    return rc == CHANNEL_RC_OK ? reason : rc;
  } catch (...) { return ERROR_INTERNAL_ERROR; }
}
}

Device::Device(rdpContext &context, Backend &backend, Kind kind, std::string_view alias)
    : DEVICE{}, context_(context), wire_(backend, kind), owner_(std::this_thread::get_id()) {
  // PreferredDosName is 8 bytes including NUL. Never truncate two aliases to one.
  if (!context.settings || alias.empty() || alias.size() >= alias_.size() ||
      alias.front() == ' ' || alias.back() == ' ' ||
      !std::all_of(alias.begin(), alias.end(), [](char c) {
        return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
               (c >= '0' && c <= '9') || c == '-' || c == '_' || c == ' ';
      }))
    throw std::invalid_argument("Invalid port binding");
  std::copy(alias.begin(), alias.end(), alias_.begin());
  type = kind == Kind::serial ? RDPDR_DTYP_SERIAL : RDPDR_DTYP_PARALLEL;
  name = alias_.data();
  data = Stream_New(nullptr, alias.size() + 1);
  if (!data) throw std::bad_alloc{};
  Stream_Write(data, name, alias.size() + 1);
  Stream_SealLength(data);
  Init = initialize;
  IRPRequest = request;
  Free = release;
}
Device::~Device() {
  if (!released()) std::terminate();
  if (data) Stream_Free(data, TRUE);
}
UINT Device::install(PDEVICE_SERVICE_ENTRY_POINTS ep) noexcept {
  if (owner_ != std::this_thread::get_id() || manager_) return ERROR_INVALID_STATE;
  if (!ep || !ep->RegisterDevice || !ep->devman || !ep->device ||
      ep->rdpcontext != &context_ || ep->device->Type != type || !ep->device->Name ||
      !context_.settings || !freerdp_settings_get_bool(context_.settings, FreeRDP_SynchronousStaticChannels) ||
      freerdp_settings_get_bool(context_.settings, FreeRDP_AsyncChannels) ||
      freerdp_settings_get_bool(context_.settings, FreeRDP_AsyncUpdate))
    return ERROR_INVALID_PARAMETER;
  for (std::size_t i = 0; i < alias_.size(); ++i) {
    if (alias_[i] != ep->device->Name[i]) return ERROR_INVALID_PARAMETER;
    if (!alias_[i]) break;
  }
  manager_ = ep->devman;
  try {
    const auto rc = ep->RegisterDevice(manager_, this);
    if (rc != CHANNEL_RC_OK) return rc;
    bound_ = true;
    if (!id) { failed_ = true; return ERROR_INVALID_DATA; }
    ep->device->Id = id;
    return CHANNEL_RC_OK;
  } catch (...) {
    // The host may have retained the pointer. Require its explicit Free.
    failed_ = true;
    bound_ = true;
    return ERROR_INTERNAL_ERROR;
  }
}
UINT Device::initialize(DEVICE *base) noexcept {
  if (!base) return ERROR_INVALID_PARAMETER;
  auto &self = *static_cast<Device *>(base);
  if (self.owner_ != std::this_thread::get_id() || !self.bound_ || self.busy_.exchange(true))
    return ERROR_INVALID_STATE;
  const bool ready = !self.freed_ && !self.failed_ && self.wire_.reset();
  self.busy_ = false;
  return ready ? CHANNEL_RC_OK : ERROR_INVALID_STATE;
}
UINT Device::release(DEVICE *base) noexcept {
  if (!base) return ERROR_INVALID_PARAMETER;
  auto &self = *static_cast<Device *>(base);
  if (!self.bound_) return ERROR_INVALID_STATE;
  if (self.busy_.exchange(true)) return ERROR_BUSY;
  self.wire_.shutdown();
  self.freed_ = true;
  self.busy_ = false;
  return CHANNEL_RC_OK;
}
UINT Device::request(DEVICE *base, IRP *irp) noexcept {
  if (!base || !irp) return discard(irp, ERROR_INVALID_PARAMETER);
  auto &self = *static_cast<Device *>(base);
  if (self.owner_ != std::this_thread::get_id() || !self.bound_ || self.busy_.exchange(true))
    return discard(irp, ERROR_INVALID_STATE);
  struct Guard {
    Device &device;
    ~Guard() { device.busy_ = false; }
  } guard{self};
  if (self.freed_ || self.failed_ || (self.announced_ && !self.announced_->load()))
    return discard(irp, ERROR_INVALID_STATE);
  if (irp->device != base || irp->devman != self.manager_ || irp->cancelled ||
      !irp->input || !irp->output || irp->input == irp->output || !irp->Complete ||
      !irp->Discard || Stream_GetPosition(irp->output) != response_header ||
      Stream_GetRemainingLength(irp->input) > maximum_transfer + 32)
    return discard(irp, ERROR_INVALID_DATA);
  // Reserve before any side effect. A peer count never sizes an allocation.
  const auto capacity = irp->MajorFunction == IRP_MJ_READ ? maximum_transfer + 4 : 8U;
  if (!Stream_EnsureRemainingCapacity(irp->output, capacity))
    return discard(irp, ERROR_NOT_ENOUGH_MEMORY);
  const auto reply = self.wire_.request(irp->MajorFunction, irp->FileId,
      {static_cast<const std::uint8_t *>(Stream_ConstPointer(irp->input)),
       Stream_GetRemainingLength(irp->input)},
      {static_cast<std::uint8_t *>(Stream_Pointer(irp->output)), capacity});
  irp->IoStatus = static_cast<NTSTATUS>(reply.status);
  Stream_Seek(irp->output, reply.size);
  // Complete consumes the IRP even if sending the response fails.
  UINT rc = ERROR_INTERNAL_ERROR;
  try { rc = irp->Complete(irp); } catch (...) {}
  if (rc != CHANNEL_RC_OK) {
    self.failed_ = true;
    self.wire_.shutdown();
  }
  return rc;
}
namespace {
// A drive may already have contributed a truncated PreferredDosName.
bool same_dos_name(const char *left, const char *right) noexcept {
  const auto fold = [](char c) { return c >= 'a' && c <= 'z' ? c - 'a' + 'A' : int(c); };
  for (std::size_t i = 0; i < 7; ++i) {
    if (fold(left[i]) != fold(right[i])) return false;
    if (!left[i]) return true;
  }
  return true;
}
}
Registration::Registration(rdpContext &context, compat::span<const Binding> bindings)
    : context_(context), owner_(std::this_thread::get_id()) {
  if (bindings.empty() || bindings.size() > slots_.size())
    throw std::invalid_argument("Invalid port count");
  for (const auto &binding : bindings) {
    if (binding.kind == Kind::serial) ++serial_;
    else if (binding.kind != Kind::parallel) throw std::invalid_argument("Invalid port class");
    if (serial_ > 16 || count_ + 1 - serial_ > 16)
      throw std::invalid_argument("Invalid port count");
    auto device = std::make_unique<Device>(context, binding.backend, binding.kind, binding.alias);
    for (std::size_t i = 0; i < count_; ++i)
      if (&bindings[i].backend == &binding.backend ||
          same_dos_name(device->name, slots_[i].device->name))
        throw std::invalid_argument("Duplicate port binding");
    slots_[count_++].device = std::move(device);
  }
}
bool Registration::released() const noexcept {
  for (std::size_t i = 0; i < count_; ++i)
    if (!slots_[i].device->released()) return false;
  return true;
}
std::optional<ActivitySummary> Registration::activity_after_release() const noexcept {
  if (owner_ != std::this_thread::get_id() || !released()) return std::nullopt;
  const auto add = [](std::uint32_t &sum, std::uint32_t count) {
    constexpr auto max = (std::numeric_limits<std::uint32_t>::max)();
    sum += (std::min)(count, max - sum);
  };
  ActivitySummary result{};
  for (std::size_t i = 0; i < count_; ++i) {
    const auto &device = *slots_[i].device;
    auto &total = device.type == RDPDR_DTYP_SERIAL ? result.serial : result.parallel;
    const auto activity = device.wire_.activity();
    add(total.opened, activity.opened);
    add(total.used, activity.used);
    add(total.retired_on_io_error, activity.retired_on_io_error);
    add(total.closed, activity.closed);
    add(total.cancelled_io, activity.cancelled_io);
  }
  return result;
}
bool Registration::ready_for(const rdpContext &context) const noexcept {
  return &context == &context_ && owner_ == std::this_thread::get_id() && !attempted_;
}
UINT Registration::configure_settings(const std::atomic<bool> &announced) noexcept {
  if (!ready_for(context_) || announced.load() || !context_.settings) return ERROR_INVALID_STATE;
  auto *settings = context_.settings;
  if (freerdp_settings_get_bool(settings, FreeRDP_RedirectSerialPorts) ||
      freerdp_settings_get_bool(settings, FreeRDP_RedirectParallelPorts)) return ERROR_INVALID_PARAMETER;
  const auto existing = freerdp_settings_get_uint32(settings, FreeRDP_DeviceCount);
  if (existing > 48 || existing + count_ > 48) return ERROR_INVALID_PARAMETER;
  unsigned printers = 0;
  for (UINT32 i = 0; i < existing; ++i) {
    const auto *prior = static_cast<const RDPDR_DEVICE *>(
        freerdp_settings_get_pointer_array(settings, FreeRDP_DeviceArray, i));
    if (!prior || !prior->Name || (prior->Type != RDPDR_DTYP_FILESYSTEM &&
                                  prior->Type != RDPDR_DTYP_PRINT))
      return ERROR_INVALID_PARAMETER;
    // Cached printer settings have internal titles. Their actual DOS
    // aliases follow the registration order on the wire (PRN01..PRN16).
    char printer[] = "PRN00";
    if (prior->Type == RDPDR_DTYP_PRINT) {
      if (++printers > 16) return ERROR_INVALID_PARAMETER;
      printer[3] = static_cast<char>('0' + printers / 10);
      printer[4] = static_cast<char>('0' + printers % 10);
    }
    for (std::size_t j = 0; j < count_; ++j) {
      const auto *alias = slots_[j].device->name;
      if (same_dos_name(prior->Name, alias) ||
          (prior->Type == RDPDR_DTYP_PRINT && same_dos_name(printer, alias)))
        return ERROR_INVALID_PARAMETER;
    }
  }
  // SDK descriptors contain an alias only. A partial mutation is terminal
  // and the SDK context owns all descriptors it already accepted.
  attempted_ = true;
  for (std::size_t i = 0; i < count_; ++i) {
    auto &slot = slots_[i];
    const char *args[]{slot.device->name};
    auto *descriptor = freerdp_device_new(slot.device->type, 1, args);
    if (!descriptor) return ERROR_NOT_ENOUGH_MEMORY;
    if (!freerdp_device_collection_add(settings, descriptor)) {
      freerdp_device_free(descriptor);
      return ERROR_NOT_ENOUGH_MEMORY;
    }
    slot.descriptor = descriptor;
  }
  for (std::size_t i = 0; i < count_; ++i)
    slots_[i].device->announced_ = &announced;
  prepared_ = true;
  return CHANNEL_RC_OK;
}
UINT Registration::install(Kind kind, PDEVICE_SERVICE_ENTRY_POINTS ep) noexcept {
  if (!prepared_ || owner_ != std::this_thread::get_id() || !ep || !ep->device ||
      !ep->devman || (manager_ && manager_ != ep->devman)) return ERROR_INVALID_STATE;
  const UINT32 type = kind == Kind::serial ? RDPDR_DTYP_SERIAL : RDPDR_DTYP_PARALLEL;
  for (std::size_t i = 0; i < count_; ++i) {
    auto &slot = slots_[i];
    if (slot.descriptor != ep->device || slot.device->type != type) continue;
    const auto result = slot.device->install(ep);
    if (result == CHANNEL_RC_OK) manager_ = ep->devman;
    return result;
  }
  return ERROR_INVALID_PARAMETER;
}
} // namespace bridge::ports::rdpdr
