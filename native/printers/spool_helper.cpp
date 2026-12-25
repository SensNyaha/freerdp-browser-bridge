#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "spool_helper.hpp"
#include "spool_wire.hpp"
#include <limits>
#include <windows.h>

namespace bridge::printers::spool {
namespace {
bool read(HANDLE pipe, compat::span<std::uint8_t> bytes, bool &clean_eof) {
  bool first = true;
  while (!bytes.empty()) {
    DWORD count = 0;
    const auto ok = ReadFile(pipe, bytes.data(), static_cast<DWORD>(bytes.size()), &count, nullptr);
    if (!ok || !count) {
      const auto error = ok ? ERROR_SUCCESS : GetLastError();
      clean_eof = first && (ok || error == ERROR_BROKEN_PIPE || error == ERROR_NO_DATA);return false;
    }
    if (count > bytes.size()) throw ipc::ProtocolError();
    first = false;bytes = bytes.subspan(count);
  }
  return true;
}
void write(HANDLE pipe, compat::span<const std::uint8_t> bytes) {
  while (!bytes.empty()) {
    DWORD count = 0;
    if (!WriteFile(pipe, bytes.data(), static_cast<DWORD>(bytes.size()), &count, nullptr) || !count || count > bytes.size())
      throw ipc::ProtocolError();
    bytes = bytes.subspan(count);
  }
}
void respond(HANDLE pipe, wire::Op op, std::uint64_t serial, std::uint64_t token, const Result &result) {
  const auto body = wire::encode_result(op, result);
  const auto header = wire::encode_header({op, true, static_cast<std::uint32_t>(body.size()), serial, token});
  write(pipe, header);write(pipe, body);
}
}
int helper_main(Api &api) noexcept {
  try {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    const auto input = GetStdHandle(STD_INPUT_HANDLE), output = GetStdHandle(STD_OUTPUT_HANDLE);
    BOOL in_job = FALSE;
    if (!input || input == INVALID_HANDLE_VALUE || input != output || GetFileType(input) != FILE_TYPE_PIPE ||
        !IsProcessInJob(GetCurrentProcess(), nullptr, &in_job) || !in_job) return 2;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};
    constexpr auto required = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION |
        JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    if (!QueryInformationJobObject(nullptr, JobObjectExtendedLimitInformation, &limits, sizeof(limits), nullptr) ||
        !QueryInformationJobObject(nullptr, JobObjectCpuRateControlInformation, &cpu, sizeof(cpu), nullptr) ||
        (limits.BasicLimitInformation.LimitFlags & required) != required || limits.BasicLimitInformation.ActiveProcessLimit != 1 ||
        limits.ProcessMemoryLimit != helper_memory_bytes || cpu.CpuRate != helper_cpu_rate ||
        cpu.ControlFlags != (JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP)) return 2;
    // Remove inheritance before any library call. The helper starts no children.
    if (!SetHandleInformation(input, HANDLE_FLAG_INHERIT, 0)) return 2;
    Core core(api);
    respond(output, wire::Op::hello, 0, 0, {Outcome::ok});
    std::array<std::uint8_t, wire::header_size> header_bytes{};
    const auto body = std::make_unique<std::array<std::uint8_t, wire::maximum_body>>();
    std::uint64_t expected = 1;
    for (;;) {
      bool clean_eof = false;
      if (!read(input, header_bytes, clean_eof)) return clean_eof && !core.active() ? 0 : 3;
      const auto header = wire::decode_header(header_bytes, false);
      if (!expected || header.serial != expected++) return 3;
      if (!read(input, {body->data(), header.length}, clean_eof)) return 3;
      Result result;
      switch (header.op) {
      case wire::Op::open: {
        ipc::printers::Descriptor descriptor;ipc::printers::Text<64> document;
        wire::decode_open({body->data(), header.length}, descriptor, document);
        result = core.open(header.token, descriptor, document.view());break;
      }
      case wire::Op::write: result = core.write(header.token, {body->data(), header.length});break;
      case wire::Op::finish: result = core.finish(header.token);break;
      case wire::Op::abort: result = core.abort(header.token);break;
      case wire::Op::stop:
        respond(output, header.op, header.serial, 0, {Outcome::ok});
        return core.active() ? 4 : 0; // Process exit is not proof of spool cancellation.
      default: return 3;
      }
      std::fill(body->begin(), body->begin() + header.length, 0);
      result.retired = core.retired();
      respond(output, header.op, header.serial, header.token, result);
    }
  } catch (...) { return 3; }
}
} // namespace bridge::printers::spool
