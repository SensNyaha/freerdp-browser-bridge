#include "browser_spool.hpp"
#include "rdpdr_print_wire.hpp"
#include "../files/service.hpp"
#include "../files/safe_root.hpp"
#include "../files/sandbox.hpp"
#include "../ipc/output_queue.hpp"
#include <algorithm>
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <filesystem>
#include <memory>
#include <vector>
#ifdef _WIN32
#include "../runtime/private_directory.hpp"
#else
#include <sys/stat.h>
#include <sys/vfs.h>
#endif

namespace {
namespace p = bridge::printers;
namespace f = bridge::files;
namespace wire = bridge::ipc::printers;

struct Root {
  std::filesystem::path path;
  std::shared_ptr<f::Sandbox> store;
  std::unique_ptr<p::BrowserSpoolBackend> backend;
  explicit Root(f::SandboxLimits limits = {}) {
    path = std::filesystem::canonical(std::filesystem::temp_directory_path()) /
        ("bridge-browser-spool-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
#ifdef _WIN32
    REQUIRE(bridge::runtime::create_private_directory(path.native()) == ERROR_SUCCESS);
#else
    REQUIRE(mkdir(path.c_str(), 0700) == 0);
#endif
    auto opened = f::SafeRoot::open(path);
    REQUIRE(opened.first == f::Status::ok);
    auto created = f::Sandbox::create(std::move(opened.second), limits);
    REQUIRE(created.first == f::StoreStatus::ok);
    store = std::make_shared<f::Sandbox>(std::move(created.second));
    backend = std::make_unique<p::BrowserSpoolBackend>(store);
  }
  ~Root() {
    backend.reset();
    if (store && store->cleanup() != f::StoreStatus::ok) std::terminate();
    store.reset();
    std::error_code error;
    if (!std::filesystem::remove(path, error) || error) std::terminate();
  }
};

struct FullRoot {
  std::filesystem::path path;
  std::shared_ptr<f::Sandbox> store;
  std::unique_ptr<p::BrowserSpoolBackend> backend;
  explicit FullRoot() {
    const auto base = std::filesystem::current_path();
#ifdef _WIN32
    ULARGE_INTEGER total{}, free{}, available{};
    REQUIRE(GetDiskFreeSpaceExW(base.c_str(), &available, &total, &free) != 0);
    REQUIRE(total.QuadPart >= 8ull * 1024 * 1024);
    REQUIRE(total.QuadPart <= 32ull * 1024 * 1024);
    REQUIRE(available.QuadPart >= 4ull * 1024 * 1024);
#else
    struct statfs filesystem{};
    REQUIRE(statfs(base.c_str(), &filesystem) == 0);
    REQUIRE(filesystem.f_type == 0x01021994);
    const auto mounted = static_cast<std::uint64_t>(filesystem.f_blocks) *
                         static_cast<std::uint64_t>(filesystem.f_bsize);
    REQUIRE(mounted >= 131072);
    REQUIRE(mounted <= 1024 * 1024);
    REQUIRE(static_cast<std::uint64_t>(filesystem.f_bavail) *
                static_cast<std::uint64_t>(filesystem.f_bsize) >=
            mounted - 65536);
#endif
    path = base / ("bridge-spool-full-" +
                   std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
#ifdef _WIN32
    REQUIRE(bridge::runtime::create_private_directory(path.native()) == ERROR_SUCCESS);
#else
    REQUIRE(mkdir(path.c_str(), 0700) == 0);
#endif
    auto opened = f::SafeRoot::open(path);
    REQUIRE(opened.first == f::Status::ok);
    f::SandboxLimits limits;
    limits.quota = {64ull * 1024 * 1024, 32ull * 1024 * 1024, 8};
    limits.metadata_bytes = 1024 * 1024;
    auto created = f::Sandbox::create(std::move(opened.second), limits);
    REQUIRE(created.first == f::StoreStatus::ok);
    store = std::make_shared<f::Sandbox>(std::move(created.second));
    backend = std::make_unique<p::BrowserSpoolBackend>(
        store, p::BrowserSpoolLimits{4, 32ull * 1024 * 1024, 64ull * 1024 * 1024});
  }
  ~FullRoot() {
    backend.reset();
    if (store && store->cleanup() != f::StoreStatus::ok) std::terminate();
    store.reset();
    std::error_code error;
    if (!std::filesystem::remove(path, error) || error) std::terminate();
  }
};

wire::Selection selection(std::uint64_t max_job = 64, std::uint64_t max_total = 128,
                          std::uint16_t active = 2) {
  wire::Selection result{};
  result.count = 1;
  result.max_active_jobs = active;
  result.max_job_bytes = max_job;
  result.max_total_bytes = max_total;
  result.printers[0].name.assign("Browser spool");
  result.printers[0].queue.assign("browser-spool");
  result.printers[0].driver.assign("Generic");
  return result;
}

// Keep large fixed printer selections off MSVC's warning-limited test frames.
std::unique_ptr<wire::Selection> heap_selection(std::uint64_t max_job = 64,
                                                std::uint64_t max_total = 128,
                                                std::uint16_t active = 2) {
  return std::make_unique<wire::Selection>(selection(max_job, max_total, active));
}
}

TEST_CASE("Browser spool commits bounded bytes to the private session store and retains a retryable notice", "[browser-spool][fake-rdpdr]") {
  Root root;
  const auto policy = selection();
  p::Jobs jobs(policy, *root.backend);
  const std::array<std::uint8_t, 7> body{0, 1, 2, 0xff, 0x80, 9, 7};
  const auto opened = jobs.open(0);
  REQUIRE(opened.status == p::Status::ok);
  REQUIRE(jobs.write(0, opened.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, opened.id).status == p::Status::ok);

  p::BrowserSpoolJob job;
  REQUIRE(root.backend->peek_completed(job));
  REQUIRE(job.file_id != 0);
  REQUIRE(job.size == body.size());
  REQUIRE(job.sequence == 1);
  REQUIRE(root.store->list(0).entries.empty());
  REQUIRE(root.store->info(job.file_id).status == f::StoreStatus::missing);
  REQUIRE(root.store->open_download(job.file_id).status == f::StoreStatus::missing);
  REQUIRE(root.store->open_upload(job.file_id).status == f::StoreStatus::missing);
  REQUIRE(root.store->open_spool_writer(job.file_id).status == f::StoreStatus::missing);
  REQUIRE(root.store->publish_upload(job.file_id).status == f::StoreStatus::missing);
  REQUIRE(root.store->remove(job.file_id) == f::StoreStatus::missing);
  REQUIRE(root.store->abort_spool(job.file_id) == f::StoreStatus::missing);
  auto drive = root.store->scope(0, f::RootAccess::read_write);
  REQUIRE(drive.first == f::StoreStatus::ok);
  REQUIRE(drive.second.open(job.file_id, f::RootAccess::read_write).status != f::StoreStatus::ok);
  REQUIRE(drive.second.list(0).entries.empty());
  auto view = root.store->open_spool(job.file_id);
  REQUIRE(view.status == f::StoreStatus::ok);
  std::array<std::uint8_t, body.size()> actual{};
  const auto read = view.view.read(0, actual);
  REQUIRE(read.status == f::StoreStatus::ok);
  REQUIRE(read.bytes == body.size());
  REQUIRE(actual == body);
  view.view.close();
  REQUIRE(root.backend->peek_completed(job));
  REQUIRE(root.backend->acknowledge_completed(job.sequence));
  REQUIRE_FALSE(root.backend->peek_completed(job));
}

TEST_CASE("Browser spool cancellation removes the incomplete file and emits no ready event", "[browser-spool][fake-rdpdr]") {
  Root root;
  const auto policy = selection();
  p::Jobs jobs(policy, *root.backend);
  const std::array<std::uint8_t, 4> body{1, 2, 3, 4};
  const auto opened = jobs.open(0);
  REQUIRE(opened.status == p::Status::ok);
  REQUIRE(jobs.write(0, opened.id, body).status == p::Status::ok);
  REQUIRE(jobs.cancel(0, opened.id).status == p::Status::ok);
  REQUIRE(jobs.snapshot().active_jobs == 0);
  REQUIRE(root.backend->retained_jobs() == 0);
  p::BrowserSpoolJob job;
  REQUIRE_FALSE(root.backend->peek_completed(job));
  const auto page = root.store->list(0);
  REQUIRE(page.status == f::StoreStatus::ok);
  REQUIRE(page.entries.empty());
}

TEST_CASE("Browser spool job and total quotas reject before another file write", "[browser-spool][fake-rdpdr]") {
  Root root;
  const auto policy = selection(4, 8, 2);
  p::Jobs jobs(policy, *root.backend);
  const std::array<std::uint8_t, 4> body{1, 2, 3, 4};
  const auto first = jobs.open(0);
  REQUIRE(first.status == p::Status::ok);
  REQUIRE(jobs.write(0, first.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
  const auto second = jobs.open(0);
  REQUIRE(second.status == p::Status::ok);
  REQUIRE(jobs.write(0, second.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, second.id).status == p::Status::ok);
  const auto third = jobs.open(0);
  REQUIRE(third.status == p::Status::ok);
  REQUIRE(jobs.write(0, third.id, body).status == p::Status::quota);
  REQUIRE(jobs.finish(0, third.id).status == p::Status::io);
  REQUIRE(root.backend->retained_jobs() == 2);
  REQUIRE(root.backend->charged_bytes() == body.size() * 2);
}

TEST_CASE("Browser spool refuses excess retained jobs and preserves queued completions", "[browser-spool][fake-rdpdr]") {
  Root root;
  root.backend.reset();
  root.backend = std::make_unique<p::BrowserSpoolBackend>(root.store, p::BrowserSpoolLimits{1, 64, 128});
  auto policy = selection(64, 128, 1);
  p::Jobs jobs(policy, *root.backend);
  const auto first = jobs.open(0);
  REQUIRE(first.status == p::Status::ok);
  REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
  REQUIRE(jobs.open(0).status == p::Status::io);
  p::BrowserSpoolJob job;
  REQUIRE(root.backend->peek_completed(job));
  REQUIRE_FALSE(root.backend->acknowledge_completed(job.sequence + 1));
  REQUIRE(root.backend->acknowledge_completed(job.sequence));
}

TEST_CASE("Printing shares the session quota and cannot publish partial jobs", "[browser-spool]") {
  f::SandboxLimits limits;
  limits.quota = {5, 5, 2};
  Root root(limits);
  const auto ordinary = root.store->create_entry(0, "job.prn", f::EntryKind::file);
  REQUIRE(ordinary.status == f::StoreStatus::ok);
  auto file = root.store->open(ordinary.info.id, f::RootAccess::read_write);
  REQUIRE(file.status == f::StoreStatus::ok);
  REQUIRE(file.view.resize(3) == f::StoreStatus::ok);
  const auto policy = selection();
  p::Jobs jobs(policy, *root.backend);
  const auto first = jobs.open(0);
  REQUIRE(first.status == p::Status::ok);
  REQUIRE(jobs.open(0).status == p::Status::io);
  const std::array<std::uint8_t, 2> body{1, 2};
  REQUIRE(jobs.write(0, first.id, body).status == p::Status::ok);
  REQUIRE(jobs.write(0, first.id, body).status == p::Status::io);
  REQUIRE(jobs.finish(0, first.id).status == p::Status::io);
  REQUIRE(root.store->usage().entries == 1);
  REQUIRE(root.store->usage().bytes == 3);
  REQUIRE(root.backend->charged_bytes() == 4);
  p::BrowserSpoolJob job;
  REQUIRE_FALSE(root.backend->peek_completed(job));
  const auto retry = jobs.open(0);
  REQUIRE(retry.status == p::Status::ok);
  REQUIRE(jobs.write(0, retry.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, retry.id).status == p::Status::ok);
  REQUIRE(root.backend->peek_completed(job));
  REQUIRE(job.sequence == 1);
  REQUIRE(root.store->usage().bytes == 5);
  REQUIRE(root.store->list(0).entries.size() == 1);
}

TEST_CASE("Private print drafts cannot be read, published, or substituted by uploads", "[browser-spool]") {
  Root root;
  const auto draft = root.store->begin_spool();
  REQUIRE(draft.status == f::StoreStatus::ok);
  const auto id = draft.info.id;
  auto writer = root.store->open_spool_writer(id);
  REQUIRE(writer.status == f::StoreStatus::ok);
  REQUIRE(root.store->open_spool(id).status == f::StoreStatus::missing);
  REQUIRE(root.store->publish_upload(id).status == f::StoreStatus::missing);
  REQUIRE(root.store->open_upload(id).status == f::StoreStatus::missing);
  REQUIRE(root.store->remove(id) == f::StoreStatus::missing);
  REQUIRE(root.store->seal_spool(id, 0) == f::StoreStatus::busy);
  writer.view.close();
  REQUIRE(root.store->seal_spool(id, 1) == f::StoreStatus::invalid);
  REQUIRE(root.store->abort_spool(id) == f::StoreStatus::ok);
  const auto upload = root.store->begin_upload(0, "job.prn");
  REQUIRE(upload.status == f::StoreStatus::ok);
  REQUIRE(root.store->seal_spool(upload.info.id, 0) == f::StoreStatus::missing);
  REQUIRE(root.store->open_spool(upload.info.id).status == f::StoreStatus::missing);
}

TEST_CASE("Synthetic printer IRPs reach only the sealed file-service download", "[browser-spool][fake-rdpdr]") {
  namespace ipc = bridge::ipc::files;
  using Op = ipc::Operation;
  using Nt = p::rdpdr::NtStatus;
  Root root;
  f::FileService service(root.path, true);
  std::vector<std::uint8_t> response;
  const auto command = [&](ipc::Record record) {
    response = service.command(ipc::encode(record, false));
    return ipc::decode(response, true);
  };
  REQUIRE(command({Op::initialize, f::StoreStatus::ok, 0, 64, 32, 4}).status == f::StoreStatus::ok);
  p::BrowserSpoolBackend backend(service.spool_store());
  const auto policy = selection();
  p::Jobs jobs(policy, backend);
  p::rdpdr::Wire device(jobs, 0);
  const std::array<std::uint8_t, 32> padding{};
  const auto created = device.request(0, 0, 0, padding);
  REQUIRE(created.status == Nt::success);
  const auto handle = created.bytes[0];
  std::array<std::uint8_t, 35> data{};
  data[0] = 3;
  data[32] = 0xff;
  data[34] = 7;
  REQUIRE(device.request(4, 0, handle, data).status == Nt::success);
  p::BrowserSpoolJob job;
  REQUIRE_FALSE(backend.peek_completed(job));
  REQUIRE(command({Op::list, f::StoreStatus::ok, 0, 0, 0, 4}).argument == 0);
  REQUIRE(device.request(2, 0, handle, padding).status == Nt::success);
  REQUIRE(backend.peek_completed(job));
  const auto id = job.file_id;
  REQUIRE(command({Op::remove, f::StoreStatus::ok, 0, id}).status == f::StoreStatus::missing);
  REQUIRE(command({Op::open_download, f::StoreStatus::ok, 0, id}).status == f::StoreStatus::missing);
  REQUIRE(command({Op::open_spool, f::StoreStatus::ok, 0, id}).value == 3);
  REQUIRE(command({Op::open_spool, f::StoreStatus::ok, 0, id}).status == f::StoreStatus::busy);
  const auto body = command({Op::read, f::StoreStatus::ok, 0, id, 0, 3});
  REQUIRE(body.data.size() == 3);
  REQUIRE(std::equal(body.data.begin(), body.data.end(), data.begin() + 32));
  REQUIRE(command({Op::close_download, f::StoreStatus::ok, 0, id}).status == f::StoreStatus::ok);
  REQUIRE(service.shutdown() == f::StoreStatus::ok);
  REQUIRE(device.request(0, 0, 0, padding).status == Nt::io_device_error);
}

TEST_CASE("Browser spool fills active and retained job counts independently", "[browser-spool][fake-rdpdr]") {
  Root root;
  auto policy = heap_selection(16, 64, 2);
  {
    p::Jobs jobs(*policy, *root.backend);
    const auto first = jobs.open(0);
    const auto second = jobs.open(0);
    REQUIRE(first.status == p::Status::ok);
    REQUIRE(second.status == p::Status::ok);
    REQUIRE(jobs.open(0).status == p::Status::busy);
    REQUIRE(root.backend->retained_jobs() == 2);
    REQUIRE(root.store->usage().entries == 2);
    REQUIRE(root.store->list(0).entries.empty());
    REQUIRE(jobs.cancel(0, first.id).status == p::Status::ok);
    REQUIRE(jobs.cancel(0, second.id).status == p::Status::ok);
    REQUIRE(root.backend->retained_jobs() == 0);
    REQUIRE(root.store->usage().entries == 0);
  }
  root.backend.reset();
  root.backend = std::make_unique<p::BrowserSpoolBackend>(root.store, p::BrowserSpoolLimits{2, 64, 128});
  policy->max_active_jobs = 4;
  policy->max_job_bytes = 64;
  policy->max_total_bytes = 128;
  p::Jobs jobs(*policy, *root.backend);
  const std::array<std::uint8_t, 1> byte{7};
  for (unsigned n = 0; n < 2; ++n) {
    const auto opened = jobs.open(0);
    REQUIRE(opened.status == p::Status::ok);
    REQUIRE(jobs.write(0, opened.id, byte).status == p::Status::ok);
    REQUIRE(jobs.finish(0, opened.id).status == p::Status::ok);
  }
  REQUIRE(root.backend->retained_jobs() == 2);
  REQUIRE(root.store->usage().entries == 2);
  REQUIRE(jobs.open(0).status == p::Status::io);
  p::BrowserSpoolJob notice;
  REQUIRE(root.backend->peek_completed(notice));
  REQUIRE(notice.sequence == 1);
  REQUIRE(root.backend->acknowledge_completed(notice.sequence));
  REQUIRE(root.backend->peek_completed(notice));
  REQUIRE(notice.sequence == 2);
  REQUIRE(root.backend->acknowledge_completed(notice.sequence));
  REQUIRE_FALSE(root.backend->peek_completed(notice));
  REQUIRE(jobs.open(0).status == p::Status::io);
}

TEST_CASE("Browser spool enforces per-job and session quotas independently", "[browser-spool][fake-rdpdr]") {
  SECTION("per-job quota") {
    Root root;
    const auto policy = heap_selection(4, 16, 4);
    p::Jobs jobs(*policy, *root.backend);
    const std::array<std::uint8_t, 2> half{1, 2};
    const auto first = jobs.open(0);
    REQUIRE(first.status == p::Status::ok);
    REQUIRE(jobs.write(0, first.id, half).status == p::Status::ok);
    REQUIRE(jobs.write(0, first.id, half).status == p::Status::ok);
    REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
    const auto second = jobs.open(0);
    REQUIRE(second.status == p::Status::ok);
    REQUIRE(jobs.write(0, second.id, half).status == p::Status::ok);
    REQUIRE(jobs.write(0, second.id, half).status == p::Status::ok);
    const std::array<std::uint8_t, 1> extra{3};
    REQUIRE(jobs.write(0, second.id, extra).status == p::Status::quota);
    REQUIRE(jobs.finish(0, second.id).status == p::Status::io);
    REQUIRE(root.backend->retained_jobs() == 1);
    REQUIRE(root.backend->charged_bytes() == 8);
    REQUIRE(jobs.snapshot().charged_bytes == 8);
    REQUIRE(root.store->usage().bytes == 4);
    REQUIRE(root.store->usage().entries == 1);
    p::BrowserSpoolJob notice;
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 1);
    REQUIRE(notice.size == 4);
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    REQUIRE_FALSE(root.backend->peek_completed(notice));
    const auto third = jobs.open(0);
    REQUIRE(third.status == p::Status::ok);
    REQUIRE(jobs.write(0, third.id, half).status == p::Status::ok);
    REQUIRE(jobs.finish(0, third.id).status == p::Status::ok);
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 2);
    REQUIRE(notice.size == half.size());
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
  }
  SECTION("session byte quota") {
    Root root;
    const auto policy = heap_selection(4, 8, 4);
    p::Jobs jobs(*policy, *root.backend);
    const std::array<std::uint8_t, 4> body{1, 2, 3, 4};
    for (unsigned n = 0; n < 2; ++n) {
      const auto opened = jobs.open(0);
      REQUIRE(opened.status == p::Status::ok);
      REQUIRE(jobs.write(0, opened.id, body).status == p::Status::ok);
      REQUIRE(jobs.finish(0, opened.id).status == p::Status::ok);
    }
    const auto third = jobs.open(0);
    REQUIRE(third.status == p::Status::ok);
    const std::array<std::uint8_t, 1> extra{9};
    REQUIRE(jobs.write(0, third.id, extra).status == p::Status::quota);
    REQUIRE(jobs.write(0, third.id, extra).status == p::Status::io);
    REQUIRE(jobs.finish(0, third.id).status == p::Status::io);
    REQUIRE(root.backend->retained_jobs() == 2);
    REQUIRE(root.backend->charged_bytes() == 8);
    REQUIRE(jobs.snapshot().charged_bytes == 8);
    REQUIRE(root.store->usage().bytes == 8);
    REQUIRE(root.store->usage().entries == 2);
    p::BrowserSpoolJob notice;
    for (std::uint32_t sequence = 1; sequence <= 2; ++sequence) {
      REQUIRE(root.backend->peek_completed(notice));
      REQUIRE(notice.sequence == sequence);
      REQUIRE(notice.size == body.size());
      REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    }
    REQUIRE_FALSE(root.backend->peek_completed(notice));
  }
}

TEST_CASE("Browser spool shares file quota families with ordinary sandbox files", "[browser-spool]") {
  SECTION("shared byte quota") {
    f::SandboxLimits limits;
    limits.quota = {8, 8, 8};
    Root root(limits);
    const auto seedEntry = root.store->create_entry(0, "seed.bin", f::EntryKind::file);
    REQUIRE(seedEntry.status == f::StoreStatus::ok);
    auto seed = root.store->open(seedEntry.info.id, f::RootAccess::read_write);
    REQUIRE(seed.status == f::StoreStatus::ok);
    const std::array<std::uint8_t, 3> seedBody{9, 8, 7};
    REQUIRE(seed.view.write(0, seedBody).status == f::StoreStatus::ok);
    seed.view.close();
    const auto policy = heap_selection(64, 64, 4);
    p::Jobs jobs(*policy, *root.backend);
    const std::array<std::uint8_t, 4> four{1, 2, 3, 4};
    const auto first = jobs.open(0);
    REQUIRE(first.status == p::Status::ok);
    REQUIRE(jobs.write(0, first.id, four).status == p::Status::ok);
    REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
    REQUIRE(root.store->usage().bytes == 7);
    const auto second = jobs.open(0);
    REQUIRE(second.status == p::Status::ok);
    const std::array<std::uint8_t, 2> two{5, 6};
    REQUIRE(jobs.write(0, second.id, two).status == p::Status::io);
    REQUIRE(jobs.finish(0, second.id).status == p::Status::io);
    REQUIRE(root.store->usage().bytes == 7);
    REQUIRE(root.store->usage().entries == 2);
    REQUIRE(root.backend->retained_jobs() == 1);
    p::BrowserSpoolJob notice;
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 1);
    REQUIRE(notice.size == four.size());
    REQUIRE(root.store->remove(seedEntry.info.id) == f::StoreStatus::ok);
    REQUIRE(root.store->usage().bytes == 4);
    const auto third = jobs.open(0);
    REQUIRE(third.status == p::Status::ok);
    REQUIRE(jobs.write(0, third.id, four).status == p::Status::ok);
    REQUIRE(jobs.finish(0, third.id).status == p::Status::ok);
    REQUIRE(root.store->usage().bytes == 8);
    REQUIRE(root.store->usage().entries == 2);
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 2);
    REQUIRE(notice.size == four.size());
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    auto reader = root.store->open_spool(notice.file_id);
    REQUIRE(reader.status == f::StoreStatus::ok);
    std::array<std::uint8_t, 4> actual{};
    REQUIRE(reader.view.read(0, actual).bytes == actual.size());
    REQUIRE(actual == four);
    reader.view.close();
  }
  SECTION("shared entry quota") {
    f::SandboxLimits limits;
    limits.quota = {64, 64, 2};
    Root root(limits);
    const auto seedEntry = root.store->create_entry(0, "seed.bin", f::EntryKind::file);
    REQUIRE(seedEntry.status == f::StoreStatus::ok);
    const auto policy = heap_selection(64, 64, 4);
    p::Jobs jobs(*policy, *root.backend);
    const std::array<std::uint8_t, 1> byte{4};
    const auto first = jobs.open(0);
    REQUIRE(first.status == p::Status::ok);
    REQUIRE(jobs.write(0, first.id, byte).status == p::Status::ok);
    REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
    REQUIRE(jobs.open(0).status == p::Status::io);
    REQUIRE(root.store->usage().entries == 2);
    REQUIRE(root.backend->retained_jobs() == 1);
    REQUIRE(root.store->remove(seedEntry.info.id) == f::StoreStatus::ok);
    const auto second = jobs.open(0);
    REQUIRE(second.status == p::Status::ok);
    REQUIRE(jobs.write(0, second.id, byte).status == p::Status::ok);
    REQUIRE(jobs.finish(0, second.id).status == p::Status::ok);
    REQUIRE(root.store->usage().entries == 2);
    p::BrowserSpoolJob notice;
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 1);
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 2);
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
  }
  SECTION("shared per-file quota") {
    f::SandboxLimits limits;
    limits.quota = {64, 4, 4};
    Root root(limits);
    const auto policy = heap_selection(64, 64, 4);
    p::Jobs jobs(*policy, *root.backend);
    const std::array<std::uint8_t, 4> four{1, 2, 3, 4};
    const auto first = jobs.open(0);
    REQUIRE(first.status == p::Status::ok);
    REQUIRE(jobs.write(0, first.id, four).status == p::Status::ok);
    REQUIRE(jobs.finish(0, first.id).status == p::Status::ok);
    const auto second = jobs.open(0);
    REQUIRE(second.status == p::Status::ok);
    const std::array<std::uint8_t, 5> five{1, 2, 3, 4, 5};
    REQUIRE(jobs.write(0, second.id, five).status == p::Status::io);
    REQUIRE(jobs.finish(0, second.id).status == p::Status::io);
    REQUIRE(root.store->usage().bytes == 4);
    REQUIRE(root.store->usage().entries == 1);
    REQUIRE(root.backend->retained_jobs() == 1);
    p::BrowserSpoolJob notice;
    REQUIRE(root.backend->peek_completed(notice));
    REQUIRE(notice.sequence == 1);
    REQUIRE(notice.size == four.size());
    REQUIRE(root.backend->acknowledge_completed(notice.sequence));
    REQUIRE_FALSE(root.backend->peek_completed(notice));
  }
}

