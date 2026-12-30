(() => {
  'use strict';

  const storageKey = 'ld0.coo.family';
  const summary = document.getElementById('family-status');
  const installs = [];
  const journal = 'yhwh-journal';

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
      try {
        if (!localStorage.getItem(storageKey)) localStorage.setItem(storageKey, token);
      } catch { /* page only */ }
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
      link.removeAttribute('href');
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
        try { localStorage.setItem(key, invite); } catch { /* Use this page only. */ }
      } else if (allowed && invite === undefined) {
        try { invite = localStorage.getItem(key); } catch { /* Private browsing. */ }
      }
      if (!allowed || !/^[a-f0-9]{32}$/.test(invite)) return;
      if (!hasFamily) announce('Your YHWH Health invite is separate from other family apps.');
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
        if (expires <= Date.now()) return disable('Signing expired. A renewed build is needed.');
        const manifest = `${base}${journal}/${release.build}/manifest.plist`;
        link.href = 'itms-services://?action=download-manifest&url=' + encodeURIComponent(manifest);
        link.removeAttribute('aria-disabled');
        link.textContent = 'Install YHWH Health';
        status.textContent = 'Ready for registered iPhones.';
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
  }

  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#family=')) location.reload();
  });
  const token = familyToken();
  setupJournal(!!token);
  if (!token || !installs.length) return;
  const base = `/yhwh/ios/family/${token}/`;
  let releases = {};

  function render(unavailable = false) {
    let ready = 0;
    for (const { link, slug, status, label, fallback } of installs) {
      const release = releases[slug];
      const expiry = releaseExpiry(release);
      let message;
      if (expiry > Date.now()) {
        const manifest = `https://ld0.org${base}${slug}/${release.build}/manifest.plist`;
        link.href = 'itms-services://?action=download-manifest&url=' + encodeURIComponent(manifest);
        link.textContent = label;
        message = 'Ready for registered devices.';
        ready++;
      } else {
        link.href = fallback;
        link.textContent = 'Install help';
        if (unavailable) message = 'Release status unavailable. See Install help.';
        else if (Number.isFinite(expiry)) message = 'Signing expired. Open Install help to renew.';
        else message = 'Awaiting a signed build. See Install help.';
      }
      if (status) status.textContent = message;
    }
    announce(unavailable
      ? 'The family release list is unavailable. See Install help or try again later.'
      : `${ready} of ${installs.length} family apps ready for registered devices.`);
  }

  async function checkReleases() {
    try {
      const response = await fetch(base + 'releases.json', { cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error();
      const catalog = await response.json();
      if (!catalog?.apps || typeof catalog.apps !== 'object' || Array.isArray(catalog.apps)) {
        throw new Error();
      }
      try { localStorage.setItem(storageKey, token); } catch { /* page only */ }
      releases = catalog.apps;
      render();
    } catch {
      releases = {};
      render(true);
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
  checkReleases();
})();
