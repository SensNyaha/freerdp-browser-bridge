#include "rdpdr_print_wire.hpp"
#include <cstdlib>
#include <memory>
namespace {
namespace p=bridge::printers;
namespace r=p::rdpdr;
struct Fake final:p::Backend {
 std::uint64_t next=1;
 std::size_t calls=0;
 std::uint8_t mode=0;
 p::OpenResult open(const bridge::ipc::printers::Descriptor&) noexcept override {++calls;return {p::Outcome::ok,next++};}
 p::WriteResult write(std::uint64_t,bridge::compat::span<const std::uint8_t> bytes) noexcept override {
  ++calls;
  if(bytes.empty()||bytes.size()>p::maximum_write_bytes)std::abort();
  if(mode&2U)return {p::Outcome::failed,bytes.size()/2};
  if(mode&4U)return {p::Outcome::uncertain,0};
  return {p::Outcome::ok,bytes.size()};
 }
 p::Outcome finish(std::uint64_t) noexcept override {++calls;return mode&8U?p::Outcome::uncertain:p::Outcome::ok;}
 p::Outcome abort(std::uint64_t) noexcept override {++calls;return mode&16U?p::Outcome::uncertain:p::Outcome::ok;}
};
std::uint32_t little(const std::uint8_t *data) noexcept {
 return std::uint32_t(data[0])|std::uint32_t(data[1])<<8U|std::uint32_t(data[2])<<16U|std::uint32_t(data[3])<<24U;
}
}
extern "C" int LLVMFuzzerTestOneInput(const std::uint8_t *data,std::size_t size) {
 // Include one excess body byte to exercise the codec's pre-mutation bound.
 if(size<13||size>r::maximum_request_bytes+14)return 0;
 auto config=std::make_unique<bridge::ipc::printers::Selection>();config->count=2;config->max_active_jobs=2;
 config->max_job_bytes=(data[0]&128U)?131072:2*1024*1024;config->max_total_bytes=config->max_job_bytes*2;
 for(std::size_t i=0;i<2;++i){auto &v=config->printers[i];v.name.assign(i?"B":"A");v.queue.assign(i?"Owned B":"Owned A");v.driver.assign("Generic");}
 Fake backend;backend.mode=data[0];p::Jobs jobs(*config,backend);r::Wire wire(jobs,static_cast<std::uint16_t>((data[0]>>5U)&3U));
 if(data[0]&1U)(void)wire.request(0,0,0,std::array<std::uint8_t,32>{});
 const auto calls=backend.calls;
 const auto result=wire.request(little(data+1),little(data+5),little(data+9),{data+13,size-13});
 if(result.size>r::maximum_reply_bytes||(result.malformed&&(result.size||backend.calls!=calls)))std::abort();
 const auto state=jobs.snapshot();
 if(state.active_jobs>config->max_active_jobs||state.uncertain_jobs>state.active_jobs||state.charged_bytes>config->max_total_bytes)std::abort();
 wire.close();const auto closed_calls=backend.calls;
 (void)wire.request(0,0,0,std::array<std::uint8_t,32>{});
 if(backend.calls!=closed_calls)std::abort();
 return 0;
}
