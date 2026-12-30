#include "connection_config.hpp"
#include <catch2/catch_test_macros.hpp>
using namespace bridge::ipc;
namespace {
void append_text(std::vector<std::uint8_t> &bytes, const std::string &text) {
  append_be(bytes, text.size(), 2);
  bytes.insert(bytes.end(), text.begin(), text.end());
}
void base(std::vector<std::uint8_t> &bytes) {
  bytes.insert(bytes.end(), {0,16,0,9,'l','o','c','a','l','h','o','s','t',0,1,'u',0,0,
      0x0d,0x3d,4,0,3,0,0,32,2,1,2,0,0,0,0x13,0x88,0,0,3,0xe8,
      30,20,80,0,0,0x3d,9,0,0,0x3d,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0});
}
void serial_entry(std::vector<std::uint8_t> &bytes, const std::string &name,
                  const std::string &path = "/dev/ttyS0",
                  const std::string &driver = "Serial",
                  unsigned permissive = 0) {
  append_text(bytes, name);
  append_text(bytes, path);
  append_text(bytes, driver);
  bytes.push_back(static_cast<std::uint8_t>(permissive));
  bytes.push_back(0);
}
void parallel_entry(std::vector<std::uint8_t> &bytes, const std::string &name,
                    const std::string &path = "/dev/parport0") {
  append_text(bytes, name);
  append_text(bytes, path);
  append_be(bytes, 0, 2);
}
std::vector<std::uint8_t> settings(
    unsigned serial, unsigned parallel, const std::string &name = "COM1",
    const std::string &path = "/dev/ttyS0", const std::string &driver = "Serial",
    unsigned permissive = 0) {
  std::vector<std::uint8_t> bytes;
  base(bytes);
  append_be(bytes, 0, 2); // No managed drives in the ports-only profile.
  append_be(bytes, serial, 2);
  for (unsigned i = 0; i < serial && i < 17; ++i)
    serial_entry(bytes, serial == 1 ? name : std::to_string(i) + name, path, driver, permissive);
  append_be(bytes, parallel, 2);
  for (unsigned i = 0; i < parallel && i < 17; ++i)
    parallel_entry(bytes, parallel == 1 ? (serial == 0 ? name : "LPT1") : std::to_string(i) + "LPT1");
  return bytes;
}
}

TEST_CASE("Host port CONFIGURE v16 carries trusted alias bindings without managed drives") {
  const auto bytes = settings(1, 1);
  const auto decoded = decode_connection_config(bytes);
  REQUIRE(decoded.drives.empty());
  REQUIRE(decoded.serial.size() == 1);
  REQUIRE(decoded.serial[0].name == "COM1");
  REQUIRE(decoded.serial[0].path == "/dev/ttyS0");
  REQUIRE(decoded.serial[0].driver == "Serial");
  REQUIRE_FALSE(decoded.serial[0].permissive);
  REQUIRE(decoded.parallel.size() == 1);
  REQUIRE(decoded.parallel[0].name == "LPT1");
  REQUIRE(decoded.parallel[0].path == "/dev/parport0");
  for (std::size_t n = 0; n < bytes.size(); ++n)
    REQUIRE_THROWS_AS(decode_connection_config(::bridge::compat::span(bytes).first(n)), ProtocolError);
  auto extra = bytes;
  extra.push_back(0);
  REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);
  for (unsigned schema = 1; schema < 16; ++schema) {
    extra = bytes;
    extra[1] = static_cast<std::uint8_t>(schema);
    REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);
  }
}

TEST_CASE("Proxy CONFIGURE v17 validates route independently of device descriptors") {
  for (const auto type : {std::uint8_t{1}, std::uint8_t{2}}) {
    auto bytes = settings(0, 0);
    bytes[1] = 17;
    bytes.insert(bytes.end(), {type, 0, 0x1f, 0x90});
    append_text(bytes, "proxy.example.test");
    const auto config = decode_connection_config(bytes);
    REQUIRE(config.proxy_type == type);
    REQUIRE(config.proxy_port == 8080);
    REQUIRE(config.proxy_host == "proxy.example.test");
    REQUIRE(config.serial.empty());
    const auto route = settings(0, 0).size();
    for (const auto offset : {route, route + 1}) {
      auto bad = bytes;
      bad[offset] = 255;
      REQUIRE_THROWS_AS(decode_connection_config(bad), ProtocolError);
    }
    bytes.pop_back();
    REQUIRE_THROWS_AS(decode_connection_config(bytes), ProtocolError);
  }
  REQUIRE(valid_proxy_host("::1"));
  REQUIRE(valid_proxy_host("::ffff:192.0.2.1"));
  for (const auto *host : {"", ".", "a..b", "a.", "-a", "a-", "http://localhost", "a\r\nb",
                           "[::1]", "fe80::1%2", "1:::2"})
    REQUIRE_FALSE(valid_proxy_host(host));
}

