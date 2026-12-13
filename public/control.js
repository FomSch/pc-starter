const $ = selector => document.querySelector(selector);
let state = null;
let pending = false;
let toastTimer;
function notify(message) { const toast = $('.toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 4500); }
function time(value) { return value ? new Date(value).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'medium' }) : '—'; }
function render(data) {
  state = data;
  const pc = data.pc || 'unknown';
  const busy = data.operation && data.operation !== 'idle';
  const labels = { online: 'Online', offline: 'Offline', unknown: 'Unbekannt' };
  const remote = { ready: 'Erreichbar', unavailable: 'Nicht erreichbar', unknown: 'Unbekannt', unconfigured: 'Nicht eingerichtet' };
  $('#status-label').textContent = labels[pc] || 'Unbekannt';
  $('#status-pill').classList.toggle('online', pc === 'online');
  $('#state-title').textContent = busy ? (data.operation === 'starting' ? 'PC startet …' : 'PC fährt herunter …') : ({ online: 'Dein PC ist erreichbar', offline: 'PC nicht erreichbar', unknown: 'Status unbekannt' }[pc] || 'Status unbekannt');
  $('#state-description').textContent = busy ? 'Das Signal wurde gesendet. Der Status wird weiter geprüft.' : ({ online: 'Der PC antwortet auf die Netzwerkprüfung.', offline: 'Der PC antwortet nicht auf Ping. Das beweist nicht, dass er ausgeschaltet ist.', unknown: 'Die Prüfung ist fehlgeschlagen. Bitte erneut versuchen.' }[pc] || 'Bitte erneut prüfen.');
  $('#checked-at').textContent = time(data.checkedAt);
  $('#remote-status').textContent = remote[data.remote] || 'Unbekannt';
  $('#remote-state').textContent = remote[data.remote] || 'Unbekannt';
  $('#ping-state').textContent = labels[pc] || 'Unbekannt';
  $('#start').disabled = pending || busy || pc !== 'offline';
  $('#shutdown').disabled = pending || busy || pc !== 'online';
  $('#server-state').textContent = 'Erreichbar';
  $('#service-status').textContent = 'STEUERUNG ERREICHBAR';
}
async function request(url, options) { const response = await fetch(url, options); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'request_failed'); return data; }
async function refresh() {
  try { render(await request('/api/control/status')); }
  catch (_) { state = null; render({ pc: 'unknown', remote: 'unknown' }); $('#server-state').textContent = 'Nicht erreichbar'; $('#service-status').textContent = 'VERBINDUNG UNTERBROCHEN'; }
}
async function activity() {
  try {
    const data = await request('/api/control/activity'); const container = $('#events'); container.replaceChildren();
    if (!data.events.length) { container.textContent = 'Noch keine Aktivitäten vorhanden.'; container.className = 'section-copy'; return; }
    data.events.slice(0, 8).forEach(event => { const row = document.createElement('div'); row.className = 'event'; const dot = document.createElement('span'); dot.className = 'event-dot'; const detail = document.createElement('div'); const title = document.createElement('strong'); title.textContent = event.message; const stamp = document.createElement('small'); stamp.textContent = time(event.timestamp); detail.append(title, stamp); row.append(dot, detail); container.append(row); });
  } catch (_) { $('#events').textContent = 'Verlauf nicht verfügbar.'; }
}
async function action(name) {
  if (pending) return;
  if (name === 'shutdown' && !confirm('PC wirklich herunterfahren?')) return;
  if (name === 'start' && !confirm('PC starten? Wenn er läuft, aber nicht auf Ping antwortet, kann der gleiche Impuls ihn herunterfahren.')) return;
  pending = true; if (state) render(state);
  try { const result = await request('/api/control/' + name, { method: 'POST' }); render(result); notify('Signal gesendet. Der Status wird geprüft.'); }
  catch (error) { notify(({ already_online: 'Der PC ist bereits erreichbar.', already_offline: 'Der PC ist bereits offline.', status_unknown: 'Der Status ist unbekannt. Kein Signal gesendet.', operation_in_progress: 'Eine Aktion läuft bereits.' })[error.message] || 'Aktion fehlgeschlagen. Bitte erneut prüfen.'); }
  finally { pending = false; await refresh(); await activity(); }
}
$('#start').addEventListener('click', () => action('start'));
$('#shutdown').addEventListener('click', () => action('shutdown'));
$('#ping').addEventListener('click', async () => { await refresh(); await activity(); });
refresh(); activity(); setInterval(() => { refresh(); activity(); }, 5000);
