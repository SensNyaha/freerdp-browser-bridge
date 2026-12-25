#include "host_printers.hpp"
#include <catch2/catch_test_macros.hpp>
#include <fstream>
#include <memory>
#include <string>

namespace {
namespace wire = bridge::ipc::printers;
using bridge::ipc::ProtocolError;
std::vector<std::uint8_t> golden() {
  std::ifstream input(BRIDGE_HOST_PRINTER_VECTOR_FILE);
  std::array<char, 256> line{};
  input.getline(line.data(), static_cast<std::streamsize>(line.size()));
  REQUIRE(input.good());
  std::string_view hex(line.data());
  if (!hex.empty() && hex.back() == '\r') hex.remove_suffix(1);
  REQUIRE(hex.size() == 104);
  const auto digit = [](char ch) -> std::uint8_t {
    if (ch >= '0' && ch <= '9') return static_cast<std::uint8_t>(ch - '0');
    if (ch >= 'a' && ch <= 'f') return static_cast<std::uint8_t>(ch - 'a' + 10);
    throw std::runtime_error("Invalid owned printer vector");
  };
  std::vector<std::uint8_t> bytes;
  for (std::size_t i = 0; i < hex.size(); i += 2)
    bytes.push_back(static_cast<std::uint8_t>((digit(hex[i]) << 4U) | digit(hex[i + 1])));
  return bytes;
}
std::vector<std::uint8_t> resource_golden() {
  std::ifstream input(BRIDGE_HOST_PRINTER_RESOURCE_VECTOR_FILE);
  std::array<char, 256> line{};
  input.getline(line.data(), static_cast<std::streamsize>(line.size()));
  REQUIRE(input.good());
  std::string_view hex(line.data());
  if (!hex.empty() && hex.back() == '\r') hex.remove_suffix(1);
  REQUIRE(hex.size() == wire::resource_snapshot_bytes * 2);
  const auto digit = [](char ch) -> std::uint8_t {
    if (ch >= '0' && ch <= '9') return static_cast<std::uint8_t>(ch - '0');
    if (ch >= 'a' && ch <= 'f') return static_cast<std::uint8_t>(ch - 'a' + 10);
    throw std::runtime_error("Invalid host printer resource vector");
  };
  std::vector<std::uint8_t> bytes;
  for (std::size_t i = 0; i < hex.size(); i += 2)
    bytes.push_back(static_cast<std::uint8_t>((digit(hex[i]) << 4U) | digit(hex[i + 1])));
  return bytes;
}
wire::Selection selection() {
  wire::Selection result{};
  result.count = 1;result.max_active_jobs = 2;
  result.max_job_bytes = 65536;result.max_total_bytes = 4294967296ULL;
  auto &printer = result.printers[0];
  printer.name.assign("Office");printer.queue.assign("Owned Q");printer.driver.assign("Generic");
  printer.is_default = true;return result;
}
std::unique_ptr<wire::Selection> owned_selection() {
  return std::make_unique<wire::Selection>(selection());
}
} // namespace
TEST_CASE("Host printer selection shares the TypeScript vector and owns decoded text", "[host-printer-wire]") {
  auto bytes = golden();
  REQUIRE(wire::encode_selection(selection()) == bytes);
  const auto decoded = wire::decode_selection(bytes);
  std::fill(bytes.begin(), bytes.end(), std::uint8_t{0});
  REQUIRE(decoded.printers[0].name.view() == "Office");
  REQUIRE(decoded.printers[0].queue.view() == "Owned Q");
  REQUIRE(decoded.printers[0].driver.view() == "Generic");
  REQUIRE(decoded.printers[0].is_default);
  REQUIRE(decoded.max_total_bytes == 4294967296ULL);
}
TEST_CASE("Host printer resource snapshot shares a fixed TypeScript vector", "[host-printer-wire]") {
  const auto bytes = resource_golden();
  const auto value = wire::decode_resource_snapshot(bytes);
  REQUIRE(value.sequence == 2);
  REQUIRE(value.active_jobs == 1);
  REQUIRE(value.uncertain_jobs == 1);
  REQUIRE(value.backend_retained == 2);
  REQUIRE(value.backend_uncertain == 1);
  REQUIRE(value.charged_bytes == 123456);
  REQUIRE(value.helper_pid == 4242);
  REQUIRE(value.resource_error == 0);
  REQUIRE(value.helper_working_set_bytes == 65536);
  REQUIRE(value.helper_cpu_micros == 123456);
  REQUIRE(value.supported);
  REQUIRE(value.sample_valid);
  REQUIRE(value.started);
  const auto encoded = wire::encode_resource_snapshot(value);
  REQUIRE(std::equal(encoded.begin(), encoded.end(), bytes.begin(), bytes.end()));
}
TEST_CASE("Host printer resource snapshot rejects malformed size flags and counters", "[host-printer-wire]") {
  const auto original = resource_golden();
  for (std::size_t size = 0; size < original.size(); ++size)
    REQUIRE_THROWS_AS(wire::decode_resource_snapshot(bridge::compat::span<const std::uint8_t>(original).first(size)), ProtocolError);
  auto invalid = original;invalid.push_back(0);
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  for (const auto& [offset, value] : {std::pair<std::size_t, std::uint8_t>{48, 0x40}, {50, 1}}) {
    invalid = original;invalid[offset] = value;
    REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  }
  invalid = original;std::fill(invalid.begin(), invalid.begin() + 8, 0);invalid[8] = 1;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  invalid = original;invalid[12] = 0;invalid[13] = 0;invalid[48] = 0;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  invalid = original;invalid[48] = 1;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  invalid = original;invalid[28] = 1;invalid[48] = 3;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  invalid = original;invalid[16] = 0;invalid[17] = 0;invalid[18] = 0;invalid[19] = 1;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
  invalid = original;invalid[32] = 0x20;
  REQUIRE_THROWS_AS(wire::decode_resource_snapshot(invalid), ProtocolError);
}
TEST_CASE("Host printer selection refuses every truncation and trailing or oversized input", "[host-printer-wire]") {
  auto bytes = golden();
  for (std::size_t size = 0; size < bytes.size(); ++size)
    REQUIRE_THROWS_AS(wire::decode_selection(bridge::compat::span<const std::uint8_t>(bytes).first(size)), ProtocolError);
  bytes.push_back(0);
  REQUIRE_THROWS_AS(wire::decode_selection(bytes), ProtocolError);
  REQUIRE_THROWS_AS(wire::decode_selection(std::vector<std::uint8_t>(wire::maximum_bytes + 1)), ProtocolError);
}
TEST_CASE("Host printer selection rejects counts reserved fields quota limits and invalid metadata", "[host-printer-wire]") {
  const auto original = golden();
  const std::array<std::pair<std::size_t, std::uint8_t>, 20> changes{{
    {1,2},{3,0},{3,17},{5,0},{5,17},{7,1},{8,1},{16,1},{25,0},{24,1},
    {27,0},{26,1},{29,0},{28,1},{30,1},{31,2},{32,0},{32,255},{12,0x80},{20,2}}};
  for (const auto &[offset, byte] : changes) {
    auto bytes = original;bytes[offset] = byte;
    REQUIRE_THROWS_AS(wire::decode_selection(bytes), ProtocolError);
  }
  auto invalid = owned_selection();invalid->max_total_bytes = invalid->max_job_bytes - 1;
  REQUIRE_THROWS_AS(wire::encode_selection(*invalid), ProtocolError);
  invalid = owned_selection();invalid->max_active_jobs = 17;
  REQUIRE_THROWS_AS(wire::encode_selection(*invalid), ProtocolError);
  invalid = owned_selection();invalid->printers[0].queue.size = 256;
  REQUIRE_THROWS_AS(wire::encode_selection(*invalid), ProtocolError);
}
TEST_CASE("Host printer selection bounds metadata and preserves valid UTF-8", "[host-printer-wire]") {
  auto value = owned_selection();
  value->printers[0].queue.assign("Owned \xe6\x97\xa5\xe6\x9c\xac\xe8\xaa\x9e\xf0\x9f\x98\x80");
  const auto decoded = wire::decode_selection(wire::encode_selection(*value));
  REQUIRE(decoded.printers[0].queue.view() == value->printers[0].queue.view());
  for (const auto invalid : {std::string_view(" "), std::string_view("\xc2\xa0"),
       std::string_view("\xe3\x80\x80"), std::string_view("\xed\xa0\x80"),
       std::string_view("\xc0\xaf"), std::string_view("x\xc2\x85"), std::string_view("bad\0", 4)}) {
    value = owned_selection();value->printers[0].queue.assign(invalid);
    REQUIRE_THROWS_AS(wire::encode_selection(*value), ProtocolError);
  }
  value = owned_selection();value->printers[0].driver.assign("driver:foreign");
  REQUIRE_THROWS_AS(wire::encode_selection(*value), ProtocolError);
  value = owned_selection();value->printers[0].name.assign(" Office");
  REQUIRE_THROWS_AS(wire::encode_selection(*value), ProtocolError);
}
TEST_CASE("Host printer selection admits exact field and device limits but no alias or default duplicates", "[host-printer-wire]") {
  auto value = owned_selection();value->count = 16;value->max_active_jobs = 16;
  value->max_job_bytes = wire::maximum_job_bytes;value->max_total_bytes = wire::maximum_total_bytes;
  for (std::size_t i = 0; i < value->count; ++i) {
    auto &printer = value->printers[i];
    printer.name.assign(std::string(62, 'N') + (i < 10 ? "0" : "") + std::to_string(i));
    printer.queue.assign(std::string(255, 'q'));printer.driver.assign(std::string(255, 'd'));
    printer.is_default = i == 0;
  }
  const auto encoded = wire::encode_selection(*value);
  const auto decoded = std::make_unique<wire::Selection>(wire::decode_selection(encoded));
  REQUIRE(decoded->count == 16);
  REQUIRE(wire::encode_selection(*decoded) == encoded);
  auto duplicate = std::make_unique<wire::Selection>(*value);
  duplicate->printers[1].name = duplicate->printers[0].name;
  duplicate->printers[1].name.storage[0] = 'n';
  REQUIRE_THROWS_AS(wire::encode_selection(*duplicate), ProtocolError);
  *duplicate = *value;duplicate->printers[1].is_default = true;
  REQUIRE_THROWS_AS(wire::encode_selection(*duplicate), ProtocolError);
  value->count = 17;
  REQUIRE_THROWS_AS(wire::encode_selection(*value), ProtocolError);
}

