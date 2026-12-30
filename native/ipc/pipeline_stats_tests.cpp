#include "../compat/span.hpp"
#include "pipeline_stats.hpp"
#include "protocol.hpp"
#include <catch2/catch_test_macros.hpp>
TEST_CASE("Pipeline timing uses bounded recent p95 windows and lifetime totals") {
  bridge::PipelineStats stats;
  REQUIRE(stats.snapshot() == std::array<std::uint64_t, 12>{});
  stats.paint();
  stats.read(1, 30);
  stats.read(64, 3000);
  for (std::uint64_t i = 1; i <= 100; ++i) {
    stats.encode(i);
    stats.paint_send(i * 2);
  }
  REQUIRE(stats.snapshot() ==
          std::array<std::uint64_t, 12>{65, 1, 100, 50, 95, 100, 64, 3000, 100, 101, 190, 200});
  for (int i = 0; i < 128; ++i) {
    stats.encode(20);
    stats.paint_send(40);
  }
  const auto result = stats.snapshot();
  REQUIRE(result[2] == 228);
  REQUIRE(result[4] == 20);
  REQUIRE(result[5] == 100);
  REQUIRE(result[8] == 228);
  REQUIRE(result[9] == 66);
  REQUIRE(result[10] == 40);
  REQUIRE(result[11] == 200);
}
TEST_CASE("Pipeline diagnostic records require exact lengths before body allocation") {
  using namespace bridge::ipc;
  const auto request = encode({Kind::pipeline_stats, 1, {}});
  REQUIRE(decode_header(request).length == 0);
  const auto reply = encode({Kind::pipeline_stats_ack, 1, std::vector<std::uint8_t>(96)});
  REQUIRE(decode_header(::bridge::compat::span(reply).first(header_bytes)).length == 96);
  REQUIRE_THROWS_AS(encode({Kind::pipeline_stats, 1, {0}}), ProtocolError);
  REQUIRE_THROWS_AS(encode({Kind::pipeline_stats_ack, 1, std::vector<std::uint8_t>(95)}),
                    ProtocolError);
  REQUIRE_THROWS_AS(encode({Kind::pipeline_stats_ack, 1, std::vector<std::uint8_t>(97)}),
                    ProtocolError);
}
