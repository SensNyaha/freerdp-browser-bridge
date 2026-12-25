#include "rdpdr_wire.hpp"
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <vector>

using namespace bridge::ports;
using namespace bridge::ports::rdpdr;
namespace {
struct Fake final : Backend {
  unsigned opens = 0, closes = 0, stops = 0, calls = 0;
  bool wrong_id = false;
  OpenResult opening{Outcome::ok, 72};
  Outcome closing = Outcome::ok;
  IoResult io{Outcome::ok, 1};
  OpenResult open() noexcept override { ++opens; return opening; }
  Outcome close(std::uint32_t id) noexcept override {
    wrong_id |= id != 72;
    ++closes;
    return closing;
  }
  IoResult read(std::uint32_t id, bridge::compat::span<std::uint8_t> bytes) noexcept override {
    wrong_id |= id != 72;
    ++calls;
    bytes[0] = 123;
    return io;
  }
  IoResult write(std::uint32_t id, bridge::compat::span<const std::uint8_t> bytes) noexcept override {
    wrong_id |= id != 72;
    ++calls;
    if (bytes[0] != 123) return {};
    return io;
  }
  ControlResult control(std::uint32_t id, Control code,
                        bridge::compat::span<const std::uint8_t> input,
                        bridge::compat::span<std::uint8_t> output) noexcept override {
    wrong_id |= id != 72;
    ++calls;
    if (code == Control::get_line) output[2] = 8;
    else if (code == Control::set_line) return {Outcome::ok, 0};
    else if (code == Control::get_baud) output[1] = 75;
    else if (input[1] != 75) return {};
    return {Outcome::ok, output.size()};
  }
  void request_stop() noexcept override { ++stops; }
};
using Header = std::array<std::uint8_t, 32>;
using Buffer = std::array<std::uint8_t, 16>;
}

TEST_CASE("Port view isolates handles and retires once on shutdown", "[host-ports]") {
  Fake backend;
  Buffer out{};
  Header header{};
  {
    Wire wire(backend, Kind::parallel);
    REQUIRE(wire.request(3, 0, header, out).status == Status::invalid_handle);
    REQUIRE(wire.request(0, 0, header, out).size == 5);
    REQUIRE(out[0] == 1);
    REQUIRE(wire.request(0, 0, header, out).status == Status::sharing_violation);
    REQUIRE(backend.opens == 1);
    REQUIRE(wire.request(2, 1, header, out).status == Status::success);
    REQUIRE(wire.request(2, 1, header, out).status == Status::invalid_handle);
    REQUIRE(wire.request(0, 0, header, out).status == Status::success);
    REQUIRE(out[0] == 2);
    header[0] = 3;
    REQUIRE(wire.request(3, 1, header, out).status == Status::invalid_handle);
    REQUIRE(wire.request(3, 2, header, out).size == 5);
    REQUIRE(out[0] == 1);
    REQUIRE(out[4] == 123);
    std::array<std::uint8_t, 35> data{3};
    data[32] = 123;
    REQUIRE(wire.request(4, 2, data, out).size == 5);
    REQUIRE(out[0] == 1);
    REQUIRE(out[4] == 0);
    header[0] = 4;
    header[8] = 0x50;
    header[10] = 0x1b;
    REQUIRE(wire.request(14, 2, header, out).status == Status::not_supported);
    REQUIRE(backend.calls == 2);
    wire.shutdown();
    REQUIRE(wire.request(0, 0, Header{}, out).status == Status::device_not_ready);
  }
  REQUIRE_FALSE(backend.wrong_id);
  REQUIRE(backend.closes == 2);
  REQUIRE(backend.stops == 1);
}

TEST_CASE("Port activity counts logical opens, actual use and retirement without recording payloads",
          "[host-ports]") {
  Fake backend;
  Buffer out{};
  Wire wire(backend, Kind::serial);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(wire.request(3, 0, Header{1}, out).status == Status::invalid_handle);
  backend.io = {Outcome::ok, 0};
  REQUIRE(wire.request(3, 1, Header{1}, out).status == Status::success);
  REQUIRE(wire.activity().used == 0);
  backend.io = {Outcome::ok, 1};
  for (int i = 0; i < 3; ++i)
    REQUIRE(wire.request(3, 1, Header{1}, out).status == Status::success);
  REQUIRE(wire.activity().used == 1);
  REQUIRE(wire.reset());
  REQUIRE(wire.activity().closed == 1);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  backend.io = {Outcome::failed, 0};
  REQUIRE(wire.request(3, 2, Header{1}, out).status == Status::io_device_error);
  REQUIRE(wire.activity().retired_on_io_error == 0);
  backend.io = {Outcome::uncertain, 0};
  REQUIRE(wire.request(3, 2, Header{1}, out).status == Status::io_device_error);
  REQUIRE(wire.activity().retired_on_io_error == 1);
  wire.shutdown();
  REQUIRE(wire.activity().opened == 2);
  REQUIRE(wire.activity().closed == 2);
  REQUIRE(wire.activity().used == 1);
}

