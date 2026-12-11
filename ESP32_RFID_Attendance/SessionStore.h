#pragma once

#include <cstdio>
#include <cerrno>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace attendance {
using Text = std::string;
struct Row {
  Text uid, name, studentId, inTime, outTime, status;
  int64_t inTimestamp = 0, outTimestamp = 0;
};
struct Session {
  Text id, title, type, date, saveTime;
  int64_t start = 0;
  unsigned grace = 0, revision = 0, count = 0;
  bool legacy = false;
};
enum class Tap { Recorded, Late, Duplicate, Failed };
using VisitRow = std::function<void(const Row&, unsigned)>;

bool partitionIsBlank(size_t size, const std::function<bool(size_t, uint8_t*, size_t)>& read);
bool syncClose(FILE* file, bool written);
bool publishFile(const Text& temporary, const Text& destination);
bool parseDelimited(const Text& line, char delimiter, std::vector<Text>& fields);
Text jsonQuote(const Text& value);

class SessionStore {
public:
  SessionStore(Text root, std::function<int64_t()> freeBytes,
               std::function<void(const Session&)> onEviction);
  bool open();
  bool start(const Session& next);
  bool resume(const Text& id, int64_t now);
  Tap tap(const Text& uid, const Text& name, const Text& studentId, const Text& displayTime, int64_t now);
  bool setMode(const Text& mode);
  bool clearRows();
  bool save(const Text& date, const Text& time);
  bool finish(const Text& date, const Text& time);
  bool erase(const Text& id);
  bool clearHistory();
  bool read(const Session& session, const VisitRow& visit = {});
  const Session* find(const Text& id) const;
  const Row* findRow(const Text& uid) const;
  bool available = false, archivesReadable = false;
  int errorNumber = 0;
  bool hasDraft() const { return !live.id.empty(); }
  bool saved() const;
  Session live;
  std::vector<Row> rows;
  std::vector<Session> history;
  Text error, notice;

private:
  Text root;
  std::function<int64_t()> freeBytes;
  std::function<void(const Session&)> onEviction;
  long journalBytes = 0;
  bool journalNeedsRepair = false;
  bool fail(const Text& message, int reason = EIO);
  bool evictOldest(const Text& protectedId);
  bool room(size_t bytes, const Text& protectedId);
  bool append(const Text& payload);
  bool repairTail();
  bool recover();
  bool snapshot(const Text& path, const Session& session, const std::vector<Row>& records);
  bool readArchive(Session& session, const VisitRow& visit);
  void index(const Session& session);
};
} // namespace attendance
