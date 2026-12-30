#include "connection_config.hpp"
#include <catch2/catch_test_macros.hpp>
#include <string>
#include <tuple>
#include <utility>
#include <vector>
using namespace bridge::ipc;
namespace {
void append_text(std::vector<std::uint8_t> &bytes, const std::string &text) {
  append_be(bytes, text.size(), 2);
  bytes.insert(bytes.end(), text.begin(), text.end());
}
void base16(std::vector<std::uint8_t> &bytes) {
  bytes.insert(bytes.end(), {0, 16, 0, 9, 'l', 'o', 'c', 'a', 'l', 'h', 'o', 's', 't', 0, 1, 'u',
                             0, 0, 0x0d, 0x3d, 4, 0, 3, 0, 0, 32, 2, 1, 2, 0, 0, 0, 0x13, 0x88,
                             0, 0, 3, 0xe8, 30, 20, 80, 0, 0, 0x3d, 9, 0, 0, 0x3d, 9, 0, 0, 0, 0,
                             0, 0, 0, 0, 0, 0, 0, 0, 0, 0});
  append_be(bytes, 0, 2); // No managed drives.
  append_be(bytes, 0, 2); // No serial ports.
  append_be(bytes, 0, 2); // No parallel ports.
}
void append_common23(std::vector<std::uint8_t> &bytes) {
  bytes.insert(bytes.end(), {0, 0, 0, 0, 0, 0}); // Direct proxy route.
  bytes.push_back(2);                            // TLS security level.
  append_text(bytes, "");                        // No certificate server name.
  bytes.push_back(6);                            // FreeRDP logs OFF.
  append_be(bytes, 0, 2);                        // No diagnostic filters.
}
void append_managed_drives(std::vector<std::uint8_t> &bytes,
                           const std::vector<std::string> &names) {
  append_be(bytes, names.size(), 2);
  for (const auto &name : names) {
    append_text(bytes, name);
    append_text(bytes, "a");
    bytes.push_back(0);
    bytes.push_back(0);
  }
}
using Host = std::tuple<std::string, std::string, bool>;
std::vector<std::uint8_t> host_config(const std::vector<Host> &drives,
                                      const std::vector<std::string> &managed = {},
                                      std::uint8_t auth_mode = 0, bool gateway = false,
                                      std::uint16_t usb_count = 0) {
  std::vector<std::uint8_t> bytes;
  base16(bytes);
  bytes.resize(bytes.size() - 6);
  append_managed_drives(bytes, managed);
  append_be(bytes, 0, 2); // No serial ports.
  append_be(bytes, 0, 2); // No parallel ports.
  bytes[1] = 24;
  if (auth_mode) bytes[26] = 0; // Auto security preserves NLA for restricted admin.
  append_common23(bytes);
  bytes.push_back(gateway ? 1 : 0);
  if (gateway) {
    bytes.push_back(0);
    bytes.push_back(0);
    append_be(bytes, 443, 2);
    append_text(bytes, "gateway.example.test");
    append_text(bytes, "");
    append_text(bytes, "");
  }
  bytes.push_back(auth_mode);
  append_be(bytes, usb_count, 2);
  append_be(bytes, drives.size(), 2);
  for (const auto &[name, path, readOnly] : drives) {
    append_text(bytes, name);
    append_text(bytes, path);
    bytes.push_back(readOnly ? 1 : 0);
    bytes.push_back(0);
  }
  return bytes;
}
} // namespace

