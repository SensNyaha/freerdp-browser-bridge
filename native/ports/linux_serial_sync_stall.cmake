# Only the explicitly selected child may die. A timeout, test assertion,
# unrelated crash or empty Catch2 selection must never count as a pass.
if(NOT CMAKE_HOST_UNIX OR NOT DEFINED TEST_BINARY OR
   NOT IS_ABSOLUTE "${TEST_BINARY}" OR NOT EXISTS "${TEST_BINARY}")
  message(FATAL_ERROR "Linux serial synchronous stall test requires its test executable")
endif()
execute_process(COMMAND "${TEST_BINARY}" "[serial-sync-stall]"
  TIMEOUT 8 RESULT_VARIABLE result OUTPUT_VARIABLE output)
if(NOT "${result}" STREQUAL "205" OR NOT output MATCHES "simulated serial synchronous stall")
  message(FATAL_ERROR "Expected exit 205 after simulated serial stall, got ${result}")
endif()
