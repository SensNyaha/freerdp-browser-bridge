#include "log_redaction.hpp"
#include <catch2/catch_test_macros.hpp>
#include <string>
#include <vector>
using bridge::logging::FreeRdpLogRedactor;

namespace {
::bridge::compat::span<const std::uint8_t> bytes(std::string_view value) {
  return {reinterpret_cast<const std::uint8_t *>(value.data()), value.size()};
}
} // namespace

TEST_CASE("FreeRDP log redaction removes exact configured secrets") {
  FreeRdpLogRedactor redactor;
  REQUIRE(redactor.addSecret(bytes("synthetic-PASSWORD")));
  REQUIRE(redactor.addSecret(bytes("proxy-secret")));
  REQUIRE(redactor.addSecret(bytes("proxy-user")));
  const auto dup = redactor.addSecret(bytes("synthetic-PASSWORD"));
  REQUIRE(dup);
  REQUIRE(redactor.addSecret(bytes("password")));
  REQUIRE_FALSE(redactor.addSecret(bytes("fifth-secret")));
  REQUIRE(redactor.redact("before redaction") == "");       // disabled until configured
  redactor.enable();
  const auto redacted = redactor.redact(
      "failed auth synthetic-PASSWORD twice proxy-secret and proxy-user");
  REQUIRE(redacted ==
          "failed auth [REDACTED] twice [REDACTED] and [REDACTED]");
  REQUIRE(redactor.redact("synthetic-PASSWORD" "synthetic-PASSWORD") ==
          "[REDACTED][REDACTED]");
  REQUIRE(redactor.redact("synthetic-PASSWORD-tail") == "[REDACTED]-tail");
  REQUIRE(redactor.redact("short secret tail") == "short secret tail");
  redactor.wipeSecrets();
  REQUIRE(redactor.redact("synthetic-PASSWORD") == "synthetic-PASSWORD");
  REQUIRE(redactor.redact("password=value") == "password= [REDACTED]");
  redactor.enable();
  REQUIRE(redactor.redact("synthetic-PASSWORD") == "synthetic-PASSWORD");
  redactor.disableAndWipe();
  REQUIRE(redactor.redact("synthetic-PASSWORD") == "");
}

TEST_CASE("FreeRDP log redaction conservatively truncates key-bearing text") {
  FreeRdpLogRedactor redactor;
  redactor.enable();
  for (const auto *input : {
           "password=value",
           "Password: value",
           "passwd = value",
           "passphrase=value",
           "passcode:value",
           "pwd=value",
           "pin=1234",
           "token = abc.def",
           "secret:value",
           "credential=value",
           "Authorization: Basic Zm9vOmJhcg==",
           "Proxy-Authorization: Basic Zm9vOmJhcg==",
           "Cookie: session=value",
           "password_hash=value",
           "{\"password\":\"value\"}",
       }) {
    const auto redacted = redactor.redact(input);
    REQUIRE(redacted.find("value") == std::string::npos);
    REQUIRE(redacted.find("Zm9v") == std::string::npos);
    REQUIRE(redacted.find("session") == std::string::npos);
    REQUIRE(redacted.find("1234") == std::string::npos);
    REQUIRE(redacted.find("abc.def") == std::string::npos);
    REQUIRE(redacted.find("[REDACTED]") != std::string::npos);
  }
  REQUIRE(redactor.redact("ordinary INFO line with details") ==
          "ordinary INFO line with details");
}

TEST_CASE("FreeRDP log redaction bounds controls, UTF-8 and output size") {
  FreeRdpLogRedactor redactor;
  redactor.enable();
  const std::string raw =
      std::string("line\nnext\r\x01\t") + "\xc3\xa9" + std::string(700, 'x');
  const auto redacted = redactor.redact(raw);
  REQUIRE(redacted.size() == bridge::logging::maximum_free_rdp_log_text);
  REQUIRE(redacted.find("line?next?? ") == 0);
  for (const char c : redacted) {
    const auto byte = static_cast<unsigned char>(c);
    REQUIRE(byte >= 0x20);
    REQUIRE(byte <= 0x7e);
  }
  const auto longInput = std::string(4096, 'a');
  REQUIRE(redactor.redact(longInput).size() ==
          bridge::logging::maximum_free_rdp_log_text);
  REQUIRE(redactor.redact("").empty());
}
