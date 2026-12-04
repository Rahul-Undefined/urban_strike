/* verify-v221 — BUILDINGS COME DOWN (v2.21). Bot Ops, Urban Small.

   Rahul, 3 December (evening), point 3:
     "Buildings and all bhi 3-5 blast lene ke baad gir jana chahiye pura
      animation ke saath pura blast aur debrey pura map mei aa jana chahuye aur
      place khali phir uske upar uth kar bot ko maar sakte h, this is only
      applicable on bot mode ... saare towers and all gir sakte h pura tahas
      nahas ho sakta h waisa kar do, aur uske aas pass koi player raha toh dead."
   and, asked: "keep the building blasts and fall in urban small only, rest
   all remains in urban big like the vehicle blast."

   A. WHAT IS A BUILDING: structures.js on the real map — what it finds, that
      a client's build finds the same, and the mound each one leaves.
   B. THE RULE (havoc.js with the real vehicles, combat, mines): 3-5 blasts,
      the fall, who dies, who is credited, what is buried — and that no other
      mode and no other map has it.
   C. THE OPERATORS: the room's own fork of the navigation graph, and a minute
      of real bot AI across a building coming down.
   D. THE CLIENT, headless: the real world.js and merge.js with one building
      taken out of the map — its vertices, its colliders, the mound you walk up.
   E. THE WIRING, read.
   L. LIVE (only when a server answers on :3000): a Bot Ops room on Urban
      Small, a building brought down; a late joiner; and Urban, where none can.

   Run: node tools/verify-v221.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const Bots = require(path.join(ROOT, 'server/lib/bots.js'))({});
const Marks = require(path.join(ROOT, 'server/lib/marks.js'));
const St = require(path.join(ROOT, 'public/src/environment/structures.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const HV = CFG.BOTOPS.havoc, MAP = 'urbansmall';
const mid = (b) => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];

/* ------------------------------------------------------------------ A */
console.log('--- A. what is a building ---');
const SR = Bots.structsFor(MAP), COLS = Bots.buildColliders(MAP), PARK = Bots.parkedFor(MAP);
{
  ok(HV.structMaps.join(',') === 'urbansmall' && HV.structReach === 4 && HV.structKill === 10, 'the rule\'s numbers: Urban Small only; a blast within ' + HV.structReach + ' m of a structure counts against it; when it falls, everyone inside it or within ' + HV.structKill + ' m dies');
  ok(SR && SR.list.length >= 60 && SR.list.length <= 110, 'Urban Small is ' + COLS.length + ' colliders; structures.js finds ' + (SR ? SR.list.length : 0) + ' structures in them');
  ok(Bots.structsFor('urban') === null && Bots.structsFor('killhouse') === null && Bots.structsFor('kasbah') === null, 'and none anywhere else: Urban, Killhouse and Kasbah have no structures to bring down');
  const L = SR.list, member = new Map(); let dup = 0;
  L.forEach(s => s.cols.concat(s.extra).forEach(i => { if (member.has(i)) dup++; member.set(i, s.id); }));
  ok(dup === 0 && L.every((s, i) => s.id === i), 'no collider belongs to two structures; structure i is entry i');
  ok(L.every(s => s.area >= 12 && s.top >= 2.6 && s.cols.length >= 1 && s.cols.every(i => COLS[i][4] >= 2.6)), 'every one is something that stands: 2.6 m tall or more, 12 m2 of footprint or more');
  /* v2.25: 3 / 4 / 5 became 7 / 10 / 12 — Rahul: "Building ka blast 6 se badha ke 12 kar de and similar ratio mei kar de":
     the biggest takes twelve and the others keep the proportion they had (12 x 3/5 = 7.2, 12 x 4/5 = 9.6). */
  const NEED = St.NEED;
  ok(NEED.join() === '7,10,12' && Math.round(12 * 3 / 5) === NEED[0] && Math.round(12 * 4 / 5) === NEED[1] && L.every(s => s.need === (s.area < 60 ? NEED[0] : s.area < 250 ? NEED[1] : NEED[2])) && NEED.every(n => L.some(s => s.need === n)),
    'how many blasts: ' + NEED[0] + ' for a small one (under 60 m2), ' + NEED[1] + ' for a middling one, ' + NEED[2] + ' for a big one [' + NEED.map(n => L.filter(s => s.need === n).length + ' take ' + n).join(', ') + ']');
  const big = COLS.map((c, i) => i).filter(i => Math.max(COLS[i][3] - COLS[i][0], COLS[i][5] - COLS[i][2]) > 150);
  ok(big.length >= 2 && big.every(i => !member.has(i)), 'the ground and the boundary wall are in no structure (' + big.length + ' colliders over 150 m long)');
  ok([...member.keys()].every(i => COLS[i][4] > 0.3), 'nor is anything at ground level: a structure owns what stands in it, never the ground it stands on');
  const vehCols = COLS.map((c, i) => i).filter(i => SR.veh[i]);
  ok(vehCols.length >= PARK.length && vehCols.every(i => !member.has(i)), 'nor is a parked vehicle (' + vehCols.length + ' hull colliders): those are the vehicle rule\'s');
  const apt = L.find(s => Math.abs(s.box[0] - 24) < 0.6 && Math.abs(s.box[3] - 40) < 0.6 && Math.abs(s.box[2] + 37) < 0.6);
  ok(apt && apt.need === St.NEED[1] && apt.top > 11 && apt.cols.length > 60 && apt.extra.length > 20, 'the apartment block on the core is ONE structure: its ' + (apt ? apt.cols.length : 0) + ' walls, floors and roof, the ' + (apt ? apt.extra.length : 0) + ' things inside it, 4 blasts');
  /* the same sum twice is the same answer; and a client's build gives the same answer */
  const again = St.find(COLS, { bound: CFG.MAPS[MAP].bound, parked: PARK.map(p => p.box) });
  ok(again.list.length === L.length && again.list.every((s, i) => s.box.join() === L[i].box.join() && s.cols.join() === L[i].cols.join() && s.extra.join() === L[i].extra.join()), 'the arithmetic is deterministic: run again, the same structures in the same order');
}
/* the mounds */
{
  const L = SR.list; let badH = 0, badStep = 0, outside = 0, n = 0, tallest = 0, low = 0;
  L.forEach(s => {
    const R = SR.rubble[s.id], Lv = St.levels(SR, s.id);
    n += R.length;
    R.forEach(b => { const h = b[4] - b[1]; if (b[1] !== 0 || h > 2.4 + 1e-9 || Math.abs(h / 0.4 - Math.round(h / 0.4)) > 1e-9) badH++; if (b[4] > tallest) tallest = b[4];
      if (b[0] < s.box[0] - 2.01 || b[3] > s.box[3] + 2.01 || b[2] < s.box[2] - 2.01 || b[5] > s.box[5] + 2.01) outside++; });
    /* you can walk up it: from every cell some neighbour is at most one step lower, down to a cell on the edge that is one step off the ground */
    s.cells.forEach(k => { const d = Lv.d[k]; if (d > 1) { const nb = [k - 1, k + 1, k - SR.gw, k + SR.gw]; if (!nb.some(q => Lv.d[q] === d - 1 || Lv.d[q] === d)) badStep++; if (!nb.some(q => (Lv.d[q] || 0) >= d - 1)) badStep++; } });
    if (Lv.max <= 2) low++;
  });
  ok(badH === 0 && outside === 0, 'what each leaves is a mound of boxes on the ground over its own footprint, in steps of 0.4 m, never over 2.4 m [' + n + ' boxes for ' + L.length + ' structures; tallest ' + tallest.toFixed(1) + ' m]');
  ok(St.TIER === 0.4 && CFG.MOVE.step >= St.TIER, 'each step is ' + St.TIER + ' m — within the ' + CFG.MOVE.step + ' m a player walks up without jumping (CFG.MOVE.step) — and a metre deep: "uske upar uth kar"');
  ok(badStep === 0, 'and from the ground to the top of every mound there is a way up one step at a time');
  ok(low >= 1 && L.some(s => St.levels(SR, s.id).max === 6), 'a low wall leaves a low heap, a tall block a tall one (' + low + ' structures leave two steps or fewer)');
  const D1 = St.debris(SR, 5, 40), D2 = St.debris(SR, 5, 40), b = L[5].box;
  ok(D1.length === 40 && D1.join() === D2.join() && D1.every(e => Math.abs(e[0]) <= CFG.MAPS[MAP].bound && Math.abs(e[1]) <= CFG.MAPS[MAP].bound && e[2] > 0.2 && e[2] < 1.2) && D1.some(e => Math.hypot(e[0] - (b[0] + b[3]) / 2, e[1] - (b[2] + b[5]) / 2) > 25),
    'the pieces thrown clear land where every client says they land, inside the map, some of them 25 m and more away');
}

