#include "windows_comm.hpp"
#include "rdpdr_wire.hpp"
#include <array>
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <mutex>
#include <new>
#include <thread>
#include <utility>

namespace bridge::ports {
unsigned com_number(std::string_view path) noexcept {
  if (path.substr(0, 4) == "\\\\.\\") path.remove_prefix(4);
  if (path.size() < 4 || path.size() > 7 || path.substr(0, 3) != "COM" ||
      path[3] == '0') return 0;
  unsigned number = 0;
  for (const auto digit : path.substr(3)) {
    if (digit < '0' || digit > '9') return 0;
    number = number * 10U + static_cast<unsigned>(digit - '0');
  }
  return number <= 4096 ? number : 0;
}

namespace {
constexpr DWORD io_ms = 100;
constexpr DWORD cancel_ms = 250;
constexpr std::uint32_t token = 1;

// A pending kernel request may still refer to the caller's span and stack.
// Never return those to the SDK if a driver fails to acknowledge cancellation.
[[noreturn]] void unsafe_io() noexcept {
  (void)TerminateProcess(GetCurrentProcess(), 205);
  std::_Exit(205);
}

// Synchronous comm driver calls can block despite overlapped transfer
// timeouts. Every blocked call is bounded by one watchdog; a late call must
// terminate the worker before its stack or SDK buffer can be reused.
class CommDeadline {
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
      else if (Clock::now() >= deadline_) unsafe_io();
      else {
        const auto until = deadline_;
        changed_.wait_until(lock, until);
      }
    }
  }
public:
  CommDeadline() : watchdog_([this] { monitor(); }) {}
  ~CommDeadline() {
    {
      std::lock_guard lock(mutex_);
      stopping_ = true;
    }
    changed_.notify_one();
    watchdog_.join();
  }
  class Scope {
    CommDeadline &owner_;
  public:
    explicit Scope(CommDeadline &owner) : owner_(owner) {
      std::lock_guard lock(owner_.mutex_);
      if (owner_.armed_) unsafe_io();
      owner_.deadline_ = Clock::now() + std::chrono::seconds(2);
      owner_.armed_ = true;
      owner_.changed_.notify_one();
    }
    Scope(const Scope &) = delete;
    Scope &operator=(const Scope &) = delete;
    ~Scope() {
      std::lock_guard lock(owner_.mutex_);
      if (Clock::now() >= owner_.deadline_) unsafe_io();
      owner_.armed_ = false;
      owner_.changed_.notify_one();
    }
  };
};
CommDeadline &comm_deadline() {
  static CommDeadline deadline;
  return deadline;
}

class WindowsSerial final : public Backend {
  const detail::CommApi api_;
  HANDLE port_ = INVALID_HANDLE_VALUE;
  HANDLE event_ = nullptr;
  DCB saved_{};
  COMMTIMEOUTS timeouts_{};
  bool active_ = false, stopped_ = false;

  bool ready(std::uint32_t id) const noexcept {
    return id == token && active_ && !stopped_;
  }
  template <typename Function>
  static auto bounded(Function &&call) -> decltype(call()) {
    CommDeadline::Scope scope(comm_deadline());
    return call();
  }
  IoResult transfer(bool writing, void *data, std::size_t size) noexcept {
    if (size > rdpdr::maximum_transfer) return {};
    if (!size) return {Outcome::ok, 0};
    if (!ResetEvent(event_)) return {Outcome::uncertain, 0};
    OVERLAPPED operation{};
    operation.hEvent = event_;
    DWORD done = 0;
    const auto length = static_cast<DWORD>(size);
    const auto immediate = writing ? WriteFile(port_, data, length, &done, &operation)
                                   : ReadFile(port_, data, length, &done, &operation);
    bool cancelled = false;
    bool cancellation_submitted = false;
    if (!immediate) {
      if (GetLastError() != ERROR_IO_PENDING) return {Outcome::uncertain, 0};
      if (WaitForSingleObject(event_, io_ms) != WAIT_OBJECT_0) {
        cancelled = true;
        cancellation_submitted = api_.cancel(port_, &operation) != FALSE;
        if (!cancellation_submitted && GetLastError() != ERROR_NOT_FOUND) unsafe_io();
        if (WaitForSingleObject(event_, cancel_ms) != WAIT_OBJECT_0) unsafe_io();
      }
    }
    if (!GetOverlappedResult(port_, &operation, &done, FALSE)) {
      const auto error = GetLastError();
      if (error == ERROR_IO_INCOMPLETE) unsafe_io();
      if (cancellation_submitted && error == ERROR_OPERATION_ABORTED)
        return {Outcome::cancelled, 0};
      return {Outcome::uncertain, 0};
    }
    if (cancelled || done > length) return {Outcome::uncertain, 0};
    return {Outcome::ok, done};
  }
  bool restore() noexcept {
    const auto state = bounded([&] { return api_.set_state(port_, &saved_); });
    const auto timing = bounded([&] { return api_.set_timeouts(port_, &timeouts_); });
    return state && timing;
  }
public:
  explicit WindowsSerial(detail::CommApi api) noexcept : api_(api) {}
  ~WindowsSerial() override { request_stop(); }

