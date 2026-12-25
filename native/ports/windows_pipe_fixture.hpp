#pragma once
#include "windows_comm.hpp"
#include <catch2/catch_test_macros.hpp>
#include <string>
#include <utility>

namespace bridge::ports::test {
struct Pipe {
  HANDLE peer = INVALID_HANDLE_VALUE, client = INVALID_HANDLE_VALUE;
  DCB state{};
  COMMTIMEOUTS timing{};
  unsigned acquires = 0, states = 0, timings = 0;
  bool wrong_type = false, reject_state = false, reject_timeout = false;
  bool ignore_line = false;
  inline static thread_local Pipe *current = nullptr;

  Pipe() {
    const auto path = L"\\\\.\\pipe\\bridge-com-test-" + std::to_wstring(GetCurrentProcessId()) +
                      L"-" + std::to_wstring(GetTickCount64());
    peer = CreateNamedPipeW(path.c_str(), PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
        1, 4096, 4096, 1000, nullptr);
    REQUIRE(peer != INVALID_HANDLE_VALUE);
    client = CreateFileW(path.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr,
                         OPEN_EXISTING, FILE_FLAG_OVERLAPPED, nullptr);
    REQUIRE(client != INVALID_HANDLE_VALUE);
    state.DCBlength = sizeof(state);
    state.BaudRate = 9600;
    state.ByteSize = 8;
    state.fNull = TRUE;
    state.fInX = TRUE;
    timing.ReadIntervalTimeout = 12;
    timing.WriteTotalTimeoutConstant = 1234;
    current = this;
  }
  Pipe(const Pipe &) = delete;
  Pipe &operator=(const Pipe &) = delete;
  ~Pipe() {
    current = nullptr;
    if (client != INVALID_HANDLE_VALUE) (void)CloseHandle(client);
    if (peer != INVALID_HANDLE_VALUE) (void)CloseHandle(peer);
  }
  void hangup() {
    REQUIRE(CloseHandle(peer));
    peer = INVALID_HANDLE_VALUE;
  }
  static HANDLE WINAPI acquire(LPCWSTR path, DWORD access, DWORD share, LPSECURITY_ATTRIBUTES sa,
                               DWORD mode, DWORD flags, HANDLE prototype) {
    auto &p = *current;
    ++p.acquires;
    if (std::wstring_view(path) != L"\\\\.\\COM107" || access != (GENERIC_READ | GENERIC_WRITE) ||
        share || sa || mode != OPEN_EXISTING || flags != FILE_FLAG_OVERLAPPED || prototype)
      return INVALID_HANDLE_VALUE;
    return std::exchange(p.client, INVALID_HANDLE_VALUE);
  }
  static DWORD WINAPI type(HANDLE) { return current->wrong_type ? FILE_TYPE_PIPE : FILE_TYPE_CHAR; }
  static BOOL WINAPI get(HANDLE, LPDCB out) {
    if (out->DCBlength != sizeof(*out)) return FALSE;
    *out = current->state;
    return TRUE;
  }
  static BOOL WINAPI set(HANDLE, LPDCB value) {
    ++current->states;
    if (current->reject_state) return FALSE;
    current->state = *value;
    if (current->ignore_line) current->state.ByteSize = 8;
    return TRUE;
  }
  static BOOL WINAPI timeouts(HANDLE, LPCOMMTIMEOUTS out) {
    *out = current->timing;
    return TRUE;
  }
  static BOOL WINAPI set_timeouts(HANDLE, LPCOMMTIMEOUTS value) {
    ++current->timings;
    if (std::exchange(current->reject_timeout, false)) return FALSE;
    current->timing = *value;
    return TRUE;
  }
  detail::CommApi api() { return {acquire, type, get, set, timeouts, set_timeouts}; }
  std::unique_ptr<Backend> admit() { return detail::admit_com("COM107", api()); }
};
} // namespace bridge::ports::test
