#pragma once
#include "linux_parallel.hpp"
#include <catch2/catch_test_macros.hpp>
#include <fcntl.h>
#include <linux/ppdev.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <unistd.h>
#include <utility>

namespace bridge::ports::test {
// Simulate only ppdev identity and kernel ioctls. The actual descriptor,
// locking, byte transfers, close and deadline belong to the Linux backend.
struct ParallelPeer {
  inline static thread_local ParallelPeer *current = nullptr;
  int device = -1, peer = -1;
  int acquired = 0, exclusive = 0, claims = 0, releases = 0;
  bool deny_exclusive = false, deny_claim = false, stall = false;
  ParallelPeer() {
    int pair[2]{};
    REQUIRE(::socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0, pair) == 0);
    peer = pair[0];
    device = pair[1];
    current = this;
  }
  ParallelPeer(const ParallelPeer &) = delete;
  ParallelPeer &operator=(const ParallelPeer &) = delete;
  ~ParallelPeer() {
    current = nullptr;
    if (device >= 0) (void)::close(device);
    (void)::close(peer);
  }
  static int acquire(const char *name, unsigned index) noexcept {
    auto &p = *current;
    ++p.acquired;
    if (std::string_view(name) != "parport3" || index != 3) return -1;
    return std::exchange(p.device, -1);
  }
  static int claim(int fd, unsigned long op) noexcept {
    if (::fcntl(fd, F_GETFD) < 0) return -1;
    auto &p = *current;
    if (op == PPEXCL && !p.claims && ++p.exclusive == 1) return p.deny_exclusive ? -1 : 0;
    if (op == PPCLAIM && p.exclusive == 1 && ++p.claims == 1) {
      if (p.stall) {
        constexpr char marker[] = "simulated ppdev stall";
        (void)::write(STDOUT_FILENO, marker, sizeof(marker) - 1);
        for (;;) ::pause();
      }
      return p.deny_claim ? -1 : 0;
    }
    if (op == PPRELEASE && p.claims == 1 && ++p.releases == 1) return 0;
    return -1;
  }
  std::unique_ptr<Backend> admit(std::string_view path = "/dev/parport3") {
    return detail::admit_parallel(path, parallel_deadline(), {acquire, claim});
  }
};
} // namespace bridge::ports::test