TEST_CASE("TLS CONFIGURE v19 carries security level and server name with optional proxy") {
  auto direct = settings(0, 0);
  direct[1] = 19;
  const auto prefix = direct.size();
  direct.insert(direct.end(), {0, 0, 0, 0, 0, 0}); // Direct route.
  direct.push_back(4);
  append_text(direct, "rdp.example.test");
  const auto decoded = decode_connection_config(direct);
  REQUIRE(decoded.proxy_type == 0);
  REQUIRE_FALSE(decoded.proxy_auth);
  REQUIRE(decoded.tls_security_level == 4);
  REQUIRE(decoded.server_name == "rdp.example.test");
  REQUIRE(decoded.drives.empty());
  REQUIRE(decoded.serial.empty());
  for (std::size_t n = 0; n < direct.size(); ++n)
    REQUIRE_THROWS_AS(decode_connection_config(::bridge::compat::span(direct).first(n)), ProtocolError);
  auto extra = direct;
  extra.push_back(0);
  REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);

  auto proxied = settings(0, 0);
  proxied[1] = 19;
  proxied.insert(proxied.end(), {1, 1, 0x1f, 0x90});
  append_text(proxied, "proxy.example.test");
  proxied.push_back(0);
  append_text(proxied, "");
  const auto routed = decode_connection_config(proxied);
  REQUIRE(routed.proxy_type == 1);
  REQUIRE(routed.proxy_auth);
  REQUIRE(routed.proxy_port == 8080);
  REQUIRE(routed.proxy_host == "proxy.example.test");
  REQUIRE(routed.tls_security_level == 0);
  REQUIRE(routed.server_name.empty());

  for (const auto level : {std::uint8_t{6}, std::uint8_t{255}}) {
    auto bad = direct;
    bad[prefix + 6] = level;
    REQUIRE_THROWS_AS(decode_connection_config(bad), ProtocolError);
  }
  for (const auto *name : {"a..b", "http://localhost", "[::1]", "a\r\nb"}) {
    auto bad = direct;
    bad.resize(prefix + 7);
    append_text(bad, name);
    REQUIRE_THROWS_AS(decode_connection_config(bad), ProtocolError);
  }
  for (const auto offset : {prefix, prefix + 1, prefix + 2, prefix + 3}) {
    auto bad = direct;
    if (offset == prefix)
      bad[offset] = 1;
    else if (offset == prefix + 1)
      bad[offset] = 1;
    else if (offset == prefix + 2)
      bad[offset] = 1;
    else
      bad[offset] = 1;
    REQUIRE_THROWS_AS(decode_connection_config(bad), ProtocolError);
  }
  auto hostBytes = direct;
  hostBytes[prefix + 6 + 1 + 1] = 1; // Nonempty direct-route proxy host.
  REQUIRE_THROWS_AS(decode_connection_config(hostBytes), ProtocolError);
}

