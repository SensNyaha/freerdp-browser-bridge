#pragma once
#include "winspool_core.hpp"

namespace bridge::printers::spool::wire {
inline constexpr std::size_t header_size = 32, reply_size = 16, maximum_body = 65536;
enum class Op : std::uint16_t { open = 1, write = 2, finish = 3, abort = 4, stop = 5, hello = 6 };
struct Header {
  Op op = Op::hello;
  bool reply = false;
  std::uint32_t length = 0;
  std::uint64_t serial = 0, token = 0;
};
std::array<std::uint8_t, header_size> encode_header(const Header &);
Header decode_header(compat::span<const std::uint8_t>, bool reply);
struct OpenBody {
  std::array<std::uint8_t, 327> bytes{};
  std::size_t size = 0;
};
OpenBody encode_open(const ipc::printers::Descriptor &, std::string_view document);
void decode_open(compat::span<const std::uint8_t>, ipc::printers::Descriptor &, ipc::printers::Text<64> &document);
std::array<std::uint8_t, reply_size> encode_result(Op, const Result &);
Result decode_result(Op, compat::span<const std::uint8_t>);
} // namespace bridge::printers::spool::wire
