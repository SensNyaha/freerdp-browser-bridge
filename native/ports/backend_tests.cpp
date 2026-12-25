#include "backend.hpp"
#include <catch2/catch_test_macros.hpp>

using namespace bridge::ports;

TEST_CASE("Refusing port backend opens nothing and fails every operation", "[host-ports]") {
  RefusingBackend backend;
  std::uint8_t buffer[8]{};
  REQUIRE(backend.open().outcome == Outcome::failed);
  REQUIRE(backend.open().file_id == 0);
  REQUIRE(backend.read(1, buffer).outcome == Outcome::failed);
  REQUIRE(backend.read(1, buffer).bytes == 0);
  REQUIRE(backend.write(1, buffer).outcome == Outcome::failed);
  REQUIRE(backend.write(1, buffer).bytes == 0);
  REQUIRE(backend.close(1) == Outcome::failed);
  REQUIRE(backend.control(1, Control::get_baud, buffer, buffer).outcome == Outcome::failed);
  REQUIRE(backend.control(1, Control::get_baud, buffer, buffer).bytes == 0);
  backend.request_stop(); // Idempotent; no port state exists.
  REQUIRE(backend.read(1, buffer).outcome == Outcome::failed);
}
