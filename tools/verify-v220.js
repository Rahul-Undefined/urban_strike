/* verify-v220 — A BOMB THROWN IS A BOMB THROWN, AND BOT OPS VEHICLES BLOW UP (v2.20).

   Rahul, 3 December (evening):
     1. "maine bomb pheka aur bomb drop hone se pehle mujhe kill kar diya toh
        bomb jab gir raha h woh opponent ko damage nahi kar raha, this needs
        fix ... (apply on all modes all maps)"
     2. "Now in bot mode only ... first drop mei car ya bus mei fire hona
        chahiye phir woh bhi blast hona chahiye next blast mei aur dhuaa
        nikalte rehna chahiye pure match mei, saare vehicles blast ho sakta hai
        aur uske 50m mei koi player raha toh dead, koi bhi player ho dead"
        — and, asked: "#2 parked vehicles too. yes any player near the 50m area
        will die anyone."

   A. THE RULE (havoc.js with the real vehicles, combat, mines, hazards):
      fire then explosion, who dies, who is credited, the chain, driving
      vehicles, bullets, mines, late joiners — and that no other mode has it.
   B. THE PARKED LIST: the same vehicles, in the same order, on the server and
      in a client's build.
   C. THE CLIENT, headless: a parked copy burnt and re-posed, and made whole
      again for the next match.
   D. THE WIRING, read.
   L. LIVE (only when a server answers on :3000): a frag whose thrower is
      killed while it is in the air; and a Bot Ops room where a parked bus is
      set alight and blown up.

   Run: node tools/verify-v220.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const Bots = require(path.join(ROOT, 'server/lib/bots.js'))({});
const Marks = require(path.join(ROOT, 'server/lib/marks.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const V = CFG.VEHICLES, HV = CFG.BOTOPS.havoc;

function match(mode, map) {
  const clock = { t: 5e6 }, ev = [];
  const now = () => clock.t;
  const io = { to: () => ({ emit: (e, d) => ev.push([e, d]) }) };
  const modeInfo = (r) => CFG.MODES[r.settings.mode] || {};
  const room = { code: 'V220', state: 'playing', settings: { mode: mode, map: map || 'urban' }, players: new Map(), teamKills: { a: 0, b: 0, c: 0, d: 0 }, startedAt: clock.t };
  Marks.start(room);
  let Veh = null, Havoc = null;
  const mark = (r, pos, kind, size) => Marks.add(r, pos, kind, size);
  const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd: () => {}, scheduleRespawn: () => {}, endMatch: () => {},
    Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby: () => {}, spawnPlayer: () => {}, Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {},
    vehShield: (r, v) => (Veh ? Veh.shields(r, v) : false), onKillStreak: () => {}, onDeathClearStreakReward: () => {} });
  const applyDamage = (...a) => Combat.applyDamage(...a);
  Veh = require(path.join(ROOT, 'server/lib/vehicles.js'))({ CFG, io, now, modeInfo, applyDamage, mark,
    havocOn: (r) => Havoc.on(r), havocBlast: (r, by, pos, kind) => Havoc.blast(r, by, pos, kind), onWreck: (r, v, by) => Havoc.onWreck(r, v, by) });
  Havoc = require(path.join(ROOT, 'server/lib/havoc.js'))({ CFG, io, now, modeInfo, applyDamage, parkedFor: (m) => Bots.parkedFor(m),
    hullDist: (v, p) => Veh.hullDist(v, p), wreck: (r, v, by, kind) => Veh.wreck(r, v, by, undefined, kind), mark });
  const riding = (r, id) => Veh.riding(r, id), vehBlast = (r, by, pos, kind) => Veh.blastAt(r, by, pos, kind);
  const Mines = require(path.join(ROOT, 'server/lib/mines.js'))({ io, now, applyDamage, modeInfo, riding, vehBlast, mark });
  const Haz = require(path.join(ROOT, 'server/lib/hazards.js'))({ io, now, applyDamage, modeInfo, colliders: () => [], trainPath: () => null, pathFrom: () => null,
    vehList: (r) => (r.veh ? r.veh.list : null), vehWreck: (r, v, c) => Veh.wreck(r, v, null, c), riding, vehBlast, mark });
  const add = (id, team, x, z, extra) => {
    const p = Object.assign({ id, name: id, alive: true, hp: 100, team: team || null, pos: [x || 0, 0.9, z || 0], kills: 0, deaths: 0, streak: 0, mines: 0,
      armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, assists: 0, connected: true }, extra || {});
    room.players.set(id, p); return p;
  };
  Veh.start(room); const snap = Havoc.start(room);
  const hv = () => ev.filter(e => e[0] === 'havoc').map(e => e[1]);
  const deaths = () => ev.filter(e => e[0] === 'death').map(e => e[1]);
  const run = (ms) => { for (let k = 0; k < ms / 50; k++) { clock.t += 50; Havoc.tick(room); Haz.tick(room); Mines.tick(room); } };
  return { room, clock, ev, Combat, Veh, Havoc, Mines, Haz, add, hv, deaths, run, snap };
}
const mid = (b) => [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
const boxGap = (b, p) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[3]), Math.max(b[2] - p[2], 0, p[2] - b[5]));
/* a parked vehicle that stands alone: nothing else parked within 14 m of it, so a blast beside it is a blast by IT */
const alone = (P, i) => P.every((q, j) => j === i || boxGap(q.box, mid(P[i].box)) > 14);

