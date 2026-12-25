// Owned file capture for the isolated real-scheduler test. Never a production backend.
#include <array>
#include <cerrno>
#include <cstdlib>
#include <fcntl.h>
#include <string>
#include <string_view>
#include <unistd.h>

int main(int argc, char** argv) {
  const char* raw = std::getenv("DEVICE_URI");
  if (argc != 7 || !raw) return 1;
  const std::string_view uri(raw);
  constexpr std::string_view scheme = "bridgecapture:";
  constexpr std::string_view prefix = "bridgecapture:/tmp/bridge-cups-owned-";
  if (uri.substr(0, prefix.size()) != prefix ||
      uri.size() != prefix.size() + 12 + 12 ||
      uri.substr(uri.size() - 12) != "/capture.bin") return 1;
  for (const auto ch : uri.substr(prefix.size(), 12))
    if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return 1;
  const std::string output(uri.substr(scheme.size()));
  const auto root = output.substr(0, output.size() - 12);
  const std::string_view input(argv[6]);
  const auto spool = root + "/spool/";
  if (input.substr(0, spool.size()) != spool || input.find("..") != input.npos) return 1;
  const auto in = ::open(argv[6], O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
  if (in < 0) return 1;
  const auto out = ::open(output.c_str(), O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (out < 0) { ::close(in); return 1; }
  std::array<char, 4096> buffer{};
  std::size_t total = 0;
  bool ok = true;
  for (;;) {
    const auto count = ::read(in, buffer.data(), buffer.size());
    if (count < 0) { if (errno == EINTR) continue; ok = false; break; }
    if (!count) break;
    const auto size = static_cast<std::size_t>(count);
    if (size > 65536 - total) { ok = false; break; }
    total += size;
    std::size_t offset = 0;
    while (offset < size) {
      const auto written = ::write(out, buffer.data() + offset, size - offset);
      if (written < 0 && errno == EINTR) continue;
      if (written <= 0) { ok = false; break; }
      offset += static_cast<std::size_t>(written);
    }
    if (!ok) break;
  }
  buffer.fill(0);
  const auto input_closed = ::close(in), output_closed = ::close(out);
  if (input_closed || output_closed) ok = false;
  if (!ok || total != 65536) return 1;
  const auto done = ::open((root + "/capture.done").c_str(),
                           O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
  if (done < 0) return 1;
  const auto count = ::write(done, "closed", 6);
  const auto closed = ::close(done);
  return count == 6 && !closed ? 0 : 1;
}
