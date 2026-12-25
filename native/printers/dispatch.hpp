#pragma once
#include "rdpdr_print_wire.hpp"
#include <optional>

namespace bridge::printers::rdpdr {
inline constexpr std::size_t maximum_pending_requests = 16;
struct Signal {
  void (*call)(void *) noexcept = nullptr;
  void *context = nullptr;
};
struct Request {
  std::uintptr_t owner = 0;
  std::uint16_t printer = 0;
  std::uint32_t major = 0, minor = 0, file = 0;
  compat::span<const std::uint8_t> body{};
};
struct Completion { std::uintptr_t owner = 0;Reply reply{};bool discard = false; };
enum class Admission { accepted, full, invalid, closed };
struct DispatchSnapshot {
  Snapshot jobs{};
  BackendResourceSnapshot backend_resources{};
  std::uint64_t backend_resource_sequence = 0;
  std::size_t pending = 0;
  bool stopping = false, joined = false, failed = false;
};
// One IO thread, no FreeRDP calls. A slot owns a borrowed request until poll()
// transfers its token back; queued/active/undrained replies all count toward 16.
// Producer/poll/join are serialized by the constructing owner; after join a
// joined context-destruction thread may drain tokens. request_stop/snapshot are
// thread-safe. Backend and both signal contexts outlive stop, join and drain.
// Stop signal is mandatory, thread-safe, nonblocking and starts the backend's
// shared cleanup budget. Wake signal must be nonblocking and enables no SDK IO.
// Caller joins, drains/discards every SDK token, then destroys this object.
// A completion marked discard must not be sent as an SDK response.
// A live thread or undrained ownership at destruction fails the worker closed.
class Dispatch {
  struct State;
  std::unique_ptr<State> state_;
public:
  Dispatch(const ipc::printers::Selection &, Backend &, Signal stop, Signal wake = {});
  ~Dispatch();
  Dispatch(const Dispatch &) = delete;
  Dispatch &operator=(const Dispatch &) = delete;
  Admission submit(Request) noexcept;
  std::optional<Completion> poll() noexcept;
  // Coalesced, nonblocking request. The backend is sampled on its serialized
  // IO owner thread; snapshot() only returns the last published scalar copy.
  bool request_resource_snapshot() noexcept;
  void request_stop() noexcept;
  // Finite 0..15000 ms; false retains all live ownership. Never detaches.
  bool join(std::uint32_t timeout_ms) noexcept;
  DispatchSnapshot snapshot() const noexcept;
};
}
