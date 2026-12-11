window.escapeHtml = function(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

window.saveCurrentSession = function() { if (window.saveActiveSession) window.saveActiveSession(); };
window.startSingleCardRegistration = function() { if (window.startRegistration) window.startRegistration(); };
window.cancelSingleRegistration = function() { if (window.cancelRegistration) window.cancelRegistration(); };
window.updateRegNamePreview = function() {
  const name = document.getElementById('regOwnerName')?.value.trim() || '';
  const lcdEl = document.getElementById('regLcdPreview');
  if (lcdEl) {
    if (!name) {
      lcdEl.innerText = '--';
    } else {
      let commaIdx = name.indexOf(',');
      if (commaIdx !== -1) {
        let surname = name.substring(0, commaIdx).trim();
        let rest = name.substring(commaIdx + 1).trim();
        let initial = rest.length > 0 ? rest.charAt(0).toUpperCase() : '';
        lcdEl.innerText = initial ? `${surname.toUpperCase()}, ${initial}.` : surname.toUpperCase();
      } else {
        let parts = name.split(/\s+/).filter(Boolean);
        if (parts.length === 1) {
          lcdEl.innerText = parts[0].toUpperCase().substring(0, 16);
        } else {
          let first = parts[0];
          let last = parts[parts.length - 1];
          lcdEl.innerText = `${last.toUpperCase()}, ${first.charAt(0).toUpperCase()}.`.substring(0, 16);
        }
      }
    }
  }
};

window.clearRegistrationFields = function() {
  const n = document.getElementById('regOwnerName');
  const i = document.getElementById('regOwnerId');
  if (n) n.value = '';
  if (i) i.value = '';
  window.updateRegNamePreview();
  const s = document.getElementById('regStatusCard');
  if (s) s.style.display = 'none';
};
window.finishBatchRegistration = function() { window.switchNotionTab('notion-cards'); };
window.executeDirectCardsImport = function() { if (window.submitImportCards) window.submitImportCards(); };
window.loadImportIntoBatchQueue = function() { if (window.sendImportToBatch) window.sendImportToBatch(); };
window.triggerDeviceReset = async function() {
  const confirmed = confirm(
    "⚠️ WARNING: DEVICE RESET\n\n" +
    "This will permanently erase:\n" +
    "• All registered RFID cards\n" +
    "• All saved attendance sessions\n" +
    "• All custom system settings & preferences\n\n" +
    "The ESP32 will restore factory defaults and reboot.\n\n" +
    "Are you sure you want to proceed?"
  );
  if (!confirmed) return;

  const phrase = prompt("Type RESET in all capital letters to confirm:");
  if (phrase !== "RESET") {
    alert("Device reset cancelled.");
    return;
  }

  try {
    const res = await fetch('/api/system/reset', { method: 'POST' });
    const data = await res.json();
    alert(data.message || 'Device reset complete. System is rebooting...');
    setTimeout(() => { window.location.reload(); }, 4000);
  } catch(e) {
    alert('Device reset initiated. Restarting...');
    setTimeout(() => { window.location.reload(); }, 4000);
  }
};
window.triggerFactoryReset = window.triggerDeviceReset;

function initAllTouchScrolls() {
}

let audioCtx = null;
window.getAudioContext = function() {
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch(e) {}
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
};

['click', 'touchstart', 'keydown'].forEach(evt => {
  document.addEventListener(evt, () => window.getAudioContext(), { once: true, passive: true });
});

window.playAudioTone = function(type) {
  try {
    const ctx = window.getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const t = ctx.currentTime;
    if (type === 'success') {
      osc.frequency.setValueAtTime(587.33, t);
      osc.frequency.setValueAtTime(880, t + 0.1);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.35);
    } else if (type === 'duplicate') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(392, t);
      osc.frequency.setValueAtTime(329.63, t + 0.12);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.start(t);
      osc.stop(t + 0.3);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(261.63, t);
      gain.gain.setValueAtTime(0.15, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  } catch(e) {}
};

let selectedDirection = 'Entrance';
let lastScanTimestamp = 0;
let isFirstPoll = true;
let isPollingReg = false;
let regPollInterval = null;
let allAttendeesData = [];
let allCardsData = [];
let firstBootModalShown = false;
let manualTimeSetByUser = false;
let scanDisplayTimeout = null;

window.initTheme = function() {
  const saved = localStorage.getItem('theme');
  const isDark = saved ? saved === 'dark' : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  window.setTheme(isDark ? 'dark' : 'light');
};

window.setTheme = function(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('theme', theme);
  const isDark = theme === 'dark';
  document.querySelectorAll('.theme-sun').forEach(el => el.style.display = isDark ? 'inline-block' : 'none');
  document.querySelectorAll('.theme-moon').forEach(el => el.style.display = isDark ? 'none' : 'inline-block');
};

window.toggleTheme = function() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  window.setTheme(current === 'dark' ? 'light' : 'dark');
};

window.goToEntranceStep = function(stepNum) {
  if (stepNum === 2) {
    const titleVal = document.getElementById('sessionTitleInput').value.trim() || 'General Session';
    const rawGrace = document.getElementById('sessionGraceInput')?.value || '';
    const graceVal = (rawGrace !== '' && !isNaN(parseInt(rawGrace, 10))) ? Math.max(0, parseInt(rawGrace, 10)) : 0;
    document.getElementById('step2TitlePreview').innerText = titleVal;
    const gracePrev = document.getElementById('step2GracePreview');
    if (gracePrev) {
      if (graceVal > 0) {
        gracePrev.innerText = graceVal + 'm grace';
        gracePrev.className = 'badge badge-in';
        gracePrev.style.display = 'inline-block';
      } else {
        gracePrev.style.display = 'none';
      }
    }
    document.getElementById('entranceStep1').classList.remove('active');
    document.getElementById('entranceStep2').classList.add('active');
  } else {
    document.getElementById('entranceStep2').classList.remove('active');
    document.getElementById('entranceStep1').classList.add('active');
  }
};

window.setGracePreset = function(mins) {
  const el = document.getElementById('sessionGraceInput');
  if (el) {
    el.value = (mins && mins > 0) ? mins : '';
    window.updateGraceBadge(el.value);
  }
};

window.updateGraceBadge = function(mins) {
  const badge = document.getElementById('gracePeriodStatusBadge');
  if (!badge) return;
  const raw = String(mins || '').trim();
  const m = parseInt(raw, 10);
  if (!isNaN(m) && m > 0) {
    badge.innerText = m + 'm grace';
    badge.className = 'badge badge-in';
    badge.style.opacity = '1';
  } else {
    badge.innerText = 'Optional (No late rule)';
    badge.className = 'badge';
    badge.style.opacity = '0.65';
  }
};

window.selectEntranceDirection = function(dir) {
  selectedDirection = dir;
  document.getElementById('dirCardEntrance').classList.toggle('selected', dir === 'Entrance');
  document.getElementById('dirCardExit').classList.toggle('selected', dir === 'Exit');
};

window.startSession = async function() {
  const title = document.getElementById('sessionTitleInput').value.trim() || 'General Session';
  const rawGrace = document.getElementById('sessionGraceInput')?.value || '';
  const graceVal = (rawGrace !== '' && !isNaN(parseInt(rawGrace, 10))) ? Math.max(0, parseInt(rawGrace, 10)) : 0;
  const formData = new URLSearchParams();
  formData.append('type', selectedDirection);
  formData.append('title', title);
  formData.append('grace_minutes', graceVal);

  try {
    const res = await fetch('/api/session/start', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.success) {
      activeSessionId = data.id;
      await window.pollStatus();
    } else {
      alert('Notice: ' + data.message);
    }
  } catch(e) {
    alert('Network error: ' + e);
  }
};

window.stopSession = async function() {
  if (!confirm('End the current attendance session?')) return;
  try {
    const res = await fetch('/api/session/stop', { method: 'POST', body: new URLSearchParams({session_id: activeSessionId}) });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Could not end session.');
    if (scanDisplayTimeout) {
      clearTimeout(scanDisplayTimeout);
      scanDisplayTimeout = null;
    }
    window.setSessionSavedState(false);
    window.showIdleTapPrompt();
    window.goToEntranceStep(1);
    window.pollStatus();
  } catch(e) {
    alert('Network error: ' + e);
  }
};

window.setSessionMode = async function(targetMode) {
  try {
    const formData = new URLSearchParams({mode: targetMode, session_id: activeSessionId});

    const res = await fetch('/api/session/set_mode', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Could not switch mode.');
    await window.pollStatus();
  } catch(e) {
    alert('Mode switch failed: ' + e.message);
  }
};

window.toggleSessionMode = async function() {
  const currentChip = document.getElementById('activeModeChip');
  const target = (currentChip && currentChip.innerText === 'Exit') ? 'Entrance' : 'Exit';
  await window.setSessionMode(target);
};

window.clearAttendanceLog = async function() {
  if (!confirm('Reset current attendance log?\n\nThis will clear all recorded attendees from the active session.')) return;
  try {
    const res = await fetch('/api/session/clear', { method: 'POST', body: new URLSearchParams({session_id: activeSessionId}) });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Could not clear roster.');
    allAttendeesData = [];
    const searchInput = document.getElementById('attendanceSearch');
    if (searchInput) searchInput.value = '';
    window.renderAttendanceTable([]);
    window.updateAttendanceStats([]);
    window.setSessionSavedState(false);
    await window.loadAttendanceLog();
    await window.pollStatus();
  } catch(e) {
    alert('Network error: ' + e);
  }
};

const displayMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isoDatePrefix = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T\s])/;
const displayDatePrefix = /^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})(?=$|\s)/;

function dateParts(value) {
  const text = String(value || '').trim();
  const iso = text.match(isoDatePrefix);
  const display = iso ? null : text.match(displayDatePrefix);
  if (!iso && !display) return null;
  const year = Number(iso ? iso[1] : display[3]);
  const month = iso ? Number(iso[2]) : displayMonths.findIndex(name => name.toLowerCase() === display[1].toLowerCase()) + 1;
  const day = Number(iso ? iso[3] : display[2]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!year || day < 1 || day > (monthDays[month - 1] || 0)) return null;
  const time = text.slice((iso || display)[0].length).replace(/^T/, '').trim();
  return {date: displayMonths[month - 1] + ' ' + day + ', ' + year, time};
}

window.formatDate = function(value) {
  return dateParts(value)?.date || (value === 'Undated' ? 'Undated' : '—');
};

window.formatTime12h = function(value) {
  const raw = dateParts(value)?.time ?? String(value || '').trim();
  const match = raw.match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?$/i);
  if (!match) return '—';
  const hour = Number(match[1]);
  const period = match[3]?.toUpperCase();
  if (period ? hour < 1 || hour > 12 : hour > 23) return '—';
  return String(hour % 12 || 12).padStart(2, '0') + ':' + match[2] + (period || (hour < 12 ? 'AM' : 'PM'));
};

window.formatClock = function(value) {
  const {date, time} = dateParts(value) || {};
  if (date && !time) return date;
  const clock = window.formatTime12h(time || value);
  return date && clock !== '—' ? date + ' · ' + clock : clock;
};

function showDeviceClock(value) {
  const date = window.formatDate(value);
  const time = window.formatTime12h(value);
  for (const [id, content] of [
    ['headerDate', date], ['headerClock', time],
    ['entranceDate', date], ['entranceClock', time],
    ['notionClockDisplay', window.formatClock(value)],
    ['timeModalClock', window.formatClock(value)]
  ]) {
    const element = document.getElementById(id);
    if (element && element.textContent !== content) element.textContent = content;
  }
}

window.sendTimeSync = async function(epochSec, tzOffsetMin) {
  const formData = new URLSearchParams();
  formData.append('epoch', epochSec);
  formData.append('tz_offset', tzOffsetMin);
  const url = '/api/time?epoch=' + encodeURIComponent(epochSec) + '&tz_offset=' + encodeURIComponent(tzOffsetMin);
  const res = await fetch(url, { method: 'POST', body: formData });
  return await res.json();
};

let isAutoSyncingTime = false;
window.autoSyncTime = async function() {
  if (isAutoSyncingTime) return;
  isAutoSyncingTime = true;
  const now = new Date();
  const epoch = Math.floor(now.getTime() / 1000);
  const tzOffset = now.getTimezoneOffset();
  try {
    const data = await window.sendTimeSync(epoch, tzOffset);
    if (data.success) {
      manualTimeSetByUser = true;
      showDeviceClock(data.time);
      console.log('[TIME] Auto-synced with browser time:', data.time);
    }
  } catch(e) {
    console.error('[TIME] Auto-sync error:', e);
  } finally {
    isAutoSyncingTime = false;
  }
};

