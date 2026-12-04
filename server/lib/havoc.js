/* havoc.js — Bot Ops: vehicles burn and blow up (v2.20.0); buildings come down (v2.21.0).

   Rahul: "Now in bot mode only jab bomb blast ho raha h toh suppose car ya bus
   pe bomb gira toh first drop mei car ya bus mei fire hona chahiye phir woh
   bhi blast hona chahiye next blast mei aur dhuaa nikalte rehna chahiye pure
   match mei, saare vehicles blast ho sakta hai aur uske 50m mei koi player
   raha toh dead, koi bhi player ho dead."

   THE RULE, in a Bot Ops room and nowhere else:
     - Every vehicle counts: the ones that drive (room.veh.list) and the ones
       that are parked scenery (World._parked, the same list on every client).
     - The FIRST blast within reach of a vehicle sets it on fire. It burns
       until the second.
     - The SECOND blows it up. Everybody within `killRadius` of it dies —
       whoever they are: the squad, the operators, whoever set it off, people
       behind walls, people still under spawn protection. A kill is credited
       (as a BLAST kill) only for an enemy of whoever set it off.
     - A vehicle that blows up is itself a blast to the vehicles beside it,
       a moment later: the ones already burning go up, the others catch fire.
     - The wreck stays and smokes for the rest of the match (the client's).
   A "blast" is anything that already reported to Vehicles.blastAt — a frag
   (a player's, paid for by the throw; an Extreme operator's), a mine, C4 —
   and, here, a rocket. Bullets are not blasts; a driving vehicle shot to
   pieces still explodes by this rule when its hull is spent.

   Outside Bot Ops room.havoc is null and every function here returns at its
   first line: v2.18's hull rule (four frags to a sedan, nobody aboard hurt)
   is untouched in every other mode.

   STATE (room.havoc): pk[i] for parked vehicle i — 0 whole, 1 burning,
   2 wreck; drv{id} for driving vehicles that are burning; wrecks[] for the
   driving ones that have gone (so somebody who joins late sees the husks);
   queue[] of chain blasts waiting their moment; and (v2.21, Urban Small)
   st[i], the blasts structure i has taken. All of it rides matchStart. */