TEST_CASE("FreeRDP diagnostic logging CONFIGURE v20 validates level, filters and tails") {
  const auto make = [](std::uint8_t level, const std::vector<std::string> &filters) {
    auto bytes = settings(0, 0);
    bytes[1] = 20;
    bytes.insert(bytes.end(), {0, 0, 0, 0, 0, 0}); // Direct route.
    bytes.push_back(2);                           // TLS security level.
    append_text(bytes, "");                       // No certificate server name.
    bytes.push_back(level);
    append_be(bytes, filters.size(), 2);
    for (const auto &filter : filters) append_text(bytes, filter);
    return bytes;
  };
  const std::vector<std::string> filters{
      "com.freerdp.core:DEBUG", "com.freerdp.*:TRACE", "*:OFF"};
  const auto bytes = make(2, filters);
  const auto decoded = decode_connection_config(bytes);
  REQUIRE(decoded.free_rdp_log_configured);
  REQUIRE(decoded.free_rdp_log_level == 2);
  REQUIRE(decoded.free_rdp_log_filters == filters);
  REQUIRE(decoded.tls_security_level == 2);
  REQUIRE(decoded.server_name.empty());
  for (std::size_t n = 0; n < bytes.size(); ++n)
    REQUIRE_THROWS_AS(decode_connection_config(::bridge::compat::span(bytes).first(n)),
                      ProtocolError);
  auto extra = bytes;
  extra.push_back(0);
  REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);

  auto proxied = settings(0, 0);
  proxied[1] = 20;
  proxied.insert(proxied.end(), {1, 1, 0x1f, 0x90});
  append_text(proxied, "proxy.example.test");
  proxied.push_back(4);
  append_text(proxied, "rdp.example.test");
  proxied.push_back(1);
  append_be(proxied, 1, 2);
  append_text(proxied, "com.freerdp.core:TRACE");
  const auto routed = decode_connection_config(proxied);
  REQUIRE(routed.proxy_type == 1);
  REQUIRE(routed.proxy_auth);
  REQUIRE(routed.proxy_port == 8080);
  REQUIRE(routed.proxy_host == "proxy.example.test");
  REQUIRE(routed.tls_security_level == 4);
  REQUIRE(routed.server_name == "rdp.example.test");
  REQUIRE(routed.free_rdp_log_configured);
  REQUIRE(routed.free_rdp_log_level == 1);
  REQUIRE(routed.free_rdp_log_filters ==
          std::vector<std::string>{"com.freerdp.core:TRACE"});

  auto legacy = settings(0, 0);
  legacy[1] = 19;
  legacy.insert(legacy.end(), {0, 0, 0, 0, 0, 0});
  legacy.push_back(2);
  append_text(legacy, "");
  auto legacyWithLogs = legacy;
  legacyWithLogs.push_back(2);
  append_be(legacyWithLogs, 0, 2);
  REQUIRE_FALSE(decode_connection_config(legacy).free_rdp_log_configured);
  REQUIRE_THROWS_AS(decode_connection_config(legacyWithLogs), ProtocolError);

  for (const std::uint8_t level : {std::uint8_t{7}, std::uint8_t{255}})
    REQUIRE_THROWS_AS(decode_connection_config(make(level, {})), ProtocolError);
  auto tooMany = make(2, {});
  tooMany[tooMany.size() - 2] = 0;
  tooMany[tooMany.size() - 1] = 17;
  REQUIRE_THROWS_AS(decode_connection_config(tooMany), ProtocolError);
  auto maxFilters = make(6, std::vector<std::string>(16, "*:OFF"));
  REQUIRE(decode_connection_config(maxFilters).free_rdp_log_filters.size() == 16);

  for (const auto *filter : {
           "",
           "a",
           ":INFO",
           "a:",
           "a:BOGUS",
           "a:info",
           ".a:INFO",
           "a.:INFO",
           "a..b:INFO",
           "a b:INFO",
           "a,b:INFO",
           "a/b:INFO",
           "a:INFO:DEBUG",
           "a\x01:INFO",
       })
    REQUIRE_THROWS_AS(decode_connection_config(make(2, {filter})), ProtocolError);
  REQUIRE_NOTHROW(decode_connection_config(make(6, {"a:OFF"})));
  const auto tooLong = std::string(251, 'a') + ":TRACE";
  REQUIRE(tooLong.size() == 257);
  REQUIRE_THROWS_AS(decode_connection_config(make(2, {tooLong})), ProtocolError);
}

namespace {
std::vector<std::uint8_t> gateway_base20() {
  auto bytes = settings(0, 0);
  bytes[1] = 20;
  bytes.insert(bytes.end(), {0, 0, 0, 0, 0, 0}); // Direct proxy route.
  bytes.push_back(2);
  append_text(bytes, "");
  bytes.push_back(6);
  append_be(bytes, 0, 2);
  return bytes;
}
void append_gateway(std::vector<std::uint8_t> &bytes, std::uint8_t mode,
                    std::uint8_t transport, unsigned port, const std::string &host,
                    const std::string &username = "", const std::string &domain = "") {
  bytes.push_back(mode);
  bytes.push_back(transport);
  append_be(bytes, port, 2);
  append_text(bytes, host);
  append_text(bytes, username);
  append_text(bytes, domain);
}
std::vector<std::uint8_t> restricted_admin_base22() {
  auto bytes = gateway_base20();
  bytes[1] = 22;
  bytes[26] = 0; // Auto security preserves NLA for restricted admin.
  return bytes;
}
} // namespace