window.syncBrowserTime = async function() {
  const now = new Date();
  const epoch = Math.floor(now.getTime() / 1000);
  const tzOffset = now.getTimezoneOffset();
  try {
    const data = await window.sendTimeSync(epoch, tzOffset);
    if (data.success) {
      manualTimeSetByUser = true;
      window.pollStatus();
      alert('Clock synchronized: ' + window.formatClock(data.time));
    } else {
      alert('Sync failed: ' + data.message);
    }
  } catch(e) {
    alert('Network error: ' + e);
  }
};

window.syncBrowserTimeFromModal = async function() {
  const now = new Date();
  const epoch = Math.floor(now.getTime() / 1000);
  const tzOffset = now.getTimezoneOffset();
  try {
    const data = await window.sendTimeSync(epoch, tzOffset);
    if (data.success) {
      manualTimeSetByUser = true;
      const fb = document.getElementById('firstBootTimeFeedback');
      fb.style.display = 'block';
      fb.innerHTML = '&#10003; Clock synchronized: <b>' + data.time + '</b>';
      window.pollStatus();
    }
  } catch(e) {
    alert('Error syncing time: ' + e);
  }
};

window.applyFirstBootManualTime = async function() {
  const val = document.getElementById('firstBootDateTime').value;
  if (!val) { alert('Please pick date and time'); return; }
  const d = new Date(val);
  const epoch = Math.floor(d.getTime() / 1000);
  const tzOffset = d.getTimezoneOffset();
  try {
    const data = await window.sendTimeSync(epoch, tzOffset);
    if (data.success) {
      manualTimeSetByUser = true;
      const fb = document.getElementById('firstBootTimeFeedback');
      fb.style.display = 'block';
      fb.innerHTML = '&#10003; Clock set: <b>' + data.time + '</b>';
      window.pollStatus();
    }
  } catch(e) {
    alert('Error: ' + e);
  }
};

window.dismissFirstBootModal = function() {
  document.getElementById('firstBootModal').classList.remove('active');
  window.notifyModalState();
};

window.openTimeModal = function() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('modalDateTimeInput').value = now.toISOString().slice(0, 16);
  document.getElementById('timeModal').classList.add('active');
  window.notifyModalState();
};

window.closeTimeModal = function() {
  document.getElementById('timeModal').classList.remove('active');
  window.notifyModalState();
};

window.applyModalManualTime = async function() {
  const val = document.getElementById('modalDateTimeInput').value;
  if (!val) { alert('Please select date and time'); return; }
  const d = new Date(val);
  const epoch = Math.floor(d.getTime() / 1000);
  const tzOffset = d.getTimezoneOffset();
  try {
    const data = await window.sendTimeSync(epoch, tzOffset);
    if (data.success) {
      manualTimeSetByUser = true;
      window.closeTimeModal();
      window.pollStatus();
      alert('Clock set: ' + window.formatClock(data.time));
    } else {
      alert('Error: ' + data.message);
    }
  } catch(e) {
    alert('Error: ' + e);
  }
};

window.notifyModalState = function() {
  const isSettings = document.getElementById('settingsModal')?.classList.contains('active');
  const isTime = document.getElementById('timeModal')?.classList.contains('active');
  const isFirstBoot = document.getElementById('firstBootModal')?.classList.contains('active');
  const isHistory = document.getElementById('historyModal')?.classList.contains('active');
  const activePane = document.querySelector('.notion-pane.active')?.id || '';
  const anyModalOpen = Boolean(isSettings || isTime || isFirstBoot || isHistory);
  let url = '/api/settings/state?open=' + (anyModalOpen ? '1' : '0');
  if (isSettings && activePane) {
    url += '&tab=' + encodeURIComponent(activePane);
  }
  fetch(url, { method: 'POST' }).catch(()=>{});
};


let allHistoryData = [];
let currentDetailSession = null;
let currentDetailAttendees = [];

let isHistoryLoading = false;
window.loadSessionHistory = async function() {
  if (isHistoryLoading) return;
  isHistoryLoading = true;
  const container = document.getElementById('historyListContainer');
  const tbody = document.getElementById('historyTableBody');
  try {
    const res = await fetch('/api/history');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    allHistoryData = Array.isArray(data) ? data : [];
    const len = allHistoryData.length;
    const badge = document.getElementById('notionHistoryBadge');
    if (badge) badge.innerText = len;
    const totalEl = document.getElementById('notionHistoryTotalText');
    if (totalEl) totalEl.innerText = `${len} sessions`;
    const searchEl = document.getElementById('historySearchInput');
    const q = searchEl ? searchEl.value.trim() : '';
    if (q) window.filterHistoryList();
    else window.renderHistoryList(allHistoryData);
  } catch(e) {
    console.error('History load error:', e);
    if (container) {
      container.innerHTML = `<div class="empty-state" style="text-align: center; padding: 24px; color: var(--md-sys-color-error);">
        Unable to load sessions. <button class="btn btn-outlined btn-sm" style="margin-top: 8px;" onclick="loadSessionHistory()">Retry</button>
      </div>`;
    }
  } finally {
    isHistoryLoading = false;
  }
};

