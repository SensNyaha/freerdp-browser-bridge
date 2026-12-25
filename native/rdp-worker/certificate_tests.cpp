#include "certificate.hpp"
#include <catch2/catch_test_macros.hpp>
#include <cstdint>
#include <string_view>

namespace {
constexpr std::string_view expiredPem = R"PEM(-----BEGIN CERTIFICATE-----
MIIC7jCCAdagAwIBAgIUROWmKCWJsl4ToYWpsx/AgqwxroEwDQYJKoZIhvcNAQEL
BQAwFzEVMBMGA1UEAwwMZXhwaXJlZC50ZXN0MB4XDTIwMDEwMTAwMDAwMFoXDTIw
MDIwMTAwMDAwMFowFzEVMBMGA1UEAwwMZXhwaXJlZC50ZXN0MIIBIjANBgkqhkiG
9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvgyZTxMMPw+shWetCc5oweW2jArlfCbc9dRh
4wuJpRV+/o9jP7mMvGoeG44jmE8LzJ5zvWYWwVmSg0JTQB5WTVoG8EA8piqiBQ80
/4VUg98FuP9vRQ1IVH31si+128uj8kW8ePyM0Ih1EP2b/q5WGwUIGprfMIleDA8K
MRKg0Xu+PLnBT2Eq8RdoKnPqmc6SnA9sY5nB4CgFZyJmqBFcGcuQ0fnufvRxLWWY
/ix9G3LMQpbcUE/IQw2ChtKnnwDF05dUME/VF+w9JelbteqrDL8dJuyBSJMQCwEd
4hhoz9SkznfGqCXEU2uMwPm1lv2Xxp4+AjPY5xK/HYEhKFcUpwIDAQABozIwMDAd
BgNVHQ4EFgQU99auV2H4eggEHVEo6lMc579dLH4wDwYDVR0TAQH/BAUwAwEB/zAN
BgkqhkiG9w0BAQsFAAOCAQEAed+KpWIIpx1jcPXkkftIHW8oP9mpieCbRJpis/dn
RYN2RZ48cW8xQrgOTXRoX+S5xEwjv/JfwG7ydp3/Mrd6K5Rw9qhLJ9QN7pwvakM2
GBqrUfvSRQELkqE4Aflngvxz7Nsh69o0kIWFqfhJyMvBNxlJw904X4sa7x94KXzK
brwztyicDPt7TSAJyowd2PbbF78zKVCQ8vcIZSihSSP3IKJ99GFarik0n1Ir573H
bWhjOEdtarNBB6ErF5ATGkEOghqsUNexPmdepHvjWxnXTAhzIxradIkWOTYJuLj2
WtcOTuA8kAVi4SoqD96YukzvQzwibRjop5kUUS1dSpoWgA==
-----END CERTIFICATE-----
)PEM";
constexpr std::string_view validPem = R"PEM(-----BEGIN CERTIFICATE-----
MIIC6jCCAdKgAwIBAgIUGaV/z7nz30HKl/jKwoXeG4bsLhswDQYJKoZIhvcNAQEL
BQAwFTETMBEGA1UEAwwKdmFsaWQudGVzdDAeFw0yNjAxMDEwMDAwMDBaFw0zNjAx
MDEwMDAwMDBaMBUxEzARBgNVBAMMCnZhbGlkLnRlc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQC4jRlDemzD2NWUoILM3vtdTgzzxPXIa+fbsECwCtAZ
JNKbqqdozblK4oMybIuAKQyoLxt6pWBqMxV3wYwYvYtCSrzYmJF7fioMPNF+DpG/
H1p/wtgwzbKyG5QQWSAgbmBbznXXNwLyl+io4K7p48mLW+4Wt5GR9xI1ZfZnvV9l
f4Lio22O/H7bi3ewgNrpItCJ0UtmOgINOqX0sGqWBDEsioiMVUlhrGhcEktlLvUr
rNLb9KHIxmTb6srpvNcVwNVmzluzP4meK5GTXMYzT7ne8V8xLJj20yWNmknt4sxx
3gHH+W7TOM7Xx9ZUQT4fqcuX+uPO3YliXQocB0POnLxNAgMBAAGjMjAwMB0GA1Ud
DgQWBBTRjL8pQIiOj7wJB4c27pLAXFm0kTAPBgNVHRMBAf8EBTADAQH/MA0GCSqG
SIb3DQEBCwUAA4IBAQB6R20rIc4QSQ3oIq4Vm0hg5uldQH4xltxqcgFAt5Tvpnuw
aUU1PfYd5FV8/m8/jBjR6NFsQsO4De46bPyRaQ6dpp4k8Plu0K9kaBzHpy8T+FwA
Dj1vNVcTm64z8F8PG1LsHzeKiTpvwcyOBYWm4kN04BDWneWzwOegUuosyvmGGgS5
ZYCQlwrtiXTicjkpfrJk4iQ3EQvFfvnR0H3h6u0w+RANrX/0TSE5CCk6ndboE6PZ
ZQxSKpjOh0uXtyseihY5U2nFOhfQIKsKpg14NLcBOOhqbpeMNY5rhi3XU8zQE7f5
QOdyp5v2IfhUwEyS5k0hVngr7GO414v0xSfAsMbh
-----END CERTIFICATE-----
)PEM";
bridge::CertificateCheck check(std::string_view pem, const char *host) {
  return bridge::check_certificate(
      bridge::compat::span(reinterpret_cast<const std::uint8_t *>(pem.data()), pem.size()), host);
}
} // namespace

TEST_CASE("Certificate validity window is reported separately from trust and hostname") {
  const auto expired = check(expiredPem, "expired.test");
  REQUIRE((expired.flags & 4U) != 0);
  REQUIRE((expired.flags & 2U) == 0);
  const auto valid = check(validPem, "valid.test");
  REQUIRE((valid.flags & 4U) == 0);
  REQUIRE((valid.flags & 2U) == 0);
  const auto mismatch = check(validPem, "other.test");
  REQUIRE((mismatch.flags & 4U) == 0);
  REQUIRE((mismatch.flags & 2U) != 0);
}
