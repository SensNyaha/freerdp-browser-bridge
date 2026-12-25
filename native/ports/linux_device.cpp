#include "linux_device.hpp"
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <limits.h>
#include <new>
#include <sys/file.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <termios.h>
#include <unistd.h>
#include <utility>



namespace bridge::ports {
namespace {
constexpr std::size_t maximum_device_path = 1024;
struct Component {
  const char *data = nullptr;
  std::size_t size = 0;
};
AdmissionFailure from_errno(int error, bool final) noexcept {
  switch (error) {
  case ELOOP:
    return AdmissionFailure::symlink;
  case ENOENT:
    return AdmissionFailure::not_found;
  case EACCES:
  case EPERM:
    return AdmissionFailure::permission_denied;
  case EBUSY:
    return AdmissionFailure::busy;
  case ENOTDIR:
    return final ? AdmissionFailure::invalid_path : AdmissionFailure::not_directory;
  case EISDIR:
    return AdmissionFailure::not_character_device;
  case ENAMETOOLONG:
    return AdmissionFailure::invalid_path;
  default:
    return AdmissionFailure::io_error;
  }
}
bool parse(std::string_view path, Component *components, std::size_t capacity,
           std::size_t &count) noexcept {
  if (path.empty() || path.size() > maximum_device_path || path.front() != '/')
    return false;
  if (path.back() == '/') return false;
  for (const char c : path)
    if (static_cast<unsigned char>(c) < 0x20U || static_cast<unsigned char>(c) == 0x7fU)
      return false;
  count = 0;
  std::size_t at = 1;
  while (at < path.size()) {
    const auto end = path.find('/', at);
    const auto stop = end == std::string_view::npos ? path.size() : end;
    const auto size = stop - at;
    if (!size || size > NAME_MAX || count == capacity) return false;
    const auto component = path.substr(at, size);
    if (component == "." || component == "..") return false;
    components[count++] = Component{path.data() + at, size};
    at = stop == path.size() ? path.size() : stop + 1;
  }
  return count != 0;
}
void close_fd(int fd) noexcept {
  if (fd >= 0) (void)detail::serial_bounded([&] { return ::close(fd); });
}
} // namespace

bool valid_linux_serial_path(std::string_view path) noexcept {
  Component components[maximum_device_path / 2];
  std::size_t count = 0;
  return parse(path, components, sizeof(components) / sizeof(components[0]), count);
}
SerialAdmission admit_linux_serial(std::string_view path) noexcept {
  // Each component needs at least a slash and one name byte.
  Component components[maximum_device_path / 2];
  std::size_t count = 0;
  if (!parse(path, components, sizeof(components) / sizeof(components[0]), count))
    return {nullptr, AdmissionFailure::invalid_path};
  int directory = detail::serial_bounded(
      [] { return ::open("/", O_RDONLY | O_DIRECTORY | O_CLOEXEC); });
  if (directory < 0) return {nullptr, AdmissionFailure::io_error};
  for (std::size_t i = 0; i + 1 < count; ++i) {
    char name[NAME_MAX + 1]{};
    std::memcpy(name, components[i].data, components[i].size);
    int error = 0;
    const int next = detail::serial_bounded([&] {
      const int result =
          ::openat(directory, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
      error = errno;
      return result;
    });
    close_fd(directory);
    if (next < 0) return {nullptr, from_errno(error, false)};
    directory = next;
  }
  char name[NAME_MAX + 1]{};
  std::memcpy(name, components[count - 1].data, components[count - 1].size);
  int open_error = 0;
  const int fd = detail::serial_bounded([&] {
    const int result =
        ::openat(directory, name, O_RDWR | O_NOCTTY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW);
    open_error = errno;
    return result;
  });
  close_fd(directory);
  if (fd < 0) return {nullptr, from_errno(open_error, true)};
  std::unique_ptr<LinuxSerial> owned(new (std::nothrow) LinuxSerial(fd));
  if (!owned) {
    close_fd(fd);
    return {nullptr, AdmissionFailure::io_error};
  }
  // Refusals close fd without changing another holder's exclusive state.
  struct stat info {};
  if (detail::serial_bounded([&] { return ::fstat(fd, &info); }) != 0)
    return {nullptr, AdmissionFailure::io_error};
  if (!S_ISCHR(info.st_mode)) return {nullptr, AdmissionFailure::not_character_device};
  termios current{};
  for (;;) {
    int error = 0;
    const int result = detail::serial_bounded([&] {
      const int value = ::tcgetattr(fd, &current);
      error = errno;
      return value;
    });
    if (result == 0) break;
    if (error == EINTR) continue;
    return {nullptr, (error == ENOTTY || error == ENODEV || error == EINVAL)
                          ? AdmissionFailure::not_terminal
                          : AdmissionFailure::io_error};
  }
  for (;;) {
    int error = 0;
    const int result = detail::serial_bounded([&] {
      const int value = ::flock(fd, LOCK_EX | LOCK_NB);
      error = errno;
      return value;
    });
    if (result == 0) break;
    if (error == EINTR) continue;
    return {nullptr, (error == EWOULDBLOCK || error == EAGAIN) ? AdmissionFailure::busy
                                                               : AdmissionFailure::io_error};
  }
  // A privileged process can open an already exclusive tty. Do not
  // inherit another owner's exclusive flag or release it on teardown.
  int exclusive = 0;
  if (detail::serial_bounded([&] { return ::ioctl(fd, TIOCGEXCL, &exclusive); }) != 0)
    return {nullptr, AdmissionFailure::io_error};
  if (exclusive) return {nullptr, AdmissionFailure::busy};
  if (detail::serial_bounded([&] { return ::ioctl(fd, TIOCEXCL); }) != 0)
    return {nullptr, AdmissionFailure::io_error};
  owned->exclusive_ = true;
  return {std::move(owned), AdmissionFailure::none};
}
} // namespace bridge::ports
