#include "SessionStore.h"
#include <algorithm>
#include <cerrno>
#include <climits>
#include <cstdlib>
#include <new>
#include <utility>
#include <dirent.h>
#include <sys/stat.h>
#ifdef _WIN32
#include <windows.h>
#include <io.h>
#else
#include <unistd.h>
#endif

namespace attendance {
namespace {
constexpr size_t maxLine = 16384;
constexpr size_t reserveBytes = 8192;
const char* journal = "/active.journal";
using Fields = std::vector<Text>;

bool validId(const Text& id) {
  if (id.size() <= 5 || id.size() > 48 || id.compare(0, 5, "sess_") != 0) return false;
  for (size_t i = 5; i < id.size(); ++i) {
    char c = id[i];
    if (!(c >= '0' && c <= '9') && c != '_') return false;
  }
  return true;
}

bool number(const Text& s, int64_t& result) {
  if (s.empty()) return false;
  result = 0;
  for (char c : s) {
    if (c < '0' || c > '9' || result > (INT64_MAX - (c - '0')) / 10) return false;
    result = result * 10 + (c - '0');
  }
  return true;
}

bool unsignedNumber(const Text& s, unsigned& n) {
  int64_t value;
  if (!number(s, value) || value > UINT_MAX) return false;
  n = value;
  return true;
}

Text field(const Text& s) {
  Text out;
  for (char c : s) {
    switch (c) {
      case '%': out += "%25"; break;
      case '\t': out += "%09"; break;
      case '\n': out += "%0A"; break;
      case '\r': out += "%0D"; break;
      default: out += c;
    }
  }
  return out;
}

Fields unpack(const Text& line) {
  Fields fields(1);
  for (size_t i = 0; i < line.size(); ++i) {
    if (line[i] == '\t') fields.emplace_back();
    else if (line[i] == '%' && i + 2 < line.size()) {
      Text code = line.substr(i + 1, 2);
      if (code == "25") fields.back() += '%';
      else if (code == "09") fields.back() += '\t';
      else if (code == "0A") fields.back() += '\n';
      else if (code == "0D") fields.back() += '\r';
      else return {};
      i += 2;
    } else fields.back() += line[i];
  }
  return fields;
}

uint32_t checksum(const Text& data) {
  uint32_t crc = ~0u;
  for (unsigned char c : data) {
    crc ^= c;
    for (int bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ ((crc & 1) ? 0xedb88320u : 0u);
  }
  return ~crc;
}

bool decode(const Text& line, Fields& fields) {
  if (line.size() < 10 || line[8] != '\t') return false;
  Text data = line.substr(9);
  char prefix[9];
  snprintf(prefix, sizeof(prefix), "%08lx", (unsigned long)checksum(data));
  if (line.compare(0, 8, prefix) != 0) return false;
  fields = unpack(data);
  return !fields.empty();
}

Text header(const Session& s) {
  return "S2\t" + s.id + "\t" + field(s.title) + "\t" + s.type + "\t" +
         field(s.date) + "\t" + field(s.saveTime) + "\t" + std::to_string(s.start) +
         "\t" + std::to_string(s.grace) + "\t" + std::to_string(s.revision) +
         "\t" + std::to_string(s.count);
}

bool parseHeader(const Fields& f, Session& s) {
  if (f.size() != 10 || f[0] != "S2" || !validId(f[1]) || (f[3] != "Entrance" && f[3] != "Exit")) return false;
  s.id = f[1]; s.title = f[2]; s.type = f[3]; s.date = f[4]; s.saveTime = f[5];
  return number(f[6], s.start) && unsignedNumber(f[7], s.grace) &&
         unsignedNumber(f[8], s.revision) && unsignedNumber(f[9], s.count);
}

Text rowData(const Row& r) {
  return "R\t" + field(r.uid) + "\t" + field(r.name) + "\t" + field(r.studentId) +
         "\t" + field(r.inTime) + "\t" + field(r.outTime) + "\t" + field(r.status) +
         "\t" + std::to_string(r.inTimestamp) + "\t" + std::to_string(r.outTimestamp);
}

bool parseRow(const Fields& f, Row& r) {
  if (f.size() != 9 || f[0] != "R" || f[1].empty()) return false;
  r.uid = f[1]; r.name = f[2]; r.studentId = f[3]; r.inTime = f[4]; r.outTime = f[5]; r.status = f[6];
  return number(f[7], r.inTimestamp) && number(f[8], r.outTimestamp);
}

void upsert(std::vector<Row>& rows, const Row& r) {
  for (auto& item : rows) {
    if (item.uid == r.uid) { item = r; return; }
  }
  rows.push_back(r);
}

enum class Line { Good, End, Partial, Error };
Line readLine(FILE* file, Text& line) {
  line.clear();
  int c;
  while ((c = fgetc(file)) != EOF) {
    if (c == '\n') {
      if (!line.empty() && line.back() == '\r') line.pop_back();
      return Line::Good;
    }
    if (line.size() >= maxLine) return Line::Error;
    line += static_cast<char>(c);
  }
  if (ferror(file)) return Line::Error;
  return line.empty() ? Line::End : Line::Partial;
}

bool writeFrame(FILE* file, const Text& payload) {
  if (payload.size() + 9 > maxLine) return false;
  char prefix[10];
  snprintf(prefix, sizeof(prefix), "%08lx\t", (unsigned long)checksum(payload));
  return fwrite(prefix, 1, 9, file) == 9 &&
         fwrite(payload.data(), 1, payload.size(), file) == payload.size() &&
         fputc('\n', file) != EOF;
}

bool legacyRow(const Text& line, Row& r) {
  Fields f;
  if (!parseDelimited(line, line.find('\t') == Text::npos ? ',' : '\t', f) || f.size() < 3 || f.size() > 6 || f[2].empty()) return false;
  r.name = f[0]; r.studentId = f[1]; r.uid = f[2];
  for (char& c : r.uid) if (c >= 'a' && c <= 'f') c -= 'a' - 'A';
  r.inTime = f.size() > 3 ? f[3] : "--";
  r.outTime = f.size() > 4 ? f[4] : "--";
  if (f.size() > 5) r.status = f[5];
  else if (r.outTime.empty() || r.outTime == "--") r.status = "Checked In";
  else r.status = r.inTime.empty() || r.inTime == "--" ? "Checked Out" : "Completed";
  return true;
}
} // namespace

bool parseDelimited(const Text& line, char delimiter, std::vector<Text>& fields) {
  fields.assign(1, "");
  bool quoted = false, endedQuote = false;
  for (size_t i = 0; i < line.size(); ++i) {
    char c = line[i];
    if (delimiter == ',' && c == '"') {
      if (quoted && i + 1 < line.size() && line[i + 1] == '"') { fields.back() += '"'; ++i; }
      else if (quoted) { quoted = false; endedQuote = true; }
      else if (fields.back().empty() && !endedQuote) quoted = true;
      else fields.back() += c; // Older exports allowed literal quotes within an unquoted field.
    } else if (!quoted && c == delimiter) { fields.emplace_back(); endedQuote = false; }
    else if (!endedQuote) fields.back() += c;
    else if (c != ' ' && c != '\r') return false;
  }
  return !quoted;
}

Text jsonQuote(const Text& s) {
  Text out = "\"";
  for (unsigned char c : s) {
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if (c < 32) {
      char esc[7]; snprintf(esc, sizeof(esc), "\\u%04x", c); out += esc;
    } else out += c;
  }
  return out + '"';
}

bool partitionIsBlank(size_t size, const std::function<bool(size_t, uint8_t*, size_t)>& read) {
  if (!size) return false;
  uint8_t buf[512];
  for (size_t offset = 0; offset < size; offset += sizeof(buf)) {
    size_t length = std::min(sizeof(buf), size - offset);
    if (!read(offset, buf, length)) return false;
    for (size_t i = 0; i < length; ++i) if (buf[i] != 0xff) return false;
  }
  return true;
}

bool syncClose(FILE* f, bool ok) {
  if (!f) return false;
  int reason = ok ? 0 : (errno ? errno : EIO);
  if (fflush(f) != 0 && !reason) reason = errno;
  if (ferror(f) && !reason) reason = EIO;
#ifdef _WIN32
  int synced = _commit(_fileno(f));
#else
  int synced = fsync(fileno(f));
#endif
  if (synced != 0 && !reason) reason = errno;
  if (fclose(f) != 0 && !reason) reason = errno;
  if (reason) errno = reason;
  return !reason;
}

bool publishFile(const Text& temp, const Text& dest) {
#ifdef _WIN32
  return MoveFileExA(temp.c_str(), dest.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
#else
  return rename(temp.c_str(), dest.c_str()) == 0;
#endif
}

SessionStore::SessionStore(Text path, std::function<int64_t()> capacity, std::function<void(const Session&)> evicted)
    : root(std::move(path)), freeBytes(std::move(capacity)), onEviction(std::move(evicted)) {}

bool SessionStore::fail(const Text& message, int reason) {
  error = message; errorNumber = reason; return false;
}

const Session* SessionStore::find(const Text& id) const {
  for (const auto& s : history) if (s.id == id) return &s;
  return nullptr;
}

const Row* SessionStore::findRow(const Text& uid) const {
  for (const auto& r : rows) if (r.uid == uid) return &r;
  return nullptr;
}

bool SessionStore::saved() const {
  const Session* s = find(live.id);
  return s && !s->legacy && live.revision == s->revision;
}

void SessionStore::index(const Session& s) {
  for (auto& existing : history) if (existing.id == s.id) { existing = s; return; }
  auto pos = std::find_if(history.begin(), history.end(), [&](const Session& v) {
    return s.start > v.start || (s.start == v.start && s.id > v.id);
  });
  history.insert(pos, s);
}

bool SessionStore::readArchive(Session& s, const VisitRow& visit) {
  FILE* f = fopen((root + "/" + s.id + ".txt").c_str(), "rb");
  if (!f) return false;
  Text line;
  Fields fields;
  Line state = readLine(f, line);
  bool modern = line.size() >= 12 && line.compare(8, 4, "\tS2\t") == 0;
  bool ok = true;
  unsigned count = 0;
  const unsigned expected = s.count;
  if (modern) {
    Text id = s.id;
    ok = state == Line::Good && decode(line, fields) && parseHeader(fields, s) && s.id == id;
    s.legacy = false;
    state = readLine(f, line);
  } else s.legacy = true;
  while (ok && (state == Line::Good || (!modern && state == Line::Partial))) {
    if (modern || !line.empty()) {
      Row r;
      ok = modern ? decode(line, fields) && parseRow(fields, r) : legacyRow(line, r);
      if (!ok) break;
      if (visit) visit(r, count);
      ++count;
    }
    state = readLine(f, line);
  }
  ok = ok && state == Line::End && (modern ? count == s.count : count > 0 && (!expected || count == expected));
  fclose(f);
  s.count = count;
  return ok;
}

bool SessionStore::read(const Session& session, const VisitRow& visit) {
  Session s = session;
  return (validId(s.id) && readArchive(s, visit)) || fail("Saved roster is missing or damaged.");
}

bool SessionStore::open() {
  available = false; archivesReadable = false;
  history.clear(); rows.clear(); live = {}; error.clear(); notice.clear();
  journalBytes = 0; journalNeedsRepair = false;
  std::vector<Session> legacy;
  FILE* idx = fopen((root + "/history_idx.txt").c_str(), "rb");
  if (idx) {
    Text line;
    Line state;
    while ((state = readLine(idx, line)) == Line::Good || state == Line::Partial) {
      Fields f;
      if (!parseDelimited(line, line.find('\t') == Text::npos ? ',' : '\t', f) || f.size() < 5) continue;
      if (!f[0].empty() && f[0][0] == '/') f[0].erase(0, 1);
      if (!validId(f[0])) continue;
      Session s;
      s.id = f[0]; s.title = f[1]; s.type = f[2]; s.date = f[3]; s.saveTime = f[4];
      if (f.size() > 5) unsignedNumber(f[5], s.count);
      if (f.size() > 6) unsignedNumber(f[6], s.grace);
      legacy.push_back(s);
    }
    fclose(idx);
  }
  DIR* dir = opendir(root.c_str());
  if (!dir) return fail("Cannot open attendance storage.");
  while (true) {
    errno = 0;
    auto* entry = readdir(dir);
    if (!entry) {
      int err = errno; closedir(dir);
      if (err) return fail("Cannot enumerate attendance archives.");
      break;
    }
    Text name = entry->d_name;
    if (name.size() < 10 || name.substr(name.size() - 4) != ".txt") continue;
    Text id = name.substr(0, name.size() - 4);
    if (!validId(id)) continue;
    Session s;
    s.id = id; s.title = "Recovered " + id; s.type = "Entrance"; s.date = "Undated";
    for (const auto& item : legacy) if (item.id == id) { s = item; break; }
    number(id.substr(5, id.find('_', 5) - 5), s.start);
    if (readArchive(s, {})) index(s);
    else notice = "Damaged archive preserved: " + id;
  }
  archivesReadable = true;
  if (!recover()) return false;
  remove((root + "/session.tmp").c_str());
  available = true;
  return true;
}

bool SessionStore::recover() {
  FILE* f = fopen((root + journal).c_str(), "rb");
  if (!f) return errno == ENOENT || fail("Cannot open the interrupted session.");
  Text line;
  Fields fields;
  bool ok = readLine(f, line) == Line::Good && decode(line, fields) && parseHeader(fields, live);
  // A snapshot starts with exactly count baseline rows, then append-only changes.
  unsigned baseline = live.count;
  journalBytes = ftell(f);
  while (ok) {
    Line state = readLine(f, line);
    if (state == Line::End || state == Line::Partial) {
      ok = baseline == 0;
      journalNeedsRepair = state == Line::Partial;
      break;
    }
    if (state != Line::Good) { ok = false; break; }
    if (!decode(line, fields)) {
      int next = fgetc(f);
      if (baseline == 0 && next == EOF && !ferror(f)) {
        journalNeedsRepair = true;
        notice = "Recovered the session up to its last valid journal entry.";
      } else ok = false;
      break;
    }
    if (fields[0] == "R") {
      Row r;
      if (!parseRow(fields, r)) { ok = false; break; }
      if (baseline) rows.push_back(std::move(r)); else upsert(rows, r);
    } else if (!baseline && fields.size() == 2 && fields[0] == "M" && (fields[1] == "Exit" || fields[1] == "Entrance")) live.type = fields[1];
    else if (!baseline && fields.size() == 1 && fields[0] == "C") rows.clear();
    else { ok = false; break; }
    if (baseline) --baseline; else ++live.revision;
    journalBytes = ftell(f);
  }
  fclose(f);
  live.count = rows.size();
  if (!ok) { live = {}; rows.clear(); return fail("Interrupted session is damaged. Its journal was preserved."); }
  return true;
}

bool SessionStore::erase(const Text& id) {
  if (!available || !find(id) || id == live.id) return fail("Session is unavailable or currently in use.");
  if (remove((root + "/" + id + ".txt").c_str()) != 0) return fail("Could not delete the saved session.");
  history.erase(std::find_if(history.begin(), history.end(), [&](const Session& s) { return s.id == id; }));
  return true;
}

bool SessionStore::clearHistory() {
  if (!available || find(live.id)) return fail("End the current session before clearing history.");
  while (!history.empty()) { Text id = history.back().id; if (!erase(id)) return false; }
  return true;
}

bool SessionStore::evictOldest(const Text& protectedId) {
  auto it = std::find_if(history.rbegin(), history.rend(), [&](const Session& s) {
    return s.id != live.id && s.id != protectedId;
  });
  if (it == history.rend()) return fail("Storage full. The current session and cards are protected.", ENOSPC);
  Session oldest = *it;
  if (!erase(oldest.id)) return false;
  notice = "Removed oldest session: " + oldest.title + " (" + oldest.id + ")";
  if (onEviction) onEviction(oldest);
  return true;
}

bool SessionStore::room(size_t bytes, const Text& protectedId) {
  if (!available) return fail("Attendance storage is unavailable.");
  while (true) {
    int64_t free = freeBytes();
    if (free < 0) return fail("Cannot measure attendance storage.");
    if ((uint64_t)free >= bytes + reserveBytes) return true;
    if (!evictOldest(protectedId)) return false;
  }
}

bool SessionStore::snapshot(const Text& path, const Session& s, const std::vector<Row>& records) {
  Text h = header(s);
  size_t needed = h.size() + 10;
  if (h.size() + 9 > maxLine) return fail("Session title is too long.");
  for (const Row& r : records) {
    size_t n = rowData(r).size();
    if (n + 9 > maxLine) return fail("Attendance record is too large.");
    needed += n + 10;
  }
  Text temp = root + "/session.tmp";
  remove(temp.c_str()); // A previous interrupted publication may have left a staging file.
  if (!room(needed, s.id)) return false;
  while (true) {
    errno = 0;
    FILE* f = fopen(temp.c_str(), "wb");
    bool ok = f && writeFrame(f, h);
    for (const Row& row : records) {
      if (!ok) break;
      ok = writeFrame(f, rowData(row));
    }
    if (syncClose(f, ok) && publishFile(temp, path)) break;
    int reason = errno;
    remove(temp.c_str());
    if (reason != ENOSPC) return fail("Could not commit the session to flash.");
    if (!evictOldest(s.id)) return false;
  }
  if (path == root + journal) { journalBytes = needed; journalNeedsRepair = false; }
  error.clear();
  return true;
}

bool SessionStore::start(const Session& s) {
  if (!available) return fail("Attendance storage is unavailable.");
  if (hasDraft()) return fail("Continue or end the existing session first.");
  struct stat st;
  if (!validId(s.id) || stat((root + "/" + s.id + ".txt").c_str(), &st) == 0 || errno != ENOENT)
    return fail("Cannot allocate a new session ID.");
  if (!snapshot(root + journal, s, {})) return false;
  live = s; rows.clear(); return true;
}

bool SessionStore::resume(const Text& id, int64_t now) {
  if (hasDraft()) return fail("Continue or end the existing session first.");
  const Session* item = find(id);
  if (!item) return fail("Saved session not found.");
  Session s = *item;
  std::vector<Row> restored;
  if (!read(s, [&](const Row& r, unsigned) { restored.push_back(r); })) return false;
  // Legacy files contain display times only. Their ID encodes save time, not start time.
  if (s.legacy) { s.start = now; s.revision = 1; }
  s.legacy = false;
  if (!snapshot(root + journal, s, restored)) return false;
  live = s; rows.swap(restored); return true;
}

bool SessionStore::repairTail() {
  if (!journalNeedsRepair) return true;
  const Text path = root + journal;
  FILE* f = fopen(path.c_str(), "r+b");
  if (!f) return fail("Cannot repair the journal tail.");
  if (fseek(f, 0, SEEK_END) != 0 || ftell(f) < journalBytes) {
    fclose(f);
    return snapshot(path, live, rows);
  }
#ifdef _WIN32
  bool ok = _chsize(_fileno(f), journalBytes) == 0;
#else
  bool ok = ftruncate(fileno(f), journalBytes) == 0;
#endif
  if (!syncClose(f, ok)) {
    // VFS implementations without truncate can replace the journal with a verified snapshot.
    return snapshot(path, live, rows);
  }
  journalNeedsRepair = false;
  return true;
}

bool SessionStore::append(const Text& payload) {
  if (!available || !hasDraft()) return fail("No writable session.");
  if (payload.size() + 9 > maxLine) return fail("Attendance record is too large.");
  if (!repairTail() || !room(payload.size() + 10, live.id)) return false;
  while (true) {
    errno = 0;
    FILE* f = fopen((root + journal).c_str(), "r+b");
    bool ok = f && fseek(f, 0, SEEK_END) == 0 && ftell(f) == journalBytes && writeFrame(f, payload);
    if (syncClose(f, ok)) break;
    int reason = errno;
    journalNeedsRepair = true;
    if (reason != ENOSPC) return fail("Scan or session change could not be saved. Retry.");
    if (!evictOldest(live.id) || !repairTail()) return false;
  }
  journalBytes += payload.size() + 10;
  ++live.revision; error.clear();
  return true;
}

Tap SessionStore::tap(const Text& uid, const Text& name, const Text& studentId, const Text& displayTime, int64_t now) {
  if (!available || !hasDraft() || uid.empty()) { fail("No writable session or card UID."); return Tap::Failed; }
  auto found = std::find_if(rows.begin(), rows.end(), [&](const Row& r) { return r.uid == uid; });
  const bool inserting = found == rows.end();
  bool entrance = live.type == "Entrance";
  Row r;
  if (!inserting) {
    const Text& previous = entrance ? found->inTime : found->outTime;
    if (!previous.empty() && previous != "--") return Tap::Duplicate;
    r = *found;
  } else {
    r.uid = uid; r.name = name; r.studentId = studentId; r.inTime = "--"; r.outTime = "--";
  }
  bool late = entrance && live.grace && now > live.start + (int64_t)live.grace * 60;
  if (entrance) {
    r.inTime = displayTime; r.inTimestamp = now;
    r.status = late ? "Late" : (r.outTime == "--" ? "On Time" : "Completed");
  } else {
    r.outTime = displayTime; r.outTimestamp = now;
    if (r.status != "Late") r.status = r.inTime == "--" ? "Checked Out" : "Completed";
  }
  // Allocate room before the durable append, so a full heap cannot split flash and RAM state.
  if (inserting && rows.size() == rows.capacity()) {
    try { rows.reserve(rows.size() + std::min<size_t>(32, rows.size() + 1)); }
    catch (const std::bad_alloc&) { fail("Roster memory full.", ENOMEM); return Tap::Failed; }
  }
  if (!append(rowData(r))) return Tap::Failed;
  if (inserting) rows.push_back(std::move(r)); else *found = std::move(r);
  live.count = rows.size();
  return late ? Tap::Late : Tap::Recorded;
}

bool SessionStore::setMode(const Text& mode) {
  if (mode == live.type) return true;
  if ((mode != "Entrance" && mode != "Exit") || !append("M\t" + mode)) return false;
  live.type = mode; return true;
}

bool SessionStore::clearRows() {
  if (!append("C")) return false;
  rows.clear(); live.count = 0; return true;
}

bool SessionStore::save(const Text& date, const Text& time) {
  if (!available || !hasDraft()) return fail("No writable session.");
  if (saved()) {
    // End will remove the journal. Recheck the published copy before releasing it.
    Session published = *find(live.id);
    if (readArchive(published, {}) && !published.legacy && published.revision == live.revision &&
        published.count == rows.size()) {
      error.clear();
      return true;
    }
  }
  Session s = live; s.date = date; s.saveTime = time;
  if (!snapshot(root + "/" + s.id + ".txt", s, rows)) return false;
  index(s); live = s; return true;
}

bool SessionStore::finish(const Text& date, const Text& time) {
  if (!save(date, time)) return false;
  if (!available || !hasDraft() || remove((root + journal).c_str()) != 0)
    return fail("Could not close the session. Retry End.");
  live = {}; rows.clear(); error.clear(); return true;
}
} // namespace attendance
