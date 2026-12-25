#include "cups.hpp"
#include "cups_wire.hpp"
#include <algorithm>
#include <cerrno>
#include <charconv>
#include <chrono>
#include <cstring>
#include <fcntl.h>
#include <limits>
#include <poll.h>
#include <pwd.h>
#include <stdexcept>
#include <sys/random.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

namespace bridge::printers {
namespace {
struct Io {};
using Clock = std::chrono::steady_clock;
struct Deadline {
  Clock::time_point end;
  const std::atomic<bool> *stopped;
  int remaining() const {
    const auto now = Clock::now();
    if ((stopped && stopped->load()) || now >= end) throw Io{};
    return static_cast<int>(std::min<std::int64_t>(50,
        std::chrono::duration_cast<std::chrono::milliseconds>(end - now).count() + 1));
  }
};
struct Peer {
  std::uint32_t pid = 0, uid = 0;
  std::uint64_t start = 0;
  bool same(const Peer &other) const noexcept { return pid == other.pid && uid == other.uid && start == other.start; }
};
std::uint64_t start_time(std::uint32_t pid) {
  const auto path = "/proc/" + std::to_string(pid) + "/stat";
  const auto fd = ::open(path.c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  if (fd < 0) throw Io{};
  std::array<char, 4096> bytes{};
  const auto count = ::read(fd, bytes.data(), bytes.size());
  ::close(fd);
  if (count <= 0 || static_cast<std::size_t>(count) >= bytes.size()) throw Io{};
  std::string_view text(bytes.data(), static_cast<std::size_t>(count));
  const auto bracket = text.find_last_of(')');
  if (bracket == text.npos) throw Io{};
  text.remove_prefix(bracket + 1);
  for (unsigned field = 3; field <= 22; ++field) {
    while (!text.empty() && text.front() == ' ') text.remove_prefix(1);
    const auto end = text.find(' ');
    if (end == text.npos) throw Io{};
    if (field == 22) {
      std::uint64_t value = 0;const auto parsed = std::from_chars(text.data(), text.data() + end, value);
      if (parsed.ec != std::errc{} || parsed.ptr != text.data() + end || !value) throw Io{};
      return value;
    }
    text.remove_prefix(end + 1);
  }
  throw Io{};
}
struct Socket {
  int fd = -1;
  Peer peer;
  std::array<std::uint8_t, 4096> input{};
  std::size_t position = 0, available = 0;
  Socket() = default;
  ~Socket() { reset(); }
  Socket(const Socket &) = delete;
  Socket &operator=(const Socket &) = delete;
  Socket(Socket &&other) noexcept { *this = std::move(other); }
  Socket &operator=(Socket &&other) noexcept {
    if (this != &other) { reset();fd = other.fd;other.fd = -1;peer = other.peer;input = other.input;
      position = other.position;available = other.available;other.position = other.available = 0; }
    return *this;
  }
  void reset() noexcept { if (fd >= 0) ::close(fd);fd = -1;position = available = 0; }
  void wait(short events, Deadline &deadline) {
    for (;;) {
      pollfd descriptor{fd, events, 0};
      const auto result = ::poll(&descriptor, 1, deadline.remaining());
      if (result < 0) { if (errno == EINTR) continue;throw Io{}; }
      if (!result) continue;
      if (descriptor.revents & events) return;
      throw Io{};
    }
  }
  void connect(const CupsOptions &options, Deadline &deadline) {
    (void)deadline.remaining();
    fd = ::socket(AF_UNIX, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) throw Io{};
    const int buffer = 65536;
    if (::setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &buffer, sizeof(buffer)) ||
        ::setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &buffer, sizeof(buffer))) throw Io{};
    sockaddr_un address{};address.sun_family = AF_UNIX;
    std::memcpy(address.sun_path, options.socket_path.data(), options.socket_path.size());
    if (::connect(fd, reinterpret_cast<sockaddr *>(&address), sizeof(address)) != 0) {
      if (errno != EINPROGRESS) throw Io{};
      wait(POLLOUT, deadline);
      int error = 0;socklen_t length = sizeof(error);
      if (::getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &length) || error) throw Io{};
    }
    ucred credential{};socklen_t length = sizeof(credential);
    if (::getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &credential, &length) || length != sizeof(credential) ||
        credential.pid <= 0 || credential.uid != options.peer_uid) throw Io{};
    peer = {static_cast<std::uint32_t>(credential.pid), credential.uid, start_time(static_cast<std::uint32_t>(credential.pid))};
    (void)deadline.remaining();
  }
  void send(compat::span<const std::uint8_t> bytes, Deadline &deadline) {
    while (!bytes.empty()) {
      (void)deadline.remaining();
      const auto count = ::send(fd, bytes.data(), bytes.size(), MSG_NOSIGNAL);
      if (count < 0) { if (errno == EINTR) continue;if (errno == EAGAIN || errno == EWOULDBLOCK) { wait(POLLOUT, deadline);continue; }throw Io{}; }
      if (!count) throw Io{};
      bytes = bytes.subspan(static_cast<std::size_t>(count));
    }
  }
  void send(std::string_view text, Deadline &deadline) {
    send({reinterpret_cast<const std::uint8_t *>(text.data()), text.size()}, deadline);
  }
  bool pending() const noexcept {
    if (position != available) return true;
    pollfd descriptor{fd, POLLIN, 0};return ::poll(&descriptor, 1, 0) > 0;
  }
  bool byte(std::uint8_t &value, Deadline &deadline) {
    while (position == available) {
      (void)deadline.remaining();
      const auto count = ::recv(fd, input.data(), input.size(), 0);
      if (count < 0) { if (errno == EINTR) continue;if (errno == EAGAIN || errno == EWOULDBLOCK) { wait(POLLIN, deadline);continue; }throw Io{}; }
      if (!count) return false;
      position = 0;available = static_cast<std::size_t>(count);
    }
    value = input[position++];return true;
  }
  void exact(compat::span<std::uint8_t> bytes, Deadline &deadline) {
    for (auto &value : bytes) if (!byte(value, deadline)) throw Io{};
  }
  std::string_view line(std::array<char, 4096> &out, std::size_t limit, Deadline &deadline) {
    std::size_t size = 0;std::uint8_t value = 0;
    while (byte(value, deadline)) {
      if (value == '\r') { if (!byte(value, deadline) || value != '\n') throw Io{};return {out.data(), size}; }
      if (size >= limit || value == '\n' || !value || (value < 32 && value != '\t') || value == 127) throw Io{};
      out[size++] = static_cast<char>(value);
    }
    throw Io{};
  }
};
bool equal(std::string_view a, std::string_view b) {
  if (a.size() != b.size()) return false;
  for (std::size_t i = 0; i < a.size(); ++i) {
    const auto ch = a[i] >= 'A' && a[i] <= 'Z' ? static_cast<char>(a[i] + ('a' - 'A')) : a[i];
    if (ch != b[i]) return false;
  }
  return true;
}
std::string_view trim(std::string_view value) {
  while (!value.empty() && (value.front() == ' ' || value.front() == '\t')) value.remove_prefix(1);
  while (!value.empty() && (value.back() == ' ' || value.back() == '\t')) value.remove_suffix(1);
  return value;
}
std::size_t bounded_number(std::string_view value, int base, std::size_t maximum) {
  if (value.empty() || value.size() > 16) throw Io{};
  std::size_t result = 0;const auto parsed = std::from_chars(value.data(), value.data() + value.size(), result, base);
  if (parsed.ec != std::errc{} || parsed.ptr != value.data() + value.size() || result > maximum) throw Io{};
  return result;
}
struct Response {
  unsigned http = 0;
  bool decoded = false;
  ipp::Reply ipp;
};
struct Buffers { std::array<char, 4096> line{};std::array<std::uint8_t, ipp::maximum_response> body{}; };
Response response(Socket &socket, Buffers &buffers, std::uint32_t id, Deadline &deadline) {
  Response result;
  const auto first = socket.line(buffers.line, 128, deadline);
  if (first.size() < 12 || (first.substr(0, 9) != "HTTP/1.1 " && first.substr(0, 9) != "HTTP/1.0 ")) throw Io{};
  const bool old_http = first.substr(0, 8) == "HTTP/1.0";
  result.http = static_cast<unsigned>(bounded_number(first.substr(9, 3), 10, 599));
  if (result.http < 100 || (first.size() > 12 && first[12] != ' ')) throw Io{};
  std::size_t headers = first.size() + 2, count = 0, length = 0;
  bool has_length = false, chunked = false, has_type = false, ipp_type = false, close = old_http;
  for (;;) {
    const auto line = socket.line(buffers.line, 1024, deadline);headers += line.size() + 2;
    if (headers > 4096 || ++count > 64) throw Io{};
    if (line.empty()) break;
    const auto colon = line.find(':');
    if (colon == line.npos || !colon || colon > 64) throw Io{};
    for (const auto ch : line.substr(0, colon))
      if (!(ch >= 'A' && ch <= 'Z') && !(ch >= 'a' && ch <= 'z') && !(ch >= '0' && ch <= '9') && ch != '-') throw Io{};
    const auto name = line.substr(0, colon), value = trim(line.substr(colon + 1));
    if (equal(name, "content-length")) {
      if (has_length || chunked) throw Io{};
      length = bounded_number(value, 10, ipp::maximum_response);has_length = true;
    } else if (equal(name, "transfer-encoding")) {
      if (chunked || has_length || !equal(value, "chunked")) throw Io{};
      chunked = true;
    } else if (equal(name, "content-type")) {
      if (has_type) throw Io{};
      has_type = true;ipp_type = equal(trim(value.substr(0, value.find(';'))), "application/ipp");
    } else if (equal(name, "connection") && equal(value, "close")) close = true;
    else if (equal(name, "content-encoding") && !equal(value, "identity")) throw Io{};
  }
  if (result.http < 200) {
    if (result.http != 100 || chunked || (has_length && length)) throw Io{};
    return result;
  }
  if (chunked) {
    length = 0;
    for (;;) {
      const auto line = socket.line(buffers.line, 128, deadline);
      const auto size = bounded_number(line.substr(0, line.find(';')), 16, ipp::maximum_response - length);
      if (!size) {
        std::size_t trailers = 0, fields = 0;
        for (;;) { const auto tail = socket.line(buffers.line, 256, deadline);trailers += tail.size() + 2;
          if (trailers > 1024 || ++fields > 8) throw Io{};
          if (tail.empty()) break;
          // No trailer can redefine framing or application metadata.
          if (tail.find(':') == tail.npos || equal(tail.substr(0, tail.find(':')), "content-length") ||
              equal(tail.substr(0, tail.find(':')), "transfer-encoding") || equal(tail.substr(0, tail.find(':')), "content-type")) throw Io{};
        }
        break;
      }
      socket.exact({buffers.body.data() + length, size}, deadline);length += size;
      std::array<std::uint8_t, 2> ending{};socket.exact(ending, deadline);
      if (ending[0] != '\r' || ending[1] != '\n') throw Io{};
    }
  } else if (has_length) socket.exact({buffers.body.data(), length}, deadline);
  else if (close) {
    length = 0;std::uint8_t byte = 0;
    while (socket.byte(byte, deadline)) { if (length == buffers.body.size()) throw Io{};buffers.body[length++] = byte; }
  } else throw Io{};
  result.decoded = ipp_type && ipp::parse({buffers.body.data(), length}, id, result.ipp);
  std::fill(buffers.body.begin(), buffers.body.begin() + static_cast<std::ptrdiff_t>(length), 0);
  return result;
}
bool rejected(const Response &value) {
  return (value.http == 400 || value.http == 401 || value.http == 403 || value.http == 404 || value.http == 405 ||
      value.http == 411 || value.http == 413 || value.http == 415) ||
      (value.http == 200 && value.decoded && ipp::rejected(value.ipp.status));
}
bool ok(const Response &value) { return value.http == 200 && value.decoded && ipp::success(value.ipp.status); }
std::string resource(std::string_view queue) {
  if (queue.empty() || queue == "." || queue == ".." || queue.find('/') != queue.npos) throw Io{};
  constexpr char hex[] = "0123456789ABCDEF";
  std::string out = "/printers/";out.reserve(10 + queue.size() * 3);
  for (const auto ch : queue) {
    const auto byte = static_cast<unsigned char>(ch);
    if ((byte >= 'A' && byte <= 'Z') || (byte >= 'a' && byte <= 'z') || (byte >= '0' && byte <= '9') ||
        byte == '-' || byte == '_' || byte == '.' || byte == '~') out.push_back(ch);
    else { out.push_back('%');out.push_back(hex[byte >> 4U]);out.push_back(hex[byte & 15U]); }
  }
  return out;
}
bool same_printer(std::string_view uri, std::string_view queue) {
  const auto scheme = uri.find("://");
  if (scheme == uri.npos || (uri.substr(0, scheme) != "ipp" && uri.substr(0, scheme) != "ipps")) return false;
  uri.remove_prefix(scheme + 3);const auto path = uri.find('/');
  if (path == uri.npos || !path || path > 255 || uri.substr(0, path).find('@') != uri.npos) return false;
  uri.remove_prefix(path);
  if (uri.substr(0, 10) != "/printers/") return false;
  uri.remove_prefix(10);
  std::array<char, 255> decoded{};std::size_t size = 0;
  const auto digit = [](char ch) -> int { return ch >= '0' && ch <= '9' ? ch - '0' : ch >= 'a' && ch <= 'f' ? ch - 'a' + 10 : ch >= 'A' && ch <= 'F' ? ch - 'A' + 10 : -1; };
  for (std::size_t i = 0; i < uri.size(); ++i) {
    if (size == decoded.size() || uri[i] == '?' || uri[i] == '#') return false;
    auto ch = uri[i];
    if (ch == '%') {
      if (uri.size() - i < 3) return false;
      const auto high = digit(uri[i + 1]), low = digit(uri[i + 2]);
      if (high < 0 || low < 0) return false;
      ch = static_cast<char>((high << 4) | low);i += 2;
    }
    decoded[size++] = ch;
  }
  return std::string_view(decoded.data(), size) == queue;
}
void headers(Socket &socket, std::string_view path, std::size_t length, bool stream, Deadline &deadline) {
  std::string out = "POST ";out += path;out += " HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/ipp\r\n";
  if (stream) out += "Transfer-Encoding: chunked\r\nExpect: 100-continue\r\nConnection: keep-alive\r\n\r\n";
  else out += "Content-Length: " + std::to_string(length) + "\r\nConnection: close\r\n\r\n";
  if (out.size() > 2048) throw Io{};
  socket.send(out, deadline);
}
void chunk(Socket &socket, compat::span<const std::uint8_t> bytes, Deadline &deadline) {
  std::array<char, 32> size{};const auto converted = std::to_chars(size.data(), size.data() + size.size(), bytes.size(), 16);
  if (converted.ec != std::errc{}) throw Io{};
  socket.send(std::string_view(size.data(), static_cast<std::size_t>(converted.ptr - size.data())), deadline);
  socket.send("\r\n", deadline);socket.send(bytes, deadline);socket.send("\r\n", deadline);
}
void valid_descriptor(const ipc::printers::Descriptor &descriptor) {
  ipc::printers::Selection selection{};selection.count = selection.max_active_jobs = 1;
  selection.max_job_bytes = selection.max_total_bytes = 1;selection.printers[0] = descriptor;
  ipc::printers::validate(selection);
}
CupsOptions checked_options(const CupsOptions &options) {
  if (options.socket_path.empty() || options.socket_path.size() >= sizeof(sockaddr_un::sun_path) || options.socket_path[0] != '/' ||
      options.socket_path.find('\0') != std::string::npos || options.timeout_ms < 10 || options.timeout_ms > 10000 || options.user.size() > 255)
    throw std::invalid_argument("Invalid host printer backend options");
  for (const auto ch : options.socket_path) if (static_cast<unsigned char>(ch) < 32 || ch == 127) throw std::invalid_argument("Invalid host printer backend options");
  if (options.socket_path.find("/../") != std::string::npos || options.socket_path.substr(options.socket_path.size() - std::min<std::size_t>(3, options.socket_path.size())) == "/..")
    throw std::invalid_argument("Invalid host printer backend options");
  auto result = options;
  if (result.user.empty()) {
    std::array<char, 4096> text{};passwd value{};passwd *found = nullptr;
    if (::getpwuid_r(::geteuid(), &value, text.data(), text.size(), &found) || !found || !value.pw_name || ::strnlen(value.pw_name, 256) > 255)
      throw std::invalid_argument("Invalid host printer backend options");
    result.user = value.pw_name;
  }
  ipc::printers::Descriptor descriptor;descriptor.name.assign("service");descriptor.queue.assign(result.user);descriptor.driver.assign("Generic");
  valid_descriptor(descriptor);
  return result;
}
}

