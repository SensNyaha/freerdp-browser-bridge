#pragma once
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <mutex>
#include <termios.h>
#include <thread>

namespace bridge::ports::detail {
// Linux tty ioctls, flock, close and driver opens can block indefinitely.
// Every synchronous port operation shares one two-second fail-stop watchdog.
class SerialDeadline {
  using Clock = std::chrono::steady_clock;
  std::mutex mutex_;
  std::condition_variable changed_;
  Clock::time_point deadline_{};
  bool stopping_ = false, armed_ = false;
  std::thread watchdog_;
  [[noreturn]] static void unsafe() noexcept { std::_Exit(205); }
  void monitor() noexcept {
    std::unique_lock lock(mutex_);
    while (!stopping_) {
      if (!armed_) changed_.wait(lock);
      else if (Clock::now() >= deadline_) unsafe();
      else {
        const auto until = deadline_;
        changed_.wait_until(lock, until);
      }
    }
  }
public:
  SerialDeadline() : watchdog_([this] { monitor(); }) {}
  ~SerialDeadline() {
    {
      std::lock_guard lock(mutex_);
      stopping_ = true;
    }
    changed_.notify_one();
    watchdog_.join();
  }
  class Scope {
    SerialDeadline &owner_;
  public:
    explicit Scope(SerialDeadline &owner) : owner_(owner) {
      std::lock_guard lock(owner_.mutex_);
      if (owner_.armed_) unsafe();
      owner_.deadline_ = Clock::now() + std::chrono::seconds(2);
      owner_.armed_ = true;
      owner_.changed_.notify_one();
    }
    Scope(const Scope &) = delete;
    Scope &operator=(const Scope &) = delete;
    ~Scope() {
      std::lock_guard lock(owner_.mutex_);
      if (Clock::now() >= owner_.deadline_) unsafe();
      owner_.armed_ = false;
      owner_.changed_.notify_one();
    }
  };
};
inline SerialDeadline &serial_deadline() {
  static SerialDeadline deadline;
  return deadline;
}
template <typename Function>
auto serial_bounded(Function &&call) -> decltype(call()) {
  SerialDeadline::Scope scope(serial_deadline());
  return call();
}
// Internal termios boundary for tests with a real PTY whose driver stalls.
struct SerialApi {
  int (*get)(int, termios *) = ::tcgetattr;
  int (*set)(int, int, const termios *) = ::tcsetattr;
};
} // namespace bridge::ports::detail