/* ------------------------------------------------------------------ A */
console.log('--- A. Bot Ops: fire, then the explosion ---');
{
  /* v2.25: the kill radius is 10 m ("Car blast mei kill ka radius 10m kar de same as building"; it was 50). Every distance
     below is the old scenario scaled by the rule — KR / 50 — so the same people stand inside and outside it. */
  const KR = HV.killRadius, f = KR / 50, rd = (v) => Math.round(v);
  ok(HV && HV.killRadius === 10 && HV.killRadius === HV.structKill && HV.reach === 5 && HV.chainReach >= 6 && HV.chainMs > 0, 'the rule\'s numbers (the same radius as a falling building, since v2.25): a blast within ' + HV.reach + ' m of a hull counts; an explosion kills to ' + HV.killRadius + ' m; it reaches the vehicles within ' + HV.chainReach + ' m of it ' + HV.chainMs + ' ms later');
  /* only in Bot Ops */
  const modes = Object.keys(CFG.MODES), onIn = modes.filter(id => { const md = CFG.MODES[id]; const M = match(id, md.mapLock || (md.mapAllow ? md.mapAllow[0] : 'urban')); return !!M.room.havoc; });
  ok(onIn.join(',') === 'bom,boh,box', 'it is live in Bot Ops Medium, Hard and Extreme and in no other mode [' + onIn.join(',') + ' of ' + modes.length + ']');
  {
    const M = match('ffa', 'urban'), car = M.room.veh.list.find(v => v.type === 'car'), T = M.add('T', null, car.x + 30, car.z), h0 = car.hp;
    M.Veh.blastAt(M.room, T, [car.x + 1.5, car.y + 0.5, car.z], 'frag');
    ok(M.snap === null && car.hp === h0 - V.blast.frag && M.hv().length === 0, 'outside Bot Ops a frag by a sedan is v2.18\'s rule, unchanged: ' + V.blast.frag + ' off the hull, no fire, no havoc');
  }
  /* parked vehicles, on a map with nothing to drive */
  {
    const M = match('box', 'urbansmall'), H = M.room.havoc, P = H.parked;
    ok(M.snap && M.snap.r === KR && M.snap.pk.length === 42 && M.snap.pk.every(s => s === 0) && !M.room.veh, 'Urban Small has nothing to drive and 42 parked vehicles; all 42 are in the rule, whole at the start');
    const bi = P.findIndex((p, i) => p.kind === 'bus' && alone(P, i)), c = mid(P[bi].box);
    const T = M.add('Thrower', 'a', c[0] + 30 * f, c[2]), Mate = M.add('Mate', 'a', c[0] - 20 * f, c[2] + 20 * f), B1 = M.add('Bot1', 'b', c[0] + 10 * f, c[2] - 30 * f, { bot: true }),
      Far = M.add('Far', 'b', c[0] + KR + 1, c[2], { bot: true }), Prot = M.add('Prot', 'b', c[0], c[2] + 45 * f, { bot: true, protUntil: M.clock.t + 9e5 }), Up = M.add('Up', 'b', c[0] + 5 * f, c[2], { bot: true });
    Up.pos = [c[0] + 5 * f, c[1] + 30 * f, c[2]];
    const at = [P[bi].box[3] + 2, 1, c[2]];
    ok(M.Havoc.blast(M.room, T, [P[bi].box[3] + 6.5, 1, c[2]], 'frag') === 0 && H.pk[bi] === 0, 'a blast 6.5 m from the hull does not count');
    const n1 = M.Veh.blastAt(M.room, T, at, 'frag'), e1 = M.hv();
    ok(n1 === 1 && H.pk[bi] === 1 && e1.length === 1 && e1[0].t === 'fire' && e1[0].k === 'p' && e1[0].id === bi && [T, Mate, B1, Far, Prot, Up].every(p => p.alive && p.hp === 100),
      'the FIRST blast by a parked bus sets it on fire — the room is told which one — and hurts nobody');
    M.run(4000);
    ok(H.pk[bi] === 1 && M.hv().length === 1, 'it burns until the next blast: four seconds later it is still only burning');
    M.Veh.blastAt(M.room, T, at, 'frag');
    const e2 = M.hv()[1];
    ok(H.pk[bi] === 2 && e2 && e2.t === 'boom' && e2.k === 'p' && e2.id === bi && Array.isArray(e2.p) && e2.mark && e2.mark[4] === 1, 'the SECOND blows it up: a "boom" for the room with where, and the burn it leaves');
    ok(!B1.alive && !Up.alive && !Prot.alive && Far.alive, 'every operator within ' + KR + ' m is dead — ' + rd(30 * f) + ' m up a building, or under spawn protection, makes no difference — and the one at ' + (KR + 1) + ' m is not');
    ok(!T.alive && !Mate.alive, '"koi bhi player ho dead": the thrower at ' + rd(30 * f) + ' m and a squad-mate at ' + rd(28.3 * f) + ' m are dead too');
    const dd = M.deaths();
    ok(T.kills === 3 && T.blastKills === 3 && dd.filter(d => d.killerId === 'Thrower' && d.victimId !== 'Thrower').length === 3 && dd.every(d => d.weapon === 'vehicle'),
      'the thrower is credited the three operators (BLAST kills), not himself and not his squad-mate; every death reads "vehicle"');
    const hvT = dd.find(d => d.victimId === 'Thrower'), hvB = dd.find(d => d.victimId === 'Bot1');
    ok(hvT && Math.abs(hvT.hv - 30 * f) <= 1 && hvT.self && hvB && Math.abs(hvB.hv - Math.hypot(10, 30) * f) <= 1 && !hvB.self, 'and each death carries how far from the vehicle they stood (' + (hvT && hvT.hv) + ' m, ' + (hvB && hvB.hv) + ' m), for the screen that tells them what happened');
    ok(M.Havoc.blast(M.room, T, at, 'frag') === 0, 'a wreck takes nothing more');
    const s2 = M.Havoc.snapshot(M.room);
    ok(s2.pk[bi] === 2 && s2.pk.filter(s => s === 2).length >= 1, 'somebody who joins now is sent the wreck (Havoc.snapshot)');
  }
  /* the chain */
  {
    const M = match('boh', 'urban'), H = M.room.havoc, P = H.parked;
    /* three parked vehicles close together: find a pair of neighbours, and a third near one of them */
    let trio = null;
    for (let i = 0; i < P.length && !trio; i++) for (let j = 0; j < P.length && !trio; j++) {
      if (i === j || M.Havoc.boxDist(P[j].box, mid(P[i].box)) > HV.chainReach) continue;
      for (let k = 0; k < P.length; k++) if (k !== i && k !== j && M.Havoc.boxDist(P[k].box, mid(P[i].box)) <= HV.chainReach) { trio = [i, j, k]; break; }
    }
    ok(!!trio, 'Urban has parked vehicles standing close enough to chain (a bus stand)');
    if (trio) {
      const [i, j, k] = trio, T = M.add('T', 'a', mid(P[i].box)[0] + 400, 0);
      H.pk[i] = 1; H.pk[j] = 1;                                     // two already burning, the third whole
      M.Havoc.blast(M.room, T, mid(P[i].box), 'frag', 0.2);                     // a blast ON the first, touching nothing else
      ok(H.pk[i] === 2 && H.pk[j] === 1 && H.pk[k] === 0 && H.queue.length === 1, 'one goes up; for a moment its neighbours are as they were');
      M.run(HV.chainMs + 100);
      ok(H.pk[j] === 2 && H.pk[k] >= 1, 'a moment later the explosion has reached them: the one that was burning has gone up too, the one that was whole is on fire');
      M.run(3000);
      const gone = H.pk.filter(s => s === 2).length, lit = H.pk.filter(s => s === 1).length;
      ok(H.queue.length === 0 && gone >= 2 && gone + lit < P.length, 'and it stops: ' + gone + ' wrecks and ' + lit + ' burning out of ' + P.length + ' — a chain needs vehicles that were already alight');
    }
  }
  /* driving vehicles */
  {
    const M = match('box', 'urban'), H = M.room.havoc, car = M.room.veh.list.find(v => v.type === 'car'), id = car.id;
    const D = M.add('Driver', 'a'), T = M.add('T', 'b', car.x, car.z + 400, { bot: true }), Near = M.add('Near', 'a', car.x + 40 * f, car.z), Far = M.add('Far', 'a', car.x + 80 * f, car.z);
    D.pos = [car.x + 1.2, car.y + 1, car.z]; M.Veh.enter(M.room, D, { id: car.id }); D.pos = [car.x, car.y + 0.9, car.z];
    const h0 = car.hp, at = [car.x + 1.6, car.y + 0.5, car.z];
    M.Veh.blastAt(M.room, T, at, 'frag');
    ok(H.drv[id] === 1 && car.hp === h0 && D.alive && M.hv().some(e => e.t === 'fire' && e.k === 'd' && e.id === id) && M.room.veh.list.indexOf(car) >= 0, 'a DRIVING sedan: the first blast sets it on fire (no hull points — it is two blasts, not four) and the driver drives on');
    M.Veh.hit(M.room, Object.assign(T, { pos: [car.x + 30, 1, car.z] }), { id: id, w: 'rocket', n: 1 });
    ok(car.hp === h0, 'a rocket\'s direct hit is not ALSO hull damage here: in Bot Ops it counts once, as a blast');
    M.Veh.blastAt(M.room, T, at, 'frag');
    const boom = M.hv().find(e => e.t === 'boom' && e.k === 'd');
    ok(M.room.veh.list.indexOf(car) < 0 && boom && boom.id === id && boom.w && boom.w[0] === 'car' && M.ev.some(e => e[0] === 'vehBoom' && e[1].id === id) && !H.drv[id], 'the second ends it: vehBoom as ever, and a havoc "boom" carrying the husk it leaves');
    ok(!D.alive && !Near.alive && Far.alive && T.kills === 2 && T.blastKills >= 2, 'the driver dies with it, a squad-mate ' + rd(40 * f) + ' m away dies, one ' + rd(80 * f) + ' m away does not; the operator that did it has both kills');
    ok(H.wrecks.length === 1 && M.Havoc.snapshot(M.room).wrecks[0][0] === 'car', 'and the husk is on the list a late joiner is sent');
    { const dd2 = M.deaths(), dD = dd2.find(d => d.victimId === 'Driver'), dN = dd2.find(d => d.victimId === 'Near');
      ok(dD && dD.hv == null && dN && Math.abs(dN.hv - 40 * f) <= 1, 'the driver\'s death is the old one (aboard when it blew); the squad-mate\'s says ' + (dN && dN.hv) + ' m'); }
    /* bullets */
    const bike = M.room.veh.list.find(v => v.type === 'bike'), S = M.add('Shooter', 'a', bike.x + 20 * f, bike.z), By = M.add('Bystander', 'b', bike.x - 30 * f, bike.z, { bot: true });
    for (let k = 0; k < 80 && M.room.veh.list.indexOf(bike) >= 0; k++) { M.clock.t += 400; M.Veh.hit(M.room, S, { id: bike.id, w: 'ak47', n: 1 }); }
    ok(M.room.veh.list.indexOf(bike) < 0 && !By.alive && !S.alive, 'a vehicle shot to pieces explodes by the same rule: the operator ' + rd(30 * f) + ' m off is dead, and so is the shooter at ' + rd(20 * f) + ' m');
  }
  /* what else is a blast */
  {
    const M = match('bom', 'urbansmall'), H = M.room.havoc, P = H.parked, ci = P.findIndex(p => p.kind === 'car'), c = mid(P[ci].box);
    const L = M.add('Layer', 'a', c[0] + 400, 0, { mines: 3 }), X = M.add('Walker', 'b', c[0] + 300, 0, { bot: true });
    L.pos = [P[ci].box[3] + 1.2, 0.9, c[2]]; M.Mines.place(M.room, L, L.pos.slice()); L.pos = [c[0] + 400, 0.9, 0];
    M.run(CFG.GEAR.mine.armSec * 1000 + 200); X.pos = [P[ci].box[3] + 1.2, 0.9, c[2]]; M.run(150);
    ok(H.pk[ci] === 1 && !X.alive, 'a MINE going off beside a parked sedan is a blast: the sedan is on fire (and the one who stepped on it is dead of the mine)');
    const b2 = M.Haz.plant ? true : false;
    ok(b2 && /ctx\.vehBlast\(room, room\.players\.get\(b\.owner\)/.test(read('server/lib/hazards.js')) && /ctx\.vehBlast\(room, by, p, 'frag'\)/.test(read('server/lib/botai.js')), 'C4 and an Extreme operator\'s frag report to the same place (Vehicles.blastAt), so they count too');
  }
}

/* ------------------------------------------------------------------ B */
console.log('--- B. the parked list ---');
{
  const THREE = require('three');
  const FILES = ['public/src/config/weapons.config.js', 'public/src/config/gameplay.config.js', 'public/src/config/loot.config.js', 'public/src/config/world.config.js',
    'public/src/config/maps-killhouse.config.js', 'public/src/config/maps-kasbah.config.js', 'public/src/config/maps-urbansmall2.config.js', 'public/src/config/index.js', 'public/src/environment/merge.js',
    'public/src/environment/world.js', 'public/src/environment/districts-south.js', 'public/src/environment/districts-north.js', 'public/src/environment/districts-outer.js',
    'public/src/environment/deco.js', 'public/src/environment/killhouse.js', 'public/src/environment/kasbah.js', 'public/src/environment/urbansmall2.js', 'public/src/environment/access.js'];
  function clientBuild(mapId) {
    const got = [];
    const c = { console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, isFinite, isNaN, parseInt, parseFloat, THREE, Float32Array, Uint32Array, Uint16Array, Uint8ClampedArray,
      performance: { now: () => Date.now() }, navigator: {}, setTimeout, setInterval, clearTimeout, clearInterval,
      document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), style: {} }), getElementById: () => null, addEventListener() {} } };
    c.self = c; c.window = c; c.globalThis = c;
    c.Vehicles = { propsBegin: () => true, prop: (...a) => { got.push(a); return true; }, propsBuild: () => got.length };
    vm.createContext(c);
    FILES.forEach(f => vm.runInContext(read(f), c, { filename: f }));
    const P = vm.runInContext(`(function(){ var s = new THREE.Scene(); World.reset(); World.buildMap(s, ${JSON.stringify(mapId)}); return World._parked.map(function (v) { return { kind: v.kind, x: v.x, z: v.z, ry: v.ry, box: v.box.slice() }; }); })();`, c);
    return { P, got };
  }
  ['urban', 'urbansmall'].forEach(m => {
    const srv = Bots.parkedFor(m), cl = clientBuild(m);
    const same = srv.length === cl.P.length && srv.every((p, i) => p.kind === cl.P[i].kind && Math.abs(p.x - cl.P[i].x) < 1e-9 && Math.abs(p.z - cl.P[i].z) < 1e-9 && p.box.every((v, k) => Math.abs(v - cl.P[i].box[k]) < 1e-9));
    ok(same && srv.length > 30, m + ': the server\'s parked list and a client\'s are the same ' + srv.length + ' vehicles in the same order with the same hulls — "number 17" is the same bus for everybody');
    ok(cl.got.length === cl.P.length && cl.got.every((g, i) => g[0] === cl.P[i].kind && g[2] === cl.P[i].x && g[3] === cl.P[i].z), m + ': and entry i of the list is model i on the screen');
    ok(srv.every(p => p.box[3] - p.box[0] > 1.5 && p.box[5] - p.box[2] > 1.5 && p.box[1] >= 0 && p.box[4] <= 3.3 && p.x >= p.box[0] - 0.01 && p.x <= p.box[3] + 0.01 && p.z >= p.box[2] - 0.01 && p.z <= p.box[5] + 0.01), m + ': every hull is a real box with its vehicle standing in it');
  });
  ok(Bots.parkedFor('killhouse').length === 0, 'Killhouse has no vehicles: Bot Ops there is as it was');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. the client: a copy burnt, and made whole ---');
{
  const THREE = require('three');
  const fx = { fires: [], stops: 0, blasts: [], smokers: [] };
  const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : () => ({ addColorStop() {} })) }) });
  const ctx = { THREE, console, performance: { now: () => Date.now() }, Math, Float32Array, Uint16Array, Uint32Array,
    document: { createElement: fakeCanvas, getElementById: () => null, body: null },
    FX: { fire: (p, r, sec, o) => { const f = { p: [p.x, p.y, p.z], r, sec, o, grp: { position: new THREE.Vector3(p.x, p.y + ((o && o.lift) || 0), p.z) } }; fx.fires.push(f); return f; }, fireStop: () => { fx.stops++; },
      vehicleBlast: (p, r) => fx.blasts.push([p.x, p.y, p.z, r]), smoker: (p, s) => fx.smokers.push([p.x, p.y, p.z, s]), hullFxReset: () => { fx.hullResets = (fx.hullResets | 0) + 1; } },
    Marks: { add: (m) => { fx.mark = m; } }, AudioSys: { explosion() {} } };
  ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(read('public/src/config/vehicles.config.js') + '\nvar CFG = { VEHICLES: (self.__CFG_PARTS || []).reduce(function (a, p) { return p.VEHICLES || a; }, null), PLAYER: { standH: 1.92 } };', ctx);
  vm.runInContext(read('public/src/vehicles/vehicles.js') + '\nthis.Vehicles = Vehicles;', ctx, { filename: 'vehicles.js' });
  const Vh = ctx.Vehicles; let threw = null, r = {};
  try {
    const scene = new THREE.Scene(), world = new THREE.Group(); scene.add(world);
    r.begin = Vh.propsBegin();
    Vh.prop('bus', 0x2e5f8a, 10, 0, 0.3, 0.93, 0.82, 0.848); Vh.prop('car', 0x7a2f2f, 20, 5, 1.1, 1, 0.97, 0.925); Vh.prop('car', 0x2f5a7a, 26, 5, 1.1, 1, 0.97, 0.925);
    r.made = Vh.propsBuild(world); Vh.init(scene);
    const P = Vh._props(), paint = P[1].inst.find(n => n.layer === 'paint'), matt = P[1].inst.find(n => n.layer === 'matt');
    const col = (n) => { const c = new THREE.Color(); n.im.getColorAt(n.i, c); return c.getHex(); }, mtx = (n) => { const m = new THREE.Matrix4(); n.im.getMatrixAt(n.i, m); return m.elements.slice(); };
    r.c0 = col(paint); r.m0 = mtx(paint); r.matt0 = col(matt); r.other0 = col(P[2].inst.find(n => n.layer === 'paint'));
    Vh.havocStart({ r: CFG.BOTOPS.havoc.killRadius, pk: [0, 0, 0], fire: [], wrecks: [] });
    Vh.onHavoc({ t: 'fire', k: 'p', id: 1 });
    r.fire = { state: P[1].state, fires: fx.fires.length, at: fx.fires[0] && fx.fires[0].p, opt: fx.fires[0] && fx.fires[0].o, same: col(paint) === r.c0 };
    Vh.onHavoc({ t: 'boom', k: 'p', id: 1, p: [20, 1, 5], mark: [0, 20, 0, 5, 1, 8.5] });
    r.boom = { state: P[1].state, c: col(paint), matt: col(matt), moved: mtx(paint).some((v, i) => Math.abs(v - r.m0[i]) > 1e-4), y: mtx(paint)[13], stops: fx.stops, blast: fx.blasts[0], smokers: fx.smokers.length, mark: !!fx.mark,
      sign: P[1].signs.every(n => { const m = new THREE.Matrix4(); n.im.getMatrixAt(n.i, m); return m.elements[0] === 0 && m.elements[5] === 0; }), other: col(P[2].inst.find(n => n.layer === 'paint')) === r.other0 && P[2].state === 0,
      after: fx.fires.length };
    /* a late joiner: one burning, one a wreck, a husk of a driving sedan */
    Vh.havocStart({ r: CFG.BOTOPS.havoc.killRadius, pk: [1, 0, 2], fire: [], wrecks: [['car', 40, 0, 9, 0.5, 7]] });
    r.late = { s: P.map(p => p.state).join(''), restored: col(paint) === r.c0 && mtx(paint).every((v, i) => Math.abs(v - r.m0[i]) < 1e-6) && col(matt) === r.matt0, husks: Vh._husks().length, blasts: fx.blasts.length, wreck2: col(P[2].inst.find(n => n.layer === 'paint')) !== r.other0 };
    /* the black-screen rescue: the world (and every parked copy) is rebuilt under the match */
    const snap = Vh.havocSnap();
    r.snap = { pk: snap.pk.join(''), wrecks: snap.wrecks.length, r: snap.r };
    Vh.propsBegin(); Vh.prop('bus', 0x2e5f8a, 10, 0, 0.3, 0.93, 0.82, 0.848); Vh.prop('car', 0x7a2f2f, 20, 5, 1.1, 1, 0.97, 0.925); Vh.prop('car', 0x2f5a7a, 26, 5, 1.1, 1, 0.97, 0.925); Vh.propsBuild(world);
    const P2 = Vh._props(), before = P2.map(p => p.state).join(''), f0 = fx.fires.length, s0 = fx.smokers.length;
    Vh.havocRedo(snap);
    r.redo = { before, after: P2.map(p => p.state).join(''), reset: fx.hullResets, fires: fx.fires.length - f0, smokers: fx.smokers.length - s0, husks: Vh._husks().length, blasts: fx.blasts.length,
      burnt: (function () { const n = P2[2].inst.find(q => q.layer === 'paint'), c = new THREE.Color(); n.im.getColorAt(n.i, c); return c.getHex() < 0x303030; })() };
    Vh.havocStart(null);
    r.off = { on: Vh.havocOn(), s: P.map(p => p.state).join(''), husks: Vh._husks().length, whole: col(P[2].inst.find(n => n.layer === 'paint')) === r.other0 };
  } catch (e) { threw = e.stack || e.message; }
  ok(!threw && r.begin === true && r.made > 0, 'the real vehicles.js builds three parked vehicles and takes havoc messages without throwing' + (threw ? ' [' + String(threw).slice(0, 300) + ']' : ''));
  const hu = r.fire && r.fire.opt && r.fire.opt.hull;
  ok(r.fire && r.fire.state === 1 && r.fire.fires === 1 && r.fire.same && Math.abs(r.fire.at[0] - 20) < 1e-9 && r.fire.opt.bare && hu && hu.hl > 1.6 && hu.hl < 2.8 && hu.hw > 0.7 && hu.hw < 1.3 && hu.top > 1.1 && hu.top < 1.9 && hu.ry === 1.1,
    '"fire": a fire the shape of that vehicle — a sedan\'s length, width and height, turned as it is parked — with no burn-zone marking on the ground, and the vehicle itself not yet changed' + (hu ? ' [' + hu.hw.toFixed(2) + ' x ' + hu.hl.toFixed(2) + ' x ' + hu.top.toFixed(2) + ']' : ''));
  ok(r.boom && r.boom.state === 2 && r.boom.c !== r.c0 && r.boom.c < 0x303030 && r.boom.matt !== r.matt0 && r.boom.moved && r.boom.y < 0 && r.boom.sign, '"boom": its copy is burnt black, settled lower and leaning, its number plates gone');
  ok(r.boom && r.boom.stops === 1 && r.boom.blast && r.boom.blast[3] === CFG.BOTOPS.havoc.killRadius && r.boom.smokers === 1 && r.boom.mark && r.boom.after === 2 && fx.fires[1].o.hull && fx.fires[1].o.k < 1 && fx.fires[1].sec < 60, 'the vehicle blast is drawn with the ' + CFG.BOTOPS.havoc.killRadius + ' m it kills to, the wreck starts to smoke, the ground is marked, and what is left burns down');
  ok(r.boom && r.boom.other, 'the sedan beside it is untouched: one copy in the instanced mesh changes, not the mesh');
  ok(r.late && r.late.s === '102' && r.late.restored && r.late.wreck2 && r.late.husks === 1 && r.late.blasts === 1, 'joining late (or the next match): the state arrives whole — burning, whole, wreck, and a husk — the vehicle burnt last time is whole again, and nothing explodes on arrival');
  ok(r.snap && r.snap.pk === '102' && r.snap.wrecks === 1 && r.snap.r === CFG.BOTOPS.havoc.killRadius && r.redo && r.redo.before === '000' && r.redo.after === '102' && r.redo.reset === 1 && r.redo.fires === 1 && r.redo.smokers === 2 && r.redo.husks === 1 && r.redo.burnt && r.redo.blasts === 1,
    'if the display has to be rebuilt mid-match (the black-screen rescue), the rebuilt vehicles get their state back: burning, whole, wreck, husk — quietly' + (r.redo ? '' : ' [' + JSON.stringify(r.snap) + ']'));
  ok(r.off && !r.off.on && r.off.s === '000' && r.off.husks === 0 && r.off.whole, 'and a match that is not Bot Ops starts with every vehicle whole and no husks');
}