TEST_CASE("RDP Gateway CONFIGURE v21 validates route, modes, fields and bounds") {
  auto same = gateway_base20();
  same[1] = 21;
  append_gateway(same, 0, 0, 443, "gateway.example.test");
  const auto decoded = decode_connection_config(same);
  REQUIRE(decoded.gateway_enabled);
  REQUIRE(decoded.gateway_mode == 0);
  REQUIRE(decoded.gateway_transport == 0);
  REQUIRE(decoded.gateway_port == 443);
  REQUIRE(decoded.gateway_host == "gateway.example.test");
  REQUIRE(decoded.gateway_username.empty());
  REQUIRE(decoded.gateway_domain.empty());
  REQUIRE(decoded.proxy_type == 0);
  for (std::size_t n = 0; n < same.size(); ++n)
    REQUIRE_THROWS_AS(decode_connection_config(::bridge::compat::span(same).first(n)),
                      ProtocolError);
  auto extra = same;
  extra.push_back(0);
  REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);
  auto future = same;
  future[1] = 22;
  REQUIRE_THROWS_AS(decode_connection_config(future), ProtocolError);

  auto separate = gateway_base20();
  separate[1] = 21;
  append_gateway(separate, 1, 1, 8443, "::1", "gateway-user", "EXAMPLE");
  const auto routed = decode_connection_config(separate);
  REQUIRE(routed.gateway_mode == 1);
  REQUIRE(routed.gateway_transport == 1);
  REQUIRE(routed.gateway_port == 8443);
  REQUIRE(routed.gateway_host == "::1");
  REQUIRE(routed.gateway_username == "gateway-user");
  REQUIRE(routed.gateway_domain == "EXAMPLE");

  auto token = gateway_base20();
  token[1] = 21;
  append_gateway(token, 2, 2, 443, "gateway.example.test");
  const auto tokenConfig = decode_connection_config(token);
  REQUIRE(tokenConfig.gateway_mode == 2);
  REQUIRE(tokenConfig.gateway_transport == 2);

  auto proxied = settings(0, 0);
  proxied[1] = 21;
  proxied.insert(proxied.end(), {1, 0, 0x1f, 0x90});
  append_text(proxied, "proxy.example.test");
  proxied.push_back(2);
  append_text(proxied, "");
  proxied.push_back(6);
  append_be(proxied, 0, 2);
  append_gateway(proxied, 0, 0, 443, "gateway.example.test");
  REQUIRE_THROWS_AS(decode_connection_config(proxied), ProtocolError);

  const auto make = [](std::uint8_t mode, std::uint8_t transport, unsigned port,
                       const std::string &host, const std::string &username = "",
                       const std::string &domain = "") {
    auto bytes = gateway_base20();
    bytes[1] = 21;
    append_gateway(bytes, mode, transport, port, host, username, domain);
    return bytes;
  };
  REQUIRE_THROWS_AS(decode_connection_config(make(3, 0, 443, "gateway.example.test")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(0, 3, 443, "gateway.example.test")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(0, 0, 0, "gateway.example.test")),
                    ProtocolError);
  for (const auto &host : {"", "bad..host", "http://localhost", "[::1]", "a\r\nb"})
    REQUIRE_THROWS_AS(decode_connection_config(make(0, 0, 443, host)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(1, 0, 443, "gateway.example.test")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(0, 0, 443, "gateway.example.test",
                                                   "gateway-user")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(0, 0, 443, "gateway.example.test", "",
                                                   "EXAMPLE")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(make(2, 0, 443, "gateway.example.test",
                                                   "gateway-user")),
                    ProtocolError);
  for (const auto mode : {std::uint8_t{0}, std::uint8_t{1}, std::uint8_t{2}}) {
    auto emptyTarget =
        make(mode, 0, 443, "gateway.example.test", mode == 1 ? "gateway-user" : "");
    REQUIRE(emptyTarget[13] == 0);
    REQUIRE(emptyTarget[14] == 1);
    REQUIRE(emptyTarget[15] == 'u');
    emptyTarget[14] = 0;
    emptyTarget.erase(emptyTarget.begin() + 15);
    REQUIRE_THROWS_AS(decode_connection_config(emptyTarget), ProtocolError);
  }
}

