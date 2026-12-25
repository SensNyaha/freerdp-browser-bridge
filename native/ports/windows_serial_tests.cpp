#include "windows_pipe_fixture.hpp"
#include "windows_loopback.hpp"
#include <algorithm>
#include "host_ports.hpp"
#include "rdpdr_wire.hpp"
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <chrono>
#include <cstdio>
#include <string>
#include <thread>
#include <utility>
#include <vector>

using namespace bridge::ports;
namespace {
using namespace std::chrono;
using bridge::ports::test::Pipe;
using Header = std::array<std::uint8_t, 32>;
using Buffer = std::array<std::uint8_t, 64>;

BOOL WINAPI stalled_cancel(HANDLE, LPOVERLAPPED) {
  // Keep the real pipe read outstanding even though cancellation was requested.
  std::puts("simulated pending cancellation");
  std::fflush(stdout);
  return TRUE;
}
BOOL WINAPI stalled_state(HANDLE, LPDCB) {
  // Simulate a serial driver that accepts GetCommState but never returns.
  std::puts("simulated synchronous stall");
  std::fflush(stdout);
  std::this_thread::sleep_for(seconds(5));
  return TRUE;
}
}

TEST_CASE("COM admission accepts only canonical inventory names and a local device prefix") {
  REQUIRE(com_number("COM1") == 1);
  REQUIRE(com_number("\\\\.\\COM107") == 107);
  REQUIRE(com_number("COM4096") == 4096);
  Pipe p;
  for (const auto *name : {"", "COM", "COM0", "COM01", "COM4097", "COM12345", "COM1:",
                           "com1", " COM1", "COM1 ", "COM+1", "LPT1", "NUL", "C:\\COM1",
                           "\\\\host\\COM1", "\\\\?\\COM1", "\\\\.\\pipe\\COM1", "\\\\.\\COM1\\x",
                           "\\\\.\\GLOBALROOT\\Device\\Serial0"}) {
    REQUIRE_FALSE(detail::admit_com(name, p.api()));
  }
  REQUIRE_FALSE(detail::admit_com(std::string_view("COM1\0x", 6), p.api()));
  REQUIRE(p.acquires == 0);
  p.wrong_type = true;
  REQUIRE_FALSE(p.admit());
  REQUIRE(p.acquires == 1);
  REQUIRE(p.states == 0);
  REQUIRE(p.timings == 0);
}

TEST_CASE("Windows serial selection validates the whole roster before opening devices") {
  using Reason = HostPortPlanFailure;
  const auto plan = [](const std::vector<HostPortRequest> &requests,
                       const std::vector<std::string> &drives = {}) {
    return plan_host_ports(requests, drives).failure;
  };
  const HostPortRequest first{"COM1", "COM107", {}, false};
  REQUIRE(plan({}) == Reason::invalid_count);
  REQUIRE(plan({{"LPT1", "COM107", {}, false, rdpdr::Kind::parallel}}) == Reason::unsupported_option);
  REQUIRE(plan(std::vector<HostPortRequest>(17, first)) == Reason::invalid_count);
  REQUIRE(plan({first, {"com1", "COM108", {}, false}}) == Reason::duplicate_alias);
  REQUIRE(plan({first, {"COM2", "\\\\.\\COM107", {}, false}}) == Reason::duplicate_device);
  REQUIRE(plan({first, {"COM2", "COM108", "SerCx", false}}) == Reason::unsupported_option);
  REQUIRE(plan({first, {"COM2", "COM108", {}, true}}) == Reason::unsupported_option);
  REQUIRE(plan({first, {"COM12345", "COM108", {}, false}}) == Reason::invalid_alias);
  REQUIRE(plan({first, {"COM1234", "COM108", {}, false}}, {"com12345"}) == Reason::drive_collision);
  REQUIRE(plan({{"COM1", "\\\\.\\pipe\\COM1", {}, false}}) == Reason::admission);
}

TEST_CASE("manual COM loopback requires a dedicated bare inventory name and explicit opt-in") {
  const auto flag = "--confirm-dedicated-loopback";
  REQUIRE(test::dedicated_loopback(flag, "COM107"));
  REQUIRE_FALSE(test::dedicated_loopback("", "COM107"));
  REQUIRE_FALSE(test::dedicated_loopback("--help", "COM107"));
  REQUIRE_FALSE(test::dedicated_loopback(flag, "COM01"));
  REQUIRE_FALSE(test::dedicated_loopback(flag, "\\\\.\\COM107"));
}

