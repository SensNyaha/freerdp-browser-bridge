#pragma once
#include <chrono>
#include "../compat/span.hpp"
#include "../audio/capture_handoff.hpp"
#include "../audio/microphone_opus_owner.hpp"
#include "../audio/microphone_session.hpp"
#include "../audio/reset_control.hpp"
#include "../audio/session.hpp"
#include "../channels/dvc_provider.hpp"
#include "../channels/dvc_receive_guard.hpp"
#include "../clipboard/receive_guard.hpp"
#include "../clipboard/worker_session.hpp"
#include "../files/service.hpp"
#include "../files/rdpdr_device.hpp"
#include "../files/rdpdr_static.hpp"
#include "../ports/host_ports.hpp"
#include "../ports/rdpdr_device.hpp"
#include "../printers/cache_handoff.hpp"
#include "../printers/cache_outbox.hpp"
#include "../printers/dispatch.hpp"
#ifdef BRIDGE_WITH_CUPS_PRINTER_BACKEND
#include "../printers/cups.hpp"
#endif
#ifdef BRIDGE_WITH_WINSPOOL_PRINTER_BACKEND
#include "../printers/winspool.hpp"
#endif
#ifdef BRIDGE_WITH_HOST_PRINTER_CORE
#include "../printers/rdpdr_device.hpp"
#include "../printers/browser_spool.hpp"
#endif
#include "certificate.hpp"
#include "connection_config.hpp"
#include "contacts.hpp"
#include "control.hpp"
#include "cursor.hpp"
#include "dirty_regions.hpp"
#include "dispatch_queue.hpp"
#include "display.hpp"
#include "gfx.hpp"
#include "input.hpp"
#include "jpeg.hpp"
#include "pipeline_stats.hpp"
#include "proxy_tunnel.hpp"
#include "rdpei_plugin.hpp"
#include "video_encoder.hpp"
#include <array>
#include <atomic>
#include <condition_variable>
#include <deque>
#include <exception>
#include <freerdp/client.h>
#include <freerdp/config.h>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>
#include <winpr/synch.h>

#if (defined(_WIN32) || defined(__linux__)) && defined(CHANNEL_RDPDR_CLIENT) && defined(CHANNEL_DRIVE_CLIENT) && \
    defined(CHANNEL_RDPSND_CLIENT)
// The bridge owns serial DEVICE callbacks. Parallel requires its own bit.
#define BRIDGE_HOST_SERIAL_PORTS 1
#define BRIDGE_HOST_DRIVES 1
#ifdef __linux__
#define BRIDGE_HOST_PARALLEL_PORTS 1
#endif
#endif

