#include "host_ports.hpp"
#ifdef _WIN32
#include "windows_serial.hpp"
#else
#include "linux_device.hpp"
#include "linux_parallel.hpp"
#endif
#include <utility>

namespace bridge::ports {
namespace {
bool valid_port_alias(std::string_view alias) noexcept {
  if (alias.empty() || alias.size() > 7 || alias.front() == ' ' || alias.back() == ' ')
    return false;
  for (const char c : alias)
    if (!((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
          c == '_' || c == '-' || c == ' '))
      return false;
  return true;
}
char folded(char c) noexcept { return c >= 'a' && c <= 'z' ? static_cast<char>(c - 'a' + 'A') : c; }
// Mirrors the provider's NUL-terminated seven-byte PreferredDosName comparison.
bool same_dos_name(std::string_view left, std::string_view right) noexcept {
  const auto common = (left.size() < right.size() ? left.size() : right.size());
  const auto limit = common < 7 ? common : 7;
  for (std::size_t i = 0; i < limit; ++i)
    if (folded(left[i]) != folded(right[i])) return false;
  if (left.size() == right.size()) return true;
  // A short name differs from a longer one at its NUL position. Two names of at
  // least seven bytes are equal for PreferredDosName even if later bytes differ.
  return left.size() >= 7 && right.size() >= 7;
}
} // namespace

HostPortPlan plan_host_ports(compat::span<const HostPortRequest> requests,
                             compat::span<const std::string> drive_aliases) noexcept {
  HostPortPlan result;
  if (requests.empty() || requests.size() > 32 || drive_aliases.size() > 32 ||
      requests.size() + drive_aliases.size() > 48) {
    result.failure = HostPortPlanFailure::invalid_count;
    return result;
  }
  try {
    std::size_t serial_count = 0, parallel_count = 0;
    for (const auto &request : requests) {
      if (request.kind != rdpdr::Kind::serial && request.kind != rdpdr::Kind::parallel) {
        result.failure = HostPortPlanFailure::unsupported_option;
        return result;
      }
      const bool parallel = request.kind == rdpdr::Kind::parallel;
      if ((parallel ? ++parallel_count : ++serial_count) > 16) {
        result.failure = HostPortPlanFailure::invalid_count;
        return result;
      }
    }
    for (std::size_t i = 0; i < requests.size(); ++i) {
      const auto &request = requests[i];
      const bool parallel = request.kind == rdpdr::Kind::parallel;
      if (!valid_port_alias(request.alias)) {
        result.failure = HostPortPlanFailure::invalid_alias;
        return result;
      }
      if (!request.driver.empty() || request.permissive) {
        result.failure = HostPortPlanFailure::unsupported_option;
        return result;
      }
      for (std::size_t j = 0; j < i; ++j) {
        if (same_dos_name(request.alias, requests[j].alias)) {
          result.failure = HostPortPlanFailure::duplicate_alias;
          return result;
        }
#ifdef _WIN32
        const bool duplicate = com_number(request.path) == com_number(requests[j].path);
#else
        const bool duplicate = request.path == requests[j].path;
#endif
        if (duplicate) {
          result.failure = HostPortPlanFailure::duplicate_device;
          return result;
        }
      }
#ifdef _WIN32
      if (parallel) {
        result.failure = HostPortPlanFailure::unsupported_option;
        return result;
      }
      if (!com_number(request.path)) {
#else
      if (parallel ? !valid_parallel_path(request.path) : !valid_linux_serial_path(request.path)) {
#endif
        result.failure = HostPortPlanFailure::admission;
        return result;
      }
      for (const auto &drive : drive_aliases)
        if (same_dos_name(request.alias, drive)) {
          result.failure = HostPortPlanFailure::drive_collision;
          return result;
        }
    }
#ifdef __linux__
    const auto deadline = parallel_count ? parallel_deadline() : nullptr;
#endif
    result.ports.reserve(requests.size());
    for (const auto &request : requests) {
#ifdef _WIN32
      auto backend = admit_windows_serial(request.path);
#else
      std::unique_ptr<Backend> backend;
      if (request.kind == rdpdr::Kind::parallel)
        backend = admit_linux_parallel(request.path, deadline);
      else
        backend = admit_linux_serial(request.path).serial;
#endif
      if (!backend) {
        result.ports.clear();
        result.failure = HostPortPlanFailure::admission;
        return result;
      }
      result.ports.push_back({std::string(request.alias), request.kind, std::move(backend)});
    }
  } catch (...) {
    result.ports.clear();
    result.failure = HostPortPlanFailure::allocation;
  }
  return result;
}
} // namespace bridge::ports