TEST_CASE("manual COM probe checks the current binary echo and restores settings on failure too") {
  Pipe p;
  p.state.BaudRate = 19200;
  p.state.StopBits = TWOSTOPBITS;
  auto backend = p.admit();
  REQUIRE(backend);
  bool corrupt = false;
  SECTION("exact echo") {}
  SECTION("different last byte") { corrupt = true; }
  bool echoed = false;
  std::thread peer([&] {
    std::array<std::uint8_t, 16> packet{};
    DWORD done = 0;
    if (!ReadFile(p.peer, packet.data(), 16, &done, nullptr) || done != 16) return;
    if (corrupt) packet.back() ^= 1;
    echoed = WriteFile(p.peer, packet.data(), 7, &done, nullptr) && done == 7 &&
             WriteFile(p.peer, packet.data() + 7, 9, &done, nullptr) && done == 9;
  });
  const auto *failure = test::check_loopback(*backend);
  peer.join();
  REQUIRE(echoed);
  if (corrupt) {
    REQUIRE(failure);
    REQUIRE(std::string_view(failure) == "echo mismatch");
  } else {
    REQUIRE_FALSE(failure);
  }
  REQUIRE(p.state.BaudRate == 19200);
  REQUIRE(p.state.StopBits == TWOSTOPBITS);
  REQUIRE(p.timing.ReadIntervalTimeout == 12);
  REQUIRE(p.state.fNull == TRUE);
}

TEST_CASE("Windows COM adapter uses real overlapped pipe IO with simulated serial settings") {
  Pipe p;
  auto backend = p.admit();
  REQUIRE(backend);
  REQUIRE(p.states == 0);
  REQUIRE(p.timings == 0);
  rdpdr::Wire wire(*backend, rdpdr::Kind::serial);
  using rdpdr::Status;
  Buffer out{};
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(p.state.fBinary == TRUE);
  REQUIRE(p.state.fNull == FALSE);
  REQUIRE(p.state.fInX == FALSE);
  REQUIRE(p.timing.ReadIntervalTimeout == MAXDWORD);
  REQUIRE(p.timing.WriteTotalTimeoutConstant == 50);
  const std::array<std::uint8_t, 8> bytes{0, 13, 10, 0x11, 0x13, 0x80, 0xfe, 0xff};
  DWORD done = 0;
  REQUIRE(WriteFile(p.peer, bytes.data(), 8, &done, nullptr));
  REQUIRE(done == 8);
  const auto read = wire.request(3, 1, Header{16}, out);
  REQUIRE(read.status == Status::success);
  REQUIRE(read.size == 12);
  REQUIRE(out[0] == 8);
  REQUIRE(std::equal(bytes.begin(), bytes.end(), out.begin() + 4));
  std::array<std::uint8_t, 40> write{8};
  std::copy(bytes.begin(), bytes.end(), write.begin() + 32);
  REQUIRE(wire.request(4, 1, write, out).status == Status::success);
  REQUIRE(out[0] == 8);
  std::array<std::uint8_t, 8> received{};
  REQUIRE(ReadFile(p.peer, received.data(), 8, &done, nullptr));
  REQUIRE(done == 8);
  REQUIRE(received == bytes);
  std::array<std::uint8_t, 36> set{};
  set[4] = 4;set[8] = 4;set[10] = 0x1b;set[33] = 75;
  REQUIRE(wire.request(14, 1, set, out).status == Status::success);
  REQUIRE(p.state.BaudRate == 19200);
  Header get{4};get[8] = 0x50;get[10] = 0x1b;
  REQUIRE(wire.request(14, 1, get, out).size == 8);
  REQUIRE(out[5] == 75);
  REQUIRE(wire.request(2, 1, Header{}, out).status == Status::success);
  REQUIRE(p.state.BaudRate == 9600);
  REQUIRE(p.state.fNull == TRUE);
  REQUIRE(p.timing.ReadIntervalTimeout == 12);
  REQUIRE(p.timing.WriteTotalTimeoutConstant == 1234);
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  REQUIRE(wire.request(3, 1, Header{8}, out).status == Status::invalid_handle);
  wire.shutdown();
  REQUIRE(p.state.fInX == TRUE);
  REQUIRE(p.timing.WriteTotalTimeoutConstant == 1234);
  REQUIRE_FALSE(backend->open().file_id);
}

TEST_CASE("Windows COM settings failures roll back or permanently retire an uncertain port") {
  Pipe p;
  auto backend = p.admit();
  REQUIRE(backend);
  p.reject_timeout = true;
  REQUIRE(backend->open().outcome == Outcome::failed);
  REQUIRE(p.state.fNull == TRUE);
  REQUIRE(p.timing.ReadIntervalTimeout == 12);
  REQUIRE(backend->open().outcome == Outcome::ok);
  REQUIRE(backend->open().outcome == Outcome::failed);
  REQUIRE(backend->close(2) == Outcome::failed);
  p.reject_state = true;
  REQUIRE(backend->close(1) == Outcome::uncertain);
  REQUIRE(p.timing.ReadIntervalTimeout == 12);
  REQUIRE(backend->open().outcome == Outcome::failed);
}