TEST_CASE("CONFIGURE v24 carries host-drive descriptors with bounded canonical tails") {
  const std::vector<Host> drives{
      std::make_tuple("Flash", "E:\\", false),
      std::make_tuple("Backup", "/media/test/backup", true)};
  const auto bytes = host_config(drives);
  const auto decoded = decode_connection_config(bytes);
  REQUIRE(decoded.host_drives.size() == 2);
  REQUIRE(decoded.host_drives[0].name == "Flash");
  REQUIRE(decoded.host_drives[0].path == "E:\\");
  REQUIRE_FALSE(decoded.host_drives[0].read_only);
  REQUIRE(decoded.host_drives[1].name == "Backup");
  REQUIRE(decoded.host_drives[1].path == "/media/test/backup");
  REQUIRE(decoded.host_drives[1].read_only);
  REQUIRE(decoded.drives.empty());
  const auto withGateway = decode_connection_config(host_config(drives, {}, 0, true));
  REQUIRE(withGateway.gateway_enabled);
  REQUIRE(withGateway.gateway_host == "gateway.example.test");
  REQUIRE(withGateway.gateway_port == 443);
  REQUIRE(withGateway.host_drives.size() == 2);
  const auto restricted = decode_connection_config(host_config(drives, {}, 1));
  REQUIRE(restricted.auth_mode == 1);
  REQUIRE(restricted.host_drives.size() == 2);
  REQUIRE(decode_connection_config(host_config(drives, {}, 2)).auth_mode == 2);
  REQUIRE_THROWS_AS(decode_connection_config(host_config(drives, {}, 3)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(host_config(drives, {}, 1, true)),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(host_config(drives, {}, 0, false, 1)),
                    ProtocolError);
  for (std::size_t n = 0; n < bytes.size(); ++n) {
    bool threw = false;
    try {
      (void)decode_connection_config(::bridge::compat::span(bytes).first(n));
    } catch (const ProtocolError &) {
      threw = true;
    }
    REQUIRE(threw);
  }
  auto extra = bytes;
  extra.push_back(0);
  REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);
}

TEST_CASE("CONFIGURE v24 validates host-drive counts, paths, aliases and total shares") {
  const std::vector<Host> drives{
      std::make_tuple("Flash", "E:\\", false),
      std::make_tuple("Backup", "/media/test/backup", true)};
  REQUIRE_THROWS_AS(decode_connection_config(host_config({})), ProtocolError);
  std::vector<Host> tooMany;
  for (unsigned i = 0; i < 9; ++i)
    tooMany.emplace_back("d" + std::to_string(i), "/tmp/" + std::to_string(i), false);
  REQUIRE_THROWS_AS(decode_connection_config(host_config(tooMany)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(host_config({std::make_tuple("Flash", "", false)})),
                    ProtocolError);
  for (const std::string &badPath : {
           std::string("relative/path"), std::string("/a/../b"), std::string("/a/./b"),
           std::string("C:/forward/slash"), std::string("C:"), std::string("C:relative"),
           std::string("\\\\server\\share"), std::string("\\flash"),
           std::string("C:\\a\\..\\b"), std::string("/a/\x7f"), std::string("/a/\x01")}) {
    REQUIRE_THROWS_AS(
        decode_connection_config(host_config({std::make_tuple("Flash", badPath, false)})),
        ProtocolError);
  }
  REQUIRE_NOTHROW(decode_connection_config(host_config(
      {std::make_tuple("Win", "C:\\", false), std::make_tuple("Nix", "/media/root", true)})));
  REQUIRE_THROWS_AS(
      decode_connection_config(host_config({std::make_tuple("Flash", "E:\\", false),
                                            std::make_tuple("flash", "F:\\", false)})),
      ProtocolError);
  REQUIRE_THROWS_AS(
      decode_connection_config(host_config({std::make_tuple("Flash", "E:\\", false),
                                            std::make_tuple("Other", "e:\\", true)})),
      ProtocolError);
  // Combined DOS aliases are unique across managed and host drives.
  REQUIRE_THROWS_AS(
      decode_connection_config(host_config({std::make_tuple("Flash", "E:\\", false)},
                                           {"flash"})),
      ProtocolError);
  // A full 32 managed shares plus one host drive exceeds the 32-share ceiling.
  std::vector<std::string> thirtyTwo;
  for (unsigned i = 0; i < 32; ++i) thirtyTwo.push_back("D" + std::to_string(i));
  REQUIRE_THROWS_AS(
      decode_connection_config(host_config({std::make_tuple("Flash", "/tmp/flash", false)},
                                           thirtyTwo)),
      ProtocolError);
  {
    auto invalid = host_config(drives);
    invalid[invalid.size() - 1] = 1;
    REQUIRE_THROWS_AS(decode_connection_config(invalid), ProtocolError);
  }
  {
    auto invalid = host_config(drives);
    invalid[invalid.size() - 2] = 2;
    REQUIRE_THROWS_AS(decode_connection_config(invalid), ProtocolError);
  }
}
