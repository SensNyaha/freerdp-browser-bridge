#include "../../native/printers/cups.hpp"
#include <charconv>
#include <chrono>
#include <cstdio>
#include <string_view>
#include <thread>
#include <unistd.h>
#include <vector>

int main(int argc, char **argv) {
  if (argc != 4) return 2;
  const std::string_view socket(argv[1]), mode(argv[2]), timeout(argv[3]);
  constexpr std::string_view prefix = "/tmp/bridge-cups-owned-";
  if (socket.substr(0, prefix.size()) != prefix || socket.size() != prefix.size() + 12 + 10 || socket.substr(socket.size() - 10) != "/cups.sock") return 2;
  for (const auto ch : socket.substr(prefix.size(), 12)) if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return 2;
  if (mode != "normal" && mode != "abort" && mode != "wrong-uid" && mode != "stopped" && mode != "interrupt" && mode != "slots" && mode != "backpressure") return 2;
  std::uint32_t milliseconds = 0;const auto parsed = std::from_chars(timeout.data(), timeout.data() + timeout.size(), milliseconds);
  if (parsed.ec != std::errc{} || parsed.ptr != timeout.data() + timeout.size() || milliseconds < 10 || milliseconds > 1000) return 2;
  namespace p = bridge::printers;
  p::CupsOptions options;options.socket_path = socket;options.user = "bridge-owned-probe";
  options.peer_uid = static_cast<std::uint32_t>(::geteuid()) + (mode == "wrong-uid" ? 1U : 0U);options.timeout_ms = milliseconds;
  p::CupsBackend backend(options);
  if (mode == "stopped") backend.request_stop();
  std::thread stopper;
  if (mode == "interrupt") stopper = std::thread([&] { std::this_thread::sleep_for(std::chrono::milliseconds(50));backend.request_stop(); });
  bridge::ipc::printers::Selection selection{};selection.count = selection.max_active_jobs = 1;
  if (mode == "slots") selection.max_active_jobs = 16;
  selection.max_job_bytes = selection.max_total_bytes = 65536;
  if (mode == "backpressure") selection.max_job_bytes = selection.max_total_bytes = 1048576;
  auto &printer = selection.printers[0];printer.name.assign("Owned");printer.queue.assign("BridgeOwned");printer.driver.assign("Generic");
  p::Jobs jobs(selection, backend);
  const auto start = std::chrono::steady_clock::now();
  auto opened = jobs.open(0);p::Result written{p::Status::invalid}, finished{p::Status::invalid}, canceled{p::Status::invalid};
  if (mode == "slots") for (unsigned i = 1; i < 16 && opened.status == p::Status::ok; ++i) opened = jobs.open(0);
  if (opened.status == p::Status::ok && mode != "abort" && mode != "slots") {
    std::vector<std::uint8_t> bytes(65536);
    for (std::size_t i = 0; i < bytes.size(); ++i) bytes[i] = static_cast<std::uint8_t>((i * 31 + 17) & 255U);
    written = jobs.write(0, opened.id, bytes);
    if (mode == "backpressure") for (unsigned i = 1; i < 16 && written.status == p::Status::ok; ++i) written = jobs.write(0, opened.id, bytes);
    if (written.status == p::Status::ok) finished = jobs.finish(0, opened.id);
  }
  if (mode != "slots" && opened.id && jobs.snapshot().active_jobs) canceled = jobs.cancel(0, opened.id);
  backend.request_stop();
  const auto stopped = jobs.shutdown();
  if (stopper.joinable()) stopper.join();
  const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - start).count();
  const auto state = jobs.snapshot();
  std::printf("{\"open\":%u,\"write\":%u,\"finish\":%u,\"cancel\":%u,\"shutdown\":%u,\"active\":%zu,\"retained\":%zu,\"charged\":%llu,\"elapsedMs\":%lld}\n",
      static_cast<unsigned>(opened.status), static_cast<unsigned>(written.status), static_cast<unsigned>(finished.status),
      static_cast<unsigned>(canceled.status), static_cast<unsigned>(stopped.status), state.active_jobs, stopped.retained_jobs,
      static_cast<unsigned long long>(state.charged_bytes), static_cast<long long>(elapsed));
  return 0;
}
