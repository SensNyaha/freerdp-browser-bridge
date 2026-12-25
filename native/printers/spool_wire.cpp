#include "spool_wire.hpp"

namespace bridge::printers::spool::wire {
namespace {
std::uint64_t number(compat::span<const std::uint8_t> bytes) {
  std::uint64_t result = 0;for (const auto byte : bytes) result = (result << 8U) | byte;return result;
}
template<std::size_t N> void put(std::array<std::uint8_t, N> &bytes, std::size_t offset, std::size_t length, std::uint64_t value) {
  for (std::size_t i = 0; i < length; ++i) bytes.at(offset + i) = static_cast<std::uint8_t>(value >> ((length - i - 1) * 8U));
}
void validate(const Header &header) {
  const auto op = static_cast<std::uint16_t>(header.op);
  if (op < 1 || op > 6 || header.length > maximum_body) throw ipc::ProtocolError();
  if (header.op == Op::hello) {
    if (!header.reply || header.serial || header.token) throw ipc::ProtocolError();
  } else if (!header.serial || (header.op == Op::stop ? header.token != 0 : header.token == 0)) throw ipc::ProtocolError();
  if (header.reply) { if (header.length != reply_size) throw ipc::ProtocolError(); }
  else if (header.op == Op::open) { if (header.length < 9 || header.length > 327) throw ipc::ProtocolError(); }
  else if (header.op == Op::write) { if (!header.length) throw ipc::ProtocolError(); }
  else if (header.length) throw ipc::ProtocolError();
}
void valid_result(Op op, const Result &result) {
  if (static_cast<unsigned>(op) < 1 || static_cast<unsigned>(op) > 6) throw ipc::ProtocolError();
  const auto outcome = static_cast<unsigned>(result.outcome);
  if (outcome > 2 || result.bytes > maximum_body || (op != Op::write && result.bytes) ||
      (op == Op::open && result.outcome == Outcome::ok && !result.job) ||
      (op == Op::open && result.outcome == Outcome::failed && result.job) ||
      ((op == Op::hello || op == Op::stop) && (result.job || result.bytes || result.retired || result.outcome != Outcome::ok)))
    throw ipc::ProtocolError();
}
}
std::array<std::uint8_t, header_size> encode_header(const Header &header) {
  validate(header);
  std::array<std::uint8_t, header_size> out{};
  out[0] = 'R';out[1] = 'P';out[2] = 'B';out[3] = '1';
  put(out, 4, 2, 1);put(out, 6, 2, static_cast<std::uint16_t>(header.op) | (header.reply ? 0x8000U : 0U));
  put(out, 8, 4, header.length);put(out, 16, 8, header.serial);put(out, 24, 8, header.token);return out;
}
Header decode_header(compat::span<const std::uint8_t> bytes, bool reply) {
  if (bytes.size() != header_size || bytes[0] != 'R' || bytes[1] != 'P' || bytes[2] != 'B' || bytes[3] != '1' ||
      number(bytes.subspan(4, 2)) != 1 || number(bytes.subspan(12, 4))) throw ipc::ProtocolError();
  const auto code = number(bytes.subspan(6, 2));
  if ((code & 0x8000U) != (reply ? 0x8000U : 0U)) throw ipc::ProtocolError();
  Header header{static_cast<Op>(code & 0x7fffU), reply, static_cast<std::uint32_t>(number(bytes.subspan(8, 4))),
                number(bytes.subspan(16, 8)), number(bytes.subspan(24, 8))};validate(header);return header;
}
OpenBody encode_open(const ipc::printers::Descriptor &descriptor, std::string_view document) {
  if (!valid_document(document)) throw ipc::ProtocolError();
  ipc::printers::Selection selected{};selected.count = selected.max_active_jobs = 1;
  selected.max_job_bytes = selected.max_total_bytes = 1;selected.printers[0] = descriptor;ipc::printers::validate(selected);
  const auto queue = descriptor.queue.view();
  if (queue.find(',') != queue.npos) throw ipc::ProtocolError();
  OpenBody out;put(out.bytes, 0, 2, queue.size());put(out.bytes, 2, 2, document.size());
  out.size = 8;
  for (const auto text : {queue, document}) for (const auto ch : text) out.bytes.at(out.size++) = static_cast<std::uint8_t>(ch);
  return out;
}
void decode_open(compat::span<const std::uint8_t> bytes, ipc::printers::Descriptor &descriptor, ipc::printers::Text<64> &document) {
  descriptor = {};document = {};
  if (bytes.size() < 8 || bytes.size() > 327 || number(bytes.subspan(4, 4))) throw ipc::ProtocolError();
  const auto queue_length = number(bytes.first(2)), document_length = number(bytes.subspan(2, 2));
  if (!queue_length || queue_length > 255 || document_length > 64 || queue_length + document_length != bytes.size() - 8) throw ipc::ProtocolError();
  ipc::printers::Descriptor value;value.name.assign("host");value.driver.assign("RAW");
  value.queue.assign({reinterpret_cast<const char *>(bytes.data() + 8), static_cast<std::size_t>(queue_length)});
  const std::string_view name{reinterpret_cast<const char *>(bytes.data() + 8 + queue_length), static_cast<std::size_t>(document_length)};
  (void)encode_open(value, name);descriptor = value;document.assign(name);
}
std::array<std::uint8_t, reply_size> encode_result(Op op, const Result &result) {
  valid_result(op, result);std::array<std::uint8_t, reply_size> out{};
  put(out, 0, 4, static_cast<unsigned>(result.outcome));put(out, 4, 4, result.bytes);put(out, 8, 4, result.job);put(out, 12, 4, result.retired ? 1 : 0);return out;
}
Result decode_result(Op op, compat::span<const std::uint8_t> bytes) {
  if (bytes.size() != reply_size || number(bytes.subspan(12, 4)) > 1) throw ipc::ProtocolError();
  const auto outcome = number(bytes.first(4));if (outcome > 2) throw ipc::ProtocolError();
  Result out{static_cast<Outcome>(outcome), static_cast<std::size_t>(number(bytes.subspan(4, 4))),
             static_cast<std::uint32_t>(number(bytes.subspan(8, 4))), number(bytes.subspan(12, 4)) != 0};valid_result(op, out);return out;
}
} // namespace bridge::printers::spool::wire
