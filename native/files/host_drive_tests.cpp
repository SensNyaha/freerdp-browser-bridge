#include "host_drive.hpp"
#include "drive.hpp"
#include "rdpdr_wire.hpp"
#include <algorithm>
#include <array>
#include <atomic>
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

using namespace bridge::files;

namespace {
struct HostFixture {
  std::filesystem::path root;
  HostFixture() {
    static std::atomic<unsigned> sequence{0};
    const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
    root = std::filesystem::temp_directory_path() /
           ("bridge-host-drive-" + std::to_string(stamp) + "-" + std::to_string(sequence++));
    std::filesystem::create_directories(root);
  }
  ~HostFixture() {
    std::error_code error;
    std::filesystem::remove_all(root, error);
  }
  void write_file(const std::string &name, const std::string &data) {
    std::ofstream file(root / name, std::ios::binary | std::ios::trunc);
    file.write(data.data(), static_cast<std::streamsize>(data.size()));
  }
};
constexpr auto full_access = DriveAccess::read | DriveAccess::write | DriveAccess::erase;
DriveOpen create_file(std::string_view path) {
  DriveOpen request;
  request.path = path;
  request.access = full_access;
  request.disposition = DriveDisposition::create;
  request.kind = EntryKind::file;
  return request;
}
DriveOpen open_file(std::string_view path, DriveAccess access = DriveAccess::read) {
  DriveOpen request;
  request.path = path;
  request.access = access;
  request.share = full_access;
  request.disposition = DriveDisposition::open;
  return request;
}
DriveOpen open_directory() {
  DriveOpen request;
  request.path = "";
  request.access = DriveAccess::read;
  request.share = DriveAccess::read;
  request.kind = EntryKind::directory;
  return request;
}
class FailingReopenShare final : public DriveShare {
public:
  std::shared_ptr<DriveShare> inner;
  mutable bool fail_open = false;
  RootAccess access() const noexcept override { return inner->access(); }
  NativeFileId root() const noexcept override { return inner->root(); }
  DriveVolume volume() const override { return inner->volume(); }
  EntryResult resolve(std::string_view path) const override { return inner->resolve(path); }
  EntryResult info(NativeFileId id) const override { return inner->info(id); }
  EntryResult find_child(NativeFileId parent, std::string_view name) const override {
    return inner->find_child(parent, name);
  }
  EntryResult create_entry(NativeFileId parent, std::string_view name, EntryKind kind) override {
    return inner->create_entry(parent, name, kind);
  }
  DriveOpenView open(NativeFileId id, RootAccess requested) override {
    if (fail_open) return {StoreStatus::denied, nullptr};
    return inner->open(id, requested);
  }
  FilePage list(NativeFileId parent, NativeFileId after, std::size_t count) const override {
    return inner->list(parent, after, count);
  }
  StoreStatus rename(NativeFileId id, NativeFileId parent, std::string_view name, bool replace,
                     std::uint8_t preserve) override {
    const auto status = inner->rename(id, parent, name, replace, preserve);
    if (status == StoreStatus::ok) fail_open = true;
    return status;
  }
  StoreStatus set_basic(NativeFileId id, const FileBasic &basic, std::uint8_t preserve) override {
    return inner->set_basic(id, basic, preserve);
  }
  StoreStatus remove(NativeFileId id) override { return inner->remove(id); }
  std::pair<StoreStatus, std::shared_ptr<DriveShare>> scope(NativeFileId id,
                                                              RootAccess requested) const override {
    if (fail_open) return {StoreStatus::denied, nullptr};
    return inner->scope(id, requested);
  }
};
void little(std::vector<std::uint8_t> &bytes, std::uint64_t value, unsigned count) {
  for (unsigned i = 0; i < count; ++i)
    bytes.push_back(static_cast<std::uint8_t>(value >> (8U * i)));
}
std::uint64_t get_little(const std::vector<std::uint8_t> &bytes, std::size_t offset,
                         unsigned count) {
  if (count > 8) return 0;
  std::uint64_t value = 0;
  for (unsigned i = 0; i < count; ++i)
    value |= static_cast<std::uint64_t>(bytes.at(offset + i)) << (8U * i);
  return value;
}
std::vector<std::uint8_t> wire_text(std::u16string_view value, bool terminate = true) {
  std::vector<std::uint8_t> bytes;
  for (const auto ch : value) little(bytes, ch, 2);
  if (terminate) little(bytes, 0, 2);
  return bytes;
}
std::vector<std::uint8_t> wire_create(std::u16string_view path, std::uint32_t rights = 0xc0010080U,
                                      std::uint32_t mode = 2, std::uint32_t options = 64) {
  const auto name = wire_text(path);
  std::vector<std::uint8_t> body;
  little(body, rights, 4);
  little(body, 0, 8);
  little(body, 0x80, 4);
  little(body, 7, 4);
  little(body, mode, 4);
  little(body, options, 4);
  little(body, name.size(), 4);
  body.insert(body.end(), name.begin(), name.end());
  return body;
}
std::vector<std::uint8_t> wire_io(std::uint32_t count, std::uint64_t offset,
                                  ::bridge::compat::span<const std::uint8_t> payload = {}) {
  std::vector<std::uint8_t> body;
  little(body, count, 4);
  little(body, offset, 8);
  body.resize(32, 0);
  body.insert(body.end(), payload.begin(), payload.end());
  return body;
}
std::vector<std::uint8_t> wire_info(std::uint32_t kind, std::vector<std::uint8_t> data = {}) {
  std::vector<std::uint8_t> body;
  little(body, kind, 4);
  little(body, data.size(), 4);
  body.resize(32, 0);
  body.insert(body.end(), data.begin(), data.end());
  return body;
}
std::vector<std::uint8_t> wire_directory(std::uint32_t kind, std::u16string_view pattern,
                                         bool initial = true) {
  const auto name = wire_text(pattern);
  std::vector<std::uint8_t> body;
  little(body, kind, 4);
  little(body, initial ? 1 : 0, 1);
  little(body, initial ? name.size() : 0xffffffffU, 4);
  body.resize(32, 0);
  if (initial) body.insert(body.end(), name.begin(), name.end());
  return body;
}
std::uint32_t wire_open(rdpdr::Wire &peer, std::u16string_view name,
                        std::uint32_t rights = 0xc0010080U, std::uint32_t mode = 2,
                        std::uint32_t options = 64) {
  const auto result = peer.request(0, 0, 0, wire_create(name, rights, mode, options));
  REQUIRE_FALSE(result.malformed);
  REQUIRE(result.status == rdpdr::NtStatus::success);
  REQUIRE(result.bytes.size() == 5);
  return static_cast<std::uint32_t>(get_little(result.bytes, 0, 4));
}
} // namespace

