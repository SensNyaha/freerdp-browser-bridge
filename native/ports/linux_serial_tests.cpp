#include "linux_serial.hpp"
#include "rdpdr_wire.hpp"
#include <algorithm>
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <cstdio>
#include "pty_fixture.hpp"
#include <thread>

using namespace bridge::ports;
using namespace bridge::ports::rdpdr;
namespace {
using bridge::ports::test::Peer;
using bridge::ports::test::flags;
using bridge::ports::test::readable;
using Header = std::array<std::uint8_t, 32>;
using Buffer = std::array<std::uint8_t, 64>;
}

TEST_CASE("Serial wire exchanges binary data with a Linux PTY and restores the terminal",
          "[host-ports][pty]") {
  Peer peer;
  const int fd = peer.slave();
  {
    LinuxSerial backend(fd);
    termios before{};
    REQUIRE(::tcgetattr(fd, &before) == 0);
    Wire wire(backend, Kind::serial);
    Buffer out{};
    REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
    REQUIRE(out[0] == 1);
    REQUIRE(wire.request(3, 1, Header{8}, out).size == 4);
    REQUIRE(out[0] == 0);
    const std::array<std::uint8_t, 6> binary{0, 3, 10, 13, 0x80, 0xff};
    REQUIRE(::write(peer.master, binary.data(), binary.size()) == 6);
    readable(fd);
    REQUIRE(wire.request(3, 1, Header{8}, out).size == 10);
    REQUIRE(out[0] == 6);
    REQUIRE(std::equal(binary.begin(), binary.end(), out.begin() + 4));
    std::array<std::uint8_t, 38> packet{6};
    std::copy(binary.begin(), binary.end(), packet.begin() + 32);
    REQUIRE(wire.request(4, 1, packet, out).status == Status::success);
    REQUIRE(out[0] == 6);
    readable(peer.master);
    Buffer received{};
    REQUIRE(::read(peer.master, received.data(), received.size()) == 6);
    REQUIRE(std::equal(binary.begin(), binary.end(), received.begin()));

    std::array<std::uint8_t, 36> set{};
    set[4] = 4;
    set[8] = 4;
    set[10] = 0x1b;
    set[32] = 1;
    REQUIRE(wire.request(14, 1, set, out).status == Status::io_device_error);
    set[32] = 0;
    set[33] = 75; // 19200 baud
    REQUIRE(wire.request(14, 1, set, out).status == Status::success);
    Header get{4};
    get[8] = 0x50;
    get[10] = 0x1b;
    REQUIRE(wire.request(14, 1, get, out).size == 8);
    REQUIRE(out[5] == 75);
    termios after{};
    REQUIRE(::tcgetattr(fd, &after) == 0);
    REQUIRE(::cfgetospeed(&after) == B19200);
    REQUIRE(wire.request(2, 1, Header{}, out).status == Status::success);
    REQUIRE(::tcgetattr(fd, &after) == 0);
    REQUIRE(after.c_lflag == before.c_lflag);
    REQUIRE(after.c_iflag == before.c_iflag);
    REQUIRE(after.c_oflag == before.c_oflag);
    REQUIRE(after.c_cflag == before.c_cflag);
    REQUIRE(::cfgetospeed(&after) == ::cfgetospeed(&before));
    REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
    REQUIRE(out[0] == 2);
    REQUIRE(wire.request(4, 1, packet, out).status == Status::invalid_handle);
    peer.hangup();
    REQUIRE(wire.request(3, 2, Header{4}, out).status == Status::io_device_error);
    REQUIRE(wire.request(0, 0, Header{}, out).status == Status::device_not_ready);
  }
  REQUIRE(::fcntl(fd, F_GETFD) == -1);
}

TEST_CASE("Serial backend refuses invalid, blocking, inheritable and non-terminal descriptors",
          "[host-ports][pty]") {
  Peer peer;
  LinuxSerial invalid(-1);
  LinuxSerial blocking(peer.slave(flags & ~O_NONBLOCK));
  LinuxSerial inheritable(peer.slave(flags & ~O_CLOEXEC));
  LinuxSerial other(::open("/dev/null", flags));
  for (auto *port : {&invalid, &blocking, &inheritable, &other})
    REQUIRE(port->open().outcome == Outcome::failed);
}

namespace {
int stalled_get(int, termios *) {
  // Simulate a tty driver that accepts tcgetattr but never returns.
  std::puts("simulated serial synchronous stall");
  std::fflush(stdout);
  std::this_thread::sleep_for(std::chrono::seconds(5));
  return 0;
}
} // namespace

TEST_CASE("Linux serial synchronous termios stall terminates before returning",
          "[.][serial-sync-stall]") {
  Peer peer;
  const int fd = peer.slave();
  detail::SerialApi api;
  api.get = stalled_get;
  LinuxSerial backend(fd, api);
  (void)backend.open();
  FAIL("synchronous termios call returned after the watchdog boundary");
}
