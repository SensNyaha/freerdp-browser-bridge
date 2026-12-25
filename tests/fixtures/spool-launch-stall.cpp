#include "../../native/printers/winspool.hpp"
int wmain(int argc, wchar_t **argv) {
  if (argc != 2) return 2;
  bridge::printers::WinspoolOptions options;options.helper_executable = argv[1];options.startup_ms = 3000;options.timeout_ms = 250;
  bridge::printers::WinspoolBackend backend(options);
  bridge::ipc::printers::Descriptor descriptor;
  descriptor.name.assign("Owned");descriptor.queue.assign("owned-normal");descriptor.driver.assign("Generic");
  (void)backend.open(descriptor);
  return 3; // The compile-only stalled launcher must fail this process closed.
}
