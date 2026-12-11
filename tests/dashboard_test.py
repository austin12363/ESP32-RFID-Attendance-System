"""Exercise the shipped dashboard in headless Chrome using a simulated ESP32 API."""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "web_ui/index.html").read_text(encoding="utf-8")
SCRIPT = (ROOT / "web_ui/app.js").read_text(encoding="utf-8")
SKETCH = (ROOT / "ESP32_RFID_Attendance/ESP32_RFID_Attendance.ino").read_text(encoding="utf-8")
assert HTML == SKETCH.split('R"rawliteral(', 1)[1].split(')rawliteral";', 1)[0]
assert SCRIPT.strip() == HTML.split("<script>", 1)[1].split("</script>", 1)[0].strip()

MOCK = """
window.fixture = {
  time_set: true, current_time: '2026-11-20 05:20:34 PM', storage_ready: true,
  session_id: 'sess_1000_42', session_title: 'Class "A"', session_revision: 1,
  session_type: 'Entrance', session_active: false, recovery_available: true,
  session_saved: false, attendance_count: 1, last_scan: {timestamp: 0}
};
const alerts = [];
window.alert = message => alerts.push(message);
window.confirm = () => true;
let stopFails = true;
const session = {id:'sess_900_1', title:'Morning Attendance', date:'2026-11-20', save_time:'17:20:34', type:'Entrance', attendee_count:1};
const rows = [{uid: 'AA', name: 'Cruz, "M."', student_id:'01', time_in:'08:00 AM', time_out:'--', status:'On Time'}];
window.fetch = async (url, options = {}) => {
  const state = window.fixture;
  let data = {}, code = 200;
  if (url.startsWith('/api/status')) data = {...state};
  else if (url === '/api/attendance') data = rows;
  else if (url === '/api/history') data = [session];
  else if (url.startsWith('/api/history/session?')) data = {...session, records:rows};
  else if (url === '/api/cards') data = [];
  else if (url === '/api/session/recover' && options.body.get('id') === state.session_id) {
    state.recovery_available = false; state.session_active = true; data.success = true;
  } else if (url === '/api/session/stop') {
    if (stopFails || options.body.get('session_id') !== state.session_id) {
      code = 507; data = {success: false, message: 'Flash full'};
    } else { state.session_active = false; state.session_id = ''; data.success = true; }
  } else if (url === '/api/session/save' && options.body.get('session_id') === state.session_id) {
    state.session_saved = true; data = {success:true, message:'Saved'};
  }
  return new Response(JSON.stringify(data), {status:code});
};
"""
CHECKS = """
window.addEventListener('DOMContentLoaded', async () => {
  const assert = (ok, text) => { if (!ok) throw new Error(text); };
  const el = id => document.getElementById(id);
  try {
    await window.pollStatus();
    assert(el('entranceDate').textContent === 'Nov 20, 2026' && el('entranceClock').textContent === '05:20PM', 'Landing date and time');
    assert(window.formatClock('2024-02-29 00:01:00') === 'Feb 29, 2024 · 12:01AM', 'Leap day and midnight');
    assert(window.formatClock('Nov 20, 2026 12:05 pm') === 'Nov 20, 2026 · 12:05PM', 'Formatted legacy date and noon');
    assert(window.formatClock('2026-11-20') === 'Nov 20, 2026' && window.formatTime12h('--') === '—', 'Date only and missing time');
    assert(window.formatTime12h('2026-11-20T05:20:45') === '05:20AM', 'Legacy ISO date-time');
    assert(!el('recoverSession').hidden && el('newSessionNext').disabled, 'Protect interrupted work');
    assert(el('recoverSession').textContent.includes('Class "A"'), 'Identify interrupted session');
    await window.continueInterruptedSession();
    assert(el('consoleScreen').style.display === 'flex', 'Recover into console');
    assert(el('attendanceTableBody').textContent.includes('Cruz, "M."'), 'Show recovered attendee');
    assert(el('attendanceTableBody').textContent.includes('08:00AM'), 'Roster time');
    assert(el('headerDate').textContent === 'Nov 20, 2026' && el('headerClock').textContent === '05:20PM', 'Console date and time');
    const bounds = node => node.getBoundingClientRect();
    const barcode = bounds(document.querySelector('.rfid-panel'));
    const log = bounds(document.querySelector('.log-panel'));
    const viewport = el('consoleScreen').clientWidth;
    const phone = viewport <= 840;
    assert(phone ? barcode.bottom <= log.top : barcode.right <= log.left, 'Responsive panel arrangement');
    const controls = bounds(document.querySelector('.console-actions'));
    assert(controls.left >= 0 && controls.right <= viewport && bounds(el('headerClock')).width > 0, 'Clock and controls fit');
    const roster = document.querySelector('.table-wrapper');
    if (viewport <= 480) assert(roster.scrollWidth <= roster.clientWidth + 1, 'No horizontal roster scrolling on small phones');
    window.openTimeModal();
    assert(el('timeModal').classList.contains('active') && el('timeModalClock').textContent === 'Nov 20, 2026 · 05:20PM', 'Clock editor format');
    window.closeTimeModal();
    window.openHistoryModal();
    await window.loadSessionHistory();
    await window.viewSessionDetail(session.id);
    assert(el('historyDetailMeta').textContent.includes('Nov 20, 2026') && el('historyDetailMeta').textContent.includes('05:20PM'), 'Archive date and save time');
    window.closeSettingsModal();
    await window.saveActiveSession();
    assert(el('btnSessionLifecycle').textContent.includes('End'), 'Committed state comes from board');
    fixture.session_saved = false; fixture.session_revision++; rows[0].time_out = '09:00 AM';
    await window.pollStatus();
    assert(el('btnSessionLifecycle').textContent.includes('Save'), 'Later tap invalidates Save on every client');
    assert(el('attendanceTableBody').textContent.includes('09:00'), 'Same-count exit updates roster');
    await window.stopSession();
    assert(alerts.some(x => x.includes('Flash full')) && fixture.session_active, 'Failed End keeps session open');
    window.handleNewScan({type:'StorageError', name:'Cruz', uid:'AA', message:'Please retry', time:'09:02 AM'});
    assert(el('resultStatusBadge').textContent === 'SAVE FAILED', 'Distinguish failed write from success');
    stopFails = false;
    await window.stopSession();
    await window.pollStatus();
    assert(el('consoleScreen').style.display === 'none' && el('recoverSession').hidden, 'Successful End');
    fixture.storage_ready = false; fixture.storage_error = 'Cannot mount storage.';
    await window.pollStatus();
    assert(el('newSessionNext').disabled && el('entranceStorageMessage').textContent.includes('Cannot mount'), 'Report unavailable storage');
    parent.document.documentElement.dataset.testResult = 'passed';
  } catch (e) { parent.document.documentElement.dataset.testResult = 'failed ' + e.message; }
});
"""

