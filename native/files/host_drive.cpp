#include "host_drive.hpp"
#include <algorithm>
#include <array>
#include <limits>
#include <map>
#include <mutex>
#include <string>
#include <utility>
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <sys/statvfs.h>
#endif

namespace bridge::files {
namespace {
StoreStatus convert(Status status) noexcept {
  switch (status) {
  case Status::ok: return StoreStatus::ok;
  case Status::invalid: return StoreStatus::invalid;
  case Status::denied: return StoreStatus::denied;
  case Status::missing: return StoreStatus::missing;
  case Status::exists: return StoreStatus::exists;
  case Status::disk_full: return StoreStatus::disk_full;
  // A transient host-volume loss is retryable I/O, not a terminal RDPDR
  // device retirement (DriveStatus::unavailable maps to device_not_ready).
  case Status::unavailable: return StoreStatus::io;
  case Status::io: return StoreStatus::io;
  case Status::not_empty: return StoreStatus::not_empty;
  case Status::busy: return StoreStatus::busy;
  }
  return StoreStatus::io;
}

bool valid_name(std::string_view name) noexcept {
  return !name.empty() && name.size() <= maximum_component_bytes &&
         name.find('/') == name.npos && valid_relative_path(name);
}

struct NameLess {
  bool operator()(const std::string &a, const std::string &b) const noexcept {
#ifdef _WIN32
    if (a == b) return false;
    std::array<wchar_t, maximum_component_bytes + 1> left{}, right{};
    const auto la = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, a.data(),
                                        static_cast<int>(a.size()), left.data(),
                                        static_cast<int>(left.size() - 1));
    const auto lb = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, b.data(),
                                        static_cast<int>(b.size()), right.data(),
                                        static_cast<int>(right.size() - 1));
    if (la > 0 && lb > 0) {
      const auto order = CompareStringOrdinal(left.data(), la, right.data(), lb, TRUE);
      if (order == CSTR_LESS_THAN) return true;
      if (order == CSTR_GREATER_THAN) return false;
      return false;
    }
#endif
    return a < b;
  }
};

std::string join_relative(std::string_view parent, std::string_view name) {
  if (parent.empty()) return std::string(name);
  std::string result(parent);
  result.push_back('/');
  result.append(name);
  return result;
}

struct Record {
  NativeFileId id = 0, parent = 0;
  EntryKind kind = EntryKind::file;
  std::string name, relative;
  MetadataResult metadata{};
  FileBasic basic{};
  FileInfo info() const { return {id, parent, kind, metadata.bytes, name, basic}; }
};

struct State {
  SafeRoot root;
  const RootAccess access;
  const std::filesystem::path path;
  const NativeFileId base;
  const std::size_t record_limit;
  FileIdentity root_identity{};
  mutable std::recursive_mutex mutex;
  std::map<NativeFileId, Record> records;
  std::map<NativeFileId, std::map<std::string, NativeFileId, NameLess>> children;
  std::map<NativeFileId, std::vector<NativeFileId>> listings;
  NativeFileId next_id;

  State(SafeRoot opened, RootAccess mode, std::filesystem::path host_path, NativeFileId base_id,
        std::size_t limit)
      : root(std::move(opened)), access(mode), path(std::move(host_path)), base(base_id),
        record_limit(limit), next_id(base_id + 1) {}

  // A temporarily absent removable volume is a retryable I/O condition, never
  // a terminal retirement of the whole RDPDR device. Reopen only the original
  // policy path and only when the volume/root identity is unchanged.
  StoreStatus ensure_root_locked() {
    const auto probe = root.stat_host("");
    if (probe.status == Status::ok && probe.metadata.status == Status::ok) return StoreStatus::ok;
    auto opened = SafeRoot::open_host(path, access);
    if (opened.first != Status::ok) return StoreStatus::io;
    const auto stat = opened.second.stat_host("");
    if (stat.status != Status::ok || stat.kind != EntryKind::directory ||
        stat.metadata.status != Status::ok || stat.metadata.identity != root_identity)
      return StoreStatus::io;
    root = std::move(opened.second);
    return StoreStatus::ok;
  }

