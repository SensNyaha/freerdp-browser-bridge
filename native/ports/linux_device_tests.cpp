#include "linux_device.hpp"
#include "pty_fixture.hpp"
#include <array>
#include <catch2/catch_test_macros.hpp>
#include <cstdio>
#include <cstdlib>
#include <fcntl.h>
#include <string>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

using namespace bridge::ports;

namespace {
struct TempDirectory {
  std::string name;
  TempDirectory() {
    std::array<char, 64> pattern{};
    std::snprintf(pattern.data(), pattern.size(), "/tmp/bridge-port-XXXXXX");
    char *created = ::mkdtemp(pattern.data());
    REQUIRE(created != nullptr);
    name = created;
  }
  TempDirectory(const TempDirectory &) = delete;
  TempDirectory &operator=(const TempDirectory &) = delete;
  ~TempDirectory() {
    for (const auto *leaf : {"file", "fifo", "link", "dir"})
      (void)::unlink(path(leaf).c_str());
    (void)::rmdir(path("dir").c_str());
    (void)::rmdir(name.c_str());
  }
  std::string path(const char *leaf) const { return name + "/" + leaf; }
};
AdmissionFailure probe(std::string_view path) {
  return admit_linux_serial(path).failure;
}
// Try admission in a child with the given effective UID; only the stable
// failure code crosses the pipe.
AdmissionFailure probe_as(uid_t uid, const std::string &path) {
  int pipefd[2]{};
  REQUIRE(::pipe(pipefd) == 0);
  const auto pid = ::fork();
  REQUIRE(pid >= 0);
  if (!pid) {
    (void)::close(pipefd[0]);
    const auto failure = ::setresgid(uid, uid, uid) == 0 && ::setresuid(uid, uid, uid) == 0
                             ? probe(path)
                             : AdmissionFailure::io_error;
    const auto byte = static_cast<unsigned char>(failure);
    (void)::write(pipefd[1], &byte, 1);
    (void)::close(pipefd[1]);
    ::_exit(0);
  }
  (void)::close(pipefd[1]);
  unsigned char byte = 0xff;
  const auto read = ::read(pipefd[0], &byte, 1);
  (void)::close(pipefd[0]);
  int status = 0;
  REQUIRE(::waitpid(pid, &status, 0) == pid);
  REQUIRE(WIFEXITED(status));
  REQUIRE(read == 1);
  return static_cast<AdmissionFailure>(byte);
}
} // namespace

TEST_CASE("Linux serial admission opens a terminal exclusively and releases it on close",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const std::string path = peer.path();
  auto first = admit_linux_serial(path);
  REQUIRE(first.serial);
  REQUIRE(first.failure == AdmissionFailure::none);
  const auto refused = admit_linux_serial(path);
  REQUIRE_FALSE(refused.serial);
  REQUIRE(refused.failure == AdmissionFailure::busy);
  REQUIRE(first.serial->open().outcome == Outcome::ok);
  REQUIRE(first.serial->close(1) == Outcome::ok);
  first.serial.reset();
  auto reacquired = admit_linux_serial(path);
  REQUIRE(reacquired.serial);
  REQUIRE(reacquired.failure == AdmissionFailure::none);
  reacquired.serial.reset();
}

TEST_CASE("Stopping an active Linux terminal restores settings and releases admission exactly once",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const auto path = peer.path();
  const int observer = peer.slave();
  termios before{}, after{};
  REQUIRE(::tcgetattr(observer, &before) == 0);
  auto first = admit_linux_serial(path);
  REQUIRE(first.serial);
  REQUIRE(first.serial->open().outcome == Outcome::ok);
  first.serial->request_stop();
  REQUIRE(::tcgetattr(observer, &after) == 0);
  CHECK(after.c_lflag == before.c_lflag);
  CHECK(after.c_iflag == before.c_iflag);
  CHECK(after.c_oflag == before.c_oflag);
  CHECK(after.c_cflag == before.c_cflag);
  auto next = admit_linux_serial(path);
  REQUIRE(next.serial);
  first.serial->request_stop();
  CHECK(first.serial->open().outcome == Outcome::failed);
  first.serial.reset();
  CHECK(probe(path) == AdmissionFailure::busy);
  next.serial->request_stop();
  REQUIRE(probe(path) == AdmissionFailure::none);
  REQUIRE(::close(observer) == 0);
}

