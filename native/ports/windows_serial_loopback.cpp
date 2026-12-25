#include "windows_loopback.hpp"
#include <cstdio>

int main(int argc, char **argv) {
  using namespace bridge::ports;
  if (argc != 3 || !test::dedicated_loopback(argv[1], argv[2])) {
    std::fputs("Requires --confirm-dedicated-loopback COM<n> on an isolated TX/RX loopback.\n", stderr);
    return 2;
  }
  auto port = admit_windows_serial(argv[2]);
  if (!port || admit_windows_serial(argv[2])) {
    std::fputs("Exclusive COM admission failed.\n", stderr);
    return 1;
  }
  if (const auto *failure = test::check_loopback(*port)) {
    std::fprintf(stderr, "COM loopback failed at %s.\n", failure);
    return 1;
  }
  if (!admit_windows_serial(argv[2])) {
    std::fputs("COM reacquisition failed.\n", stderr);
    return 1;
  }
  std::puts("Local COM loopback passed.");
  return 0;
}
