const ttl = 30 * 60 * 1000;
const awayAfter = 12 * 1000;
const maxBody = 64 * 1024;
const maxPending = 256;

function reply(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
const error = (message, status) => reply({ error: message }, status);

function seatFor(room, token) {
  if (room.host_key === token) return 0;
  if (room.guest_key === token) return 1;
  return -1;
}

async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > maxBody) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const parts = [];
  let size = 0;
  const decoder = new TextDecoder();
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      return null;
    }
    parts.push(decoder.decode(part.value, { stream: true }));
  }
  return JSON.parse(parts.join('') + decoder.decode());
}

export async function roomApi(request, db, now = Date.now()) {
  if (request.method !== 'POST') return error('Use POST for room requests.', 405);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return error('Use JSON for room requests.', 415);
  let body;
  try { body = await readBody(request); } catch { return error('Invalid room request.', 400); }
  if (!body || typeof body.code !== 'string' || typeof body.token !== 'string' ||
      !/^[A-HJ-NP-Z2-9]{8}$/.test(body.code) || !/^[a-f0-9]{48}$/.test(body.token)) {
    return error('Invalid room code or seat.', 400);
  }
  const { action, code, token } = body;
  if (!db) return error('Room storage is temporarily unavailable.', 503);
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  const read = () => sql('SELECT * FROM rooms WHERE code = ?', code).first();
  if (action === 'create') {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    // Opportunistic cleanup is indexed and cascades to the bounded per-room message log.
    await db.batch([
      sql('DELETE FROM rooms WHERE code IN (SELECT code FROM rooms WHERE touched < ? ORDER BY touched LIMIT 20)', now - ttl),
      sql('INSERT OR IGNORE INTO rooms (code, seed, host_key, host_seen, touched) VALUES (?, ?, ?, ?, ?)', code, seed, token, now, now)
    ]);
    const room = await read();
    if (room?.host_key !== token || room.host_left) return error('Room code already in use.', 409);
    return reply({ seat: 0, seed: room.seed });
  }
  if (action === 'join') {
    await sql('UPDATE rooms SET guest_key = ?, guest_seen = ?, touched = ? WHERE code = ? AND guest_key IS NULL AND host_left = 0 AND touched >= ?',
      token, now, now, code, now - ttl).run();
  }
  const room = await read();
  if (!room || room.touched < now - ttl) return error('This room has expired. Ask for a fresh invitation.', 404);
  const seat = seatFor(room, token);
  if (action === 'join') {
    if (room.host_left || room.guest_left) return error('This room has ended. Ask for a fresh invitation.', 410);
    if (seat !== 1) return error('Both seats in this room are taken.', 409);
    return reply({ seat, seed: room.seed });
  }
  if (seat < 0) return error('This seat is unavailable.', 403);
  const own = seat === 0 ? 'host' : 'guest';
  const other = seat === 0 ? 'guest' : 'host';
  if (action === 'leave') {
    await sql(`UPDATE rooms SET ${own}_left = 1, touched = ? WHERE code = ?`, now, code).run();
    return reply({ left: true });
  }
  if (action !== 'sync') return error('Unknown room action.', 400);
  if (room[own + '_left']) return error('Your seat has closed.', 410);
  const { messages, seen, seenSnapshot, revision } = body;
  const natural = n => Number.isSafeInteger(n) && n >= 0;
  if (!Array.isArray(messages) || messages.length > 24 || !natural(seen) || !natural(seenSnapshot)
    || messages.some(item => !item || !natural(item.id) || item.id < 1 || item.data == null || JSON.stringify(item.data).length > 2048)
    || (revision !== undefined && (!natural(revision) || body.snapshot == null || JSON.stringify(body.snapshot).length > 24576))) {
    return error('Invalid room update.', 400);
  }

  const updates = [sql(`UPDATE rooms SET ${own}_seen = ?, touched = ? WHERE code = ?`, now, now, code)];
  if (revision !== undefined) {
    updates.push(sql(`UPDATE rooms SET ${own}_revision = ?, ${own}_snapshot = ? WHERE code = ? AND ${own}_revision < ?`,
      revision, JSON.stringify(body.snapshot), code, revision));
  }
  // The sender's high-water mark survives acknowledgement pruning. A retried HTTP request
  // therefore cannot resurrect an old attack after the other player already consumed it.
  let last = room[own + '_seq'];
  let slots = maxPending;
  if (messages.some(item => item.id > last)) {
    const pending = await sql('SELECT COUNT(*) AS n FROM room_messages WHERE code = ? AND seat = ?', code, seat).first();
    slots -= pending.n;
  }
  for (const item of messages) {
    if (item.id <= last) continue;
    if (slots <= 0) break;
    slots--;
    if (item.id !== last + 1) return error('Room messages arrived out of sequence.', 400);
    updates.push(sql('INSERT OR IGNORE INTO room_messages (code, seat, id, body) SELECT ?, ?, ?, ? FROM rooms WHERE code = ? AND ' + own + '_seq < ?',
      code, seat, item.id, JSON.stringify(item.data), code, item.id));
    last = item.id;
  }
  if (last > room[own + '_seq']) {
    updates.push(sql(`UPDATE rooms SET ${own}_seq = MAX(${own}_seq, ?) WHERE code = ?`, last, code));
  }
  if (seen) updates.push(sql('DELETE FROM room_messages WHERE code = ? AND seat = ? AND id <= ?', code, 1 - seat, seen));
  updates.push(sql('SELECT id, body FROM room_messages WHERE code = ? AND seat = ? AND id > ? ORDER BY id LIMIT 24', code, 1 - seat, seen));
  const batch = await db.batch(updates);
  const peer = room[other + '_left'] ? 'left' : !room[other + '_key'] ? 'waiting' :
    now - room[other + '_seen'] > awayAfter ? 'away' : 'connected';
  const otherRevision = room[other + '_revision'];
  const snapshot = otherRevision > seenSnapshot ? { revision: otherRevision, data: JSON.parse(room[other + '_snapshot']) } : null;
  return reply({ peer, accepted: last, messages: batch.at(-1).results.map(item => ({ id: item.id, data: JSON.parse(item.body) })), snapshot });
}