TEST_CASE("Windows COM line control verifies driver readback and restores the original profile") {
  Pipe p;
  auto backend = p.admit();
  REQUIRE(backend);
  rdpdr::Wire wire(*backend, rdpdr::Kind::serial);
  using rdpdr::Status;
  Buffer out{};
  REQUIRE(wire.request(0, 0, Header{}, out).status == Status::success);
  std::array<std::uint8_t, 35> set{};
  set[4] = 3;set[8] = 0x0c;set[10] = 0x1b;
  set[32] = 2;set[33] = 2;set[34] = 7;
  SECTION("7E2 and 5-bit data with one and a half stop bits") {
    REQUIRE(wire.request(14, 1, set, out).status == Status::success);
    REQUIRE(p.state.StopBits == TWOSTOPBITS);
    REQUIRE(p.state.Parity == EVENPARITY);
    REQUIRE(p.state.ByteSize == 7);
    REQUIRE(p.state.fParity == TRUE);
    Header get{3};get[8] = 0x54;get[10] = 0x1b;
    REQUIRE(wire.request(14, 1, get, out).size == 7);
    REQUIRE(std::equal(set.begin() + 32, set.end(), out.begin() + 4));
    set[32] = 1;set[33] = 0;set[34] = 5;
    REQUIRE(wire.request(14, 1, set, out).status == Status::success);
    REQUIRE(p.state.StopBits == ONE5STOPBITS);
    REQUIRE(p.state.ByteSize == 5);
    REQUIRE(p.state.fParity == FALSE);
    REQUIRE(wire.request(2, 1, Header{}, out).status == Status::success);
  }
  SECTION("silent coercion is not a successful SET") {
    p.ignore_line = true;
    REQUIRE(wire.request(14, 1, set, out).status == Status::io_device_error);
    REQUIRE(wire.request(14, 1, set, out).status == Status::device_not_ready);
  }
  REQUIRE(p.state.ByteSize == 8);
  REQUIRE(p.state.StopBits == ONESTOPBIT);
  REQUIRE(p.state.Parity == NOPARITY);
  REQUIRE(p.state.BaudRate == 9600);
}

TEST_CASE("Windows COM cannot return storage still owned by a pending request", "[.][com-stall]") {
  Pipe p;
  auto api = p.api();
  api.cancel = stalled_cancel;
  auto backend = detail::admit_com("COM107", api);
  REQUIRE(backend);
  rdpdr::Wire wire(*backend, rdpdr::Kind::serial);
  Buffer out{};
  REQUIRE(wire.request(0, 0, Header{}, out).status == rdpdr::Status::success);
  (void)wire.request(3, 1, Header{8}, out);
  FAIL("pending buffer was returned before cancellation completed");
}

TEST_CASE("Windows COM synchronous stall terminates before the call returns", "[.][com-sync-stall]") {
  Pipe p;
  auto api = p.api();
  api.state = stalled_state;
  (void)detail::admit_com("COM107", api);
  FAIL("synchronous call returned after the watchdog boundary");
}

TEST_CASE("Windows COM pending IO cancels and joins before the borrowed SDK buffer is returned") {
  Pipe p;
  auto backend = p.admit();
  REQUIRE(backend);
  rdpdr::Wire wire(*backend, rdpdr::Kind::serial);
  Buffer out{};
  REQUIRE(wire.request(0, 0, Header{}, out).status == rdpdr::Status::success);
  const auto start = steady_clock::now();
  std::uint32_t cancelled = 0;
  SECTION("pending read") {
    cancelled = 1;
    REQUIRE(wire.request(3, 1, Header{8}, out).status == rdpdr::Status::io_device_error);
  }
  SECTION("pending write") {
    cancelled = 1;
    std::vector<std::uint8_t> write(32 + rdpdr::maximum_transfer);
    write[2] = 1;
    REQUIRE(wire.request(4, 1, write, out).status == rdpdr::Status::io_device_error);
  }
  SECTION("disconnected peer") {
    p.hangup();
    REQUIRE(wire.request(3, 1, Header{8}, out).status == rdpdr::Status::io_device_error);
  }
  REQUIRE(steady_clock::now() - start < seconds(2));
  REQUIRE(wire.activity().retired_on_io_error == 1);
  REQUIRE(wire.activity().cancelled_io == cancelled);
  REQUIRE(wire.request(0, 0, Header{}, out).status == rdpdr::Status::device_not_ready);
  REQUIRE(p.state.fNull == TRUE);
  REQUIRE(p.timing.ReadIntervalTimeout == 12);
}