window.renderHistoryList = function(sessions) {
  const container = document.getElementById('historyListContainer');
  const tbody = document.getElementById('historyTableBody');
  if (!sessions || sessions.length === 0) {
    if (container) {
      container.innerHTML = '<div class="empty-state" style="text-align: center; padding: 32px 16px; color: var(--md-sys-color-on-surface-variant); font-size: 0.875rem;">No saved sessions found.</div>';
    }
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--md-sys-color-on-surface-variant); padding: 28px;">No saved sessions in history.</td></tr>';
    }
    return;
  }
  let cardHtml = '';
  let tableHtml = '';
  sessions.forEach((s, idx) => {
    const modeBadge = s.type === 'Exit' ? '<span class="badge badge-out">Exit</span>' : '<span class="badge badge-in">Entrance</span>';
    const safeTitle = (s.title || 'session').trim().replace(/[/\\:*?"<>|\s,;]+/g, '_').replace(/^_+|_+$/g, '') || 'session';
    const count = s.attendee_count !== undefined ? s.attendee_count : 0;

    cardHtml += `<div class="session-history-card">
      <div class="session-card-header">
        <strong class="session-card-title">${window.escapeHtml(s.title || 'Session')}</strong>
        <div class="session-card-badges">
          ${modeBadge}
          <span class="badge badge-done">${count} Attendees</span>
        </div>
      </div>
      <div class="session-card-footer">
        <span class="mono-txt session-card-time">${window.formatDate(s.date)} &bull; ${window.formatTime12h(s.save_time)}</span>
        <div class="session-card-btn-group">
          <button class="btn btn-primary btn-sm card-btn" onclick="resumeSessionFromList('${window.escapeHtml(s.id)}')" title="Continue Session">
            <svg class="icon-sm" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
            <span class="btn-text">Continue</span>
          </button>
          <button class="btn btn-tonal btn-sm card-btn" onclick="viewSessionDetail('${window.escapeHtml(s.id)}')" title="View Attendees">
            <svg class="icon-sm" viewBox="0 0 24 24"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>
            <span class="btn-text">View</span>
          </button>
          <a href="/api/history/export.csv?id=${encodeURIComponent(s.id)}" download="${window.escapeHtml(safeTitle)}.csv" class="btn btn-outlined btn-sm card-btn" title="Export CSV">
            <svg class="icon-sm" viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
            <span class="btn-text">CSV</span>
          </a>
          <button class="icon-btn card-btn-delete" onclick="deleteHistorySession('${window.escapeHtml(s.id)}')" title="Delete Session" style="color: var(--md-sys-color-error);">
            <svg class="icon-sm" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
          </button>
        </div>
      </div>
    </div>`;

    tableHtml += `<tr>
      <td>${idx + 1}</td>
      <td><strong>${window.escapeHtml(s.title || 'Session')}</strong></td>
      <td>${modeBadge}</td>
      <td class="mono-txt" style="font-size: 0.8125rem;">${window.formatDate(s.date)} ${window.formatTime12h(s.save_time)}</td>
      <td><span class="badge badge-done">${count} Attendees</span></td>
      <td style="text-align: center; white-space: nowrap;">
        <div style="display: inline-flex; gap: 6px; flex-wrap: nowrap; align-items: center; justify-content: center; white-space: nowrap;">
          <button class="btn btn-primary btn-sm" onclick="resumeSessionFromList('${window.escapeHtml(s.id)}')" title="Continue Session">Continue</button>
          <button class="btn btn-tonal btn-sm" onclick="viewSessionDetail('${window.escapeHtml(s.id)}')" title="View Attendees">View</button>
          <a href="/api/history/export.csv?id=${encodeURIComponent(s.id)}" download="${window.escapeHtml(safeTitle)}.csv" class="btn btn-outlined btn-sm" title="Export CSV">CSV</a>
          <button class="icon-btn" onclick="deleteHistorySession('${window.escapeHtml(s.id)}')" title="Delete Session" style="color: var(--md-sys-color-error); width: 28px; height: 28px; border-radius: 6px;">
            <svg class="icon-sm" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  });

  if (container) container.innerHTML = cardHtml;
  if (tbody) tbody.innerHTML = tableHtml;
};

window.filterHistoryList = function() {
  const searchEl = document.getElementById('historySearchInput');
  const q = searchEl ? searchEl.value.toLowerCase().trim() : '';
  if (!q) { window.renderHistoryList(allHistoryData); return; }
  const filtered = allHistoryData.filter(s => 
    (s.title && String(s.title).toLowerCase().includes(q)) || 
    (s.date && (String(s.date).toLowerCase().includes(q) || window.formatDate(s.date).toLowerCase().includes(q))) || 
    (s.type && String(s.type).toLowerCase().includes(q))
  );
  window.renderHistoryList(filtered);
};

window.viewSessionDetail = async function(id) {
  try {
    const searchEl = document.getElementById('historyDetailSearch');
    if (searchEl) searchEl.value = '';
    const res = await fetch('/api/history/session?id=' + encodeURIComponent(id));
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Could not read the archive.');
    if (!data || !data.id) { alert('Session not found'); return; }
    currentDetailSession = data;
    currentDetailAttendees = data.records || [];

    document.getElementById('historyListView').style.display = 'none';
    document.getElementById('historyDetailView').style.display = 'flex';
    const dlgTitle = document.getElementById('notionPaneTitle');
    if (dlgTitle) dlgTitle.innerText = data.title;
    document.getElementById('historyDetailTitle').innerText = data.title;
    document.getElementById('historyDetailMeta').innerText = `Date: ${window.formatDate(data.date)} • Saved: ${window.formatTime12h(data.save_time)} • Mode: ${data.type}`;
    document.getElementById('historyDetailCountBadge').innerText = `${currentDetailAttendees.length} Attendees`;
    document.getElementById('historyExportCsvBtn').href = `/api/history/export.csv?id=${encodeURIComponent(id)}`;
    const safeDetailTitle = (data.title || 'session').trim().replace(/[/\\:*?"<>|\s,;]+/g, '_').replace(/^_+|_+$/g, '') || 'session';
    document.getElementById('historyExportCsvBtn').setAttribute('download', safeDetailTitle + '.csv');

    window.renderHistoryDetailTable(currentDetailAttendees);
  } catch(e) {
    alert('Error loading session details: ' + (e.message || e));
  }
};

window.backToHistoryList = function() {
  const detail = document.getElementById('historyDetailView');
  const list = document.getElementById('historyListView');
  if (detail) detail.style.display = 'none';
  if (list) list.style.display = 'flex';
  const dlgTitle = document.getElementById('notionPaneTitle');
  if (dlgTitle) dlgTitle.innerText = 'Session History';
  currentDetailSession = null;
};

window.writeClipboardTable = async function(tsv, html, btnId) {
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      const textBlob = new Blob([tsv], { type: 'text/plain' });
      const htmlBlob = new Blob([html], { type: 'text/html' });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': textBlob,
          'text/html': htmlBlob
        })
      ]);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(tsv);
    } else {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }

    const btn = document.getElementById(btnId);
    if (btn) {
      const origHtml = btn.innerHTML;
      const textSpan = btn.querySelector('.log-btn-text');
      if (textSpan) {
        textSpan.innerText = 'Copied!';
      } else {
        btn.innerHTML = '<svg class="icon-sm" viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
      }
      btn.style.color = 'var(--md-sys-color-success)';
      btn.style.borderColor = 'var(--md-sys-color-success)';
      setTimeout(() => {
        btn.innerHTML = origHtml;
        btn.style.color = '';
        btn.style.borderColor = '';
      }, 1800);
    } else {
      alert('Table copied to clipboard! Ready to paste into Google Sheets or Excel.');
    }
  } catch(e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      alert('Table copied to clipboard! Ready to paste into Google Sheets.');
    } catch(err) {
      alert('Could not copy table: ' + e);
    }
  }
};

window.copySessionTable = async function() {
  const records = allAttendeesData || [];
  if (!records || records.length === 0) {
    alert('No attendance records to copy in current session.');
    return;
  }

  let tsv = '#\tAttendee Name\tID Number\tTime IN\tTime OUT\tStatus\n';
  let html = '<table><thead><tr><th>#</th><th>Attendee Name</th><th>ID Number</th><th>Time IN</th><th>Time OUT</th><th>Status</th></tr></thead><tbody>';

  records.forEach((r, idx) => {
    const hasIn = r.time_in && r.time_in !== '--' && r.time_in !== '';
    const hasOut = r.time_out && r.time_out !== '--' && r.time_out !== '';
    let status = 'Present';
    if (hasIn && hasOut) status = 'Completed';
    else if (hasIn) status = 'In';
    else if (hasOut) status = 'Out';

    const num = idx + 1;
    const name = r.name || 'Unknown';
    const id = r.student_id || '';
    const inTime = window.formatTime12h(r.time_in);
    const outTime = window.formatTime12h(r.time_out);

    tsv += `${num}\t${name}\t${id}\t${inTime}\t${outTime}\t${status}\n`;
    html += `<tr><td>${num}</td><td>${window.escapeHtml(name)}</td><td>${window.escapeHtml(id)}</td><td>${inTime}</td><td>${outTime}</td><td>${status}</td></tr>`;
  });
  html += '</tbody></table>';

  await window.writeClipboardTable(tsv, html, 'copyTableBtn');
};

window.copyHistoryDetailTable = async function() {
  const records = currentDetailAttendees || [];
  if (!records || records.length === 0) {
    alert('No records to copy in this session.');
    return;
  }

  let tsv = '#\tAttendee Name\tID Number\tTime IN\tTime OUT\tStatus\n';
  let html = '<table><thead><tr><th>#</th><th>Attendee Name</th><th>ID Number</th><th>Time IN</th><th>Time OUT</th><th>Status</th></tr></thead><tbody>';

  records.forEach((r, idx) => {
    const num = idx + 1;
    const name = r.name || 'Unknown';
    const id = r.student_id || r.id || '';
    const inTime = window.formatTime12h(r.time_in || r.in_time);
    const outTime = window.formatTime12h(r.time_out || r.out_time);
    const status = r.status || 'Present';

    tsv += `${num}\t${name}\t${id}\t${inTime}\t${outTime}\t${status}\n`;
    html += `<tr><td>${num}</td><td>${window.escapeHtml(name)}</td><td>${window.escapeHtml(id)}</td><td>${inTime}</td><td>${outTime}</td><td>${status}</td></tr>`;
  });
  html += '</tbody></table>';

  await window.writeClipboardTable(tsv, html, 'historyCopyTableBtn');
};

window.resumeSessionFromList = async function(id) {
  const sess = (allHistoryData || []).find(s => s.id === id);
  const title = sess ? sess.title : 'Selected Session';
  const count = sess ? (sess.attendee_count || 0) : 0;
  if (!confirm(`Continue saved session "${title}"?\n\nThis will restore its ${count} attendee records into the active scanner session so you can continue scanning.`)) {
    return;
  }
  try {
    const res = await fetch('/api/history/resume?id=' + encodeURIComponent(id), { method: 'POST' });

    const data = await res.json();
    if (!data.success) {
      alert('Error continuing session: ' + (data.message || 'Unknown error'));
      return;
    }

    // Close settings dialog & history
    window.closeSettingsModal();
    window.closeHistoryModal();



    // Synchronize full state from backend
    await window.loadAttendanceLog();
    await window.pollStatus();
  } catch(e) {
    alert('Network error: ' + (e.message || e));
  }
};

window.resumeCurrentDetailSession = async function() {
  if (!currentDetailSession) return;
  await window.resumeSessionFromList(currentDetailSession.id);
};

window.renderHistoryDetailTable = function(records) {
  const listEl = document.getElementById('historyDetailListContainer');
  const tbody = document.getElementById('historyDetailTableBody');
  if (!records || records.length === 0) {
    if (listEl) listEl.innerHTML = '<div class="empty-state" style="text-align: center; padding: 24px; color: var(--md-sys-color-on-surface-variant);">No attendees recorded in this session.</div>';
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--md-sys-color-on-surface-variant); padding: 24px;">No attendees recorded in this session.</td></tr>';
    return;
  }
  let cardHtml = '';
  let tableHtml = '';
  records.forEach((r, idx) => {
    const sId = r.student_id ? window.escapeHtml(r.student_id) : '';
    const idBadge = sId ? `<span class="badge badge-in">${sId}</span>` : '';
    const safeName = window.escapeHtml(r.name || 'Unknown');
    const safeUid = window.escapeHtml(r.uid || '--');
    const isLate = (r.status === 'Late');
    const statusClass = isLate ? 'badge-late' : 'badge-done';
    const statusIcon = isLate ? '&#9888; ' : '';
    const statusText = window.escapeHtml(r.status || 'Present');

    cardHtml += `<div class="notion-card" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; gap: 12px; border: 1px solid var(--md-sys-color-outline-variant); border-radius: 8px; background: var(--md-sys-color-surface); margin-bottom: 0;">
      <div style="flex: 1; min-width: 0;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
          <strong style="font-size: 0.9375rem;">${safeName}</strong>
          ${idBadge}
          <span class="badge ${statusClass}">${statusIcon}${statusText}</span>
        </div>
        <div class="mono-txt" style="font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant);">
          ${safeUid} \u2022 In: ${window.formatTime12h(r.time_in)} ${r.time_out && r.time_out !== '--' ? '\u2022 Out: ' + window.formatTime12h(r.time_out) : ''}
        </div>
      </div>
    </div>`;

    tableHtml += `<tr>
      <td>${idx + 1}</td>
      <td><strong>${safeName}</strong></td>
      <td>${sId || '<span style="color: var(--md-sys-color-outline);">&mdash;</span>'}</td>
      <td><span class="mono-txt">${safeUid}</span></td>
      <td class="mono-txt">${window.formatTime12h(r.time_in)}</td>
      <td class="mono-txt">${window.formatTime12h(r.time_out)}</td>
      <td><span class="badge ${statusClass}">${statusIcon}${statusText}</span></td>
    </tr>`;
  });

  if (listEl) listEl.innerHTML = cardHtml;
  if (tbody) tbody.innerHTML = tableHtml;
};

window.filterHistoryDetailTable = function() {
  const searchEl = document.getElementById('historyDetailSearch');
  const q = searchEl ? searchEl.value.toLowerCase().trim() : '';
  if (!q) { window.renderHistoryDetailTable(currentDetailAttendees); return; }
  const filtered = currentDetailAttendees.filter(r => 
    (r.name && String(r.name).toLowerCase().includes(q)) || 
    (r.student_id && String(r.student_id).toLowerCase().includes(q)) || 
    (r.uid && String(r.uid).toLowerCase().includes(q))
  );
  window.renderHistoryDetailTable(filtered);
};

window.deleteHistorySession = async function(id) {
  if (!confirm('Delete this saved session from history?')) return;
  try {
    const res = await fetch('/api/history/delete?id=' + encodeURIComponent(id), { method: 'POST' });
    const data = await res.json();
    if (data.success) { await window.loadSessionHistory(); return true; }
    else alert('Error: ' + data.message);
  } catch(e) {
    alert('Error: ' + e);
  }
};

window.deleteCurrentDetailSession = async function() {
  if (!currentDetailSession) return;
  if (await window.deleteHistorySession(currentDetailSession.id)) window.backToHistoryList();
};

window.clearAllHistory = async function() {
  if (!confirm('Are you sure you want to delete ALL saved session history?')) return;
  if (!confirm('Confirm again: This cannot be undone.')) return;
  try {
    const res = await fetch('/api/history/clear', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Could not clear history.');
    window.loadSessionHistory();
  } catch(e) {
    alert('Error: ' + e);
  }
};

let isSessionSaved = false;
let activeSessionId = '';
let recoveryId = '';
let loadedRevision = '';
let rosterRequest = 0;

window.continueInterruptedSession = async function() {
  try {
    const res = await fetch('/api/session/recover', {method: 'POST', body: new URLSearchParams({id: recoveryId})});
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Could not continue session.');
    await window.pollStatus();
  } catch (e) { alert(e.message); }
};

window.setSessionSavedState = function(isSaved) {
  isSessionSaved = isSaved;
  const btn = document.getElementById('btnSessionLifecycle');
  const icon = document.getElementById('lifecycleBtnIcon');
  const txt = document.getElementById('lifecycleBtnText');
  if (!btn || !icon || !txt) return;

  if (isSaved) {
    btn.className = 'btn btn-danger-tonal btn-sm';
    btn.title = 'Session saved! Click to finish and end session';
    icon.innerHTML = '<path d="M6 6h12v12H6z"/>';
    txt.innerHTML = '<span class="btn-lifecycle-text-full">End Session</span><span class="btn-lifecycle-text-short">End</span>';
  } else {
    btn.className = 'btn btn-tonal btn-sm';
    btn.title = 'Save active session to history';
    icon.innerHTML = '<path d="M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm2 16H5V5h11.17L19 7.83V19zm-7-7c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3zM6 6h9v4H6z"/>';
    txt.innerHTML = '<span class="btn-lifecycle-text-full">Save Session</span><span class="btn-lifecycle-text-short">Save</span>';
  }
};

window.saveActiveSession = async function() {
  try {
    const res = await fetch('/api/session/save', { method: 'POST', body: new URLSearchParams({session_id: activeSessionId}) });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Save failed.');
    await window.pollStatus();
    window.loadSessionHistory();
    alert(data.message);

  } catch(e) {
    alert('Failed to save session: ' + (e.message || e));
  }
};

window.handleCombinedSessionAction = async function() {
  if (!isSessionSaved) {
    await window.saveActiveSession();
  } else {
    await window.stopSession();
  }
};

window.switchNotionTab = function(paneId) {
  if (paneId === 'set-register' || paneId === 'set-reg') paneId = 'notion-reg-single';
  else if (paneId === 'set-batch') paneId = 'notion-reg-batch';
  else if (paneId === 'set-cards') paneId = 'notion-cards';
  else if (paneId === 'set-history') paneId = 'notion-history';
  else if (paneId === 'set-prefs') paneId = 'notion-rules';

  document.querySelectorAll('.notion-pane').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.notion-nav-item').forEach(el => el.classList.remove('active'));

  const target = document.getElementById(paneId);
  if (target) target.classList.add('active');

  const navBtn = Array.from(document.querySelectorAll('.notion-nav-item')).find(b => {
    const oc = b.getAttribute('onclick');
    return oc && oc.includes(paneId);
  });
  if (navBtn) navBtn.classList.add('active');

  const titleEl = document.getElementById('notionPaneTitle');
  const subEl = document.getElementById('notionPaneSubtitle');
  if (target) {
    if (titleEl) titleEl.innerText = target.getAttribute('data-title') || 'Settings';
    if (subEl) subEl.innerText = target.getAttribute('data-subtitle') || '';
  }

  const dialog = document.getElementById('notionSettingsDialog');
  if (dialog) dialog.classList.add('mobile-detail-active');

  if (paneId === 'notion-cards') {
    window.loadCardsDatabase();
  } else if (paneId === 'notion-history') {
    window.backToHistoryList();
    window.loadSessionHistory();
  } else if (paneId === 'notion-reg-batch') {
    if (!isBatchRunning) {
      window.resetBatchInputView();
    } else {
      const inView = document.getElementById('batchInputView');
      const scView = document.getElementById('batchScanningView');
      const dnView = document.getElementById('batchDoneView');
      if (inView) inView.style.display = 'none';
      if (scView) scView.style.display = 'flex';
      if (dnView) dnView.style.display = 'none';
      window.renderBatchQueue();
    }
  }
  window.notifyModalState();
};

window.closeNotionMobileDetail = function() {
  const dialog = document.getElementById('notionSettingsDialog');
  if (dialog) dialog.classList.remove('mobile-detail-active');
};

window.openSettingsModal = function(targetTab) {
  const modal = document.getElementById('settingsModal');
  const dialog = document.getElementById('notionSettingsDialog');
  document.body.classList.add('modal-open');
  if (modal) modal.classList.add('active');
  if (dialog && !targetTab) {
    dialog.classList.remove('mobile-detail-active');
  }
  if (targetTab) {
    window.switchNotionTab(targetTab);
  } else {
    setTimeout(() => window.loadCardsDatabase(), 80);
    setTimeout(() => window.loadSessionHistory(), 280);
  }
  window.notifyModalState();
};

window.closeSettingsModal = function() {
  const modal = document.getElementById('settingsModal');
  document.body.classList.remove('modal-open');
  if (modal) modal.classList.remove('active');
  window.notifyModalState();
  window.loadAttendanceLog();
  window.pollStatus();
};

window.openHistoryModal = function() {
  window.openSettingsModal('notion-history');
};

window.closeHistoryModal = function() {
  window.closeSettingsModal();
};

window.switchSettingsTab = function(paneId) {
  window.switchNotionTab(paneId);
};

let lcdBrightDebounceTimer = null;
window.onLcdBrightnessInput = function(val) {
  const pct = parseInt(val);
  const lbl = document.getElementById('lcdBrightnessLabel');
  if (lbl) lbl.innerText = pct + '%';

  clearTimeout(lcdBrightDebounceTimer);
  lcdBrightDebounceTimer = setTimeout(() => {
    fetch('/api/lcd/brightness?pct=' + pct, { method: 'POST' }).catch(()=>{});
  }, 40);
};

let rgbBrightDebounceTimer = null;
window.onRgbBrightnessInput = function(val) {
  const pct = parseInt(val);
  const lbl = document.getElementById('rgbBrightnessLabel');
  if (lbl) lbl.innerText = pct + '%';

  clearTimeout(rgbBrightDebounceTimer);
  rgbBrightDebounceTimer = setTimeout(() => {
    fetch('/api/rgb/brightness?pct=' + pct, { method: 'POST' }).catch(()=>{});
  }, 40);
};

window.updateSettings = async function() {
  const reqReg = document.getElementById('requireRegToggle')?.checked ? '1' : '0';
  const debounceVal = document.getElementById('cardDebounceSelect')?.value || '1500';
  const lcdTimeoutVal = document.getElementById('lcdTimeoutSelect')?.value || '45000';
  const wifiGuideVal = document.getElementById('lcdWifiGuideToggle')?.checked ? '1' : '0';
  const lcdBrightPct = document.getElementById('lcdBrightnessSlider')?.value || '100';
  const rgbBrightPct = document.getElementById('rgbBrightnessSlider')?.value || '100';
  const lcdDimDuration = document.getElementById('lcdDimDurationSelect')?.value || '10000';

  const formData = new URLSearchParams();
  formData.append('require_registration', reqReg);
  formData.append('card_debounce', debounceVal);
  formData.append('lcd_timeout', lcdTimeoutVal);
  formData.append('lcd_wifi_guide', wifiGuideVal);
  formData.append('lcd_brightness_pct', lcdBrightPct);
  formData.append('rgb_brightness_pct', rgbBrightPct);
  formData.append('lcd_dim_duration', lcdDimDuration);

  try {
    await fetch('/api/settings', { method: 'POST', body: formData });
  } catch(e) {
    console.error('Settings update error:', e);
  }
};

let isWifiPassVisible = false;
window.toggleWifiPassVisibility = function() {
  isWifiPassVisible = !isWifiPassVisible;
  const el = document.getElementById('notionActiveWifiPass');
  const eyeShow = document.getElementById('eyeIconShow');
  const eyeHide = document.getElementById('eyeIconHide');
  if (!el) return;
  const hasPass = Boolean(window._currentWifiPass && window._currentWifiPass.length > 0);
  if (!hasPass) {
    el.innerText = '(Open - No Password)';
    if (eyeShow) eyeShow.style.display = 'none';
    if (eyeHide) eyeHide.style.display = 'none';
    return;
  }
  if (isWifiPassVisible) {
    el.innerText = window._currentWifiPass;
    if (eyeShow) eyeShow.style.display = 'none';
    if (eyeHide) eyeHide.style.display = 'inline';
  } else {
    el.innerText = '••••••••';
    if (eyeShow) eyeShow.style.display = 'inline';
    if (eyeHide) eyeHide.style.display = 'none';
  }
};

window.onWifiSsidInput = function(val) {
  const badge = document.getElementById('wifiSsidLenBadge');
  if (!badge) return;
  const len = (val || '').trim().length;
  if (len >= 1 && len <= 32) {
    badge.className = 'badge badge-in';
    badge.innerText = `${len} / 32 chars`;
  } else {
    badge.className = 'badge badge-out';
    badge.innerText = '1-32 chars required';
  }
};

window.onToggleDisableWifiPass = function() {
  const toggle = document.getElementById('disableWifiPassToggle');
  const passSec = document.getElementById('wifiPasswordSection');
  const passInput = document.getElementById('newWifiPassInput');
  const badge = document.getElementById('wifiPassLenBadge');
  if (!toggle || !passSec || !passInput) return;

  if (toggle.checked) {
    passSec.style.opacity = '0.35';
    passSec.style.pointerEvents = 'none';
    passInput.disabled = true;
    if (badge) {
      badge.className = 'badge badge-out';
      badge.innerText = 'Disabled (Open AP)';
    }
  } else {
    passSec.style.opacity = '1';
    passSec.style.pointerEvents = 'auto';
    passInput.disabled = false;
    window.onWifiPassInput(passInput.value);
    passInput.focus();
  }
};

window.onWifiPassInput = function(val) {
  const badge = document.getElementById('wifiPassLenBadge');
  if (!badge) return;
  const len = (val || '').length;
  if (len === 8) {
    badge.className = 'badge badge-done';
    badge.innerText = '8 / 8 chars ✓';
  } else {
    badge.className = 'badge badge-out';
    badge.innerText = `${len} / 8 chars (exact)`;
  }
};

window.submitChangeWifiConfig = async function() {
  const ssidInput = document.getElementById('newWifiSsidInput');
  const passInput = document.getElementById('newWifiPassInput');
  const toggleDisable = document.getElementById('disableWifiPassToggle');

  const newSsid = (ssidInput ? ssidInput.value : '').trim();
  const isOpen = Boolean(toggleDisable && toggleDisable.checked);
  const newPass = (passInput ? passInput.value : '').trim();

  if (!newSsid) {
    alert('Please enter a Wi-Fi Network Name (SSID).');
    if (ssidInput) ssidInput.focus();
    return;
  }
  if (newSsid.length > 32) {
    alert('Wi-Fi Network Name (SSID) cannot exceed 32 characters.');
    if (ssidInput) ssidInput.focus();
    return;
  }

  if (!isOpen) {
    if (newPass.length !== 8) {
      alert(`Wi-Fi password must be EXACTLY 8 characters (max and minimum).\n\nCurrent length: ${newPass.length} character(s).\n\nIf you want an open network without a password, check "Disable Wi-Fi Password".`);
      if (passInput) passInput.focus();
      return;
    }
  }

  const confirmMsg = isOpen
    ? `Change Wi-Fi network to:\n• Name (SSID): "${newSsid}"\n• Security: NO PASSWORD (Open Hotspot)\n\nThis change will take effect on NEXT BOOT, and the 16x2 LCD guide will be updated.`
    : `Change Wi-Fi network to:\n• Name (SSID): "${newSsid}"\n• Password: "${newPass}" (8 chars)\n\nThis change will take effect on NEXT BOOT, and the 16x2 LCD screen will display the new credentials.`;

  if (!confirm(confirmMsg)) return;

  try {
    const fd = new URLSearchParams();
    fd.append('ssid', newSsid);
    fd.append('disable_password', isOpen ? '1' : '0');
    fd.append('password', isOpen ? '' : newPass);

    const res = await fetch('/api/wifi/config', { method: 'POST', body: fd });
    const data = await res.json();
    if (data.success) {
      const gToggle = document.getElementById('lcdWifiGuideToggle');
      if (gToggle) gToggle.checked = true;

      const rebootNow = confirm(data.message + '\n\nWould you like to reboot the ESP32 now to apply the new Wi-Fi credentials immediately?');
      if (rebootNow) {
        await window.triggerSystemReboot();
      } else {
        window.pollStatus();
      }
    } else {
      alert('Error: ' + data.message);
    }
  } catch(e) {
    alert('Network error: ' + (e.message || e));
  }
};

window.submitChangeWifiPassword = window.submitChangeWifiConfig; // Backward compatibility

window.triggerLcdSleep = async function() {
  const btn = document.getElementById('btnLcdOff');
  const origText = btn ? btn.innerText : '';
  try {
    await fetch('/api/lcd/sleep', { method: 'POST' });
    if (btn) { btn.innerText = 'Screen Off ✓'; setTimeout(() => { btn.innerText = origText; }, 1500); }
  } catch(e) { if (btn) btn.innerText = 'Failed'; }
};

window.triggerLcdWake = async function() {
  const btn = document.getElementById('btnLcdWake');
  const origText = btn ? btn.innerText : '';
  try {
    await fetch('/api/lcd/wake', { method: 'POST' });
    if (btn) { btn.innerText = 'Awakened ✓'; setTimeout(() => { btn.innerText = origText; }, 1500); }
  } catch(e) { if (btn) btn.innerText = 'Failed'; }
};

window.triggerLcdTest = async function() {
  const btn = document.getElementById('btnLcdTest');
  const origText = btn ? btn.innerText : '';
  try {
    if (btn) btn.innerText = 'Testing...';
    await fetch('/api/lcd/test', { method: 'POST' });
    if (btn) { btn.innerText = 'Pulsed ✓'; setTimeout(() => { btn.innerText = origText; }, 2000); }
  } catch(e) { if (btn) btn.innerText = 'Failed'; }
};

window.triggerRgbTest = async function(mode) {
  try {
    const res = await fetch('/api/rgb/test?mode=' + encodeURIComponent(mode), { method: 'POST' });
    const d = await res.json();
    alert(d.message || 'RGB test triggered: ' + mode);
  } catch(e) { alert('Error: ' + e); }
};

window.triggerSystemReboot = async function() {
  if (!confirm('Reboot ESP32 now? Connected Wi-Fi clients will temporarily disconnect.')) return;
  try {
    await fetch('/api/system/reboot', { method: 'POST' });
    alert('ESP32 is restarting... Please reconnect to the Wi-Fi hotspot in 5 seconds.');
    window.closeSettingsModal();
  } catch(e) {
    alert('Reboot signal sent. Reconnecting...');
    window.closeSettingsModal();
  }
};

window.setCustomDeviceTime = async function() {
  const val = document.getElementById('notionCustomTimeInput')?.value;
  if (!val) { alert('Please pick a date and time.'); return; }
  const d = new Date(val);
  const epoch = Math.floor(d.getTime() / 1000);
  const tzOffset = d.getTimezoneOffset();
  try {
    const res = await window.sendTimeSync(epoch, tzOffset);
    if (res.success) {
      manualTimeSetByUser = true;
      window.pollStatus();
      alert('Device time updated: ' + window.formatClock(res.time));
    } else {
      alert('Error setting time: ' + res.message);
    }
  } catch(e) { alert('Error: ' + e); }
};

window.handleImportFileSelect = function(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    const input = document.getElementById('importCsvTextarea') || document.getElementById('importCardsInput');
    if (input) input.value = e.target.result;
    const msg = document.getElementById('importFeedbackBox') || document.getElementById('importStatusMsg');
    if (msg) {
      msg.style.display = 'block';
      msg.style.color = 'var(--md-sys-color-primary)';
      msg.innerText = `Loaded file: ${file.name} (${file.size} bytes). Ready to import or queue for batch.`;
    }
  };
  reader.readAsText(file);
};

window.submitImportCards = async function() {
  const input = document.getElementById('importCsvTextarea') || document.getElementById('importCardsInput');
  const data = input ? input.value.trim() : '';
  const statusEl = document.getElementById('importFeedbackBox') || document.getElementById('importStatusMsg');
  if (!data) {
    alert('Please enter or upload CSV card data.');
    return;
  }
  const formData = new URLSearchParams();
  formData.append('data', data);
  try {
    const res = await fetch('/api/cards/import', { method: 'POST', body: formData });
    const json = await res.json();
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.style.color = json.success ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-error)';
      statusEl.innerText = json.message || 'Import completed.';
    }
    alert(json.message || 'Import completed.');
    window.loadCardsDatabase();
  } catch(e) {
    alert('Import error: ' + e);
  }
};

window.sendImportToBatch = function() {
  const input = document.getElementById('importCsvTextarea') || document.getElementById('importCardsInput');
  const data = input ? input.value.trim() : '';
  if (!data) { alert('Please paste names into the import box first.'); return; }
  const batchInput = document.getElementById('batchNamesInput');
  if (batchInput) batchInput.value = data;
  window.switchNotionTab('notion-reg-batch');
  window.updateBatchCount();
};

window.startRegistration = async function() {
  const name = document.getElementById('regOwnerName')?.value.trim() || '';
  const idNum = document.getElementById('regOwnerId')?.value.trim() || '';

  if (!name) {
    alert('Please enter attendee Name.');
    document.getElementById('regOwnerName')?.focus();
    return;
  }

  const inlineStatus = document.getElementById('regStatusCard');
  if (inlineStatus) {
    inlineStatus.style.display = 'block';
    inlineStatus.style.background = 'var(--md-sys-color-surface-container-high)';
    inlineStatus.style.color = 'var(--md-sys-color-on-surface)';
    inlineStatus.style.border = '1px solid var(--md-sys-color-primary)';
    inlineStatus.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">' +
      '<svg class="icon-sm" style="color:var(--md-sys-color-primary);flex-shrink:0;" viewBox="0 0 24 24"><path fill="currentColor" d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z"/></svg>' +
      '<div><b>Ready for Scan</b><br>Present RFID card to the reader for <b>' + window.escapeHtml(name) + '</b>...</div>' +
      '</div>';
  }

  const regParams = new URLSearchParams();
  regParams.append('name', name);
  if (idNum) regParams.append('student_id', idNum);
  window._activeRegParams = regParams;
  window._activeRegCandidate = { name, idNum };

  try {
    const res = await fetch('/api/register/start?' + regParams.toString(), { method: 'POST', body: regParams });
    const data = await res.json();
    if (data.success) {
      const ownerEl = document.getElementById('regModalOwnerName');
      if (ownerEl) ownerEl.innerText = name + (idNum ? ' (' + idNum + ')' : '');

      const titleEl = document.getElementById('regModalTitle');
      if (titleEl) titleEl.innerText = 'Register Card';

      const iconWrap = document.getElementById('regModalIconWrap');
      if (iconWrap) {
        iconWrap.style.background = 'var(--md-sys-color-primary-container)';
        iconWrap.style.color = 'var(--md-sys-color-primary)';
      }
      const iconEl = document.getElementById('regModalIcon');
      if (iconEl) {
        iconEl.innerHTML = '<path fill="currentColor" d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z"/>';
      }

      const statusEl = document.getElementById('regModalStatusText');
      if (statusEl) {
        statusEl.innerText = 'Present card to the reader...';
        statusEl.style.color = 'var(--md-sys-color-on-surface)';
      }

      const progEl = document.getElementById('regCountdownProgress');
      if (progEl) progEl.style.display = 'block';
      const barEl = document.getElementById('regCountdownBar');
      if (barEl) barEl.style.width = '100%';

      const successAct = document.getElementById('regModalSuccessActions');
      if (successAct) successAct.style.display = 'none';

      const cancelBtn = document.getElementById('regModalCancelBtn');
      if (cancelBtn) cancelBtn.style.display = 'block';

      document.getElementById('regModal')?.classList.add('active');
      window.startRegPolling();
    } else {
      alert('Error: ' + data.message);
    }
  } catch(e) {
    alert('Network error: ' + e);
  }
};

window.startRegPolling = function() {
  if (regPollInterval) clearInterval(regPollInterval);
  isPollingReg = true;
  regPollInterval = setInterval(async () => {
    try {
      const res = await fetch('/api/register/status');
      const data = await res.json();

      const candName = window._activeRegCandidate ? window._activeRegCandidate.name : '';
      const iconWrap = document.getElementById('regModalIconWrap');
      const iconEl = document.getElementById('regModalIcon');
      const titleEl = document.getElementById('regModalTitle');
      const statusText = document.getElementById('regModalStatusText');
      const progEl = document.getElementById('regCountdownProgress');
      const successAct = document.getElementById('regModalSuccessActions');
      const cancelBtn = document.getElementById('regModalCancelBtn');
      const inlineStatus = document.getElementById('regStatusCard');

      if (data.state === 'waiting') {
        const pct = Math.max(0, Math.min(100, (data.remaining_ms / 30000) * 100));
        const barEl = document.getElementById('regCountdownBar');
        if (barEl) barEl.style.width = pct + '%';
      } else if (data.state === 'success') {
        // Stop polling immediately to avoid looping tunes
        clearInterval(regPollInterval);
        regPollInterval = null;
        isPollingReg = false;

        window.playAudioTone('success');
        if (iconWrap) {
          iconWrap.style.background = 'var(--md-sys-color-success-container)';
          iconWrap.style.color = 'var(--md-sys-color-success)';
        }
        if (iconEl) {
          iconEl.innerHTML = '<path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>';
        }
        if (titleEl) titleEl.innerText = 'Card Registered';
        if (statusText) {
          statusText.innerHTML = '<div>UID <code>' + window.escapeHtml(data.result_uid) + '</code> is now registered to <b>' + window.escapeHtml(candName) + '</b>.</div>';
          statusText.style.color = 'var(--md-sys-color-on-surface)';
        }
        if (progEl) progEl.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (successAct) successAct.style.display = 'flex';

        if (inlineStatus) {
          inlineStatus.style.display = 'block';
          inlineStatus.style.background = 'var(--md-sys-color-success-container)';
          inlineStatus.style.color = 'var(--md-sys-color-on-success-container)';
          inlineStatus.style.border = '1px solid var(--md-sys-color-success)';
          inlineStatus.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">' +
            '<svg class="icon-sm" style="color:var(--md-sys-color-success);flex-shrink:0;" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>' +
            '<div><b>Card Registered</b><br>UID <code>' + window.escapeHtml(data.result_uid) + '</code> registered to <b>' + window.escapeHtml(candName) + '</b>.</div>' +
            '</div>';
        }
        window.loadCardsDatabase();
      } else if (data.state === 'same_card') {
        // Stop polling immediately
        clearInterval(regPollInterval);
        regPollInterval = null;
        isPollingReg = false;

        window.playAudioTone('success');
        if (iconWrap) {
          iconWrap.style.background = 'var(--md-sys-color-primary-container)';
          iconWrap.style.color = 'var(--md-sys-color-primary)';
        }
        if (iconEl) {
          iconEl.innerHTML = '<path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>';
        }
        if (titleEl) titleEl.innerText = 'Already Registered';
        const ownerName = data.conflict_name || candName;
        if (statusText) {
          statusText.innerHTML = '<div>This card (UID: <code>' + window.escapeHtml(data.result_uid || '') + '</code>) is already registered to <b>' + window.escapeHtml(ownerName) + '</b>.</div>';
          statusText.style.color = 'var(--md-sys-color-on-surface)';
        }
        if (progEl) progEl.style.display = 'none';
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (successAct) successAct.style.display = 'flex';

        if (inlineStatus) {
          inlineStatus.style.display = 'block';
          inlineStatus.style.background = 'var(--md-sys-color-surface-container-high)';
          inlineStatus.style.color = 'var(--md-sys-color-on-surface)';
          inlineStatus.style.border = '1px solid var(--md-sys-color-outline)';
          inlineStatus.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">' +
            '<svg class="icon-sm" style="color:var(--md-sys-color-primary);flex-shrink:0;" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>' +
            '<div><b>Already Registered</b><br>This card is already registered to <b>' + window.escapeHtml(ownerName) + '</b>.</div>' +
            '</div>';
        }
      } else if (data.state === 'conflict') {
        // Stop polling immediately
        clearInterval(regPollInterval);
        regPollInterval = null;
        isPollingReg = false;

        window.playAudioTone('alert');
        const conflictOwner = data.conflict_name || 'another person';
        const conflictId = data.conflict_id ? ' (' + data.conflict_id + ')' : '';
        if (iconWrap) {
          iconWrap.style.background = 'var(--md-sys-color-error-container)';
          iconWrap.style.color = 'var(--md-sys-color-error)';
        }
        if (iconEl) {
          iconEl.innerHTML = '<path fill="currentColor" d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>';
        }
        if (titleEl) titleEl.innerText = 'Card Already in Use';
        if (statusText) {
          statusText.innerHTML = '<div>Card is already registered to <b>' + window.escapeHtml(conflictOwner) + conflictId + '</b>.<br><span style="color:var(--md-sys-color-primary);font-size:0.8rem;font-weight:600;">Please use another card to register for ' + window.escapeHtml(candName) + '...</span></div>';
          statusText.style.color = 'var(--md-sys-color-error)';
        }

        if (inlineStatus) {
          inlineStatus.style.display = 'block';
          inlineStatus.style.background = 'var(--md-sys-color-error-container)';
          inlineStatus.style.color = 'var(--md-sys-color-on-error-container)';
          inlineStatus.style.border = '1px solid var(--md-sys-color-error)';
          inlineStatus.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">' +
            '<svg class="icon-sm" style="color:var(--md-sys-color-error);flex-shrink:0;" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>' +
            '<div><b>Card in Use</b><br>Already registered to <b>' + window.escapeHtml(conflictOwner) + '</b>.<br>Please use another card.</div>' +
            '</div>';
        }
      } else if (data.state === 'timeout' || data.state === 'storage_error') {
        clearInterval(regPollInterval);
        regPollInterval = null;
        isPollingReg = false;
        window.playAudioTone('alert');
        if (statusText) {
          statusText.innerText = data.message || 'Timed out. No card detected.';
          statusText.style.color = 'var(--md-sys-color-error)';
        }
        if (iconWrap) {
          iconWrap.style.background = 'var(--md-sys-color-error-container)';
          iconWrap.style.color = 'var(--md-sys-color-error)';
        }
        if (iconEl) {
          iconEl.innerHTML = '<path fill="currentColor" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>';
        }
        if (progEl) progEl.style.display = 'none';
      }
    } catch(e) {}
  }, 450);
};

window.registerAnotherCard = function() {
  if (regPollInterval) {
    clearInterval(regPollInterval);
    regPollInterval = null;
  }
  isPollingReg = false;
  try { fetch('/api/register/cancel', { method: 'POST' }); } catch(e) {}
  document.getElementById('regModal')?.classList.remove('active');
  const nameInput = document.getElementById('regOwnerName');
  const idInput = document.getElementById('regOwnerId');
  if (nameInput) nameInput.value = '';
  if (idInput) idInput.value = '';
  window.updateRegNamePreview();
  const inlineStatus = document.getElementById('regStatusCard');
  if (inlineStatus) inlineStatus.style.display = 'none';
  if (nameInput) nameInput.focus();
};

window.closeRegModal = function() {
  if (regPollInterval) {
    clearInterval(regPollInterval);
    regPollInterval = null;
  }
  isPollingReg = false;
  try { fetch('/api/register/cancel', { method: 'POST' }); } catch(e) {}
  document.getElementById('regModal')?.classList.remove('active');
  window.switchNotionTab('notion-reg-single');
};

window.cancelRegistration = async function() {
  if (regPollInterval) {
    clearInterval(regPollInterval);
    regPollInterval = null;
  }
  isPollingReg = false;
  try {
    await fetch('/api/register/cancel', { method: 'POST' });
  } catch(e) {}
  document.getElementById('regModal')?.classList.remove('active');
};

let batchAttendees = [];
  let batchCurrentIndex = 0;
  let batchPollInterval = null;
  let isBatchRunning = false;

  window.updateBatchCount = function() {
    const text = document.getElementById('batchNamesInput').value;
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const badge = document.getElementById('batchCountBadge');
    if (badge) {
      badge.innerText = `${lines.length} attendee${lines.length === 1 ? '' : 's'} detected`;
      badge.className = lines.length > 0 ? 'badge badge-in' : 'badge';
    }
  };

  window.clearBatchInput = function() {
    document.getElementById('batchNamesInput').value = '';
    window.updateBatchCount();
  };

  window.startBatchScanning = async function() {
    const text = document.getElementById('batchNamesInput')?.value || '';
    const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) {
      alert('Please enter or paste at least one name.');
      return;
    }

    batchAttendees = lines.map((line, idx) => {
      let name = line;
      let id = '';
      if (line.includes(',')) {
        const parts = line.split(',');
        name = parts[0].trim();
        id = parts.slice(1).join(',').trim();
      }
      return {
        index: idx + 1,
        name: name,
        id: id,
        uid: '',
        status: 'pending' // 'pending', 'active', 'done', 'skipped'
      };
    });

    batchCurrentIndex = 0;
    isBatchRunning = true;

    const inView = document.getElementById('batchInputView');
    const scView = document.getElementById('batchScanningView');
    const dnView = document.getElementById('batchDoneView') || document.getElementById('batchCompleteView');
    if (inView) inView.style.display = 'none';
    if (scView) scView.style.display = 'flex';
    if (dnView) dnView.style.display = 'none';

    const total = batchAttendees.length;
    const lbl = document.getElementById('batchProgressLabel');
    const pctEl = document.getElementById('batchProgressPct');
    const bar = document.getElementById('batchProgressBar');
    if (lbl) lbl.innerText = `Scanning 1 of ${total}`;
    if (pctEl) pctEl.innerText = `${Math.round((1 / total) * 100)}%`;
    if (bar) bar.style.width = `${Math.round((1 / total) * 100)}%`;

    window.renderBatchQueue();
    window.processNextBatchAttendee();
  };

  window.processNextBatchAttendee = async function() {
    if (!isBatchRunning) return;

    if (batchCurrentIndex >= batchAttendees.length) {
      window.finishBatchScanning();
      return;
    }

    const current = batchAttendees[batchCurrentIndex];
    current.status = 'active';
    window.renderBatchQueue();

    const total = batchAttendees.length;
    const step = batchCurrentIndex + 1;
    const pct = Math.round((step / total) * 100);

    const lbl = document.getElementById('batchProgressLabel');
    const pctEl = document.getElementById('batchProgressPct');
    const bar = document.getElementById('batchProgressBar');
    if (lbl) lbl.innerText = `Scanning ${step} of ${total}`;
    if (pctEl) pctEl.innerText = `${pct}%`;
    if (bar) bar.style.width = `${pct}%`;

    const nameEl = document.getElementById('batchActiveName');
    const idEl = document.getElementById('batchActiveId');
    if (nameEl) nameEl.innerText = current.name;
    if (idEl) idEl.innerText = current.id ? `ID: ${current.id}` : '(No ID assigned)';

    const spotlight = document.getElementById('batchSpotlightCard');
    if (spotlight) {
      spotlight.style.borderColor = 'var(--md-sys-color-primary)';
      spotlight.style.background = 'var(--md-sys-color-surface-container-high)';
    }

    const promptBox = document.getElementById('batchStatusPrompt');
    if (promptBox) {
      promptBox.innerHTML = `Present card to reader for <b>${window.escapeHtml(current.name)}</b>...`;
      promptBox.style.color = 'var(--md-sys-color-on-surface)';
      promptBox.style.borderColor = 'var(--md-sys-color-outline)';
    }

    const formData = new URLSearchParams();
    formData.append('name', current.name);
    if (current.id) formData.append('student_id', current.id);
    formData.append('batch_info', `${step}/${total}`);

    try {
      const res = await fetch('/api/register/start?' + formData.toString(), { method: 'POST', body: formData });
      const data = await res.json();
      if (!data.success) {
        alert('Error starting registration: ' + data.message);
        return;
      }
      window.startBatchPolling();
    } catch(e) {
      alert('Network error: ' + e);
    }
  };

  window.startBatchPolling = function() {
    if (batchPollInterval) clearInterval(batchPollInterval);

    batchPollInterval = setInterval(async () => {
      if (!isBatchRunning) {
        clearInterval(batchPollInterval);
        batchPollInterval = null;
        return;
      }

      try {
        const res = await fetch('/api/register/status');
        const data = await res.json();

        const current = batchAttendees[batchCurrentIndex];
        const spotlight = document.getElementById('batchSpotlightCard');
        const promptBox = document.getElementById('batchStatusPrompt');

        if (data.state === 'success') {
          clearInterval(batchPollInterval);
          batchPollInterval = null;

          current.uid = data.result_uid;
          current.status = 'done';
          window.playAudioTone('success');

          if (spotlight) {
            spotlight.style.borderColor = 'var(--md-sys-color-success)';
            spotlight.style.background = 'var(--md-sys-color-success-container)';
          }
          if (promptBox) {
            promptBox.innerHTML = `? <b>Card Allocated!</b> UID: <code>${data.result_uid}</code> registered to ${window.escapeHtml(current.name)}`;
            promptBox.style.color = 'var(--md-sys-color-on-success-container)';
            promptBox.style.borderColor = 'var(--md-sys-color-success)';
          }

          window.renderBatchQueue();
          window.loadCardsDatabase();

          setTimeout(() => {
            if (!isBatchRunning) return;
            batchCurrentIndex++;
            window.processNextBatchAttendee();
          }, 800);

        } else if (data.state === 'same_card') {
          // Card belongs to this attendee: advance
          clearInterval(batchPollInterval);
          batchPollInterval = null;
          current.uid = data.result_uid;
          current.status = 'done';
          window.playAudioTone('success');
          if (spotlight) {
            spotlight.style.borderColor = 'var(--md-sys-color-success)';
            spotlight.style.background = 'var(--md-sys-color-success-container)';
          }
          if (promptBox) {
            promptBox.innerHTML = `Card already registered to <b>${window.escapeHtml(current.name)}</b>.`;
            promptBox.style.color = 'var(--md-sys-color-on-success-container)';
            promptBox.style.borderColor = 'var(--md-sys-color-success)';
          }
          window.renderBatchQueue();
          window.loadCardsDatabase();
          setTimeout(() => {
            if (!isBatchRunning) return;
            batchCurrentIndex++;
            window.processNextBatchAttendee();
          }, 800);
        } else if (data.state === 'conflict') {
          // Card belongs to someone else: prompt to use another tag and re-arm
          clearInterval(batchPollInterval);
          batchPollInterval = null;
          window.playAudioTone('alert');

          if (spotlight) {
            spotlight.style.borderColor = 'var(--md-sys-color-error)';
            spotlight.style.background = 'var(--md-sys-color-error-container)';
          }
          if (promptBox) {
            promptBox.innerHTML = `Card already registered to <b>${window.escapeHtml(data.conflict_name || 'another person')}</b>.<br>Please use another card.`;
            promptBox.style.color = 'var(--md-sys-color-on-error-container)';
            promptBox.style.borderColor = 'var(--md-sys-color-error)';
          }

          setTimeout(() => {
            if (!isBatchRunning) return;
            window.processNextBatchAttendee();
          }, 1400);

        } else if (data.state === 'timeout' || data.state === 'storage_error') {
          clearInterval(batchPollInterval);
          batchPollInterval = null;
          if (data.state === 'storage_error') {
            if (promptBox) promptBox.textContent = data.message;
            isBatchRunning = false;
            return;
          }
          if (promptBox) promptBox.innerHTML = `? Registration timed out for <b>${window.escapeHtml(current.name)}</b>. Tap card or click Skip.`;
          setTimeout(() => {
            if (!isBatchRunning) return;
            window.processNextBatchAttendee();
          }, 1200);
        }
      } catch(e) {}
    }, 350);
  };

  window.skipBatchCurrent = async function() {
    if (!isBatchRunning || batchCurrentIndex >= batchAttendees.length) return;
    if (batchPollInterval) {
      clearInterval(batchPollInterval);
      batchPollInterval = null;
    }
    try {
      await fetch('/api/register/cancel', { method: 'POST' });
    } catch(e) {}

    batchAttendees[batchCurrentIndex].status = 'skipped';
    window.renderBatchQueue();

    batchCurrentIndex++;
    window.processNextBatchAttendee();
  };

  window.cancelBatchProcess = async function() {
    if (!confirm('Cancel batch registration? Cards already scanned will remain saved.')) return;
    isBatchRunning = false;
    if (batchPollInterval) {
      clearInterval(batchPollInterval);
      batchPollInterval = null;
    }
    try {
      await fetch('/api/register/cancel', { method: 'POST' });
    } catch(e) {}

    const hasDoneCards = (batchAttendees || []).some(a => a.status === 'done');
    if (hasDoneCards) {
      window.finishBatchScanning();
    } else {
      window.resetBatchInputView();
    }
  };

  window.finishBatchScanning = function() {
    isBatchRunning = false;
    if (batchPollInterval) {
      clearInterval(batchPollInterval);
      batchPollInterval = null;
    }

    const doneCount = (batchAttendees || []).filter(a => a.status === 'done').length;
    const skipCount = (batchAttendees || []).filter(a => a.status === 'skipped').length;
    const totalCount = (batchAttendees || []).length;

    const scView = document.getElementById('batchScanningView');
    const dnView = document.getElementById('batchDoneView') || document.getElementById('batchCompleteView');
    const summary = document.getElementById('batchSummaryStats') || document.getElementById('batchCompleteSummary');

    if (scView) scView.style.display = 'none';
    if (dnView) dnView.style.display = 'flex';
    if (summary) {
      summary.innerText = `${doneCount} card(s) registered successfully, ${skipCount} skipped out of ${totalCount} total attendees.`;
    }

    window.loadCardsDatabase();
  };

  window.resetBatchInputView = function() {
    isBatchRunning = false;
    if (batchPollInterval) {
      clearInterval(batchPollInterval);
      batchPollInterval = null;
    }
    const inView = document.getElementById('batchInputView');
    const scView = document.getElementById('batchScanningView');
    const dnView = document.getElementById('batchDoneView') || document.getElementById('batchCompleteView');
    if (dnView) dnView.style.display = 'none';
    if (scView) scView.style.display = 'none';
    if (inView) inView.style.display = 'flex';
    window.updateBatchCount();
  };

  window.renderBatchQueue = function() {
    const tbody = document.getElementById('batchQueueTableBody');
    if (!tbody || !batchAttendees) return;

    let html = '';
    batchAttendees.forEach((a, idx) => {
      let statusBadge = '<span class="badge" style="opacity: 0.6;">Queued</span>';
      let rowStyle = '';
      if (a.status === 'active') {
        statusBadge = '<span class="badge badge-in">? Scanning...</span>';
        rowStyle = 'background: rgba(14, 165, 233, 0.12); font-weight: 700;';
      } else if (a.status === 'done') {
        statusBadge = '<span class="badge badge-done" style="background: rgba(34, 197, 94, 0.15); color: var(--md-sys-color-success);">? Done</span>';
      } else if (a.status === 'skipped') {
        statusBadge = '<span class="badge badge-out" style="opacity: 0.7;">Skipped</span>';
      }

      html += `<tr style="${rowStyle}">
        <td style="text-align: center; color: var(--md-sys-color-on-surface-variant);">${idx + 1}</td>
        <td><strong>${window.escapeHtml(a.name)}</strong></td>
        <td>${a.id ? window.escapeHtml(a.id) : '<span style="color:var(--md-sys-color-outline);">&mdash;</span>'}</td>
        <td><span class="mono-txt">${a.uid ? window.escapeHtml(a.uid) : '&mdash;'}</span></td>
        <td>${statusBadge}</td>
      </tr>`;
    });
    tbody.innerHTML = html;
  };

  let isCardsLoading = false;
window.loadCardsDatabase = async function() {
  if (isCardsLoading) return;
  isCardsLoading = true;
  const listEl = document.getElementById('notionCardsListContainer');
  const tbody = document.getElementById('notionCardsTableBody');
  try {
    const res = await fetch('/api/cards');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    allCardsData = Array.isArray(data) ? data : [];
    
    const len = allCardsData.length;
    const cntBadge = document.getElementById('notionCardsCountBadge');
    if (cntBadge) cntBadge.innerText = `${len} card${len === 1 ? '' : 's'}`;
    const sideBadge = document.getElementById('notionCardsBadge');
    if (sideBadge) sideBadge.innerText = len;
    const totEl = document.getElementById('notionCardsTotalText');
    if (totEl) totEl.innerText = `${len} cards`;

    const searchEl = document.getElementById('notionCardsSearch');
    const q = searchEl ? searchEl.value.trim() : '';
    if (q) window.filterCardsTable();
    else window.renderCardsTable(allCardsData);
  } catch(e) {
    console.error('Cards load error:', e);
    if (listEl) {
      listEl.innerHTML = `<div class="empty-state" style="text-align: center; padding: 24px; color: var(--md-sys-color-error);">
        Unable to load cards database. <button class="btn btn-outlined btn-sm" style="margin-top: 8px;" onclick="loadCardsDatabase()">Retry</button>
      </div>`;
    }
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--md-sys-color-error); padding: 24px;">
        Unable to load cards database. <button class="btn btn-outlined btn-sm" onclick="loadCardsDatabase()">Retry</button>
      </td></tr>`;
    }
  } finally {
    isCardsLoading = false;
  }
};

window.renderCardsTable = function(cards) {
  const listEl = document.getElementById('notionCardsListContainer');
  const tbody = document.getElementById('notionCardsTableBody');
  if (!cards || cards.length === 0) {
    const emptyMsg = 'No cards registered yet.';
    if (listEl) {
      listEl.innerHTML = `<div class="empty-state" style="text-align: center; padding: 32px 16px; color: var(--md-sys-color-on-surface-variant); font-size: 0.875rem;">${emptyMsg}</div>`;
    }
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--md-sys-color-on-surface-variant); padding: 24px;">${emptyMsg}</td></tr>`;
    }
    return;
  }

  let cardHtml = '';
  let tableHtml = '';

  cards.forEach((c, idx) => {
    const safeName = window.escapeHtml(c.name || 'Unnamed Card');
    const safeUid = window.escapeHtml(c.uid || '--');
    const safeId = c.student_id ? window.escapeHtml(c.student_id) : '';
    const idBadge = safeId ? `<span class="badge badge-in">${safeId}</span>` : '';
    const studentIdCell = safeId ? safeId : '<span style="color: var(--md-sys-color-outline);">&mdash;</span>';
    const regDate = c.reg_date ? window.formatClock(c.reg_date) : '<span style="color: var(--md-sys-color-outline);">&mdash;</span>';

    cardHtml += `<div class="notion-card" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; gap: 12px; border: 1px solid var(--md-sys-color-outline-variant); border-radius: 8px; background: var(--md-sys-color-surface); margin-bottom: 0;">
      <div style="flex: 1; min-width: 0;">
        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
          <strong style="font-size: 0.9375rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 180px;">${safeName}</strong>
          ${idBadge}
        </div>
        <div class="mono-txt" style="font-size: 0.8125rem; color: var(--md-sys-color-on-surface-variant);">
          ${safeUid}${c.reg_date ? ' • ' + regDate : ''}
        </div>
      </div>
      <div style="display: inline-flex; gap: 6px; align-items: center; flex-shrink: 0;">
        <button class="icon-btn" onclick="deleteCard('${window.escapeHtml(c.uid)}')" title="Delete Card" style="color: var(--md-sys-color-error); width: 32px; height: 32px;">
          <svg class="icon-sm" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
        </button>
      </div>
    </div>`;

    tableHtml += `<tr>
      <td>${idx + 1}</td>
      <td><strong>${safeName}</strong></td>
      <td>${studentIdCell}</td>
      <td><span class="mono-txt">${safeUid}</span></td>
      <td class="mono-txt" style="font-size: 0.8rem; color: var(--md-sys-color-on-surface-variant);">${regDate}</td>
      <td style="text-align: center;">
        <button class="icon-btn" onclick="deleteCard('${window.escapeHtml(c.uid)}')" title="Delete Card" style="color: var(--md-sys-color-error); width: 32px; height: 32px; margin: 0 auto;">
          <svg class="icon-sm" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
        </button>
      </td>
    </tr>`;
  });

  if (listEl) listEl.innerHTML = cardHtml;
  if (tbody) tbody.innerHTML = tableHtml;
};