struct CupsBackend::State {
  struct Slot {
    std::uint64_t token = 0;
    std::uint32_t job = 0, send_id = 0;
    Peer peer;
    ipc::printers::Text<255> queue;
    ipc::printers::Text<64> marker;
    ipp::Text<128> uuid;
    Socket stream;
    bool verified = false, started = false;
  };
  CupsOptions options;
  std::atomic<bool> stopped{false};
  std::atomic<std::int64_t> cleanup_end{0};
  std::array<Slot, 16> slots{};
  Buffers buffers;
  std::uint64_t next_token = 1;
  std::uint32_t next_request = 1;
  explicit State(CupsOptions value) : options(std::move(value)) {}
  Deadline deadline(bool cleanup = false) {
    auto end = Clock::now() + std::chrono::milliseconds(options.timeout_ms);
    const auto shared = cleanup_end.load();
    if (cleanup && shared > 0)
      end = std::min(end, Clock::time_point(std::chrono::duration_cast<Clock::duration>(std::chrono::nanoseconds(shared))));
    return {end, cleanup ? nullptr : &stopped};
  }
  std::uint32_t id() { if (!next_request || next_request > 0x7fffffffU) throw Io{};return next_request++; }
  Slot *find(std::uint64_t token) { for (auto &slot : slots) if (token && slot.token == token) return &slot;return nullptr; }
  ipp::Packet request(std::uint16_t op, std::uint32_t id, const Slot &slot) {
    ipp::Request out(op, id);
    out.text(0x45, "printer-uri", "ipp://localhost" + resource(slot.queue.view()));
    out.text(0x42, "requesting-user-name", options.user);
    if (slot.job) out.integer("job-id", slot.job);
    if (op == ipp::create_job) out.text(0x42, "job-name", slot.marker.view());
    if (op == ipp::get_job) {
      out.text(0x44, "requested-attributes", "job-id");out.text(0x44, "", "job-name");
      out.text(0x44, "", "job-uuid");out.text(0x44, "", "job-state");
      out.text(0x44, "", "job-printer-uri");
    }
    if (op == ipp::send_document) {
      out.text(0x42, "document-name", slot.marker.view());
      out.text(0x49, "document-format", "application/vnd.cups-raw");out.boolean("last-document", true);
    }
    return out.finish();
  }
  Response exchange(Slot &slot, std::uint16_t operation, Deadline &deadline, bool &sent) {
    const auto request_id = id();const auto packet = request(operation, request_id, slot);
    Socket socket;socket.connect(options, deadline);
    if (slot.job && !socket.peer.same(slot.peer)) throw Io{};
    if (!slot.job) slot.peer = socket.peer;
    sent = true;headers(socket, resource(slot.queue.view()), packet.size, false, deadline);socket.send(packet.bytes(), deadline);
    for (unsigned interim = 0; interim < 4; ++interim) {
      auto reply = response(socket, buffers, request_id, deadline);
      if (reply.http != 100) return reply;
    }
    throw Io{};
  }
  bool identity(const Slot &slot, const ipp::Reply &reply) const {
    return reply.has_job && reply.job == slot.job && reply.has_name && reply.name.view() == slot.marker.view() &&
        reply.has_uuid && reply.has_state && reply.has_printer && same_printer(reply.printer_uri.view(), slot.queue.view()) &&
        (!slot.verified || slot.uuid.view() == reply.uuid.view());
  }
};
CupsBackend::CupsBackend(const CupsOptions &options) : state_(std::make_unique<State>(checked_options(options))) {}
CupsBackend::~CupsBackend() = default; // Jobs shutdown reports uncertainty; destruction closes local transports only.
void CupsBackend::request_stop() noexcept {
  const auto end = std::chrono::duration_cast<std::chrono::nanoseconds>(
      (Clock::now() + std::chrono::milliseconds(state_->options.timeout_ms)).time_since_epoch()).count();
  std::int64_t empty = 0;(void)state_->cleanup_end.compare_exchange_strong(empty, end);
  state_->stopped.store(true);
}
OpenResult CupsBackend::open(const ipc::printers::Descriptor &descriptor) noexcept {
  State::Slot *slot = nullptr;bool sent = false;
  try {
    if (state_->stopped.load() || !state_->next_token) return {Outcome::failed, 0};
    valid_descriptor(descriptor);(void)resource(descriptor.queue.view());
    for (auto &value : state_->slots) if (!value.token) { slot = &value;break; }
    if (!slot) return {Outcome::failed, 0};
    slot->token = state_->next_token++;
    slot->queue = descriptor.queue;
    std::array<std::uint8_t, 16> random{};
    const auto entropy = ::getrandom(random.data(), random.size(), GRND_NONBLOCK);
    if (entropy != static_cast<ssize_t>(random.size())) throw Io{};
    std::string marker = "freerdp-bridge-";constexpr char hex[] = "0123456789abcdef";
    for (const auto byte : random) { marker.push_back(hex[byte >> 4U]);marker.push_back(hex[byte & 15U]); }
    slot->marker.assign(marker);
    auto deadline = state_->deadline();
    const auto created = state_->exchange(*slot, ipp::create_job, deadline, sent);
    if (rejected(created)) { *slot = {};return {Outcome::failed, 0}; }
    if (!ok(created) || !created.ipp.has_job) throw Io{};
    slot->job = created.ipp.job;
    bool queried = false;const auto attributes = state_->exchange(*slot, ipp::get_job, deadline, queried);
    if (!ok(attributes) || !state_->identity(*slot, attributes.ipp)) throw Io{};
    slot->uuid = attributes.ipp.uuid;slot->verified = true;
    if (attributes.ipp.state >= 7) { *slot = {};return {Outcome::failed, 0}; }
    slot->send_id = state_->id();const auto packet = state_->request(ipp::send_document, slot->send_id, *slot);
    slot->stream.connect(state_->options, deadline);
    if (!slot->stream.peer.same(slot->peer)) throw Io{};
    headers(slot->stream, resource(slot->queue.view()), 0, true, deadline);
    const auto ready = response(slot->stream, state_->buffers, slot->send_id, deadline);
    if (ready.http != 100) throw Io{};
    chunk(slot->stream, packet.bytes(), deadline);slot->started = true;
    return {Outcome::ok, slot->token};
  } catch (...) {
    if (!slot) return {Outcome::failed, 0};
    slot->stream.reset();
    if (!sent) { *slot = {};return {Outcome::failed, 0}; }
    return {Outcome::uncertain, slot->token};
  }
}
WriteResult CupsBackend::write(std::uint64_t token, compat::span<const std::uint8_t> bytes) noexcept {
  auto *slot = state_->find(token);
  if (!slot || !slot->started || slot->stream.fd < 0 || bytes.empty() || bytes.size() > maximum_write_bytes || state_->stopped.load())
    return {Outcome::failed, 0};
  try {
    auto deadline = state_->deadline();
    if (slot->stream.pending()) throw Io{};
    chunk(slot->stream, bytes, deadline);
    if (slot->stream.pending()) throw Io{};
    return {Outcome::ok, bytes.size()};
  } catch (...) { slot->stream.reset();slot->started = false;return {Outcome::uncertain, 0}; }
}
Outcome CupsBackend::finish(std::uint64_t token) noexcept {
  auto *slot = state_->find(token);
  if (!slot || !slot->started || slot->stream.fd < 0 || state_->stopped.load()) return Outcome::failed;
  slot->started = false;
  try {
    auto deadline = state_->deadline();slot->stream.send("0\r\n\r\n", deadline);
    const auto reply = response(slot->stream, state_->buffers, slot->send_id, deadline);slot->stream.reset();
    if (ok(reply)) { *slot = {};return Outcome::ok; }
    return rejected(reply) ? Outcome::failed : Outcome::uncertain;
  } catch (...) { slot->stream.reset();return Outcome::uncertain; }
}
Outcome CupsBackend::abort(std::uint64_t token) noexcept {
  auto *slot = state_->find(token);
  if (!slot) return Outcome::failed;
  slot->stream.reset();slot->started = false;
  if (!slot->job) return Outcome::uncertain;
  try {
    auto deadline = state_->deadline(true);bool sent = false;
    const auto attributes = state_->exchange(*slot, ipp::get_job, deadline, sent);
    if (attributes.http == 200 && attributes.decoded && attributes.ipp.status == ipp::not_found) { *slot = {};return Outcome::ok; }
    if (!ok(attributes) || !state_->identity(*slot, attributes.ipp)) return Outcome::uncertain;
    if (!slot->verified) { slot->uuid = attributes.ipp.uuid;slot->verified = true; }
    if (attributes.ipp.state >= 7) { *slot = {};return Outcome::ok; }
    const auto canceled = state_->exchange(*slot, ipp::cancel_job, deadline, sent);
    if (canceled.http == 200 && canceled.decoded && canceled.ipp.status == ipp::not_found) { *slot = {};return Outcome::ok; }
    if (!ok(canceled)) return Outcome::uncertain;
    const auto settled = state_->exchange(*slot, ipp::get_job, deadline, sent);
    if ((settled.http == 200 && settled.decoded && settled.ipp.status == ipp::not_found) ||
        (ok(settled) && state_->identity(*slot, settled.ipp) && settled.ipp.state >= 7)) {
      *slot = {};return Outcome::ok;
    }
  } catch (...) {}
  return Outcome::uncertain;
}
} // namespace bridge::printers
