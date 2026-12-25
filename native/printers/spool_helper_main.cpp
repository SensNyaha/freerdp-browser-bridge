#include "spool_helper.hpp"
#include "winspool_api.hpp"
int wmain(int argc, wchar_t **) {
  if (argc != 1) return 2;
  bridge::printers::spool::WindowsApi api;
  return bridge::printers::spool::helper_main(api);
}