/* ------------------------------------------------------------------ B */
function match(mode, map) {
  const clock = { t: 5e6 }, ev = [], fell = [];
  const now = () => clock.t;
  const io = { to: () => ({ emit: (e, d) => ev.push([e, d]) }) };
  const modeInfo = (r) => CFG.MODES[r.settings.mode] || {};
  const room = { code: 'V221', state: 'playing', settings: { mode: mode, map: map || MAP }, players: new Map(), teamKills: { a: 0, b: 0, c: 0, d: 0 }, startedAt: clock.t, mines: [], pickups: [] };
  Marks.start(room);
  let Veh = null, Havoc = null;
  const mark = (r, pos, kind, size) => Marks.add(r, pos, kind, size);
  const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd: () => {}, scheduleRespawn: () => {}, endMatch: () => {},
    Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby: () => {}, spawnPlayer: () => {}, Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {},
    vehShield: () => false, onKillStreak: () => {}, onDeathClearStreakReward: () => {} });
  const applyDamage = (...a) => Combat.applyDamage(...a);
  Veh = require(path.join(ROOT, 'server/lib/vehicles.js'))({ CFG, io, now, modeInfo, applyDamage, mark,
    havocOn: (r) => Havoc.on(r), havocBlast: (r, by, pos, kind) => Havoc.blast(r, by, pos, kind), onWreck: (r, v, by) => Havoc.onWreck(r, v, by) });
  Havoc = require(path.join(ROOT, 'server/lib/havoc.js'))({ CFG, io, now, modeInfo, applyDamage, parkedFor: (m) => Bots.parkedFor(m),
    hullDist: (v, p) => Veh.hullDist(v, p), wreck: (r, v, by, kind) => Veh.wreck(r, v, by, undefined, kind), mark,
    structsFor: (m) => Bots.structsFor(m), onFall: (r, i, S) => fell.push(i) });
  const Mines = require(path.join(ROOT, 'server/lib/mines.js'))({ io, now, applyDamage, modeInfo, riding: (r, id) => Veh.riding(r, id), vehBlast: (r, by, pos, kind) => Veh.blastAt(r, by, pos, kind), mark });
  const add = (id, team, x, z, extra) => {
    const p = Object.assign({ id, name: id, alive: true, hp: 100, team: team || null, pos: [x || 0, 0.9, z || 0], kills: 0, deaths: 0, streak: 0, mines: 0,
      armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, assists: 0, connected: true }, extra || {});
    room.players.set(id, p); return p;
  };
  Veh.start(room); const snap = Havoc.start(room);
  const hv = () => ev.filter(e => e[0] === 'havoc').map(e => e[1]);
  const deaths = () => ev.filter(e => e[0] === 'death').map(e => e[1]);
  const run = (ms) => { for (let k = 0; k < ms / 50; k++) { clock.t += 50; Havoc.tick(room); Mines.tick(room); } };
  return { room, clock, ev, Combat, Veh, Havoc, Mines, add, hv, deaths, run, snap, fell };
}
/* a structure with no parked vehicle within 9 m of it, and a spot beside it that is beside nothing else */
function lonely(need, minArea) {
  const boxGap = (b, p) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[3]), Math.max(b[2] - p[2], 0, p[2] - b[5]));
  for (const s of SR.list) {
    if (s.need !== need || s.area < (minArea || 0)) continue;
    const b = s.box, spots = [[b[3] + 2, 1, (b[2] + b[5]) / 2], [b[0] - 2, 1, (b[2] + b[5]) / 2], [(b[0] + b[3]) / 2, 1, b[5] + 2], [(b[0] + b[3]) / 2, 1, b[2] - 2]];
    const at = spots.find(p => PARK.every(v => boxGap(v.box, p) > 9) && SR.list.every(o => o === s || St.dist(o, p[0], p[1], p[2]) > 4.5));
    if (at && PARK.every(v => SR.at(v.x, v.z) !== s.id)) return { s, at };
  }
  return null;
}
console.log('--- B. Bot Ops, Urban Small: the blasts, and the fall ---');
{
  const modes = Object.keys(CFG.MODES), onIn = modes.filter(id => { const md = CFG.MODES[id]; if (md.mapAllow && md.mapAllow.indexOf(MAP) < 0) return false; if (md.mapLock && md.mapLock !== MAP) return false; const M = match(id, MAP); return !!(M.room.havoc && M.room.havoc.st); });
  ok(onIn.join(',') === 'bom,boh,box', 'buildings can come down in Bot Ops Medium, Hard and Extreme and in no other mode that plays Urban Small [' + onIn.join(',') + ']');
  { const M = match('box', 'urban'); ok(M.snap && M.snap.st === null && M.snap.pk.length > 100, '"rest all remains in urban big like the vehicle blast": Bot Ops on Urban has the vehicle rule and no structures'); }
  { const M = match('ffa', MAP), T = M.add('T', null, 0, 0), s = SR.list[0], c = mid(s.box);
    M.Veh.blastAt(M.room, T, [c[0], 1, c[2]], 'frag'); ok(M.snap === null && M.hv().length === 0, 'outside Bot Ops a blast in the middle of the biggest building on the map does nothing to it'); }

  const pick = lonely(St.NEED[1], 80) || lonely(St.NEED[1]);
  ok(!!pick, 'there is a ' + St.NEED[1] + '-blast building standing clear of every vehicle to measure on');
  if (pick) {
    const M = match('box', MAP), H = M.room.havoc, s = pick.s, i = s.id, b = s.box, c = mid(b), at = pick.at;
    ok(M.snap.st.length === SR.list.length && M.snap.st.every(v => v === 0), 'matchStart carries every structure, whole (st: ' + M.snap.st.length + ' zeros)');
    const T = M.add('Thrower', 'a', c[0] + (at[0] > c[0] ? 1 : -1) * ((b[3] - b[0]) / 2 + 30), c[2] + (at[2] > c[2] ? 1 : at[2] < c[2] ? -1 : 0) * ((b[5] - b[2]) / 2 + 30));
    const In = M.add('Inside', 'b', c[0], c[2], { bot: true }), Roof = M.add('Roof', 'b', c[0], c[2], { bot: true }), Prot = M.add('Prot', 'b', b[0] + 1, b[2] + 1, { bot: true, protUntil: M.clock.t + 9e5 });
    const Near = M.add('Near', 'a', b[3] + 9, c[2]), Out = M.add('Out', 'b', b[3] + 11.5, c[2], { bot: true }), Sky = M.add('Sky', 'b', c[0], c[2], { bot: true });
    Roof.pos = [c[0], s.top + 0.9, c[2]]; Sky.pos = [c[0], s.top + 9, c[2]];
    ok(M.Havoc.blast(M.room, T, [at[0] + (at[0] > c[0] ? 4 : at[0] < c[0] ? -4 : 0), 1, at[2] + (at[2] > c[2] ? 4 : at[2] < c[2] ? -4 : 0)], 'frag') === 0 && H.st[i] === 0, 'a blast 6 m from its wall does not count');
    const seen = [];
    for (let k = 1; k < s.need; k++) { M.Veh.blastAt(M.room, T, at, 'frag'); seen.push(M.hv().slice(-1)[0]); }
    ok(H.st[i] === s.need - 1 && seen.every((e, k) => e && e.t === 'hit' && e.k === 's' && e.id === i && e.n === undefined && e.of === undefined && e.p.length === 3) && M.fell.length === 0 && [T, In, Roof, Prot, Near, Out].every(p => p.alive && p.hp === 100),
      'the first ' + (s.need - 1) + ' blasts by a ' + s.need + '-blast building each tell the room WHERE masonry came off and nothing else — how many it has taken, and how many it will take, stay on the server (v2.25) — it stands, and nobody is hurt');
    M.Veh.blastAt(M.room, T, at, 'frag');
    const e = M.hv().slice(-1)[0];
    ok(H.st[i] === s.need && e && e.t === 'fall' && e.k === 's' && e.id === i && e.b.length === 6 && Math.abs(e.b[0] - b[0]) < 0.01 && Array.isArray(e.pk) && M.fell.join() === String(i),
      'blast ' + s.need + ' brings it DOWN: a "fall" for the room with its outline, and the server\'s own hook is called (operators, mines, loot)');
    ok(!In.alive && !Roof.alive && !Prot.alive, 'everyone in it is dead — on the ground floor, on the roof, spawn-protected or not');
    ok(!Near.alive && Out.alive && Sky.alive && T.alive, '"uske aas pass koi player raha toh dead": a squad-mate 9 m from the wall is dead; an operator 11.5 m away, one 8 m above the roof line, and the thrower 30 m off are not');
    const dd = M.deaths(), dIn = dd.find(d => d.victimId === 'Inside'), dNear = dd.find(d => d.victimId === 'Near');
    ok(T.kills === 3 && T.blastKills === 3 && dd.length === 4 && dd.every(d => d.weapon === 'vehicle' && d.hk === 'fall') && dIn.hv === 0 && dIn.killerId === 'Thrower' && dNear.hv === 9 && dNear.self,
      'the three operators are the thrower\'s kills (BLAST kills); the squad-mate\'s death is his own; every death says "fall" and how far from the wall (0 m, 9 m)');
    ok(M.Havoc.blast(M.room, T, at, 'frag') === 0 && H.st[i] === s.need, 'what is down takes nothing more');
    ok(M.Havoc.buried(M.room, c[0], c[2]) && !M.Havoc.buried(M.room, T.pos[0], T.pos[2]) && !M.Havoc.buried(M.room, mid(SR.list[(i + 1) % SR.list.length].box)[0], mid(SR.list[(i + 1) % SR.list.length].box)[2]),
      'the ground under it is "buried" (no spawn is handed out there); under a building still standing, and in the open, it is not');
    const s2 = M.Havoc.snapshot(M.room);
    ok(s2.st[i] === 1 && s2.st.filter(v => v > 0).length === 1 && s2.st.every(v => v === 0 || v === 1), 'somebody who joins now is sent which one is down — down or not, 1 or 0: not the tally');
    { const j = SR.list.findIndex((q, k) => k !== i && H.st[k] === 0); H.st[j] = SR.list[j].need - 1; const s3 = M.Havoc.snapshot(M.room); ok(s3.st[j] === 0, 'a building one blast from falling is sent as standing: nobody can read how close it is'); H.st[j] = 0; }
  }
  /* a vehicle parked in one, and a vehicle going up beside one */
  {
    const inside = SR.list.find(s => PARK.some(v => SR.at(v.x, v.z) === s.id));
    ok(!!inside, 'some structure has vehicles parked inside it (the bus stand, the warehouse)');
    if (inside) {
      const M = match('bom', MAP), H = M.room.havoc, i = inside.id, c = mid(inside.box), T = M.add('T', 'a', c[0] + 300, c[2]);
      const mine = PARK.map((v, k) => k).filter(k => SR.at(PARK[k].x, PARK[k].z) === i);
      for (let k = 0; k < inside.need; k++) M.Havoc.blast(M.room, T, [c[0], inside.top + 3, c[2]], 'frag');          // on its roof: too high to be a blast by the vehicles
      const e = M.hv().find(x => x.t === 'fall');
      ok(e && e.pk.slice().sort((a, b) => a - b).join() === mine.join() && mine.every(k => H.pk[k] === 2) && M.hv().every(x => x.t !== 'boom'),
        'when it falls, the ' + mine.length + ' vehicles parked in it are buried with it — named in the "fall", wrecks from then on, and they do not explode');
    }
    const M = match('bom', MAP), H = M.room.havoc;
    /* a parked vehicle within reach of a structure's box */
    let hit = null;
    for (let k = 0; k < PARK.length && !hit; k++) { const p = mid(PARK[k].box); const s = SR.list.find(q => SR.at(PARK[k].x, PARK[k].z) !== q.id && St.dist(q, p[0], p[1], p[2]) <= HV.structReach - 0.5); if (s) hit = { k, s }; }
    ok(!!hit, 'some vehicle is parked right beside a structure');
    if (hit) {
      const T = M.add('T', 'a', 400, 400), p = mid(PARK[hit.k].box), n0 = H.st[hit.s.id];
      H.pk[hit.k] = 1; M.Havoc.blast(M.room, T, p, 'frag', 0.2);                // it was burning; this blows it up
      const direct = H.st[hit.s.id];
      M.run(HV.chainMs + 150);
      ok(H.pk[hit.k] === 2 && H.st[hit.s.id] >= Math.min(hit.s.need, direct + 1) && H.st[hit.s.id] > n0, 'a vehicle going up beside a building is a blast against the building too (the explosion reaches it a moment later)');
    }
  }
}