TEST_CASE("Closing a second terminal descriptor preserves another holder's exclusive mode",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const int observer = peer.slave();
  {
    LinuxSerial unrelated(peer.slave());
    REQUIRE(::ioctl(observer, TIOCEXCL) == 0);
  }
  int exclusive = 0;
  REQUIRE(::ioctl(observer, TIOCGEXCL, &exclusive) == 0);
  CHECK(exclusive == 1);
  CHECK(probe(peer.path()) == AdmissionFailure::busy);
  REQUIRE(::ioctl(observer, TIOCGEXCL, &exclusive) == 0);
  CHECK(exclusive == 1);
  REQUIRE(::ioctl(observer, TIOCNXCL) == 0);
  REQUIRE(::close(observer) == 0);
  REQUIRE(probe(peer.path()) == AdmissionFailure::none);
}

TEST_CASE("Linux serial admission refuses invalid paths without touching the host",
          "[host-ports][pty]") {
  bridge::ports::test::Peer peer;
  const std::string valid = peer.path();
  const std::string with_nul = std::string("/dev/null") + '\0' + "x";
  for (const auto &path : {std::string(""), std::string("dev/ttyS0"), std::string("/"),
                           std::string("//dev/null"), std::string("/dev/../dev/null"),
                           std::string("/dev/./null"), std::string("/dev//null"),
                           std::string("/dev/null/"), with_nul,
                           std::string(1, '/') + std::string(256, 'a'),
                           std::string(1, '/') + std::string(1024, 'a'),
                           std::string("/dev/null\n"), std::string("/dev/pts/\x7f")}) {
    REQUIRE(probe(path) == AdmissionFailure::invalid_path);
  }
  REQUIRE(probe("/dev/bridge-missing-device") == AdmissionFailure::not_found);
  REQUIRE(probe("/dev/null") == AdmissionFailure::not_terminal);
  REQUIRE(probe("/dev") == AdmissionFailure::not_character_device);
  TempDirectory temp;
  REQUIRE(::mkdir(temp.path("dir").c_str(), 0700) == 0);
  REQUIRE(probe(temp.path("dir") + "/child") == AdmissionFailure::not_found);
  const int file = ::open(temp.path("file").c_str(), O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
  REQUIRE(file >= 0);
  REQUIRE(::close(file) == 0);
  REQUIRE(probe(temp.path("file")) == AdmissionFailure::not_character_device);
  REQUIRE(::mkfifo(temp.path("fifo").c_str(), 0600) == 0);
  REQUIRE(probe(temp.path("fifo")) == AdmissionFailure::not_character_device);
  REQUIRE(::rmdir(temp.path("dir").c_str()) == 0);
  REQUIRE(::symlink(valid.c_str(), temp.path("link").c_str()) == 0);
  REQUIRE(probe(temp.path("link")) == AdmissionFailure::symlink);
  REQUIRE(::symlink("/dev", temp.path("dir").c_str()) == 0);
  const auto via_link = probe(temp.path("dir") + "/null");
  const bool refused_link = via_link == AdmissionFailure::symlink ||
                            via_link == AdmissionFailure::not_directory;
  REQUIRE(refused_link);
  REQUIRE(::unlink(temp.path("dir").c_str()) == 0);
  REQUIRE(::mkdir(temp.path("dir").c_str(), 0700) == 0);
  if (::geteuid() != 0) {
    REQUIRE(::chmod(temp.name.c_str(), 0000) == 0);
    REQUIRE(probe(temp.path("dir") + "/child") == AdmissionFailure::permission_denied);
    REQUIRE(::chmod(temp.name.c_str(), 0700) == 0);
  } else {
    REQUIRE(probe_as(65534, temp.path("dir") + "/child") == AdmissionFailure::permission_denied);
  }
}

TEST_CASE("Linux serial admission refuses unreadable and already held devices",
          "[host-ports][pty]") {
  const auto uid = 65534;
  if (::geteuid() != 0) {
    bridge::ports::test::Peer peer;
    const std::string path = peer.path();
    REQUIRE(::chmod(path.c_str(), 0000) == 0);
    REQUIRE(probe(path) == AdmissionFailure::permission_denied);
    REQUIRE(::chmod(path.c_str(), 0600) == 0);
    return;
  }
  bridge::ports::test::Peer peer;
  const std::string path = peer.path();
  struct Node {
    std::string path;
    ~Node() { (void)::chmod(path.c_str(), 0600); }
  } restore{path};
  REQUIRE(::chmod(path.c_str(), 0600) == 0);
  REQUIRE(probe_as(uid, path) == AdmissionFailure::permission_denied);
  REQUIRE(::chmod(path.c_str(), 0666) == 0);
  auto held = admit_linux_serial(path);
  REQUIRE(held.serial);
  REQUIRE(probe_as(uid, path) == AdmissionFailure::busy);
  held.serial.reset();
  // Once released, the same node can be admitted again by that user.
  REQUIRE(probe_as(uid, path) == AdmissionFailure::none);
}
