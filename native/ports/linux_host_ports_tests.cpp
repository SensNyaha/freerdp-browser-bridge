#include "host_ports.hpp"
#include "linux_device.hpp"
#include "pty_fixture.hpp"
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <string>
#include <vector>

using namespace bridge::ports;

namespace {
HostPortPlan plan(const std::vector<HostPortRequest> &requests,
                    const std::vector<std::string> &drives = {}) {
  return plan_host_ports(requests, drives);
}
HostPortRequest request(std::string_view alias, std::string_view path,
                          std::string_view driver = {}, bool permissive = false) {
  return {alias, path, driver, permissive};
}
} // namespace

TEST_CASE("Linux host port plan admits a serial PTY and releases it on plan destruction",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const auto path = peer.path();
  auto first = plan({request("COM1", path)});
  REQUIRE(first);
  REQUIRE(first.failure == HostPortPlanFailure::none);
  REQUIRE(first.ports.size() == 1);
  REQUIRE(first.ports[0].alias == "COM1");
  REQUIRE(first.ports[0].backend);
  REQUIRE(first.ports[0].backend->open().outcome == Outcome::ok);
  REQUIRE(first.ports[0].backend->close(1) == Outcome::ok);
  const auto busy = plan({request("COM1", path)});
  REQUIRE_FALSE(busy);
  REQUIRE(busy.failure == HostPortPlanFailure::admission);
  REQUIRE(busy.ports.empty());
  first.ports.clear();
  auto released = plan({request("COM1", path)});
  REQUIRE(released);
  REQUIRE(released.ports.size() == 1);
}

TEST_CASE("Linux host port plan validates aliases, options and drive collisions before opening",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const auto path = peer.path();
  auto held = admit_linux_serial(path);
  REQUIRE(held.serial);
  const std::array<std::string, 6> invalid_aliases{"", "COM12345", " COM1", "COM1 ", "COM/1",
                                                   "COM.1"};
  for (const auto &alias : invalid_aliases) {
    const auto invalid = plan({request(alias, path)});
    REQUIRE_FALSE(invalid);
    REQUIRE(invalid.failure == HostPortPlanFailure::invalid_alias);
    REQUIRE(invalid.ports.empty());
  }
  const std::array<HostPortRequest, 3> unsupported{
      request("COM1", path, "Serial"), request("COM1", path, "SerCx2"),
      request("COM1", path, {}, true)};
  for (const auto &options : unsupported) {
    const auto refused = plan({options});
    REQUIRE_FALSE(refused);
    REQUIRE(refused.failure == HostPortPlanFailure::unsupported_option);
    REQUIRE(refused.ports.empty());
  }
  const auto duplicate = plan({request("COM1", path), request("com1", path)});
  REQUIRE_FALSE(duplicate);
  REQUIRE(duplicate.failure == HostPortPlanFailure::duplicate_alias);
  REQUIRE(plan({request("COM1", path), request("COM2", path)}).failure ==
          HostPortPlanFailure::duplicate_device);
  REQUIRE(plan({}).failure == HostPortPlanFailure::invalid_count);
  REQUIRE(plan(std::vector<HostPortRequest>(17, request("COM1", path))).failure ==
          HostPortPlanFailure::invalid_count);
  const auto collision = plan({request("COM1", path)}, {"com1"});
  REQUIRE_FALSE(collision);
  REQUIRE(collision.failure == HostPortPlanFailure::drive_collision);
  REQUIRE(collision.ports.empty());
  const auto truncated = plan({request("COM1234", path)}, {"COM12345"});
  REQUIRE_FALSE(truncated);
  REQUIRE(truncated.failure == HostPortPlanFailure::drive_collision);
  // A short name differs from a longer drive name at its NUL position, so it
  // reaches admission and observes the held device instead of colliding.
  const auto distinct_short = plan({request("COM", path)}, {"COM1"});
  REQUIRE_FALSE(distinct_short);
  REQUIRE(distinct_short.failure == HostPortPlanFailure::admission);
  const auto distinct_long = plan({request("COM1234", path)}, {"COM1235"});
  REQUIRE_FALSE(distinct_long);
  REQUIRE(distinct_long.failure == HostPortPlanFailure::admission);
  // Every failed validation left the held descriptor untouched.
  REQUIRE(admit_linux_serial(path).failure == AdmissionFailure::busy);
}

TEST_CASE("Linux host port plan releases earlier admits when a later device fails",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const auto path = peer.path();
  const auto missing = std::string("/dev/bridge-missing-host-port");
  const auto denied = plan({request("COM1", missing)});
  REQUIRE_FALSE(denied);
  REQUIRE(denied.failure == HostPortPlanFailure::admission);
  REQUIRE(denied.ports.empty());
  const auto partial = plan({request("COM1", path), request("COM2", missing)});
  REQUIRE_FALSE(partial);
  REQUIRE(partial.failure == HostPortPlanFailure::admission);
  REQUIRE(partial.ports.empty());
  auto reacquired = admit_linux_serial(path);
  REQUIRE(reacquired.serial);
}

TEST_CASE("Mixed COM and LPT plans validate both classes before opening a device", "[host-ports]") {
  using Reason = HostPortPlanFailure;
  const HostPortRequest lpt{"LPT1", "/dev/parport3", {}, false, rdpdr::Kind::parallel};
  const auto serial = request("lpt1", "/synthetic/unavailable");
  REQUIRE(plan({serial, lpt}).failure == Reason::duplicate_alias);
  REQUIRE(plan({lpt, serial}).failure == Reason::duplicate_alias);
  REQUIRE(plan({lpt, request("COM1", "/dev/parport3")}).failure == Reason::duplicate_device);
  REQUIRE(plan({lpt}, {"lpt1"}).failure == Reason::drive_collision);
  REQUIRE(plan({{"LPT1", "/dev/null", {}, false, rdpdr::Kind::parallel}}).failure == Reason::admission);
  REQUIRE(plan(std::vector<HostPortRequest>(17, lpt)).failure == Reason::invalid_count);
  std::vector<HostPortRequest> ports(16, lpt);
  ports.push_back(serial);
  REQUIRE(plan(ports, std::vector<std::string>(32, "D")).failure == Reason::invalid_count);
  REQUIRE(plan(ports, std::vector<std::string>(31, "D")).failure == Reason::duplicate_alias);
}
