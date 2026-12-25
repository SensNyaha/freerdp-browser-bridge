#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "winspool_api.hpp"
#include <algorithm>
#include <limits>
#include <stdexcept>
#include <vector>
#include <windows.h>
#include <winspool.h>

namespace bridge::printers::spool {
namespace {
using Wide = std::array<wchar_t, 256>;
Wide wide(std::string_view text) {
  if (text.empty() || text.size() > 255 || text.find('\0') != text.npos) throw std::invalid_argument("Invalid print metadata");
  Wide result{};
  const auto n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text.data(), static_cast<int>(text.size()), result.data(), 255);
  if (n <= 0 || n > 255) throw std::invalid_argument("Invalid print metadata");
  return result;
}
HANDLE native(Handle value) noexcept { return reinterpret_cast<HANDLE>(value); }
// Winspool returns pointers inside its output buffer. Bound before dereferencing.
bool same(const std::vector<std::uint8_t> &bytes, const wchar_t *value, const wchar_t *expected, bool ignore_case) noexcept {
  if (!value) return false;
  const auto begin = reinterpret_cast<std::uintptr_t>(bytes.data()), pointer = reinterpret_cast<std::uintptr_t>(value);
  if (pointer < begin || pointer - begin >= bytes.size() || pointer % alignof(wchar_t)) return false;
  const auto available = (bytes.size() - static_cast<std::size_t>(pointer - begin)) / sizeof(wchar_t);
  std::size_t length = 0;
  while (length < available && length <= 255 && value[length]) ++length;
  if (length >= available || length > 255) return false;
  return CompareStringOrdinal(value, static_cast<int>(length), expected, -1, ignore_case ? TRUE : FALSE) == CSTR_EQUAL;
}
constexpr DWORD maximum_metadata = 2U * 1024U * 1024U;
}
Open WindowsApi::open(std::string_view queue) noexcept {
  try {
    auto name = wide(queue);
    PRINTER_DEFAULTSW defaults{};defaults.DesiredAccess = PRINTER_ACCESS_USE;
    PRINTER_OPTIONSW options{};options.cbSize = sizeof(options);options.dwFlags = PRINTER_OPTION_NO_CACHE;
    HANDLE handle = nullptr;
    const bool ok = OpenPrinter2W(name.data(), &handle, &defaults, &options) != FALSE;
    return {ok, reinterpret_cast<Handle>(handle)};
  } catch (...) { return {}; }
}
bool WindowsApi::spooling(Handle handle, std::string_view queue) noexcept {
  try {
    const auto expected = wide(queue);
    DWORD needed = 0;
    if (GetPrinterW(native(handle), 5, nullptr, 0, &needed) || GetLastError() != ERROR_INSUFFICIENT_BUFFER ||
        needed < sizeof(PRINTER_INFO_5W) || needed > maximum_metadata) return false;
    std::vector<std::uint8_t> buffer(needed);
    DWORD returned = 0;
    if (!GetPrinterW(native(handle), 5, buffer.data(), needed, &returned) || returned < sizeof(PRINTER_INFO_5W) || returned > needed) return false;
    buffer.resize(returned);
    const auto *info = reinterpret_cast<const PRINTER_INFO_5W *>(buffer.data());
    return !(info->Attributes & PRINTER_ATTRIBUTE_DIRECT) && same(buffer, info->pPrinterName, expected.data(), true);
  } catch (...) { return false; }
}
std::uint32_t WindowsApi::start(Handle handle, std::string_view document) noexcept {
  try {
    auto name = wide(document);std::array<wchar_t, 4> format{L'R', L'A', L'W', L'\0'};
    DOC_INFO_1W info{};info.pDocName = name.data();info.pDatatype = format.data();
    return StartDocPrinterW(native(handle), 1, reinterpret_cast<LPBYTE>(&info));
  } catch (...) { return 0; }
}
bool WindowsApi::start_page(Handle handle) noexcept { return StartPagePrinter(native(handle)) != FALSE; }
Written WindowsApi::write(Handle handle, compat::span<const std::uint8_t> bytes) noexcept {
  if (bytes.empty() || bytes.size() > maximum_write_bytes) return {};
  DWORD written = 0;
  const bool ok = WritePrinter(native(handle), const_cast<std::uint8_t *>(bytes.data()), static_cast<DWORD>(bytes.size()), &written) != FALSE;
  return {ok, written};
}
bool WindowsApi::end_page(Handle handle) noexcept { return EndPagePrinter(native(handle)) != FALSE; }
bool WindowsApi::end(Handle handle) noexcept { return EndDocPrinter(native(handle)) != FALSE; }
Identity WindowsApi::identity(Handle handle, std::uint32_t id, std::string_view document) noexcept {
  try {
    const auto expected = wide(document);
    DWORD needed = 0;
    if (GetJobW(native(handle), id, 1, nullptr, 0, &needed)) return Identity::unknown;
    const auto error = GetLastError();
    // MS-RPRN 3.1.4.3.2: a non-existent JobId returns ERROR_INVALID_PARAMETER.
    if (error == ERROR_INVALID_PARAMETER) return Identity::absent;
    if (error != ERROR_INSUFFICIENT_BUFFER || needed < sizeof(JOB_INFO_1W) || needed > maximum_metadata) return Identity::unknown;
    std::vector<std::uint8_t> buffer(needed);DWORD returned = 0;
    if (!GetJobW(native(handle), id, 1, buffer.data(), needed, &returned))
      return GetLastError() == ERROR_INVALID_PARAMETER ? Identity::absent : Identity::unknown;
    if (returned < sizeof(JOB_INFO_1W) || returned > needed) return Identity::unknown;
    buffer.resize(returned);
    const auto *info = reinterpret_cast<const JOB_INFO_1W *>(buffer.data());
    if (info->JobId != id || !same(buffer, info->pDocument, expected.data(), false)) return Identity::foreign;
    // A driver-supplied pStatus takes precedence over the numeric flags.
    if (!info->pStatus && (info->Status & (JOB_STATUS_PRINTED | JOB_STATUS_COMPLETE | JOB_STATUS_DELETED))) return Identity::owned_terminal;
    return Identity::owned_active;
  } catch (...) { return Identity::unknown; }
}
bool WindowsApi::cancel(Handle handle) noexcept { return AbortPrinter(native(handle)) != FALSE; }
bool WindowsApi::close(Handle handle) noexcept { return ClosePrinter(native(handle)) != FALSE; }
} // namespace bridge::printers::spool
