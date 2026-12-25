#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../../native/printers/spool_helper.hpp"
#include "../../native/printers/spool_wire.hpp"
#include <charconv>
#include <cstdlib>
#include <string>
#include <vector>
#include <windows.h>

namespace {
namespace p = bridge::printers;
namespace s = p::spool;
// The production parser/core with a synthetic API. This executable never links
// winspool or addresses an OS printer; kernel job/pipe controls are real.
class Fake final : public s::Api {
  struct Slot { std::string profile;s::Identity identity = s::Identity::owned_active; };
  std::array<Slot, 17> slots_{};
  std::uint32_t next_ = 1;
  Slot &slot(s::Handle h) noexcept { return slots_[h <= 16 ? h : 0]; }
  static bool caps() noexcept {
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION bounds{};JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};
    return QueryInformationJobObject(nullptr, JobObjectExtendedLimitInformation, &bounds, sizeof(bounds), nullptr) &&
      QueryInformationJobObject(nullptr, JobObjectCpuRateControlInformation, &cpu, sizeof(cpu), nullptr) &&
      (bounds.BasicLimitInformation.LimitFlags & JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE) &&
      bounds.BasicLimitInformation.ActiveProcessLimit == 1 && bounds.ProcessMemoryLimit == 64U * 1024U * 1024U &&
      cpu.ControlFlags == (JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP) && cpu.CpuRate == 2000;
  }
public:
  s::Open open(std::string_view name) noexcept override {
    if (name.substr(0, 6) != "owned-" || name.size() > 255 || next_ > 16) return {};
    if (name == "owned-hang-open") Sleep(INFINITE);
    if (name == "owned-crash-open") std::_Exit(41);
    if (name == "owned-caps" && !caps()) return {};
    if (name == "owned-memory-cap") {
      auto *memory = VirtualAlloc(nullptr, 96U * 1024U * 1024U, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
      if (memory) { (void)VirtualFree(memory, 0, MEM_RELEASE);return {}; }
      if (GetLastError() != ERROR_NOT_ENOUGH_MEMORY && GetLastError() != ERROR_COMMITMENT_LIMIT) return {};
    }
    if (name == "owned-child-cap") {
      std::vector<wchar_t> path(32768);const auto size = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
      if (!size || size >= path.size()) return {};
      auto command = L"\"" + std::wstring(path.data(), size) + L"\"";
      STARTUPINFOW startup{};startup.cb = sizeof(startup);PROCESS_INFORMATION process{};
      if (CreateProcessW(path.data(), command.data(), nullptr, nullptr, FALSE, CREATE_SUSPENDED | CREATE_NO_WINDOW, nullptr, nullptr, &startup, &process)) {
        (void)TerminateProcess(process.hProcess, 2);(void)WaitForSingleObject(process.hProcess, 1000);
        (void)CloseHandle(process.hThread);(void)CloseHandle(process.hProcess);return {};
      }
    }
    const auto handle = next_++;slot(handle).profile.assign(name);return {true, handle};
  }
  bool spooling(s::Handle, std::string_view) noexcept override { return true; }
  std::uint32_t start(s::Handle handle, std::string_view document) noexcept override {
    return s::valid_document(document) && slot(handle).profile != "owned-start-fail" ? static_cast<std::uint32_t>(handle + 100) : 0;
  }
  bool start_page(s::Handle) noexcept override { return true; }
  s::Written write(s::Handle handle, bridge::compat::span<const std::uint8_t> bytes) noexcept override {
    const auto &profile = slot(handle).profile;
    if (profile.substr(0, 16) == "owned-hang-write") {
      if (profile.size() == 49 && profile[16] == ':') {
        const auto suffix = profile.substr(17);
        if (suffix.find_first_not_of("0123456789abcdef") != suffix.npos) return {};
        const auto name = L"Local\\freerdp-bridge-owned-stall-" + std::wstring(suffix.begin(), suffix.end());
        const auto event = OpenEventW(EVENT_MODIFY_STATE, FALSE, name.c_str());
        if (!event || !SetEvent(event)) return {};
        if (!CloseHandle(event)) return {};
      }
      Sleep(INFINITE);
    }
    if (profile == "owned-bad-reply") {
      std::array<std::uint8_t, 32> malformed{};DWORD count = 0;
      if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), malformed.data(), static_cast<DWORD>(malformed.size()), &count, nullptr)) return {};
    }
    if (profile == "owned-impossible-count") return {true, bytes.size() + 1};
    if (profile == "owned-wrong-job" || profile == "owned-wrong-token" || profile == "owned-wrong-serial") {
      const auto header = s::wire::encode_header({s::wire::Op::write, true, 16,
          profile == "owned-wrong-serial" ? 3ULL : 2ULL, profile == "owned-wrong-token" ? 2ULL : 1ULL});
      const auto body = s::wire::encode_result(s::wire::Op::write, {p::Outcome::ok, bytes.size(), profile == "owned-wrong-job" ? 102U : 101U});
      for (const bridge::compat::span<const std::uint8_t> block : {bridge::compat::span<const std::uint8_t>(header), bridge::compat::span<const std::uint8_t>(body)}) {
        DWORD written = 0;
        if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), block.data(), static_cast<DWORD>(block.size()), &written, nullptr) || written != block.size()) return {};
      }
    }
    for (std::size_t i = 0; i < bytes.size(); ++i) if (bytes[i] != static_cast<std::uint8_t>((i * 31 + 17) & 255U)) return {};
    return {profile != "owned-false-write", profile == "owned-partial" ? bytes.size() / 2 : bytes.size()};
  }
  bool end_page(s::Handle) noexcept override { return true; }
  bool end(s::Handle handle) noexcept override { return slot(handle).profile != "owned-finish-fail"; }
  s::Identity identity(s::Handle handle, std::uint32_t, std::string_view) noexcept override {
    if (slot(handle).profile == "owned-foreign") return s::Identity::foreign;
    return slot(handle).identity;
  }
  bool cancel(s::Handle handle) noexcept override {
    if (slot(handle).profile == "owned-hang-cancel") Sleep(INFINITE);
    if (slot(handle).profile == "owned-slow-cancel") Sleep(100);
    if (slot(handle).profile != "owned-ack-only") slot(handle).identity = s::Identity::absent;
    return true;
  }
  bool close(s::Handle handle) noexcept override { return slot(handle).profile != "owned-close-fail"; }
};
}
int wmain(int argc, wchar_t **) {
  if (argc != 1) return 2;
#ifdef BRIDGE_TEST_SPOOL_HELLO_HANG
  Sleep(INFINITE);
#endif
  Fake api;return s::helper_main(api);
}