TEST_CASE("Restricted-admin CONFIGURE v22 validates credential mode, NLA and direct route") {
  for (const std::uint8_t mode : {std::uint8_t{1}, std::uint8_t{2}}) {
    auto bytes = restricted_admin_base22();
    bytes.push_back(mode);
    const auto decoded = decode_connection_config(bytes);
    REQUIRE(decoded.auth_mode == mode);
    REQUIRE_FALSE(decoded.gateway_enabled);
    REQUIRE(decoded.proxy_type == 0);
    for (std::size_t n = 0; n < bytes.size(); ++n)
      REQUIRE_THROWS_AS(decode_connection_config(::bridge::compat::span(bytes).first(n)),
                        ProtocolError);
    auto extra = bytes;
    extra.push_back(0);
    REQUIRE_THROWS_AS(decode_connection_config(extra), ProtocolError);
  }
  for (const std::uint8_t mode : {std::uint8_t{0}, std::uint8_t{3}}) {
    auto bad = restricted_admin_base22();
    bad.push_back(mode);
    REQUIRE_THROWS_AS(decode_connection_config(bad), ProtocolError);
  }
  auto missing = restricted_admin_base22();
  REQUIRE_THROWS_AS(decode_connection_config(missing), ProtocolError);

  auto noUser = restricted_admin_base22();
  REQUIRE(noUser[14] == 1);
  REQUIRE(noUser[15] == 'u');
  noUser[14] = 0;
  noUser.erase(noUser.begin() + 15);
  noUser.push_back(1);
  REQUIRE_THROWS_AS(decode_connection_config(noUser), ProtocolError);

  auto tlsOnly = restricted_admin_base22();
  tlsOnly[26] = 2;
  tlsOnly.push_back(1);
  REQUIRE_THROWS_AS(decode_connection_config(tlsOnly), ProtocolError);

  auto proxied = settings(0, 0);
  proxied[1] = 22;
  proxied[26] = 0;
  proxied.insert(proxied.end(), {1, 0, 0x1f, 0x90});
  append_text(proxied, "proxy.example.test");
  proxied.push_back(2);
  append_text(proxied, "");
  proxied.push_back(6);
  append_be(proxied, 0, 2);
  proxied.push_back(1);
  REQUIRE_THROWS_AS(decode_connection_config(proxied), ProtocolError);

  auto future = restricted_admin_base22();
  future[1] = 23;
  future.push_back(1);
  REQUIRE_THROWS_AS(decode_connection_config(future), ProtocolError);
}

TEST_CASE("Restricted-admin secret validates password and 32-hex NT hash bounds") {
  const std::string hash = "0123456789abcdef0123456789abcdef";
  const std::vector<std::uint8_t> hashBytes(hash.begin(), hash.end());
  REQUIRE(valid_password_hash(hashBytes));
  REQUIRE_NOTHROW(validate_restricted_admin_secret(2, hashBytes));
  auto upper = hashBytes;
  for (auto &c : upper)
    if (c >= 'a' && c <= 'f') c = static_cast<std::uint8_t>(c - 'a' + 'A');
  REQUIRE(valid_password_hash(upper));
  REQUIRE_NOTHROW(validate_restricted_admin_secret(2, upper));
  auto invalidHash = hashBytes;
  invalidHash[0] = 'g';
  REQUIRE_FALSE(valid_password_hash(invalidHash));
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(2, invalidHash), ProtocolError);
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(2, std::vector<std::uint8_t>(31, 'a')),
                    ProtocolError);
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(2, std::vector<std::uint8_t>(33, 'a')),
                    ProtocolError);
  auto nulHash = hashBytes;
  nulHash[4] = 0;
  REQUIRE_FALSE(valid_password_hash(nulHash));
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(2, nulHash), ProtocolError);

  const std::vector<std::uint8_t> password{'s', 'e', 'c', 'r', 'e', 't'};
  REQUIRE_NOTHROW(validate_restricted_admin_secret(1, password));
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(1, std::vector<std::uint8_t>{}),
                    ProtocolError);
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(1, std::vector<std::uint8_t>(4097, 'a')),
                    ProtocolError);
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(0, password), ProtocolError);
  REQUIRE_THROWS_AS(validate_restricted_admin_secret(3, password), ProtocolError);
  REQUIRE_THROWS_AS(
      validate_restricted_admin_secret(1, std::vector<std::uint8_t>{'a', 0, 'b'}),
      ProtocolError);
}