  Record *find(NativeFileId id) const {
    const auto at = records.find(id);
    return at == records.end() ? nullptr : const_cast<Record *>(&at->second);
  }

  void erase_subtree_locked(NativeFileId id) {
    const auto at = records.find(id);
    if (at == records.end()) return;
    if (at->second.kind == EntryKind::directory) {
      const auto children_at = children.find(id);
      if (children_at != children.end()) {
        std::vector<NativeFileId> descendants;
        descendants.reserve(children_at->second.size());
        for (const auto &item : children_at->second) descendants.push_back(item.second);
        for (const auto child : descendants) erase_subtree_locked(child);
        children.erase(id);
      }
    }
    listings.erase(id);
    records.erase(id);
  }

  void remove_child_locked(NativeFileId parent, const std::string &name) {
    const auto parent_at = children.find(parent);
    if (parent_at == children.end()) return;
    const auto at = parent_at->second.find(name);
    if (at == parent_at->second.end()) return;
    const auto id = at->second;
    parent_at->second.erase(at);
    erase_subtree_locked(id);
  }

  void prune_unreachable_locked() {
    std::vector<NativeFileId> stack{base};
    std::vector<NativeFileId> reachable;
    while (!stack.empty()) {
      const auto id = stack.back();
      stack.pop_back();
      const auto at = records.find(id);
      if (at == records.end()) continue;
      reachable.push_back(id);
      if (at->second.kind != EntryKind::directory) continue;
      const auto children_at = children.find(id);
      if (children_at == children.end()) continue;
      for (const auto &item : children_at->second) stack.push_back(item.second);
    }
    std::map<NativeFileId, Record> kept;
    for (const auto id : reachable) {
      const auto at = records.find(id);
      if (at != records.end()) kept.emplace(id, at->second);
    }
    records.swap(kept);
    for (auto it = children.begin(); it != children.end();) {
      if (!records.count(it->first)) it = children.erase(it);
      else {
        for (auto child = it->second.begin(); child != it->second.end();) {
          if (!records.count(child->second) || child->second == it->first)
            child = it->second.erase(child);
          else
            ++child;
        }
        ++it;
      }
    }
    for (auto it = listings.begin(); it != listings.end();) {
      if (!records.count(it->first)) it = listings.erase(it);
      else {
        auto &ids = it->second;
        ids.erase(std::remove_if(ids.begin(), ids.end(), [&](NativeFileId id) {
                    return !records.count(id);
                  }),
                  ids.end());
        ++it;
      }
    }
  }

  bool descendant(NativeFileId id, NativeFileId ancestor) const {
    for (unsigned depth = 0; depth <= maximum_path_depth; ++depth) {
      if (id == ancestor) return true;
      const auto *record = find(id);
      if (!record || record->id == record->parent) return false;
      id = record->parent;
    }
    return false;
  }

  bool scoped(NativeFileId scope, NativeFileId id) const {
    return find(id) && descendant(id, scope);
  }

  StoreStatus refresh_locked(Record &record) {
    const auto stat = root.stat_host(record.relative);
    if (stat.status != Status::ok) return convert(stat.status);
    if (stat.metadata.status != Status::ok) return convert(stat.metadata.status);
    if (stat.kind != record.kind || stat.metadata.identity != record.metadata.identity)
      return StoreStatus::missing;
    record.metadata = stat.metadata;
    record.basic = stat.basic;
    return StoreStatus::ok;
  }