/* ------------------------------------------------------------------ C */
console.log('--- C. the operators ---');
{
  const Nav = require(path.join(ROOT, 'server/lib/botnav.js'))({ CFG, Bots });
  const nav = Nav.buildSync(MAP);
  const apt = SR.list.find(s => Math.abs(s.box[0] - 24) < 0.6 && Math.abs(s.box[3] - 40) < 0.6 && Math.abs(s.box[2] + 37) < 0.6), i = apt.id, b = apt.box, cz = (b[2] + b[5]) / 2, cx = (b[0] + b[3]) / 2;
  const A = [b[0] - 6, 1.6, cz], B = [b[3] + 6, 1.6, cz];
  ok(!Nav.los(nav, A[0], A[1], A[2], B[0], B[1], B[2]) && !Nav.los(nav, A[0], 6, A[2], B[0], 6, B[2]), 'standing, the apartment block blocks the line across it — at eye height and at 6 m');
  const f = Nav.fork(nav), f2 = Nav.fork(nav);
  ok(f !== nav && f.shared === nav && Nav.fork(f) === f && f.cols === nav.cols && f.nh === nav.nh && f.stamp !== nav.stamp && f.gScore !== nav.gScore && f.stamp !== f2.stamp, 'a room\'s fork reads the map\'s own graph and colliders, with scratch of its own');
  const n = Nav.collapse(f, apt.cols.concat(apt.extra), (x, z) => SR.at(x, z) === i, apt.box, SR.rubble[i]);
  ok(n > 500 && f.mounds.length === 1, 'the block comes down in that room: ' + n + ' places to stand — its floors, its stairs, the ground under it — are closed to the operators');
  ok(Nav.los(f, A[0], 6, A[2], B[0], 6, B[2]) && !Nav.los(f, A[0], 1.6, A[2], B[0], 1.6, B[2]) && Nav.los(f, A[0], 3.2, A[2], B[0], 3.2, B[2]),
    'where it stood they now SEE across — over the mound (2.4 m): clear at 3.2 m and at 6 m, still blocked at eye height through the heap itself');
  ok(!Nav.los(nav, A[0], 6, A[2], B[0], 6, B[2]) && !Nav.los(f2, A[0], 6, A[2], B[0], 6, B[2]) && !nav.dead && !nav.nblock && f2.nblock.every(v => v === 0), 'every other room on the map — the shared graph, another room\'s fork — still has the building');
  const here = Nav.nearest(f, cx, cz, 0, 3, 1.5), there = Nav.nearest(nav, cx, cz, 0, 3, 1.5);
  ok(there >= 0 && SR.at(Nav.posOf(nav, there)[0], Nav.posOf(nav, there)[2]) === i && (here < 0 || SR.at(Nav.posOf(f, here)[0], Nav.posOf(f, here)[2]) !== i), 'nobody is sent to stand in it: the nearest place to its middle is no longer inside it');
  const na = Nav.nearest(f, A[0], A[2], 0, 4, 1.5), nb = Nav.nearest(f, B[0], B[2], 0, 4, 1.5), pth = Nav.path(f, na, nb);
  ok(na >= 0 && nb >= 0 && pth && pth.length > 5 && pth.every(k => SR.at(Nav.posOf(f, k)[0], Nav.posOf(f, k)[2]) !== i), 'a route from one side of it to the other goes ROUND the heap (' + (pth ? pth.length : 0) + ' steps, none on its footprint)');
  ok(f.perches.every(k => !f.nblock[k]) && f.high.every(k => !f.nblock[k]) && nav.perches.length >= f.perches.length, 'and no vantage point they know is on it');

  /* a minute of the real bot AI, a building coming down in the middle of it */
  let seed = 20261204; const rnd0 = Math.random; Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let threw = null, res = {};
  try {
    const clock = { t: 1e6 }, now = () => clock.t, ev = [];
    const io = { to: (who) => ({ emit: (e, d) => ev.push([e, d, who, clock.t]) }) };
    const modeInfo = (r) => CFG.MODES[r.settings.mode] || {};
    const room = { code: 'S221', state: 'playing', settings: { mode: 'box', map: MAP, killTarget: 0, minutes: 0 }, players: new Map(), teamKills: { a: 0, b: 0 }, startedAt: clock.t, mines: [], pickups: [] };
    Marks.start(room);
    const SP = CFG.SPAWNS;
    let Havoc = null;
    const spawnPlayer = (r, p) => { let c = SP.filter(s => Math.abs(s[0]) < 100 && Math.abs(s[1]) < 100 && !(Havoc && Havoc.buried(r, s[0], s[1]))); const s = c[(Math.random() * c.length) | 0] || SP[0]; p.pos = [s[0], 0.96, s[1]]; p.hp = 100; p.alive = true; p.protUntil = clock.t + 2500; p.rd = {}; p.armorLvl = 0; p.armorDur = 0; };
    const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd() {}, scheduleRespawn: (r, p) => { p.respawnAt = clock.t + 3000; }, endMatch() {}, Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby() {}, spawnPlayer,
      Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {}, vehShield: () => false, onKillStreak() {}, onDeathClearStreakReward() {} });
    const applyDamage = (...a) => Combat.applyDamage(...a);
    const Mines = require(path.join(ROOT, 'server/lib/mines.js'))({ io, now, applyDamage, modeInfo });
    let AI = null;
    Havoc = require(path.join(ROOT, 'server/lib/havoc.js'))({ CFG, io, now, modeInfo, applyDamage, parkedFor: (m) => Bots.parkedFor(m), hullDist: () => 99, wreck() {}, mark() {},
      structsFor: (m) => Bots.structsFor(m), onFall: (r, id, S) => { res.blocked = AI.onCollapse(r, id, S); } });
    AI = require(path.join(ROOT, 'server/lib/botai.js'))({ CFG, io, now, Nav, Rooms: { colorFor: () => '#f00', pushLobby() {} }, applyDamage, weaponServerDamage: Combat.weaponServerDamage, spawnPlayer,
      minePlace: (r, p, pos) => Mines.place(r, p, pos), mineBlast: (r, by, pos, rad) => Mines.blast(r, by, pos, rad), riding: () => false, vehBlast: (r, by, pos, kind) => Havoc.blast(r, by, pos, kind) });
    const human = { id: 'H', name: 'Rahul', team: 'a', alive: true, hp: 100, pos: [0, 0.96, 0], kills: 0, deaths: 0, streak: 0, bestStreak: 0, damage: 0, assists: 0, armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, connected: true, mines: 0 };
    room.players.set('H', human); spawnPlayer(room, human); human.pos = [b[3] + 34, 0.96, cz];
    Havoc.start(room); AI.onMatchStart(room);
    const bots = () => [...room.players.values()].filter(p => p.bot);
    let onIt = 0, samples = 0, moved = 0; const last = new Map();
    for (let s = 0; s < 70 * 15; s++) {
      clock.t += 1000 / 15;
      for (const p of room.players.values()) if (!p.alive && p.respawnAt && clock.t >= p.respawnAt) { p.respawnAt = 0; spawnPlayer(room, p); }
      if (s === 15 * 15) {
        res.before = bots().filter(p => p.alive).length; res.shared = !room._bots.nav.shared;
        /* some of them are in it or beside it when it goes */
        bots().slice(0, 3).forEach((p, k) => { p.pos = [cx + k * 2 - 2, 0.96, cz]; });
        for (let k = 0; k < apt.need; k++) Havoc.blast(room, human, [cx, apt.top + 3, cz], 'frag');
        res.killed = bots().filter(p => !p.alive).length; res.forked = !!room._bots.nav.shared; res.kills = human.kills;
      }
      AI.tick(room, 1 / 15); Mines.tick(room); Havoc.tick(room);
      if (s > 18 * 15) for (const p of bots()) { if (!p.alive) continue; samples++; if (SR.at(p.pos[0], p.pos[2]) === i) onIt++; const q = last.get(p.id); if (q) moved += Math.hypot(p.pos[0] - q[0], p.pos[2] - q[1]); last.set(p.id, [p.pos[0], p.pos[2]]); }
    }
    res.onIt = onIt; res.samples = samples; res.moved = moved; res.alive = bots().filter(p => p.alive).length; res.n = bots().length; res.st = Havoc.snapshot(room).st[i];
  } catch (e) { threw = e.stack || e.message; }
  Math.random = rnd0;
  ok(!threw, 'seventy seconds of the real bot AI on Urban Small, the apartment block brought down at the fifteenth, without an error' + (threw ? ' [' + String(threw).slice(0, 300) + ']' : ''));
  ok(res.shared && res.forked && res.blocked > 500 && res.st === 1, 'until it falls the room reads the map\'s own graph; from that moment its own fork, with the block\'s ' + res.blocked + ' places closed');
  ok(res.killed >= 3 && res.kills >= 3, 'the three operators who were in it died in it, and are the player\'s kills [' + res.killed + ' dead, ' + res.kills + ' kills]');
  ok(res.samples > 2000 && res.onIt === 0, 'in the fifty seconds after, no operator is ever on its footprint: none walks onto the heap, none is spawned under it [' + res.samples + ' positions looked at]');
  ok(res.moved > 200 && res.alive >= res.n - 4, 'and they go on fighting: still moving (' + Math.round(res.moved) + ' m between them), ' + res.alive + ' of ' + res.n + ' alive at the end');
}

