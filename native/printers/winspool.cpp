#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "winspool.hpp"
#include "spool_wire.hpp"
#include "../runtime/process_cpu.hpp"
#include <algorithm>
#include <atomic>
#include <cstdlib>
#include <limits>
#include <stdexcept>
#include <thread>
#include <vector>
#ifdef BRIDGE_TEST_SPOOL_LAUNCH_STALL
#include <cstdio>
#endif
#include <windows.h>
#include <bcrypt.h>
#include <psapi.h>

namespace bridge::printers {
namespace {
namespace wire = spool::wire;
struct Io {};
[[noreturn]] void unsafe_lifetime() noexcept {
  // Never unwind an outstanding OVERLAPPED or process-launch callback.
  (void)TerminateProcess(GetCurrentProcess(), 205);
  std::_Exit(205);
}
class Handle {
  HANDLE value_ = nullptr;
public:
  Handle() = default;
  explicit Handle(HANDLE value) : value_(value) { if (!value || value == INVALID_HANDLE_VALUE) throw Io{}; }
  ~Handle() { reset(); }
  Handle(const Handle &) = delete;
  Handle &operator=(const Handle &) = delete;
  Handle(Handle &&other) noexcept : value_(other.value_) { other.value_ = nullptr; }
  Handle &operator=(Handle &&other) noexcept {
    if (this != &other) { reset();value_ = other.value_;other.value_ = nullptr; }return *this;
  }
  void reset() noexcept { if (value_ && !CloseHandle(value_)) unsafe_lifetime();value_ = nullptr; }
  HANDLE get() const noexcept { return value_; }
};
struct Deadline {
  ULONGLONG end = 0;
  HANDLE stopped = nullptr;
  DWORD remaining() const {
    const auto now = GetTickCount64();
    if (now >= end || (stopped && WaitForSingleObject(stopped, 0) != WAIT_TIMEOUT)) throw Io{};
    return static_cast<DWORD>(std::min<ULONGLONG>(end - now, 50));
  }
};
std::string random_hex() {
  std::array<std::uint8_t, 16> bytes{};
  if (BCryptGenRandom(nullptr, bytes.data(), static_cast<ULONG>(bytes.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0) throw Io{};
  std::string out;out.reserve(32);constexpr char hex[] = "0123456789abcdef";
  for (const auto byte : bytes) { out.push_back(hex[byte >> 4U]);out.push_back(hex[byte & 15U]); }
  bytes.fill(0);return out;
}
struct PrivateAcl {
  alignas(TOKEN_USER) std::array<std::uint8_t, 16384> token_bytes{};
  alignas(ACL) std::array<std::uint8_t, 512> acl_bytes{};
  alignas(SID) std::array<std::uint8_t, SECURITY_MAX_SID_SIZE> system_sid{};
  SECURITY_DESCRIPTOR descriptor{};
  SECURITY_ATTRIBUTES attributes{sizeof(SECURITY_ATTRIBUTES), &descriptor, FALSE};
  PrivateAcl() {
    HANDLE raw = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &raw)) throw Io{};
    const Handle token(raw);DWORD needed = 0;
    if (!GetTokenInformation(token.get(), TokenUser, token_bytes.data(), static_cast<DWORD>(token_bytes.size()), &needed) ||
        needed < sizeof(TOKEN_USER) || needed > token_bytes.size()) throw Io{};
    const auto *user = reinterpret_cast<const TOKEN_USER *>(token_bytes.data());
    const auto pointer = reinterpret_cast<std::uintptr_t>(user->User.Sid), base = reinterpret_cast<std::uintptr_t>(token_bytes.data());
    if (pointer < base || pointer - base > needed || needed - (pointer - base) < 8) throw Io{};
    const auto offset = static_cast<std::size_t>(pointer - base);
    const auto count = token_bytes[offset + 1];
    if (count > SID_MAX_SUB_AUTHORITIES || static_cast<std::size_t>(8 + count * 4) > needed - offset ||
        !IsValidSid(user->User.Sid)) throw Io{};
    DWORD system_size = static_cast<DWORD>(system_sid.size());
    auto *acl = reinterpret_cast<ACL *>(acl_bytes.data());
    if (!CreateWellKnownSid(WinLocalSystemSid, nullptr, system_sid.data(), &system_size) ||
        !InitializeAcl(acl, static_cast<DWORD>(acl_bytes.size()), ACL_REVISION) ||
        !AddAccessAllowedAce(acl, ACL_REVISION, FILE_GENERIC_READ | FILE_GENERIC_WRITE, user->User.Sid) ||
        !AddAccessAllowedAce(acl, ACL_REVISION, FILE_ALL_ACCESS, system_sid.data()) ||
        !InitializeSecurityDescriptor(&descriptor, SECURITY_DESCRIPTOR_REVISION) ||
        !SetSecurityDescriptorDacl(&descriptor, TRUE, acl, FALSE) ||
        !SetSecurityDescriptorControl(&descriptor, SE_DACL_PROTECTED, SE_DACL_PROTECTED)) throw Io{};
  }
};
WinspoolOptions checked(WinspoolOptions value) {
  const auto &path = value.helper_executable;
  if (path.size() < 7 || path.size() > 32760 ||
      !((path[0] >= L'A' && path[0] <= L'Z') || (path[0] >= L'a' && path[0] <= L'z')) ||
      path[1] != L':' || path[2] != L'\\' || path.find(L'"') != path.npos || path.find(L'\0') != path.npos ||
      path.find(L"\\..\\") != path.npos || path.find(L"/../") != path.npos ||
      CompareStringOrdinal(path.data() + path.size() - 4, 4, L".exe", 4, TRUE) != CSTR_EQUAL ||
      value.timeout_ms < 10 || value.timeout_ms > 10000 || value.startup_ms < 1000 || value.startup_ms > 10000)
    throw std::invalid_argument("Invalid host printer backend options");
  for (const auto ch : path) if (ch < 32 || ch == 127) throw std::invalid_argument("Invalid host printer backend options");
  const auto attributes = GetFileAttributesW(path.c_str());
  if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)))
    throw std::invalid_argument("Invalid host printer backend options");
  return value;
}
struct Attributes {
  std::vector<std::max_align_t> storage;
  LPPROC_THREAD_ATTRIBUTE_LIST list = nullptr;
  Attributes() {
    SIZE_T needed = 0;
    if (InitializeProcThreadAttributeList(nullptr, 2, 0, &needed) || GetLastError() != ERROR_INSUFFICIENT_BUFFER || !needed || needed > 16384) throw Io{};
    storage.resize((needed + sizeof(std::max_align_t) - 1) / sizeof(std::max_align_t));
    auto *value = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
    if (!InitializeProcThreadAttributeList(value, 2, 0, &needed)) throw Io{};
    list = value;
  }
  ~Attributes() { if (list) DeleteProcThreadAttributeList(list); }
};
}