def run():
    candidates = [os.environ.get("CHROME_BIN"), shutil.which("chromium"), shutil.which("google-chrome"),
                  str(Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe")]
    browser = next((c for c in candidates if c and Path(c).is_file()), None)
    if not browser:
        raise SystemExit("Set CHROME_BIN to Chrome or Chromium.")
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        page = root / "fixture.html"
        page.write_text(HTML.replace("<script>", "<script>" + MOCK + "</script><script>", 1)
                        .replace("</body>", "<script>" + CHECKS + "</script></body>"), encoding="utf-8")
        wrapper = root / "viewport.html"
        for width, height in [(320, 568), (390, 844), (740, 390), (1440, 900)]:
            wrapper.write_text(
                f'<!doctype html><iframe src="fixture.html" style="width:{width}px;height:{height}px;border:0"></iframe>',
                encoding="utf-8",
            )
            result = subprocess.run([browser, "--headless", "--disable-gpu", "--disable-background-networking",
                                     "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files",
                                     f"--user-data-dir={root / 'profile'}", "--virtual-time-budget=4500",
                                     "--dump-dom", wrapper.as_uri()], capture_output=True, timeout=60)
            dom = result.stdout.decode("utf-8", errors="replace")
            marker = dom.find("data-test-result=")
            detail = dom[marker:marker+160] if marker >= 0 else result.stderr[-300:]
            assert result.returncode == 0 and 'data-test-result="passed"' in dom, f"{width}×{height}: {detail}"
    print("Passed recovery and date/time rendering at 320×568, 390×844, 740×390 and 1440×900.")


if __name__ == "__main__":
    run()
