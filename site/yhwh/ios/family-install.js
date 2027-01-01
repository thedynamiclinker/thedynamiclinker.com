(() => {
  'use strict';

  const storageKey = 'ld0.coo.family';
  const summary = document.getElementById('family-status');
  const installs = [];
  const journal = 'yhwh-journal';
  const paired = new Map([
    ['we-board', ['We Board', 'keyboard']],
    ['yhwh-health', ['YHWH Health · Original', 'widget']],
    ['yhwh-helth', ['YHWH Helth', 'share extension']],
  ]);

  for (const link of document.querySelectorAll('.family-install[data-app]')) {
    const slug = link.dataset.app;
    if (slug === journal || !/^[a-z0-9-]+$/.test(slug)) continue;
    const status = document.querySelector(`[data-install-status="${slug}"]`);
    const label = slug === 'yhwh-helth' ? 'Install YHWH Helth' : link.textContent;
    installs.push({ link, slug, status, label, fallback: link.href });
    link.textContent = 'Install help';
  }

  function announce(message) {
    if (summary) summary.textContent = message;
  }

  function familyToken() {
    const allowed = location.origin === 'https://ld0.org' && location.pathname === '/yhwh/ios/';
    if (location.hash.startsWith('#family=')) {
      const token = location.hash.slice('#family='.length);
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* page only */ }
      if (!allowed || !/^[a-f0-9]{32}$/.test(token)) {
        announce('This family invite is invalid. Open the original invite link.');
        return null;
      }
      return token;
    }
    if (!allowed) return null;
    try {
      const saved = localStorage.getItem(storageKey);
      return /^[a-f0-9]{32}$/.test(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  function releaseExpiry(release) {
    if (!release || typeof release.build !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(release.build) ||
        release.build.includes('..') || typeof release.expires !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(release.expires)) return NaN;
    const expiry = Date.parse(release.expires);
    if (!Number.isFinite(expiry) ||
        new Date(expiry).toISOString().slice(0, 19) !== release.expires.slice(0, 19)) return NaN;
    return expiry;
  }

  // Safari hands off one manifest per tap. A request is not proof of installation.
  // Only remember build IDs here. Each publisher still owns its own invite and link.
  function setupUpdates() {
    const byId = name => document.getElementById('update-' + name);
    const toggle = byId('all');
    if (!toggle?.addEventListener) return () => {};
    const panel = byId('queue');
    const next = byId('next');
    const back = byId('back');
    const skip = byId('skip');
    const review = byId('review');
    const icon = byId('icon');
    const ready = new Map();
    const requested = new Map();
    const key = slug => 'ld0.coo.requested.' + slug;
    let queue = [];
    let position = 0;

    function wasRequested({ slug, build }) {
      try { return localStorage.getItem(key(slug)) === build || requested.get(slug) === build; }
      catch { return requested.get(slug) === build; }
    }

    function show() {
      const item = queue[position];
      byId('progress').textContent = item
        ? `App ${position + 1} of ${queue.length}`
        : `${ready.size} signed ${ready.size === 1 ? 'app' : 'apps'} available`;
      byId('name').textContent = item ? item.name : queue.length ? 'Review complete' : 'All builds already requested';
      icon.hidden = !item?.src;
      if (item?.src) icon.src = item.src;
      back.disabled = position === 0;
      next.hidden = skip.hidden = !item;
      review.hidden = !!item && queue.length === ready.size;
      next.textContent = item && wasRequested(item) ? 'Retry' : 'Install';
      if (item) next.setAttribute('aria-label', next.textContent + ' ' + item.name);
      byId('note').textContent = item
        ? 'New apps are included. Confirm each in iOS or tap Skip. Use Back to retry.'
        : 'Check your Home Screen to confirm installation. This page remembers requests and shows new builds next time.';
    }

    function start(all = false) {
      queue = [...ready.values()].filter(item => item.expires > Date.now() && (all || !wasRequested(item)));
      position = 0;
      show();
    }

    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
      toggle.textContent = panel.hidden ? 'Review individually' : 'Close';
      if (!panel.hidden) start();
    });
    review.addEventListener('click', () => start(true));
    back.addEventListener('click', () => { if (position) position--; show(); });
    skip.addEventListener('click', () => { if (queue[position]) position++; show(); });
    next.addEventListener('click', () => {
      const item = queue[position];
      if (!item) return;
      // Keep the original link's expiry check and the user's tap in the same event.
      if (ready.get(item.slug) !== item) return start();
      item.link.click();
      if (queue[position] === item) position++;
      show();
    });

    return (link, release) => {
      const slug = link.dataset.app;
      const expires = releaseExpiry(release);
      if (expires > Date.now() && link.href.startsWith('itms-services:')) {
        const previous = ready.get(slug);
        if (previous?.build === release.build && previous.expires === expires) return;
        const card = link.closest('article');
        ready.set(slug, {
          link, slug, build: release.build, expires,
          name: card.querySelector('h2').textContent.trim(),
          src: card.querySelector('.app img')?.src,
        });
        link.onclick = event => {
          const item = ready.get(slug);
          if (!item || event.defaultPrevented || item.expires <= Date.now()) return;
          requested.set(slug, item.build);
          try { localStorage.setItem(key(slug), item.build); } catch { /* This visit only. */ }
        };
      } else if (!ready.delete(slug)) return;
      toggle.hidden = !ready.size;
      if (!ready.size) {
        panel.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        toggle.textContent = 'Review individually';
      } else if (!panel.hidden) start();
    };
  }
  const updateQueue = setupUpdates();

  // The web page cannot see installed versions. Let iOS open the native panel
  // without putting credentials or commands in a custom URL. Transfer an invite
  // only on the owner's explicit copy action after this publisher responded.
  function setupWobot() {
    const element = id => document.getElementById(id);
    const install = element('get-wobot');
    if (!install?.addEventListener || location.origin !== 'https://ld0.org' ||
        location.pathname !== '/yhwh/ios/' || window.top !== window) return () => {};
    const help = () => {
      if (location.hash === '#setup-updates') element('update-guide').open = true;
    };
    help();
    window.addEventListener('hashchange', help);
    const wobot = installs.find(row => row.slug === 'wobot')?.link;
    install.addEventListener('click', () => {
      if (!install.hidden && wobot?.href.startsWith('itms-services:')) wobot.click();
    });
    const result = element('copy-result');
    const sources = new Map();
    for (const key of ['family', 'journal']) {
      element('copy-' + key).addEventListener('click', async event => {
        const source = sources.get(key);
        if (!event.isTrusted || !source) return;
        if (source.until <= Date.now()) {
          result.textContent = 'Check again for a current signed release.';
          return;
        }
        try {
          await navigator.clipboard.writeText('https://ld0.org/yhwh/ios/#' + key + '=' + source.invite);
          result.textContent = 'Private invite copied. Open Wobot and tap Paste in App updates.';
        } catch {
          result.textContent = 'Copy your original private invite instead, then paste it in Wobot.';
        }
      });
    }
    return (key, invite, until) => {
      if (key === 'family') {
        install.hidden = !wobot?.href.startsWith('itms-services:');
        element('find-wobot').hidden = !install.hidden;
        install.textContent = wobot?.textContent || 'Install Wobot';
      }
      if (/^[a-f0-9]{32}$/.test(invite) && until > Date.now()) sources.set(key, {invite, until});
      else sources.delete(key);
      element('copy-' + key).hidden = !sources.has(key);
      element('invite-copy').hidden = !sources.size;
      result.textContent = sources.size ? '' : 'Open your original invite in Safari to enable copying.';
    };
  }
  const setInvite = setupWobot();

  // The personal journal and the other family apps have separate publishers.
  // Never use a family catalog entry or an unsigned download for this install.
  function setupJournal(hasFamily) {
    const link = document.querySelector(`.family-install[data-app="${journal}"]`);
    if (!link) return;
    const status = document.querySelector(`[data-install-status="${journal}"]`);
    const key = 'ld0.coo.journal';
    const allowed = location.origin === 'https://ld0.org' && location.pathname === '/yhwh/ios/';
    let invite, expires, revision = 0;
    function disable(message) {
      setInvite('journal', null, 0);
      link.removeAttribute('href');
      updateQueue(link, null);
      link.setAttribute('aria-disabled', 'true');
      link.textContent = 'YHWH Health';
      status.textContent = message;
    }
    async function refresh() {
      const current = ++revision;
      if (location.hash.startsWith('#journal=')) {
        invite = location.hash.slice('#journal='.length);
        try {
          history.replaceState(history.state, '', location.pathname + location.search);
        } catch {
          location.replace('#yhwh-journal');
        }
        document.getElementById(journal).scrollIntoView();
        if (!allowed || !/^[a-f0-9]{32}$/.test(invite)) {
          invite = null;
          disable('Open the original YHWH Health invite on ld0.org.');
          return;
        }
      } else if (allowed && invite === undefined) {
        try { invite = localStorage.getItem(key); } catch { /* Private browsing. */ }
      }
      if (!allowed || !/^[a-f0-9]{32}$/.test(invite)) return;
      if (!hasFamily) {
        announce('Your YHWH Health invite is separate from other family apps.');
        const retry = document.getElementById('recheck');
        if (retry) retry.hidden = false;
      }
      disable('Checking the private release…');
      const base = `https://yhwh-health-ios.rskottap.workers.dev/${invite}/`;
      try {
        const response = await fetch(base + 'releases.json', {
          cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer'
        });
        if (!response.ok) throw new Error();
        const release = (await response.json())?.apps?.[journal];
        if (current !== revision) return;
        expires = releaseExpiry(release);
        if (!Number.isFinite(expires) || !/^[1-9]\d*-r[1-9]\d*$/.test(release.build)) throw new Error();
        try { localStorage.setItem(key, invite); } catch { /* Use this page only. */ }
        if (expires <= Date.now()) return disable('Signing expired. A renewed build is needed.');
        const manifest = `${base}${journal}/${release.build}/manifest.plist`;
        link.href = 'itms-services://?action=download-manifest&url=' + encodeURIComponent(manifest);
        link.removeAttribute('aria-disabled');
        link.textContent = 'Install YHWH Health';
        status.textContent = 'Ready for registered iPhones.';
        updateQueue(link, release);
        setInvite('journal', invite, expires);
      } catch {
        if (current === revision) disable('Private release unavailable. Check the invite or try again later.');
      }
    }
    link.addEventListener('click', event => {
      if (expires <= Date.now()) {
        event.preventDefault();
        disable('Signing expired. A renewed build is needed.');
      }
    });
    window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
    window.addEventListener('hashchange', () => { if (location.hash.startsWith('#journal=')) refresh(); });
    refresh();
    return refresh;
  }

  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#family=')) location.reload();
  });
  const token = familyToken();
  const refreshJournal = setupJournal(!!token);
  const retry = document.getElementById('recheck');
  if (refreshJournal) retry?.addEventListener?.('click', refreshJournal);
  if (!token || !installs.length) return;
  const base = `/yhwh/ios/family/${token}/`;
  let releases = {};
  let checking = false;

  function render(unavailable = false) {
    let ready = 0, until = 0;
    const waiting = [];
    for (const { link, slug, status, label, fallback } of installs) {
      const release = releases[slug];
      const expiry = releaseExpiry(release);
      const available = expiry > Date.now();
      // Keep the web app usable while its native edition awaits signing.
      const signedOnly = link.closest?.('[data-signed-only]');
      if (signedOnly) signedOnly.hidden = !available;
      let message;
      if (available) {
        const manifest = `https://ld0.org${base}${slug}/${release.build}/manifest.plist`;
        link.href = 'itms-services://?action=download-manifest&url=' + encodeURIComponent(manifest);
        link.textContent = label;
        message = 'Ready for registered devices.';
        // Safari remembers requests, but can't tell whether iOS completed an install.
        if (link.dataset.updateLabel) {
          let previous;
          try { previous = localStorage.getItem('ld0.coo.requested.' + slug); } catch { /* Optional. */ }
          if (previous && previous !== release.build) {
            link.textContent = link.dataset.updateLabel;
            message = 'A new signed build is available.';
          } else if (previous) {
            message = 'You requested this build. Tap again to reinstall.';
          }
        }
        until = Math.max(until, expiry);
        ready++;
      } else {
        link.href = fallback;
        link.textContent = 'Install help';
        if (unavailable) message = 'Release status unavailable. See Install help.';
        else if (Number.isFinite(expiry)) message = 'Signing expired. Open Install help to renew.';
        else if (!release && paired.has(slug)) {
          const [name, extension] = paired.get(slug);
          link.href = 'todo/#extensions';
          link.textContent = 'Signing help';
          waiting.push(name);
          message = `Waiting for Apple profiles for the app and its ${extension}. No action needed on this phone.`;
        } else message = 'Awaiting a signed build. See Install help.';
      }
      updateQueue(link, release);
      if (status) status.textContent = message;
    }
    setInvite('family', token, until);
    announce(unavailable
      ? 'The family release list is unavailable. See Install help or try again later.'
      : `${ready} of ${installs.length} family apps ready for registered devices.` +
        (waiting.length ? ' Waiting for signing — ' + waiting.join(', ') + '.' : ''));
  }

  async function checkReleases() {
    if (checking) return;
    checking = true;
    if (retry) retry.disabled = true;
    try {
      const response = await fetch(base + 'releases.json', { cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error();
      const catalog = await response.json();
      if (!catalog?.apps || typeof catalog.apps !== 'object' || Array.isArray(catalog.apps)) {
        throw new Error();
      }
      if (installs.some(({slug}) => releaseExpiry(catalog.apps[slug]) > Date.now())) {
        try { localStorage.setItem(storageKey, token); } catch { /* page only */ }
      }
      releases = catalog.apps;
      render();
    } catch {
      releases = {};
      render(true);
    } finally {
      checking = false;
      if (retry) retry.disabled = false;
    }
  }

  for (const { link, slug } of installs) {
    link.addEventListener('click', event => {
      if (link.href.startsWith('itms-services:') && releaseExpiry(releases[slug]) <= Date.now()) {
        event.preventDefault();
        render();
      }
    });
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) checkReleases();
  });
  if (retry) {
    retry.hidden = false;
    retry.addEventListener?.('click', checkReleases);
  }
  checkReleases();
})();
