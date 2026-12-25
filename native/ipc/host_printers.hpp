#pragma once
#include "protocol.hpp"
#include <algorithm>
#include <string_view>

namespace bridge::ipc::printers {
inline constexpr std::size_t maximum_bytes = 16384;
inline constexpr std::size_t maximum_devices = 16;
inline constexpr std::uint64_t maximum_job_bytes = 1073741824;
inline constexpr std::uint64_t maximum_total_bytes = 4294967296ULL;
inline constexpr std::size_t resource_snapshot_bytes = 52;
inline constexpr std::uint64_t maximum_exact_counter = 9007199254740991ULL;
template<std::size_t Capacity> struct Text {
  std::array<char, Capacity + 1> storage{};
  std::uint16_t size = 0;
  void assign(std::string_view value) {
    if (value.size() > Capacity) throw ProtocolError();
    storage.fill(0);
    std::copy(value.begin(), value.end(), storage.begin());
    size = static_cast<std::uint16_t>(value.size());
  }
  std::string_view view() const {
    if (size > Capacity) throw ProtocolError();
    return {storage.data(), size};
  }
};
struct Descriptor {
  Text<64> name;
  Text<255> queue, driver;
  bool is_default = false;
};
// Own fixed metadata: input packets may be wiped immediately after decoding.
// This codec enables no channel, opens no printer and allocates no decode buffers.
struct Selection {
  std::array<Descriptor, maximum_devices> printers{};
  std::uint16_t count = 0, max_active_jobs = 0;
  std::uint64_t max_job_bytes = 0, max_total_bytes = 0;
};
// Private Node/worker snapshot. It carries bounded logical/backend job counts
// plus helper resource scalars; helper PID and native error remain private IPC
// fields and are not intended for public session snapshots.
struct ResourceSnapshot {
  std::uint64_t sequence = 0, charged_bytes = 0;
  std::uint16_t active_jobs = 0, uncertain_jobs = 0;
  std::uint16_t backend_retained = 0, backend_uncertain = 0;
  std::uint32_t helper_pid = 0, resource_error = 0;
  std::uint64_t helper_working_set_bytes = 0, helper_cpu_micros = 0;
  bool supported = false, sample_valid = false;
  bool started = false, retired = false, joined = false, forced = false;
};
void validate(const Selection &);
Selection decode_selection(::bridge::compat::span<const std::uint8_t>);
std::vector<std::uint8_t> encode_selection(const Selection &);
void validate(const ResourceSnapshot &);
ResourceSnapshot decode_resource_snapshot(::bridge::compat::span<const std::uint8_t>);
std::array<std::uint8_t, resource_snapshot_bytes> encode_resource_snapshot(const ResourceSnapshot &);
} // namespace bridge::ipc::printers
