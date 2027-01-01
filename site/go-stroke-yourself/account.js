(function membership() {
'use strict';
const site = 'https://stroke.thedynamiclinker.com';
const hosted = [site, 'https://gostrokeyourself.com'].includes(location.origin);
const android = window.AndroidAccount, apple = window.webkit?.messageHandlers?.gsyAccount;
const inApp = !!(android || apple);
const here = hosted || inApp;
const pages = ['account','plans','billing','register','login','password'];
const monthlyCents = [10000, 5000, 2500, 2000];
const prices = monthlyCents.map(amount => '$' + amount / 100);
const supportPortal = 'https://billing.stripe.com/p/login/7sY28rbNF43Xe1HfsEew800';
const offers = ['Negotiate', 'Haggle', 'Play hardball'];
let user = null, bill = null, ready = !here, offline = false, pending = false, sequence = 0;
let stage = 0, lastHash = '', timer;
try { stage = Number(sessionStorage.getItem('gsy.offer')) || 0; } catch {}
if (!Number.isInteger(stage) || !prices[stage]) stage = 0;
function setStage(n) {
  stage = n;
  try { sessionStorage.setItem('gsy.offer', String(n)); } catch {}
}
const action = (name, label, css = '') => `<button type="button" class="btn ${css}" data-member="${name}" ${pending?'disabled':''}>${label}</button>`;
const fieldError = () => '<p id="member-error" role="alert"></p>';
const handoff = (text, hash, css = 'solid') => ext(text, site + '/#' + hash, css);
function navBar() {
  const bar = $('members');
  if (!bar) return;
  const [screen, next] = route();
  const fromPlans = screen === 'plans' || (['login','register'].includes(screen) && next === 'plans');
  const back = fromPlans ? '/plans' + (here ? '' : '/' + stage) : '';
  const button = (path,label,style) => {
    const hash = '#' + path + (path === 'account' ? '' : back);
    const current = path === screen ? ' aria-current="page"' : '';
    return `<a class="member-button ${style}" href="${here ? '' : site+'/'}${hash}"${current}>${label}</a>`;
  };
  const actions = user ? button('account','Account','primary') :
    button('login','Log in','login') + button('register','Register','primary');
  bar.innerHTML = `<div class="bar"><a href="#home" class="wordmark" aria-label="Go Stroke Yourself, home"><img alt="" width="38" height="38" src="./icon-192.png"><span>Go Stroke Yourself</span></a>
    <a class="plans-link" href="#plans">Plans</a>${actions}</div>`;
}
function reminder() {
  const box = $('tease');
  if (!box) return;
  if (!user || read('tease', '') !== user.id || ['help','talk','association','password','billing'].includes(route()[0])) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.hidden = false;
  box.innerHTML = `<div><strong>${tone('Your password is still weak as shit, my friend.', 'Your password is still pretty weak, my friend.')}</strong>
    That’s okay. We love you anyway. We’re not going to make you change it. And we’re not just saying that to stroke you. You can do that well enough yourself.
    <div>${go('Change it','password','link')}${action('dismiss','I know','link')}</div></div>`;
}
function tease(form) {
  const entry = form.elements.newPassword || form.elements.password;
  const email = form.elements.email?.value || user?.email || '';
  const pw = entry.value;
  const out = $('strength-note');
  if (!pw || typeof window.zxcvbn !== 'function') { out.textContent = ''; return null; }
  // This estimate stays in the browser. Send the original password only to the account API.
  const estimate = window.zxcvbn(pw.slice(0,72), [email, email.split('@')[0], 'stroke', 'gostrokeyourself']);
  const weak = estimate.score < 3;
  out.textContent = weak
    ? tone('Look, you’re a grown-ass adult. We’ll let you use it. We might make fun of your ass a bit, though. I mean, seriously. That password? Really?',
      'You’re a grown adult. We’ll let you use it. But seriously. That password? Really?')
    : 'Well, there goes our password joke.';
  out.classList.toggle('dubious', weak);
  return weak;
}
function authForm(op, next) {
  const change = op === 'password', join = op === 'register';
  const label = change ? 'Change password' : join ? 'Sign up free' : 'Log in';
  const extra = next === 'plans' ? '/plans' : '';
  return head('Go Stroke Yourself', change ? label : join ? 'Make an account' : 'Log in') +
    `<form id="auth-form" class="sheet" data-op="${op}" data-next="${esc(extra)}">
      ${change ? `<input type="hidden" name="email" autocomplete="username" value="${esc(user.email)}">` :
        `<label for="email">Email</label>
         <input id="email" name="email" autocomplete="username" type="email" autocapitalize="none" spellcheck="false" required>
         ${join?'<small>Your email is your username.</small>':''}`}
      <label for="password">${change?'Current password':'Password'}</label>
      <input id="password" name="password" type="password" autocomplete="${join?'new':'current'}-password" required>
      ${change ? '<label for="new-password">New password</label><input id="new-password" name="newPassword" type="password" autocomplete="new-password" required>' : ''}
      <label class="show-pass"><input type="checkbox" id="show-pass"> Show ${change?'passwords':'password'}</label>
      <p class="muted" aria-live="polite" id="strength-note"></p>
      ${fieldError()}
      <button class="btn solid wide" type="submit" ${pending?'disabled':''}>${pending?'One second…':label}</button>
      ${change?go('Cancel','account','link'):join?go('Already signed up? Log in','login'+extra,'link'):go('New here? Sign up free','register'+extra,'link')}
    </form>
    ${change ? '<p>Changing your password signs you out everywhere else.</p>' :
      `<p class="muted">${g('Your notes stay on this device. You can use the whole app for free without signing up.', 'Accounts store your email and a password hash. Saved items and notes stay on this device. You can use the app without registering.')}</p>
      ${go('Keep going without an account','home','link')}`}`;
}
function freePlan() {
  const hasFree = user && !bill?.hosted && bill?.status === 'free';
  const btn = !here ? handoff('Sign up free','register','paper') : !user ? go('Sign up free','register') : '';
  return `<section class="sheet mint free"><h2>Just a Little Stroke</h2><strong>Free${hasFree?' · Your plan':''}</strong>
    <p>${g('You get the whole thing.','All the jokes, articles, studies and tools are included.')}</p>
    ${btn}${go(user?'Back to the app':'Just use the app','home','link')}</section>`;
}
function statusPanel() {
  if (!bill) return `<p role="status">We couldn’t check your plan. Your stuff’s still here.</p>${action('retry','Try again')}`;
  if (bill.hosted) return `<section class="sheet mint"><strong>Just a Little Stroke · Free app</strong>
    <p>Your account is free, even if you support us.</p>
    ${go('See both plans','plans','link')}</section>
    <section class="sheet yellow"><h2>A Nice Big Stroke</h2>
    <p>${g('Already paying? Stripe keeps track of that. Use the email you paid with to see your receipts, change your card or cancel.', 'Monthly support is billed separately by Stripe. Sign in with your checkout email to manage your subscription, see invoices or cancel.')}</p>
    ${action('portal','Manage or cancel in Stripe','solid wide')}</section>`;
  const test = bill.ready && !bill.live ? '<p><b>Stripe test mode. No real charges.</b></p>' : '';
  const cancel = bill.cancelAt ? 'Ends ' + dayLabel(bill.cancelAt*1000) + '.' : 'Renews monthly until you cancel.';
  const amount = bill.paid ? '$' + (bill.amount / 100).toFixed(bill.amount % 100 ? 2 : 0) : '';
  const current = bill.paid
    ? `<strong>A Nice Big Stroke</strong><p>${amount} a month. ${cancel}</p><p>Thanks for helping pay for this. Seriously.</p>`
    : bill.status === 'free' ? '<strong>Just a Little Stroke · Free</strong>' : '<strong>Check your subscription in Stripe.</strong><p>You still have the whole app.</p>';
  return `<section class="sheet mint">${test}${current}
    ${bill.canManage ? action('portal', 'Manage or cancel in Stripe', 'solid wide') : ''}
    ${bill.status === 'free'?go('See both plans','plans','link'):''}</section>`;
}
function pricesPage() {
  const breaking = tone('You’re breaking my balls, man.', 'You’re killing me, man.');
  const offer = stage < 3 ? action('haggle',offers[stage], 'wide negotiate') : `<p class="punch" tabindex="-1">${breaking}</p>`;
  let pay;
  if (!here) pay = handoff('Keep this price on the website','plans/'+stage,'solid wide');
  else if (offline) pay = action('retry','Reconnect');
  else if (!ready) pay = '<p>Checking your plan…</p>';
  else if (!user) pay = go('Log in to subscribe','login/plans','solid wide') + go('Sign up first','register/plans','link');
  else if (!bill || bill.status !== 'free') pay = go('Check your plan','billing','solid wide');
  else if (!bill.ready) pay = '<p><b>We’re still hooking up Stripe.</b> Keep your money for now.</p>';
  else pay = (!bill.live?'<p><b>Stripe test mode. No real charges.</b></p>':'') +
    action('checkout', 'Continue to Stripe · '+prices[stage]+' a month','solid wide');
  return head('Plans', 'How much?') + `<div class="plans">
    ${freePlan()}
    <section class="sheet yellow paid"><h2>A Nice Big Stroke</h2>
      <div class="offer" aria-live="polite" aria-atomic="true"><p class="price"><strong>${prices[stage]}</strong> a month</p>${offer}</div>
      ${stage===3?`<div class="last-offer">
        <p>${tone('We’re not gonna pull that $19.99 bullshit on you.', 'We’ll spare you the $19.99 nonsense.')} <strong>$20.</strong> A nice round number that isn’t trying to trick you.</p>
        <p>To be honest, we’re not even sure what we sell yet.</p>
        <p>We’re still hooking up the pipes between our bank account and all you lovely people in need of our highly esteemed services.</p>
        <p>So far it’s mostly two guys holding their tools and asking each other, “Is it supposed to bend like that?”</p>
      </div>`:`<p>I made this for my dad. Then I figured I might as well put in a button so you could buy ${tone('shit','stuff')}.</p>
      <p>So you stroke us and we’ll stroke you too. How’s that sound?</p>`}
      <hr>
      <p><b>${prices[stage]} USD every month until you cancel.</b> Same app. No extras. You’re helping us keep it going. Cancel through Stripe.</p>
      ${bill?.hosted ? '<p>Stripe handles monthly support separately. Your app account stays free. Already paying? Check Stripe before starting another subscription.</p>' : ''}
      ${pay}${fieldError()}
      ${here && (bill?.hosted || !user) ? ext('Already paying? Manage or cancel',supportPortal,'link') : ''}
    </section></div>`;
}
function page(k, next) {
  if (k === 'plans') return pricesPage();
  if (!here) return head('Go Stroke Yourself','Account') +
    '<p>Use your browser to log in or sign up. Your notes stay here.</p>' +
    handoff('Open my account', 'account') + go('See plans','plans','link');
  if (offline) return head('Account','Couldn’t get online')+action('retry','Try again','solid')+go('Keep using the app','home','link');
  if (!ready) return '<p role="status">Checking your account…</p>';
  if (!user) return authForm(k === 'register' ? k : 'login',next);
  if (k === 'password') return authForm(k);
  return head('Go Stroke Yourself',k === 'billing'?'Billing':'Account') + `<p class="address">${esc(user.email)}</p>` +
    statusPanel() + fieldError() + `<div class="actions">${go('Change password','password')}${action('logout','Log out')}</div>`+
    go('Back to the app','home','link');
}
function problem(code) {
  const errors = {
    invalid_email: 'Check the email address.',
    invalid_password: 'Pick a password between 1 and 1,024 bytes. Even one letter works.',
    invalid_credentials: 'That email and password didn’t work together.',
    registration_failed: 'Couldn’t sign up with that address. Already have an account? Try logging in.',
    rate_limited: 'Too many tries. Give it 15 minutes and try again.',
    sign_in_required: 'Log in again to continue.',
    billing: 'Couldn’t confirm with Stripe. Check your plan before trying again.',
    unavailable: 'Couldn’t reach your account. Try again in a bit.'
  };
  const message = errors[code] || errors.unavailable;
  const alert = $('member-error');
  if (!alert) return notice(message);
  alert.textContent = message;
  alert.scrollIntoView({block:'nearest'});
}
// Native code owns the session cookie. The packaged page gets JSON only.
let callId = 0, billingReturn = false;
const requests = new Map();
if (inApp) window.gsyAccountReply = (id, status, text) => {
  const req = requests.get(id);
  if (!req) return;
  requests.delete(id);
  clearTimeout(req.timeout);
  try {
    const data = JSON.parse(text);
    if (status !== 200) throw Error(req.path.startsWith('billing/') ? status === 401 ? 'sign_in_required' : 'billing' : data.error);
    req.resolve(data);
  } catch (error) { req.reject(error); }
};
function deviceAPI(path, body) {
  return new Promise((resolve, reject) => {
    const id = ++callId;
    const timeout = setTimeout(()=>{
      requests.delete(id);
      reject(Error('unavailable'));
    }, 35000);
    requests.set(id,{resolve,reject,path,timeout});
    const input = JSON.stringify({id,path,body});
    try {
      if (android) android.request(input);
      else apple.postMessage(input);
    } catch (e) {
      requests.delete(id);
      clearTimeout(timeout);
      reject(e);
    }
  });
}
async function api(path, body) {
  if (inApp) return deviceAPI(path,body);
  const res = await fetch('/api/'+path, {
    credentials:'same-origin', redirect:'error', cache:'no-store',
    ...(body ? {method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {})
  });
  const data = await res.json();
  if (!res.ok) throw Error(path.startsWith('billing/') ? res.status === 401 ? 'sign_in_required' : 'billing' : data.error);
  return data;
}
const accountPage = () => pages.includes(route()[0]);
function refreshUI() {
  navBar();
  reminder();
  if (accountPage()) render(true);
}
async function refreshMember() {
  if (!here || pending) return;
  const ticket = ++sequence;
  let next;
  try { next = (await api('account/me')).user; }
  catch {
    if (ticket === sequence) {
      offline = true;
      ready = true;
      user = bill = null;
      refreshUI();
    }
    return;
  }
  const status = next ? await api('billing/status').catch(()=>null) : null;
  if (ticket !== sequence) return;
  offline = false;
  ready = true;
  user = next;
  bill = status;
  refreshUI();
}
function disable(value) {
  pending = value;
  for (const el of document.querySelectorAll('#auth-form button,[data-member]')) el.disabled = value;
}
function restore(form) {
  if (!form || !$('auth-form') || form.dataset.op !== $('auth-form').dataset.op) return;
  for (const input of form.querySelectorAll('input[name]')) $('auth-form').elements[input.name].value = input.value;
  tease($('auth-form'));
}
function mount() {
  navBar();
  reminder();
  if (lastHash !== location.hash) {
    lastHash = location.hash;
    if (here && ['account','billing'].includes(route()[0]) && user && !pending) refreshMember();
  }
}
document.addEventListener('input', event => {
  const form = event.target.closest('#auth-form');
  if (!form) return;
  if (event.target.id === 'show-pass') {
    for (const input of form.querySelectorAll('input[name$="assword"]')) input.type = event.target.checked ? 'text' : 'password';
  }
  clearTimeout(timer);
  timer = setTimeout(()=>{ if (form.isConnected) tease(form); }, 350);
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'auth-form') return;
  event.preventDefault();
  if (pending || !here) return;
  stop();
  const {op, next} = form.dataset;
  const body = Object.fromEntries(new FormData(form));
  if (op === 'password') delete body.email;
  const weak = tease(form);
  const initial = location.hash;
  ++sequence;
  disable(true);
  try {
    const result = await api('account/'+op, body);
    user = result.user;
    form.reset();
    write('tease', weak ? user.id : '');
    bill = await api('billing/status').catch(()=>null);
    notice(op === 'password' ? 'Password changed.' : op === 'register' ? 'You’re in. The whole app is free.' : 'You’re logged in.');
    if (location.hash === initial) location.hash = next ? 'plans' : 'account';
    disable(false);
    refreshUI();
  } catch (error) {
    problem(error.message);
  } finally { disable(false); }
});
document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-member]');
  if (!button || pending) return;
  const key = button.dataset.member;
  stop();
  if (key === 'haggle' && stage < 3) {
    setStage(stage+1);
    render(true);
    const focus = document.querySelector('.negotiate,.punch');
    focus?.focus({preventScroll:true});
    focus?.closest('.offer')?.scrollIntoView({block:'nearest'});
    return;
  }
  if (!here) return;
  if (key === 'dismiss') {
    write('tease','');
    reminder();
    return;
  }
  if (key === 'retry') return refreshMember();
  if (!['logout','checkout','portal'].includes(key)) return;
  const initial = location.hash;
  ++sequence;
  disable(true);
  try {
    if (key === 'logout') {
      await api('account/logout',{});
      user = bill = null;
      write('tease','');
      setStage(0);
      notice('You’re logged out.');
      if (location.hash === initial) location.hash = 'home';
      refreshUI();
      return;
    }
    const checkout = key === 'checkout';
    const result = await api('billing/'+key, checkout ? {stage, expectedCents:monthlyCents[stage]} : {});
    const destination = new URL(result.url);
    const allowed = checkout ? (bill?.hosted ? 'https://buy.stripe.com' : 'https://checkout.stripe.com') : 'https://billing.stripe.com';
    if (destination.origin !== allowed || destination.username || destination.password) throw Error('billing');
    if (location.hash !== initial) return;
    if (inApp) {
      // Both system browsers require a deliberate user tap to open an outside site.
      const line = $('member-error');
      if (!line) return;
      line.innerHTML = ext(checkout?'Open Stripe checkout':'Open Stripe billing',destination.href,'solid wide');
      line.querySelector('a').addEventListener('click',()=>{billingReturn=true;});
      line.scrollIntoView({block:'nearest'});
    } else location.assign(destination.href);
  } catch (error) {
    disable(false);
    if (error.message === 'sign_in_required' || error.message === 'billing') await refreshMember();
    problem(error.message);
  } finally { disable(false); }
});
function initialOffer() {
  // The static mirrors send the selected price along when sign-in opens on the website.
  const match = /^#((?:(?:login|register)\/)?plans)\/([0-3])$/.exec(location.hash);
  if (match) {
    setStage(Number(match[2]));
    history.replaceState(history.state, '', '#' + match[1]);
  }
}
initialOffer();
window.addEventListener('hashchange', initialOffer);
window.addEventListener('pageshow',e=>{ if (e.persisted) refreshMember(); });
window.addEventListener('online',()=>{ if (offline) refreshMember(); });
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && billingReturn) {
    billingReturn = false;
    location.hash = 'billing';
    refreshMember();
  }
});
window.members = {page, mount, restore, hosted,
  links: () => go('Plans','plans','link') + (here ? go('Account','account','link') : handoff('Account','account','link'))
};
document.addEventListener('DOMContentLoaded',refreshMember);
})();
