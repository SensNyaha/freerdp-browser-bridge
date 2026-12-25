#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <charconv>
#include <cstdio>
#include <cstdint>
#include <string_view>
#include <windows.h>
int main(int argc, char **argv) {
  if (argc != 2) return 2;
  std::uint32_t pid = 0;const std::string_view text(argv[1]);
  const auto parsed = std::from_chars(text.data(), text.data() + text.size(), pid);
  if (!pid || parsed.ec != std::errc{} || parsed.ptr != text.data() + text.size()) return 2;
  const auto process = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!process) return 3;
  if (std::printf("{\"ready\":true,\"pid\":%u}\n", pid) < 0 || std::fflush(stdout)) { CloseHandle(process);return 3; }
  const auto wait = WaitForSingleObject(process, 5000);
  const auto closed = CloseHandle(process);
  if (wait != WAIT_OBJECT_0 || !closed) return 4;
  return std::puts("{\"joined\":true}") < 0 ? 3 : 0;
}
