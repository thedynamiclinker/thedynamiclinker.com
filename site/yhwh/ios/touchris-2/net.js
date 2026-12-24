// Room keys identify a device's seat and stay in memory. Only the invitation code is shared.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const activeDelay = 350;
const waitingDelay = 850;

function randomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), n => alphabet[n % 32]).join('');
}

function seatKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
}

class RoomError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(endpoint, body, keepalive = false) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 7000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      keepalive,
      signal: abort.signal
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new RoomError(payload.error || 'The room service is unavailable. Try again.', response.status);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function openRoom(action, code, handlers) {
  const token = seatKey();
  const endpoint = handlers.endpoint || new URL('api/room', location.href).href;
  const identity = { code, token };
  // Reuse the seat key if the first response is lost after the server reserved the seat.
  let result;
  for (let attempt = 0; !result; attempt++) {
    try {
      result = await request(endpoint, { action, ...identity });
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      if (attempt >= 1) throw new Error('Could not reach the room. Check your connection and try again.');
    }
  }
  let closed = false;
  let peer = false;
  let status;
  let sent = 0;
  let seen = 0;
  let seenSnapshot = 0;
  let snapshotVersion = 0;
  let snapshotSent = 0;
  let snapshot;
  let messages = [];
  let timer;
  let failures = 0;

  function updateStatus(next) {
    if (next === status) return;
    status = next;
    const nowPaired = status === 'connected';
    if (nowPaired !== peer) {
      peer = nowPaired;
      handlers.onPeer?.(peer);
    }
    handlers.onStatus?.(next);
  }

  async function poll() {
    if (closed) return;
    const pending = messages.slice(0, 24);
    const revision = snapshotVersion;
    const body = { action: 'sync', ...identity, seen, seenSnapshot, messages: pending };
    if (revision > snapshotSent) {
      body.snapshot = snapshot;
      body.revision = revision;
    }
    let delay;
    try {
      const answer = await request(endpoint, body);
      if (closed) return;
      failures = 0;
      if (pending.length) messages = messages.filter(item => item.id > answer.accepted);
      snapshotSent = revision;
      if (answer.peer !== 'left') updateStatus(answer.peer);
      for (const item of answer.messages) {
        if (item.id <= seen) continue;
        handlers.onMessage?.(item.data);
        seen = item.id;
      }
      if (answer.snapshot && answer.snapshot.revision > seenSnapshot) {
        handlers.onSnapshot?.(answer.snapshot.data);
        seenSnapshot = answer.snapshot.revision;
      }
      if (answer.peer === 'left') {
        closed = true;
        updateStatus('left');
        return;
      }
      delay = peer ? activeDelay : waitingDelay;
    } catch (error) {
      if (closed) return;
      if (error.status && error.status < 500 && error.status !== 429) {
        closed = true;
        updateStatus('expired');
        return;
      }
      failures++;
      updateStatus('reconnecting');
      delay = Math.min(4500, 450 * 2 ** Math.min(4, failures - 1));
    }
    if (!closed) timer = setTimeout(poll, delay);
  }

  // Defer events until the caller has received the room and installed its match state.
  timer = setTimeout(poll, 0);
  return {
    code, seat: result.seat, seed: result.seed,
    send(data) {
      if (!closed) messages.push({ id: ++sent, data });
    },
    snapshot(data) {
      if (closed) return;
      snapshot = data;
      snapshotVersion++;
    },
    async close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      updateStatus('closed');
      const body = { action: 'leave', ...identity };
      try {
        await request(endpoint, body, true);
      } catch {
        // Also works during page teardown, including the iOS app switcher.
        try { navigator.sendBeacon(endpoint, new Blob([JSON.stringify(body)], { type: 'application/json' })); }
        catch { /* Inactive rooms expire automatically. */ }
      }
    }
  };
}

export async function createRoom(handlers = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await openRoom('create', randomCode(), handlers); }
    catch (error) { if (error.status !== 409 || attempt === 2) throw error; }
  }
}

export function joinRoom(code, handlers = {}) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(normalized)) {
    return Promise.reject(new Error('Enter the eight-character room code from your invitation.'));
  }
  return openRoom('join', normalized, handlers);
}