  bool acquire(unsigned number) noexcept {
    std::array<wchar_t, 12> path{L'\\', L'\\', L'.', L'\\', L'C', L'O', L'M'};
    std::size_t pos = 7;
    for (unsigned divisor = 1000; divisor; divisor /= 10)
      if (number >= divisor) path[pos++] = static_cast<wchar_t>(L'0' + (number / divisor) % 10);
    port_ = bounded([&] {
      return api_.acquire(path.data(), GENERIC_READ | GENERIC_WRITE, 0, nullptr,
                          OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
    });
    if (port_ == INVALID_HANDLE_VALUE ||
        bounded([&] { return api_.type(port_); }) != FILE_TYPE_CHAR) return false;
    saved_.DCBlength = sizeof(saved_);
    if (!bounded([&] { return api_.state(port_, &saved_); }) ||
        !bounded([&] { return api_.timeouts(port_, &timeouts_); })) return false;
    event_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    return event_ != nullptr;
  }
  OpenResult open() noexcept override {
    if (stopped_ || active_) return {};
    DCB raw = saved_;
    raw.fBinary = TRUE;
    raw.fNull = FALSE;
    raw.fErrorChar = FALSE;
    raw.fInX = FALSE;
    raw.fOutX = FALSE;
    raw.fAbortOnError = FALSE;
    COMMTIMEOUTS timing{};
    timing.ReadIntervalTimeout = MAXDWORD; // Poll currently buffered bytes.
    timing.WriteTotalTimeoutConstant = io_ms / 2;
    if (!bounded([&] { return api_.set_state(port_, &raw); }) ||
        !bounded([&] { return api_.set_timeouts(port_, &timing); })) {
      const auto restored = restore();
      if (!restored) request_stop();
      return {restored ? Outcome::failed : Outcome::uncertain, 0};
    }
    active_ = true;
    return {Outcome::ok, token};
  }
  IoResult read(std::uint32_t id, compat::span<std::uint8_t> bytes) noexcept override {
    if (!ready(id)) return {};
    return transfer(false, bytes.data(), bytes.size());
  }
  IoResult write(std::uint32_t id, compat::span<const std::uint8_t> bytes) noexcept override {
    if (!ready(id)) return {};
    return transfer(true, const_cast<std::uint8_t *>(bytes.data()), bytes.size());
  }
  ControlResult control(std::uint32_t id, Control code, compat::span<const std::uint8_t> input,
                        compat::span<std::uint8_t> output) noexcept override {
    if (!ready(id)) return {};
    const bool get_line = code == Control::get_line && input.empty() && output.size() == 3;
    const bool set_line = code == Control::set_line && valid_line(input) && output.empty();
    const bool get = code == Control::get_baud && input.empty() && output.size() == 4;
    const bool set = code == Control::set_baud && input.size() == 4 && output.empty();
    if (!get && !set && !get_line && !set_line) return {};
    DCB current{};
    current.DCBlength = sizeof(current);
    if (!bounded([&] { return api_.state(port_, &current); })) return {Outcome::uncertain, 0};
    if (get_line) {
      output[0] = current.StopBits;
      output[1] = current.Parity;
      output[2] = current.ByteSize;
      return valid_line(output) ? ControlResult{Outcome::ok, 3} : ControlResult{};
    }
    if (get) {
      for (unsigned i = 0; i < 4; ++i)
        output[i] = static_cast<std::uint8_t>(current.BaudRate >> (8U * i));
      return {Outcome::ok, 4};
    }
    if (set_line) {
      current.StopBits = input[0];
      current.Parity = input[1];
      current.fParity = input[1] != NOPARITY;
      current.ByteSize = input[2];
    } else {
      DWORD baud = 0;
      for (unsigned i = 0; i < 4; ++i) baud |= DWORD(input[i]) << (8U * i);
      if (!baud) return {};
      current.BaudRate = baud;
    }
    if (!bounded([&] { return api_.set_state(port_, &current); })) return {Outcome::uncertain, 0};
    DCB actual{};
    actual.DCBlength = sizeof(actual);
    if (!bounded([&] { return api_.state(port_, &actual); }) || actual.BaudRate != current.BaudRate ||
        actual.StopBits != current.StopBits || actual.Parity != current.Parity ||
        actual.ByteSize != current.ByteSize || actual.fParity != current.fParity)
      return {Outcome::uncertain, 0};
    return {Outcome::ok, 0};
  }
  Outcome close(std::uint32_t id) noexcept override {
    if (!ready(id)) return Outcome::failed;
    active_ = false;
    if (restore()) return Outcome::ok;
    request_stop();
    return Outcome::uncertain;
  }
  void request_stop() noexcept override {
    if (stopped_) return;
    stopped_ = true;
    if (std::exchange(active_, false)) (void)restore();
    if (event_ && !bounded([&] { return CloseHandle(event_); })) unsafe_io();
    if (port_ != INVALID_HANDLE_VALUE &&
        !bounded([&] { return CloseHandle(port_); })) unsafe_io();
  }
};
} // namespace

std::unique_ptr<Backend> detail::admit_com(std::string_view path, CommApi api) noexcept {
  const auto number = com_number(path);
  if (!number) return {};
  std::unique_ptr<WindowsSerial> serial(new (std::nothrow) WindowsSerial(api));
  if (!serial || !serial->acquire(number)) return {};
  return serial;
}
std::unique_ptr<Backend> admit_windows_serial(std::string_view path) noexcept {
  return detail::admit_com(path, {});
}
} // namespace bridge::ports