namespace bridge {
enum class RdpState : std::uint16_t { connecting = 1, awaiting_user, connected, closed, failed };
enum class RdpError : std::uint16_t {
  none,
  connection,
  authentication,
  certificate,
  timeout,
  protocol,
  cancelled,
  disconnect
};
// A trusted host-port selection was refused before any device is retained.
class PortConfigurationError final : public std::exception {
public:
  const char *what() const noexcept override { return "Host port configuration refused"; }
};
// A trusted host-device selection cannot be opened or is unsupported.
class DeviceConfigurationError final : public std::exception {
public:
  const char *what() const noexcept override { return "Host device configuration refused"; }
};
// Trusted runtime construction only, never session JSON or peer-selected code.
// Ordinary workers supply none until printer resource/platform gates pass.
struct HostPrinterServices {
  printers::Backend *backend = nullptr;
  printers::rdpdr::Signal stop;
};
class Connection {
  struct Context {
    media::GfxClientContext base;
    Connection *owner;
  };
  using ContextPtr = std::unique_ptr<rdpContext, decltype(&freerdp_client_context_free)>;
#ifdef CHANNEL_RDPEI_CLIENT
  // Declared before context_: the host's final plugin callback must see this wrapper.
  touch::PluginRegistration touch_registration_;
  std::unique_ptr<touch::Contacts> touch_contacts_;
#endif
  // Host final callbacks must see this wrapper through context destruction.
  std::unique_ptr<audio::AudioSession> audio_;
  std::unique_ptr<audio::MicrophoneSession> microphone_;
  std::unique_ptr<audio::MicrophoneOpusOwner> microphone_opus_;
  std::unique_ptr<channels::DvcChannelRegistry> dvc_channels_;
  std::unique_ptr<channels::DvcPluginRegistry> dvc_plugins_;
  std::unique_ptr<channels::DvcReceiveGuard> dvc_receive_;
  // RDP-thread-owned scalar description of the last rejected SVC callback.
  // Never retain channel payload, names, authentication or application data.
  struct ReceiveFailure {
    UINT16 channel = 0, dynamic_channel = 0, audio_channel = 0, clipboard_channel = 0,
           device_channel = 0;
    UINT32 flags = 0;
    std::size_t bytes = 0, total = 0;
  } receive_failure_;
  pReceiveChannelData receive_original_ = nullptr;
  std::unique_ptr<clipboard::WorkerSession> clipboard_;
  std::unique_ptr<clipboard::ClipboardReceiveGuard> clipboard_receive_;
  // SDK callbacks must see these owners through context_ destruction.
  std::shared_ptr<files::DriveSession> drives_;
  std::unique_ptr<files::rdpdr::Registration> drive_registration_;
  std::unique_ptr<files::rdpdr::StaticGate> drive_gate_;
  std::unique_ptr<files::rdpdr::ReceiveGuard> drive_receive_;
  // Keep admitted backends and their SDK device wrappers alive through context_
  // destruction, including the final DEVICE.Free callbacks.
  std::vector<bridge::ports::AdmittedHostPort> ports_;
  std::unique_ptr<bridge::ports::rdpdr::Registration> port_registration_;
#ifdef BRIDGE_WITH_HOST_PRINTER_CORE
  // Keep the host backend alive until its Registration/Dispatch ownership is retired.
#ifdef BRIDGE_WITH_CUPS_PRINTER_BACKEND
  std::unique_ptr<printers::CupsBackend> cups_printer_backend_;
  static void stop_cups_printer_backend(void *) noexcept;
#endif
#ifdef BRIDGE_WITH_WINSPOOL_PRINTER_BACKEND
  std::unique_ptr<printers::WinspoolBackend> winspool_printer_backend_;
  static void stop_winspool_printer_backend(void *) noexcept;
#endif
  bool spool_prepared_ = false;
  std::weak_ptr<files::Sandbox> spool_store_;
  std::unique_ptr<printers::BrowserSpoolBackend> spool_backend_;
  std::unique_ptr<printers::rdpdr::Registration> printer_registration_;
  std::unique_ptr<printers::rdpdr::CacheOutbox> printer_outbox_;
  files::rdpdr::Provider *printer_provider_ = nullptr; // RDP thread only.
#endif
  ContextPtr context_;
  files::FileService *files_ = nullptr; // Trusted caller outlives this Connection.
  const HostPrinterServices printer_services_;
  printers::rdpdr::CacheHandoff printer_handoff_;
  bool printer_prepared_ = false;
  std::uint32_t printer_wait_ms_ = 2000;
  bool accept_printer_cache();
  void service_printer_cache(bool ending = false);
  void service_printer_resources(bool ending = false);
  bool finish_printer_cache(bool clean_connection) noexcept;
  static void wake_printer(void *) noexcept;
  std::function<void(const ipc::Packet &)> send_;
  audio::PcmPublisher::TrySend audio_send_;
  audio::PcmPublisher::TryDiscard audio_discard_;
  clipboard::WorkerSession::Send clipboard_send_;
  std::mutex audio_reset_mutex_;
  audio::ResetControl audio_reset_;
  void service_audio_reset(bool ending = false);
  std::mutex microphone_mutex_;
  std::unique_ptr<audio::CaptureHandoff> microphone_handoff_ =
      std::make_unique<audio::CaptureHandoff>();
  audio::ResetControl microphone_reset_;
  std::optional<ipc::microphone::State> microphone_state_;
  static bool publish_microphone(void *, ipc::Kind, ::bridge::compat::span<const std::uint8_t>);
  static ipc::microphone::Result submit_microphone(void *, const ipc::microphone::PcmPacket &);
  static ipc::microphone::Result submit_microphone_opus(void *,
                                                        const ipc::microphone::opus::Packet &);
  void service_microphone(bool ending = false);
  void service_microphone_reset(bool ending = false);
  std::optional<ipc::ConnectionConfig> config_;
  bool supplied_ = false, started_ = false;
  std::array<std::uint8_t, 510> proxy_credentials_{};
  std::uint8_t proxy_username_size_ = 0, proxy_password_size_ = 0;
  unsigned host_port_audit_ = 0;
  std::atomic<bool> stopping_{false}, timed_out_{false}, finished_{false};
  pTransportConnectLayer connect_layer_ = nullptr;
  std::chrono::steady_clock::time_point connect_deadline_{};
  std::thread thread_;
  std::mutex mutex_;
  std::condition_variable condition_;
  std::uint64_t challenge_ = 0;
  std::optional<CertificateCheck> certificate_;
  std::optional<bool> decision_;
  bool peer_reported_ = false; // Serialized RDP-thread certificate observation, once per worker.
  int accept_peer(const CertificateCheck &, std::uint16_t);
  std::atomic<RdpError> reason_{RdpError::none};
  std::mutex media_mutex_;
  HANDLE media_event_ = nullptr;
  std::atomic<bool> connected_{false};
  std::mutex printer_resource_mutex_;
  std::array<std::uint64_t, 16> printer_resource_requests_{};
  std::size_t printer_resource_head_ = 0, printer_resource_count_ = 0;
  std::uint64_t active_printer_resource_request_ = 0;
  std::uint64_t printer_resource_after_sequence_ = 0;
  bool printer_resource_sample_requested_ = false;
  std::uint64_t frame_request_ = 0, requested_revision_ = 0;
  std::chrono::steady_clock::time_point frame_request_at_{};
  std::uint64_t last_frame_revision_ = 0;
  bool media_seen_ = false, notify_outstanding_ = false;
  media::DirtyRegions dirty_;
  std::chrono::steady_clock::time_point last_paint_at_{};
  bool paint_time_valid_ = false;
  std::unique_ptr<media::Gfx> gfx_ = std::make_unique<media::Gfx>();
  display::Control display_;
  struct ResizeRequest {
    std::uint64_t id, generation;
    ipc::DisplaySize size;
  };
  std::mutex display_mutex_;
  std::optional<ResizeRequest> queued_resize_, active_resize_;
  std::atomic<bool> resizing_{false};
  std::uint64_t display_generation_ = 0, display_revision_ = 0;
  std::vector<std::uint8_t> last_display_;
  void publish_display();
  void resize_pending(bool ending = false);
  bool subscribed_connected_ = false, subscribed_disconnected_ = false;
  std::chrono::steady_clock::time_point next_frame_{};
  std::unique_ptr<media::JpegEncoder> encoder_;
  std::unique_ptr<media::SoftwareH264Encoder> avc_encoder_;
  bool requested_avc_ = false, force_idr_ = false;
  std::mutex input_mutex_;
  std::unique_ptr<input::Queue> input_queue_ = std::make_unique<input::Queue>();
  std::optional<std::uint64_t> pending_reset_;
  std::chrono::steady_clock::time_point reset_deadline_{};
  std::atomic<bool> touch_ready_{false};
  std::optional<touch::Update> last_touch_;
  void service_touch();
  void publish_touch();
  bool reset_touch();
  bool input_overflow_ = false;
  input::State input_state_;
  std::atomic<bool> unicode_input_{false};
  PipelineStats pipeline_stats_;
  cursor::State cursor_;
  std::uint64_t next_cursor_id_ = 0;
  static BOOL pointer_new(rdpContext *context, rdpPointer *pointer);
  static BOOL pointer_set(rdpContext *context, rdpPointer *pointer);
  static BOOL pointer_null(rdpContext *context);
  static BOOL pointer_default(rdpContext *context);
  static BOOL pointer_position(rdpContext *context, UINT32 x, UINT32 y);
  bool send_input(const input::Event &event);
  void input_pending(bool ending = false);
  void notify_dirty();
  void capture_pending(bool ending = false);
  void state(RdpState state, RdpError error = RdpError::none) noexcept;
  void run() noexcept;
  void erase_password() noexcept;
  static Connection &owner(freerdp *instance);
  static BOOL receive_channels(freerdp *, UINT16, const BYTE *, std::size_t, UINT32, std::size_t);
  static BOOL receive_delegated(freerdp *, UINT16, const BYTE *, std::size_t, UINT32, std::size_t);
  static BOOL receive_clipboard(freerdp *, UINT16, const BYTE *, std::size_t, UINT32, std::size_t);
  static BOOL pre_connect(freerdp *instance);
  static rdpTransportLayer *connect_proxy(rdpTransport *transport, const char *host,
                                          int port, DWORD timeout) noexcept;
  static BOOL load_channels(freerdp *instance);
  static void channel_connected(void *context, const ChannelConnectedEventArgs *event);
  static void channel_disconnected(void *context, const ChannelDisconnectedEventArgs *event);
  static BOOL post_connect(freerdp *instance);
  static BOOL resize(rdpContext *context);
  static BOOL begin_paint(rdpContext *context);
  static BOOL end_paint(rdpContext *context);
  static void post_disconnect(freerdp *instance);
  static BOOL authenticate(freerdp *instance, char **username, char **password, char **domain,
                           rdp_auth_reason reason);
  static int verify(freerdp *instance, const BYTE *pem, std::size_t length, const char *host,
                    UINT16 port, DWORD flags);

public:
  explicit Connection(std::function<void(const ipc::Packet &)> send,
                      audio::PcmPublisher::TrySend audio_send = {},
                      audio::PcmPublisher::TryDiscard audio_discard = {},
                      clipboard::WorkerSession::Send clipboard_send = {}, files::FileService *files = nullptr,
                      HostPrinterServices printers = {});
  ~Connection();
  void configure(::bridge::compat::span<const std::uint8_t> payload);
  void secret(::bridge::compat::span<const std::uint8_t> payload);
  void start(unsigned host_port_audit = 0);
  printers::rdpdr::CacheSetupStatus prepare_printer_cache(compat::span<const std::uint8_t>, bool spool = false);
  printers::rdpdr::CacheSetupStatus drain_printer_cache();
  void request_printer_resources(std::uint64_t);
  void supply_printer_cache(std::uint64_t,compat::span<const std::uint8_t>);
  void commit_printer_cache(std::uint64_t,compat::span<const std::uint8_t>);
  void decide(::bridge::compat::span<const std::uint8_t> payload);
  bool capture(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload, bool avc);
  unsigned enqueue_input(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload,
                         bool text = false);
  unsigned enqueue_touch(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload);
  void enqueue_resize(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload);
  void enqueue_audio_reset(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload);
  void enqueue_microphone_reset(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload);
  void enqueue_microphone(std::uint64_t request, ::bridge::compat::span<const std::uint8_t> payload,
                          bool opus = false);
  void enqueue_clipboard(std::uint64_t request, std::vector<std::uint8_t> &payload);
  std::vector<std::uint8_t> pipeline_stats();
  void stop() noexcept;
  void stop_and_join() noexcept;
};
} // namespace bridge
