// Native regression test. Build with a C++17 compiler and SessionStore.cpp.
#include "../ESP32_RFID_Attendance/SessionStore.h"
#include <algorithm>
#include <cassert>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>

namespace fs = std::filesystem;
using namespace attendance;

Text contents(const fs::path& p) {
  std::ifstream in(p, std::ios::binary);
  assert(in);
  return {std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
}
void writeFile(const fs::path& p, const Text& data) {
  std::ofstream out(p, std::ios::binary);
  out << data;
  assert(out.good());
}
Session sample(const Text& id, int64_t start) {
  Session s; s.id = id; s.title = "Class \"A\",\t100%"; s.type = "Entrance";
  s.start = start; s.grace = 1; s.date = "2026-11-20"; return s;
}
struct Fixture {
  fs::path path;
  int64_t free = 1024 * 1024;
  int64_t reclaim = 0;
  std::vector<Text> removed;
  Fixture() {
    auto nonce = std::chrono::steady_clock::now().time_since_epoch().count();
    path = fs::temp_directory_path() / ("attendance-test-" + std::to_string(nonce));
    assert(fs::create_directory(path));
  }
  ~Fixture() { fs::remove_all(path); }
  SessionStore boot() {
    SessionStore s(path.string(), [&]{ return free; }, [&](const Session& old) {
      removed.push_back(old.id); free += reclaim;
    });
    assert(s.open()); return s;
  }
};

void recoveryAndSave() {
  Fixture f;
  const Text id = "sess_10000_1";
  auto path = f.path / "active.journal";
  auto store = f.boot();
  assert(store.start(sample(id, 10000)));
  assert(store.tap("AA", "Cruz, \"M.\"", "01", "08:00 AM", 10000) == Tap::Recorded);
  Text accepted = contents(path);
  assert(store.tap("AA", "Cruz", "01", "08:01 AM", 10060) == Tap::Duplicate);
  assert(contents(path) == accepted);
  assert(store.save("2026-11-20", "08:00 AM") && store.saved());
  assert(store.tap("BB", "B", "02", "08:03 AM", 10180) == Tap::Late);
  Text two = contents(path);
  // Cut after every byte of the second journal append and restart on that exact prefix.
  for (size_t length = accepted.size(); length < two.size(); ++length) {
    writeFile(path, two.substr(0, length));
    auto restarted = f.boot();
    assert(restarted.hasDraft() && restarted.saved() && restarted.rows.size() == 1);
    assert(restarted.live.start == 10000 && restarted.live.grace == 1);
    assert(restarted.findRow("AA")->name == "Cruz, \"M.\"" && restarted.findRow("AA")->inTimestamp == 10000);
    assert(restarted.tap("BB", "B", "02", "08:03 AM", 10180) == Tap::Late);
    assert(contents(path) == two);
  }
  auto recovered = f.boot();
  assert(!recovered.saved() && recovered.live.title == sample(id, 10000).title);
  assert(recovered.setMode("Exit"));
  assert(recovered.tap("BB", "B", "02", "09:00 AM", 13600) == Tap::Recorded);
  auto afterExit = f.boot();
  assert(afterExit.live.type == "Exit" && afterExit.findRow("BB")->status == "Late");
  assert(afterExit.findRow("BB")->outTimestamp == 13600 && afterExit.findRow("BB")->outTime == "09:00 AM");
  // Interrupted update cannot publish the staged archive or displace the previous save.
  writeFile(f.path / "session.tmp", "part of an archive");
  auto interrupted = f.boot();
  assert(interrupted.find(id)->count == 1 && !fs::exists(f.path / "session.tmp"));
  assert(interrupted.finish("2026-11-20", "09:01 AM"));
  auto ended = f.boot();
  assert(!ended.hasDraft() && ended.history.size() == 1 && ended.find(id)->count == 2);
  unsigned read = 0;
  assert(ended.read(*ended.find(id), [&](const Row& r, unsigned i) {
    assert(i == read++);
    if (r.uid == "BB") assert(r.outTimestamp == 13600 && r.inTimestamp == 10180);
  }));
  assert(read == 2);
  assert(ended.start(sample("sess_20000_1", 20000)) && ended.rows.empty());
  assert(!ended.resume(id, 20000));
  assert(ended.finish("2026-11-20", "10:00 AM"));
  assert(ended.resume(id, 20000) && ended.live.start == 10000 && ended.rows.size() == 2);
  writeFile(f.path / (id + ".txt"), "damaged saved copy");
  assert(ended.finish("2026-11-20", "10:01 AM"));
  assert(f.boot().find(id)->count == 2);
}

void failuresAndRetention() {
  Fixture f;
  writeFile(f.path / "cards.txt", "AA\tOwner\t1\n");
  auto s = f.boot();
  for (int n = 1; n <= 3; ++n) {
    assert(s.start(sample("sess_" + std::to_string(n) + "_1", n)));
    assert(s.tap("AA", "Owner", "1", "08:00", n) == Tap::Recorded);
    assert(s.finish("date", "time"));
  }
  assert(s.resume("sess_1_1", 8));
  assert(!s.erase("sess_1_1") && !s.erase("cards") && !s.clearHistory());
  f.free = -1;
  assert(s.tap("BB", "Student", "2", "08:02", 150) == Tap::Failed);
  assert(f.removed.empty() && s.rows.size() == 1);
  f.free = 0; f.reclaim = 16000;
  assert(s.tap("BB", "Student", "2", "08:02", 150) == Tap::Late);
  assert(f.removed == std::vector<Text>{"sess_2_1"} && s.find("sess_3_1"));
  f.reclaim = 0; f.free = 0;
  Text before = contents(f.path / "active.journal");
  assert(s.tap("CC", "Other", "3", "08:03", 190) == Tap::Failed);
  assert(!s.findRow("CC") && contents(f.path / "active.journal") == before);
  assert(!s.finish("date", "time") && s.hasDraft() && !s.saved());
  assert(s.find("sess_1_1")->count == 1 && contents(f.path / "cards.txt") == "AA\tOwner\t1\n");
  f.free = 100000;
  // Fail publication after the complete staged file was written.
  auto archive = f.path / "sess_1_1.txt";
  fs::rename(archive, f.path / "old");
  fs::create_directory(archive);
  assert(!s.finish("date", "time") && s.hasDraft());
  fs::remove(archive); fs::rename(f.path / "old", archive);
  assert(s.finish("date", "time"));
  auto reboot = f.boot();
  assert(reboot.find("sess_1_1")->count == 2 && reboot.history.size() == 1);
  assert(reboot.clearHistory() && f.boot().history.empty() && fs::exists(f.path / "cards.txt"));
}

void legacyAndDamagedFiles() {
  Fixture f;
  writeFile(f.path / "history_idx.txt",
    "sess_123_1\tSame class\tEntrance\t2026-11-20\t08:00\t1\t5\n"
    "sess_124_1\tSame class\tExit\t2026-11-20\t09:00\t1\t0\n");
  writeFile(f.path / "sess_123_1.txt", "A, Jr.\t12\taa\t08:00\t--\tOn Time\n");
  writeFile(f.path / "sess_124_1.txt", "\"B, Sr.\",13,BB,--,09:00,Checked Out\r\n");
  auto s = f.boot();
  assert(s.history.size() == 2);
  assert(s.resume("sess_123_1", 2000) && s.rows.size() == 1 && s.findRow("AA")->name == "A, Jr.");
  assert(s.live.grace == 5 && s.live.start == 2000);
  fs::remove(f.path / "sess_124_1.txt");
  assert(!s.read(*s.find("sess_124_1")) && s.findRow("AA"));
  assert(s.finish("date", "time"));
  fs::remove(f.path / "history_idx.txt");
  writeFile(f.path / "sess_125_3.txt", "Orphan\t05\tCC\t08:00\t--\tLate\n");
  auto recovered = f.boot();
  assert(recovered.history.size() == 2 && recovered.find("sess_123_1")->title == "Same class");
  assert(recovered.find("sess_125_3")->title == "Recovered sess_125_3");
  assert(recovered.resume("sess_123_1", 5000));
  assert(recovered.clearRows() && recovered.rows.empty());
  assert(f.boot().rows.empty() && recovered.finish("date", "time"));
  Text broken = contents(f.path / "sess_123_1.txt");
  broken[0] = broken[0] == '0' ? '1' : '0';
  writeFile(f.path / "sess_123_1.txt", broken);
  auto damaged = f.boot();
  assert(!damaged.find("sess_123_1") && fs::exists(f.path / "sess_123_1.txt"));
  writeFile(f.path / "active.journal", "invalid header\n");
  assert(!damaged.open() && !damaged.available && damaged.archivesReadable && damaged.find("sess_125_3"));
  assert(contents(f.path / "active.journal") == "invalid header\n");
}

void formatsAndBlankPartition() {
  std::vector<Text> fields;
  assert(parseDelimited("1,\"Dela Cruz, \"\"Jo\"\"\",\"001\",\"AA:BB\",\"2026-11-20\"", ',', fields));
  assert(fields == (std::vector<Text>{"1","Dela Cruz, \"Jo\"","001","AA:BB","2026-11-20"}));
  assert(!parseDelimited("1,\"unfinished", ',', fields));
  assert(jsonQuote("A \"B\"\\C\n") == "\"A \\\"B\\\"\\\\C\\u000a\"");
  std::vector<uint8_t> flash(1200, 0xff);
  auto read = [&](size_t pos, uint8_t* out, size_t n) { std::copy_n(flash.data() + pos, n, out); return true; };
  assert(partitionIsBlank(flash.size(), read));
  flash.back() = 0;
  assert(!partitionIsBlank(flash.size(), read));
  assert(!partitionIsBlank(flash.size(), [](size_t, uint8_t*, size_t){ return false; }));
}

int main() {
  recoveryAndSave(); failuresAndRetention(); legacyAndDamagedFiles(); formatsAndBlankPartition();
  std::cout << "Passed journal cut points, replay, archive publication, legacy recovery, retention, storage failures, CSV, JSON and blank-partition checks.\n";
}