TEST_CASE("Port parser checks lengths, path, output capacity and control allowlist before IO",
          "[host-ports]") {
  Fake backend;
  Wire wire(backend, Kind::serial);
  Buffer out{};
  Header h{};
  for (std::size_t n = 0; n < h.size(); ++n)
    for (auto op : {0U, 2U, 3U, 4U, 14U})
      REQUIRE(wire.request(op, 0, bridge::compat::span(h).first(n), out).status ==
              Status::invalid_parameter);
  h[28] = 2;
  REQUIRE(wire.request(0, 0, h, out).status == Status::invalid_parameter);
  h[28] = 0;
  REQUIRE(wire.request(0, 0, h, {}).status == Status::buffer_too_small);
  REQUIRE(backend.opens == 0);
  REQUIRE(wire.request(0, 0, h, out).status == Status::success);
  REQUIRE(wire.request(9, 1, h, out).status == Status::not_supported);
  h[0] = 1;
  h[2] = 1;
  REQUIRE(wire.request(3, 1, h, out).status == Status::invalid_parameter);
  h[2] = 0;
  h[0] = 13;
  REQUIRE(wire.request(3, 1, h, out).status == Status::buffer_too_small);
  REQUIRE(wire.request(4, 1, h, out).status == Status::invalid_parameter);
  std::vector<std::uint8_t> large(maximum_transfer + 33);
  REQUIRE(wire.request(4, 1, large, out).status == Status::invalid_parameter);
  h[0] = 4;
  REQUIRE(wire.request(14, 1, h, out).status == Status::not_supported);
  h[8] = 0x50;
  h[10] = 0x1b;
  h[4] = 1;
  REQUIRE(wire.request(14, 1, h, out).status == Status::invalid_parameter);
  REQUIRE(backend.calls == 0);
  h[4] = 0;
  REQUIRE(wire.request(14, 1, h, out).size == 8);
  REQUIRE(out[5] == 75);
  std::array<std::uint8_t, 36> set{};
  set[4] = 4;
  set[8] = 4;
  set[10] = 0x1b;
  REQUIRE(wire.request(14, 1, set, out).status == Status::invalid_parameter);
  set[33] = 75;
  REQUIRE(wire.request(14, 1, set, out).status == Status::success);
  REQUIRE(backend.calls == 2);
}

TEST_CASE("Serial line controls validate exact widths and combinations before device access",
          "[host-ports]") {
  Fake backend;
  Wire wire(backend, Kind::serial);
  Buffer out{};
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  Header get{3};get[8] = 0x54;get[10] = 0x1b;
  REQUIRE(wire.request(14, 1, get, out).size == 7);
  REQUIRE(out[6] == 8);
  get[0] = 4;
  REQUIRE(wire.request(14, 1, get, out).status == Status::invalid_parameter);
  std::array<std::uint8_t, 35> set{};
  set[4] = 3;set[8] = 0x0c;set[10] = 0x1b;
  for (std::uint8_t stop = 0; stop < 4; ++stop)
    for (std::uint8_t parity = 0; parity < 6; ++parity)
      for (std::uint8_t bits = 4; bits <= 9; ++bits) {
        set[32] = stop;set[33] = parity;set[34] = bits;
        const auto valid = bits >= 5 && bits <= 8 && parity < 5 &&
            (stop == 0 || (stop == 1 && bits == 5) || (stop == 2 && bits > 5));
        const auto expected = valid ? Status::success : Status::invalid_parameter;
        REQUIRE(wire.request(14, 1, set, out).status == expected);
      }
  REQUIRE(backend.calls == 41);
  Fake parallel;
  Wire lpt(parallel, Kind::parallel);
  REQUIRE(lpt.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(lpt.request(14, 1, set, out).status == Status::not_supported);
  REQUIRE(parallel.calls == 0);
}

TEST_CASE("Port errors never publish failed read bytes or retry uncertain IO", "[host-ports]") {
  Buffer out{};
  for (const auto result : {IoResult{Outcome::ok, 3}, IoResult{Outcome::uncertain, 0},
                            IoResult{Outcome::failed, 1}}) {
    Fake backend;
    Wire wire(backend, Kind::serial);
    REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
    backend.io = result;
    REQUIRE(wire.request(3, 1, Header{2}, out).status == Status::io_device_error);
    REQUIRE(out[0] == 0);
    REQUIRE(out[4] == 0);
    REQUIRE(wire.request(3, 1, Header{2}, out).status == Status::device_not_ready);
    REQUIRE(backend.calls == 1);
    REQUIRE(backend.closes == 1);
  }
  Fake backend;
  Wire wire(backend, Kind::serial);
  backend.opening = {};
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::access_denied);
  backend.opening = {Outcome::ok, 72};
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  backend.closing = Outcome::uncertain;
  REQUIRE(wire.request(2, 1, Header{}, out).status == Status::io_device_error);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::device_not_ready);
  REQUIRE(backend.closes == 1);
}