TEST_CASE("Host drive backend performs bounded CRUD directly on an existing directory") {
  HostFixture fixture;
  fixture.write_file("seed.txt", "seed");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  REQUIRE(drive.volume(0).status == DriveStatus::ok);
  REQUIRE(drive.volume(0).access == RootAccess::read_write);

  const auto created = drive.open(0, create_file("new.bin"));
  REQUIRE(created.status == DriveStatus::ok);
  REQUIRE(created.information == DriveCreated::created);
  const std::array<std::uint8_t, 8> bytes{0, 255, 1, 254, 2, 253, 3, 252};
  REQUIRE(drive.write(0, created.handle, 0, bytes).status == DriveStatus::ok);
  REQUIRE(drive.info(0, created.handle).info.bytes == bytes.size());
  const auto reader = drive.open(0, [&] {
    DriveOpen request;
    request.path = "new.bin";
    request.access = DriveAccess::read;
    request.share = full_access;
    return request;
  }());
  REQUIRE(reader.status == DriveStatus::ok);
  std::array<std::uint8_t, 8> copy{};
  REQUIRE(drive.read(0, reader.handle, 0, copy).status == DriveStatus::ok);
  REQUIRE(copy == bytes);
  REQUIRE(drive.close(0, reader.handle) == DriveStatus::ok);

  REQUIRE(drive.rename(0, created.handle, "renamed.bin") == DriveStatus::ok);
  REQUIRE(drive.info(0, created.handle).info.name == "renamed.bin");
  REQUIRE(std::filesystem::file_size(fixture.root / "renamed.bin") == bytes.size());

  DriveOpen directory;
  directory.path = "";
  directory.access = DriveAccess::read;
  directory.share = DriveAccess::read;
  directory.kind = EntryKind::directory;
  const auto dir = drive.open(0, directory);
  REQUIRE(dir.status == DriveStatus::ok);
  std::vector<std::string> names;
  NativeFileId after = 0;
  for (;;) {
    const auto page = drive.list(0, dir.handle, after, 1);
    REQUIRE(page.status == DriveStatus::ok);
    if (page.entries.empty()) break;
    after = page.entries.back().id;
    names.push_back(page.entries.back().name);
  }
  REQUIRE(names == std::vector<std::string>{"renamed.bin", "seed.txt"});
  REQUIRE(drive.close(0, dir.handle) == DriveStatus::ok);

  REQUIRE(drive.remove_on_close(0, created.handle, true) == DriveStatus::ok);
  REQUIRE(drive.close(0, created.handle) == DriveStatus::ok);
  REQUIRE_FALSE(std::filesystem::exists(fixture.root / "renamed.bin"));
  REQUIRE(std::filesystem::exists(fixture.root / "seed.txt"));
}

