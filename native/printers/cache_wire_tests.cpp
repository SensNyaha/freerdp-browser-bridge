#include "cache_wire.hpp"
#include "cache_seed.hpp"
#include "cache_ipc.hpp"
#include <catch2/catch_test_macros.hpp>
#include <string>
#include <vector>

namespace {
namespace p = bridge::printers::rdpdr;
void put(std::vector<std::uint8_t> &bytes, std::uint32_t n) {
  for (unsigned i = 0; i < 4; ++i) bytes.push_back(static_cast<std::uint8_t>(n >> (i * 8U)));
}
std::vector<std::uint8_t> name(std::u16string_view text) {
  std::vector<std::uint8_t> result;
  for (const auto c : text) { result.push_back(static_cast<std::uint8_t>(c));result.push_back(static_cast<std::uint8_t>(c >> 8U)); }
  result.push_back(0);result.push_back(0);return result;
}
std::vector<std::uint8_t> event(std::uint32_t kind, const std::vector<std::uint8_t> &config = {0, 255, 17}) {
  const auto text = name(u"Office Ж日本語😀"), driver = name(u"Generic"), next = name(u"Renamed Ж😀");
  std::vector<std::uint8_t> bytes;put(bytes, kind);
  if (kind == 1) {
    bytes.insert(bytes.end(), {'P','R','N','0','1',0,0,0});
    put(bytes, 3);put(bytes, static_cast<std::uint32_t>(driver.size()));
    put(bytes, static_cast<std::uint32_t>(text.size()));put(bytes, static_cast<std::uint32_t>(config.size()));
    bytes.insert(bytes.end(), {255, 0, 128}); // Ignored PnP need not be valid text.
    bytes.insert(bytes.end(), driver.begin(), driver.end());
    bytes.insert(bytes.end(), text.begin(), text.end());bytes.insert(bytes.end(), config.begin(), config.end());
  } else {
    put(bytes, static_cast<std::uint32_t>(text.size()));
    if (kind != 3) put(bytes, kind == 4 ? static_cast<std::uint32_t>(next.size()) : static_cast<std::uint32_t>(config.size()));
    bytes.insert(bytes.end(), text.begin(), text.end());
    if (kind == 4) bytes.insert(bytes.end(), next.begin(), next.end());
    else if (kind == 2) bytes.insert(bytes.end(), config.begin(), config.end());
  }
  return bytes;
}
}
TEST_CASE("Printer cache wire decodes all events with owned UTF8 names and a borrowed opaque BLOB") {
  for (std::uint32_t kind = 1; kind <= 4; ++kind) {
    auto bytes = event(kind);const auto parsed = p::parse_cache_event(bytes);
    REQUIRE(parsed.status == p::CacheParseStatus::ok);
    REQUIRE(parsed.event.kind == static_cast<p::CacheEventKind>(kind));
    REQUIRE(parsed.event.name.view() == "Office Ж日本語😀");
    if (kind == 1) { REQUIRE(parsed.event.port == 0);REQUIRE(parsed.event.driver.view() == "Generic"); }
    if (kind <= 2) {
      REQUIRE(parsed.event.config.size() == 3);REQUIRE(parsed.event.config.back() == 17);
      REQUIRE(parsed.event.config.data() == bytes.data() + bytes.size() - 3);
      bytes.back() = 91;REQUIRE(parsed.event.config.back() == 91);
    } else REQUIRE(parsed.event.config.empty());
    if (kind == 4) REQUIRE(parsed.event.new_name.view() == "Renamed Ж😀");
    std::fill(bytes.begin(), bytes.end(), 0);
    REQUIRE(parsed.event.name.view() == "Office Ж日本語😀");
  }
}
TEST_CASE("Printer cache wire rejects every truncated prefix and trailing bytes without a partial result") {
  for (std::uint32_t kind = 1; kind <= 4; ++kind) {
    auto bytes = event(kind);
    for (std::size_t count = 0; count < bytes.size(); ++count) {
      const auto result = p::parse_cache_event({bytes.data(), count});
      REQUIRE(result.status != p::CacheParseStatus::ok);
      REQUIRE(result.event.name.size == 0);REQUIRE(result.event.config.empty());
    }
    bytes.push_back(0);REQUIRE(p::parse_cache_event(bytes).status == p::CacheParseStatus::invalid);
  }
}
TEST_CASE("Printer cache wire bounds opaque payloads and every declared size before allocation") {
  for (const auto kind : {1U, 2U}) {
    const auto full = event(kind, std::vector<std::uint8_t>(p::maximum_cache_blob, 0xa5));
    const auto parsed = p::parse_cache_event(full);REQUIRE(parsed.status == p::CacheParseStatus::ok);
    REQUIRE(parsed.event.config.size() == p::maximum_cache_blob);
    REQUIRE(p::parse_cache_event(event(kind, std::vector<std::uint8_t>(p::maximum_cache_blob + 1))).status == p::CacheParseStatus::limit);
  }
  for (std::uint32_t kind = 1; kind <= 4; ++kind) {
    const std::vector<unsigned> offsets = kind == 1 ? std::vector<unsigned>{12,16,20,24}
        : kind == 3 ? std::vector<unsigned>{4} : std::vector<unsigned>{4,8};
    for (const auto offset : offsets) {
      auto bytes = event(kind);std::fill_n(bytes.begin() + offset, 4, 255);
      REQUIRE(p::parse_cache_event(bytes).status == p::CacheParseStatus::limit);
    }
  }
  const std::vector<std::uint8_t> huge(p::maximum_cache_event + 1);
  REQUIRE(p::parse_cache_event(huge).status == p::CacheParseStatus::limit);
  auto unknown = event(2);unknown[0] = 0;REQUIRE(p::parse_cache_event(unknown).status == p::CacheParseStatus::unsupported);
}
TEST_CASE("Printer cache names reject controls embedded terminators malformed Unicode and excess decoded bytes") {
  const auto maximum = p::cache_unicode_name(name(std::u16string(255, u'x')));
  REQUIRE(maximum);REQUIRE(maximum->size == 255);
  REQUIRE_FALSE(p::cache_unicode_name(name(std::u16string(256, u'x'))));
  const auto unicode = p::cache_utf8_name("Ж日本語😀");REQUIRE(unicode);REQUIRE(unicode->view() == "Ж日本語😀");
  for (const auto &invalid : std::vector<std::vector<std::uint8_t>>{
      {}, {0,0}, {65}, {65,0}, {65,0,0,0,0,0}, {65,0,0,0,66,0,0,0},
      {0,0xd8,0,0}, {0,0xdc,0,0}, {0,0xd8,65,0,0,0},
      name(u"a\nb"), name(u"a\rb"), name(u"a\tb"), name(u"a\x7f"), name(u"a\x9f")})
    REQUIRE_FALSE(p::cache_unicode_name(invalid));
  REQUIRE_FALSE(p::cache_utf8_name(std::string("a\0b", 3)));
  REQUIRE_FALSE(p::cache_utf8_name("a\nb"));
  REQUIRE_FALSE(p::cache_utf8_name(std::string("\xff", 1)));
}
TEST_CASE("Printer cache ADD admits exactly the advertised fixed PRN port spelling") {
  for (unsigned port = 1; port <= 16; ++port) {
    auto bytes = event(1);bytes[7] = static_cast<std::uint8_t>('0' + port / 10);bytes[8] = static_cast<std::uint8_t>('0' + port % 10);
    const auto result = p::parse_cache_event(bytes);REQUIRE(result.status == p::CacheParseStatus::ok);REQUIRE(result.event.port == port - 1);
  }
  for (const auto offset : {4U,5U,6U,7U,8U,9U,10U,11U}) {
    auto bytes = event(1);bytes[offset] = 0xff;
    REQUIRE(p::parse_cache_event(bytes).status == p::CacheParseStatus::invalid);
  }
  auto zero = event(1);zero[8] = '0';REQUIRE(p::parse_cache_event(zero).status == p::CacheParseStatus::invalid);
  auto foreign = event(1);foreign[7] = '1';foreign[8] = '7';REQUIRE(p::parse_cache_event(foreign).status == p::CacheParseStatus::invalid);
}
TEST_CASE("Printer cache seeds bind logical queues to selected indexes without host paths or driver selection") {
  auto seed = std::make_unique<p::CacheSeed>();seed->revision = 11;seed->binding_count = 1;seed->count = 2;
  const std::array<std::uint8_t, 4> config{0,255,17,128};
  seed->queues[0].id = 1;seed->queues[0].name.assign("Base Ж😀");seed->queues[0].config = config;
  seed->queues[1].id = 19;seed->queues[1].manual = true;seed->queues[1].name.assign("Manual");
  auto bytes = p::encode_cache_seed(*seed);
  const auto parsed = std::make_unique<p::CacheSeed>(p::decode_cache_seed(bytes));
  REQUIRE(parsed->revision == 11);REQUIRE(parsed->count == 2);REQUIRE(parsed->binding_count == 1);
  REQUIRE(parsed->queues[0].name.view() == "Base Ж😀");REQUIRE(parsed->queues[0].config.size() == 4);
  REQUIRE(parsed->queues[0].config.back() == 128);REQUIRE(parsed->queues[1].id == 19);
  REQUIRE(parsed->queues[1].manual);REQUIRE(p::encode_cache_seed(*parsed) == bytes);
  for (std::size_t size = 0; size < bytes.size(); ++size)
    REQUIRE_THROWS_AS(p::decode_cache_seed({bytes.data(), size}), bridge::ipc::ProtocolError);
  for (const auto offset : {0U,2U,4U,6U,20U,22U,24U,26U,28U}) {
    auto bad = bytes;bad[offset] = 255;
    REQUIRE_THROWS_AS(p::decode_cache_seed(bad), bridge::ipc::ProtocolError);
  }
  auto no_id = bytes;std::fill_n(no_id.begin() + 16, 4, 0);
  REQUIRE_THROWS_AS(p::decode_cache_seed(no_id), bridge::ipc::ProtocolError);
  bytes.push_back(0);REQUIRE_THROWS_AS(p::decode_cache_seed(bytes), bridge::ipc::ProtocolError);
  seed->queues[1].id = 1;REQUIRE_THROWS_AS(p::encode_cache_seed(*seed), bridge::ipc::ProtocolError);
  seed->queues[1].id = 19;seed->queues[1].name.assign("bASE Ж😀");
  REQUIRE_THROWS_AS(p::encode_cache_seed(*seed), bridge::ipc::ProtocolError);
  seed->queues[1].name.assign("Manual");seed->queues[1].manual = false;
  REQUIRE_THROWS_AS(p::encode_cache_seed(*seed), bridge::ipc::ProtocolError);
  seed->queues[1].manual = true;seed->binding_count = 2;
  REQUIRE_THROWS_AS(p::encode_cache_seed(*seed), bridge::ipc::ProtocolError);
}
TEST_CASE("Printer cache maximum seed preserves fixed metadata and bounded borrowed BLOBs") {
  auto seed = std::make_unique<p::CacheSeed>();seed->count = seed->binding_count = 16;seed->revision = 1;
  const std::vector<std::uint8_t> config(p::maximum_cache_blob, 0xa5);
  for (std::uint16_t n = 0; n < 16; ++n) {
    auto &queue = seed->queues[n];queue.id = n + 1;queue.binding = n;
    queue.name.assign(std::to_string(n) + std::string(255 - std::to_string(n).size(), 'x'));queue.config = config;
  }
  auto bytes = p::encode_cache_seed(*seed);REQUIRE(bytes.size() == p::maximum_cache_seed);
  const auto parsed = std::make_unique<p::CacheSeed>(p::decode_cache_seed(bytes));
  REQUIRE(parsed->count == 16);REQUIRE(parsed->queues[15].name.size == 255);
  REQUIRE(parsed->queues[15].config.size() == p::maximum_cache_blob);
  REQUIRE(parsed->queues[15].config.data() == bytes.data() + bytes.size() - p::maximum_cache_blob);
  std::fill(bytes.begin(), bytes.end(), 0);
  REQUIRE(parsed->queues[15].name.view() == seed->queues[15].name.view());
  REQUIRE(parsed->queues[15].config.back() == 0);
}
TEST_CASE("Printer cache setup validates nested counts lengths reserved fields and owns metadata only") {
  auto selection = std::make_unique<bridge::ipc::printers::Selection>();
  selection->count = 1;selection->max_active_jobs = 1;
  selection->max_job_bytes = 4096;selection->max_total_bytes = 8192;
  auto &printer = selection->printers[0];
  printer.name.assign("Office");printer.queue.assign("PRIVATE-QUEUE");printer.driver.assign("Generic");
  auto seed = std::make_unique<p::CacheSeed>();seed->revision = 19;seed->count = seed->binding_count = 1;
  const std::array<std::uint8_t,4> config{0,255,17,128};
  seed->queues[0].id = 1;seed->queues[0].name.assign("Office");seed->queues[0].config = config;
  auto bytes = p::encode_cache_setup(*selection, *seed);
  const auto decoded = p::decode_cache_setup(bytes);
  REQUIRE(decoded.selection->printers[0].queue.view() == "PRIVATE-QUEUE");
  REQUIRE(decoded.seed->revision == 19);
  REQUIRE(decoded.seed->queues[0].config.data() == bytes.data() + bytes.size() - 4);
  REQUIRE(p::encode_cache_setup(*decoded.selection, *decoded.seed) == bytes);
  for (std::size_t count = 0; count < bytes.size(); ++count)
    REQUIRE_THROWS_AS(p::decode_cache_setup({bytes.data(), count}), bridge::ipc::ProtocolError);
  for (const auto offset : {0U,2U,4U,8U,12U}) {
    auto bad = bytes;bad[offset] = 255;
    REQUIRE_THROWS_AS(p::decode_cache_setup(bad), bridge::ipc::ProtocolError);
  }
  auto trailing = bytes;trailing.push_back(0);
  REQUIRE_THROWS_AS(p::decode_cache_setup(trailing), bridge::ipc::ProtocolError);
  const auto seed_offset = 16 + static_cast<std::size_t>(bridge::ipc::read_be(bridge::compat::span(bytes).subspan(4,4)));
  bytes[seed_offset + 5] = 2;
  REQUIRE_THROWS_AS(p::decode_cache_setup(bytes), bridge::ipc::ProtocolError);
  std::fill(bytes.begin(), bytes.end(), 0);
  REQUIRE(decoded.selection->printers[0].queue.view() == "PRIVATE-QUEUE");
  REQUIRE(decoded.seed->queues[0].config.back() == 0);
}
TEST_CASE("Printer cache receipts and private envelope validate before allocating cache bodies") {
  namespace ipc = bridge::ipc;
  for (std::uint16_t status = 0; status <= 3; ++status) {
    const auto bytes = p::encode_cache_receipt(status, 0xfedcba9876543210ULL);
    const auto decoded = p::decode_cache_receipt(bytes, 3);
    REQUIRE(decoded.status == status);REQUIRE(decoded.revision == 0xfedcba9876543210ULL);
    for (std::size_t n = 0; n < bytes.size(); ++n)
      REQUIRE_THROWS_AS(p::decode_cache_receipt({bytes.data(), n}, 3), ipc::ProtocolError);
    for (const auto offset : {0U,2U,4U}) {
      auto bad = bytes;bad[offset] = 255;
      REQUIRE_THROWS_AS(p::decode_cache_receipt(bad, 3), ipc::ProtocolError);
    }
    if (status > 1) REQUIRE_THROWS_AS(p::decode_cache_receipt(bytes, 1), ipc::ProtocolError);
  }
  REQUIRE_THROWS_AS(p::encode_cache_receipt(4, 0), ipc::ProtocolError);
  REQUIRE_THROWS_AS(p::decode_cache_receipt(p::encode_cache_receipt(0, 1), 4), ipc::ProtocolError);
  for (const auto kind : {ipc::Kind::printer_cache_event, ipc::Kind::printer_cache_setup}) {
    const auto minimum = kind == ipc::Kind::printer_cache_event ? 12U : 84U;
    const auto maximum = static_cast<std::uint32_t>(kind == ipc::Kind::printer_cache_event ? p::maximum_cache_event : p::maximum_cache_setup);
    REQUIRE_NOTHROW(ipc::validate_header({kind,1,minimum}));
    REQUIRE_NOTHROW(ipc::validate_header({kind,1,maximum}));
    REQUIRE_THROWS_AS(ipc::validate_header({kind,0,minimum}), ipc::ProtocolError);
    REQUIRE_THROWS_AS(ipc::validate_header({kind,1,minimum-1}), ipc::ProtocolError);
    REQUIRE_THROWS_AS(ipc::validate_header({kind,1,maximum+1}), ipc::ProtocolError);
  }
  REQUIRE_NOTHROW(ipc::validate_header({ipc::Kind::printer_cache_fence,0,16}));
  for (const auto kind : {ipc::Kind::printer_cache_commit,ipc::Kind::printer_cache_setup_result,ipc::Kind::printer_cache_fence}) {
    REQUIRE_NOTHROW(ipc::validate_header({kind,1,16}));
    REQUIRE_THROWS_AS(ipc::validate_header({kind,1,15}), ipc::ProtocolError);
    REQUIRE_THROWS_AS(ipc::validate_header({kind,1,17}), ipc::ProtocolError);
  }
}
TEST_CASE("Printer cache prepare admits only a bounded schema-one wait") {
  using namespace bridge::ipc;
  std::array<std::uint8_t, 8> bytes{0, 1, 0, 0, 0, 0, 3, 0xe8}; // 1000 ms.
  REQUIRE(p::decode_cache_prepare(bytes) == 1000);
  for (const auto timeout : {100U, 10000U}) {
    bytes[4] = static_cast<std::uint8_t>(timeout >> 24U);
    bytes[5] = static_cast<std::uint8_t>(timeout >> 16U);
    bytes[6] = static_cast<std::uint8_t>(timeout >> 8U);
    bytes[7] = static_cast<std::uint8_t>(timeout);
    REQUIRE(p::decode_cache_prepare(bytes) == timeout);
  }
  for (const auto timeout : {99U, 10001U}) {
    bytes[4] = static_cast<std::uint8_t>(timeout >> 24U);
    bytes[5] = static_cast<std::uint8_t>(timeout >> 16U);
    bytes[6] = static_cast<std::uint8_t>(timeout >> 8U);
    bytes[7] = static_cast<std::uint8_t>(timeout);
    REQUIRE_THROWS_AS(p::decode_cache_prepare(bytes), ProtocolError);
  }
  bytes = {0, 2, 0, 0, 0, 0, 3, 0xe8};
  REQUIRE_THROWS_AS(p::decode_cache_prepare(bytes), ProtocolError);
  bytes = {0, 1, 0, 1, 0, 0, 3, 0xe8};
  REQUIRE_THROWS_AS(p::decode_cache_prepare(bytes), ProtocolError);
  bytes = {0, 1, 0, 0, 0, 0, 0, 99};
  REQUIRE_THROWS_AS(p::decode_cache_prepare(bytes), ProtocolError);
  REQUIRE_THROWS_AS(p::decode_cache_prepare({bytes.data(), bytes.size() - 1}), ProtocolError);
}
