#pragma once
#include "../compat/span.hpp"
#include "rdpdr_wire.hpp"
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace bridge::ports {
// Why a trusted configuration could not produce admitted host ports. The
// result carries no host path, so callers may map it to a stable refusal.
enum class HostPortPlanFailure : std::uint8_t {
  none = 0,
  invalid_count,
  invalid_alias,
  unsupported_option,
  duplicate_alias,
  duplicate_device,
  drive_collision,
  admission,
  allocation
};

struct HostPortRequest {
  std::string_view alias;
  std::string_view path;
  std::string_view driver;
  bool permissive = false;
  rdpdr::Kind kind = rdpdr::Kind::serial;
};

struct AdmittedHostPort {
  std::string alias;
  rdpdr::Kind kind;
  std::unique_ptr<Backend> backend;
};

struct HostPortPlan {
  std::vector<AdmittedHostPort> ports;
  HostPortPlanFailure failure = HostPortPlanFailure::none;
  explicit operator bool() const noexcept { return failure == HostPortPlanFailure::none; }
};

// Validate the full selection before opening a device. Roll back earlier
// admissions on any failure. The empty selection is handled by the worker.
HostPortPlan plan_host_ports(compat::span<const HostPortRequest> requests,
                             compat::span<const std::string> drive_aliases) noexcept;
} // namespace bridge::ports