TEST_CASE("Host drive read-only policy refuses mutation and exposes no host path boundary escape") {
  HostFixture fixture;
  fixture.write_file("seed.txt", "seed");
  auto opened = open_host_drive(fixture.root, RootAccess::read_only, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  DriveOpen write;
  write.path = "new.txt";
  write.access = full_access;
  write.disposition = DriveDisposition::create;
  REQUIRE(drive.open(0, write).status == DriveStatus::denied);
  DriveOpen read;
  read.path = "seed.txt";
  read.access = DriveAccess::read;
  read.share = DriveAccess::read;
  const auto file = drive.open(0, read);
  REQUIRE(file.status == DriveStatus::ok);
  const std::array<std::uint8_t, 1> byte{1};
  REQUIRE(drive.write(0, file.handle, 0, byte).status == DriveStatus::denied);
  REQUIRE(drive.close(0, file.handle) == DriveStatus::ok);
  DriveOpen escape;
  escape.path = "../outside.txt";
  REQUIRE(drive.open(0, escape).status == DriveStatus::invalid);
  std::filesystem::create_directories(fixture.root.parent_path() / "bridge-host-outside");
  const auto outside = fixture.root.parent_path() / "bridge-host-outside";
  std::error_code ec;
  std::filesystem::create_directory_symlink(outside, fixture.root / "link", ec);
  if (!ec) {
    DriveOpen throughLink;
    throughLink.path = "link/file.txt";
    throughLink.access = DriveAccess::read;
    throughLink.share = DriveAccess::read;
    const auto refused = drive.open(0, throughLink);
    REQUIRE(refused.status == DriveStatus::denied);
  }
  auto missing = open_host_drive(fixture.root / "missing", RootAccess::read_write, 1ULL << 48);
  REQUIRE(missing.first == StoreStatus::missing);
}

TEST_CASE("Host drive preserves RDPDR wire create, write, query and directory semantics") {
  HostFixture fixture;
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  rdpdr::Wire peer(drive, 0);
  const auto key = wire_open(peer, u"wire.bin");
  const std::array<std::uint8_t, 3> payload{1, 2, 3};
  const auto written = peer.request(4, 0, key, wire_io(3, 0, payload));
  REQUIRE_FALSE(written.malformed);
  REQUIRE(written.status == rdpdr::NtStatus::success);
  const auto standard = peer.request(5, 0, key, wire_info(5));
  REQUIRE_FALSE(standard.malformed);
  REQUIRE(standard.status == rdpdr::NtStatus::success);
  REQUIRE(get_little(standard.bytes, 12, 8) == 3);
  REQUIRE(peer.request(2, 0, key, std::vector<std::uint8_t>(32, 0)).status ==
          rdpdr::NtStatus::success);
  REQUIRE(std::filesystem::file_size(fixture.root / "wire.bin") == 3);

  const auto root = wire_open(peer, u"\\", 0x80000080U, 1, 1);
  const auto listed = peer.request(12, 1, root, wire_directory(12, u"wire.bin"));
  REQUIRE_FALSE(listed.malformed);
  REQUIRE(listed.status == rdpdr::NtStatus::success);
  REQUIRE(rdpdr::path({listed.bytes.data() + 16, listed.bytes.size() - 16}, false) ==
          std::optional<std::string>{"wire.bin"});
  REQUIRE(peer.request(2, 0, root, std::vector<std::uint8_t>(32, 0)).status ==
          rdpdr::NtStatus::success);
}

TEST_CASE("Host directory enumeration continues past a 64-entry filtered page") {
  HostFixture fixture;
  for (unsigned i = 0; i < 70; ++i) {
    char name[24]{};
    std::snprintf(name, sizeof(name), "a%03u.txt", i);
    fixture.write_file(name, "x");
  }
  fixture.write_file("z-target.txt", "target");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  rdpdr::Wire peer(drive, 0);
  const auto root = wire_open(peer, u"\\", 0x80000080U, 1, 1);
  const auto listed = peer.request(12, 1, root, wire_directory(12, u"z-*.txt"));
  REQUIRE_FALSE(listed.malformed);
  REQUIRE(listed.status == rdpdr::NtStatus::success);
  REQUIRE(rdpdr::path({listed.bytes.data() + 16, listed.bytes.size() - 16}, false) ==
          std::optional<std::string>{"z-target.txt"});
  REQUIRE(peer.request(2, 0, root, std::vector<std::uint8_t>(32, 0)).status ==
          rdpdr::NtStatus::success);
}

TEST_CASE("Host drive directory pagination preserves next at 63/64/65/128/129 entries") {
  for (const unsigned total : {63U, 64U, 65U, 128U, 129U}) {
    HostFixture fixture;
    for (unsigned i = 0; i < total; ++i) {
      char name[24]{};
      std::snprintf(name, sizeof(name), "entry%03u.txt", i);
      fixture.write_file(name, "x");
    }
    auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
    REQUIRE(opened.first == StoreStatus::ok);
    DriveSession drive({opened.second}, 128, false);
    const auto dir = drive.open(0, open_directory());
    REQUIRE(dir.status == DriveStatus::ok);
    std::vector<NativeFileId> seen;
    NativeFileId after = 0;
    for (;;) {
      const auto page = drive.list(0, dir.handle, after, 64);
      REQUIRE(page.status == DriveStatus::ok);
      REQUIRE(page.entries.size() <= 64);
      for (const auto &entry : page.entries) seen.push_back(entry.id);
      if (!page.next) break;
      REQUIRE(page.entries.size() == 64);
      REQUIRE(page.next == page.entries.back().id);
      after = page.next;
    }
    REQUIRE(seen.size() == total);
    REQUIRE(std::adjacent_find(seen.begin(), seen.end()) == seen.end());
    REQUIRE(drive.list(0, dir.handle, 0, 65).status == DriveStatus::invalid);
    REQUIRE(drive.close(0, dir.handle) == DriveStatus::ok);
  }
}

TEST_CASE("Host drive create refuses inventory limit without leaving a physical entry") {
  HostFixture fixture;
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48, 3);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  const auto first = drive.open(0, create_file("first.txt"));
  REQUIRE(first.status == DriveStatus::ok);
  REQUIRE(drive.close(0, first.handle) == DriveStatus::ok);
  const auto second = drive.open(0, create_file("second.txt"));
  REQUIRE(second.status == DriveStatus::ok);
  REQUIRE(drive.close(0, second.handle) == DriveStatus::ok);
  const auto refused = drive.open(0, create_file("third.txt"));
  REQUIRE(refused.status == DriveStatus::limit);
  REQUIRE_FALSE(std::filesystem::exists(fixture.root / "third.txt"));
}