TEST_CASE("Host printer decoder independently refuses raw malformed and control metadata", "[host-printer-wire]") {
  const auto original = golden();
  const std::array<std::pair<std::size_t, std::vector<std::uint8_t>>, 9> changes{{
    {38,{0xed,0xa0,0x80}}, {38,{0xc0,0xaf}}, {38,{0xc2,0x85}},
    {38,{0xf4,0x90,0x80,0x80}}, {45,{0x3a}}, {32,{0x20}}, {37,{0x20}},
    {38,{0x20,0x20,0x20,0x20,0x20,0x20,0x20}},
    {38,{0xc2,0xa0,0xc2,0xa0,0xc2,0xa0,0x20}}}};
  for (const auto &[offset, data] : changes) {
    auto bytes = original;std::copy(data.begin(), data.end(), bytes.begin() + static_cast<std::ptrdiff_t>(offset));
    REQUIRE_THROWS_AS(wire::decode_selection(bytes), ProtocolError);
  }
  auto valid = original;
  const std::array<std::uint8_t, 7> text{0xf0,0x9f,0x98,0x80,0x61,0x62,0x63};
  std::copy(text.begin(), text.end(), valid.begin() + 38);
  REQUIRE(wire::decode_selection(valid).printers[0].queue.view() == "\xf0\x9f\x98\x80" "abc");
}