window.filterCardsTable = function() {
  const searchEl = document.getElementById('notionCardsSearch');
  const q = searchEl ? searchEl.value.toLowerCase().trim() : '';
  if (!q) { window.renderCardsTable(allCardsData); return; }
  const filtered = allCardsData.filter(c => 
    (c.name && String(c.name).toLowerCase().includes(q)) || 
    (c.student_id && String(c.student_id).toLowerCase().includes(q)) || 
    (c.uid && String(c.uid).toLowerCase().includes(q))
  );
  window.renderCardsTable(filtered);
};

window.deleteCard = async function(uid) {
  if (!confirm(`Delete card UID: ${uid}?`)) return;
  const formData = new URLSearchParams();
  formData.append('uid', uid);
  try {
    const res = await fetch('/api/cards/delete', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.success) window.loadCardsDatabase();
    else alert('Delete failed: ' + data.message);
  } catch(e) {
    alert('Error: ' + e);
  }
};

window.clearAllCards = async function() {
  if (!confirm('Delete ALL registered cards from memory?')) return;
  if (!confirm('Confirm again: Cannot be undone.')) return;
  try {
    const res = await fetch('/api/cards/clear', { method: 'POST' });
    const data = await res.json();
    window.loadCardsDatabase();
    alert(data.message);
  } catch(e) {
    alert('Error: ' + e);
  }
};

