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
const handlers = Object.fromEntries(['solo','create','join','input','pause','resume','leave','rematch']
  .map(name => [name, (...args) => controller[name](...args)]));
const view = createView({...handlers, share:shareInvite, copy:copyInvite});
const bestKey = 'touchris2.personalBest';
let savedBest = 0;
try { savedBest = Number(localStorage.getItem(bestKey)); } catch { /* Storage may be disabled. */ }
controller = makeController(view, {
  best: savedBest,
  recordBest(score) {
    try {
      const previous = Number(localStorage.getItem(bestKey));
      localStorage.setItem(bestKey, String(Math.max(score, Number.isSafeInteger(previous) ? previous : 0)));
    } catch { /* Keep the current session's record when storage is unavailable. */ }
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
