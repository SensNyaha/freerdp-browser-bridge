#include "cups_wire.hpp"
#include "../clipboard/text.hpp"
#include <algorithm>
#include <limits>
#include <stdexcept>

namespace bridge::printers::ipp {
namespace {
std::uint32_t number(compat::span<const std::uint8_t> value) noexcept {
  std::uint32_t result = 0;
  for (const auto byte : value) result = (result << 8U) | byte;
  return result;
}
bool utf8(std::string_view value) noexcept {
  return clipboard::valid_clipboard_utf8({reinterpret_cast<const std::uint8_t *>(value.data()), value.size()});
}
bool attribute_name(std::string_view value) noexcept {
  if (value.empty() || value.size() > 255) return false;
  for (const char ch : value) if (!(ch >= 'a' && ch <= 'z') && !(ch >= '0' && ch <= '9') && ch != '-') return false;
  return true;
}
template<std::size_t N> bool copy(Text<N> &out, compat::span<const std::uint8_t> value, bool language) noexcept {
  if (language) {
    if (value.size() < 4) return false;
    const auto lang = number(value.first(2));
    if (lang > 63 || lang > value.size() - 4) return false;
    const auto length = number(value.subspan(2 + lang, 2));
    if (length != value.size() - 4 - lang) return false;
    value = value.subspan(4 + lang);
  }
  if (value.empty() || value.size() > N || !clipboard::valid_clipboard_utf8(value)) return false;
  out.data.fill(0);out.size = value.size();
  for (std::size_t i = 0; i < value.size(); ++i) out.data[i] = static_cast<char>(value[i]);
  return true;
}
}
Request::Request(std::uint16_t operation, std::uint32_t id) {
  if (!id || id > 0x7fffffffU || (operation != create_job && operation != send_document && operation != cancel_job && operation != get_job))
    throw std::invalid_argument("Invalid owned IPP request");
  packet_.data[0] = 2;
  packet_.data[2] = static_cast<std::uint8_t>(operation >> 8U);packet_.data[3] = static_cast<std::uint8_t>(operation);
  for (std::size_t i = 0; i < 4; ++i) packet_.data[4 + i] = static_cast<std::uint8_t>(id >> (24U - i * 8U));
  packet_.data[8] = 1;packet_.size = 9;
  text(0x47, "attributes-charset", "utf-8");
  text(0x48, "attributes-natural-language", "en");
}
void Request::field(std::uint8_t tag, std::string_view name, compat::span<const std::uint8_t> value) {
  if (ended_ || !valid_ || ++attributes_ > 32 || (!name.empty() && !attribute_name(name)) || value.size() > 1024 ||
      name.size() > maximum_request - packet_.size || 5 + name.size() + value.size() > maximum_request - packet_.size) {
    valid_ = false;throw std::invalid_argument("Invalid owned IPP request");
  }
  auto &offset = packet_.size;
  packet_.data.at(offset++) = tag;
  packet_.data.at(offset++) = static_cast<std::uint8_t>(name.size() >> 8U);packet_.data.at(offset++) = static_cast<std::uint8_t>(name.size());
  for (const auto ch : name) packet_.data.at(offset++) = static_cast<std::uint8_t>(ch);
  packet_.data.at(offset++) = static_cast<std::uint8_t>(value.size() >> 8U);packet_.data.at(offset++) = static_cast<std::uint8_t>(value.size());
  for (const auto byte : value) packet_.data.at(offset++) = byte;
}
void Request::text(std::uint8_t tag, std::string_view name, std::string_view value) {
  if ((tag != 0x42 && tag != 0x44 && tag != 0x45 && tag != 0x47 && tag != 0x48 && tag != 0x49) || value.empty() || value.size() > 1024 || !utf8(value))
    throw std::invalid_argument("Invalid owned IPP request");
  field(tag, name, {reinterpret_cast<const std::uint8_t *>(value.data()), value.size()});
}
void Request::integer(std::string_view name, std::uint32_t value) {
  if (!value || value > 0x7fffffffU) throw std::invalid_argument("Invalid owned IPP request");
  const std::array<std::uint8_t, 4> bytes{static_cast<std::uint8_t>(value >> 24U), static_cast<std::uint8_t>(value >> 16U),
      static_cast<std::uint8_t>(value >> 8U), static_cast<std::uint8_t>(value)};
  field(0x21, name, bytes);
}
void Request::boolean(std::string_view name, bool value) {
  const std::array<std::uint8_t, 1> bytes{static_cast<std::uint8_t>(value)};field(0x22, name, bytes);
}
Packet Request::finish() {
  if (!valid_ || ended_ || packet_.size == maximum_request) throw std::invalid_argument("Invalid owned IPP request");
  ended_ = true;packet_.data[packet_.size++] = 3;return packet_;
}
bool parse(compat::span<const std::uint8_t> bytes, std::uint32_t expected_id, Reply &out) noexcept {
  out = {};
  if (bytes.size() < 9 || bytes.size() > maximum_response || !expected_id || expected_id > 0x7fffffffU ||
      bytes[0] != 2 || bytes[1] != 0 || number(bytes.subspan(4, 4)) != expected_id) return false;
  Reply result;result.status = static_cast<std::uint16_t>(number(bytes.subspan(2, 2)));
  std::uint8_t group = 0;std::string_view previous;std::size_t count = 0, offset = 8;bool charset = false;
  while (offset < bytes.size()) {
    const auto tag = bytes[offset++];
    if (tag == 3) { if (!charset || offset != bytes.size()) return false;out = result;return true; }
    if (tag < 0x10) { if (!tag) return false;group = tag;previous = {};continue; }
    if (!group || tag == 0x7f || ++count > 128 || bytes.size() - offset < 2) return false;
    const auto names = number(bytes.subspan(offset, 2));offset += 2;
    if (names > 255 || names > bytes.size() - offset) return false;
    std::string_view name;
    if (names) {
      name = {reinterpret_cast<const char *>(bytes.data() + offset), names};
      if (!attribute_name(name)) return false;
      previous = name;
    } else { if (previous.empty()) return false;name = previous; }
    offset += names;
    if (bytes.size() - offset < 2) return false;
    const auto size = number(bytes.subspan(offset, 2));offset += 2;
    if (size > 1024 || size > bytes.size() - offset) return false;
    const auto value = bytes.subspan(offset, size);offset += size;
    if (name == "attributes-charset") {
      if (charset || group != 1 || tag != 0x47 || size != 5 ||
          !std::equal(value.begin(), value.end(), reinterpret_cast<const std::uint8_t *>("utf-8"))) return false;
      charset = true;
    } else if (group == 2 && name == "job-id") {
      if (result.has_job || tag != 0x21 || size != 4) return false;
      result.job = number(value);result.has_job = true;
      if (!result.job || result.job > 0x7fffffffU) return false;
    } else if (group == 2 && name == "job-state") {
      if (result.has_state || tag != 0x23 || size != 4) return false;
      result.state = number(value);result.has_state = true;
      if (result.state < 3 || result.state > 9) return false;
    } else if (group == 2 && name == "job-name") {
      if (result.has_name || (tag != 0x42 && tag != 0x36) || !copy(result.name, value, tag == 0x36)) return false;
      result.has_name = true;
    } else if (group == 2 && name == "job-uuid") {
      if (result.has_uuid || tag != 0x45 || !copy(result.uuid, value, false) || !valid_uuid(result.uuid.view())) return false;
      result.has_uuid = true;
    } else if (group == 2 && name == "job-printer-uri") {
      if (result.has_printer || tag != 0x45 || !copy(result.printer_uri, value, false)) return false;
      result.has_printer = true;
    }
  }
  return false;
}
bool success(std::uint16_t status) noexcept { return status <= 0x00ff; }
bool rejected(std::uint16_t status) noexcept { return status >= 0x0400 && status <= 0x04ff; }
bool valid_uuid(std::string_view value) noexcept {
  if (value.size() != 45 || value.substr(0, 9) != "urn:uuid:") return false;
  for (std::size_t i = 9; i < value.size(); ++i) {
    const auto ch = value[i];
    if (i == 17 || i == 22 || i == 27 || i == 32) { if (ch != '-') return false; }
    else if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F'))) return false;
  }
  return true;
}
} // namespace bridge::printers::ipp
