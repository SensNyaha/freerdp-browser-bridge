#include "cups_wire.hpp"
#include <cstdlib>
extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data, std::size_t size) {
  namespace p = bridge::printers::ipp;
  if (size > p::maximum_response) return 0;
  p::Reply reply;reply.has_job = reply.has_uuid = true;reply.job = 42;
  if (p::parse({data, size}, 1, reply)) {
    if ((reply.has_job && (!reply.job || reply.job > 0x7fffffffU)) ||
        (reply.has_state && (reply.state < 3 || reply.state > 9)) ||
        (reply.has_uuid && !p::valid_uuid(reply.uuid.view())) || reply.name.size > 128 ||
        reply.printer_uri.size > 1024) std::abort();
  } else if (reply.has_job || reply.has_state || reply.has_name || reply.has_uuid || reply.has_printer || reply.job || reply.state)
    std::abort();
  return 0;
}
