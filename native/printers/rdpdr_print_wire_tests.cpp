#include "rdpdr_print_wire.hpp"
#include <catch2/catch_test_macros.hpp>
#include <algorithm>
#include <memory>
#include <vector>
namespace {
namespace p=bridge::printers;
namespace r=p::rdpdr;
std::unique_ptr<bridge::ipc::printers::Selection> policy() {
 auto value=std::make_unique<bridge::ipc::printers::Selection>();
 value->count=2;value->max_active_jobs=16;value->max_job_bytes=2*1024*1024;value->max_total_bytes=4*1024*1024;
 for(std::size_t i=0;i<2;++i){auto &v=value->printers[i];v.name.assign(i?"Beta":"Alpha");v.queue.assign(i?"Owned B":"Owned A");v.driver.assign("Generic");}
 return value;
}
struct Fake final:p::Backend {
 std::size_t opens=0,writes=0,finishes=0,aborts=0;
 std::uint64_t next=1,last_write=0;
 std::size_t partial_at=0;
 r::Wire *reenter=nullptr;
 r::NtStatus reentry=r::NtStatus::success;
 p::Outcome finish_result=p::Outcome::ok,abort_result=p::Outcome::ok;
 p::OpenResult open(const bridge::ipc::printers::Descriptor&) noexcept override {
  ++opens;
  if(reenter)reentry=reenter->request(0,0,0,std::array<std::uint8_t,32>{}).status;
  return {p::Outcome::ok,next++};
 }
 p::WriteResult write(std::uint64_t token,bridge::compat::span<const std::uint8_t> bytes) noexcept override {
  ++writes;last_write=token;if(bytes.size()>p::maximum_write_bytes)return {p::Outcome::failed,0};
  if(partial_at==writes)return {p::Outcome::failed,7};
  return {p::Outcome::ok,bytes.size()};
 }
 p::Outcome finish(std::uint64_t) noexcept override {++finishes;return finish_result;}
 p::Outcome abort(std::uint64_t) noexcept override {++aborts;return abort_result;}
};
std::uint32_t value(const r::Reply& reply) {
 REQUIRE(reply.size>=4);
 return std::uint32_t(reply.bytes[0])|std::uint32_t(reply.bytes[1])<<8U|std::uint32_t(reply.bytes[2])<<16U|std::uint32_t(reply.bytes[3])<<24U;
}
std::array<std::uint8_t,32> create_body() {
 std::array<std::uint8_t,32> bytes{};bytes.fill(0xa5);std::fill(bytes.begin()+28,bytes.end(),0);return bytes;
}
std::vector<std::uint8_t> write_body(std::size_t size) {
 std::vector<std::uint8_t> bytes(32+size,0xa5);
 for(unsigned i=0;i<4;++i)bytes[i]=static_cast<std::uint8_t>(size>>(i*8U));
 return bytes;
}
std::uint32_t open(r::Wire &wire,std::uint32_t minor=0) {
 const auto result=wire.request(0,minor,0,create_body());REQUIRE(result.status==r::NtStatus::success);REQUIRE_FALSE(result.malformed);REQUIRE(result.size==4);return value(result);
}
}
TEST_CASE("Printer RDP create ignores unused fields and recycles only public device-local handles") {
 auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire a(jobs,0),b(jobs,1);
 const auto first=open(a,0xffffffffU);REQUIRE(first==1);
 const auto body=write_body(4);
 REQUIRE(b.request(4,0,first,body).status==r::NtStatus::invalid_handle);REQUIRE(backend.writes==0);
 const auto other=open(b);REQUIRE(other==1);
 REQUIRE(a.request(4,0,first,body).status==r::NtStatus::success);const auto token_a=backend.last_write;
 REQUIRE(b.request(4,0,other,body).status==r::NtStatus::success);REQUIRE(backend.last_write!=token_a);
 std::array<std::uint8_t,32> padding{};padding.fill(0xff);
 REQUIRE(a.request(2,0,first,padding).status==r::NtStatus::success);
 REQUIRE(a.request(4,0,first,body).status==r::NtStatus::invalid_handle);
 const auto reused=open(a);REQUIRE(reused==first);
 REQUIRE(a.request(4,0,reused,body).status==r::NtStatus::success);REQUIRE(backend.last_write!=token_a);
  REQUIRE(a.request(4,0,3,body).status==r::NtStatus::invalid_handle); // A private ID is not a public handle.
 REQUIRE(jobs.snapshot().active_jobs==2);
}
TEST_CASE("Printer RDP bounds structural requests before any print backend mutation") {
 for(const auto size:{0U,1U,31U,33U}) {
  auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);
  const std::vector<std::uint8_t> body(size);
  REQUIRE(wire.request(0,0,0,body).malformed);REQUIRE(backend.opens==0);
  REQUIRE(wire.request(0,0,0,create_body()).status==r::NtStatus::device_not_ready);REQUIRE(backend.opens==0);
 }
 {
  auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);
  auto body=create_body();body[28]=2;
  REQUIRE(wire.request(0,0,0,body).malformed);REQUIRE(backend.opens==0);
 }
 for(const auto size:{31U,33U}) {
  auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
  REQUIRE(wire.request(2,0,id,std::vector<std::uint8_t>(size)).malformed);REQUIRE(backend.finishes==0);
 }
 for(const auto mode:{0,1,2}) {
  auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
  auto body=write_body(mode==2?r::maximum_transfer_bytes+1:4);
  if(mode==0)body.pop_back();
  if(mode==1)body.push_back(0);
  REQUIRE(wire.request(4,0,id,body).malformed);REQUIRE(backend.writes==0);
 }
}
TEST_CASE("Printer RDP streams maximum borrowed request as bounded chunks and ignores printer offset") {
 auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
 const auto body=write_body(r::maximum_transfer_bytes);const auto result=wire.request(4,0,id,body);
 REQUIRE(result.status==r::NtStatus::success);REQUIRE_FALSE(result.malformed);REQUIRE(result.size==5);REQUIRE(result.bytes[4]==0);
 REQUIRE(value(result)==r::maximum_transfer_bytes);REQUIRE(backend.writes==16);REQUIRE(jobs.snapshot().charged_bytes==r::maximum_transfer_bytes);
 REQUIRE(wire.request(2,0,id,std::array<std::uint8_t,32>{}).status==r::NtStatus::success);REQUIRE(backend.finishes==1);
}
TEST_CASE("Printer RDP partial write returns only confirmed bytes and failed close aborts truncated job") {
 auto config=policy();Fake backend;backend.partial_at=2;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
 const auto result=wire.request(4,0,id,write_body(131072));
 REQUIRE(result.status==r::NtStatus::io_device_error);REQUIRE(value(result)==65543);REQUIRE(backend.writes==2);
 REQUIRE(jobs.snapshot().charged_bytes==131072);
 REQUIRE(wire.request(2,0,id,std::array<std::uint8_t,32>{}).status==r::NtStatus::io_device_error);
 REQUIRE(backend.finishes==0);REQUIRE(backend.aborts==1);REQUIRE(jobs.snapshot().active_jobs==0);
}
TEST_CASE("Printer RDP zero write checks live authority without OS IO or quota charge") {
 auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
 const auto result=wire.request(4,0,id,write_body(0));
 REQUIRE(result.status==r::NtStatus::success);REQUIRE(value(result)==0);REQUIRE(backend.writes==0);REQUIRE(jobs.snapshot().charged_bytes==0);
 REQUIRE(wire.request(4,0,0,write_body(0)).status==r::NtStatus::invalid_handle);
 wire.close();REQUIRE(wire.request(4,0,id,write_body(0)).status==r::NtStatus::device_not_ready);REQUIRE(backend.writes==0);
}
TEST_CASE("Printer RDP uncertain completion remains in private job ownership after public close") {
 auto config=policy();Fake backend;backend.finish_result=p::Outcome::uncertain;backend.abort_result=p::Outcome::uncertain;
 p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
 REQUIRE(wire.request(2,0,id,std::array<std::uint8_t,32>{}).status==r::NtStatus::io_device_error);
 REQUIRE(jobs.snapshot().active_jobs==1);REQUIRE(jobs.snapshot().uncertain_jobs==1);
 REQUIRE(wire.request(4,0,id,write_body(1)).status==r::NtStatus::invalid_handle);
 REQUIRE(open(wire)==id);REQUIRE(jobs.snapshot().active_jobs==2);
 wire.close();REQUIRE(backend.aborts==0);REQUIRE(jobs.shutdown().status==p::Status::uncertain);REQUIRE(backend.aborts==2);
}
TEST_CASE("Printer RDP quota refusal aborts on close without committing an admitted prefix") {
 auto config=policy();config->max_job_bytes=config->max_total_bytes=65539;
 Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);const auto id=open(wire);
 const auto result=wire.request(4,0,id,write_body(131072));
 REQUIRE(result.status==r::NtStatus::disk_full);REQUIRE(value(result)==65536);
 REQUIRE(backend.writes==1);REQUIRE(jobs.snapshot().charged_bytes==65536);
 REQUIRE(wire.request(2,0,id,std::array<std::uint8_t,32>{}).status==r::NtStatus::io_device_error);
 REQUIRE(backend.finishes==0);REQUIRE(backend.aborts==1);REQUIRE(jobs.snapshot().active_jobs==0);
}
TEST_CASE("Printer RDP handle admission and view retirement stay bounded without hidden OS cleanup") {
 auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire wire(jobs,0);
 for(std::uint32_t id=1;id<=16;++id)REQUIRE(open(wire)==id);
 const auto full=wire.request(0,0,0,create_body());
 REQUIRE(full.status==r::NtStatus::print_queue_full);REQUIRE(value(full)==0);REQUIRE(backend.opens==16);
 REQUIRE(wire.request(14,0,1,{}).status==r::NtStatus::not_supported);
 REQUIRE(wire.request(3,0,1,{}).status==r::NtStatus::not_supported);
 REQUIRE(backend.writes==0);REQUIRE(backend.finishes==0);REQUIRE(backend.aborts==0);
 wire.close();REQUIRE(jobs.snapshot().active_jobs==16);REQUIRE(backend.aborts==0);
 REQUIRE(wire.request(0,0,0,create_body()).status==r::NtStatus::device_not_ready);
 REQUIRE(jobs.shutdown().status==p::Status::ok);REQUIRE(backend.aborts==16);
 REQUIRE(jobs.snapshot().active_jobs==0);
}
TEST_CASE("Printer RDP backend reentry cannot publish or replace in-flight handle authority") {
 auto config=policy();Fake backend;p::Jobs jobs(*config,backend);r::Wire a(jobs,0),b(jobs,1);
 backend.reenter=&a;REQUIRE(open(a)==1);
 REQUIRE(backend.reentry==r::NtStatus::device_not_ready);REQUIRE(backend.opens==1);REQUIRE(jobs.snapshot().active_jobs==1);
 backend.reenter=&b;REQUIRE(open(a)==2);
 REQUIRE(backend.reentry==r::NtStatus::print_queue_full);REQUIRE(backend.opens==2);REQUIRE(jobs.snapshot().active_jobs==2);
 backend.reenter=nullptr;REQUIRE(open(b)==1);REQUIRE(backend.opens==3);
}