  Record *register_locked(NativeFileId parent, std::string_view name, std::string relative,
                          EntryKind kind, const MetadataResult &metadata, const FileBasic &basic) {
    auto &siblings = children[parent];
    const auto existing = siblings.find(std::string(name));
    if (existing != siblings.end()) {
      auto *record = find(existing->second);
      if (record && record->kind == kind &&
          record->metadata.identity == metadata.identity) {
        record->relative = std::move(relative);
        record->metadata = metadata;
        record->basic = basic;
        return record;
      }
      // A different object now occupies this name (or the kind changed).
      // Retire only this stale subtree/record; open file handles retain their
      // own native handle while new lookups receive a fresh identity.
      const auto old_id = existing->second;
      siblings.erase(existing);
      erase_subtree_locked(old_id);
    }
    if (records.size() >= record_limit)
      prune_unreachable_locked();
    if (records.size() >= record_limit ||
        next_id == (std::numeric_limits<NativeFileId>::max)())
      return nullptr;
    Record record;
    record.id = next_id++;
    record.parent = parent;
    record.kind = kind;
    record.name = std::string(name);
    record.relative = std::move(relative);
    record.metadata = metadata;
    record.basic = basic;
    const auto id = record.id;
    records.emplace(id, std::move(record));
    children[parent][std::string(name)] = id;
    return find(id);
  }
};

class HostDriveFile final : public DriveFile {
  File file_;
  std::shared_ptr<State> state_;
  std::string relative_;
  FileIdentity identity_;
  std::mutex mutex_;
  RootAccess access_;
public:
  HostDriveFile(File file, std::shared_ptr<State> state, std::string relative,
                FileIdentity identity, RootAccess access)
      : file_(std::move(file)), state_(std::move(state)), relative_(std::move(relative)),
        identity_(identity), access_(access) {}
  Status restore_times(const FileBasicResult &before, std::uint8_t preserve) {
    auto restore = before.basic;
    // IO only mutates access and write/modify times. Creation and change
    // times are host-managed and must not be rewritten here.
    restore.times[0] = 0;
    restore.times[3] = 0;
    for (std::size_t i = 1; i <= 2; ++i)
      if (!(preserve & (1U << i))) restore.times[i] = 0;
    if (!restore.times[1] && !restore.times[2]) return Status::ok;
#ifdef _WIN32
    // Windows suppresses automatic timestamp updates after a timestamp is
    // written through the same handle. Restore through a separate verified
    // attribute handle so later host writes keep updating timestamps.
    return state_->root.set_times_host(relative_, identity_, restore);
#else
    return file_.set_times(restore, 0);
#endif
  }
  StoreIo read(std::uint64_t offset, ::bridge::compat::span<std::uint8_t> output,
               std::uint8_t preserve) override {
    std::lock_guard lock(mutex_);
    const bool keep_access = (preserve & 2U) != 0;
    FileBasicResult before{Status::ok, {}};
    if (keep_access) {
      before = file_.basic();
      if (before.status != Status::ok) return {StoreStatus::io, 0};
    }
    const auto result = file_.read(offset, output);
    if (result.status != Status::ok) {
      if (keep_access) (void)restore_times(before, preserve);
      return {convert(result.status), result.bytes};
    }
    if (keep_access) {
      const auto restored = restore_times(before, preserve);
      if (restored != Status::ok) return {StoreStatus::io, result.bytes};
    }
    return {StoreStatus::ok, result.bytes};
  }
  StoreIo write(std::uint64_t offset, ::bridge::compat::span<const std::uint8_t> input,
                std::uint8_t preserve) override {
    std::lock_guard lock(mutex_);
    if (access_ != RootAccess::read_write) return {StoreStatus::denied, 0};
    const bool keep = (preserve & 6U) != 0;
    FileBasicResult before{Status::ok, {}};
    if (keep) {
      before = file_.basic();
      if (before.status != Status::ok) return {StoreStatus::io, 0};
    }
    const auto result = file_.write(offset, input);
    const auto restored = keep ? restore_times(before, preserve) : Status::ok;
    if (result.status == Status::ok && restored != Status::ok)
      return {StoreStatus::io, result.bytes};
    return {convert(result.status), result.bytes};
  }
  StoreIo append(::bridge::compat::span<const std::uint8_t> input, std::uint8_t preserve) override {
    std::lock_guard lock(mutex_);
    if (access_ != RootAccess::read_write) return {StoreStatus::denied, 0};
    const auto size = file_.size();
    if (size.status != Status::ok) return {convert(size.status), 0};
    const bool keep = (preserve & 6U) != 0;
    FileBasicResult before{Status::ok, {}};
    if (keep) {
      before = file_.basic();
      if (before.status != Status::ok) return {StoreStatus::io, 0};
    }
    const auto result = file_.write(size.bytes, input);
    const auto restored = keep ? restore_times(before, preserve) : Status::ok;
    if (result.status == Status::ok && restored != Status::ok)
      return {StoreStatus::io, result.bytes};
    return {convert(result.status), result.bytes};
  }
  StoreStatus resize(std::uint64_t bytes, std::uint8_t preserve) override {
    std::lock_guard lock(mutex_);
    if (access_ != RootAccess::read_write) return StoreStatus::denied;
    const bool keep = (preserve & 6U) != 0;
    FileBasicResult before{Status::ok, {}};
    if (keep) {
      before = file_.basic();
      if (before.status != Status::ok) return StoreStatus::io;
    }
    const auto status = convert(file_.resize(bytes));
    const auto restored = keep ? restore_times(before, preserve) : Status::ok;
    if (status == StoreStatus::ok && restored != Status::ok) return StoreStatus::io;
    return status;
  }
  StoreSize size() override {
    std::lock_guard lock(mutex_);
    const auto result = file_.size();
    return {convert(result.status), result.bytes};
  }
  void close() override {
    std::lock_guard lock(mutex_);
    file_ = File{};
  }
};

