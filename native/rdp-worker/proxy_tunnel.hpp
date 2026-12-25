#pragma once

#include <atomic>
#include <chrono>
#include <cstdint>
#include <freerdp/transport_io.h>
#include <string_view>
#include "../compat/span.hpp"

namespace bridge::rdp {
// Borrows the SDK's TCP layer until the tunnel is established. FreeRDP owns
// all subsequent RDP and TLS traffic, including target certificate checks.
bool negotiate_proxy_tunnel(rdpTransportLayer &layer, std::uint8_t type,
                            std::string_view target, std::uint16_t port,
                            compat::span<const std::uint8_t> username,
                            compat::span<const std::uint8_t> password,
                            std::chrono::steady_clock::time_point deadline,
                            const std::atomic<bool> &stopping,
                            const std::atomic<bool> &timed_out);
}