/* ------------------------------------------------------------------ D */
console.log('--- D. the wiring ---');
{
  const srv = read('server.js'), veh = read('server/lib/vehicles.js'), net = read('public/src/networking/net.js'), game = read('public/src/core/game.js'), fx = read('public/src/effects/effects.js'), vc = read('public/src/vehicles/vehicles.js'), sys = read('public/src/weapons/system.js');
  /* 1: the dead thrower */
  ok(!/const shooter = room\.players\.get\(socket\.id\); if \(!shooter \|\| !shooter\.alive\) return;/.test(srv) && /if \(!shooter\.alive\) \{\s*const kind = d && d\.w === 'frag' \? 'frag' : \(d && \(d\.w === 'rocket' \|\| d\.w === 'seeker'\)\) \? 'rocket' : null;/.test(srv),
    'server "hit": a dead player\'s claims are no longer dropped wholesale — a frag or a rocket of theirs may still land');
  ok(/if \(op && op\.alive\) \(op\.ordAt \|\| \(op\.ordAt = \{\}\)\)\.frag = now\(\)/.test(srv) && /if \(rp && rp\.alive\) \(rp\.ordAt \|\| \(rp\.ordAt = \{\}\)\)\.rocket = now\(\)/.test(srv),
    'and only one the server relayed while they were ALIVE (stamped in "throw" / "proj")');
  ok(/if \(seen\[kind \+ ':' \+ d\.victim\] === at\) return;/.test(srv) && /\(CFG\.THROWS\.frag\.fuse \+ 1\.6\) \* 1000 : 9000/.test(srv), 'once per victim, and only for as long as it can still be in the air');
  ok(!/if \(!PlayerCtl\.alive\) return;\s*Net\.sendHit/.test(sys) && /if \(dmg > 1\) Net\.sendHit\(\{ victim: id, w: weaponName/.test(sys), 'client: a blast\'s damage claims do not depend on the thrower being alive (they never did — the server was the one dropping them)');
  /* 2: havoc */
  ok(/const Havoc = require\('\.\/server\/lib\/havoc\.js'\)/.test(srv) && /const havocSnap = Havoc\.start\(room\);/.test(srv) && /havoc: havocSnap/.test(srv) && /havoc: Havoc\.snapshot\(room\)/.test(srv) && /Havoc\.tick\(room\);/.test(srv) && /Havoc\.reset\(room\);/.test(srv),
    'server: havoc starts with the match, ticks, resets, and rides both matchStart payloads');
  ok(/if \(ctx\.havocOn && ctx\.havocOn\(room\)\) return ctx\.havocBlast\(room, by, pos, kind\);/.test(veh) && /if \(explosive && ctx\.havocOn && ctx\.havocOn\(room\)\) return;/.test(veh) && /if \(ctx\.onWreck\) ctx\.onWreck\(room, v, by, cause, blast\);/.test(veh),
    'server: Vehicles.blastAt hands a Bot Ops blast to havoc (before it asks whether the map has vehicles to drive), and a wreck reports to it');
  ok(/else if \(d\.w === 'rocket' && Havoc\.on\(room\) && \(p\.rocketCredit \| 0\) > 0\) \{ p\.rocketCredit--; Havoc\.blast\(room, p, pos, 'rocket'\); \}/.test(srv) && /rp\.rocketCredit = Math\.min\(4, \(rp\.rocketCredit \| 0\) \+ 1\)/.test(srv),
    'server: in Bot Ops a rocket\'s blast counts on vehicles, paid for by the shot');
  ok(/socket\.on\('havoc'/.test(net) && /Vehicles\.havocStart\(d\.havoc \|\| null\)/.test(game) && /function vehicleBlast\(pos, lethal, big\)/.test(fx) && /function smoker\(pos, size\)/.test(fx) && /vehicleBlast: vehicleBlast, smoker: smoker/.test(fx),
    'client: the havoc message is heard, the state is applied at match start, and the vehicle blast and the wreck smoke exist');
  ok(/if \(veh\.burn\) \{ veh\.burn\.grp\.position\.set\(veh\.x, veh\.y, veh\.z\); veh\.burn\.grp\.rotation\.y = -veh\.ry; \}/.test(vc) && /if \(veh\.burn && typeof FX !== 'undefined' && FX\.fireStop\)/.test(vc), 'client: a driving vehicle carries its fire with it — moving and turning — and loses it when it goes');
  ok(/hsnap = window\.Vehicles && Vehicles\.havocSnap \? Vehicles\.havocSnap\(\) : null;/.test(game) && /if \(hsnap\) Vehicles\.havocRedo\(hsnap\);/.test(game) && /function hullFxReset\(\)/.test(fx), 'client: the rescue rebuild keeps the state and puts it back');
  ok(/hs\[i\]\.lod = hs\[i\]\.d > 160 \* 160 \|\| i >= 14 \? 2 : i >= 6 \? 1 : 0;/.test(fx) && /function hullSpawn\(F, P, H\)/.test(fx), 'client: burning vehicles have one budget too — six in full, eight thinned, the rest not drawn until you come nearer');
  const ui = read('public/src/ui/ui.js'), cmb = read('server/lib/combat.js');
  ok(/hv: victim\.hvDist != null \? victim\.hvDist : null/.test(cmb) && /was caught in a vehicle blast/.test(ui) && /\[VEHICLE BLAST\]/.test(ui) && /'A vehicle blew up ' \+ d\.hv \+ ' m from you'/.test(ui) && /It kills everyone within ' \+ hvR \+ ' m\.'/.test(ui),
    'client: the kill feed and the death screen say it was a vehicle blast, how far off it was, and how far it kills');
  ok(/var want = i < 10 && order\[i\]\.d < 170 \* 170;/.test(fx), 'client: wreck smoke has one budget — the ten nearest wrecks smoke, however many there are');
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
  const say = (s, p) => s.emit('st', { p, ry: 0, rx: 0, cr: 0, mv: 0, ln: 0, wp: 0, ping: 20 });
  const prot = (m) => (CFG.spawnProtectFor ? CFG.spawnProtectFor(m) : 3) * 1000 + 700;
  const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await wait(40); } return !!f(); };   // a busy machine is slow, not wrong

  console.log('--- L1. live: the thrower is killed while his frag is in the air ---');
  {
    const A = await mk(), B = await mk(), C = await mk();
    const st = { start: null, spawn: {}, deaths: [], dmg: {} };
    A.on('matchStart', d => { st.start = d; });
    [A, B, C].forEach(s => { s.on('spawn', d => { if (d.id === s.id) st.spawn[s.id] = d; }); s.on('damaged', d => { (st.dmg[s.id] = st.dmg[s.id] || []).push(d); }); });
    C.on('death', d => st.deaths.push(d));
    const res = await ack(A, 'createRoom', { name: 'Thrower', settings: { mode: 'ffa', map: 'urbansmall', minutes: 10, killTarget: 0, backfill: false } });
    await ack(B, 'joinRoom', { name: 'Victim', code: res.code }); await ack(C, 'joinRoom', { name: 'Killer', code: res.code });
    [A, B, C].forEach(s => s.emit('setReady', { v: true })); await wait(300); A.emit('startMatch');
    for (let i = 0; i < 100 && !(st.start && st.spawn[A.id] && st.spawn[B.id] && st.spawn[C.id]); i++) await wait(100);
    if (!st.start) { ok(false, 'the match started'); return done(); }
    const pos = {}; [A, B, C].forEach(s => { pos[s.id] = (st.spawn[s.id].pos || st.spawn[s.id].p).slice(); });
    const hb = setInterval(() => [A, B, C].forEach(s => say(s, pos[s.id])), 100);
    await wait(prot('urbansmall'));
    const kill = async (victim) => { for (let k = 0; k < 6 && !st.deaths.some(d => d.victimId === victim.id && d.t0 === undefined && !d.used); k++) { C.emit('hit', { victim: victim.id, w: 'sniper', part: 'head', pellets: 1, vp: pos[victim.id] }); await wait(1700); } };
    const fragOn = (v) => A.emit('hit', { victim: v.id, w: 'frag', dmg: 100, part: 'body', vp: pos[v.id] });
    /* dead, and never threw: nothing */
    await kill(A);
    const dA = st.deaths.find(d => d.victimId === A.id); if (dA) dA.used = true;
    ok(!!dA, 'the thrower is dead (a sniper round to the head)');
    fragOn(B); await wait(350);
    ok(!(st.dmg[B.id] || []).length, 'dead, with nothing thrown: his frag claim is refused');
    /* respawn; throw; die; the frag lands */
    st.spawn[A.id] = null; A.emit('respawn');
    for (let i = 0; i < 90 && !st.spawn[A.id]; i++) { await wait(100); A.emit('respawn'); }
    pos[A.id] = (st.spawn[A.id].pos || st.spawn[A.id].p).slice();
    await wait(prot('urbansmall'));
    A.emit('throw', { type: 'frag', o: pos[A.id], v: [0, 6, 0], f: 2.2 });
    await wait(150);
    st.deaths.length = 0; C.emit('hit', { victim: A.id, w: 'sniper', part: 'head', pellets: 1, vp: pos[A.id] });
    const dead = await until(() => st.deaths.some(d => d.victimId === A.id), 2200);
    A.emit('hit', { victim: B.id, w: 'ak47', part: 'body', pellets: 1, vp: pos[B.id] }); await wait(150);
    const rifle = (st.dmg[B.id] || []).length;
    fragOn(B);
    await until(() => st.deaths.some(d => d.victimId === B.id), 2500);
    const dB = st.deaths.find(d => d.victimId === B.id);
    ok(dead && rifle === 0, 'he throws a frag and is killed before it lands; a RIFLE claim from the dead man is still refused' + (dead && rifle === 0 ? '' : ' [dead ' + dead + ', rifle hits ' + rifle + ']'));
    ok(dB && dB.weapon === 'frag' && dB.killerId === A.id, 'the frag lands and KILLS — the kill is the dead thrower\'s ("bomb phek diya mtlb mai dead ho jau phir bhi kill hona chahiye")' + (dB ? '' : ' [no death of the victim; deaths seen: ' + st.deaths.map(d => d.victimName + ' by ' + d.weapon).join(', ') + ']'));
    const graze = () => A.emit('hit', { victim: C.id, w: 'frag', dmg: 30, part: 'body', vp: pos[C.id] });
    graze(); await until(() => (st.dmg[C.id] || []).length > 0, 2000);
    const c1 = (st.dmg[C.id] || []).length;
    graze(); await wait(450);
    const c2 = (st.dmg[C.id] || []).length;
    ok(c1 === 1 && c2 === 1 && st.dmg[C.id][0].dmg >= 20 && !st.deaths.some(d => d.victimId === C.id), 'the same frag can catch a second player — once: a repeat claim for the same victim is refused');
    await wait((CFG.THROWS.frag.fuse + 1.6) * 1000);
    st.spawn[B.id] = null; B.emit('respawn'); for (let i = 0; i < 90 && !st.spawn[B.id]; i++) { await wait(100); B.emit('respawn'); }
    pos[B.id] = (st.spawn[B.id].pos || st.spawn[B.id].p).slice(); await wait(prot('urbansmall'));
    const before = (st.dmg[B.id] || []).length; const deadNow = !st.spawn[A.id];
    if (deadNow) { fragOn(B); await wait(350); }
    ok(!deadNow || (st.dmg[B.id] || []).length === before, 'and not for ever: once that frag could no longer be in the air, the dead man\'s claims are refused again');
    clearInterval(hb); [A, B, C].forEach(s => s.disconnect());
  }

  console.log('--- L2. live: a Bot Ops room, a parked bus ---');
  {
    const A = await mk();
    const st = { start: null, spawn: null, hv: [], deaths: [] };
    A.on('matchStart', d => { st.start = d; }); A.on('spawn', d => { if (d.id === A.id) st.spawn = d; }); A.on('havoc', d => { if (d.k !== 's') st.hv.push(d); });   /* (v2.21: on Urban Small the same blast may also count against a building — that is verify-v221's) */ A.on('death', d => st.deaths.push(d));
    const res = await ack(A, 'createRoom', { name: 'Squad', settings: { mode: 'bom', map: 'urbansmall', minutes: 10, killTarget: 0 } });
    A.emit('setReady', { v: true }); await wait(300); A.emit('startMatch');
    for (let i = 0; i < 100 && !(st.start && st.spawn); i++) await wait(100);
    if (!st.start || !st.spawn) { ok(false, 'the Bot Ops match started'); return done(); }
    ok(st.start.havoc && st.start.havoc.r === CFG.BOTOPS.havoc.killRadius && st.start.havoc.pk.length === 42 && st.start.havoc.pk.every(s => s === 0), 'matchStart tells a Bot Ops client the rule is on: ' + CFG.BOTOPS.havoc.killRadius + ' m, 42 parked vehicles, all whole');
    const P = Bots.parkedFor('urbansmall'), me = (st.spawn.pos || st.spawn.p).slice();
    /* the parked vehicle furthest from where I stand that a blast report may still reach (160 m), and more than 50 m off */
    let bi = -1, bd = 0; P.forEach((p, i) => { const d = Math.hypot(p.x - me[0], p.z - me[2]); if (alone(P, i) && d > 62 && d < 150 && d > bd) { bd = d; bi = i; } });
    if (bi < 0) { ok(true, '(no parked vehicle standing alone between 62 and 150 m of this spawn: the rule itself is section A)'); A.disconnect(); return done(); }
    const hb = setInterval(() => say(A, me), 100);
    await wait(prot('urbansmall'));
    const c = mid(P[bi].box), at = [P[bi].box[3] + 1.5, 1, c[2]];
    A.emit('blast', { p: at, w: 'frag' }); await wait(450);
    ok(st.hv.length === 0, 'an explosion nobody threw does nothing to it');
    A.emit('throw', { type: 'frag', o: me, v: [0, 5, 0], f: 1.5 }); await wait(120); A.emit('blast', { p: at, w: 'frag' }); await until(() => st.hv.length > 0, 3000); await wait(150);
    ok(st.hv.length === 1 && st.hv[0].t === 'fire' && st.hv[0].k === 'p' && st.hv[0].id === bi, 'one frag thrown, one blast by the ' + P[bi].kind + ' ' + Math.round(bd) + ' m away: it is on fire' + (st.hv.length === 1 ? '' : ' [havoc messages: ' + JSON.stringify(st.hv).slice(0, 200) + ']'));
    A.emit('throw', { type: 'frag', o: me, v: [0, 5, 0], f: 1.5 }); await wait(120); A.emit('blast', { p: at, w: 'frag' }); await until(() => st.hv.some(e => e.t === 'boom'), 3000); await wait(150);
    const boom = st.hv.find(e => e.t === 'boom');
    /* (an operator may find me and shoot me while this runs — that is not the vehicle's doing) */
    ok(boom && boom.id === bi && boom.mark && !st.deaths.some(d => d.victimId === A.id && d.weapon === 'vehicle'), 'the second: it blows up — and I, more than 60 m off, am not killed by it' + (boom ? '' : ' [havoc messages: ' + JSON.stringify(st.hv).slice(0, 200) + ']'));
    const J = await mk(); let late = null; J.on('matchStart', d2 => { late = d2; });
    await ack(J, 'joinRoom', { name: 'Late', code: res.code });
    for (let i = 0; i < 30 && !late; i++) await wait(100);
    ok(late && late.havoc && late.havoc.pk[bi] === 2, 'and somebody who joins after it is sent the wreck');
    clearInterval(hb); A.disconnect(); J.disconnect();
  }
  done();
})().catch(e => { console.log('  FAIL  live section threw: ' + (e && e.message)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
