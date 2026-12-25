#include "linux_parallel.hpp"
#include "rdpdr_wire.hpp"
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <linux/major.h>
#include <linux/parport.h>
#include <linux/ppdev.h>
#include <mutex>
#include <new>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/sysmacros.h>
#include <thread>
#include <unistd.h>

namespace bridge::ports {
// PPCLAIM and some device drivers can block despite O_NONBLOCK. All port
// operations in one worker are serialized. Never detach a thread with an
// outstanding kernel reference to the SDK's borrowed request/response.
class ParallelDeadline {
  using Clock = std::chrono::steady_clock;
  std::mutex mutex_;
  std::condition_variable changed_;
  Clock::time_point deadline_{};
  bool stopping_ = false, armed_ = false;
  std::thread watchdog_;
  void monitor() noexcept {
    std::unique_lock lock(mutex_);
    while (!stopping_) {
      if (!armed_) changed_.wait(lock);
      else if (Clock::now() >= deadline_) std::_Exit(205);
      else {
        const auto until = deadline_;
        changed_.wait_until(lock, until);
      }
    }
  }
public:
  ParallelDeadline() : watchdog_([this] { monitor(); }) {}
  ~ParallelDeadline() {
    {
      std::lock_guard lock(mutex_);
      stopping_ = true;
    }
    changed_.notify_one();
    watchdog_.join();
  }
  class Scope {
    ParallelDeadline &owner_;
  public:
    explicit Scope(ParallelDeadline &owner) : owner_(owner) {
      std::lock_guard lock(owner_.mutex_);
      if (owner_.armed_) std::_Exit(205);
      owner_.deadline_ = Clock::now() + std::chrono::seconds(2);
      owner_.armed_ = true;
      owner_.changed_.notify_one();
    }
    Scope(const Scope &) = delete;
    Scope &operator=(const Scope &) = delete;
    ~Scope() {
      std::lock_guard lock(owner_.mutex_);
      if (Clock::now() >= owner_.deadline_) std::_Exit(205);
      owner_.armed_ = false;
      owner_.changed_.notify_one();
    }
  };
};

std::shared_ptr<ParallelDeadline> parallel_deadline() {
  return std::make_shared<ParallelDeadline>();
}

namespace {
constexpr std::string_view prefix = "/dev/parport";
int device_number(std::string_view path) noexcept {
  if (path.substr(0, prefix.size()) != prefix) return -1;
  path.remove_prefix(prefix.size());
  if (path.empty() || path.size() > 2 || (path.size() > 1 && path.front() == '0')) return -1;
  int number = 0;
  for (const char digit : path) {
    if (digit < '0' || digit > '9') return -1;
    number = number * 10 + (digit - '0');
  }
  return number < PARPORT_MAX ? number : -1;
}

int acquire(const char *name, unsigned index) noexcept {
  const int dir = ::open("/dev", O_DIRECTORY | O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  if (dir < 0) return -1;
  const auto matches = [index](const struct stat &s) {
    return S_ISCHR(s.st_mode) && major(s.st_rdev) == PP_MAJOR && minor(s.st_rdev) == index;
  };
  struct stat expected{}, actual{};
  const int fd = ::fstatat(dir, name, &expected, AT_SYMLINK_NOFOLLOW) == 0 && matches(expected)
      ? ::openat(dir, name, O_RDWR | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW | O_NOCTTY) : -1;
  (void)::close(dir);
  if (fd < 0) return -1;
  if (::fstat(fd, &actual) != 0 || !matches(actual) || actual.st_dev != expected.st_dev ||
      actual.st_ino != expected.st_ino) {
    (void)::close(fd);
    return -1;
  }
  return fd;
}
int claim(int fd, unsigned long operation) noexcept { return ::ioctl(fd, operation); }

class Parallel final : public Backend {
  std::shared_ptr<ParallelDeadline> deadline_;
  const detail::ParallelApi api_;
  int fd_ = -1;
  bool active_ = false;
  static IoResult transfer(ssize_t bytes) noexcept {
    if (bytes >= 0) return {Outcome::ok, static_cast<std::size_t>(bytes)};
    if (errno == EAGAIN || errno == EWOULDBLOCK) return {Outcome::ok, 0};
    return {Outcome::uncertain, 0};
  }
public:
  Parallel(const std::shared_ptr<ParallelDeadline> &deadline, detail::ParallelApi api) noexcept
      : deadline_(deadline), api_(api) {}
  ~Parallel() override { request_stop(); }
  bool admit(const char *name, unsigned index) noexcept {
    ParallelDeadline::Scope bounded(*deadline_);
    const int fd = api_.acquire(name, index);
    if (fd < 0) return false;
    const auto flags = ::fcntl(fd, F_GETFL);
    const auto descriptor = ::fcntl(fd, F_GETFD);
    if (flags < 0 || descriptor < 0 || (flags & O_ACCMODE) != O_RDWR ||
        !(flags & O_NONBLOCK) || !(descriptor & FD_CLOEXEC) ||
        ::flock(fd, LOCK_EX | LOCK_NB) != 0 || api_.claim(fd, PPEXCL) != 0 ||
        api_.claim(fd, PPCLAIM) != 0) {
      (void)::close(fd);
      return false;
    }
    fd_ = fd;
    return true;
  }
  OpenResult open() noexcept override {
    if (fd_ < 0 || active_) return {};
    active_ = true;
    return {Outcome::ok, 1};
  }
  IoResult read(std::uint32_t id, compat::span<std::uint8_t> bytes) noexcept override {
    if (!active_ || id != 1 || bytes.size() > rdpdr::maximum_transfer) return {};
    if (bytes.empty()) return {Outcome::ok, 0};
    ParallelDeadline::Scope bounded(*deadline_);
    return transfer(::read(fd_, bytes.data(), bytes.size()));
  }
  IoResult write(std::uint32_t id, compat::span<const std::uint8_t> bytes) noexcept override {
    if (!active_ || id != 1 || bytes.size() > rdpdr::maximum_transfer) return {};
    if (bytes.empty()) return {Outcome::ok, 0};
    ParallelDeadline::Scope bounded(*deadline_);
    return transfer(::write(fd_, bytes.data(), bytes.size()));
  }
  ControlResult control(std::uint32_t, Control, compat::span<const std::uint8_t>,
                        compat::span<std::uint8_t>) noexcept override { return {}; }
  Outcome close(std::uint32_t id) noexcept override {
    if (!active_ || id != 1) return Outcome::failed;
    active_ = false; // The session keeps the exclusive claim across RDP FileIds.
    return Outcome::ok;
  }
  void request_stop() noexcept override {
    if (fd_ < 0) return;
    ParallelDeadline::Scope bounded(*deadline_);
    active_ = false;
    (void)api_.claim(fd_, PPRELEASE);
    (void)::close(fd_);
    fd_ = -1;
  }
};
} // namespace

bool valid_parallel_path(std::string_view path) noexcept { return device_number(path) >= 0; }

std::unique_ptr<Backend> detail::admit_parallel(
    std::string_view path, const std::shared_ptr<ParallelDeadline> &deadline, ParallelApi api) noexcept {
  const auto index = device_number(path);
  if (index < 0 || !deadline || !api.acquire || !api.claim) return {};
  char name[sizeof("parport00")]{};
  const auto leaf = path.substr(5);
  std::memcpy(name, leaf.data(), leaf.size());
  std::unique_ptr<Parallel> device(new (std::nothrow) Parallel(deadline, api));
  if (!device || !device->admit(name, static_cast<unsigned>(index))) return {};
  return device;
}

std::unique_ptr<Backend> admit_linux_parallel(
    std::string_view path, const std::shared_ptr<ParallelDeadline> &deadline) noexcept {
  return detail::admit_parallel(path, deadline, {acquire, claim});
}
} // namespace bridge::ports
