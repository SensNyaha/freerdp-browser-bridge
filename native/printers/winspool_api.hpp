#pragma once
#ifdef _WIN32
#include "winspool_core.hpp"
namespace bridge::printers::spool {
class WindowsApi final : public Api {
public:
  Open open(std::string_view) noexcept override;
  bool spooling(Handle, std::string_view) noexcept override;
  std::uint32_t start(Handle, std::string_view) noexcept override;
  bool start_page(Handle) noexcept override;
  Written write(Handle, compat::span<const std::uint8_t>) noexcept override;
  bool end_page(Handle) noexcept override;
  bool end(Handle) noexcept override;
  Identity identity(Handle, std::uint32_t, std::string_view) noexcept override;
  bool cancel(Handle) noexcept override;
  bool close(Handle) noexcept override;
};
} // namespace bridge::printers::spool
#endif
