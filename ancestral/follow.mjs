// Attach a trail to the two live sessions, never to their saved characters.
// Departures and changes of controller sever both directions of the link.
export function leave(online, role) {
  delete online[role];
  for (const seat of Object.values(online)) {
    if (seat.following === role) {
      delete seat.following;
      delete seat.followUntil;
    }
  }
}

// Called only after the room has checked the key and ordered this step.
// No await between walking the chain and installing the edge. Opposing
// requests in the same room cannot both observe an empty path.
export function arrive(online, role, seat, data, now, grant) {
  const live = k => Object.hasOwn(online,k) && online[k].position && online[k].until > now;
  const old = online[role];
  if (!live(role) || !seat?.position || old.tab !== seat.tab || old.device !== seat.device || data.op === 'take') {
    leave(online, role);
  } else if (old.following) {
    seat.following = old.following;
    seat.followUntil = old.followUntil;
  }
  if (seat) online[role] = seat;

  let followError;
  for (const s of Object.values(online)) {
    if (!s.following) continue;
    const error = s.followUntil <= now ? 'denied' : !live(s.following) ? 'offline' : '';
    if (error) {
      if (s === seat) followError = error;
      delete s.following;
      delete s.followUntil;
    }
  }
  if (data.op === 'sync' && Object.hasOwn(data,'follow')) {
    if (seat) {
      delete seat.following;
      delete seat.followUntil;
    }
    const target = data.follow;
    if (target === '') return {following:''};
    if (!(grant > now)) return {following:'',followError:'denied'};
    if (!live(role) || typeof target !== 'string' || !live(target)) return {following:'',followError:'offline'};
    const cycle = [role];
    for (let k = target; k; k = online[k].following) {
      if (cycle.includes(k)) return {following:'',followError:'cycle',cycle:[...cycle,k]};
      cycle.push(k);
    }
    seat.following = target;
    seat.followUntil = grant;
    followError = undefined;
  }
  return {following:seat?.following || '',followError,
    followUntil:Number.isFinite(seat?.followUntil) ? seat.followUntil : undefined};
}
