#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#endif
#include "connection_config.hpp"
#include "../compat/span.hpp"
#include <algorithm>
#include <array>
#include "../files/drive_descriptor.hpp"

namespace bridge::ipc {
namespace {
bool valid_free_rdp_log_filter(std::string_view filter) noexcept {
  if (filter.size() < 3 || filter.size() > 256) return false;
  const auto colon = filter.find(':');
  if (colon == std::string_view::npos || colon == 0 || colon + 1 == filter.size() ||
      filter.find(':', colon + 1) != std::string_view::npos)
    return false;
  const auto level = filter.substr(colon + 1);
  if (level != "OFF" && level != "FATAL" && level != "ERROR" && level != "WARN" &&
      level != "INFO" && level != "DEBUG" && level != "TRACE")
    return false;
  const auto name = filter.substr(0, colon);
  bool componentStart = true;
  for (const auto c : name) {
    if (c == '.') {
      if (componentStart) return false;
      componentStart = true;
      continue;
    }
    if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
          c == '_' || c == '-' || c == '*'))
      return false;
    componentStart = false;
  }
  return !componentStart;
}
bool utf8(::bridge::compat::span<const std::uint8_t> bytes) {
  std::size_t i = 0;
  while (i < bytes.size()) {
    const auto c = bytes[i++];
    if (c == 0)
      return false;
    if (c < 0x80)
      continue;
    std::uint32_t value = 0, minimum = 0;
    unsigned count = 0;
    if (c >= 0xc2 && c <= 0xdf) {
      value = c & 0x1fU;
      count = 1;
      minimum = 0x80;
    } else if (c >= 0xe0 && c <= 0xef) {
      value = c & 0x0fU;
      count = 2;
      minimum = 0x800;
    } else if (c >= 0xf0 && c <= 0xf4) {
      value = c & 7U;
      count = 3;
      minimum = 0x10000;
    } else {
      return false;
    }
    if (bytes.size() - i < count)
      return false;
    while (count--) {
      const auto next = bytes[i++];
      if ((next & 0xc0U) != 0x80)
        return false;
      value = (value << 6) | (next & 0x3fU);
    }
    if (value < minimum || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff))
      return false;
  }
  return true;
}
} // namespace
bool valid_proxy_host(std::string_view host) noexcept {
  if (host.empty() || host.size() > 253) return false;
  if (host.find(':') != std::string_view::npos) {
    if (host.size() >= 46 || host.find_first_not_of("0123456789abcdefABCDEF:.") != std::string_view::npos)
      return false;
    std::array<char, 46> address{};
    std::copy(host.begin(), host.end(), address.begin());
    in6_addr parsed{};
#ifdef _WIN32
    return InetPtonA(AF_INET6, address.data(), &parsed) == 1;
#else
    return inet_pton(AF_INET6, address.data(), &parsed) == 1;
#endif
  }
  while (!host.empty()) {
    const auto end = host.find('.');
    const auto label = host.substr(0, end);
    if (label.empty() || label.size() > 63 || label.front() == '-' || label.back() == '-' ||
        !std::all_of(label.begin(), label.end(), [](char c) {
          return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                 (c >= '0' && c <= '9') || c == '-';
        })) return false;
    if (end == std::string_view::npos) return true;
    host.remove_prefix(end + 1);
  }
  return false;
}
ConnectionConfig decode_connection_config(::bridge::compat::span<const std::uint8_t> bytes) {
  if (bytes.size() > maximum_configure_bytes)
    throw ProtocolError();
  std::size_t offset = 0;
  const auto number = [&](std::size_t count) {
    if (count > bytes.size() - offset)
      throw ProtocolError();
    const auto value = read_be(bytes.subspan(offset, count));
    offset += count;
    return value;
  };
  const auto text = [&](std::size_t maximum) {
    const auto length = static_cast<std::size_t>(number(2));
    if (length > maximum || length > bytes.size() - offset)
      throw ProtocolError();
    const auto slice = bytes.subspan(offset, length);
    if (!utf8(slice))
      throw ProtocolError();
    offset += length;
    return std::string(slice.begin(), slice.end());
  };
  const auto schema = number(2);
  if (schema < 1 || schema > 20 || (schema < 15 && bytes.size() > 2048))
    throw ProtocolError();
  ConnectionConfig config{};
  config.host = text(253);
  config.username = text(256);
  config.domain = text(256);
  config.port = static_cast<std::uint16_t>(number(2));
  config.width = static_cast<std::uint16_t>(number(2));
  config.height = static_cast<std::uint16_t>(number(2));
  config.color_depth = static_cast<std::uint16_t>(number(2));
  config.security = static_cast<std::uint8_t>(number(1));
  config.certificate_policy = static_cast<std::uint8_t>(number(1));
  config.minimum_tls = static_cast<std::uint8_t>(number(1));
  const auto reserved = number(1);
  config.connect_ms = static_cast<std::uint32_t>(number(4));
  config.tcp_ack_ms = static_cast<std::uint32_t>(number(4));
  if (schema >= 2) {
    config.h264_fps = static_cast<std::uint8_t>(number(1));
    config.jpeg_fps = static_cast<std::uint8_t>(number(1));
    config.jpeg_quality = static_cast<std::uint8_t>(number(1));
    const auto media_reserved = number(1);
    config.target_bitrate = static_cast<std::uint32_t>(number(4));
    config.max_bitrate = static_cast<std::uint32_t>(number(4));
    if (media_reserved || config.h264_fps < 1 || config.h264_fps > 30 || config.jpeg_fps < 1 ||
        config.jpeg_fps > 20 || config.jpeg_quality < 1 || config.jpeg_quality > 100 ||
        config.target_bitrate < 100000 || config.target_bitrate > 20000000 ||
        config.max_bitrate < config.target_bitrate || config.max_bitrate > 20000000)
      throw ProtocolError();
  }
  if (schema >= 3) {
    const auto flags = number(4);
    if (flags > (schema == 3    ? 1U
                 : schema == 4  ? 3U
                 : schema == 5  ? 7U
                 : schema == 6  ? 15U
                 : schema == 7  ? 31U
                 : schema == 8  ? 63U
                 : schema == 9  ? 127U
                 : schema < 13  ? 511U
                 : schema == 13 ? 1023U
                                : 2047U) ||
        (flags & 12U) == 12U || (flags & 48U) == 48U)
      throw ProtocolError();
    config.dynamic_resolution = (flags & 1U) != 0;
    config.touch = (flags & 2U) != 0;
    config.pcm_output = (flags & 4U) != 0;
    config.opus_output = (flags & 8U) != 0;
    config.pcm_input = (flags & 16U) != 0;
    config.opus_input = (flags & 32U) != 0;
    config.audio_buffer_200 = (flags & 64U) != 0;
    config.clipboard_to_server = (flags & 128U) != 0;
    config.clipboard_from_server = (flags & 256U) != 0;
    config.clipboard_html = (flags & 512U) != 0;
    config.clipboard_image = (flags & 1024U) != 0;
    if (schema == 14 && !config.clipboard_image)
      throw ProtocolError();
    if ((config.clipboard_html || config.clipboard_image) && !config.clipboard_to_server &&
        !config.clipboard_from_server)
      throw ProtocolError();
    if (config.audio_buffer_200 && !(config.pcm_output || config.opus_output))
      throw ProtocolError();
  }
  if (schema >= 10) {
    config.clipboard_maximum = static_cast<std::uint32_t>(number(4));
    if (config.clipboard_to_server || config.clipboard_from_server) {
      if (!config.clipboard_maximum || config.clipboard_maximum > 16 * 1024 * 1024)
        throw ProtocolError();
    } else if (config.clipboard_maximum)
      throw ProtocolError();
  }
  if (schema >= 11) {
    const auto mask = number(1), values = number(1);
    if (mask > 63U || (values & ~mask) != 0)
      throw ProtocolError();
    config.performance_mask = static_cast<std::uint8_t>(mask);
    config.performance_values = static_cast<std::uint8_t>(values);
  }
  if (schema >= 12) {
    config.ip_mask = static_cast<std::uint8_t>(number(1));
    config.prefer_ipv6 = static_cast<std::uint8_t>(number(1));
    config.force_ip_version = static_cast<std::uint8_t>(number(1));
    if (!valid_ip_settings(config.ip_mask, config.prefer_ipv6, config.force_ip_version))
      throw ProtocolError();
  }
  if (schema >= 15) {
    const auto count = number(2);
    if ((schema == 15 && !count) || count > files::maximum_drives) throw ProtocolError();
    config.drives.reserve(static_cast<std::size_t>(count));
    std::vector<std::string> keys;
    keys.reserve(static_cast<std::size_t>(count));
    for (std::uint64_t i = 0; i < count; ++i) {
      ManagedDrive drive;
      drive.name = text(files::maximum_drive_name);
      drive.subdir = text(files::maximum_drive_subdir);
      const auto policy = number(1), padding = number(1);
      if (policy > 1 || padding || !files::valid_drive_name(drive.name) || !files::valid_drive_subdir(drive.subdir)) throw ProtocolError();
      auto key = files::drive_dos_key(drive.name);
      if (std::find(keys.begin(), keys.end(), key) != keys.end()) throw ProtocolError();
      keys.push_back(std::move(key));drive.read_only = policy != 0;
      config.drives.push_back(std::move(drive));
    }
  }
  if (schema >= 16) {
    const auto ports = [&](HostPort &port, bool serial) {
      port.name = text(maximum_port_name_bytes);
      port.path = text(maximum_port_path_bytes);
      if (port.name.empty() || port.name.front() == ' ' || port.name.back() == ' ' ||
          !std::all_of(port.name.begin(), port.name.end(), [](char c) {
            return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
                   (c >= '0' && c <= '9') || c == '_' || c == '-' || c == ' ';
          }) ||
          port.path.empty())
        throw ProtocolError();
      if (serial) {
        port.driver = text(16);
        if (!port.driver.empty() && port.driver != "Serial" &&
            port.driver != "SerCx" && port.driver != "SerCx2")
          throw ProtocolError();
        const auto permissive = number(1), padding = number(1);
        if (permissive > 1 || padding) throw ProtocolError();
        port.permissive = permissive != 0;
      } else {
        const auto padding = number(2);
        if (padding) throw ProtocolError();
      }
    };
    std::vector<std::string> serial_keys, parallel_keys;
    const auto serial_count = number(2);
    if (serial_count > maximum_ports) throw ProtocolError();
    config.serial.reserve(static_cast<std::size_t>(serial_count));
    for (std::uint64_t i = 0; i < serial_count; ++i) {
      HostPort port;
      ports(port, true);
      auto key = port.name;
      std::transform(key.begin(), key.end(), key.begin(),
                     [](unsigned char c) { return c >= 'a' && c <= 'z' ? static_cast<char>(c - 'a' + 'A') : static_cast<char>(c); });
      if (std::find(serial_keys.begin(), serial_keys.end(), key) != serial_keys.end()) throw ProtocolError();
      serial_keys.push_back(std::move(key));
      config.serial.push_back(std::move(port));
    }
    const auto parallel_count = number(2);
    if (parallel_count > maximum_ports) throw ProtocolError();
    config.parallel.reserve(static_cast<std::size_t>(parallel_count));
    for (std::uint64_t i = 0; i < parallel_count; ++i) {
      HostPort port;
      ports(port, false);
      auto key = port.name;
      std::transform(key.begin(), key.end(), key.begin(),
                     [](unsigned char c) { return c >= 'a' && c <= 'z' ? static_cast<char>(c - 'a' + 'A') : static_cast<char>(c); });
      if (std::find(parallel_keys.begin(), parallel_keys.end(), key) != parallel_keys.end()) throw ProtocolError();
      parallel_keys.push_back(std::move(key));
      config.parallel.push_back(std::move(port));
    }
    if (schema == 16 && config.serial.empty() && config.parallel.empty()) throw ProtocolError();
  }
  if (schema >= 17) {
    config.proxy_type = static_cast<std::uint8_t>(number(1));
    const auto proxy_auth = number(1);
    config.proxy_port = static_cast<std::uint16_t>(number(2));
    config.proxy_host = text(253);
    if (schema >= 19 && config.proxy_type == 0) {
      if (proxy_auth != 0 || config.proxy_port != 0 || !config.proxy_host.empty())
        throw ProtocolError();
    } else {
      if ((config.proxy_type != 1 && config.proxy_type != 2) ||
          (schema == 17 && proxy_auth != 0) || (schema == 18 && proxy_auth != 1) || proxy_auth > 1 ||
          !config.proxy_port || !valid_proxy_host(config.proxy_host) || !valid_proxy_host(config.host))
        throw ProtocolError();
      config.proxy_auth = proxy_auth != 0;
    }
  }
  if (schema >= 19) {
    config.tls_security_level = static_cast<std::uint8_t>(number(1));
    if (config.tls_security_level > 5) throw ProtocolError();
    config.server_name = text(253);
    if (!config.server_name.empty() && !valid_proxy_host(config.server_name)) throw ProtocolError();
  }
  if (schema >= 20) {
    config.free_rdp_log_configured = true;
    config.free_rdp_log_level = static_cast<std::uint8_t>(number(1));
    if (config.free_rdp_log_level > 6) throw ProtocolError();
    const auto filter_count = number(2);
    if (filter_count > 16) throw ProtocolError();
    config.free_rdp_log_filters.reserve(static_cast<std::size_t>(filter_count));
    for (std::uint64_t i = 0; i < filter_count; ++i) {
      auto filter = text(256);
      if (!valid_free_rdp_log_filter(filter)) throw ProtocolError();
      config.free_rdp_log_filters.push_back(std::move(filter));
    }
  }
  if (offset != bytes.size() || config.host.empty() ||
      std::any_of(config.host.begin(), config.host.end(),
                  [](unsigned char c) { return c <= 32; }) ||
      config.port == 0 || config.width == 0 || config.width > 7680 || config.height == 0 ||
      config.height > 4320 ||
      (config.color_depth != 16 && config.color_depth != 24 && config.color_depth != 32) ||
      config.security > 2 || config.certificate_policy > 1 ||
      (config.minimum_tls != 2 && config.minimum_tls != 3) || reserved != 0 ||
      config.connect_ms < 100 || config.connect_ms > 120000 || config.tcp_ack_ms < 100 ||
      config.tcp_ack_ms > 120000)
    throw ProtocolError();
  return config;
}
void validate_secret(::bridge::compat::span<const std::uint8_t> bytes) {
  if (bytes.size() > 4096 || !utf8(bytes))
    throw ProtocolError();
}
void wipe(::bridge::compat::span<std::uint8_t> bytes) noexcept {
  volatile std::uint8_t *output = bytes.data();
  for (std::size_t i = 0; i < bytes.size(); ++i)
    output[i] = 0;
}
} // namespace bridge::ipc