window.loadAttendanceLog = async function(revision = null) {
  const request = ++rosterRequest;
  try {
    const res = await fetch('/api/attendance');
    if (!res.ok) return;
    const data = await res.json();
    if (request !== rosterRequest || !Array.isArray(data)) return;
    allAttendeesData = data;
    if (revision !== null) loadedRevision = revision;
    const searchInput = document.getElementById('attendanceSearch');
    const q = searchInput ? searchInput.value.trim() : '';
    if (q) window.filterAttendanceTable();
    else window.renderAttendanceTable(allAttendeesData);
    window.updateAttendanceStats(allAttendeesData);
  } catch(e) {}
};

window.updateAttendanceStats = function(data) {
  let inCount = 0;
  let outCount = 0;
  let completedCount = 0;
  data.forEach(r => {
    const hasIn = r.time_in && r.time_in !== '--' && r.time_in !== '';
    const hasOut = r.time_out && r.time_out !== '--' && r.time_out !== '';
    if (hasIn) inCount++;
    if (hasOut) outCount++;
    if (hasIn && hasOut) completedCount++;
  });
  document.getElementById('statSummaryText').innerText = `${data.length} total (${inCount} in, ${outCount} out)`;
};

window.renderAttendanceTable = function(records) {
  const tbody = document.getElementById('attendanceTableBody');
  if (!records || records.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--md-sys-color-on-surface-variant); padding: 22px;">No attendees logged yet.</td></tr>';
    return;
  }
  let html = '';
  const sorted = [...records].reverse();
  sorted.forEach((r, idx) => {
    const hasIn = r.time_in && r.time_in !== '--' && r.time_in !== '';
    const hasOut = r.time_out && r.time_out !== '--' && r.time_out !== '';
    let statusBadge = '';
    if (r.status === 'Late') {
      statusBadge = '<span class="badge badge-late">&#9888; Late</span>';
    } else if (hasIn && hasOut) {
      statusBadge = '<span class="badge badge-done">&#10003; Done</span>';
    } else if (hasIn) {
      statusBadge = '<span class="badge badge-in">In</span>';
    } else if (hasOut) {
      statusBadge = '<span class="badge badge-out">Out</span>';
    } else {
      statusBadge = '<span class="badge badge-in">Present</span>';
    }

    html += `<tr>
      <td>${records.length - idx}</td>
      <td class="attendance-name"><strong>${window.escapeHtml(r.name)}</strong></td>
      <td class="mono-txt">${window.formatTime12h(r.time_in)}</td>
      <td class="mono-txt">${window.formatTime12h(r.time_out)}</td>
      <td>${statusBadge}</td>
    </tr>`;
  });
  tbody.innerHTML = html;
};

