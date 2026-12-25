#pragma once
#ifdef _WIN32
#include "winspool_core.hpp"
namespace bridge::printers::spool {
// No device discovery/selection or command-line device metadata. Only inherited
// private pipe handles and bounded, strictly sequenced requests are accepted.
int helper_main(Api &) noexcept;
}
#endif