class HostDriveShare final : public DriveShare {
  std::shared_ptr<State> state_;
  NativeFileId root_;
  RootAccess access_;

  std::pair<StoreStatus, FileInfo> info_locked(NativeFileId id, bool refresh) const {
    auto *record = state_->find(id);
    if (!record || !state_->scoped(root_, id)) return {StoreStatus::missing, {}};
    if (refresh && id != root_) {
      const auto status = state_->refresh_locked(*record);
      if (status != StoreStatus::ok) return {status, {}};
    }
    return {StoreStatus::ok, record->info()};
  }

  StoreStatus resolve_locked(std::string_view path, FileInfo &info) const {
    auto *scope_record = state_->find(root_);
    if (!scope_record || scope_record->kind != EntryKind::directory) return StoreStatus::missing;
    auto id = root_;
    if (!path.empty()) {
      while (!path.empty()) {
        const auto slash = path.find('/');
        const auto component = path.substr(0, slash);
        const auto *parent = state_->find(id);
        if (!parent || parent->kind != EntryKind::directory) return StoreStatus::missing;
        const auto relative = join_relative(parent->relative, component);
        const auto stat = state_->root.stat_host(relative);
        if (stat.status == Status::missing) {
          state_->remove_child_locked(id, std::string(component));
          return StoreStatus::missing;
        }
        if (stat.status != Status::ok) return convert(stat.status);
        if (stat.metadata.status != Status::ok) return convert(stat.metadata.status);
        const auto *child = state_->register_locked(id, component, relative, stat.kind,
                                                    stat.metadata, stat.basic);
        if (!child) return StoreStatus::limit;
        id = child->id;
        if (slash == path.npos) break;
        path.remove_prefix(slash + 1);
      }
      const auto *record = state_->find(id);
      if (!record) return StoreStatus::missing;
      info = record->info();
      return StoreStatus::ok;
    }
    const auto status = info_locked(id, true);
    if (status.first != StoreStatus::ok) return status.first;
    info = status.second;
    return StoreStatus::ok;
  }

  static bool writable(RootAccess access) noexcept { return access == RootAccess::read_write; }
  bool can_write() const noexcept { return writable(state_->access) && writable(access_); }

public:
  HostDriveShare(std::shared_ptr<State> state, NativeFileId root, RootAccess access)
      : state_(std::move(state)), root_(root), access_(access) {}

  RootAccess access() const noexcept override { return access_; }
  NativeFileId root() const noexcept override { return root_; }

  DriveVolume volume() const override {
    std::lock_guard lock(state_->mutex);
    if (state_->ensure_root_locked() != StoreStatus::ok)
      return {DriveStatus::io, access_, 0, 0, false};
    const auto info = state_->root.volume_host();
    if (info.status != Status::ok)
      return {DriveStatus::io, access_, 0, 0, false};
    return {DriveStatus::ok, access_, info.total, info.available, false};
  }

