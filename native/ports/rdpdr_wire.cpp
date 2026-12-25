#include "rdpdr_wire.hpp"
#include <algorithm>
#include <limits>
#include <utility>

namespace bridge::ports::rdpdr {
namespace {
// MajorFunction values from freerdp/channels/rdpdr.h. MinorFunction is unused.
constexpr std::uint32_t create = 0, close_port = 2, read_port = 3, write_port = 4, control = 14;
constexpr std::size_t header = 32;
void increment(std::uint32_t &count) noexcept {
  if (count != (std::numeric_limits<std::uint32_t>::max)()) ++count;
}
std::uint32_t little(compat::span<const std::uint8_t> bytes, std::size_t at) noexcept {
  return std::uint32_t(bytes[at]) | std::uint32_t(bytes[at + 1]) << 8U |
         std::uint32_t(bytes[at + 2]) << 16U | std::uint32_t(bytes[at + 3]) << 24U;
}
}

void Wire::record_close() noexcept {
  if (std::exchange(is_open_, false)) increment(activity_.closed);
}

bool Wire::reset() noexcept {
  if (stopped_) return false;
  if (!handle_) return true;
  if (backend_.close(std::exchange(handle_, 0U)) == Outcome::ok) {
    record_close();
    return true;
  }
  shutdown();
  return false;
}

void Wire::shutdown() noexcept {
  if (stopped_) return;
  stopped_ = true;
  backend_.request_stop();
  if (handle_) (void)backend_.close(std::exchange(handle_, 0U));
  record_close();
}

Reply Wire::request(std::uint32_t major, std::uint32_t file,
                    compat::span<const std::uint8_t> input,
                    compat::span<std::uint8_t> output) noexcept {
  if (major != create && major != close_port && major != read_port &&
      major != write_port && major != control)
    return {Status::not_supported, 0};
  const std::size_t width = major == read_port || major == control ? 4 : 5;
  if (output.size() < width) return {Status::buffer_too_small, 0};
  const auto reply = [&](Status status, std::uint32_t value = 0, std::size_t extra = 0) {
    for (unsigned i = 0; i < 4; ++i)
      output[i] = static_cast<std::uint8_t>(value >> (8U * i));
    if (width == 5) output[4] = 0;
    return Reply{status, width + extra};
  };
  if (stopped_) return reply(Status::device_not_ready);
  if (input.size() < header || input.size() > header + maximum_transfer)
    return reply(Status::invalid_parameter);
  const auto payload = input.subspan(header);
  if (major == create) {
    // Only the deployment binding identifies a port. Never interpret a peer path.
    if (file || little(input, 28) || !payload.empty()) return reply(Status::invalid_parameter);
    if (handle_) return reply(Status::sharing_violation);
    if (generation_ == (std::numeric_limits<std::uint32_t>::max)())
      return reply(Status::device_not_ready);
    const auto opened = backend_.open();
    handle_ = opened.file_id;
    if (opened.outcome == Outcome::failed && !handle_) return reply(Status::access_denied);
    if (opened.outcome != Outcome::ok || !handle_) {
      shutdown();
      return reply(Status::io_device_error);
    }
    is_open_ = true;
    used_ = false;
    increment(activity_.opened);
    return reply(Status::success, ++generation_);
  }
  if (!handle_ || file != generation_) return reply(Status::invalid_handle);
  if (major == close_port) {
    if (!payload.empty()) return reply(Status::invalid_parameter);
    return reply(reset() ? Status::success : Status::io_device_error);
  }

  const auto length = little(input, 0);
  if (length > maximum_transfer) return reply(Status::invalid_parameter);
  const bool writing = major == write_port;
  if (!writing && length > output.size() - width) return reply(Status::buffer_too_small);
  auto target = output.subspan(width, writing ? 0 : length);
  IoResult result;
  if (major == control) {
    if (little(input, 4) != payload.size()) return reply(Status::invalid_parameter);
    const auto code = static_cast<Control>(little(input, 8));
    if (kind_ != Kind::serial) return reply(Status::not_supported);
    switch (code) {
    case Control::get_baud:
    case Control::get_line:
      if (!payload.empty() || length != (code == Control::get_baud ? 4U : 3U))
        return reply(Status::invalid_parameter);
      break;
    case Control::set_baud:
      if (payload.size() != 4 || length || !little(payload, 0)) return reply(Status::invalid_parameter);
      break;
    case Control::set_line:
      if (length || !valid_line(payload)) return reply(Status::invalid_parameter);
      break;
    default:
      return reply(Status::not_supported);
    }
    std::fill(target.begin(), target.end(), std::uint8_t{0});
    const auto io = backend_.control(handle_, code, payload, target);
    if (code == Control::get_line && io.outcome == Outcome::ok && !valid_line(target))
      result = {Outcome::uncertain, 0};
    else
      result = {io.outcome, io.bytes};
  } else {
    // Offsets and padding do not select memory or host file positions.
    if (payload.size() != (writing ? length : 0U)) return reply(Status::invalid_parameter);
    if (!length) return reply(Status::success);
    if (writing) result = backend_.write(handle_, payload);
    else {
      std::fill(target.begin(), target.end(), std::uint8_t{0});
      result = backend_.read(handle_, target);
    }
  }
  if (result.outcome != Outcome::ok || result.bytes > length ||
      (major == control && result.bytes != length)) {
    std::fill(target.begin(), target.end(), std::uint8_t{0});
    if (result.outcome != Outcome::failed || result.bytes) {
      increment(activity_.retired_on_io_error);
      if (result.outcome == Outcome::cancelled) increment(activity_.cancelled_io);
      shutdown();
    }
    return reply(Status::io_device_error);
  }
  if ((major == control || result.bytes) && !std::exchange(used_, true))
    increment(activity_.used);
  return reply(Status::success, static_cast<std::uint32_t>(result.bytes),
               writing ? 0 : result.bytes);
}
} // namespace bridge::ports::rdpdr
