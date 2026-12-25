#include "cups_wire.hpp"
#include <catch2/catch_test_macros.hpp>
#include <memory>
#include <string>
#include <vector>

namespace {
namespace p = bridge::printers::ipp;
std::vector<std::uint8_t> reply() {
  p::Request source(p::create_job, 1);
  auto bytes = source.finish();bytes.data[2] = bytes.data[3] = 0;
  return {bytes.data.begin(), bytes.data.begin() + static_cast<std::ptrdiff_t>(bytes.size)};
}
void field(std::vector<std::uint8_t> &bytes, std::uint8_t tag, std::string_view name, std::string_view value) {
  bytes.pop_back();bytes.push_back(tag);bytes.push_back(static_cast<std::uint8_t>(name.size() >> 8U));
  bytes.push_back(static_cast<std::uint8_t>(name.size()));
  bytes.insert(bytes.end(), name.begin(), name.end());bytes.push_back(static_cast<std::uint8_t>(value.size() >> 8U));
  bytes.push_back(static_cast<std::uint8_t>(value.size()));bytes.insert(bytes.end(), value.begin(), value.end());bytes.push_back(3);
}
void group(std::vector<std::uint8_t> &bytes) { bytes.back() = 2;bytes.push_back(3); }
}
TEST_CASE("Bounded IPP encoder preserves operation ID typed fields and continuation", "[cups-wire]") {
  p::Request request(p::get_job, 42);
  request.text(0x45, "printer-uri", "ipp://localhost/printers/Owned");request.integer("job-id", 41);
  request.text(0x44, "requested-attributes", "job-id");request.text(0x44, "", "job-state");
  request.boolean("last-document", true);const auto bytes = request.finish();
  REQUIRE(bytes.size < p::maximum_request);REQUIRE(bytes.data[0] == 2);REQUIRE(bytes.data[3] == 9);
  REQUIRE(bytes.data[7] == 42);REQUIRE(bytes.data[bytes.size - 1] == 3);
  REQUIRE_THROWS(request.finish());REQUIRE_THROWS(request.integer("job-id", 42));
  REQUIRE_THROWS(p::Request(p::create_job, 0));REQUIRE_THROWS(p::Request(p::create_job, 0x80000000U));
}
TEST_CASE("Bounded IPP encoder rejects field count capacity Unicode and invalid selectors", "[cups-wire]") {
  auto request = std::make_unique<p::Request>(p::create_job, 1);
  REQUIRE_THROWS(request->text(0x45, "bad name", "x"));
  auto unicode = std::make_unique<p::Request>(p::create_job, 1);
  REQUIRE_THROWS(unicode->text(0x42, "job-name", std::string_view("x\0y", 3)));
  REQUIRE_THROWS(unicode->text(0x42, "job-name", "\xed\xa0\x80"));
  auto large = std::make_unique<p::Request>(p::create_job, 1);
  REQUIRE_THROWS(large->text(0x42, "job-name", std::string(1025, 'a')));
  auto full = std::make_unique<p::Request>(p::create_job, 1);
  full->text(0x42, "job-name", std::string(1024, 'a'));full->text(0x42, "job-name", std::string(1024, 'a'));
  full->text(0x42, "job-name", std::string(1024, 'a'));
  REQUIRE_THROWS(full->text(0x42, "job-name", std::string(1024, 'a')));
}
TEST_CASE("Bounded IPP response validates correlation truncation charset and trailing bytes", "[cups-wire]") {
  const auto bytes = reply();p::Reply decoded;
  REQUIRE(p::parse(bytes, 1, decoded));REQUIRE(decoded.status == 0);
  REQUIRE_FALSE(p::parse(bytes, 2, decoded));REQUIRE_FALSE(p::parse(bytes, 0, decoded));
  for (std::size_t size = 0; size < bytes.size(); ++size) REQUIRE_FALSE(p::parse({bytes.data(), size}, 1, decoded));
  auto extra = bytes;extra.push_back(0);REQUIRE_FALSE(p::parse(extra, 1, decoded));
  extra.resize(p::maximum_response + 1);REQUIRE_FALSE(p::parse(extra, 1, decoded));
  auto wrong = bytes;wrong[0] = 1;REQUIRE_FALSE(p::parse(wrong, 1, decoded));
  wrong = bytes;wrong[32] = 'X';REQUIRE_FALSE(p::parse(wrong, 1, decoded));
}
TEST_CASE("Bounded IPP response owns checked job identity state and UUID", "[cups-wire]") {
  auto bytes = reply();group(bytes);
  const std::string id("\0\0\0\x29", 4), state("\0\0\0\4", 4);
  field(bytes, 0x21, "job-id", id);field(bytes, 0x23, "job-state", state);
  field(bytes, 0x42, "job-name", "Owned marker");field(bytes, 0x45, "job-uuid", "urn:uuid:01234567-89ab-cdef-0123-456789abcdef");
  field(bytes, 0x45, "job-printer-uri", "ipp://localhost/printers/Owned");
  p::Reply decoded;REQUIRE(p::parse(bytes, 1, decoded));
  REQUIRE(decoded.job == 41);REQUIRE(decoded.state == 4);REQUIRE(decoded.name.view() == "Owned marker");
  REQUIRE(decoded.uuid.view() == "urn:uuid:01234567-89ab-cdef-0123-456789abcdef");
  REQUIRE(decoded.printer_uri.view() == "ipp://localhost/printers/Owned");
  std::fill(bytes.begin(), bytes.end(), 0);REQUIRE(decoded.name.view() == "Owned marker");
}
TEST_CASE("Bounded IPP response refuses duplicate malformed and misplaced identity fields", "[cups-wire]") {
  auto bytes = reply();group(bytes);field(bytes, 0x21, "job-id", std::string("\0\0\0\1", 4));
  field(bytes, 0x21, "job-id", std::string("\0\0\0\1", 4));p::Reply decoded;
  REQUIRE_FALSE(p::parse(bytes, 1, decoded));
  bytes = reply();group(bytes);field(bytes, 0x21, "job-id", "x");REQUIRE_FALSE(p::parse(bytes, 1, decoded));
  bytes = reply();group(bytes);field(bytes, 0x45, "job-uuid", "urn:uuid:bad");REQUIRE_FALSE(p::parse(bytes, 1, decoded));
  bytes = reply();group(bytes);field(bytes, 0x23, "job-state", std::string("\0\0\0\x0a", 4));REQUIRE_FALSE(p::parse(bytes, 1, decoded));
  bytes = reply();field(bytes, 0x21, "job-id", std::string("\0\0\0\1", 4));
  REQUIRE(p::parse(bytes, 1, decoded));REQUIRE_FALSE(decoded.has_job);
  REQUIRE(p::success(0));REQUIRE(p::success(2));REQUIRE_FALSE(p::success(0x0300));
  REQUIRE(p::rejected(0x0403));REQUIRE_FALSE(p::rejected(0x0500));REQUIRE(p::not_found == 0x0406);
}