TEST_CASE("Host drive refreshes replaced file identity and reclaims refreshed records") {
  HostFixture fixture;
  fixture.write_file("swap.txt", "original");
  fixture.write_file("a.txt", "a");
  fixture.write_file("b.txt", "b");
  fixture.write_file("c.txt", "c");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48, 5);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  const auto original = drive.open(0, open_file("swap.txt"));
  REQUIRE(original.status == DriveStatus::ok);
  const auto original_id = original.info.id;
  REQUIRE(drive.close(0, original.handle) == DriveStatus::ok);

  fixture.write_file("replacement.tmp", "replacement");
  std::filesystem::remove(fixture.root / "swap.txt");
  std::filesystem::rename(fixture.root / "replacement.tmp", fixture.root / "swap.txt");
  const auto replaced = drive.open(0, open_file("swap.txt"));
  REQUIRE(replaced.status == DriveStatus::ok);
  REQUIRE(replaced.info.id != original_id);
  std::array<std::uint8_t, 11> data{};
  REQUIRE(drive.read(0, replaced.handle, 0, data).status == DriveStatus::ok);
  REQUIRE(std::string(data.begin(), data.end()) == "replacement");
  REQUIRE(drive.close(0, replaced.handle) == DriveStatus::ok);

  const auto dir = drive.open(0, open_directory());
  REQUIRE(dir.status == DriveStatus::ok);
  // Fill the bounded cache with a, b, c and swap, then refresh after deleting a.
  REQUIRE(drive.list(0, dir.handle, 0, 64).status == DriveStatus::ok);
  std::filesystem::remove(fixture.root / "a.txt");
  REQUIRE(drive.list(0, dir.handle, 0, 64).status == DriveStatus::ok);
  const auto created = drive.open(0, create_file("d.txt"));
  REQUIRE(created.status == DriveStatus::ok);
  REQUIRE(std::filesystem::exists(fixture.root / "d.txt"));
  REQUIRE(drive.close(0, created.handle) == DriveStatus::ok);
  REQUIRE(drive.close(0, dir.handle) == DriveStatus::ok);
}

