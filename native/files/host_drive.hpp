#pragma once
#include "drive.hpp"
#include <filesystem>
#include <memory>

namespace bridge::files {
// Trusted host directory or removable-volume root. Paths are supplied only by
// deployment policy over private IPC; they are never logged or returned.
// id_base must be nonzero and unique among shares in one DriveSession.
std::pair<StoreStatus, std::shared_ptr<DriveShare>> open_host_drive(
    const std::filesystem::path &host_root, RootAccess access, std::uint64_t id_base,
    std::size_t record_limit = maximum_inventory_entries);
std::pair<StoreStatus, std::shared_ptr<DriveShare>> open_host_drive_utf8(
    std::string_view host_root, RootAccess access, std::uint64_t id_base,
    std::size_t record_limit = maximum_inventory_entries);
} // namespace bridge::files
