#pragma once
#include "../compat/span.hpp"
#include <array>
#include <cstdint>
#include <string_view>

namespace bridge::printers::ipp {
// RFC 8010/8011, the bounded local CUPS job profile. No document data in replies.
inline constexpr std::size_t maximum_request = 4096, maximum_response = 16384;
inline constexpr std::uint16_t create_job = 5, send_document = 6, cancel_job = 8, get_job = 9;
inline constexpr std::uint16_t not_found = 0x0406;
struct Packet {
  std::array<std::uint8_t, maximum_request> data{};
  std::size_t size = 0;
  compat::span<const std::uint8_t> bytes() const noexcept { return {data.data(), size}; }
};
class Request {
  Packet packet_;
  bool valid_ = true, ended_ = false;
  std::size_t attributes_ = 0;
  void field(std::uint8_t tag, std::string_view name, compat::span<const std::uint8_t> value);
public:
  Request(std::uint16_t operation, std::uint32_t id);
  void text(std::uint8_t tag, std::string_view name, std::string_view value);
  void integer(std::string_view name, std::uint32_t value);
  void boolean(std::string_view name, bool value);
  Packet finish();
};
template<std::size_t N> struct Text {
  std::array<char, N + 1> data{};
  std::size_t size = 0;
  std::string_view view() const noexcept { return {data.data(), size}; }
};
struct Reply {
  std::uint16_t status = 0;
  std::uint32_t job = 0, state = 0;
  bool has_job = false, has_state = false, has_name = false, has_uuid = false, has_printer = false;
  Text<128> name, uuid;
  Text<1024> printer_uri;
};
bool parse(compat::span<const std::uint8_t>, std::uint32_t expected_id, Reply &) noexcept;
bool success(std::uint16_t status) noexcept;
bool rejected(std::uint16_t status) noexcept;
bool valid_uuid(std::string_view value) noexcept;
} // namespace bridge::printers::ipp
