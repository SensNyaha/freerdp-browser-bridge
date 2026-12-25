#pragma once
#include <catch2/catch_test_macros.hpp>
#include <cstdlib>
#include <fcntl.h>
#include <poll.h>
#include <string>
#include <unistd.h>
#include <utility>

namespace bridge::ports::test {
constexpr int flags = O_RDWR | O_NOCTTY | O_NONBLOCK | O_CLOEXEC;
struct Peer {
  int master = ::posix_openpt(flags);
  Peer() = default;
  Peer(const Peer &) = delete;
  Peer &operator=(const Peer &) = delete;
  void hangup() noexcept {
    if (master >= 0) (void)::close(std::exchange(master, -1));
  }
  ~Peer() { hangup(); }
  std::string path() const {
    REQUIRE(master >= 0);
    REQUIRE(::grantpt(master) == 0);
    REQUIRE(::unlockpt(master) == 0);
    auto *name = ::ptsname(master);
    REQUIRE(name != nullptr);
    return name;
  }
  int slave(int mode = flags) const {
    const auto name = path();
    const int fd = ::open(name.c_str(), mode);
    REQUIRE(fd >= 0);
    return fd;
  }
};
inline void readable(int fd) {
  pollfd state{fd, POLLIN, 0};
  REQUIRE(::poll(&state, 1, 1000) == 1);
  REQUIRE((state.revents & POLLIN) != 0);
}
} // namespace bridge::ports::test
