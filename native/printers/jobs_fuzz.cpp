#include "jobs.hpp"
#include <cstdlib>

namespace {
namespace p = bridge::printers;
struct Fake final : p::Backend {
  std::array<std::uint64_t, 16> live{};
  std::uint64_t next = 1;
  std::size_t calls = 0, writes = 0, finishes = 0;
  std::uint8_t mode = 0;
  static p::Outcome outcome(std::uint8_t value) {
    return value == 0 ? p::Outcome::ok : value == 1 ? p::Outcome::failed : p::Outcome::uncertain;
  }
  std::uint64_t *find(std::uint64_t token) {
    for (auto &value : live) if (value && value == token) return &value;
    std::abort();
  }
  std::size_t count() const {
    std::size_t result = 0;
    for (const auto value : live) if (value) ++result;
    return result;
  }
  p::OpenResult open(const bridge::ipc::printers::Descriptor &) noexcept override {
    ++calls;
    if (mode & 8U) for (const auto value : live) if (value) return {p::Outcome::ok, value};
    if ((mode & 3U) == 1) return {p::Outcome::failed, 0};
    for (auto &value : live) if (!value) {
      value = next++;
      return {outcome(mode & 3U), (mode & 3U) == 3 ? 0 : value};
    }
    return {p::Outcome::failed, 0};
  }
  p::WriteResult write(std::uint64_t token, bridge::compat::span<const std::uint8_t> bytes) noexcept override {
    ++calls;++writes;(void)find(token);
    const auto partial = (mode >> 2U) & 3U;
    return {outcome(mode & 3U), partial == 0 ? bytes.size() : partial == 1 ? bytes.size() / 2 :
      partial == 2 ? 0 : bytes.size() + 1};
  }
  p::Outcome finish(std::uint64_t token) noexcept override {
    ++calls;++finishes;auto *value = find(token);const auto result = outcome(mode & 3U);
    if (result == p::Outcome::ok) *value = 0;
    return result;
  }
  p::Outcome abort(std::uint64_t token) noexcept override {
    ++calls;auto *value = find(token);const auto result = outcome(mode & 3U);
    if (result == p::Outcome::ok) *value = 0;
    return result;
  }
};
}

extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data, std::size_t size) {
  if (!size || size > 16384) return 0;
  bridge::ipc::printers::Selection policy{};
  policy.count = 2;policy.max_active_jobs = static_cast<std::uint16_t>((data[0] & 15U) + 1U);
  policy.max_job_bytes = 128;policy.max_total_bytes = 512;
  for (std::size_t i = 0; i < policy.count; ++i) {
    policy.printers[i].name.assign(i ? "B" : "A");
    policy.printers[i].queue.assign(i ? "Owned B" : "Owned A");
    policy.printers[i].driver.assign("Generic");
  }
  Fake backend;p::Jobs jobs(policy, backend);
  std::array<std::uint32_t, 16> ids{};
  std::array<std::uint8_t, 64> bytes{};
  std::uint64_t charged = 0;
  const auto check = [&] {
    const auto state = jobs.snapshot();
    if (state.active_jobs > policy.max_active_jobs || state.uncertain_jobs > state.active_jobs ||
        state.charged_bytes < charged || state.charged_bytes > policy.max_total_bytes ||
        backend.count() > state.active_jobs) std::abort();
    charged = state.charged_bytes;
  };
  for (std::size_t offset = 1; size - offset >= 5; offset += 5) {
    const auto operation = data[offset] % 6U;
    const auto printer = static_cast<std::uint16_t>(data[offset + 1] % 3U);
    const auto ref = data[offset + 2] % ids.size();
    const auto length = data[offset + 3] % (bytes.size() + 1);
    backend.mode = data[offset + 4];
    const auto was_closed = jobs.snapshot().closed;
    const auto was_retired = jobs.snapshot().retired;
    const auto calls = backend.calls;
    const auto writes = backend.writes, finishes = backend.finishes;
    switch (operation) {
    case 0: ids[ref] = jobs.open(printer).id;break;
    case 1: (void)jobs.write(printer, ids[ref], {bytes.data(), length});break;
    case 2: (void)jobs.finish(printer, ids[ref]);break;
    case 3: (void)jobs.cancel(printer, ids[ref]);break;
    case 4: (void)jobs.shutdown();break;
    default: break;
    }
    if (was_closed && backend.calls != calls) std::abort();
    if (was_retired && (backend.writes != writes || backend.finishes != finishes)) std::abort();
    check();
  }
  (void)jobs.shutdown();check();
  const auto calls = backend.calls;
  (void)jobs.shutdown();
  if (backend.calls != calls) std::abort();
  return 0;
}
