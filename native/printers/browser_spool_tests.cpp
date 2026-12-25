#include "browser_spool.hpp"
#include "rdpdr_print_wire.hpp"
#include "../files/service.hpp"
#include "../files/safe_root.hpp"
#include "../files/sandbox.hpp"
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <filesystem>
#include <memory>
#ifdef _WIN32
#include "../runtime/private_directory.hpp"
#else
#include <sys/stat.h>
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