/* ------------------------------------------------------------------ D */
console.log('--- D. the client: one building out of the map ---');
{
  const THREE = require('three');
  const FILES = ['public/src/config/weapons.config.js', 'public/src/config/gameplay.config.js', 'public/src/config/loot.config.js', 'public/src/config/world.config.js',
    'public/src/config/maps-killhouse.config.js', 'public/src/config/maps-kasbah.config.js', 'public/src/config/maps-urbansmall2.config.js', 'public/src/config/index.js', 'public/src/environment/merge.js', 'public/src/environment/structures.js',
    'public/src/environment/world.js', 'public/src/environment/districts-south.js', 'public/src/environment/districts-north.js', 'public/src/environment/districts-outer.js',
    'public/src/environment/deco.js', 'public/src/environment/killhouse.js', 'public/src/environment/kasbah.js', 'public/src/environment/urbansmall2.js', 'public/src/environment/access.js'];
  const c = { console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, isFinite, isNaN, parseInt, parseFloat, THREE, Float32Array, Uint32Array, Uint16Array, Uint8Array, Int16Array, Int32Array, Uint8ClampedArray,
    performance: { now: () => Date.now() }, navigator: {}, setTimeout, setInterval, clearTimeout, clearInterval,
    document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), style: {} }), getElementById: () => null, addEventListener() {} } };
  c.self = c; c.window = c; c.globalThis = c;
  c.Vehicles = { propsBegin: () => true, prop: () => true, propsBuild: () => 0 };
  vm.createContext(c);
  let threw = null, r = {};
  try {
    FILES.forEach(f => vm.runInContext(read(f), c, { filename: f }));
    c.__scene = new THREE.Scene();
    r = vm.runInContext(`(function () {
      var out = {}, s = __scene; World.reset(); World.buildMap(s, 'urbansmall');
      var SR = World.structs(); out.n = SR ? SR.list.length : -1;
      out.list = SR.list.map(function (q) { return { box: q.box.slice(), need: q.need, cols: q.cols.slice(), extra: q.extra.slice() }; });
      out.cols0 = World.colliders.length;
      var apt = SR.list.filter(function (q) { return Math.abs(q.box[0] - 24) < 0.6 && Math.abs(q.box[3] - 40) < 0.6 && Math.abs(q.box[2] + 37) < 0.6; })[0], id = apt.id, b = apt.box, cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2;
      out.id = id;
      /* every merged vertex, before */
      var meshes = []; s.traverse(function (o) { if (o.isMesh && !o.isInstancedMesh) meshes.push(o); });
      var nMesh = function () { var n = 0; s.traverse(function (o) { if (o.isMesh) n++; }); return n; };
      var count = function () { var inBox = 0, all = 0; meshes.forEach(function (m) { if (!m.visible) return; var p = m.geometry.attributes.position, a = p.array, e = m.matrixAutoUpdate === false && m.geometry.type !== 'BufferGeometry' ? m.matrix.elements : null;
          for (var k = 0; k < a.length; k += 3) { var x = a[k], y = a[k + 1], z = a[k + 2]; if (e) { var X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14]; x = X; y = Y; z = Z; }
            all++; if (x > b[0] + 0.6 && x < b[3] - 0.6 && z > b[2] + 0.6 && z < b[5] - 0.6 && y > 0.6) inBox++; } }); return { inBox: inBox, all: all }; };
      var other = SR.list.filter(function (q) { return q.id !== id && q.area > 200; })[0], ob = other.box;
      var countIn = function (bb) { var n = 0; meshes.forEach(function (m) { if (!m.visible || m.geometry.type !== 'BufferGeometry') return; var a = m.geometry.attributes.position.array; for (var k = 0; k < a.length; k += 3) if (a[k] > bb[0] && a[k] < bb[3] && a[k + 2] > bb[2] && a[k + 2] < bb[5] && a[k + 1] > 0.6) n++; }); return n; };
      out.before = count(); out.otherBefore = countIn(ob); out.wallCheck = World.fits(b[0] + 0.15, 1.3 + 0.9, cz, 0.3, 0.9, 0.3);
      var hy = 0.96;
      out.wallBefore = World.fits(b[0] + 0.15, 1.2, cz, 0.3, 0.9, 0.3); out.fitsAbove = World.fits(cx, 30, cz, 0.3, 0.9, 0.3);
      var kids0 = nMesh();
      var info = World.collapse(id, b.map(function (v) { return v + 0.004; }));
      out.info = info ? { id: info.id, pieces: info.pieces.length, biggest: info.pieces[0].w * info.pieces[0].h * info.pieces[0].d, mats: info.pieces.filter(function (p) { return p.mat && p.mat.isMaterial; }).length, moundTop: info.moundTop, area: info.area,
        mound: !!(info.mound && info.mound.isMesh && info.mound.parent), verts: info.mound ? info.mound.geometry.attributes.position.count : 0, color: !!(info.mound && info.mound.geometry.attributes.color), vc: !!(info.mound && info.mound.material.vertexColors) } : null;
      out.after = count(); out.otherAfter = countIn(ob); out.kids = nMesh() - kids0;
      out.altered = World._altered; out.down = !!apt.down; out.again = World.collapse(id) === null;
      out.cols1 = World.colliders.length; out.rubble = Structures.rubble(SR, id).length;
      out.gone = apt.cols.concat(apt.extra).filter(function (k) { return World.colliders[k][4] < -100; }).length; out.members = apt.cols.length + apt.extra.length;
      out.wallAfter = World.fits(b[0] + 0.15, 1.3 + 0.9, cz, 0.3, 0.9, 0.3);   /* (feet at 1.3 m: over the mound's edge, under where the first floor was) */
      /* walk up it: a body's feet at each step height, moving in from the edge a metre at a time */
      var feet = [], x = b[0] - 2.5, y = 0;
      for (var st = 0; st < 12; st++) { var nx = x + 1; var placed = false; for (var up = 0; up <= 0.42 + 1e-6; up += 0.2) { if (World.fits(nx, y + up + hy + 0.02, cz, 0.3, hy, 0.3)) { y += up; placed = true; break; } } if (!placed && World.fits(nx, y + 0.4 + hy + 0.02, cz, 0.3, hy, 0.3)) { y += 0.4; placed = true; } if (!placed) break; x = nx;
        /* settle onto whatever is under the feet */ var hit = World.rayHit(new THREE.Vector3(x, y + 0.5, cz), new THREE.Vector3(0, -1, 0), 3); if (hit) y = hit.point.y; feet.push(+y.toFixed(2)); }
      out.feet = feet;
      out.debris = World.debrisFor(id, 30).length;
      out.shapes = World.minimapShapes.filter(function (q) { return Structures.at(SR, (q[0] + q[2]) / 2, (q[1] + q[3]) / 2) === id; }).length;
      /* the next match: built again, whole */
      World.buildMap(s, 'urbansmall');
      out.rebuilt = { cols: World.colliders.length, altered: World._altered, down: World.structs().list.filter(function (q) { return q.down; }).length, n: World.structs().list.length };
      World.reset(); World.buildMap(s, 'killhouse'); out.kh = World.structs();
      return out; })()`, c);
  } catch (e) { threw = e.stack || e.message; }
  ok(!threw && r.n === SR.list.length, 'the real world.js, merge.js and structures.js build Urban Small headless and find the same ' + SR.list.length + ' structures' + (threw ? ' [' + String(threw).slice(0, 400) + ']' : ''));
  if (!threw) {
    const same = r.list.length === SR.list.length && r.list.every((q, i) => q.need === SR.list[i].need && q.box.every((v, k) => Math.abs(v - SR.list[i].box[k]) < 1e-9) && q.cols.join() === SR.list[i].cols.join() && q.extra.join() === SR.list[i].extra.join());
    ok(same && r.cols0 === COLS.length, 'a client\'s build and the server\'s agree on every one: same outline, same blasts, same colliders, in the same order — "structure 17" is the same building for everybody');
    ok(r.info && r.info.id === r.id && r.info.pieces > 60 && r.info.mats === r.info.pieces && r.info.biggest > 20, 'World.collapse hands the effects the building as it stood: its ' + (r.info ? r.info.pieces : 0) + ' pieces, biggest first, each with its own material (found by the server\'s outline, a few millimetres off)');
    ok(r.before.inBox > 1500 && r.after.inBox < r.before.inBox * 0.02 && r.after.all === r.before.all, 'it is OUT OF THE PICTURE: of ' + r.before.inBox + ' vertices drawn inside its walls, ' + r.after.inBox + ' are left — and no mesh was rebuilt (the map\'s meshes have the vertices they had)');
    ok(r.otherAfter === r.otherBefore && r.otherBefore > 500, 'and nothing else is: another big building\'s ' + r.otherBefore + ' vertices are where they were');
    ok(r.gone === r.members && r.cols1 === r.cols0 + r.rubble && !r.wallBefore && !r.wallCheck && r.wallAfter && r.fitsAbove, 'it is OUT OF THE WAY: all ' + r.members + ' of its colliders are out of reach (you pass where a wall stood), and ' + r.rubble + ' mound boxes are in');
    ok(r.info && r.info.mound && r.info.color && r.info.vc && r.info.verts > 800 && r.kids === 1 && Math.abs(r.info.moundTop - 2.4) < 1e-9, 'what is left is ONE mesh (' + (r.info ? r.info.verts : 0) + ' vertices: the steps, broken slabs, bent steel), 2.4 m at its highest');
    const climb = r.feet || [];
    ok(climb.length >= 7 && Math.max.apply(null, climb) >= 2.39 && climb.every((y, k) => k === 0 || y - climb[k - 1] <= 0.42 + 1e-6), '"uske upar uth kar": a body walks from the street to the top of it, never stepping up more than 0.42 m [feet at ' + climb.join(', ') + ']');
    ok(r.debris === 30 && r.shapes === 0, 'the pieces thrown clear have somewhere to land, and the building is off the minimap');
    ok(r.altered && r.down && r.again, 'the map is marked altered; bringing the same building down again does nothing');
    ok(r.rebuilt && r.rebuilt.cols === r.cols0 && r.rebuilt.altered === false && r.rebuilt.down === 0 && r.rebuilt.n === r.n, 'the next match on the same map BUILDS IT AGAIN, whole (a map nobody damaged is still not rebuilt)');
    ok(r.kh === null, 'and on Killhouse there are no structures at all');
  }
  /* the merge, on a scene small enough to count by hand */
  {
    const M = require(path.join(ROOT, 'public/src/environment/merge.js'));
    const mk = (tagged) => { const sc = new THREE.Scene(), mat = new THREE.MeshLambertMaterial(), mat2 = new THREE.MeshLambertMaterial(), tags = new Map();
      const add = (x, t, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m || mat); b.position.set(x, 0.5, 0); b.matrixAutoUpdate = false; b.updateMatrix(); sc.add(b); tags.set(b, t); return b; };
      add(0, 7); add(1, -1); add(2, 3); add(3, 7); add(4, 3); add(5, -1); add(6, 7); add(9, 3, mat2);
      const loose = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial()); loose.position.set(20, 1, 0); sc.add(loose); tags.set(loose, 7);
      return { sc, res: M.merge(THREE, sc, tagged ? (o) => (tags.has(o) ? tags.get(o) : -1) : undefined) }; };
    const a = mk(false), b = mk(true), R7 = b.res.ranges[7] || [], R3 = b.res.ranges[3] || [];
    const big = b.sc.children.find(o => o.isMesh && o.geometry.type === 'BufferGeometry'), bigA = a.sc.children.find(o => o.isMesh && o.geometry.type === 'BufferGeometry');
    const only = (rr, at) => { const p = rr.mesh.geometry.attributes.position.array; for (let k = rr.v0 * 3; k < (rr.v0 + rr.vn) * 3; k += 3) if (!at.some(x => Math.abs(p[k] - x) <= 0.5 + 1e-9)) return false; return true; };
    ok(a.res.merged === 1 && b.res.merged === 1 && big.geometry.attributes.position.count === bigA.geometry.attributes.position.count && big.geometry.index.count === bigA.geometry.index.count && Object.keys(a.res.ranges).length === 0,
      'StaticMerge with structure tags merges exactly what it merged without them (same vertices, same triangles); without tags it reports none');
    ok(R7.length === 1 && R7[0].vn === 72 && R3.length === 1 && R3[0].vn === 48 && only(R7[0], [0, 3, 6]) && only(R3[0], [2, 4]) && R7[0].mesh === big && (R7[0].v0 + R7[0].vn <= R3[0].v0 || R3[0].v0 + R3[0].vn <= R7[0].v0),
      'with them, each structure\'s boxes sit side by side in the merged mesh and their run is remembered (three boxes of 24 vertices for one, two for the other)');
    ok((b.res.loose[7] || []).length === 1 && (b.res.loose[3] || []).length === 1, 'and what was not merged — a sphere, a box alone in its material — is remembered as loose, to be hidden whole');
  }
}