TEST_CASE("Browser spool notices wait behind a full control queue without loss or duplication",
          "[browser-spool][fake-rdpdr]") {
  Root root;
  const auto policy = heap_selection(64, 128, 2);
  p::Jobs jobs(*policy, *root.backend);
  const std::array<std::uint8_t, 5> body{1, 2, 3, 4, 5};
  const auto opened = jobs.open(0);
  REQUIRE(opened.status == p::Status::ok);
  REQUIRE(jobs.write(0, opened.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, opened.id).status == p::Status::ok);
  p::BrowserSpoolJob job;
  REQUIRE(root.backend->peek_completed(job));
  std::array<std::uint8_t, 24> notice{};
  const auto put = [&](std::size_t offset, std::uint64_t value, std::size_t width) {
    for (std::size_t i = 0; i < width; ++i)
      notice[offset + width - 1 - i] = static_cast<std::uint8_t>(value >> (8U * i));
  };
  put(0, 65536, 4);
  put(4, job.sequence, 4);
  put(8, job.file_id, 8);
  put(16, job.size, 8);
  bridge::ipc::OutputQueue queue;
  for (std::size_t i = 0; i < bridge::ipc::OutputQueue::control_capacity; ++i)
    REQUIRE(queue.push(bridge::ipc::Kind::heartbeat_ack, i + 1, {}) ==
            bridge::ipc::EnqueueStatus::accepted);
  REQUIRE(queue.push(bridge::ipc::Kind::printer_job_ready, 0, notice) ==
          bridge::ipc::EnqueueStatus::full);
  REQUIRE(root.backend->peek_completed(job));
  const auto drained = queue.take();
  REQUIRE(drained);
  REQUIRE(drained->kind == bridge::ipc::Kind::heartbeat_ack);
  REQUIRE(queue.push(bridge::ipc::Kind::printer_job_ready, 0, notice) ==
          bridge::ipc::EnqueueStatus::accepted);
  REQUIRE(root.backend->acknowledge_completed(job.sequence));
  REQUIRE_FALSE(root.backend->peek_completed(job));
  unsigned notices = 0;
  while (const auto packet = queue.take()) {
    if (packet->kind != bridge::ipc::Kind::printer_job_ready) continue;
    ++notices;
    REQUIRE(packet->request_id == 0);
    REQUIRE(packet->payload ==
            std::vector<std::uint8_t>(notice.begin(), notice.end()));
  }
  REQUIRE(notices == 1);
  auto view = root.store->open_spool(job.file_id);
  REQUIRE(view.status == f::StoreStatus::ok);
  std::array<std::uint8_t, body.size()> actual{};
  REQUIRE(view.view.read(0, actual).status == f::StoreStatus::ok);
  REQUIRE(actual == body);
  view.view.close();
}