  EntryResult resolve(std::string_view path) const override {
    if (!state_ || (!path.empty() && !valid_relative_path(path))) return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, {}};
    FileInfo info;
    const auto status = resolve_locked(path, info);
    return {status, status == StoreStatus::ok ? info : FileInfo{}};
  }

  EntryResult info(NativeFileId id) const override {
    if (!state_) return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, {}};
    const auto result = info_locked(id, true);
    return {result.first, result.first == StoreStatus::ok ? result.second : FileInfo{}};
  }

  EntryResult find_child(NativeFileId parent, std::string_view name) const override {
    if (!state_ || !valid_name(name)) return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, {}};
    auto *parent_record = state_->find(parent);
    if (!parent_record || !state_->scoped(root_, parent)) return {StoreStatus::missing};
    if (parent_record->kind != EntryKind::directory) return {StoreStatus::not_empty, {}};
    const auto relative = join_relative(parent_record->relative, name);
    const auto stat = state_->root.stat_host(relative);
    if (stat.status == Status::missing) {
      state_->remove_child_locked(parent, std::string(name));
      return {StoreStatus::missing};
    }
    if (stat.status != Status::ok) return {convert(stat.status)};
    if (stat.metadata.status != Status::ok) return {convert(stat.metadata.status)};
    const auto *record = state_->register_locked(parent, name, relative, stat.kind,
                                                 stat.metadata, stat.basic);
    if (!record) return {StoreStatus::limit};
    return {StoreStatus::ok, record->info()};
  }

  EntryResult create_entry(NativeFileId parent, std::string_view name, EntryKind kind) override {
    if (!state_ || !valid_name(name) || (kind != EntryKind::file && kind != EntryKind::directory))
      return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, {}};
    if (!can_write()) return {StoreStatus::denied};
    if (!state_->scoped(root_, parent)) return {StoreStatus::missing};
    auto *parent_record = state_->find(parent);
    if (!parent_record || parent_record->kind != EntryKind::directory)
      return {StoreStatus::missing};
    const auto relative = join_relative(parent_record->relative, name);
    const auto existing = state_->root.stat_host(relative);
    if (existing.status == Status::ok) return {StoreStatus::exists};
    if (existing.status != Status::missing) return {convert(existing.status)};
    state_->remove_child_locked(parent, std::string(name));
    if (parent_record->relative.size() + 1 + name.size() > maximum_path_bytes)
      return {StoreStatus::limit};
    if (state_->records.size() >= state_->record_limit)
      state_->prune_unreachable_locked();
    if (state_->records.size() >= state_->record_limit)
      return {StoreStatus::limit};
    if (kind == EntryKind::directory) {
      const auto status = state_->root.create_directory(relative);
      if (status != Status::ok) return {convert(status)};
    } else {
      auto opened = state_->root.open_file(relative, OpenMode::create_new);
      if (opened.status != Status::ok) return {convert(opened.status)};
    }
    const auto rollback = [&](StoreStatus failure) -> StoreStatus {
      const auto removed = state_->root.remove(relative, kind);
      state_->remove_child_locked(parent, std::string(name));
      state_->listings.erase(parent);
      // A failed rollback leaves an untracked physical entry; report the
      // uncertain retained state instead of masking it with the original error.
      if (removed != Status::ok && removed != Status::missing)
        return StoreStatus::retained;
      return failure;
    };
    const auto stat = state_->root.stat_host(relative);
    if (stat.status != Status::ok)
      return {rollback(convert(stat.status))};
    if (stat.metadata.status != Status::ok)
      return {rollback(convert(stat.metadata.status))};
    const auto *record = state_->register_locked(parent, name, relative, stat.kind,
                                                 stat.metadata, stat.basic);
    if (!record)
      return {rollback(StoreStatus::limit)};
    state_->listings.erase(parent);
    return {StoreStatus::ok, record->info()};
  }

  DriveOpenView open(NativeFileId id, RootAccess access) override {
    if (!state_) return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, nullptr};
    if (!state_->scoped(root_, id)) return {StoreStatus::missing, nullptr};
    auto *record = state_->find(id);
    if (!record || record->kind != EntryKind::file) return {StoreStatus::missing, nullptr};
    if (!writable(access) && access != RootAccess::read_only) return {StoreStatus::invalid, nullptr};
    if (access == RootAccess::read_write && !can_write()) return {StoreStatus::denied, nullptr};
    auto opened = state_->root.open_file(record->relative,
        access == RootAccess::read_only ? OpenMode::read : OpenMode::read_write);
    if (opened.status != Status::ok) return {convert(opened.status), nullptr};
    const auto actual = opened.file.metadata();
    if (actual.status != Status::ok) {
      opened.file = File{};
      return {convert(actual.status), nullptr};
    }
    if (actual.identity != record->metadata.identity) {
      opened.file = File{};
      return {StoreStatus::missing, nullptr};
    }
    record->metadata.bytes = actual.bytes;
    return {StoreStatus::ok,
            std::make_unique<HostDriveFile>(std::move(opened.file), state_, record->relative,
                                            record->metadata.identity, access)};
  }

  FilePage list(NativeFileId parent, NativeFileId after, std::size_t count) const override {
    if (!state_ || !count || count > maximum_file_page) return {};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, 0, {}};
    if (!state_->scoped(root_, parent)) return {StoreStatus::missing, 0, {}};
    auto *parent_record = state_->find(parent);
    if (!parent_record || parent_record->kind != EntryKind::directory)
      return {StoreStatus::missing, 0, {}};
    auto &cache = state_->listings[parent];
    if (after == 0 || cache.empty()) {
      const auto parent_relative = parent_record->relative;
      const auto listing = state_->root.list_host(parent_relative, 65536);
      if (listing.status != Status::ok) return {convert(listing.status), 0, {}};
      std::vector<HostDirectoryEntry> entries = listing.entries;
      std::sort(entries.begin(), entries.end(), [](const auto &a, const auto &b) {
        return NameLess{}(a.name, b.name);
      });
      struct RefreshEntry {
        std::string name;
        std::string relative;
        HostStatResult stat;
        NativeFileId id = 0;
      };
      std::vector<RefreshEntry> refreshed;
      refreshed.reserve(entries.size());
      std::map<std::string, NativeFileId, NameLess> retained;
      const auto children_at = state_->children.find(parent);
      for (const auto &entry : entries) {
        if (!valid_name(entry.name) || entry.metadata.status != Status::ok)
          return {StoreStatus::denied, 0, {}};
        const auto relative = join_relative(parent_relative, entry.name);
        auto stat = state_->root.stat_host(relative);
        if (stat.status == Status::missing) continue;
        // Inaccessible volume metadata (for example System Volume Information)
        // is not part of the share view; one hidden child must not hide the rest.
        if (stat.status == Status::denied) continue;
        if (stat.status != Status::ok)
          return {convert(stat.status), 0, {}};
        if (stat.metadata.status != Status::ok)
          return {convert(stat.metadata.status), 0, {}};
        RefreshEntry item;
        item.name = entry.name;
        item.relative = relative;
        item.stat = std::move(stat);
        if (children_at != state_->children.end()) {
          const auto found = children_at->second.find(entry.name);
          if (found != children_at->second.end()) {
            auto *record = state_->find(found->second);
            if (record && record->kind == item.stat.kind &&
                record->metadata.identity == item.stat.metadata.identity) {
              item.id = record->id;
              record->relative = item.relative;
              record->metadata = item.stat.metadata;
              record->basic = item.stat.basic;
              retained[item.name] = item.id;
            }
          }
        }
        refreshed.push_back(std::move(item));
      }
      // Phase 1: replace the child map with identity-matched records and prune
      // disconnected stale subtrees before Phase 2 allocates new records. This
      // lets a full cache reclaim deleted/replaced entries in the same refresh.
      state_->children[parent] = std::move(retained);
      state_->prune_unreachable_locked();
      // Phase 2: register new or replaced entries into the reclaimed capacity.
      std::vector<NativeFileId> ids;
      ids.reserve(refreshed.size());
      for (auto &item : refreshed) {
        if (item.id) {
          ids.push_back(item.id);
          continue;
        }
        const auto *record = state_->register_locked(
            parent, item.name, item.relative, item.stat.kind, item.stat.metadata,
            item.stat.basic);
        if (!record) return {StoreStatus::limit, 0, {}};
        ids.push_back(record->id);
      }
      cache = std::move(ids);
    }
    std::size_t start = 0;
    if (after != 0) {
      const auto found = std::find(cache.begin(), cache.end(), after);
      if (found == cache.end()) return {StoreStatus::ok, 0, {}};
      start = static_cast<std::size_t>(found - cache.begin() + 1);
    }
    FilePage page{StoreStatus::ok, 0, {}};
    std::size_t index = start;
    for (; index < cache.size() && page.entries.size() < count; ++index) {
      const auto *record = state_->find(cache[index]);
      if (!record) continue;
      page.entries.push_back(record->info());
    }
    if (page.entries.size() == count) {
      for (; index < cache.size(); ++index) {
        if (state_->find(cache[index])) {
          page.next = page.entries.back().id;
          break;
        }
      }
    }
    return page;
  }

  StoreStatus rename(NativeFileId id, NativeFileId parent, std::string_view name, bool replace,
                     std::uint8_t) override {
    if (!state_ || !valid_name(name)) return StoreStatus::invalid;
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok) return live;
    if (!can_write()) return StoreStatus::denied;
    if (id == root_ || !state_->scoped(root_, id)) return StoreStatus::denied;
    auto *record = state_->find(id);
    auto *parent_record = state_->find(parent);
    if (!record || !parent_record || !state_->scoped(root_, parent)) return StoreStatus::missing;
    if (parent_record->kind != EntryKind::directory) return StoreStatus::not_empty;
    if (record->parent == parent && record->name == name) return StoreStatus::ok;
    const auto target = join_relative(parent_record->relative, name);
    if (target.size() > maximum_path_bytes) return StoreStatus::limit;
    const auto status = state_->root.rename(record->relative, target, record->kind,
        replace ? RenameMode::replace_file : RenameMode::no_replace);
    if (status != Status::ok) return convert(status);
    auto &old_siblings = state_->children[record->parent];
    old_siblings.erase(record->name);
    auto &new_siblings = state_->children[parent];
    if (const auto replaced = new_siblings.find(std::string(name)); replaced != new_siblings.end()) {
      const auto replaced_id = replaced->second;
      if (replaced_id != id) {
        state_->records.erase(replaced_id);
        state_->children.erase(replaced_id);
        state_->listings.erase(replaced_id);
      }
    }
    const auto old_relative = record->relative;
    const auto old_parent = record->parent;
    record->parent = parent;
    record->name = std::string(name);
    record->relative = target;
    new_siblings[record->name] = id;
    state_->listings.erase(old_parent);
    state_->listings.erase(parent);
    if (record->kind == EntryKind::directory) {
      for (auto &item : state_->records) {
        auto &child = item.second;
        if (child.id == id || child.relative.size() <= old_relative.size()) continue;
        if (child.relative.compare(0, old_relative.size(), old_relative) == 0 &&
            child.relative[old_relative.size()] == '/') {
          child.relative = target + child.relative.substr(old_relative.size());
        }
      }
    }
    return StoreStatus::ok;
  }

  StoreStatus set_basic(NativeFileId id, const FileBasic &basic, std::uint8_t preserve) override {
    if (!state_) return StoreStatus::invalid;
    if (!valid_basic(basic, true)) return StoreStatus::invalid;
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok) return live;
    if (!can_write() || id == root_ || !state_->scoped(root_, id)) return StoreStatus::denied;
    auto *record = state_->find(id);
    if (!record) return StoreStatus::missing;
    const auto status = state_->root.set_basic_host(record->relative, record->kind, basic, preserve);
    if (status != Status::ok) return convert(status);
    const auto stat = state_->root.stat_host(record->relative);
    if (stat.status == Status::ok) {
      record->metadata = stat.metadata;
      record->basic = stat.basic;
    }
    return StoreStatus::ok;
  }

  StoreStatus remove(NativeFileId id) override {
    if (!state_) return StoreStatus::invalid;
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok) return live;
    if (!can_write() || id == root_ || !state_->scoped(root_, id)) return StoreStatus::denied;
    auto *record = state_->find(id);
    if (!record) return StoreStatus::missing;
    if (record->kind == EntryKind::directory && !state_->children[id].empty())
      return StoreStatus::not_empty;
    const auto status = state_->root.remove(record->relative, record->kind, record->metadata.identity);
    if (status != Status::ok) return convert(status);
    const auto parent = record->parent;
    const auto name = record->name;
    state_->children[parent].erase(name);
    state_->children.erase(id);
    state_->listings.erase(id);
    state_->listings.erase(parent);
    state_->records.erase(id);
    return StoreStatus::ok;
  }

  std::pair<StoreStatus, std::shared_ptr<DriveShare>> scope(NativeFileId id,
                                                              RootAccess access) const override {
    if (!state_) return {StoreStatus::invalid, nullptr};
    std::lock_guard lock(state_->mutex);
    if (const auto live = state_->ensure_root_locked(); live != StoreStatus::ok)
      return {live, nullptr};
    if (access == RootAccess::read_write && !writable(access_)) return {StoreStatus::denied, nullptr};
    if (access != RootAccess::read_only && access != RootAccess::read_write)
      return {StoreStatus::invalid, nullptr};
    if (!state_->scoped(root_, id)) return {StoreStatus::missing, nullptr};
    auto *record = state_->find(id);
    if (!record || record->kind != EntryKind::directory) return {StoreStatus::missing, nullptr};
    return {StoreStatus::ok, std::make_shared<HostDriveShare>(state_, id, access)};
  }
};
} // namespace

