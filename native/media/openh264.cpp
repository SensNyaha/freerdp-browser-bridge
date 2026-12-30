#include "video_encoder.hpp"
#include <algorithm>
#include <chrono>
#include <limits>
#include <wels/codec_api.h>

namespace bridge::media {
using ipc::ProtocolError;
struct SoftwareH264Encoder::State {
  EncoderOptions options;
  EncoderTimings timings;
  std::unique_ptr<ISVCEncoder, decltype(&WelsDestroySVCEncoder)> encoder{nullptr,
                                                                         WelsDestroySVCEncoder};
  AvcPacketizer packetizer;
  std::vector<std::uint8_t> yuv;
  int width = 0, height = 0;
  std::uint64_t last_timestamp = 0, last_idr = 0;
  bool encoded = false;
  explicit State(EncoderOptions value) : options(value) {
    if (options.max_bitrate == 0)
      options.max_bitrate = value.bitrate;
    if (value.fps < 1 || value.fps > 60 || value.bitrate < 100000 || value.bitrate > 20000000 ||
        value.keyframe_ms < 1000 || value.keyframe_ms > 2000 || value.threads < 1 ||
        value.threads > 4 || options.max_bitrate < value.bitrate || options.max_bitrate > 20000000)
      throw ProtocolError();
  }
  void configure(int w, int h) {
    encoder.reset();
    width = height = 0;
    ISVCEncoder *created = nullptr;
    if (WelsCreateSVCEncoder(&created) != 0 || !created)
      throw ProtocolError();
    encoder.reset(created); // Official destroy also uninitializes partial contexts.
    int quiet = WELS_LOG_QUIET;
    if (encoder->SetOption(ENCODER_OPTION_TRACE_LEVEL, &quiet) != 0)
      throw ProtocolError();
    SEncParamExt parameters{};
    if (encoder->GetDefaultParams(&parameters) != 0)
      throw ProtocolError();
    parameters.iUsageType = SCREEN_CONTENT_REAL_TIME;
    parameters.iPicWidth = w;
    parameters.iPicHeight = h;
    parameters.iTargetBitrate = options.bitrate;
    parameters.iMaxBitrate = options.max_bitrate;
    parameters.iRCMode = RC_BITRATE_MODE;
    parameters.fMaxFrameRate = static_cast<float>(options.fps);
    parameters.iTemporalLayerNum = parameters.iSpatialLayerNum = 1;
    parameters.iNumRefFrame = 1;
    parameters.iComplexityMode = LOW_COMPLEXITY;
    parameters.uiIntraPeriod = static_cast<unsigned int>(options.fps * options.keyframe_ms / 1000);
    parameters.bEnableFrameSkip = false;
    parameters.bEnableLongTermReference = false;
    parameters.bPrefixNalAddingCtrl = parameters.bEnableSSEI = false;
    parameters.bEnableDenoise = false;
    parameters.bEnableSceneChangeDetect = false;
    parameters.bEnableBackgroundDetection = false;
    parameters.bEnableAdaptiveQuant = false;
    parameters.bEnableFrameCroppingFlag = true;
    parameters.iEntropyCodingModeFlag = 0; // Baseline CAVLC, no B-frames.
    parameters.eSpsPpsIdStrategy = CONSTANT_ID;
    // Tiny surfaces do not have enough macroblocks for parallel rate-controlled slices.
    const int threads = w < 320 || h < 192 ? 1 : options.threads;
    parameters.iMultipleThreadIdc = static_cast<unsigned short>(threads);
    auto &layer = parameters.sSpatialLayers[0];
    layer.iVideoWidth = w;
    layer.iVideoHeight = h;
    layer.fFrameRate = parameters.fMaxFrameRate;
    layer.iSpatialBitrate = options.bitrate;
    layer.iMaxSpatialBitrate = options.max_bitrate;
    layer.uiProfileIdc = PRO_BASELINE;
    layer.uiLevelIdc = LEVEL_UNKNOWN; // Provider chooses the conforming level.
    layer.bVideoSignalTypePresent = layer.bColorDescriptionPresent = true;
    layer.uiVideoFormat = 5; // Unspecified source format.
    layer.bFullRange = false;
    layer.uiColorPrimaries = layer.uiTransferCharacteristics = layer.uiColorMatrix = 6; // Rec.601.
    layer.sSliceArgument.uiSliceMode = threads == 1 ? SM_SINGLE_SLICE : SM_FIXEDSLCNUM_SLICE;
    layer.sSliceArgument.uiSliceNum = threads == 1 ? 0U : static_cast<unsigned int>(threads);
    if (encoder->InitializeExt(&parameters) != 0)
      throw ProtocolError();
    int format = videoFormatI420;
    if (encoder->SetOption(ENCODER_OPTION_DATAFORMAT, &format) != 0)
      throw ProtocolError();
    yuv.resize(static_cast<std::size_t>(w) * static_cast<std::size_t>(h) * 3 / 2);
    packetizer = AvcPacketizer();
    width = w;
    height = h;
    encoded = false;
  }
  void convert(const VideoFrame &frame) {
    const auto pixels = static_cast<std::size_t>(width) * static_cast<std::size_t>(height);
    const auto chroma_width = static_cast<std::size_t>(width / 2);
    auto *y_plane = yuv.data(), *u_plane = y_plane + pixels, *v_plane = u_plane + pixels / 4;
    for (int y = 0; y < height; y += 2) {
      const auto *row0 = frame.bgra.data() + static_cast<std::size_t>(y) * frame.stride;
      const auto *row1 = row0 + frame.stride;
      auto *y0 = y_plane + static_cast<std::size_t>(y) * width;
      auto *y1 = y0 + width;
      const auto chroma_row = static_cast<std::size_t>(y / 2) * chroma_width;
      for (int x = 0; x < width; x += 2) {
        const auto *p00 = row0 + static_cast<std::size_t>(x) * 4;
        const auto *p01 = p00 + 4;
        const auto *p10 = row1 + static_cast<std::size_t>(x) * 4;
        const auto *p11 = p10 + 4;
        const int b00 = p00[0], g00 = p00[1], r00 = p00[2];
        const int b01 = p01[0], g01 = p01[1], r01 = p01[2];
        const int b10 = p10[0], g10 = p10[1], r10 = p10[2];
        const int b11 = p11[0], g11 = p11[1], r11 = p11[2];
        // Limited-range Rec.601; all intermediate results stay in 16..240.
        y0[x] = static_cast<std::uint8_t>(((66 * r00 + 129 * g00 + 25 * b00 + 128) >> 8) + 16);
        y0[x + 1] =
            static_cast<std::uint8_t>(((66 * r01 + 129 * g01 + 25 * b01 + 128) >> 8) + 16);
        y1[x] = static_cast<std::uint8_t>(((66 * r10 + 129 * g10 + 25 * b10 + 128) >> 8) + 16);
        y1[x + 1] =
            static_cast<std::uint8_t>(((66 * r11 + 129 * g11 + 25 * b11 + 128) >> 8) + 16);
        const int r = (r00 + r01 + r10 + r11 + 2) >> 2;
        const int g = (g00 + g01 + g10 + g11 + 2) >> 2;
        const int b = (b00 + b01 + b10 + b11 + 2) >> 2;
        const auto uv = chroma_row + static_cast<std::size_t>(x / 2);
        u_plane[uv] = static_cast<std::uint8_t>(((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128);
        v_plane[uv] = static_cast<std::uint8_t>(((112 * r - 94 * g - 18 * b + 128) >> 8) + 128);
      }
    }
  }
};
SoftwareH264Encoder::SoftwareH264Encoder(EncoderOptions options)
    : state_(std::make_unique<State>(options)) {}
SoftwareH264Encoder::~SoftwareH264Encoder() = default;
AvcUnit SoftwareH264Encoder::encode(const VideoFrame &frame, bool force_idr) {
  if (frame.width < 16 || frame.width > 3840 || frame.height < 16 || frame.height > 2160 ||
      frame.width % 2 != 0 || frame.height % 2 != 0 || frame.stride < frame.width * 4 ||
      frame.bgra.size() <
          static_cast<std::size_t>(frame.stride) * static_cast<std::size_t>(frame.height) ||
      frame.timestamp_us / 1000 >
          static_cast<std::uint64_t>(std::numeric_limits<long long>::max()) ||
      (state_->encoded && frame.timestamp_us <= state_->last_timestamp))
    throw ProtocolError();
  using Clock = std::chrono::steady_clock;
  auto start = Clock::now();
  const auto elapsed = [&start] {
    const auto end = Clock::now();
    const auto us = std::chrono::duration_cast<std::chrono::microseconds>(end - start).count();
    start = end;
    return static_cast<std::uint64_t>(us);
  };
  if (frame.width != state_->width || frame.height != state_->height)
    state_->configure(frame.width, frame.height);
  auto &s = *state_;
  s.timings.configure_us = elapsed();
  s.convert(frame);
  s.timings.convert_us = elapsed();
  force_idr =
      force_idr || !s.encoded ||
      frame.timestamp_us - s.last_idr >= static_cast<std::uint64_t>(s.options.keyframe_ms) * 1000;
  if (force_idr && s.encoder->ForceIntraFrame(true) != 0)
    throw ProtocolError();
  const auto pixels = static_cast<std::size_t>(s.width) * static_cast<std::size_t>(s.height);
  SSourcePicture picture{};
  picture.iColorFormat = videoFormatI420;
  picture.iPicWidth = s.width;
  picture.iPicHeight = s.height;
  picture.iStride[0] = s.width;
  picture.iStride[1] = picture.iStride[2] = s.width / 2;
  picture.pData[0] = s.yuv.data();
  picture.pData[1] = picture.pData[0] + pixels;
  picture.pData[2] = picture.pData[1] + pixels / 4;
  picture.uiTimeStamp = static_cast<long long>(frame.timestamp_us / 1000);
  SFrameBSInfo encoded{};
  if (s.encoder->EncodeFrame(&picture, &encoded) != 0 || encoded.iLayerNum < 1 ||
      encoded.iLayerNum > MAX_LAYER_NUM_OF_FRAME || encoded.iFrameSizeInBytes < 1 ||
      encoded.iFrameSizeInBytes > static_cast<int>(max_access_unit_bytes) ||
      (encoded.eFrameType != videoFrameTypeIDR && encoded.eFrameType != videoFrameTypeI &&
       encoded.eFrameType != videoFrameTypeP))
    throw ProtocolError();
  s.timings.compress_us = elapsed();
  s.packetizer.begin();
  std::size_t total = 0;
  for (int layer_index = 0; layer_index < encoded.iLayerNum; ++layer_index) {
    const auto &layer = encoded.sLayerInfo[layer_index];
    if (!layer.pBsBuf || !layer.pNalLengthInByte || layer.iNalCount < 1 || layer.iNalCount > 1024)
      throw ProtocolError();
    std::size_t offset = 0;
    for (int i = 0; i < layer.iNalCount; ++i) {
      const int length = layer.pNalLengthInByte[i];
      if (length < 1 || static_cast<std::size_t>(length) >
                            static_cast<std::size_t>(encoded.iFrameSizeInBytes) - total)
        throw ProtocolError();
      s.packetizer.append({layer.pBsBuf + offset, static_cast<std::size_t>(length)});
      offset += static_cast<std::size_t>(length);
      total += static_cast<std::size_t>(length);
    }
  }
  if (total != static_cast<std::size_t>(encoded.iFrameSizeInBytes))
    throw ProtocolError();
  const auto unit = s.packetizer.finish();
  if ((force_idr && !unit.keyframe) || unit.keyframe != (encoded.eFrameType == videoFrameTypeIDR))
    throw ProtocolError();
  s.last_timestamp = frame.timestamp_us;
  if (unit.keyframe)
    s.last_idr = frame.timestamp_us;
  s.encoded = true;
  s.timings.packetize_us = elapsed();
  return unit;
}
EncoderTimings SoftwareH264Encoder::timings() const { return state_->timings; }
} // namespace bridge::media
