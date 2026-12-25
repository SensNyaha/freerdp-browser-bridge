#pragma once
#include "windows_serial.hpp"
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>

namespace bridge::ports::detail {
// Internal Win32 boundary. Pipe tests keep real overlapped IO. An isolated
// child can substitute cancellation to simulate a non-responsive driver.
struct CommApi {
  decltype(&CreateFileW) acquire = CreateFileW;
  decltype(&GetFileType) type = GetFileType;
  decltype(&GetCommState) state = GetCommState;
  decltype(&SetCommState) set_state = SetCommState;
  decltype(&GetCommTimeouts) timeouts = GetCommTimeouts;
  decltype(&SetCommTimeouts) set_timeouts = SetCommTimeouts;
  decltype(&CancelIoEx) cancel = CancelIoEx;
};
std::unique_ptr<Backend> admit_com(std::string_view path, CommApi api) noexcept;
} // namespace bridge::ports::detail