TEST_CASE("Host drive directory refresh reclaims deleted and replaced entries at full cache limit") {
  HostFixture fixture;
  fixture.write_file("a.txt", "a");
  fixture.write_file("b.txt", "b");
  fixture.write_file("c.txt", "c");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48, 4);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  const auto dir = drive.open(0, open_directory());
  REQUIRE(dir.status == DriveStatus::ok);
  const auto first = drive.list(0, dir.handle, 0, 64);
  REQUIRE(first.status == DriveStatus::ok);
  REQUIRE(first.entries.size() == 3);
  NativeFileId old_c = 0;
  for (const auto &entry : first.entries)
    if (entry.name == "c.txt") old_c = entry.id;
  REQUIRE(old_c != 0);

  // The cache is now full (root + a, b, c). Replace one entry with a new name
  // and one entry with a different object before the next refresh.
  std::filesystem::remove(fixture.root / "a.txt");
  fixture.write_file("d.txt", "d");
  fixture.write_file("replacement.tmp", "replacement");
  std::filesystem::remove(fixture.root / "c.txt");
  std::filesystem::rename(fixture.root / "replacement.tmp", fixture.root / "c.txt");
  const auto refreshed = drive.list(0, dir.handle, 0, 64);
  REQUIRE(refreshed.status == DriveStatus::ok);
  REQUIRE(refreshed.entries.size() == 3);
  bool saw_b = false, saw_c = false, saw_d = false, saw_a = false;
  for (const auto &entry : refreshed.entries) {
    saw_a = saw_a || entry.name == "a.txt";
    saw_b = saw_b || entry.name == "b.txt";
    saw_c = saw_c || entry.name == "c.txt";
    saw_d = saw_d || entry.name == "d.txt";
    if (entry.name == "c.txt") REQUIRE(entry.id != old_c);
  }
  REQUIRE(saw_b);
  REQUIRE(saw_c);
  REQUIRE(saw_d);
  REQUIRE_FALSE(saw_a);
  const auto created = drive.open(0, create_file("e.txt"));
  REQUIRE(created.status == DriveStatus::limit);
  REQUIRE_FALSE(std::filesystem::exists(fixture.root / "e.txt"));
  REQUIRE(drive.close(0, dir.handle) == DriveStatus::ok);
}