std::pair<StoreStatus, std::shared_ptr<DriveShare>> open_host_drive(
    const std::filesystem::path &host_root, RootAccess access, std::uint64_t id_base,
    std::size_t record_limit) {
  if (!id_base || !record_limit || record_limit > maximum_inventory_entries)
    return {StoreStatus::invalid, nullptr};
  auto opened = SafeRoot::open_host(host_root, access);
  if (opened.first != Status::ok) return {convert(opened.first), nullptr};
  auto state = std::make_shared<State>(std::move(opened.second), access, host_root, id_base,
                                       record_limit);
  std::lock_guard lock(state->mutex);
  const auto stat = state->root.stat_host("");
  if (stat.status != Status::ok || stat.kind != EntryKind::directory ||
      stat.metadata.status != Status::ok)
    return {stat.status == Status::ok ? StoreStatus::denied : convert(stat.status), nullptr};
  Record root;
  root.id = id_base;
  root.parent = id_base;
  root.kind = EntryKind::directory;
  root.relative.clear();
  root.metadata = stat.metadata;
  root.metadata.bytes = 0;
  root.basic = stat.basic;
  state->root_identity = stat.metadata.identity;
  state->records.emplace(id_base, std::move(root));
  return {StoreStatus::ok, std::make_shared<HostDriveShare>(std::move(state), id_base, access)};
}
std::pair<StoreStatus, std::shared_ptr<DriveShare>> open_host_drive_utf8(
    std::string_view host_root, RootAccess access, std::uint64_t id_base,
    std::size_t record_limit) {
  if (host_root.empty() || host_root.size() > maximum_path_bytes ||
      !record_limit || record_limit > maximum_inventory_entries)
    return {StoreStatus::invalid, nullptr};
#ifdef _WIN32
  const auto count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, host_root.data(),
                                         static_cast<int>(host_root.size()), nullptr, 0);
  if (count <= 0) return {StoreStatus::invalid, nullptr};
  std::wstring path(static_cast<std::size_t>(count), L'\0');
  if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, host_root.data(),
                          static_cast<int>(host_root.size()), path.data(), count) != count)
    return {StoreStatus::invalid, nullptr};
  return open_host_drive(std::filesystem::path(std::move(path)), access, id_base, record_limit);
#else
  return open_host_drive(std::filesystem::path(std::string(host_root)), access, id_base,
                         record_limit);
#endif
}
} // namespace bridge::files