/* ------------------------------------------------------------------ E */
console.log('--- E. the wiring ---');
{
  const srv = read('server.js'), hv = read('server/lib/havoc.js'), cmb = read('server/lib/combat.js'), ai = read('server/lib/botai.js'), nv = read('server/lib/botnav.js'), wl = read('public/src/environment/world.js'),
    fx = read('public/src/effects/effects.js'), vc = read('public/src/vehicles/vehicles.js'), ui = read('public/src/ui/ui.js'), html = read('public/index.html');
  ok(/structsFor: \(mapId\) => Bots\.structsFor\(mapId\)/.test(srv) && /BotAI\.onCollapse\(room, id, SR\)/.test(srv) && /room\.mines\.splice\(i, 1\); io\.to\(room\.code\)\.emit\('mineBoom', \{ id: m\.id, x: m\.x, y: m\.y, z: m\.z \}\)/.test(srv) && /emit\('pickup', \{ id: pk\.id, by: null, expired: true, gone: true \}\)/.test(srv),
    'server: havoc is given the map\'s structures; when one falls the operators are told, and the mines and loot that lay in it are gone');
  ok(/if \(room\.havoc\) \{ const clear = candidates\.filter\(c => !Havoc\.buried\(room, c\.s\[0\], c\.s\[1\]\)\); if \(clear\.length\) candidates = clear; \}/.test(srv), 'server: pickSpawn never puts anybody down under a fallen building');
  ok(/n \+= blastStructures\(room, by, pos\);/.test(hv) && /st: H\.st \? H\.st\.map\(\(v, i\) => \(v >= H\.SR\.list\[i\]\.need \? 1 : 0\)\) : null/.test(hv) && /q\.hvKind = 'fall'/.test(hv) && /hk: victim\.hvKind \|\| null/.test(cmb), 'server: every Bot Ops blast is also tried against the structures; which of them are down rides the snapshot (not the tally); a death under one says so');
  ok(/if \(!S\.nav\.shared\) S\.nav = Nav\.fork\(S\.nav\);/.test(ai) && /A\.path = null; A\.pi = 0;/.test(ai) && /if \(nav\.dead && nav\.dead\[ci\]\) continue;/.test(nv) && /if \(nb && nb\[n\]\) continue;/.test(nv), 'server: the operators\' graph is forked for that room, their routes dropped, and sight and footing honour what fell');
  const iM = html.indexOf('src/environment/merge.js'), iS = html.indexOf('src/environment/structures.js'), iW = html.indexOf('src/environment/world.js');
  ok(iM > 0 && iS > iM && iW > iS, 'client: structures.js is loaded, after the merge and before the world that uses it');
  ok(/var SRb = World\._structsInit \? World\._structsInit\(World\._buildingMap\) : null;/.test(wl) && /StaticMerge\.merge\(THREE, H\.sceneRef\(\), SRb \? World\._structTag : undefined\)/.test(wl) && /if \(World\.builtMap === map && !World\._altered\) return;/.test(wl),
    'client: the build works the structures out before the merge and tells the merge; a map with a building down is rebuilt for the next match');
  ok(/if \(msg\.k === 's'\) \{ if \(msg\.t === 'hit'\) structHit\(msg\); else if \(msg\.t === 'fall'\) structFall\(msg\.id, msg\.b, msg\.pk \|\| \[\], false\); \}/.test(vc) && /if \(snap\.st\[i\]\) structFall\(i, null, null, true\);/.test(vc),
    'client: "hit" and "fall" are heard, and somebody joining late gets the fallen ones at once, quietly');
  ok(/function collapse\(info\)/.test(fx) && /function structHit\(pos, n, of\)/.test(fx) && /collapse: collapse, structHit: structHit/.test(fx) && /World\.debrisFor\(info\.id, nD\)/.test(fx) && /World\.addDeco\(deb\)/.test(fx),
    'client: the fall is drawn — charges, the building\'s own pieces dropping, dust, the pieces thrown clear (kept: they belong to the world), the mound rising');
  ok(!/BUILDING HIT/.test(vc) && /if \(typeof FX !== 'undefined' && FX\.structHit\) FX\.structHit\(msg\.p\);/.test(vc) && !/BUILDING DOWN/.test(vc) && /\[COLLAPSE\]/.test(ui) && /'A building came down ' \+ d\.hv \+ ' m from you'/.test(ui) && /'The building came down on you'/.test(ui),
    'client: a hit is dust and no words (v2.25: "uska notification on screen nahi chahiye"), and a fall is no words either (v2.26: "building down msg bhi nahi chahiye") — [COLLAPSE] in the feed, and what killed you on the death screen');
  ok(/var st = null, SR = typeof World !== 'undefined' && World\.structs \? World\.structs\(\) : null;/.test(vc) && /if \(SR\) st = SR\.list\.map\(function \(q\) \{ return q\.down \? q\.need : 0; \}\);/.test(vc), 'client: the display rescue keeps which buildings are down as well');
}

