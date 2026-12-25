import { createView } from './view.js';
import { makeController } from './controller.js';

let controller;
const native = /(?:LanternDuelNative|Touchris2Native)\//.test(navigator.userAgent);
async function copyInvite() {
  const info = controller.shareInfo();
  if (!info) return;
  try {
    await navigator.clipboard.writeText(info.url);
    view.message('Invite link copied.');
  } catch {
    window.prompt('Copy your room link', info.url);
  }
}
async function shareInvite() {
  const info = controller.shareInfo();
  if (!info) return;
  if (native) {
    location.assign('lantern-share://invite/' + info.code);
  } else if (navigator.share) {
    try {await navigator.share({ title:'TouchRis 2', text:'Play TouchRis 2 with me!', url:info.url });}
    catch (error) {if (error?.name !== 'AbortError') await copyInvite();}
  } else await copyInvite();
}
const handlers = Object.fromEntries(['solo','computer','create','join','input','pause','resume','leave','rematch']
  .map(name => [name, (...args) => controller[name](...args)]));
const view = createView({...handlers, share:shareInvite, copy:copyInvite});
const duelBestKey = 'touchris2.personalBest';
const soloBestKey = 'touchris2.soloBest';
function readBest(key) {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch { return 0; }
}
controller = makeController(view, {
  best: readBest(duelBestKey),
  soloBest: readBest(soloBestKey),
  recordBest(score, mode) {
    const key = mode === 'solo' ? soloBestKey : duelBestKey;
    try {
      localStorage.setItem(key, String(Math.max(score, readBest(key))));
    } catch { /* Keep the session record when storage is unavailable. */ }
  }
});
view.home();
const url = new URL(location.href);
const initialCode = url.searchParams.get('room');
if (initialCode) {
  const code = initialCode.toUpperCase().trim();
  // An invite preview or someone opening an old link should never silently take the other seat.
  if (/^[A-HJ-NP-Z2-9]{8}$/.test(code)) view.setLinkCode(code);
  else view.message('That room link is incomplete.');
}
window.lanternBack = () => {
  if (view.dismissOverlay()) return true;
  return controller.back();
};
setInterval(() => controller.step(), 90);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) controller.pause();
});
window.addEventListener('pagehide', event => {
  if (!event.persisted) controller.leave();
});
if (!native && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