TEST_CASE("Gateway secret format bounds same, separate and token credentials") {
  const std::vector<std::uint8_t> rdp{'r', 'd', 'p'};
  const auto same = decode_gateway_secret(0, rdp);
  REQUIRE(std::string(same.rdp.begin(), same.rdp.end()) == "rdp");
  REQUIRE(same.extra.empty());
  REQUIRE_THROWS_AS(decode_gateway_secret(0, std::vector<std::uint8_t>{}), ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(0, std::vector<std::uint8_t>(4097, 'a')),
                    ProtocolError);

  auto pair = [](const std::string &rdpPassword, const std::string &extra) {
    std::vector<std::uint8_t> bytes;
    append_be(bytes, rdpPassword.size(), 2);
    append_be(bytes, extra.size(), 2);
    bytes.insert(bytes.end(), rdpPassword.begin(), rdpPassword.end());
    bytes.insert(bytes.end(), extra.begin(), extra.end());
    return bytes;
  };
  const auto separate = pair("rdp-secret", "gateway-secret");
  for (const auto mode : {std::uint8_t{1}, std::uint8_t{2}}) {
    const auto parts = decode_gateway_secret(mode, separate);
    REQUIRE(std::string(parts.rdp.begin(), parts.rdp.end()) == "rdp-secret");
    REQUIRE(std::string(parts.extra.begin(), parts.extra.end()) == "gateway-secret");
  }
  REQUIRE_THROWS_AS(decode_gateway_secret(3, separate), ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, std::vector<std::uint8_t>{}), ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, std::vector<std::uint8_t>{0, 1, 0, 1}),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, pair("", "gateway-secret")), ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, pair("rdp", "")), ProtocolError);
  REQUIRE_THROWS_AS(
      decode_gateway_secret(1, pair(std::string("rdp\0secret", 10), "gateway")),
      ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, pair(std::string(4097, 'a'), "gateway")),
                    ProtocolError);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, pair("rdp", std::string(4097, 'a'))),
                    ProtocolError);
  auto extraByte = separate;
  extraByte.push_back(0);
  REQUIRE_THROWS_AS(decode_gateway_secret(1, extraByte), ProtocolError);
}

TEST_CASE("Host port CONFIGURE v16 rejects invalid counts, duplicates and malformed fields") {
  REQUIRE_THROWS_AS(decode_connection_config(settings(17, 0)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(settings(0, 17)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(settings(0, 0)), ProtocolError);
  for (const auto *driver : {"Other", "serial"})
    REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, "COM1", "/dev/ttyS0", driver)), ProtocolError);
  REQUIRE(decode_connection_config(settings(1, 0, "COM1", "/dev/ttyS0", "")).serial[0].driver.empty());
  REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, "COM1", "/dev/ttyS0", "Serial", 2)), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, "", "/dev/ttyS0")), ProtocolError);
  for (const auto *alias : {" COM1", "COM1 ", "COM/1", "COM\t1", "COM\xC3\xA9"}) {
    REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, alias)), ProtocolError);
    REQUIRE_THROWS_AS(decode_connection_config(settings(0, 1, alias)), ProtocolError);
  }
  REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, std::string(65, 'a'), "/dev/ttyS0")), ProtocolError);
  REQUIRE_THROWS_AS(decode_connection_config(settings(1, 0, "COM1", std::string(1025, 'a'))), ProtocolError);
  std::vector<std::uint8_t> duplicate;
  base(duplicate);
  append_be(duplicate, 0, 2);
  append_be(duplicate, 2, 2);
  serial_entry(duplicate, "COM3");
  serial_entry(duplicate, "com3");
  append_be(duplicate, 0, 2);
  REQUIRE_THROWS_AS(decode_connection_config(duplicate), ProtocolError);
  auto padding = settings(1, 1);
  padding[padding.size() - 2] = 1;
  REQUIRE_THROWS_AS(decode_connection_config(padding), ProtocolError);
}

TEST_CASE("Host port CONFIGURE v16 admits trusted bindings beside managed drives") {
  std::vector<std::uint8_t> bytes;
  base(bytes);
  append_be(bytes, 1, 2);
  append_text(bytes, "Documents");
  append_text(bytes, "users/inbox");
  bytes.push_back(1);
  bytes.push_back(0);
  append_be(bytes, 1, 2);
  serial_entry(bytes, "COM2", "\\\\.\\COM2", "SerCx2", 1);
  append_be(bytes, 0, 2);
  const auto decoded = decode_connection_config(bytes);
  REQUIRE(decoded.drives.size() == 1);
  REQUIRE(decoded.serial.size() == 1);
  REQUIRE(decoded.serial[0].name == "COM2");
  REQUIRE(decoded.serial[0].path == "\\\\.\\COM2");
  REQUIRE(decoded.serial[0].driver == "SerCx2");
  REQUIRE(decoded.serial[0].permissive);
  REQUIRE(decoded.parallel.empty());
}