/* ------------------------------------------------------------------ L */
(async function live() {
  const done = () => { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); };
  const URL = process.env.US_URL || 'http://localhost:3000';
  let ioc; try { ioc = require('socket.io-client'); } catch (e) { ioc = null; }
  const up = ioc && await new Promise(r => { const s = ioc(URL, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 1500 }); s.on('connect', () => { s.disconnect(); r(true); }); s.on('connect_error', () => r(false)); setTimeout(() => r(false), 2000); });
  if (!up) { console.log('--- L. live: SKIPPED (no server on ' + URL + ' — npm start, then run again) ---'); return done(); }
  const wait = ms => new Promise(r => setTimeout(r, ms)), ack = (s, ev, d) => new Promise(r => { const t = setTimeout(() => r(null), 2500); s.emit(ev, d, x => { clearTimeout(t); r(x); }); });
  const mk = async () => { const s = ioc(URL, { transports: ['websocket'], forceNew: true }); await new Promise(r => s.on('connect', r)); return s; };
  const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await wait(40); } return !!f(); };
  const prot = (m) => (CFG.spawnProtectFor ? CFG.spawnProtectFor(m) : 3) * 1000 + 700;
  const boxGap = (b, p) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[3]), Math.max(b[2] - p[2], 0, p[2] - b[5]));

  console.log('--- L1. live: Bot Ops on Urban Small — a building is brought down ---');
  {
    const A = await mk(), st = { start: null, spawn: null, hv: [], deaths: [] };
    A.on('matchStart', d => { st.start = d; }); A.on('spawn', d => { if (d.id === A.id) st.spawn = d; }); A.on('havoc', d => st.hv.push(d)); A.on('death', d => st.deaths.push(d));
    const res = await ack(A, 'createRoom', { name: 'Squad', settings: { mode: 'bom', map: MAP, minutes: 10, killTarget: 0 } });
    A.emit('setReady', { v: true }); await wait(300); A.emit('startMatch');
    await until(() => st.start && st.spawn, 12000);
    if (!st.start || !st.spawn) { ok(false, 'the Bot Ops match started'); return done(); }
    ok(st.start.havoc && Array.isArray(st.start.havoc.st) && st.start.havoc.st.length === SR.list.length && st.start.havoc.st.every(v => v === 0), 'matchStart tells a Bot Ops client on Urban Small about its ' + SR.list.length + ' structures, all standing');
    const me = (st.spawn.pos || st.spawn.p).slice();
    /* a small building clear of vehicles and of other structures, more than 14 m from me (I live) and within a blast report's reach */
    let T = null, at = null, bd = 1e9;
    SR.list.forEach(s => { if (s.need !== St.NEED[0]) return; const b = s.box, d = boxGap(b, me); if (d < 14 || d > 140 || d >= bd) return;
      const spot = [[b[3] + 1.5, 1.2, (b[2] + b[5]) / 2], [b[0] - 1.5, 1.2, (b[2] + b[5]) / 2], [(b[0] + b[3]) / 2, 1.2, b[5] + 1.5], [(b[0] + b[3]) / 2, 1.2, b[2] - 1.5]].find(p => PARK.every(v => boxGap(v.box, p) > 9) && SR.list.every(o => o === s || St.dist(o, p[0], p[1], p[2]) > 4.5));
      if (spot) { T = s; at = spot; bd = d; } });
    if (!T) { ok(true, '(no clear small building between 14 and 140 m of this spawn: the rule itself is section B)'); A.disconnect(); return done(); }
    const hb = setInterval(() => A.emit('st', { p: me, ry: 0, rx: 0, cr: 0, mv: 0, ln: 0, wp: 0, ping: 20 }), 100);
    await wait(prot(MAP));
    A.emit('blast', { p: at, w: 'frag' }); await wait(450);
    ok(st.hv.filter(e => e.k === 's').length === 0, 'an explosion nobody threw does nothing to it');
    const one = async () => { const n0 = st.hv.filter(e => e.k === 's').length; A.emit('throw', { type: 'frag', o: me, v: [0, 5, 0], f: 1.5 }); await wait(120); A.emit('blast', { p: at, w: 'frag' }); await until(() => st.hv.filter(e => e.k === 's').length > n0, 3000); await wait(120); };
    for (let k = 1; k < T.need; k++) await one();
    const hits = st.hv.filter(e => e.k === 's');
    ok(hits.length === T.need - 1 && hits.every(e => e.t === 'hit' && e.id === T.id && e.n === undefined && e.of === undefined && Array.isArray(e.p)), (T.need - 1) + ' frags thrown, ' + (T.need - 1) + ' blasts by a small building ' + Math.round(bd) + ' m away: ' + hits.length + ' "hit" messages that say where and not how many' + (hits.length === T.need - 1 ? '' : ' [' + JSON.stringify(hits).slice(0, 200) + ']'));
    await one();
    const fall = st.hv.find(e => e.t === 'fall');
    ok(fall && fall.id === T.id && fall.b.length === 6 && Math.abs(fall.b[0] - T.box[0]) < 0.02 && !st.deaths.some(d => d.victimId === A.id && d.hk === 'fall'), 'blast ' + T.need + ': it FALLS — the room is told which, with its outline — and I, ' + Math.round(bd) + ' m off, am not under it');
    const J = await mk(); let late = null; J.on('matchStart', d2 => { late = d2; });
    await ack(J, 'joinRoom', { name: 'Late', code: res.code });
    await until(() => late, 4000);
    ok(late && late.havoc && late.havoc.st[T.id] === 1 && late.havoc.st.filter(v => v > 0).length === 1, 'somebody who joins after it is sent the building as down');
    clearInterval(hb); A.disconnect(); J.disconnect();
  }
  console.log('--- L2. live: Bot Ops on Urban — vehicles, yes; buildings, no ---');
  {
    const A = await mk(), st = { start: null };
    A.on('matchStart', d => { st.start = d; });
    await ack(A, 'createRoom', { name: 'Squad', settings: { mode: 'bom', map: 'urban', minutes: 10, killTarget: 0 } });
    A.emit('setReady', { v: true }); await wait(300); A.emit('startMatch');
    await until(() => st.start, 15000);
    ok(st.start && st.start.havoc && st.start.havoc.st === null && st.start.havoc.pk.length > 100, 'on Urban the match starts with the vehicle rule (' + (st.start && st.start.havoc ? st.start.havoc.pk.length : '?') + ' parked) and no structures: "rest all remains in urban big"');
    A.disconnect();
  }
  done();
})().catch(e => { console.log('  FAIL  live section threw: ' + (e && e.message)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
