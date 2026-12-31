import { qrcode } from './qr.js';

const byId = id => document.getElementById(id);
const draft = byId('draft');
const grug = byId('grug');
const launch = byId('launch');
const status = byId('status');
const share = byId('share');
const show = byId('show');
const dialog = document.querySelector('dialog');
const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const android = /Android/i.test(navigator.userAgent);
const words = (simple, normal) => grug.checked ? simple : normal;
const url = () => 'https://ld0.org/wobot/#prompt=' + encodeURIComponent(draft.value.trim());
const preference = 'wobot.grug';
const labels = Array.from(document.querySelectorAll('[data-normal]'), el => [el, el.textContent]);
try { grug.checked = localStorage.getItem(preference) !== 'off'; } catch { /* tab only */ }

function refresh() {
  const text = draft.value.trim();
  launch.href = 'wobot://open' + (text ? '?prompt=' + encodeURIComponent(text) : '');
  byId('clear').hidden = !draft.value;
  byId('copy').disabled = show.disabled = share.disabled = !text;
  status.textContent = '';
}

function translate() {
  for (const [el, label] of labels) el.textContent = words(label, el.dataset.normal);
  draft.placeholder = words('Set timer for 10 minutes', 'Set a timer for 10 minutes');
  if (!apple && !android) {
    byId('help').textContent = words(
      'Make QR. Scan with phone. Check words before start. Anyone with QR or link can read words.',
      'Scan with your phone, then review the task in Wobot. Anyone with the link or QR code can read your draft.');
  }
  refresh();
}

// Keep the draft out of HTTP requests, persistent storage and the browser history entry.
function readDraft() {
  if (!location.hash.startsWith('#prompt=')) return;
  const value = new URLSearchParams(location.hash.slice(1)).get('prompt');
  try { history.replaceState(null, '', location.pathname); } catch { /* embedded browser */ }
  if (value.length > draft.maxLength) {
    status.textContent = words('Too long. Use 1,000 characters or less.', 'This draft exceeds the 1,000-character limit.');
    return;
  }
  draft.value = value;
  refresh();
}

launch.hidden = !android && !apple;
show.classList.toggle('primary', launch.hidden);
if (apple) byId('phone').before(byId('apple'));
share.hidden = typeof navigator.share !== 'function';
translate();
readDraft();
window.addEventListener('hashchange', readDraft);
draft.addEventListener('input', refresh);
grug.addEventListener('change', () => {
  try { localStorage.setItem(preference, grug.checked ? 'on' : 'off'); } catch { /* tab only */ }
  translate();
});
byId('clear').addEventListener('click', () => {
  draft.value = '';
  refresh();
  draft.focus();
});
byId('copy').addEventListener('click', async () => {
  const link = url();
  try {
    await navigator.clipboard.writeText(link);
    status.textContent = words('Link copied.', 'Draft link copied.');
  } catch {
    window.prompt(words('Copy this link', 'Copy the draft link manually'), link);
  }
});
share.addEventListener('click', async () => {
  try {
    await navigator.share({ title: 'Wobot', url: url() });
  } catch (error) {
    if (error.name !== 'AbortError')
      status.textContent = words('Cannot share. Copy link.', 'Sharing failed. Use Copy link instead.');
  }
});
show.addEventListener('click', () => {
  const link = url();
  if (link.length > 1300) {
    status.textContent = words('Too big for QR. Copy link.', 'The draft is too large for a readable QR code. Use Copy link or shorten it.');
    return;
  }
  const qr = qrcode(0, 'M');
  qr.addData(link, 'Byte');
  qr.make();
  const edge = qr.getModuleCount();
  const canvas = byId('code');
  const scale = 6;
  canvas.width = canvas.height = (edge + 8) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'black';
  for (let y = 0; y < edge; y++) {
    for (let x = 0; x < edge; x++) {
      if (qr.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
    }
  }
  dialog.showModal();
});
dialog.addEventListener('close', () => { byId('code').width = 0; });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* usable without offline cache */ });
}

// Avoid offering a broken installer during the first rollout, including on offline PWA launches.
for (const link of document.querySelectorAll('a[download$=".apk"]')) {
  const href = link.href;
  fetch(href, {method:'HEAD', cache:'no-store'}).then(response => {
    if (response.status !== 404) return;
    link.removeAttribute('href');
    link.setAttribute('aria-disabled', 'true');
    link.lastElementChild.textContent = 'Build pending';
  }).catch(() => {});
}
