#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../../native/printers/winspool.hpp"
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <string_view>
#include <thread>
#include <vector>
#include <windows.h>
#include <bcrypt.h>
namespace {
std::string nonce() {
  std::array<std::uint8_t, 16> bytes{};
  if (BCryptGenRandom(nullptr, bytes.data(), static_cast<ULONG>(bytes.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0) return {};
  std::string out;constexpr char hex[] = "0123456789abcdef";
  for (const auto b : bytes) { out += hex[b >> 4U];out += hex[b & 15U]; }return out;
}
}
int wmain(int argc, wchar_t **argv) {
  if (argc != 3) return 2;
  const std::wstring_view mode(argv[2]);
  const std::array<std::wstring_view, 29> modes{L"normal",L"caps",L"memory-cap",L"child-cap",L"partial",L"false-write",L"finish-fail",L"close-fail",L"foreign",L"ack-only",L"hang-open",L"hang-write",L"hang-cancel",L"crash-open",L"bad-reply",L"wrong-job",L"interrupt",L"slots",L"stopped",L"parent-death",L"actual-missing",L"hello-hang",L"invalid-metadata",L"shutdown-deadline",L"impossible-count",L"wrong-token",L"wrong-serial",L"slow-cleanup",L"start-fail"};
  if (std::find(modes.begin(), modes.end(), mode) == modes.end()) return 2;
  const auto key = nonce();if (key.empty()) return 3;
  std::string queue = "owned-";
  for (const auto ch : mode) queue += static_cast<char>(ch);
  if (mode == L"interrupt") queue = "owned-hang-write";
  if (mode == L"slots" || mode == L"hello-hang" || mode == L"stopped" || mode == L"invalid-metadata") queue = "owned-normal";
  if (mode == L"shutdown-deadline") queue = "owned-hang-cancel";
  if (mode == L"slow-cleanup") queue = "owned-slow-cancel";
  if (mode == L"actual-missing") queue = "BridgeOwnedAbsent-" + key;
  if (mode == L"parent-death") queue = "owned-hang-write:" + key;
  namespace p = bridge::printers;
  p::WinspoolOptions options;options.helper_executable = argv[1];options.timeout_ms = mode == L"parent-death" ? 10000 : mode == L"interrupt" ? 1000 : 250;options.startup_ms = 1000;
  p::WinspoolBackend backend(options);
  if (mode == L"stopped") backend.request_stop();
  const bool many = mode == L"slots" || mode == L"shutdown-deadline" || mode == L"slow-cleanup";
  bridge::ipc::printers::Selection selection{};selection.count = 1;selection.max_active_jobs = many ? 16 : 1;
  selection.max_job_bytes = 65536;selection.max_total_bytes = 1048576;
  selection.printers[0].name.assign("Owned");selection.printers[0].queue.assign(queue);selection.printers[0].driver.assign("Generic");
  p::Jobs jobs(selection, backend);
  const auto start = std::chrono::steady_clock::now();
  const auto opened = jobs.open(0);
  const auto active_state = backend.snapshot();
  std::size_t admitted = opened.status == p::Status::ok ? 1 : 0;
  if (mode == L"invalid-metadata") {
    auto invalid = selection.printers[0];invalid.queue.assign("Owned, XcvPort FILE:");
    if (backend.open(invalid).outcome != p::Outcome::failed || backend.snapshot().retired) return 3;
  }
  p::Result written{p::Status::invalid}, finished{p::Status::invalid}, canceled{p::Status::invalid};
  auto bytes = std::make_unique<std::array<std::uint8_t, 65536>>();
  for (std::size_t i = 0; i < bytes->size(); ++i) (*bytes)[i] = static_cast<std::uint8_t>((i * 31 + 17) & 255U);
  if (mode == L"parent-death" && opened.status == p::Status::ok) {
    const auto name = L"Local\\freerdp-bridge-owned-stall-" + std::wstring(key.begin(), key.end());
    const auto event = CreateEventW(nullptr, TRUE, FALSE, name.c_str());
    if (!event || GetLastError() == ERROR_ALREADY_EXISTS) return 3;
    const auto state = backend.snapshot();
    const auto helper_pid = state.helper_pid;
    std::thread writer([&] { (void)jobs.write(0, opened.id, *bytes); });
    if (WaitForSingleObject(event, 2000) != WAIT_OBJECT_0) {
      backend.request_stop();writer.join();CloseHandle(event);return 3;
    }
    if (std::printf("{\"entered\":true,\"helperPid\":%u,\"resourceSampleValid\":%s,\"resourceError\":%u,\"helperWorkingSetBytes\":%llu,\"helperCpuMicros\":%llu,\"uncertainJobs\":%zu}\n", helper_pid,
                    state.resource_sample_valid ? "true" : "false",
                    state.resource_error,
                    static_cast<unsigned long long>(state.helper_working_set_bytes),
                    static_cast<unsigned long long>(state.helper_cpu_micros), state.uncertain_jobs) < 0 || std::fflush(stdout)) std::_Exit(3);
    (void)std::getchar();
    std::_Exit(0); // Deliberate process death with a blocked helper and live IO.
  }
  std::thread stopper;
  if (mode == L"interrupt" && opened.status == p::Status::ok)
    stopper = std::thread([&] { std::this_thread::sleep_for(std::chrono::milliseconds(50));backend.request_stop(); });
  if (many) {
    for (unsigned i = 1; i < 16 && opened.status == p::Status::ok; ++i)
      if (jobs.open(0).status == p::Status::ok) ++admitted;
  } else if (opened.status == p::Status::ok && mode != L"foreign" && mode != L"ack-only" && mode != L"hang-cancel") {
    written = jobs.write(0, opened.id, *bytes);
    if (written.status == p::Status::ok) finished = jobs.finish(0, opened.id);
  }
  if (!many && opened.id && jobs.snapshot().active_jobs) canceled = jobs.cancel(0, opened.id);
  const auto cleanup_start = std::chrono::steady_clock::now();
  backend.request_stop();const auto shutdown = jobs.shutdown();
  if (stopper.joinable()) stopper.join();
  const auto closed = backend.close();const auto state = backend.snapshot();const auto result = jobs.snapshot();
  const auto shutdown_ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - cleanup_start).count();
  const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count();
  std::printf("{\"open\":%u,\"write\":%u,\"finish\":%u,\"cancel\":%u,\"shutdown\":%u,\"admitted\":%zu,\"active\":%zu,\"retained\":%zu,\"uncertainJobs\":%zu,\"helperWorkingSetBytes\":%llu,\"helperCpuMicros\":%llu,\"resourceSampleValid\":%s,\"resourceError\":%u,\"activeHelperWorkingSetBytes\":%llu,\"activeHelperCpuMicros\":%llu,\"activeResourceSampleValid\":%s,\"charged\":%llu,\"closed\":%s,\"started\":%s,\"retired\":%s,\"joined\":%s,\"forced\":%s,\"elapsedMs\":%lld,\"shutdownMs\":%lld}\n",
      static_cast<unsigned>(opened.status), static_cast<unsigned>(written.status), static_cast<unsigned>(finished.status), static_cast<unsigned>(canceled.status),
      static_cast<unsigned>(shutdown.status), admitted, result.active_jobs, state.retained, state.uncertain_jobs,
      static_cast<unsigned long long>(state.helper_working_set_bytes), static_cast<unsigned long long>(state.helper_cpu_micros), state.resource_sample_valid?"true":"false",
      state.resource_error,
      static_cast<unsigned long long>(active_state.helper_working_set_bytes), static_cast<unsigned long long>(active_state.helper_cpu_micros), active_state.resource_sample_valid?"true":"false",
      static_cast<unsigned long long>(result.charged_bytes), closed?"true":"false",state.started?"true":"false",state.retired?"true":"false",state.joined?"true":"false",state.forced?"true":"false",static_cast<long long>(elapsed),static_cast<long long>(shutdown_ms));
  return 0;
}
