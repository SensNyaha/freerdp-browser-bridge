#pragma once
#include "backend.hpp"
#include <memory>
#include <string_view>

namespace bridge::ports {
// Only canonical /dev/parportN names corresponding to the Linux ppdev ABI.
bool valid_parallel_path(std::string_view path) noexcept;
class ParallelDeadline;
std::shared_ptr<ParallelDeadline> parallel_deadline();
std::unique_ptr<Backend> admit_linux_parallel(
    std::string_view path, const std::shared_ptr<ParallelDeadline> &deadline) noexcept;

namespace detail {
// Internal boundary for tests with a real nonblocking socket and simulated
// ppdev identity and ioctls. No caller-supplied ioctl or fd crosses IPC.
struct ParallelApi {
  int (*acquire)(const char *name, unsigned index) noexcept;
  int (*claim)(int fd, unsigned long operation) noexcept;
};
std::unique_ptr<Backend> admit_parallel(
    std::string_view path, const std::shared_ptr<ParallelDeadline> &deadline, ParallelApi api) noexcept;
}
} // namespace bridge::ports