'use strict';
module.exports = function initHavoc(ctx) {
  const { CFG, io, now, modeInfo, applyDamage } = ctx;
  const RULE = () => (CFG.BOTOPS && CFG.BOTOPS.havoc) || { killRadius: 50, reach: 5, chainReach: 8, chainMs: 280 };
  const on = (room) => !!(room && room.havoc);
  function start(room) {
    room.havoc = null;
    if (!room || modeInfo(room).cat !== 'bots') return null;
    const map = room.settings.map || 'urban';
    const P = ctx.parkedFor ? (ctx.parkedFor(map) || []) : [];
    /* v2.21: the map's buildings, where they come down (Urban Small). st[i] = blasts structure i has taken; it is down at SR.list[i].need */
    const SR = ctx.structsFor ? (ctx.structsFor(map) || null) : null;
    room.havoc = { map: map, parked: P, pk: P.map(() => 0), drv: {}, wrecks: [], queue: [], SR: SR, st: SR ? SR.list.map(() => 0) : null };
    return snapshot(room);
  }
  function reset(room) { if (room) room.havoc = null; }
  /* what a client needs to draw the room as it stands */
  function snapshot(room) {
    const H = room && room.havoc; if (!H) return null;
    /* st (v2.25): which structures are DOWN — 1 or 0 — not how many blasts each has taken: the tally does not leave the server */
    return { r: RULE().killRadius, pk: H.pk.slice(), fire: Object.keys(H.drv), wrecks: H.wrecks.slice(), st: H.st ? H.st.map((v, i) => (v >= H.SR.list[i].need ? 1 : 0)) : null };
  }
  function boxDist(b, p) {
    const dx = Math.max(b[0] - p[0], 0, p[0] - b[3]), dy = Math.max(b[1] - p[1], 0, p[1] - b[4]), dz = Math.max(b[2] - p[2], 0, p[2] - b[5]);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  /* everybody within r of c is dead. Returns how many. */
  function killZone(room, by, c, r, weapon) {
    const dead = [];
    for (const q of room.players.values()) {
      if (!q.alive || q.out || q.connected === false) continue;
      const dx = q.pos[0] - c[0], dy = q.pos[1] - c[1], dz = q.pos[2] - c[2];
      if (dx * dx + dy * dy + dz * dz <= r * r) dead.push(q);
    }
    const teams = !!modeInfo(room).teams;
    for (const q of dead) {
      if (!q.alive) continue;
      const enemy = !!(by && by.id !== q.id && !(teams && by.team && by.team === q.team));
      q.protUntil = 0;                                   // "koi bhi player ho dead"
      /* how far from it they stood rides the death event (combat.js -> `hv`), so the screen can say what killed them and from where */
      q.hvDist = Math.round(Math.hypot(q.pos[0] - c[0], q.pos[1] - c[1], q.pos[2] - c[2]));
      applyDamage(room, q, 999, enemy ? by.id : q.id, weapon || 'vehicle', false, true);
      q.hvDist = null;
      if (enemy && !q.alive) { const a = room.players.get(by.id); if (a) a.blastKills = (a.blastKills | 0) + 1; }
    }
    return dead.length;
  }
  /* ===== v2.21 - A BUILDING COMES DOWN =====
     Rahul: "Buildings and all bhi 3-5 blast lene ke baad gir jana chahiye ... place khali phir uske upar uth kar bot
     ko maar sakte h ... aur uske aas pass koi player raha toh dead."
     Every blast within structReach of a structure counts against it (a vehicle going up beside it is a blast too).
     At its number it falls: everyone inside it or within structKill metres of its walls is dead — whoever they
     are, as with the vehicles — the vehicles parked inside it are buried, and what is left is a mound you can walk
     up (the client's; the operators are told the ground has changed through ctx.onFall). */
  const down = (H, i) => H.st[i] >= H.SR.list[i].need;
  /* is (x, z) under a building that has fallen? (spawns are not handed out there) */
  function buried(room, x, z) {
    const H = room && room.havoc; if (!H || !H.SR) return false;
    const i = H.SR.at(x, z);
    return i >= 0 && down(H, i);
  }
  function fall(room, by, i) {
    const H = room.havoc, S = H.SR.list[i], b = S.box, R = RULE();
    H.st[i] = S.need;
    const pk = [];
    for (let k = 0; k < H.parked.length; k++) { if (H.pk[k] !== 2 && H.SR.at(H.parked[k].x, H.parked[k].z) === i) { H.pk[k] = 2; pk.push(k); } }
    io.to(room.code).emit('havoc', { t: 'fall', k: 's', id: i, b: b.map(v => Math.round(v * 100) / 100), pk: pk });
    /* who it lands on */
    const kr = R.structKill || 10, teams = !!modeInfo(room).teams, dead = [];
    for (const q of room.players.values()) {
      if (!q.alive || q.out || q.connected === false) continue;
      const dx = Math.max(b[0] - q.pos[0], 0, q.pos[0] - b[3]), dz = Math.max(b[2] - q.pos[2], 0, q.pos[2] - b[5]);
      if (dx * dx + dz * dz <= kr * kr && q.pos[1] <= S.top + 6) dead.push([q, Math.round(Math.hypot(dx, dz))]);
    }
    for (const e of dead) {
      const q = e[0], d = e[1];
      if (!q.alive) continue;
      const enemy = !!(by && by.id !== q.id && !(teams && by.team && by.team === q.team));
      q.protUntil = 0; q.hvDist = d; q.hvKind = 'fall';
      applyDamage(room, q, 999, enemy ? by.id : q.id, 'vehicle', false, true);
      q.hvDist = null; q.hvKind = null;
      if (enemy && !q.alive) { const a = room.players.get(by.id); if (a) a.blastKills = (a.blastKills | 0) + 1; }
    }
    if (ctx.onFall) { try { ctx.onFall(room, i, H.SR); } catch (e) { console.error('[havoc] onFall:', e && e.message); } }
  }
  function blastStructures(room, by, pos) {
    const H = room.havoc; if (!H.SR) return 0;
    const L = H.SR.list, rr = RULE().structReach || 4;
    let n = 0;
    for (let i = 0; i < L.length; i++) {
      if (down(H, i)) continue;
      const b = L[i].box, dx = Math.max(b[0] - pos[0], 0, pos[0] - b[3]), dy = Math.max(b[1] - pos[1], 0, pos[1] - b[4]), dz = Math.max(b[2] - pos[2], 0, pos[2] - b[5]);
      if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
      n++; H.st[i]++;
      if (down(H, i)) fall(room, by ? (room.players.get(by.id) || by) : null, i);
      /* v2.25 — Rahul: "uska notification on screen nahi chahiye woh backend pe hona chahiye." How many it has taken, and
         how many it will take, are the server's and stay here: a client is told only WHERE masonry came off (for the dust) */
      else io.to(room.code).emit('havoc', { t: 'hit', k: 's', id: i, p: pos.map(v => Math.round(v * 10) / 10) });
    }
    return n;
  }
  function chain(room, by, c) {
    const H = room.havoc, R = RULE();
    H.queue.push({ at: now() + R.chainMs, p: c, by: by ? { id: by.id, team: by.team || null } : null });
  }
  function explodeParked(room, by, i) {
    const H = room.havoc, P = H.parked[i], b = P.box;
    const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
    H.pk[i] = 2;
    io.to(room.code).emit('havoc', { t: 'boom', k: 'p', id: i, p: c,
      mark: ctx.mark ? ctx.mark(room, [c[0], 0.05, c[2]], 1, P.kind === 'bus' || P.kind === 'truck' ? 12 : 8.5) : null });
    killZone(room, by, c, RULE().killRadius, 'vehicle');
    chain(room, by, c);
  }
  /* a blast at pos: every vehicle within reach moves one stage. Returns how many it touched. */
  function blast(room, by, pos, kind, reach) {
    const H = room && room.havoc;
    if (!H || !Array.isArray(pos) || pos.length !== 3 || pos.some(v => typeof v !== 'number' || !isFinite(v))) return 0;
    const rr = reach || RULE().reach;
    let n = 0;
    if (room.veh && room.veh.list) {
      for (const v of room.veh.list.slice()) {
        if (ctx.hullDist(v, pos) > rr) continue;
        n++;
        if (!H.drv[v.id]) { H.drv[v.id] = 1; io.to(room.code).emit('havoc', { t: 'fire', k: 'd', id: v.id }); }
        else ctx.wreck(room, v, by ? (room.players.get(by.id) || by) : null, kind);   // -> onWreck, below
      }
    }
    for (let i = 0; i < H.parked.length; i++) {
      if (H.pk[i] === 2 || boxDist(H.parked[i].box, pos) > rr) continue;
      n++;
      if (H.pk[i] === 0) { H.pk[i] = 1; io.to(room.code).emit('havoc', { t: 'fire', k: 'p', id: i }); }
      else explodeParked(room, by ? (room.players.get(by.id) || by) : null, i);
    }
    n += blastStructures(room, by, pos);   /* v2.21 */
    return n;
  }
  /* a driving vehicle's hull is spent (by this rule, by bullets, by a train): in a Bot Ops room that is an explosion */
  function onWreck(room, v, by) {
    const H = room && room.havoc; if (!H || !v) return;
    delete H.drv[v.id];
    const c = [v.x, v.y + 0.8, v.z], w = [v.type, Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10, Math.round(v.z * 10) / 10, Math.round(v.ry * 100) / 100, v.id];
    if (H.wrecks.length < 60) H.wrecks.push(w);
    io.to(room.code).emit('havoc', { t: 'boom', k: 'd', id: v.id, p: c, w: w });
    killZone(room, by, c, RULE().killRadius, 'vehicle');
    chain(room, by, c);
  }
  function tick(room) {
    const H = room && room.havoc; if (!H || !H.queue.length) return;
    const t = now();
    for (let i = H.queue.length - 1; i >= 0; i--) {
      const q = H.queue[i];
      if (t < q.at) continue;
      H.queue.splice(i, 1);
      blast(room, q.by, q.p, 'vehicle', RULE().chainReach);
    }
  }
  return { on, start, reset, snapshot, blast, onWreck, tick, killZone, boxDist, buried };
};
