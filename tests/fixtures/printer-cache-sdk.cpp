#include "../../native/printers/cache_ipc.hpp"
#include "../../native/printers/cache_outbox.hpp"
#include "../../native/printers/rdpdr_device.hpp"
#include "../../native/files/rdpdr_device.hpp"
#include "../../native/files/rdpdr_static.hpp"
#include "../../native/compat/bit.hpp"
#include <freerdp/client.h>
#include <freerdp/client/cmdline.h>
#include <winpr/wlog.h>
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <memory>
#include <thread>
#ifdef _WIN32
#include "../../native/ipc/windows_pipe.hpp"
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#else
#include "../../native/ipc/linux_stream.hpp"
#include "../../native/ipc/linux_seqpacket.hpp"
#include <unistd.h>
#endif

// Owned public-SDK fixture: synthetic RDPDR server, no RDP connection or OS job.
namespace {
namespace ipc = bridge::ipc;
namespace p = bridge::printers::rdpdr;
namespace r = bridge::files::rdpdr;
using Bytes = bridge::compat::span<const std::uint8_t>;
void require(bool value) { if (!value) throw ipc::ProtocolError(); }
void put(std::vector<BYTE> &out, std::uint64_t value, unsigned count) {
  for (unsigned n = 0; n < count; ++n) out.push_back(static_cast<BYTE>(value >> (8U * n)));
}
std::uint32_t little(Bytes data, std::size_t at) {
  require(at <= data.size() && data.size() - at >= 4);
  return std::uint32_t(data[at]) | std::uint32_t(data[at+1]) << 8U |
      std::uint32_t(data[at+2]) << 16U | std::uint32_t(data[at+3]) << 24U;
}
struct Wipe {
  std::vector<std::uint8_t> &bytes;
  ~Wipe() { volatile std::uint8_t *data = bytes.data();for (std::size_t n = 0; n < bytes.size(); ++n) data[n] = 0; }
};
ipc::Header command_header(Bytes bytes) {
  const auto header = ipc::decode_header(bytes);require(header.request_id != 0);
  require(header.kind == ipc::Kind::printer_cache_setup ||
          header.kind == ipc::Kind::printer_cache_event ||
          header.kind == ipc::Kind::printer_cache_commit ||
          header.kind == ipc::Kind::heartbeat || header.kind == ipc::Kind::shutdown);
  return header;
}
ipc::Packet read_stream_packet() {
  std::array<std::uint8_t,ipc::header_bytes> bytes{};
  require(std::fread(bytes.data(),1,bytes.size(),stdin) == bytes.size());
  const auto header = command_header(bytes);
  ipc::Packet packet{header.kind,header.request_id,std::vector<std::uint8_t>(header.length)};
  if (std::fread(packet.payload.data(),1,packet.payload.size(),stdin) != packet.payload.size()) {
    Wipe wipe{packet.payload};throw ipc::ProtocolError();
  }
  return packet;
}
class Input {
#ifndef _WIN32
  std::unique_ptr<ipc::LinuxSeqpacketEndpoint> endpoint_;
  ipc::SeqpacketRead chunk() {
    for (unsigned idle = 0; idle < 5; ++idle) {
      const auto part = endpoint_->read(std::chrono::milliseconds(1000));
      if (part.state != ipc::SeqpacketReadState::idle) return part;
    }
    throw ipc::ProtocolError();
  }
#endif
public:
  explicit Input(bool packet) {
#ifdef _WIN32
    require(!packet);
#else
    if (packet) endpoint_ = std::make_unique<ipc::LinuxSeqpacketEndpoint>(3);
#endif
  }
  ipc::Packet read() {
#ifndef _WIN32
    if (endpoint_) {
      const auto first = chunk();
      require(first.state == ipc::SeqpacketReadState::data && first.bytes.size() >= ipc::header_bytes);
      const auto header = command_header(first.bytes.first(ipc::header_bytes));
      require(first.bytes.size() - ipc::header_bytes <= header.length);
      ipc::Packet packet{header.kind,header.request_id,std::vector<std::uint8_t>(header.length)};
      try {
        auto offset = first.bytes.size() - ipc::header_bytes;
        std::copy(first.bytes.begin()+ipc::header_bytes,first.bytes.end(),packet.payload.begin());
        while (offset < packet.payload.size()) {
          const auto next = chunk();
          require(next.state == ipc::SeqpacketReadState::data && !next.bytes.empty() &&
                  next.bytes.size() <= packet.payload.size()-offset);
          // Endpoint scratch is borrowed only until the next chunk().
          std::copy(next.bytes.begin(),next.bytes.end(),packet.payload.begin()+offset);
          offset += next.bytes.size();
        }
      } catch (...) { Wipe wipe{packet.payload};throw; }
      return packet;
    }
#endif
    return read_stream_packet();
  }
};
struct Backend final : bridge::printers::Backend {
  unsigned calls = 0;
  bridge::printers::OpenResult open(const ipc::printers::Descriptor &) noexcept override { ++calls;return {bridge::printers::Outcome::failed,0}; }
  bridge::printers::WriteResult write(std::uint64_t,Bytes) noexcept override { ++calls;return {bridge::printers::Outcome::failed,0}; }
  bridge::printers::Outcome finish(std::uint64_t) noexcept override { ++calls;return bridge::printers::Outcome::failed; }
  bridge::printers::Outcome abort(std::uint64_t) noexcept override { ++calls;return bridge::printers::Outcome::failed; }
};
struct Host {
  CHANNEL_ENTRY_POINTS_FREERDP_EX points{};
  LPVOID user = nullptr;
  PCHANNEL_INIT_EVENT_EX_FN init = nullptr;
  PCHANNEL_OPEN_EVENT_EX_FN opened = nullptr;
  const p::CacheSetup &expected;
  bool terminated = false, announced = false, invalid = false;
  explicit Host(rdpContext &context, const p::CacheSetup &setup) : expected(setup) {
    points.cbSize = sizeof(points);points.protocolVersion = VIRTUAL_CHANNEL_VERSION_WIN2000;
    points.MagicNumber = FREERDP_CHANNEL_MAGIC_NUMBER;points.context = &context;
    points.pVirtualChannelInitEx = [](LPVOID user, LPVOID, LPVOID handle, PCHANNEL_DEF channels, INT count, ULONG, PCHANNEL_INIT_EVENT_EX_FN callback) -> UINT {
      if (!handle || !user || !callback || count != 1 || !channels || std::strcmp(channels->name,"rdpdr")) return ERROR_INVALID_PARAMETER;
      auto &self = *static_cast<Host *>(handle);self.user = user;self.init = callback;return CHANNEL_RC_OK;
    };
    points.pVirtualChannelOpenEx = [](LPVOID handle, LPDWORD result, PCHAR name, PCHANNEL_OPEN_EVENT_EX_FN callback) -> UINT {
      if (!handle || !result || !name || std::strcmp(name,"rdpdr") || !callback) return ERROR_INVALID_PARAMETER;
      auto &self = *static_cast<Host *>(handle);self.opened = callback;*result = 19;return CHANNEL_RC_OK;
    };
    points.pVirtualChannelCloseEx = [](LPVOID, DWORD channel) -> UINT { return channel == 19 ? CHANNEL_RC_OK : ERROR_INVALID_HANDLE; };
    points.pVirtualChannelWriteEx = [](LPVOID handle, DWORD channel, LPVOID raw, ULONG size, LPVOID ticket) -> UINT {
      auto &self = *static_cast<Host *>(handle);
      if (channel != 19 || !raw || !ticket || size < 4 || size > r::maximum_packet_bytes) return ERROR_INVALID_DATA;
      try {
        const Bytes data{static_cast<const BYTE *>(raw),size};
        if (data[2] == (PAKID_CORE_DEVICELIST_ANNOUNCE & 255) && data[3] == (PAKID_CORE_DEVICELIST_ANNOUNCE >> 8))
          self.verify(data);
      } catch (...) { self.invalid = true;return ERROR_INVALID_DATA; }
      self.opened(self.user,channel,CHANNEL_EVENT_WRITE_COMPLETE,ticket,size,size,0);
      return CHANNEL_RC_OK;
    };
  }
  void verify(Bytes data) {
    require(!announced && little(data,4) == expected.seed->count);
    std::size_t offset = 8;std::uint32_t seen = 0;
    std::array<std::uint32_t,16> ids{};
    for (std::size_t n = 0; n < expected.seed->count; ++n) {
      require(offset <= data.size() && data.size() - offset >= 20);
      require(little(data,offset) == RDPDR_DTYP_PRINT);
      const auto id = little(data,offset+4);require(id != 0);
      for (std::size_t j = 0; j < n; ++j) require(ids[j] != id);
      ids[n] = id;
      const auto port = data.subspan(offset+8,8);
      require(port[0] == 'P' && port[1] == 'R' && port[2] == 'N' && !port[5] && !port[6] && !port[7]);
      require(port[3] >= '0' && port[3] <= '9' && port[4] >= '0' && port[4] <= '9');
      const auto number = unsigned(port[3]-'0')*10U + unsigned(port[4]-'0');
      require(number >= 1 && number <= expected.seed->count);
      require(!(seen & (1U << number)));seen |= 1U << number;
      const auto &queue = expected.seed->queues[number-1];
      const auto &binding = expected.selection->printers[queue.binding];
      const auto size = little(data,offset+16);offset += 20;
      require(size >= 24 && size <= data.size()-offset);
      const auto body = data.subspan(offset,size);
      const auto driver = little(body,12), title = little(body,16), config = little(body,20);
      require(little(body,0) == (binding.is_default && !queue.manual ? static_cast<std::uint32_t>(RDPDR_PRINTER_ANNOUNCE_FLAG_DEFAULTPRINTER) : 0U));
      require(!little(body,4) && !little(body,8) && driver <= 512 && title <= 512 && config <= p::maximum_cache_blob);
      require(std::size_t{24}+driver+title+config == size);
      const auto driver_name = p::cache_unicode_name(body.subspan(24,driver));
      const auto queue_name = p::cache_unicode_name(body.subspan(24+driver,title));
      require(driver_name && queue_name && driver_name->view() == binding.driver.view() && queue_name->view() == queue.name.view());
      const auto blob = body.subspan(24+driver+title,config);
      require(std::equal(blob.begin(),blob.end(),queue.config.begin(),queue.config.end()));
      offset += size;
    }
    require(offset == data.size());announced = true;
  }
  void prepare() {
    const auto entry = freerdp_load_channel_addin_entry("rdpdr",nullptr,nullptr,FREERDP_ADDIN_CHANNEL_STATIC | FREERDP_ADDIN_CHANNEL_ENTRYEX);
    require(entry && bridge::compat::bit_cast<PVIRTUALCHANNELENTRYEX>(entry)(reinterpret_cast<PCHANNEL_ENTRY_POINTS_EX>(&points),this));
    if (!user || !init) throw ipc::ProtocolError();
    const auto callback = init;
    callback(user,this,CHANNEL_EVENT_INITIALIZED,nullptr,0);
  }
  void connect() {
    init(user,this,CHANNEL_EVENT_CONNECTED,nullptr,0);require(opened);
  }
  void send(const std::vector<BYTE> &bytes) {
    if (!opened || terminated) throw ipc::ProtocolError();
    opened(user,19,CHANNEL_EVENT_DATA_RECEIVED,const_cast<BYTE *>(bytes.data()),static_cast<UINT>(bytes.size()),static_cast<UINT>(bytes.size()),CHANNEL_FLAG_ONLY);
  }
  void handshake() {
    std::vector<BYTE> announce;put(announce,RDPDR_CTYP_CORE,2);put(announce,PAKID_CORE_SERVER_ANNOUNCE,2);
    put(announce,1,2);put(announce,12,2);put(announce,42,4);send(announce);
    std::vector<BYTE> caps;put(caps,RDPDR_CTYP_CORE,2);put(caps,PAKID_CORE_SERVER_CAPABILITY,2);put(caps,2,2);put(caps,0,2);
    put(caps,CAP_GENERAL_TYPE,2);put(caps,44,2);put(caps,2,4);
    put(caps,0,4);put(caps,0,4);put(caps,1,2);put(caps,12,2);
    put(caps,0xffff,4);put(caps,0,4);put(caps,7,4);put(caps,1,4);put(caps,0,4);put(caps,0,4);
    put(caps,CAP_PRINTER_TYPE,2);put(caps,8,2);put(caps,1,4);send(caps);
    announce[2] = static_cast<BYTE>(PAKID_CORE_CLIENTID_CONFIRM & 255);announce[3] = static_cast<BYTE>(PAKID_CORE_CLIENTID_CONFIRM >> 8);send(announce);
    std::vector<BYTE> logged;put(logged,RDPDR_CTYP_CORE,2);put(logged,PAKID_CORE_USER_LOGGEDON,2);send(logged);
    require(announced && !invalid);
  }
  void finish() {
    if (!user || !init || terminated) return;
    init(user,this,CHANNEL_EVENT_DISCONNECTED,nullptr,0);
    init(user,this,CHANNEL_EVENT_TERMINATED,nullptr,0);terminated = true;
  }
  ~Host() { finish(); }
};
template<class Output> int run(Output &output,Input &input) {
  auto packet = input.read();Wipe setup_wipe{packet.payload};
  require(packet.kind == ipc::Kind::printer_cache_setup);
  const auto setup = p::decode_cache_setup(packet.payload);
  RDP_CLIENT_ENTRY_POINTS points{};points.Size = sizeof(points);points.Version = RDP_CLIENT_INTERFACE_VERSION;points.ContextSize = sizeof(rdpClientContext);
  const std::unique_ptr<rdpContext,decltype(&freerdp_client_context_free)> context(freerdp_client_context_new(&points),freerdp_client_context_free);
  require(bool(context));
  require(freerdp_settings_set_bool(context->settings,FreeRDP_SynchronousStaticChannels,TRUE));
  require(freerdp_settings_set_bool(context->settings,FreeRDP_AsyncChannels,FALSE));
  require(freerdp_settings_set_bool(context->settings,FreeRDP_AsyncUpdate,FALSE));
  require(freerdp_settings_set_bool(context->settings,FreeRDP_RedirectPrinters,FALSE));
  Backend backend;p::CacheOutbox outbox;
  r::StaticGate gate(*context,r::DeviceTypes{false,true});r::Provider provider;Host host(*context,setup);
  require(provider.bind_deferred_printers(*context,nullptr,gate) == CHANNEL_RC_OK);
  host.prepare();require(freerdp_settings_get_uint32(context->settings,FreeRDP_DeviceCount) == 0);
  // A real session reaches this attachment only after verified peer/cache scope
  // admission. This synthetic SDK peer proves the delayed channel/device order.
  p::Registration registration(*context,*setup.selection,*setup.seed,{
      [](void *raw,std::uint64_t seq,Bytes body) noexcept { return static_cast<p::CacheOutbox *>(raw)->enqueue(seq,body); },&outbox},backend,{[](void *) noexcept {},nullptr});
  struct Join {
    p::Registration &registration;r::Provider &provider;Host &host;
    ~Join() {
      (void)provider.close();host.finish();
      for (unsigned n = 0; n < 16; ++n) {
        const auto stats = registration.cache_stats();if (!stats || !stats->pending) break;
        (void)registration.acknowledge_cache(stats->acknowledged+1,stats->revision,false);
      }
    }
  } join{registration,provider,host};
  require(provider.attach_printers(registration) == CHANNEL_RC_OK);
  host.connect();host.handshake();require(getChannelError(context.get()) == CHANNEL_RC_OK);
  const auto send = [&](ipc::Kind kind,std::uint64_t id,Bytes body) {
    for (unsigned attempt = 0; attempt < 2000; ++attempt) {
      const auto result = output.try_send(kind,id,body);
      if (result == ipc::DispatchAdmission::accepted) return;
      require(result == ipc::DispatchAdmission::busy || result == ipc::DispatchAdmission::full);
      std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    throw ipc::ProtocolError();
  };
  const auto accepted = p::encode_cache_receipt(0,setup.seed->revision);
  send(ipc::Kind::printer_cache_setup_result,packet.request_id,accepted);
  std::fill(packet.payload.begin(),packet.payload.end(),0);
  for (unsigned command = 0; command < 128; ++command) {
    auto next = input.read();Wipe consumed{next.payload};
    if (next.kind == ipc::Kind::printer_cache_event) {
      require(p::parse_cache_event(next.payload).status == p::CacheParseStatus::ok);
      std::vector<BYTE> bytes;put(bytes,RDPDR_CTYP_PRN,2);put(bytes,PAKID_PRN_CACHE_DATA,2);
      Wipe wire_wipe{bytes};bytes.insert(bytes.end(),next.payload.begin(),next.payload.end());host.send(bytes);
      require(getChannelError(context.get()) == CHANNEL_RC_OK && registration.pump() && gate.poll());
      for (unsigned n = 0; n < 2000 && outbox.pending(); ++n) {
        const auto result = outbox.flush_one([&](auto kind,auto id,auto body) { return output.try_send(kind,id,body); });
        require(result != p::CacheFlush::failed);
        if (result == p::CacheFlush::busy) std::this_thread::sleep_for(std::chrono::milliseconds(1));
      }
      require(!outbox.pending());
    } else if (next.kind == ipc::Kind::printer_cache_commit) {
      const auto receipt = p::decode_cache_receipt(next.payload,1);
      require(receipt.status == 0 && registration.acknowledge_cache(next.request_id,receipt.revision,true));
    } else if (next.kind == ipc::Kind::heartbeat) {
      send(ipc::Kind::heartbeat_ack,next.request_id,{});
    } else if (next.kind == ipc::Kind::shutdown) {
      require(!outbox.pending() && registration.cache_stats()->pending == 0 && backend.calls == 0);
      require(provider.close() == CHANNEL_RC_OK);host.finish();require(registration.shutdown() == CHANNEL_RC_OK);
      const auto fence = registration.cache_fence();require(bool(fence));
      const auto body = p::encode_cache_receipt(0,fence->revision);
      send(ipc::Kind::printer_cache_fence,fence->sequence,body);send(ipc::Kind::shutdown_ack,next.request_id,{});
      return 0;
    } else throw ipc::ProtocolError();
  }
  throw ipc::ProtocolError();
}
}
int main(int argc,char **argv) {
  if ((argc != 2 && argc != 3) || std::strcmp(argv[1],"--owned-printer-cache-sdk")) return 2;
  const bool packet = argc == 3;
#ifdef _WIN32
  if (packet) return 2;
#else
  if (packet && std::strcmp(argv[2],"--ipc-seqpacket-fd=3")) return 2;
#endif
  WLog_SetLogLevel(WLog_GetRoot(),WLOG_WARN);
  try {
    Input input(packet);
#ifdef _WIN32
    if (_setmode(_fileno(stdin),_O_BINARY) == -1 || _setmode(_fileno(stdout),_O_BINARY) == -1) return 2;
    ipc::WindowsPipeOutput output(GetStdHandle(STD_OUTPUT_HANDLE));
#else
    ipc::LinuxStreamOutput output(packet ? 3 : STDOUT_FILENO,std::chrono::milliseconds(1000),
        packet ? ipc::LinuxOutputTransport::seqpacket : ipc::LinuxOutputTransport::framed_stream);
#endif
    const auto result = run(output,input);return output.finish() ? result : 3;
  } catch (...) { return 2; }
}
