#include "host_printers.hpp"
#include "../clipboard/text.hpp"

namespace bridge::ipc::printers {
namespace {
using Bytes = ::bridge::compat::span<const std::uint8_t>;
bool whitespace(std::uint32_t cp) noexcept {
  // ECMAScript trim's non-control whitespace; controls are refused separately.
  return cp == 0x20 || cp == 0xa0 || cp == 0x1680 ||
      (cp >= 0x2000 && cp <= 0x200a) || cp == 0x2028 || cp == 0x2029 ||
      cp == 0x202f || cp == 0x205f || cp == 0x3000 || cp == 0xfeff;
}
bool text(std::string_view value, bool driver) noexcept {
  const Bytes bytes(reinterpret_cast<const std::uint8_t *>(value.data()), value.size());
  if (bytes.empty() || bytes.size() > 255 || !::bridge::clipboard::valid_clipboard_utf8(bytes)) return false;
  bool meaningful = false;
  for (std::size_t i = 0; i < bytes.size();) {
    const auto first = bytes[i++];
    std::uint32_t cp = first;
    if (first >= 128) {
      const unsigned count = first < 0xe0 ? 2U : first < 0xf0 ? 3U : 4U;
      cp = first & ((1U << (7U - count)) - 1U);
      for (unsigned j = 1; j < count; ++j) cp = (cp << 6U) | (bytes[i++] & 0x3fU);
    }
    if (cp < 32 || (cp >= 127 && cp <= 159) || (driver && cp == ':')) return false;
    meaningful = meaningful || !whitespace(cp);
  }
  return meaningful;
}
bool alias(std::string_view value) noexcept {
  if (value.empty() || value.size() > 64 || value.front() == ' ' || value.back() == ' ') return false;
  for (const auto ch : value)
    if (!((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
          (ch >= '0' && ch <= '9') || ch == '_' || ch == '-' || ch == ' ')) return false;
  return true;
}
bool equal_alias(std::string_view left, std::string_view right) noexcept {
  if (left.size() != right.size()) return false;
  const auto fold = [](char ch) { return ch >= 'a' && ch <= 'z' ? ch - 'a' + 'A' : int(ch); };
  for (std::size_t i = 0; i < left.size(); ++i) if (fold(left[i]) != fold(right[i])) return false;
  return true;
}
void limits(const Selection &value) {
  if (!value.count || value.count > maximum_devices || !value.max_active_jobs ||
      value.max_active_jobs > maximum_devices || !value.max_job_bytes ||
      value.max_job_bytes > maximum_job_bytes || !value.max_total_bytes ||
      value.max_total_bytes > maximum_total_bytes || value.max_job_bytes > value.max_total_bytes)
    throw ProtocolError();
}
std::size_t admitted_size(const Selection &value) {
  limits(value);
  std::size_t size = 24, defaults = 0;
  for (std::size_t i = 0; i < value.count; ++i) {
    const auto &printer = value.printers[i];
    const auto name = printer.name.view(), queue = printer.queue.view(), driver = printer.driver.view();
    if (!alias(name) || !text(queue, false) || !text(driver, true) ||
        (printer.is_default && ++defaults > 1)) throw ProtocolError();
    for (std::size_t j = 0; j < i; ++j)
      if (equal_alias(name, value.printers[j].name.view())) throw ProtocolError();
    const auto needed = 8 + name.size() + queue.size() + driver.size();
    if (needed > maximum_bytes - size) throw ProtocolError();
    size += needed;
  }
  return size;
}
std::uint16_t word(Bytes bytes, std::size_t at) {
  return static_cast<std::uint16_t>(read_be(bytes.subspan(at, 2)));
}
} // namespace
void validate(const Selection &value) { (void)admitted_size(value); }
Selection decode_selection(Bytes bytes) {
  if (bytes.size() < 35 || bytes.size() > maximum_bytes || word(bytes, 0) != 1 || word(bytes, 6))
    throw ProtocolError();
  Selection value{};
  value.count = word(bytes, 2);value.max_active_jobs = word(bytes, 4);
  value.max_job_bytes = read_be(bytes.subspan(8, 8));value.max_total_bytes = read_be(bytes.subspan(16, 8));
  limits(value);
  std::size_t offset = 24;
  for (std::size_t i = 0; i < value.count; ++i) {
    if (bytes.size() - offset < 8) throw ProtocolError();
    const auto name = word(bytes, offset), queue = word(bytes, offset + 2),
               driver = word(bytes, offset + 4), flags = word(bytes, offset + 6);
    if (!name || name > 64 || !queue || queue > 255 || !driver || driver > 255 || flags > 1 ||
        std::size_t(name) + queue + driver > bytes.size() - offset - 8) throw ProtocolError();
    offset += 8;
    auto &printer = value.printers[i];
    const auto part = [&](std::size_t size) {
      const std::string_view text(reinterpret_cast<const char *>(bytes.data() + offset), size);
      offset += size;return text;
    };
    printer.name.assign(part(name));printer.queue.assign(part(queue));printer.driver.assign(part(driver));
    printer.is_default = flags == 1;
  }
  if (offset != bytes.size()) throw ProtocolError();
  validate(value);return value;
}
std::vector<std::uint8_t> encode_selection(const Selection &value) {
  const auto size = admitted_size(value);
  std::vector<std::uint8_t> bytes;bytes.reserve(size);
  append_be(bytes, 1, 2);append_be(bytes, value.count, 2);append_be(bytes, value.max_active_jobs, 2);
  append_be(bytes, 0, 2);append_be(bytes, value.max_job_bytes, 8);append_be(bytes, value.max_total_bytes, 8);
  for (std::size_t i = 0; i < value.count; ++i) {
    const auto &printer = value.printers[i];
    append_be(bytes, printer.name.size, 2);append_be(bytes, printer.queue.size, 2);
    append_be(bytes, printer.driver.size, 2);append_be(bytes, printer.is_default ? 1 : 0, 2);
    for (const auto field : {printer.name.view(), printer.queue.view(), printer.driver.view()})
      for (const auto ch : field) bytes.push_back(static_cast<std::uint8_t>(ch));
  }
  return bytes;
}
void validate(const ResourceSnapshot &value) {
  if (!value.sequence) {
    if (value.charged_bytes || value.active_jobs || value.uncertain_jobs || value.backend_retained ||
        value.backend_uncertain || value.helper_pid || value.resource_error ||
        value.helper_working_set_bytes || value.helper_cpu_micros || value.supported ||
        value.sample_valid || value.started || value.retired || value.joined || value.forced)
      throw ProtocolError();
    return;
  }
  if (value.active_jobs > maximum_devices || value.uncertain_jobs > value.active_jobs ||
      value.backend_retained > maximum_devices || value.backend_uncertain > value.backend_retained ||
      value.charged_bytes > maximum_total_bytes || value.helper_working_set_bytes > maximum_exact_counter ||
      value.helper_cpu_micros > maximum_exact_counter || (!value.supported &&
       (value.backend_retained || value.backend_uncertain || value.helper_pid || value.resource_error ||
        value.helper_working_set_bytes || value.helper_cpu_micros || value.sample_valid || value.started ||
        value.retired || value.joined || value.forced)) ||
      (value.sample_valid && (!value.supported || value.resource_error)) ||
      (value.supported && !value.sample_valid && !value.resource_error))
    throw ProtocolError();
}
ResourceSnapshot decode_resource_snapshot(Bytes bytes) {
  if (bytes.size() != resource_snapshot_bytes || read_be(bytes.subspan(50, 2))) throw ProtocolError();
  ResourceSnapshot value;
  value.sequence = read_be(bytes.subspan(0, 8));
  value.active_jobs = word(bytes, 8);value.uncertain_jobs = word(bytes, 10);
  value.backend_retained = word(bytes, 12);value.backend_uncertain = word(bytes, 14);
  value.charged_bytes = read_be(bytes.subspan(16, 8));
  value.helper_pid = static_cast<std::uint32_t>(read_be(bytes.subspan(24, 4)));
  value.resource_error = static_cast<std::uint32_t>(read_be(bytes.subspan(28, 4)));
  value.helper_working_set_bytes = read_be(bytes.subspan(32, 8));
  value.helper_cpu_micros = read_be(bytes.subspan(40, 8));
  const auto flags = word(bytes, 48);
  if (flags & ~63U) throw ProtocolError();
  value.supported = (flags & 1U) != 0;value.sample_valid = (flags & 2U) != 0;
  value.started = (flags & 4U) != 0;value.retired = (flags & 8U) != 0;
  value.joined = (flags & 16U) != 0;value.forced = (flags & 32U) != 0;
  validate(value);return value;
}
std::array<std::uint8_t, resource_snapshot_bytes> encode_resource_snapshot(const ResourceSnapshot &value) {
  validate(value);
  std::array<std::uint8_t, resource_snapshot_bytes> bytes{};
  const auto put = [&bytes](std::size_t offset, std::uint64_t number, std::size_t count) {
    for (std::size_t i = 0; i < count; ++i)
      bytes[offset + i] = static_cast<std::uint8_t>(number >> ((count - i - 1) * 8));
  };
  std::uint16_t flags = static_cast<std::uint16_t>((value.supported ? 1U : 0U) |
      (value.sample_valid ? 2U : 0U) | (value.started ? 4U : 0U) | (value.retired ? 8U : 0U) |
      (value.joined ? 16U : 0U) | (value.forced ? 32U : 0U));
  put(0, value.sequence, 8);put(8, value.active_jobs, 2);put(10, value.uncertain_jobs, 2);
  put(12, value.backend_retained, 2);put(14, value.backend_uncertain, 2);
  put(16, value.charged_bytes, 8);put(24, value.helper_pid, 4);put(28, value.resource_error, 4);
  put(32, value.helper_working_set_bytes, 8);put(40, value.helper_cpu_micros, 8);put(48, flags, 2);
  return bytes;
}
} // namespace bridge::ipc::printers
