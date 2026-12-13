const statusLabel = document.querySelector('#status-label');
const pill = document.querySelector('#status-pill');
const title = document.querySelector('#state-title');
const description = document.querySelector('#state-description');
const toast = document.querySelector('.toast');
let toastTimer;
function notify(message) { toast.textContent = message; toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 3000); }
function setState(online) { statusLabel.textContent = online ? 'Online' : 'Offline'; pill.classList.toggle('online', online); title.textContent = online ? 'Dein PC ist bereit' : 'Im Ruhemodus'; description.textContent = online ? 'Dein PC ist erreichbar und bereit für dich.' : 'Dein PC ist momentan nicht erreichbar. Starte ihn, wenn du ihn brauchst.'; notify(online ? 'Vorschau: PC gestartet' : 'Vorschau: PC heruntergefahren'); }
document.querySelector('#start').addEventListener('click', () => setState(true));
document.querySelector('#shutdown').addEventListener('click', () => setState(false));
document.querySelectorAll('.copy').forEach(button => button.addEventListener('click', async () => { try { await navigator.clipboard.writeText(button.dataset.copy); notify('Adresse kopiert'); } catch { notify('Kopieren nicht möglich — Adresse bitte markieren.'); } }));

document.querySelector('#ping').addEventListener('click', () => notify('Vorschau: Statusprüfung simuliert'));