TEST_CASE("Host drive reports preserve timestamp restoration failure") {
  HostFixture fixture;
  fixture.write_file("times.bin", "seed");
  auto opened = open_host_drive(fixture.root, RootAccess::read_only, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  const auto entry = opened.second->resolve("times.bin");
  REQUIRE(entry.status == StoreStatus::ok);
  auto opened_file = opened.second->open(entry.info.id, RootAccess::read_only);
  REQUIRE(opened_file.status == StoreStatus::ok);
  std::array<std::uint8_t, 4> bytes{};
  const auto read = opened_file.file->read(0, bytes, 2);
  REQUIRE(read.status == StoreStatus::io);
  REQUIRE(read.bytes == 4);
  opened_file.file->close();
}

#ifdef _WIN32
TEST_CASE("Host drive treats case variants on Windows as one cached identity") {
  HostFixture fixture;
  fixture.write_file("Case.txt", "case");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  const auto first = drive.open(0, open_file("Case.txt"));
  REQUIRE(first.status == DriveStatus::ok);
  const auto second = drive.open(0, open_file("case.txt"));
  REQUIRE(second.status == DriveStatus::ok);
  REQUIRE(second.info.id == first.info.id);
  REQUIRE(drive.close(0, first.handle) == DriveStatus::ok);
  REQUIRE(drive.close(0, second.handle) == DriveStatus::ok);
}
#else
TEST_CASE("Host drive volume query follows the held root handle after host rename") {
  HostFixture fixture;
  fixture.write_file("seed.txt", "seed");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  const auto moved = fixture.root.string() + "-moved";
  std::filesystem::rename(fixture.root, moved);
  const auto volume = drive.volume(0);
  REQUIRE(volume.status == DriveStatus::ok);
  REQUIRE(volume.total > 0);
  std::filesystem::rename(moved, fixture.root);
}
#endif

TEST_CASE("Host drive preserves file times requested through the drive preserve flags") {
  HostFixture fixture;
  fixture.write_file("times.bin", "seed");
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  DriveSession drive({opened.second}, 128, false);
  DriveOpen request = open_file("times.bin", full_access | DriveAccess::metadata_write);
  const auto file = drive.open(0, request);
  REQUIRE(file.status == DriveStatus::ok);
  FileBasic set{{0, 132000000010000000ULL, 132000000020000000ULL, 0}, file_archive};
  REQUIRE(drive.set_basic(0, file.handle, set) == DriveStatus::ok);
  const auto before = drive.info(0, file.handle).info.basic;
  REQUIRE(before.times[1] == set.times[1]);
  REQUIRE(before.times[2] == set.times[2]);
  FileBasic preserve;
  preserve.times.fill(preserve_file_time);
  REQUIRE(drive.set_basic(0, file.handle, preserve) == DriveStatus::ok);
  const std::array<std::uint8_t, 4> bytes{1, 2, 3, 4};
  REQUIRE(drive.write(0, file.handle, 0, bytes).status == DriveStatus::ok);
  const auto after = drive.info(0, file.handle).info.basic;
  REQUIRE(after.times[1] == before.times[1]);
  REQUIRE(after.times[2] == before.times[2]);
  FileBasic resume;
  resume.times.fill(resume_file_time);
  REQUIRE(drive.set_basic(0, file.handle, resume) == DriveStatus::ok);
  REQUIRE(drive.write(0, file.handle, 4, bytes).status == DriveStatus::ok);
  REQUIRE(drive.close(0, file.handle) == DriveStatus::ok);
  // The host may defer the last-write timestamp update until the writing
  // handle closes, so observe the resumed timestamp through a fresh handle.
  const auto reopened = drive.open(0, open_file("times.bin"));
  REQUIRE(reopened.status == DriveStatus::ok);
  REQUIRE(reopened.info.bytes == 8);
  REQUIRE(reopened.info.basic.times[2] > before.times[2]);
  REQUIRE(drive.close(0, reopened.handle) == DriveStatus::ok);
}

TEST_CASE("Renamed drive handle is retired when the backing object cannot be reopened") {
  HostFixture fixture;
  auto opened = open_host_drive(fixture.root, RootAccess::read_write, 1ULL << 48);
  REQUIRE(opened.first == StoreStatus::ok);
  auto failing = std::make_shared<FailingReopenShare>();
  failing->inner = opened.second;
  DriveSession drive({failing}, 128, false);
  const auto first = drive.open(0, create_file("first.bin"));
  REQUIRE(first.status == DriveStatus::ok);
  const auto sibling = drive.open(0, create_file("sibling.bin"));
  REQUIRE(sibling.status == DriveStatus::ok);
  REQUIRE(drive.rename(0, first.handle, "renamed.bin") == DriveStatus::denied);
  REQUIRE(drive.info(0, first.handle).status == DriveStatus::invalid_handle);
  std::array<std::uint8_t, 1> byte{};
  REQUIRE(drive.read(0, first.handle, 0, byte).status == DriveStatus::invalid_handle);
  REQUIRE(drive.close(0, first.handle) == DriveStatus::invalid_handle);
  REQUIRE(drive.info(0, sibling.handle).status == DriveStatus::ok);
  REQUIRE(drive.close(0, sibling.handle) == DriveStatus::ok);
  REQUIRE(std::filesystem::exists(fixture.root / "renamed.bin"));
}
