#include "proxy_tunnel.hpp"
#include "connection_config.hpp"

#include <algorithm>
#include <array>
#include <cerrno>
#include <string>
#include <openssl/evp.h>
#include <winpr/winsock.h>

namespace bridge::rdp {
namespace {
using Clock = std::chrono::steady_clock;
using Bytes = compat::span<const std::uint8_t>;

template<std::size_t Size>
struct SecretBuffer {
  std::array<std::uint8_t, Size> bytes{};
  ~SecretBuffer() { ipc::wipe(bytes); }
};

class Handshake {
public:
  Handshake(rdpTransportLayer &layer, Clock::time_point deadline,
            const std::atomic<bool> &stopping, const std::atomic<bool> &timed_out)
      : layer_(layer), deadline_(deadline), stopping_(stopping), timed_out_(timed_out) {}

  bool write(const void *source, int count) {
    const auto *bytes = static_cast<const std::uint8_t *>(source);
    return transfer(count, true, [&](int offset, int remaining) {
      return layer_.Write(layer_.userContext, bytes + offset, remaining);
    });
  }

  bool read(void *destination, int count) {
    auto *bytes = static_cast<std::uint8_t *>(destination);
    return transfer(count, false, [&](int offset, int remaining) {
      return layer_.Read(layer_.userContext, bytes + offset, remaining);
    });
  }

private:
  template<class Operation>
  bool transfer(int count, bool writing, Operation operation) {
    int offset = 0;
    while (offset < count) {
      if (stopping_ || timed_out_ || Clock::now() >= deadline_) return false;
      errno = 0;
      const auto result = operation(offset, count - offset);
      if (result > 0 && result <= count - offset) {
        offset += result;
        continue;
      }
      if (result >= 0 || (errno != EAGAIN && errno != EINTR)) return false;
      const auto remaining = std::chrono::ceil<std::chrono::milliseconds>(deadline_ - Clock::now());
      if (remaining.count() <= 0) return false;
      // The SDK's wait is on the socket only. Recheck cancellation between waits.
      const auto wait = (std::min)(remaining, std::chrono::milliseconds(50));
      (void)layer_.Wait(layer_.userContext, writing, static_cast<DWORD>(wait.count()));
    }
    return true;
  }

