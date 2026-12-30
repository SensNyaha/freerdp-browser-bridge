#pragma once
#include "../compat/span.hpp"
#include "protocol.hpp"
#include <string>
#include <string_view>

namespace bridge::ipc {
inline constexpr std::size_t maximum_configure_bytes = 16384;
inline constexpr std::size_t maximum_ports = 16;
inline constexpr std::size_t maximum_port_name_bytes = 64;
inline constexpr std::size_t maximum_port_path_bytes = 1024;
inline constexpr std::size_t maximum_host_drives = 8;
inline constexpr std::size_t maximum_host_drive_path_bytes = 1024;
struct ManagedDrive {
  std::string name, subdir;
  bool read_only = false;
};
struct HostDrive {
  std::string name, path;
  bool read_only = false;
};
struct HostPort {
  std::string name, path, driver;
  bool permissive = false;
};
constexpr bool valid_ip_settings(std::uint8_t mask, std::uint8_t prefer, std::uint8_t force) {
  return mask <= 3U && prefer <= 1U && (force == 0 || force == 4 || force == 6) &&
         ((mask & 1U) || prefer == 0) && ((mask & 2U) || force == 0);
}
struct ConnectionConfig {
  std::string host, username, domain;
  std::string proxy_host;
  std::string server_name;
  std::string gateway_host, gateway_username, gateway_domain;
  std::uint16_t proxy_port = 0;
  std::uint8_t proxy_type = 0;
  bool proxy_auth = false;
  std::uint16_t gateway_port = 0;
  std::uint8_t gateway_mode = 0;      // 0 same credentials, 1 separate, 2 access token.
  std::uint8_t gateway_transport = 0; // 0 auto, 1 HTTP, 2 RPC.
  bool gateway_enabled = false;
  std::uint8_t auth_mode = 0; // 0 standard password, 1 restricted-admin password, 2 restricted-admin NT hash.
  std::uint8_t tls_security_level = 2;
  std::uint16_t port, width, height, color_depth;
  std::uint8_t security, certificate_policy, minimum_tls;
  std::uint32_t connect_ms, tcp_ack_ms;
  std::uint8_t h264_fps = 30, jpeg_fps = 20, jpeg_quality = 80;
  std::uint32_t target_bitrate = 4000000, max_bitrate = 4000000;
  bool dynamic_resolution = false;
  bool touch = false;
  bool pcm_output = false;
  bool opus_output = false;
  bool pcm_input = false;
  bool opus_input = false;
  bool audio_buffer_200 = false;
  bool clipboard_to_server = false, clipboard_from_server = false;
  bool clipboard_html = false;
  bool clipboard_image = false;
  std::uint32_t clipboard_maximum = 0;
  std::uint8_t performance_mask = 0, performance_values = 0;
  std::uint8_t ip_mask = 0, prefer_ipv6 = 0, force_ip_version = 0;
  bool free_rdp_log_configured = false;
  std::uint8_t free_rdp_log_level = 6;
  std::vector<ManagedDrive> drives;
  std::vector<HostDrive> host_drives;
  std::vector<HostPort> serial, parallel;
  std::vector<std::string> free_rdp_log_filters;
};
bool valid_proxy_host(std::string_view host) noexcept;
struct GatewaySecretParts {
  ::bridge::compat::span<const std::uint8_t> rdp;
  ::bridge::compat::span<const std::uint8_t> extra;
};
ConnectionConfig decode_connection_config(::bridge::compat::span<const std::uint8_t> bytes);
GatewaySecretParts decode_gateway_secret(std::uint8_t mode,
                                         ::bridge::compat::span<const std::uint8_t> bytes);
bool valid_password_hash(::bridge::compat::span<const std::uint8_t> bytes) noexcept;
void validate_secret(::bridge::compat::span<const std::uint8_t> bytes);
void validate_restricted_admin_secret(std::uint8_t mode,
                                      ::bridge::compat::span<const std::uint8_t> bytes);
void wipe(::bridge::compat::span<std::uint8_t> bytes) noexcept;
} // namespace bridge::ipc
