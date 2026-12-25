#pragma once
#include "../compat/span.hpp"
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <mutex>
#include <string>
#include <string_view>
#include <vector>

namespace bridge::logging {
// Worker stderr is a private IPC diagnostic channel. Tokens are escaped, never
// interpolated as process arguments or persisted by the bridge.
inline constexpr std::size_t maximum_free_rdp_log_text = 512;
inline constexpr std::size_t maximum_free_rdp_log_input = 2048;
inline constexpr std::size_t maximum_free_rdp_log_secrets = 4;

/** Bounded, best-effort redaction of configured credentials in FreeRDP text logs.
 * The native worker owns one instance per session/process. Exact configured
 * secrets are removed before structured emission; known key-bearing settings
 * are conservatively truncated from their separator onward. Non-printable bytes
 * are replaced and output is capped. This is not a general secret classifier.
 */
class FreeRdpLogRedactor {
  mutable std::mutex mutex_;
  std::vector<std::vector<std::uint8_t>> secrets_;
  bool enabled_ = false;

  static std::string sanitize(std::string_view raw) {
    static constexpr std::array<std::string_view, 12> keys{
        "password", "passwd",     "passphrase", "passcode",   "pwd",
        "pin",      "token",      "secret",     "credential", "authorization",
        "cookie",   "hash",
    };
    std::string text;
    text.reserve(std::min<std::size_t>(raw.size(), maximum_free_rdp_log_input));
    for (const auto byte : raw) {
      if (byte >= 0x20 && byte <= 0x7e)
        text.push_back(static_cast<char>(byte));
      else if (byte == '\t')
        text.push_back(' ');
      else
        text.push_back('?');
    }
    for (std::size_t i = 0; i < text.size(); ++i) {
      for (const auto key : keys) {
        if (i + key.size() >= text.size()) continue;
        bool same = true;
        for (std::size_t j = 0; j < key.size(); ++j) {
          const auto c = static_cast<unsigned char>(text[i + j]);
          const auto lower = c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a')
                                                  : static_cast<char>(c);
          if (lower != key[j]) {
            same = false;
            break;
          }
        }
        if (!same) continue;
        auto delimiter = i + key.size();
        while (delimiter < text.size() &&
               (text[delimiter] == ' ' || text[delimiter] == '\t'))
          ++delimiter;
        if (delimiter < text.size() &&
            (text[delimiter] == '"' || text[delimiter] == '\''))
          ++delimiter;
        while (delimiter < text.size() &&
               (text[delimiter] == ' ' || text[delimiter] == '\t'))
          ++delimiter;
        if (delimiter < text.size() &&
            (text[delimiter] == '=' || text[delimiter] == ':')) {
          text.resize(delimiter + 1);
          text += " [REDACTED]";
          i = text.size();
          break;
        }
      }
    }
    if (text.size() > maximum_free_rdp_log_text)
      text.resize(maximum_free_rdp_log_text);
    // Keep the public contract ASCII-only; secrets may include non-ASCII UTF-8.
    for (char &c : text) {
      const auto byte = static_cast<unsigned char>(c);
      if (byte < 0x20 || byte > 0x7e) c = '?';
    }
    return text;
  }

public:
  void enable() noexcept {
    const std::lock_guard<std::mutex> lock(mutex_);
    enabled_ = true;
  }

  bool addSecret(::bridge::compat::span<const std::uint8_t> bytes) {
    if (bytes.empty()) return true;
    if (bytes.size() > 4096) return false;
    const std::lock_guard<std::mutex> lock(mutex_);
    for (const auto &secret : secrets_) {
      if (secret.size() == bytes.size() &&
          std::equal(secret.begin(), secret.end(), bytes.begin()))
        return true;
    }
    if (secrets_.size() >= maximum_free_rdp_log_secrets) return false;
    secrets_.emplace_back(bytes.begin(), bytes.end());
    return true;
  }

  void wipeSecrets() noexcept {
    const std::lock_guard<std::mutex> lock(mutex_);
    for (auto &secret : secrets_)
      std::fill(secret.begin(), secret.end(), 0);
    secrets_.clear();
  }

  void disableAndWipe() noexcept {
    const std::lock_guard<std::mutex> lock(mutex_);
    enabled_ = false;
    for (auto &secret : secrets_)
      std::fill(secret.begin(), secret.end(), 0);
    secrets_.clear();
  }

  std::string redact(std::string_view raw) const {
    const std::lock_guard<std::mutex> lock(mutex_);
    if (!enabled_) return {};
    const auto input = raw.substr(
        0, std::min<std::size_t>(raw.size(), maximum_free_rdp_log_input));
    std::string text;
    text.reserve(std::min<std::size_t>(input.size() * 2, 2048));
    for (std::size_t i = 0; i < input.size();) {
      bool matched = false;
      for (const auto &secret : secrets_) {
        if (secret.size() <= input.size() - i &&
            std::equal(secret.begin(), secret.end(),
                       reinterpret_cast<const std::uint8_t *>(input.data() + i))) {
          text += "[REDACTED]";
          i += secret.size();
          matched = true;
          break;
        }
      }
      if (!matched) {
        text.push_back(input[i]);
        ++i;
      }
    }
    return sanitize(text);
  }
};
} // namespace bridge::logging
