#include "backend.hpp"

namespace bridge::ports {
OpenResult RefusingBackend::open() noexcept { return {}; }
IoResult RefusingBackend::read(std::uint32_t, compat::span<std::uint8_t>) noexcept { return {}; }
IoResult RefusingBackend::write(std::uint32_t, compat::span<const std::uint8_t>) noexcept { return {}; }
Outcome RefusingBackend::close(std::uint32_t) noexcept { return Outcome::failed; }
ControlResult RefusingBackend::control(std::uint32_t, Control,
                                       compat::span<const std::uint8_t>,
                                       compat::span<std::uint8_t>) noexcept {
  return {};
}
} // namespace bridge::ports