TEST_CASE("Browser spool settles real disk-full writes without publishing partial or stale jobs",
          "[.spool-disk-full-control]") {
  FullRoot root;
  const auto policy = heap_selection(32ull * 1024 * 1024, 32ull * 1024 * 1024, 2);
  p::Jobs jobs(*policy, *root.backend);
  const auto opened = jobs.open(0);
  REQUIRE(opened.status == p::Status::ok);
  std::vector<std::uint8_t> block(p::maximum_write_bytes, 0x5a);
  bool full = false;
  std::uint64_t confirmed = 0, attempted = 0;
  for (unsigned attempt = 0; attempt < 600 && !full; ++attempt) {
    const auto result = jobs.write(0, opened.id, block);
    attempted += block.size();
    confirmed += result.accepted_bytes;
    if (result.status == p::Status::ok) {
      REQUIRE(result.accepted_bytes == block.size());
      continue;
    }
    REQUIRE(result.status == p::Status::io);
    REQUIRE(result.accepted_bytes <= block.size());
    full = true;
  }
  REQUIRE(full);
  REQUIRE(confirmed > 0);
  REQUIRE(root.store->usage().bytes == confirmed);
  REQUIRE(root.store->usage().reserved_bytes == 0);
  REQUIRE(root.store->usage().entries == 1);
  REQUIRE_FALSE(root.store->usage().retired);
  REQUIRE(root.backend->retained_jobs() == 1);
  REQUIRE(root.backend->charged_bytes() == attempted);
  REQUIRE(jobs.snapshot().charged_bytes == attempted);
  p::BrowserSpoolJob job;
  REQUIRE_FALSE(root.backend->peek_completed(job));
  REQUIRE(jobs.write(0, opened.id, block).status == p::Status::io);
  REQUIRE(jobs.finish(0, opened.id).status == p::Status::io);
  REQUIRE(root.backend->retained_jobs() == 0);
  REQUIRE(root.store->usage().bytes == 0);
  REQUIRE(root.store->usage().entries == 0);
  REQUIRE_FALSE(root.store->usage().retired);
  REQUIRE(root.store->list(0).entries.empty());
  REQUIRE(std::filesystem::is_empty(root.path / ".uploads"));
  const std::array<std::uint8_t, 4> body{4, 3, 2, 1};
  const auto fresh = jobs.open(0);
  REQUIRE(fresh.status == p::Status::ok);
  REQUIRE(jobs.write(0, fresh.id, body).status == p::Status::ok);
  REQUIRE(jobs.finish(0, fresh.id).status == p::Status::ok);
  REQUIRE(root.backend->peek_completed(job));
  REQUIRE(job.sequence == 1);
  REQUIRE(job.size == body.size());
  auto view = root.store->open_spool(job.file_id);
  REQUIRE(view.status == f::StoreStatus::ok);
  std::array<std::uint8_t, body.size()> actual{};
  const auto read = view.view.read(0, actual);
  REQUIRE(read.status == f::StoreStatus::ok);
  REQUIRE(read.bytes == actual.size());
  REQUIRE(actual == body);
  view.view.close();
  REQUIRE(root.backend->acknowledge_completed(job.sequence));
  REQUIRE_FALSE(root.backend->peek_completed(job));
}
