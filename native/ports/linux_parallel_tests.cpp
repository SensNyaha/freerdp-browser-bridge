#include "parallel_fixture.hpp"
#include "rdpdr_wire.hpp"
#include <algorithm>
#include <array>
#include <sys/wait.h>

using namespace bridge::ports;
using test::ParallelPeer;

TEST_CASE("Linux parallel device names cannot redirect to other devices or escape /dev", "[host-ports]") {
  REQUIRE(valid_parallel_path("/dev/parport0"));
  REQUIRE(valid_parallel_path("/dev/parport15"));
  ParallelPeer p;
  for (const auto *name : {"", "/", "/dev/null", "parport3", "/dev/parport", "/dev/parport16",
                           "/dev/parport-1", "/dev/parport03", "/dev/parport3/", "/dev/parport3x",
                           "/dev/../dev/parport3", "/dev/lp0", "/dev//parport3", "/dev/tty0"}) {
    REQUIRE_FALSE(valid_parallel_path(name));
    REQUIRE_FALSE(p.admit(name));
  }
  REQUIRE_FALSE(p.admit(std::string_view("/dev/parport3\0", 14)));
  REQUIRE(p.acquired == 0);
}

TEST_CASE("Linux parallel claim failures close the descriptor without releasing another claim", "[host-ports]") {
  ParallelPeer p;
  SECTION("blocking descriptor") { REQUIRE(::fcntl(p.device, F_SETFL, 0) == 0); }
  SECTION("inheritable descriptor") { REQUIRE(::fcntl(p.device, F_SETFD, 0) == 0); }
  SECTION("exclusive registration denied") { p.deny_exclusive = true; }
  SECTION("claim denied") { p.deny_claim = true; }
  const int fd = p.device;
  REQUIRE_FALSE(p.admit());
  REQUIRE(p.acquired == 1);
  REQUIRE(p.exclusive == (p.deny_exclusive || p.deny_claim ? 1 : 0));
  REQUIRE(p.claims == (p.deny_claim ? 1 : 0));
  REQUIRE(p.releases == 0);
  REQUIRE(::fcntl(fd, F_GETFD) == -1);
  REQUIRE(errno == EBADF);
}

TEST_CASE("Linux parallel RDPDR wire uses the claimed descriptor until session shutdown", "[host-ports]") {
  ParallelPeer p;
  const auto fd = p.device;
  auto backend = p.admit();
  REQUIRE(backend);
  REQUIRE(p.claims == 1);
  using rdpdr::Status;
  using Header = std::array<std::uint8_t, 32>;
  std::array<std::uint8_t, 40> out{};
  rdpdr::Wire wire(*backend, rdpdr::Kind::parallel);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::sharing_violation);
  REQUIRE(wire.request(14, 1, Header{}, out).status == Status::not_supported);
  REQUIRE(wire.request(3, 1, Header{8}, out).size == 4);
  REQUIRE(out[0] == 0);
  std::array<std::uint8_t, 37> write{5};
  const std::array<std::uint8_t, 5> payload{0x00, 13, 10, 0x80, 0xff};
  std::copy(payload.begin(), payload.end(), write.begin() + 32);
  REQUIRE(wire.request(4, 1, write, out).status == Status::success);
  REQUIRE(out[0] == 5);
  std::array<std::uint8_t, 5> received{};
  REQUIRE(::read(p.peer, received.data(), received.size()) == 5);
  REQUIRE(received == payload);
  REQUIRE(::write(p.peer, payload.data(), payload.size()) == 5);
  REQUIRE(wire.request(3, 1, Header{8}, out).size == 9);
  REQUIRE(std::equal(payload.begin(), payload.end(), out.begin() + 4));
  REQUIRE(wire.request(2, 1, Header{}, out).status == Status::success);
  REQUIRE(p.releases == 0);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(wire.request(4, 1, write, out).status == Status::invalid_handle);
  REQUIRE(p.claims == 1);
  wire.shutdown();
  REQUIRE(p.releases == 1);
  REQUIRE(::fcntl(fd, F_GETFD) == -1);
  REQUIRE_FALSE(backend->open().file_id);
  backend->request_stop();
  REQUIRE(p.releases == 1);
}

TEST_CASE("Linux stalled parallel claim fails closed in an isolated process", "[host-ports]") {
  ParallelPeer p;
  p.stall = true;
  int marker[2]{};
  REQUIRE(::pipe2(marker, O_CLOEXEC) == 0);
  const auto child = ::fork();
  if (!child) {
    ::alarm(6);
    (void)::close(marker[0]);
    if (::dup2(marker[1], STDOUT_FILENO) < 0) ::_exit(1);
    (void)p.admit();
    ::_exit(2);
  }
  REQUIRE(child > 0);
  (void)::close(marker[1]);
  int status = 0;
  REQUIRE(::waitpid(child, &status, 0) == child);
  REQUIRE(WIFEXITED(status));
  REQUIRE(WEXITSTATUS(status) == 205);
  char bytes[32]{};
  const auto length = ::read(marker[0], bytes, sizeof(bytes));
  (void)::close(marker[0]);
  REQUIRE(length == 21);
  REQUIRE(std::string_view(bytes, 21) == "simulated ppdev stall");
}
