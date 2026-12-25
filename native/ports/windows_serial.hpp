#pragma once
#include "backend.hpp"
#include <memory>
#include <string_view>

namespace bridge::ports {
// Accept a numeric inventory name or its canonical local Win32 spelling.
// Zero is always invalid. Never pass the original string to CreateFileW.
unsigned com_number(std::string_view path) noexcept;
std::unique_ptr<Backend> admit_windows_serial(std::string_view path) noexcept;
} // namespace bridge::ports