window.filterAttendanceTable = function() {
  const q = document.getElementById('attendanceSearch').value.toLowerCase().trim();
  if (!q) { window.renderAttendanceTable(allAttendeesData); return; }
  const filtered = allAttendeesData.filter(r => 
    r.name.toLowerCase().includes(q) || 
    (r.student_id && r.student_id.toLowerCase().includes(q)) || 
    r.uid.toLowerCase().includes(q)
  );
  window.renderAttendanceTable(filtered);
};

window.pollStatus = async function() {
  try {
    const isSettingsModal = document.getElementById('settingsModal')?.classList.contains('active');
    const isTimeModal = document.getElementById('timeModal')?.classList.contains('active');
    const isFirstBoot = document.getElementById('firstBootModal')?.classList.contains('active');
    const isHistoryModal = document.getElementById('historyModal')?.classList.contains('active');
    const anyModalOpen = Boolean(isSettingsModal || isTimeModal || isFirstBoot || isHistoryModal);

    const res = await fetch('/api/status?settings_open=' + (anyModalOpen ? '1' : '0'));
    const d = await res.json();

    showDeviceClock(d.time_set ? d.current_time : '');

    const entranceScreen = document.getElementById('entranceScreen');
    const consoleScreen = document.getElementById('consoleScreen');

    activeSessionId = d.session_id || '';
    recoveryId = d.recovery_available ? d.session_id : '';
    const recover = document.getElementById('recoverSession');
    recover.hidden = !recoveryId;
    recover.disabled = !d.time_set;
    if (recoveryId) recover.textContent = 'Continue interrupted session · ' + d.session_title + ' (' + d.attendance_count + ')';
    for (const id of ['newSessionNext', 'startSessionButton']) {
      document.getElementById(id).disabled = Boolean(recoveryId) || !d.storage_ready;
    }
    const storageMessage = [d.storage_error, d.storage_notice].filter(Boolean).join(' ');
    for (const id of ['entranceStorageMessage', 'consoleStorageMessage']) {
      const el = document.getElementById(id);
      el.textContent = storageMessage;
      el.hidden = !storageMessage;
    }
    if (d.session_active) {
      if (isSessionSaved !== d.session_saved) window.setSessionSavedState(d.session_saved === true);
      const revision = d.session_id + '/' + d.session_revision;
      if (revision !== loadedRevision) await window.loadAttendanceLog(revision);

      entranceScreen.style.display = 'none';
      consoleScreen.style.display = 'flex';
      const titleEl = document.getElementById('activeTitleLabel');
      if (titleEl) {
        titleEl.innerText = d.session_title;
        titleEl.title = d.session_title;
      }
      const liveCsvBtn = document.getElementById('btnExportLiveCsv');
      if (liveCsvBtn && d.session_title) {
        const safeLiveTitle = (d.session_title || 'attendance').trim().replace(/[/\\:*?"<>|\s,;]+/g, '_').replace(/^_+|_+$/g, '') || 'attendance';
        liveCsvBtn.setAttribute('download', safeLiveTitle + '.csv');
      }
      const modeChip = document.getElementById('activeModeChip');
      if (modeChip) {
        modeChip.innerText = d.session_type;
        modeChip.className = (d.session_type === 'Exit') ? 'badge badge-out' : 'badge badge-in';
      }

      const switchTarget = document.getElementById('switchTargetMode');
      if (switchTarget) {
        switchTarget.innerText = (d.session_type === 'Entrance') ? 'Exit' : 'Entrance';
      }

      const isExit = (d.session_type === 'Exit');
      const rfidModeEntrance = document.getElementById('rfidModeEntrance');
      const rfidModeExit = document.getElementById('rfidModeExit');
      if (rfidModeEntrance && rfidModeExit) {
        rfidModeEntrance.classList.toggle('active-in', !isExit);
        rfidModeExit.classList.toggle('active-out', isExit);
      }

      const idleModePill = document.getElementById('idleModePill');
      if (idleModePill) {
        idleModePill.innerText = `● ${d.session_type.toUpperCase()} MODE (${isExit ? 'OUT' : 'IN'})`;
      }
    } else {
      loadedRevision = '';
      consoleScreen.style.display = 'none';
      entranceScreen.style.display = 'flex';
      window.setSessionSavedState(false);
    }

    if (!d.time_set) {
      window.autoSyncTime();
    }

    const cardsBadge = document.getElementById('notionCardsBadge');
    if (cardsBadge && d.registered_count !== undefined) cardsBadge.innerText = d.registered_count;
    const histBadge = document.getElementById('notionHistoryBadge');
    if (histBadge && d.history_count !== undefined) histBadge.innerText = d.history_count;
    const wifiClients = document.getElementById('notionWifiClients');
    if (wifiClients && d.wifi_clients !== undefined) wifiClients.innerText = `${d.wifi_clients} connected`;
    const heapText = document.getElementById('notionHeapText');
    if (heapText && d.free_heap) heapText.innerText = `${Math.round(d.free_heap / 1024)} KB free`;

    const fsUsed = (typeof d.fs_used === 'number') ? d.fs_used : 0;
    const fsTotal = Number(d.fs_total) || 0;
    const fsFree = Math.max(0, fsTotal - fsUsed);
    const estRemainingCards = Math.max(0, Math.floor(fsFree / 96));

    const totalText = document.getElementById('notionFsTotalText');
    if (totalText) {
      totalText.innerText = fsTotal ? (fsTotal / (1024 * 1024)).toFixed(2) + ' MB LittleFS' : 'Storage unavailable';
    }

    const fsText = document.getElementById('notionFsUsedText');
    if (fsText) {
      const pct = fsTotal > 0 ? Math.round((fsUsed / fsTotal) * 100) : 0;
      fsText.innerText = `${Math.round(fsUsed / 1024)} KB used (${pct}%)`;
    }

    const freeText = document.getElementById('notionFsFreeText');
    if (freeText) freeText.innerText = `${Math.round(fsFree / 1024)} KB free`;

    const estCardsText = document.getElementById('notionCardsEstCapacity');
    if (estCardsText) {
      estCardsText.innerText = `~${estRemainingCards.toLocaleString()} cards (~${Math.round(fsFree / 1024)} KB free)`;
    }

    const cardsTotal = document.getElementById('notionCardsTotalText');
    if (cardsTotal && d.registered_count !== undefined) cardsTotal.innerText = `${d.registered_count} cards registered`;
    const histTotal = document.getElementById('notionHistoryTotalText');
    if (histTotal && d.history_count !== undefined) histTotal.innerText = `${d.history_count} sessions`;
    const uptimeText = document.getElementById('notionUptimeText');
    if (uptimeText && d.uptime_sec !== undefined) {
      const uH = Math.floor(d.uptime_sec / 3600);
      const uM = Math.floor((d.uptime_sec % 3600) / 60);
      const uS = d.uptime_sec % 60;
      uptimeText.innerText = `${uH}h ${uM}m ${uS}s`;
    }
    const liveCsvBtn2 = document.getElementById('btnExportLiveCsv2');
    if (liveCsvBtn2 && d.session_title) {
      const safeLiveTitle = (d.session_title || 'attendance').trim().replace(/[/\\:*?"<>|\s,;]+/g, '_').replace(/^_+|_+$/g, '') || 'attendance';
      liveCsvBtn2.setAttribute('download', safeLiveTitle + '.csv');
    }
    if (d.wifi_ssid !== undefined) {
      window._currentWifiSsid = d.wifi_ssid;
      const ssidEl = document.getElementById('notionWifiSsid');
      if (ssidEl) ssidEl.innerText = d.wifi_ssid;
      const sText = document.getElementById('notionSsidText');
      if (sText) sText.innerText = d.wifi_ssid;

      const sInput = document.getElementById('newWifiSsidInput');
      if (sInput && !window._ssidInputInitialized) {
        sInput.value = d.next_wifi_ssid || d.wifi_ssid;
        window.onWifiSsidInput(sInput.value);
        window._ssidInputInitialized = true;
      }
    }
    if (d.current_wifi_pass !== undefined) {
      window._currentWifiPass = d.current_wifi_pass;
      const passEl = document.getElementById('notionActiveWifiPass');
      const eyeBtn = document.getElementById('btnToggleWifiPassEye');
      const isPassOpen = (d.current_wifi_pass.length === 0);
      if (passEl) {
        if (isPassOpen) {
          passEl.innerText = '(Open - No Password)';
          passEl.style.color = 'var(--md-sys-color-warning)';
          if (eyeBtn) eyeBtn.style.display = 'none';
        } else {
          passEl.style.color = '';
          if (eyeBtn) eyeBtn.style.display = 'inline-flex';
          if (!isWifiPassVisible) {
            passEl.innerText = '••••••••';
          } else {
            passEl.innerText = d.current_wifi_pass;
          }
        }
      }
      if (!window._passInputInitialized) {
        window._passInputInitialized = true;
        const passInput = document.getElementById('newWifiPassInput');
        const disableToggle = document.getElementById('disableWifiPassToggle');
        const nextIsOpen = (d.next_wifi_open !== undefined) ? d.next_wifi_open : (d.next_wifi_pass === '');
        if (disableToggle) {
          disableToggle.checked = nextIsOpen;
          window.onToggleDisableWifiPass();
        }
        if (passInput && !nextIsOpen) {
          passInput.value = d.next_wifi_pass || d.current_wifi_pass || '12345678';
          window.onWifiPassInput(passInput.value);
        }
      }
    }
    const pBanner = document.getElementById('pendingWifiBanner') || document.getElementById('pendingPassBanner');
    const pInfo = document.getElementById('pendingWifiInfo') || document.getElementById('notionPendingPassText');
    if (pBanner && pInfo) {
      if (d.wifi_pass_pending) {
        pBanner.style.display = 'flex';
        const nextS = d.next_wifi_ssid || d.wifi_ssid;
        const nextP = (d.next_wifi_pass && d.next_wifi_pass.length > 0) ? `"${d.next_wifi_pass}"` : 'Open (No Password)';
        pInfo.innerText = `SSID: "${nextS}", ${nextP}`;
      } else {
        pBanner.style.display = 'none';
      }
    }
    if (d.show_lcd_wifi !== undefined) {
      const gToggle = document.getElementById('lcdWifiGuideToggle');
      if (gToggle) gToggle.checked = d.show_lcd_wifi;
    }
    if (!window._settingsLoaded && d.lcd_timeout !== undefined) {
      window._settingsLoaded = true;
      const tSelect = document.getElementById('lcdTimeoutSelect');
      if (tSelect) tSelect.value = d.lcd_timeout;
      const dSelect = document.getElementById('cardDebounceSelect');
      if (dSelect) dSelect.value = d.card_debounce;
      const gToggle = document.getElementById('lcdWifiGuideToggle');
      if (gToggle) gToggle.checked = d.show_lcd_wifi;
      const rToggle = document.getElementById('requireRegToggle');
      if (rToggle) rToggle.checked = d.require_registration;
      if (d.lcd_brightness_pct !== undefined || d.lcd_brightness !== undefined) {
        const bSlider = document.getElementById('lcdBrightnessSlider');
        const pct = (d.lcd_brightness_pct !== undefined) ? d.lcd_brightness_pct : Math.round((d.lcd_brightness / 255) * 100);
        if (bSlider) {
          bSlider.value = pct;
          const lbl = document.getElementById('lcdBrightnessLabel');
          if (lbl) lbl.innerText = pct + '%';
        }
      }
      if (d.rgb_brightness_pct !== undefined || d.rgb_brightness !== undefined) {
        const rgbSlider = document.getElementById('rgbBrightnessSlider');
        const pct = (d.rgb_brightness_pct !== undefined) ? d.rgb_brightness_pct : Math.round((d.rgb_brightness / 168) * 100);
        if (rgbSlider) {
          rgbSlider.value = pct;
          const lbl = document.getElementById('rgbBrightnessLabel');
          if (lbl) lbl.innerText = pct + '%';
        }
      }
      if (d.lcd_dim_duration !== undefined) {
        const dimSelect = document.getElementById('lcdDimDurationSelect');
        if (dimSelect) dimSelect.value = d.lcd_dim_duration;
      }
    }

    if (isFirstPoll) {
      isFirstPoll = false;
      lastScanTimestamp = d.last_scan ? d.last_scan.timestamp : 0;
    } else if (d.last_scan && d.last_scan.timestamp && d.last_scan.timestamp !== lastScanTimestamp) {
      lastScanTimestamp = d.last_scan.timestamp;
      
      const isSettingsOpen = document.getElementById('settingsModal')?.classList.contains('active');
      const isTimeModalOpen = document.getElementById('timeModal')?.classList.contains('active');
      const isFirstBootOpen = document.getElementById('firstBootModal')?.classList.contains('active');
      const isHistoryOpen = document.getElementById('historyModal')?.classList.contains('active');
      const anyModalOpen = Boolean(isSettingsOpen || isTimeModal || isFirstBootOpen || isHistoryOpen);
      const isConsoleVisible = (consoleScreen && consoleScreen.style.display === 'flex');



      if (d.last_scan.type === 'Registration') {
        window.loadCardsDatabase();
      } else if (d.session_active && isConsoleVisible && !anyModalOpen) {
        window.handleNewScan(d.last_scan);
      }
    }
  } catch(e) {}
};



window.showIdleTapPrompt = function() {
  const fullCard = document.getElementById('bigRfidFullCard');
  const idleView = document.getElementById('rfidIdleView');
  const resultView = document.getElementById('rfidResultView');

  if (!fullCard || !idleView || !resultView) return;

  fullCard.className = 'rfid-panel-fullcard theme-idle';
  resultView.style.display = 'none';
  idleView.style.display = 'flex';
};

window.handleNewScan = function(scan) {
  if (scanDisplayTimeout) {
    clearTimeout(scanDisplayTimeout);
    scanDisplayTimeout = null;
  }

  const fullCard = document.getElementById('bigRfidFullCard');
  const idleView = document.getElementById('rfidIdleView');
  const resultView = document.getElementById('rfidResultView');
  const badge = document.getElementById('resultStatusBadge');
  const nameEl = document.getElementById('resultAttendeeName');
  const subEl = document.getElementById('resultSubMessage');
  const metaEl = document.getElementById('resultMetaTag');

  const timeStr = window.formatTime12h(scan.time);
  // The firmware reports the scan time separately. Replace only that trailing time.
  const message = String(scan.message || '');
  const rawTime = String(scan.time || '');
  const cleanMsg = rawTime && message.endsWith(rawTime)
    ? message.slice(0, -rawTime.length) + timeStr
    : message;

  idleView.style.display = 'none';
  resultView.style.display = 'flex';

  if (scan.is_duplicate) {
    fullCard.className = 'rfid-panel-fullcard theme-duplicate';
    badge.innerText = 'REPEATED TAP (IGNORED)';
    nameEl.innerText = scan.name;
    subEl.innerText = cleanMsg || `Already checked in at ${timeStr}. (Listed as 1 entry)`;
    metaEl.innerText = `UID: ${scan.uid} \u2022 ${timeStr}`;
    window.playAudioTone('duplicate');
  } else if (scan.type === 'Late') {
    fullCard.className = 'rfid-panel-fullcard theme-duplicate';
    badge.innerText = 'TIME IN (LATE)';
    nameEl.innerText = scan.name;
    subEl.innerText = `Recorded at ${timeStr} \u2022 Late Entrance`;
    metaEl.innerText = `Card UID: ${scan.uid}`;
    window.playAudioTone('alert');

  } else if (scan.type === 'Entrance' || scan.type === 'Exit') {
    fullCard.className = 'rfid-panel-fullcard theme-success';
    badge.innerText = `${scan.type.toUpperCase()} RECORDED`;
    nameEl.innerText = scan.name;
    subEl.innerText = `Recorded at ${timeStr} \u2022 ${scan.type}`;
    metaEl.innerText = `Card UID: ${scan.uid}`;
    window.playAudioTone('success');

  } else if (scan.type === 'Registration') {
    fullCard.className = 'rfid-panel-fullcard theme-success';
    badge.innerText = 'CARD ALLOCATED';
    nameEl.innerText = scan.name;
    subEl.innerText = scan.message || 'Card registered successfully.';
    metaEl.innerText = `UID: ${scan.uid} \u2022 ${timeStr}`;
    window.playAudioTone('success');
    window.loadCardsDatabase();
  } else if (scan.type === 'StorageError') {
    fullCard.className = 'rfid-panel-fullcard theme-error';
    badge.innerText = 'SAVE FAILED';
    nameEl.innerText = scan.name;
    subEl.innerText = scan.message;
    metaEl.innerText = scan.uid;
    window.playAudioTone('alert');
  } else if (scan.type === 'Rejected') {
    fullCard.className = 'rfid-panel-fullcard theme-error';
    badge.innerText = 'ACCESS DENIED';
    nameEl.innerText = 'Unregistered Tag';
    subEl.innerText = scan.message || 'This card is not registered in the database.';
    metaEl.innerText = `UID: ${scan.uid} \u2022 ${timeStr}`;
    window.playAudioTone('alert');
  } else {
    fullCard.className = 'rfid-panel-fullcard theme-idle';
    badge.innerText = 'NOTICE';
    nameEl.innerText = scan.name;
    subEl.innerText = scan.message;
    metaEl.innerText = `${timeStr}`;
    window.playAudioTone('alert');
  }

  const bar = document.getElementById('resultTimeoutFill');
  if (bar) {
    bar.style.animation = 'none';
    bar.offsetHeight; /* trigger reflow */
    bar.style.animation = 'shrinkTimeout 1.5s linear forwards';
  }

  scanDisplayTimeout = setTimeout(() => {
    window.showIdleTapPrompt();
    scanDisplayTimeout = null;
  }, 1500);
};

window.handleOverlayClick = function(e, modalId) {
  if (e.target.id === modalId) {
    if (modalId === 'timeModal') closeTimeModal();
    else if (modalId === 'settingsModal') closeSettingsModal();
    else if (modalId === 'historyModal') closeHistoryModal();
    else if (modalId === 'firstBootModal') dismissFirstBootModal();
  }
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeTimeModal();
    closeSettingsModal();
    closeHistoryModal();
    dismissFirstBootModal();
  }
});

window.escapeHtml = function(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

window.addEventListener('DOMContentLoaded', () => {
  window.initTheme();
  window.pollStatus();
  window.loadAttendanceLog();

  let pollTimer = null;
  let isPollingBusy = false;
  function scheduleNextPoll() {
    const isModalOpen = Boolean(
      document.getElementById('settingsModal')?.classList.contains('active') ||
      document.getElementById('historyModal')?.classList.contains('active') ||
      document.getElementById('timeModal')?.classList.contains('active') ||
      document.getElementById('firstBootModal')?.classList.contains('active')
    );
    const isConsole = (document.getElementById('consoleScreen')?.style.display === 'flex');

    // High-responsiveness adaptive rate:
    // Active session on console screen: 180ms ultra-fast response for instant card tap feedback!
    // Inside modal/settings: 1200ms relaxed rate to save network traffic
    // On entrance screen: 450ms balanced rate
    let delay = 450;
    if (isModalOpen) delay = 1200;
    else if (isConsole) delay = 180;

    pollTimer = setTimeout(async () => {
      if (!isPollingBusy) {
        isPollingBusy = true;
        try {
          await window.pollStatus();
        } catch(e) {
        } finally {
          isPollingBusy = false;
        }
      }
      scheduleNextPoll();
    }, delay);
  }
  scheduleNextPoll();

  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('modalDateTimeInput').value = now.toISOString().slice(0, 16);
  document.getElementById('sessionTitleInput').value = 'Attendance ' + window.formatDate(now.toISOString().slice(0, 10));
});