  rdpTransportLayer &layer_;
  Clock::time_point deadline_;
  const std::atomic<bool> &stopping_;
  const std::atomic<bool> &timed_out_;
};

bool http_connect(Handshake &wire, std::string_view target, std::uint16_t port,
                  Bytes username, Bytes password) {
  const auto name = std::string(target);
  const auto authority = (target.find(':') == std::string_view::npos ? name : '[' + name + ']') +
                         ':' + std::to_string(port);
  const auto request = "CONNECT " + authority + " HTTP/1.1\r\nHost: " + authority + "\r\n";
  if (username.empty()) {
    const auto complete = request + "\r\n";
    if (!wire.write(complete.data(), static_cast<int>(complete.size()))) return false;
  } else {
    SecretBuffer<511> plain;
    auto at = std::copy(username.begin(), username.end(), plain.bytes.begin());
    *at++ = ':';
    std::copy(password.begin(), password.end(), at);
    SecretBuffer<685> encoded;
    const auto length = EVP_EncodeBlock(encoded.bytes.data(), plain.bytes.data(),
                                        static_cast<int>(username.size() + password.size() + 1));
    constexpr std::string_view field = "Proxy-Authorization: Basic ";
    if (length <= 0 || !wire.write(request.data(), static_cast<int>(request.size())) ||
        !wire.write(field.data(), static_cast<int>(field.size())) ||
        !wire.write(encoded.bytes.data(), length) || !wire.write("\r\n\r\n", 4))
      return false;
  }

  std::array<char, 8192> reply{};
  for (std::size_t size = 1; size <= reply.size(); ++size) {
    // Read only the proxy response. Any following bytes belong to FreeRDP.
    if (!wire.read(reply.data() + size - 1, 1)) return false;
    const std::string_view response(reply.data(), size);
    if (size < 4 || response.substr(size - 4) != "\r\n\r\n") continue;
    const auto line = response.substr(0, response.find("\r\n"));
    return line.size() >= 12 && (line.substr(0, 9) == "HTTP/1.1 " || line.substr(0, 9) == "HTTP/1.0 ") &&
           line[9] == '2' && line[10] >= '0' && line[10] <= '9' &&
           line[11] >= '0' && line[11] <= '9' && (line.size() == 12 || line[12] == ' ');
  }
  return false;
}

bool socks_connect(Handshake &wire, std::string_view target, std::uint16_t port,
                   Bytes username, Bytes password) {
  const auto selected = static_cast<std::uint8_t>(username.empty() ? 0 : 2);
  const std::array<std::uint8_t, 3> greeting{5, 1, selected};
  std::array<std::uint8_t, 2> method{};
  if (!wire.write(greeting.data(), 3) || !wire.read(method.data(), 2) || method[0] != 5 || method[1] != selected)
    return false;
  if (selected == 2) {
    SecretBuffer<513> auth;
    auth.bytes[0] = 1;
    auth.bytes[1] = static_cast<std::uint8_t>(username.size());
    auto at = std::copy(username.begin(), username.end(), auth.bytes.begin() + 2);
    *at++ = static_cast<std::uint8_t>(password.size());
    const auto end_auth = std::copy(password.begin(), password.end(), at);
    std::array<std::uint8_t, 2> reply{};
    if (!wire.write(auth.bytes.data(), static_cast<int>(end_auth - auth.bytes.begin())) ||
        !wire.read(reply.data(), 2) || reply[0] != 1 || reply[1] != 0)
      return false;
  }

  std::array<std::uint8_t, 262> request{5, 1, 0, 1};
  std::array<char, 254> name{};
  std::copy(target.begin(), target.end(), name.begin());
  auto end = request.begin() + 8;
  if (inet_pton(AF_INET6, name.data(), request.data() + 4) == 1) {
    request[3] = 4;
    end = request.begin() + 20;
  } else if (inet_pton(AF_INET, name.data(), request.data() + 4) != 1) {
    request[3] = 3;
    request[4] = static_cast<std::uint8_t>(target.size());
    end = std::copy(target.begin(), target.end(), request.begin() + 5);
  }
  *end = static_cast<std::uint8_t>(port >> 8);
  *(end + 1) = static_cast<std::uint8_t>(port & 255);
  std::array<std::uint8_t, 4> header{};
  if (!wire.write(request.data(), static_cast<int>(end + 2 - request.begin())) ||
      !wire.read(header.data(), 4) || header[0] != 5 || header[1] != 0 || header[2] != 0)
    return false;

  std::uint8_t length = 0;
  switch (header[3]) {
    case 1: length = 4; break;
    case 4: length = 16; break;
    case 3: if (!wire.read(&length, 1) || length == 0) return false; break;
    default: return false;
  }
  std::array<std::uint8_t, 257> address_and_port{};
  return wire.read(address_and_port.data(), length + 2);
}
} // namespace

bool negotiate_proxy_tunnel(rdpTransportLayer &layer, std::uint8_t type,
                            std::string_view target, std::uint16_t port,
                            Bytes username, Bytes password,
                            Clock::time_point deadline, const std::atomic<bool> &stopping,
                            const std::atomic<bool> &timed_out) {
  if (!layer.Read || !layer.Write || !layer.Wait || target.empty() || target.size() > 253 || !port ||
      username.size() > 255 || password.size() > 255 || username.empty() != password.empty())
    return false;
  Handshake wire(layer, deadline, stopping, timed_out);
  if (type == 1) return http_connect(wire, target, port, username, password);
  return type == 2 && socks_connect(wire, target, port, username, password);
}
} // namespace bridge::rdp
