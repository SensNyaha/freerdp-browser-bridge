# Only the explicitly selected child may die. A timeout, test assertion,
# unrelated crash or empty Catch2 selection must never count as a pass.
if(NOT CMAKE_HOST_WIN32 OR NOT DEFINED TEST_BINARY OR
   NOT IS_ABSOLUTE "${TEST_BINARY}" OR NOT EXISTS "${TEST_BINARY}")
  message(FATAL_ERROR "COM cancellation test requires its Windows test executable")
endif()
execute_process(COMMAND "${TEST_BINARY}" "[com-stall]"
  TIMEOUT 5 RESULT_VARIABLE result OUTPUT_VARIABLE output)
if(NOT "${result}" STREQUAL "205" OR NOT output MATCHES "simulated pending cancellation")
  message(FATAL_ERROR "Expected exit 205 after simulated pending cancellation, got ${result}")
endif()
