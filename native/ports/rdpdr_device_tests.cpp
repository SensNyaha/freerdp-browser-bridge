#include "rdpdr_device.hpp"
#include <catch2/catch_test_macros.hpp>
#include <freerdp/client.h>
#include <memory>
#include <stdexcept>
#include <winpr/error.h>

using namespace bridge::ports;
using namespace bridge::ports::rdpdr;
namespace {
struct Host : DEVMAN {
  DEVICE *registered = nullptr;
  static UINT add(DEVMAN *base, DEVICE *device) {
    auto &host = *static_cast<Host *>(base);
    host.registered = device;
    device->id = 15;
    return CHANNEL_RC_OK;
  }
  ~Host() {
    if (registered && registered->Free(registered) != CHANNEL_RC_OK) std::terminate();
  }
};
struct Request : IRP {
  unsigned completed = 0, discarded = 0;
  bool fail = false;
  explicit Request(Host &host, std::size_t size = 32) : IRP{} {
    devman = &host;
    device = host.registered;
    MajorFunction = IRP_MJ_CREATE;
    input = Stream_New(nullptr, size);
    output = Stream_New(nullptr, 16);
    if (!input || !output) throw std::bad_alloc{};
    Stream_Zero(input, size);
    Stream_SealLength(input);
    REQUIRE(Stream_SetPosition(input, 0));
    Stream_Zero(output, 16);
    Stream_SealLength(output);
    Complete = [](IRP *irp) -> UINT {
      auto &self = *static_cast<Request *>(irp);
      ++self.completed;
      return self.fail ? ERROR_INTERNAL_ERROR : CHANNEL_RC_OK;
    };
    Discard = [](IRP *irp) -> UINT {
      ++static_cast<Request *>(irp)->discarded;
      return CHANNEL_RC_OK;
    };
  }
  ~Request() { Stream_Free(input, TRUE); Stream_Free(output, TRUE); }
  UINT run() { return device->IRPRequest(device, this); }
};
}
TEST_CASE("Public FreeRDP port DEVICE binds one alias, completes or discards once and retires",
          "[host-ports][sdk]") {
  RDP_CLIENT_ENTRY_POINTS points{};
  points.Size = sizeof(points);
  points.Version = RDP_CLIENT_INTERFACE_VERSION;
  points.ContextSize = sizeof(rdpClientContext);
  std::unique_ptr<rdpContext, decltype(&freerdp_client_context_free)> context(
      freerdp_client_context_new(&points), freerdp_client_context_free);
  REQUIRE(context);
  REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_SynchronousStaticChannels, TRUE));
  REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_AsyncChannels, FALSE));
  REQUIRE(freerdp_settings_set_bool(context->settings, FreeRDP_AsyncUpdate, FALSE));
  for (const auto kind : {Kind::serial, Kind::parallel}) {
    RefusingBackend backend;
    REQUIRE_THROWS_AS(Device(*context, backend, kind, "12345678"), std::invalid_argument);
    char serial[] = "COM1";
    char parallel[] = "LPT1";
    auto *alias = kind == Kind::serial ? serial : parallel;
    Device port(*context, backend, kind, alias);
    Host host{};
    RDPDR_DEVICE descriptor{};
    descriptor.Type = kind == Kind::serial ? RDPDR_DTYP_SERIAL : RDPDR_DTYP_PARALLEL;
    descriptor.Name = kind == Kind::serial ? parallel : serial;
    DEVICE_SERVICE_ENTRY_POINTS ep{&host, Host::add, &descriptor, context.get()};
    REQUIRE(port.install(&ep) == ERROR_INVALID_PARAMETER);
    descriptor.Name = alias;
    ep.rdpcontext = nullptr;
    REQUIRE(port.install(&ep) == ERROR_INVALID_PARAMETER);
    ep.rdpcontext = context.get();
    REQUIRE(port.install(&ep) == CHANNEL_RC_OK);
    REQUIRE(port.install(&ep) == ERROR_INVALID_STATE);
    REQUIRE_FALSE(port.released());
    REQUIRE(descriptor.Id == 15);
    REQUIRE(host.registered->type == descriptor.Type);
    REQUIRE(std::string_view(host.registered->name) == alias);
    REQUIRE(Stream_Length(host.registered->data) == 5);
    Request denied(host);
    REQUIRE(denied.run() == CHANNEL_RC_OK);
    REQUIRE(denied.IoStatus == STATUS_ACCESS_DENIED);
    REQUIRE(Stream_GetPosition(denied.output) == 21);
    REQUIRE(denied.completed == 1);
    REQUIRE(denied.discarded == 0);
    Request invalid(host);
    invalid.devman = nullptr;
    REQUIRE(invalid.run() == ERROR_INVALID_DATA);
    REQUIRE(invalid.discarded == 1);
    REQUIRE(invalid.completed == 0);
    Request large(host, maximum_transfer + 33);
    REQUIRE(large.run() == ERROR_INVALID_DATA);
    REQUIRE(large.discarded == 1);
    Request read(host);
    read.MajorFunction = IRP_MJ_READ;
    REQUIRE(read.run() == CHANNEL_RC_OK);
    REQUIRE(read.IoStatus == STATUS_INVALID_HANDLE);
    REQUIRE(Stream_GetPosition(read.output) == 20);
    Request lost(host);
    lost.fail = true;
    REQUIRE(lost.run() == ERROR_INTERNAL_ERROR);
    REQUIRE(lost.completed == 1);
    REQUIRE(lost.discarded == 0);
    Request retired(host);
    REQUIRE(retired.run() == ERROR_INVALID_STATE);
    REQUIRE(retired.discarded == 1);
    REQUIRE(host.registered->Free(host.registered) == CHANNEL_RC_OK);
    REQUIRE(port.released());
  }
}