struct WinspoolBackend::State {
  struct Slot { std::uint64_t token = 0;std::uint32_t job = 0;bool uncertain = false; };
  WinspoolOptions options;
  std::array<Slot, 16> slots{};
  std::uint64_t next_token = 1, next_serial = 1;
  Handle stop{CreateEventW(nullptr, TRUE, FALSE, nullptr)}, pipe, process, job;
  std::atomic<ULONGLONG> cleanup_end{0};
  bool started = false, retired = false, joined = false, forced = false, closed = false;
  explicit State(WinspoolOptions value) : options(std::move(value)) {}
  Slot *find(std::uint64_t token) noexcept { for (auto &slot : slots) if (token && slot.token == token) return &slot;return nullptr; }
  Deadline deadline(bool cleanup = false) const {
    auto due = GetTickCount64() + options.timeout_ms;
    const auto shared = cleanup_end.load();if (cleanup && shared) due = std::min(due, shared);
    return {due, cleanup ? nullptr : stop.get()};
  }
  void await(OVERLAPPED &overlap, Deadline &limit) {
    try {
      const std::array<HANDLE, 2> events{overlap.hEvent, limit.stopped};
      for (;;) {
        const auto result = WaitForMultipleObjects(limit.stopped ? 2 : 1, events.data(), FALSE, limit.remaining());
        if (result == WAIT_OBJECT_0) return;
        if (result != WAIT_TIMEOUT) throw Io{};
      }
    } catch (...) {
      if (!CancelIoEx(pipe.get(), &overlap) && GetLastError() != ERROR_NOT_FOUND) unsafe_lifetime();
      if (WaitForSingleObject(overlap.hEvent, 250) != WAIT_OBJECT_0) unsafe_lifetime();
      DWORD ignored = 0;
      if (!GetOverlappedResult(pipe.get(), &overlap, &ignored, FALSE) && GetLastError() == ERROR_IO_INCOMPLETE) unsafe_lifetime();
      throw Io{};
    }
  }
  void transfer(bool writing, void *data, DWORD size, Deadline &limit) {
    auto *bytes = static_cast<std::uint8_t *>(data);
    while (size) {
      (void)limit.remaining();
      const Handle event(CreateEventW(nullptr, TRUE, FALSE, nullptr));
      OVERLAPPED overlap{};overlap.hEvent = event.get();
      DWORD count = 0;
      const BOOL immediate = writing ? WriteFile(pipe.get(), bytes, size, &count, &overlap) : ReadFile(pipe.get(), bytes, size, &count, &overlap);
      if (!immediate && GetLastError() != ERROR_IO_PENDING) throw Io{};
      if (!immediate) await(overlap, limit);
      if (!GetOverlappedResult(pipe.get(), &overlap, &count, FALSE)) {
        if (GetLastError() == ERROR_IO_INCOMPLETE) unsafe_lifetime();
        throw Io{};
      }
      if (!count || count > size) throw Io{};
      bytes += count;size -= count;
    }
  }
  void send(compat::span<const std::uint8_t> bytes, Deadline &limit) {
    transfer(true, const_cast<std::uint8_t *>(bytes.data()), static_cast<DWORD>(bytes.size()), limit);
  }
  void receive(compat::span<std::uint8_t> bytes, Deadline &limit) { transfer(false, bytes.data(), static_cast<DWORD>(bytes.size()), limit); }
  spool::Result response(wire::Op op, std::uint64_t serial, std::uint64_t token, Deadline &limit) {
    std::array<std::uint8_t, wire::header_size> bytes{};receive(bytes, limit);
    const auto header = wire::decode_header(bytes, true);
    if (header.op != op || header.serial != serial || header.token != token) throw Io{};
    std::array<std::uint8_t, wire::reply_size> body{};receive(body, limit);
    const auto result = wire::decode_result(op, body);
    if (result.retired) throw Io{};
    return result;
  }
  void retire() noexcept {
    retired = true;
    for (auto &slot : slots) if (slot.token) slot.uncertain = true;
    if (process.get() && !joined) {
      auto result = WaitForSingleObject(process.get(), 0);
      if (result == WAIT_TIMEOUT) {
        forced = true;
        if (!TerminateJobObject(job.get(), 206)) unsafe_lifetime();
        result = WaitForSingleObject(process.get(), 500);
      }
      if (result != WAIT_OBJECT_0) unsafe_lifetime();
      joined = true;
    }
    pipe.reset();
  }
  void launch() {
    if (started || retired || closed) throw Io{};
    started = true;
    Deadline limit{GetTickCount64() + options.startup_ms, stop.get()};
    (void)limit.remaining();
    const auto random = random_hex();
    const std::wstring pipe_name = L"\\\\.\\pipe\\freerdp-bridge-print-" + std::wstring(random.begin(), random.end());
    const auto security = std::make_unique<PrivateAcl>();
    pipe = Handle(CreateNamedPipeW(pipe_name.c_str(), PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE,
        PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, 65536, 65536, 0, &security->attributes));
    // Connect the pair before launching; the child receives only the private
    // client handle. No pipe name or device metadata appears in argv/env.
    Handle connected(CreateFileW(pipe_name.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING,
        SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, nullptr));
    if (!SetHandleInformation(connected.get(), HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)) throw Io{};
    const Handle connected_event(CreateEventW(nullptr, TRUE, FALSE, nullptr));
    OVERLAPPED connection{};connection.hEvent = connected_event.get();
    if (!ConnectNamedPipe(pipe.get(), &connection)) {
      const auto error = GetLastError();
      if (error == ERROR_IO_PENDING) {
        await(connection, limit);DWORD ignored = 0;
        if (!GetOverlappedResult(pipe.get(), &connection, &ignored, FALSE)) {
          if (GetLastError() == ERROR_IO_INCOMPLETE) unsafe_lifetime();
          throw Io{};
        }
      } else if (error != ERROR_PIPE_CONNECTED) throw Io{};
    }
    SECURITY_ATTRIBUTES inherit{sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE};
    Handle sink(CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr));
    job = Handle(CreateJobObjectW(nullptr, nullptr));
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION bounds{};
    bounds.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION |
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    bounds.BasicLimitInformation.ActiveProcessLimit = 1;bounds.ProcessMemoryLimit = spool::helper_memory_bytes;
    JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};cpu.ControlFlags = JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;cpu.CpuRate = spool::helper_cpu_rate;
    if (!SetInformationJobObject(job.get(), JobObjectExtendedLimitInformation, &bounds, sizeof(bounds)) ||
        !SetInformationJobObject(job.get(), JobObjectCpuRateControlInformation, &cpu, sizeof(cpu))) throw Io{};
    Attributes attributes;
    std::array<HANDLE, 2> handles{connected.get(), sink.get()};
    std::array<HANDLE, 1> jobs{job.get()};
    if (!UpdateProcThreadAttribute(attributes.list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles.data(), sizeof(handles), nullptr, nullptr) ||
        !UpdateProcThreadAttribute(attributes.list, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs.data(), sizeof(jobs), nullptr, nullptr)) throw Io{};
    std::vector<wchar_t> windows(32768);
    const auto n = GetWindowsDirectoryW(windows.data(), static_cast<UINT>(windows.size()));
    if (!n || n >= windows.size()) throw Io{};
    std::wstring environment = L"SystemRoot=" + std::wstring(windows.data(), n);
    environment.push_back(0);environment += L"WINDIR=" + std::wstring(windows.data(), n);environment.push_back(0);environment.push_back(0);
    auto command = L"\"" + options.helper_executable + L"\"";
    const auto directory = options.helper_executable.substr(0, options.helper_executable.find_last_of(L"\\/") + 1);
    STARTUPINFOEXW startup{};startup.StartupInfo.cb = sizeof(startup);
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;startup.StartupInfo.hStdInput = startup.StartupInfo.hStdOutput = connected.get();
    startup.StartupInfo.hStdError = sink.get();startup.lpAttributeList = attributes.list;
    PROCESS_INFORMATION information{};BOOL created = FALSE;
    // Job-list assignment is atomic with process creation. A stuck launcher is
    // a fatal worker failure, never a detached callback/orphan suspended child.
    std::thread launcher([&] {
      created = CreateProcessW(options.helper_executable.c_str(), command.data(), nullptr, nullptr, TRUE,
          EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT,
          environment.data(), directory.c_str(), &startup.StartupInfo, &information);
#ifdef BRIDGE_TEST_SPOOL_LAUNCH_STALL
      // Compile-only fixture: emulate a launcher that never returns after
      // creating the suspended child, before the owner adopts its handles.
      if (created) {
        if (std::printf("{\"createdSuspended\":true,\"helperPid\":%lu}\n", static_cast<unsigned long>(GetProcessId(information.hProcess))) < 0 || std::fflush(stdout)) unsafe_lifetime();
        Sleep(INFINITE);
      }
#endif
    });
    DWORD wait = WAIT_TIMEOUT;
    Deadline launch_wait{limit.end, nullptr}; // Join an in-progress launch even after stop.
    try {
      while ((wait = WaitForSingleObject(launcher.native_handle(), launch_wait.remaining())) == WAIT_TIMEOUT) {}
    } catch (...) { unsafe_lifetime(); }
    if (wait != WAIT_OBJECT_0) unsafe_lifetime();
    launcher.join();
    if (!created) throw Io{};
    process = Handle(information.hProcess);const Handle thread(information.hThread);
    connected.reset();sink.reset();
    (void)limit.remaining();
    if (ResumeThread(thread.get()) != 1) throw Io{};
    (void)response(wire::Op::hello, 0, 0, limit);
  }
  spool::Result exchange(wire::Op op, std::uint64_t token, compat::span<const std::uint8_t> body, Deadline &limit) {
    if (!process.get() || retired || !next_serial || WaitForSingleObject(process.get(), 0) != WAIT_TIMEOUT) throw Io{};
    const auto serial = next_serial++;
    const auto header = wire::encode_header({op, false, static_cast<std::uint32_t>(body.size()), serial, token});
    send(header, limit);send(body, limit);return response(op, serial, token, limit);
  }
};
WinspoolBackend::WinspoolBackend(const WinspoolOptions &options) : state_(std::make_unique<State>(checked(options))) {}
WinspoolBackend::~WinspoolBackend() { request_stop();(void)close(); }
void WinspoolBackend::request_stop() noexcept {
  ULONGLONG empty = 0;
  (void)state_->cleanup_end.compare_exchange_strong(empty, GetTickCount64() + state_->options.timeout_ms);
  if (!SetEvent(state_->stop.get())) unsafe_lifetime();
}
OpenResult WinspoolBackend::open(const ipc::printers::Descriptor &descriptor) noexcept {
  State::Slot *slot = nullptr;bool sent = false, authority = false;
  try {
    if (state_->retired || state_->closed || !state_->next_token || WaitForSingleObject(state_->stop.get(), 0) != WAIT_TIMEOUT) return {Outcome::failed};
    const auto body = wire::encode_open(descriptor, "freerdp-bridge-" + random_hex());
    for (auto &entry : state_->slots) if (!entry.token) { slot = &entry;break; }
    if (!slot) return {Outcome::failed};
    slot->token = state_->next_token++;
    authority = true;
    if (!state_->started) state_->launch();
    auto limit = state_->deadline();sent = true;
    const auto result = state_->exchange(wire::Op::open, slot->token, {body.bytes.data(), body.size}, limit);
    if (result.outcome == Outcome::failed) { *slot = {};return {Outcome::failed}; }
    slot->job = result.job;slot->uncertain = result.outcome == Outcome::uncertain || !result.job;return {result.outcome, slot->token};
  } catch (...) {
    if (authority) state_->retire();
    if (!slot || !sent) { if (slot) *slot = {};return {Outcome::failed}; }
    return {Outcome::uncertain, slot->token};
  }
}
WriteResult WinspoolBackend::write(std::uint64_t token, compat::span<const std::uint8_t> bytes) noexcept {
  auto *slot = state_->find(token);
  if (!slot || bytes.empty() || bytes.size() > maximum_write_bytes || state_->closed || state_->retired) return {Outcome::failed};
  try {
    auto limit = state_->deadline();const auto result = state_->exchange(wire::Op::write, token, bytes, limit);
    if (result.job != slot->job || result.bytes > bytes.size()) throw Io{};
    if (result.outcome == Outcome::uncertain) slot->uncertain = true;
    return {result.outcome, result.bytes};
  } catch (...) { state_->retire();return {Outcome::uncertain}; }
}
Outcome WinspoolBackend::finish(std::uint64_t token) noexcept {
  auto *slot = state_->find(token);
  if (!slot || state_->closed) return Outcome::failed;
  if (state_->retired) return Outcome::uncertain;
  try {
    auto limit = state_->deadline();const auto result = state_->exchange(wire::Op::finish, token, {}, limit);
    if (result.job != slot->job) throw Io{};
    if (result.outcome == Outcome::ok) *slot = {};
    else if (result.outcome == Outcome::uncertain) slot->uncertain = true;
    return result.outcome;
  } catch (...) { state_->retire();return Outcome::uncertain; }
}
Outcome WinspoolBackend::abort(std::uint64_t token) noexcept {
  auto *slot = state_->find(token);
  if (!slot || state_->closed) return Outcome::failed;
  if (state_->retired) return Outcome::uncertain;
  try {
    auto limit = state_->deadline(true);const auto result = state_->exchange(wire::Op::abort, token, {}, limit);
    if (result.job != slot->job) throw Io{};
    if (result.outcome == Outcome::ok) *slot = {};
    else if (result.outcome == Outcome::uncertain) slot->uncertain = true;
    return result.outcome;
  } catch (...) { state_->retire();return Outcome::uncertain; }
}
bool WinspoolBackend::close() noexcept {
  if (state_->closed) return !state_->retired && (!state_->started || state_->joined);
  state_->closed = true;
  if (!state_->started) return true;
  if (state_->retired) { state_->retire();return false; }
  try {
    auto limit = state_->deadline(true);
    (void)state_->exchange(wire::Op::stop, 0, {}, limit);
    DWORD wait = WAIT_TIMEOUT;
    while ((wait = WaitForSingleObject(state_->process.get(), limit.remaining())) == WAIT_TIMEOUT) {}
    DWORD code = 0;
    if (wait != WAIT_OBJECT_0 || !GetExitCodeProcess(state_->process.get(), &code)) throw Io{};
    state_->joined = true;state_->pipe.reset();
    if (code) { state_->retired = true;for (auto &slot : state_->slots) if (slot.token) slot.uncertain = true;return false; }
    return true;
  } catch (...) { state_->retire();return false; }
}
WinspoolSnapshot WinspoolBackend::snapshot() const noexcept {
  WinspoolSnapshot out;
  out.supported = true;
  for (const auto &slot : state_->slots) if (slot.token) {
    ++out.retained;
    if (slot.uncertain) ++out.uncertain_jobs;
  }
  out.helper_pid = state_->process.get() ? GetProcessId(state_->process.get()) : 0;
  out.started = state_->started;out.retired = state_->retired;out.joined = state_->joined;out.forced = state_->forced;
  if (!state_->job.get() && !state_->process.get()) {
    out.resource_sample_valid = true;
    return out;
  }
  const auto process_state = state_->process.get()
      ? WaitForSingleObject(state_->process.get(), 0)
      : WAIT_FAILED;
  if (process_state == WAIT_TIMEOUT) {
    // The exact process handle is authoritative while the helper is live.
    // Some Windows builds reject job accounting queries during active IO.
    FILETIME created{}, exited{}, kernel{}, user{};
    if (!GetProcessTimes(state_->process.get(), &created, &exited, &kernel, &user)) {
      out.resource_error = GetLastError();
      return out;
    }
    const auto cpu = bridge::runtime::process_cpu_micros(
        (static_cast<std::uint64_t>(kernel.dwHighDateTime) << 32) | kernel.dwLowDateTime,
        (static_cast<std::uint64_t>(user.dwHighDateTime) << 32) | user.dwLowDateTime);
    if (!cpu) {
      out.resource_error = ERROR_ARITHMETIC_OVERFLOW;
      return out;
    }
    out.helper_cpu_micros = *cpu;
    PROCESS_MEMORY_COUNTERS memory{};
    memory.cb = sizeof(memory);
    if (!GetProcessMemoryInfo(state_->process.get(), &memory, sizeof(memory))) {
      out.resource_error = GetLastError();
      return out;
    }
    if (!memory.WorkingSetSize || memory.WorkingSetSize > 9007199254740991ULL) {
      out.resource_error = ERROR_INVALID_DATA;
      return out;
    }
    out.helper_working_set_bytes = static_cast<std::uint64_t>(memory.WorkingSetSize);
  } else if (process_state == WAIT_OBJECT_0 || !state_->process.get()) {
    // Job accounting retains the helper's final CPU after process exit.
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
    if (!QueryInformationJobObject(state_->job.get(), JobObjectBasicAccountingInformation,
                                   &accounting, sizeof(accounting), nullptr)) {
      out.resource_error = GetLastError();
      return out;
    }
    if (accounting.TotalKernelTime.QuadPart < 0 || accounting.TotalUserTime.QuadPart < 0 ||
        (!state_->process.get() && accounting.ActiveProcesses)) {
      out.resource_error = ERROR_INVALID_DATA;
      return out;
    }
    const auto cpu = bridge::runtime::process_cpu_micros(
        static_cast<std::uint64_t>(accounting.TotalKernelTime.QuadPart),
        static_cast<std::uint64_t>(accounting.TotalUserTime.QuadPart));
    if (!cpu) {
      out.resource_error = ERROR_ARITHMETIC_OVERFLOW;
      return out;
    }
    out.helper_cpu_micros = *cpu;
  } else {
    out.resource_error = ERROR_INVALID_DATA;
    return out;
  }
  out.resource_sample_valid = true;
  return out;
}
} // namespace bridge::printers
