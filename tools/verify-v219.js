/* verify-v219 — FIRE, CRACKS, BLAST KILLS, EXTREME, AND THE PARKED CITY (v2.19).

   Rahul, 3 December:
     1. "On all the maps the vehicles which are currently been there needs to be
        made real like the urban big vehicles ... in urban small players cant
        use the vehicles but it should look real"
     2. "make similar ones for mines blast and mortal fire ... the fire should
        be real and damaging on all the modes. Mine should be a huge blast where
        the land should show a crack and it should be there on the entire time
        just like the blood stain, same fire should leave a mark"
     3. "the score card at the end should show the kpi for killed by blast"
     4. "Create a bot mode, which should be extreme where bot will also add
        mines, throw grenades"
     5. "Bot mode when selected should show different staging area and also
        ending animation"

   A. MARKS — the server's list of cracks and burns, and who adds to it.
   B. FIRE — a molotov's fire on the real hazards.js: what it takes off, off
      whom, for how long, in EVERY mode, and after its thrower is dead.
   C. BLAST KILLS — counted on the real combat.js and vehicles.js.
   D. EXTREME — the mode, and four minutes of it on the real botai.js: frags
      thrown and resolved, mines laid; and that Hard throws nothing.
   E. THE PARKED CITY — the scenery models built headless, their size against
      the boxes they stand in, and that the map's colliders are the same list
      to the last number whether the vehicles are models or boxes.
   F. THE CLIENT AND THE WIRING, read.
   L. LIVE (only when a server answers on :3000): a real molotov on a real
      server, and its thrower killed while it burns.
   What the fire, the crack, the vehicles, the staging area and the debrief
   LOOK like is judged in the browser.

   Run: node tools/verify-v219.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const Bots = require(path.join(ROOT, 'server/lib/bots.js'))({});
const Marks = require(path.join(ROOT, 'server/lib/marks.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const MO = CFG.THROWS.molotov, V = CFG.VEHICLES;

function match(mode, map) {
  const clock = { t: 5e6 }, ev = [];
  const now = () => clock.t;
  const io = { to: (who) => ({ emit: (e, d) => ev.push([e, d, who]) }) };
  const modeInfo = (r) => CFG.MODES[r.settings.mode] || {};
  const room = { code: 'V219', state: 'playing', settings: { mode: mode, map: map || 'urban' }, players: new Map(), teamKills: { a: 0, b: 0, c: 0, d: 0 }, startedAt: clock.t };
  Marks.start(room);
  let Veh = null;
  const mark = (r, pos, kind, size) => Marks.add(r, pos, kind, size);
  const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd: () => {}, scheduleRespawn: () => {}, endMatch: () => {},
    Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby: () => {}, spawnPlayer: () => {}, Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {},
    vehShield: (r, v) => (Veh ? Veh.shields(r, v) : false), onKillStreak: () => {}, onDeathClearStreakReward: () => {} });
  const applyDamage = (...a) => Combat.applyDamage(...a);
  Veh = require(path.join(ROOT, 'server/lib/vehicles.js'))({ CFG, io, now, modeInfo, applyDamage, mark });
  const riding = (r, id) => Veh.riding(r, id), vehBlast = (r, by, pos, kind) => Veh.blastAt(r, by, pos, kind);
  const Mines = require(path.join(ROOT, 'server/lib/mines.js'))({ io, now, applyDamage, modeInfo, riding, vehBlast, mark });
  const Haz = require(path.join(ROOT, 'server/lib/hazards.js'))({ io, now, applyDamage, modeInfo, colliders: () => [], trainPath: () => null, pathFrom: () => null,
    vehList: (r) => (r.veh ? r.veh.list : null), vehWreck: (r, v, c) => Veh.wreck(r, v, null, c), riding, vehBlast, mark });
  const add = (id, team, x, z, extra) => {
    const p = Object.assign({ id, name: id, alive: true, hp: 100, team: team || null, pos: [x || 0, 0.9, z || 0], kills: 0, deaths: 0, streak: 0, mines: 0,
      armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, assists: 0, connected: true }, extra || {});
    room.players.set(id, p); return p;
  };
  const deaths = () => ev.filter(e => e[0] === 'death').map(e => e[1]);
  const of = (name) => ev.filter(e => e[0] === name).map(e => e[1]);
  /* run the clock: hazards and mines ticked every 50 ms */
  const run = (ms) => { for (let k = 0; k < ms / 50; k++) { clock.t += 50; Haz.tick(room); Mines.tick(room); } };
  return { room, clock, ev, now, io, modeInfo, Combat, Veh, Mines, Haz, add, deaths, of, run };
}

/* ------------------------------------------------------------------ A */
console.log('--- A. marks: what stays on the ground ---');
{
  const room = {}; Marks.start(room);
  const a = Marks.add(room, [10, 0.06, -4], 0, 8.5), b = Marks.add(room, [10.8, 0.06, -4.2], 0, 8.5), c = Marks.add(room, [10.8, 0.06, -4.2], 1, 8.7), d = Marks.add(room, [10, 3.6, -4], 0, 8.5);
  ok(a && a.length === 6 && a[0] === 0 && a[4] === 0 && a[5] === 8.5 && Marks.list(room).length === 3 && Marks.list(room)[0].length === 5,
    'a mark is [x, y, z, kind, size]; a new one comes back as [index, x, y, z, kind, size] — the same shape the blood uses');
  ok(b === null && c && c[4] === 1 && d && d[0] === 2, 'a second CRACK within ' + Marks.NEAR + ' m of one is the same broken ground; a BURN there, or a crack on the floor above, is its own mark');
  ok(Marks.add(room, [NaN, 0, 0], 0, 5) === null && Marks.add(room, null, 0, 5) === null && Marks.add(null, [0, 0, 0], 0, 5) === null, 'a bad position or no room adds nothing and throws nothing');
  for (let k = 0; k < 400; k++) Marks.add(room, [k * 3, 0, 500], k % 2, 6);
  ok(Marks.list(room).length === Marks.MAX && Marks.MAX === 220, 'a ceiling of ' + Marks.MAX + ' a match; past it a new mark is simply not kept');
  Marks.start(room); ok(Marks.list(room).length === 0, 'a new match has unbroken ground');

  /* a mine going off cracks it */
  const M = match('ffa');
  const P = M.add('Layer', null, 0, 0, { mines: 2 }), X = M.add('Walker', null, 30, 30);
  const r = M.Mines.place(M.room, P, [0, 0.9, 0]); M.run(CFG.GEAR.mine.armSec * 1000 + 200);
  X.pos = [0.2, 0.9, 0.1]; M.run(150);
  const boom = M.of('mineBoom')[0];
  ok(r.ok && boom && Array.isArray(boom.mark) && boom.mark[4] === 0 && boom.mark[5] >= 7 && Math.abs(boom.mark[1]) < 0.01 && Math.abs(boom.mark[3]) < 0.01 && !X.alive,
    'a mine that goes off sends its CRACK with the blast: kind 0, ' + (boom && boom.mark ? boom.mark[5] : '?') + ' m across, where the mine lay');
  ok(M.room.marks.length === 1 && Marks.list(M.room)[0][3] === 0, 'and the room keeps it, for somebody who joins in the tenth minute');
  /* a wreck burns: a burn mark */
  M.Veh.start(M.room); const car = M.room.veh.list.find(v => v.type === 'car');
  M.Veh.wreck(M.room, car, null);
  const vb = M.of('vehBoom')[0];
  ok(vb && vb.mark && vb.mark[4] === 1 && M.room.marks.length === 2, 'a wrecked vehicle burns where it stood: its vehBoom carries a BURN');
  /* the flamethrower's fire zone — lit by somebody whose molotov is still burning: one does not block the other */
  M.Haz.burn(M.room, P, [90, 0, 90]);
  const z = M.Haz.ignite(M.room, [60, 0, 60], P), fz = M.of('fireZone').pop();
  ok(z && fz && !fz.k && fz.mark && fz.mark[4] === 1 && fz.mark[5] > 15, 'the flamethrower\'s fire zone leaves a burn too, a big one [' + (fz && fz.mark ? fz.mark[5] : '?') + ' m] — and a molotov still burning does not stand in for its cooldown');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. fire: a molotov\'s, on the server ---');
{
  ok(MO.burnDps >= 30 && MO.burnSec >= 6 && MO.radius === 4.6 && MO.dmg === 95, 'the bottle: ' + MO.dmg + ' to whoever it breaks on, then ' + MO.burnDps + ' a second for ' + MO.burnSec + ' s over ' + MO.radius + ' m (it was 12 a second for 5)');
  const tick = Math.ceil(MO.burnDps * MO.tickSec);
  /* 1. what it does to somebody standing in it */
  {
    const M = match('ffa'), T = M.add('Thrower', null, 30, 0), X = M.add('InIt', null, 2.5, 0), A = M.add('Armoured', null, -2.5, 0, { armorLvl: 3, armorDur: 100, helmLvl: 3, helmDur: 100, shieldHp: 200, shieldLvl: 1 }),
      O = M.add('Outside', null, 6.2, 0), U = M.add('Upstairs', null, 1, 1, {});
    U.pos = [1, 0.9 + 3.4, 1];
    const z = M.Haz.burn(M.room, T, [0, 0, 0]), fz = M.of('fireZone')[0];
    ok(z && fz && fz.k === 'molotov' && fz.r === MO.radius && fz.dur === MO.burnSec && fz.by === 'Thrower' && fz.mark && fz.mark[4] === 1,
      'Hazards.burn lights a zone and tells the room: k "molotov", ' + (fz ? fz.r : '?') + ' m, ' + (fz ? fz.dur : '?') + ' s, and the burn it will leave');
    M.run(MO.tickSec * 1000 + 60);
    ok(X.hp === 100 - tick && A.hp === 100 - tick && A.armorDur === 100 && A.shieldHp === 200, 'one tick takes ' + tick + ' off whoever stands in it — and the SAME off somebody behind a ballistic shield in a level-3 vest, neither of them scratched: fire goes past armour [' + X.hp + ', ' + A.hp + ']');
    ok(O.hp === 100 && U.hp === 100, 'a step outside the ' + MO.radius + ' m, or on the floor above, it takes nothing');
    let tDead = 0; const t0 = M.clock.t;
    for (let k = 0; k < 200 && X.alive; k++) { M.run(50); }
    tDead = (M.clock.t - t0 + MO.tickSec * 1000 + 60) / 1000;
    ok(!X.alive && !A.alive && tDead < MO.burnSec && tDead <= 4 && tDead >= 2.5, 'stand in it and you are dead in ' + tDead.toFixed(1) + ' s, vest or no vest — not at once: fire is an amount, not a kill switch (the old fire took 66 of 100 in its whole five seconds)');
    ok(T.kills === 2 && M.deaths().every(d => d.weapon === 'molotov' && d.killerId === 'Thrower'), 'both kills are the thrower\'s, tagged "molotov"');
    M.run(MO.burnSec * 1000);
    ok(M.of('fireZoneEnd').some(e => e.id === z.id) && M.room.fireZones.length === 0, 'after ' + MO.burnSec + ' s it is out, and says so');
  }
  /* 2. the direct hit, and the thrower's own feet */
  {
    const M = match('ffa'), T = M.add('Thrower', null, 0.5, 0), X = M.add('HitByIt', null, 20.6, 0), N = M.add('Near', null, 23.5, 0);
    M.Haz.burn(M.room, T, [20, 0, 0]);
    ok(X.hp === 100 - MO.dmg && X.alive && N.hp === 100, 'the one the bottle breaks on takes ' + MO.dmg + ' at once and is left standing on ' + X.hp + '; somebody 3.5 m away takes only the fire');
    M.Haz.burn(M.room, T, [0, 0, 0]); M.run(MO.tickSec * 1000 + 60);
    ok(T.hp === 100 - tick, 'a bottle dropped at your own feet burns YOU [' + T.hp + ']');
  }
  /* 3. it does not go out because its thrower died */
  {
    const M = match('ffa'), T = M.add('Thrower', null, 30, 0), X = M.add('Late', null, 40, 40);
    M.Haz.burn(M.room, T, [0, 0, 0]); M.run(900);
    T.alive = false; T.hp = 0;
    X.pos = [1, 0.9, 1]; M.run(MO.tickSec * 1000 + 120);
    ok(X.hp < 100, 'the thrower is dead and the fire still burns whoever walks into it [' + X.hp + '] — it used to stop with its owner');
    M.run(4000);
    ok(!X.alive && T.kills === 1, 'and still kills, and the kill is still the dead thrower\'s');
  }
  /* 4. every mode */
  {
    const out = [];
    Object.keys(CFG.MODES).forEach(id => {
      const md = CFG.MODES[id], teams = !!md.teams, M = match(id, md.mapLock || (md.mapAllow ? md.mapAllow[0] : 'urban'));
      const T = M.add('T', teams ? 'a' : null, 30, 0), E = M.add('E', teams ? 'b' : null, 1.5, 0), F = M.add('F', teams ? 'a' : null, -1.5, 0);
      M.Haz.burn(M.room, T, [0, 0, 0]); M.run(MO.burnSec * 1000 - 100);
      out.push({ id, enemy: !E.alive, mate: teams ? (F.alive && F.hp === 100) : !F.alive });
    });
    ok(out.length >= 6 && out.every(o => o.enemy), 'in EVERY mode an enemy who stays in the fire dies: ' + out.map(o => o.id + (o.enemy ? '' : ' ✗')).join(', '));
    ok(out.every(o => o.mate), 'and in every mode with sides, your own side walks through your fire unhurt (friendly fire is off, as for every weapon)');
  }
  /* 5. aboard a vehicle the fire is under the floor */
  {
    const M = match('ffa'); M.Veh.start(M.room);
    const car = M.room.veh.list.find(v => v.type === 'car'), D = M.add('Driver', null), T = M.add('T', null, car.x + 30, car.z);
    D.pos = [car.x + 1.2, car.y + 1, car.z]; M.Veh.enter(M.room, D, { id: car.id }); D.pos = [car.x, car.y + 0.9, car.z];
    M.Haz.burn(M.room, T, [car.x, car.y, car.z]); M.run(2000);
    ok(D.alive && D.hp === 100, 'somebody sitting in a vehicle parked in the fire is not burnt by it (a hull takes blasts, not flames)');
  }
}

/* ------------------------------------------------------------------ C */
console.log('--- C. kills by blast ---');
{
  ok(Array.isArray(CFG.BLAST_KILLS) && ['frag', 'rocket', 'c4', 'drone', 'hunter'].every(w => CFG.isBlastKill(w)) && !CFG.isBlastKill('mine') && !CFG.isBlastKill('molotov') && !CFG.isBlastKill('ak47') && !CFG.isBlastKill('vehicle'),
    'CFG.isBlastKill: frag, rocket, C4, the drones — not a mine (its own column), not fire, not a bullet');
  const M = match('ffa'), K = M.add('Killer', null, 0, 0), a = M.add('a', null, 5, 0), b = M.add('b', null, 6, 0), c = M.add('c', null, 7, 0), d = M.add('d', null, 8, 0);
  M.Combat.applyDamage(M.room, a, 100, 'Killer', 'frag', false, true);
  M.Combat.applyDamage(M.room, b, 999, 'Killer', 'c4', false, true);
  M.Combat.applyDamage(M.room, c, 250, 'Killer', 'mine', false, true);
  M.Combat.applyDamage(M.room, d, 100, 'Killer', 'ak47', true, true);
  ok(K.kills === 4 && K.blastKills === 2 && K.mineKills === 1, 'four kills — a frag, C4, a mine, a rifle: BLAST 2, MINES 1 [' + K.blastKills + ', ' + K.mineKills + ']');
  /* a vehicle blown up with people in it */
  const M2 = match('ffa'); M2.Veh.start(M2.room);
  const bike = M2.room.veh.list.find(v => v.type === 'bike'), R = M2.add('Rider', null), T = M2.add('Bomber', null, bike.x + 30, bike.z);
  R.pos = [bike.x + 1, bike.y + 1, bike.z]; M2.Veh.enter(M2.room, R, { id: bike.id }); R.pos = [bike.x, bike.y + 0.9, bike.z];
  let n = 0; while (M2.room.veh.list.indexOf(bike) >= 0 && n++ < 9) M2.Veh.blastAt(M2.room, T, [bike.x + 1, bike.y + 0.5, bike.z], 'frag');
  const dd = M2.deaths()[0];
  ok(!R.alive && dd && dd.weapon === 'vehicle' && T.kills === 1 && T.blastKills === 1 && !T.mineKills, 'a rider killed when frags wreck the bike: the death still reads "vehicle", and it is a BLAST kill for whoever threw them');
  const M3 = match('ffa'); M3.Veh.start(M3.room);
  const b3 = M3.room.veh.list.find(v => v.type === 'bike'), R3 = M3.add('Rider', null), L3 = M3.add('Layer', null, b3.x + 30, b3.z);
  R3.pos = [b3.x + 1, b3.y + 1, b3.z]; M3.Veh.enter(M3.room, R3, { id: b3.id });
  M3.Veh.blastAt(M3.room, L3, [b3.x, b3.y, b3.z], 'mine');
  ok(!R3.alive && L3.mineKills === 1 && !L3.blastKills, 'and when a MINE wrecks it, a MINES kill');
  ok(/blastKills: p\.blastKills \| 0/.test(read('server/lib/rooms.js')) && /p\.blastKills = 0;/.test(read('server.js')) && /out\.blastKills = bomber/.test(read('server.js')),
    'the roster ships blastKills, a new match starts it at 0, and the insights name the top bomber');
  ok(/<th>STREAK<\/th><th>BLAST<\/th><th>MINES<\/th>/.test(read('public/index.html')) && /\(p\.blastKills \|\| 0\) \+ '<\/td><td>' \+ \(p\.mineKills \|\| 0\)/.test(read('public/src/ui/ui.js')) && /DEMOLITION/.test(read('public/src/ui/ui.js')),
    'the end scorecard has a BLAST column beside MINES, and a DEMOLITION card (drawn in verify-endscreen.js)');
}

/* ------------------------------------------------------------------ D */
console.log('--- D. Extreme ---');
{
  const X = CFG.MODES.box, O = CFG.BOTOPS && CFG.BOTOPS.ordnance && CFG.BOTOPS.ordnance.extreme;
  ok(X && X.cat === 'bots' && X.bots === 'extreme' && X.teams && X.maxPlayers === CFG.MODES.boh.maxPlayers && ['urbansmall', 'urban', 'killhouse'].every(m => X.mapAllow.indexOf(m) >= 0) && X.kit.frags === 8 && X.kit.mines === 10,
    'Bot Ops · Extreme is a mode: the bots category, the same three maps and the same 8 frags / 10 mines for the squad');
  ok(CFG.modesInCat('bots').join(',') === 'bom,boh,box', 'the SETUP list reads Medium, Hard, Extreme');
  /* v2.25 ("Extreme mode pe bot kill fatafat aur fight tagda"): three frags a life, thrown half again as often (it was 2, and 5 s apart) */
  ok(O && O.frag.frags === 3 && O.frag.gap >= 3000 && O.frag.every[0] >= 5000 && O.frag.kill <= 0.5 && O.frag.outer <= 0.5 && O.mine.mines === 2 && O.mine.spacing >= 8 && O.mine.clear >= 12,
    'what an Extreme operator carries, a life: ' + (O ? O.frag.frags + ' frags (kill radius ×' + O.frag.kill + ', never two at one player inside ' + O.frag.gap / 1000 + ' s) and ' + O.mine.mines + ' mines (' + O.mine.spacing + ' m apart, never within ' + O.mine.clear + ' m of a player)' : '?'));

  const Nav = require(path.join(ROOT, 'server/lib/botnav.js'))({ CFG, Bots });
  function sim(mode, map, secs, script) {
    let seed = 20261203; const rnd0 = Math.random; Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const clock = { t: 1e6 }, now = () => clock.t, ev = [];
    const io = { to: (who) => ({ emit: (e, d) => ev.push([e, d, who, clock.t]) }) };
    const modeInfo = (r) => CFG.MODES[r.settings.mode] || {};
    const room = { code: 'X219', state: 'playing', settings: { mode, map, killTarget: 0, minutes: 0 }, players: new Map(), teamKills: { a: 0, b: 0 }, startedAt: clock.t };
    const SP = (CFG['MAPS_' + map.toUpperCase()] || { SPAWNS: CFG.SPAWNS }).SPAWNS;
    const spawnPlayer = (r, p) => { const c = SP.filter(s => s[3] === (p.team || 'b') || s[3] === 'n'), s = c[(Math.random() * c.length) | 0] || SP[0]; p.pos = [s[0], 0.96, s[1]]; p.hp = 100; p.alive = true; p.protUntil = clock.t + 2500; p.rd = {}; p.armorLvl = 0; p.armorDur = 0; };
    const log = [];
    const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd() {}, scheduleRespawn: (r, p) => { p.respawnAt = clock.t + 3000; }, endMatch() {}, Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby() {}, spawnPlayer,
      Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {}, vehShield: () => false, onKillStreak() {}, onDeathClearStreakReward() {} });
    const applyDamage = (r, v, dmg, by, w, head, pb) => { const was = v.alive, hp0 = v.hp; Combat.applyDamage(r, v, dmg, by, w, head, pb); if (!v.bot) log.push({ t: clock.t, w, dmg: Math.round(dmg), took: hp0 - v.hp, by, died: was && !v.alive, pb: !!pb }); };
    const Mines = require(path.join(ROOT, 'server/lib/mines.js'))({ io, now, applyDamage, modeInfo });
    const veh = [];
    const AI = require(path.join(ROOT, 'server/lib/botai.js'))({ CFG, io, now, Nav, Rooms: { colorFor: () => '#f00', pushLobby() {} }, applyDamage, weaponServerDamage: Combat.weaponServerDamage, spawnPlayer,
      minePlace: (r, p, pos) => Mines.place(r, p, pos), mineBlast: (r, by, pos, rad) => Mines.blast(r, by, pos, rad), riding: (r, id) => !!(room.players.get(id) || {}).aboard, vehBlast: (r, by, pos, kind) => { veh.push([kind, pos, by.id]); return 0; } });
    const human = { id: 'H', name: 'Rahul', team: 'a', alive: true, hp: 100, pos: [0, 0.96, 0], kills: 0, deaths: 0, streak: 0, bestStreak: 0, damage: 0, assists: 0, armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, connected: true, mines: 0 };
    room.players.set('H', human); spawnPlayer(room, human);
    Nav.buildSync(map); AI.onMatchStart(room);
    const G = { room, clock, ev, log, AI, Mines, human, veh, Combat, spawnPlayer, Nav };
    for (let s = 0; s < secs * 15; s++) {
      clock.t += 1000 / 15;
      if (!human.alive && human.respawnAt && clock.t >= human.respawnAt) spawnPlayer(room, human);
      if (script) script(G, s);
      AI.tick(room, 1 / 15); Mines.tick(room);
    }
    Math.random = rnd0;
    return G;
  }
  /* four minutes: the player stands where they spawn, and comes back when killed */
  const G = sim('box', 'urbansmall', 240);
  const bots = [...G.room.players.values()].filter(p => p.bot), throws = G.ev.filter(e => e[0] === 'throw'), warns = G.ev.filter(e => e[0] === 'toast' && e[2] === 'H' && /GRENADE/.test(e[1].msg));
  const laid = G.ev.filter(e => e[0] === 'minePlaced'), fragDmg = G.log.filter(d => d.w === 'frag');
  ok(bots.length === CFG.botCountFor('urbansmall', 1) && G.room._bots.diff === 'extreme' && G.AI.PROFILES.extreme && G.AI.PROFILES.extreme.ordnance === 'extreme',
    'an Extreme room fields the map\'s head count [' + bots.length + '] on the Extreme profile');
  ok(throws.length >= 2 && throws.every(e => e[1].type === 'frag' && /^bot_/.test(e[1].id) && e[1].o.length === 3 && e[1].v.length === 3 && e[1].f > 0.8 && e[1].f < 4.5),
    'in four minutes against one player they THROW: ' + throws.length + ' frags, each an ordinary "throw" every client already draws (flight ' + (throws.length ? Math.min(...throws.map(e => e[1].f)).toFixed(1) + '–' + Math.max(...throws.map(e => e[1].f)).toFixed(1) : '?') + ' s)');
  let gapOK = true; for (let i = 1; i < throws.length; i++) if (throws[i][3] - throws[i - 1][3] < O.frag.gap - 1) gapOK = false;
  ok(gapOK, 'never two at the same player inside ' + O.frag.gap / 1000 + ' s');
  ok(warns.length >= 1 && warns.length <= throws.length, 'the player it is going to land on is WARNED — a red GRENADE banner [' + warns.length + ' of ' + throws.length + ' landed close enough to warn]');
  ok(throws.every(e => { const o = e[1].o, v = e[1].v, T = e[1].f; return G.AI._arcClear(G.room._bots.nav, o, v, T); }), 'every throw\'s arc was clear of the map from hand to ground: nothing is thrown through a wall');
  ok(laid.length >= 2 && laid.length <= O.mine.cap.urbansmall + 6, 'and they LAY MINES: ' + laid.length + ' in four minutes');
  let spaced = true; const ms = laid.map(e => e[1]);
  for (let i = 0; i < ms.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(ms[i].x - ms[j].x, ms[i].z - ms[j].z) < O.mine.spacing - 0.5 && (G.room.mines || []).some(m => m.id === ms[i].id) && (G.room.mines || []).some(m => m.id === ms[j].id)) spaced = false;
  ok(spaced && (G.room.mines || []).filter(m => m.team === 'b').length <= O.mine.cap.urbansmall, 'no two of theirs within ' + O.mine.spacing + ' m, and never more than ' + O.mine.cap.urbansmall + ' on this map at once [' + (G.room.mines || []).length + ' at the end]');

  /* the blast, measured: a frag put exactly where we want it */
  const R = sim('box', 'killhouse', 2), S = R.room._bots, spec = CFG.fragSpecFor('killhouse'), killR = (spec.killRadius || spec.radius) * O.frag.kill, outR = spec.radius * O.frag.outer;
  const bot = [...R.room.players.values()].find(p => p.bot);
  const open = (() => { for (let x = -20; x <= 20; x += 2) for (let z = -20; z <= 20; z += 2) { let clear = true; for (const d of [[killR - 0.5, 0], [outR - 0.6, 0]]) if (!R.Nav.los(S.nav, x, 0.4, z, x + d[0], 0.96, z)) clear = false; if (clear && R.Nav.los(S.nav, x, 0.4, z, x, 0.96, z + 1)) return [x, z]; } return null; })();
  const put = (id, x, z, extra) => { const p = Object.assign({ id, name: id, team: 'a', alive: true, hp: 100, pos: [x, 0.96, z], kills: 0, deaths: 0, streak: 0, armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, assists: 0, connected: true, protUntil: 0 }, extra || {}); R.room.players.set(id, p); return p; };
  if (!open) ok(false, 'found open ground on Killhouse to measure a blast on');
  else {
    R.human.alive = false;
    const near = put('Near', open[0] + killR - 0.5, open[1]), far = put('Far', open[0] + outR - 0.6, open[1]), out = put('Out', open[0] + outR + 1.5, open[1]), seated = put('Seated', open[0] + 1, open[1], { aboard: true });
    const before = R.log.length; S.pending.push({ at: R.clock.t - 1, p: [open[0], 0.12, open[1]], by: bot.id, team: 'b' });
    R.AI._resolveFrags(R.room, S, R.clock.t);
    const L = R.log.slice(before);
    ok(!near.alive && L.find(d => d.pb), 'a bot\'s frag kills inside ' + killR.toFixed(1) + ' m (half a player\'s ' + (spec.killRadius || spec.radius) + ' m)');
    ok(far.alive && far.hp < 100 && far.hp >= 100 - (spec.outerDmg || spec.dmg), 'wounds out to ' + outR.toFixed(1) + ' m [' + (100 - far.hp) + ' off]' );
    ok(out.hp === 100, 'and does nothing beyond it');
    ok(seated.hp === 100 && R.veh.some(v => v[0] === 'frag'), 'somebody aboard a vehicle takes none of it — the HULL is told (the same rule as a player\'s frag, v2.18)');
    const bk = bot.blastKills | 0;
    ok(bk === 1, 'a bot\'s frag kill is a BLAST kill on its row of the scorecard');
  }
  /* a player steps on one of their mines; an operator does not set it off */
  {
    const R2 = sim('box', 'killhouse', 1), b2 = [...R2.room.players.values()].find(p => p.bot && p.alive) || [...R2.room.players.values()].find(p => p.bot);
    b2.alive = true; b2.mines = 1; const at = [b2.pos[0], b2.pos[1], b2.pos[2]];
    const r = R2.Mines.place(R2.room, b2, at); R2.clock.t += CFG.GEAR.mine.armSec * 1000 + 100;
    const mate = [...R2.room.players.values()].find(p => p.bot && p !== b2); mate.alive = true; mate.pos = at.slice(); R2.Mines.tick(R2.room);
    const stood = (R2.room.mines || []).length;
    R2.human.alive = true; R2.human.hp = 100; R2.human.protUntil = 0; R2.human.pos = at.slice(); R2.Mines.tick(R2.room);
    ok(r.ok && stood === 1 && !R2.human.alive && (b2.mineKills | 0) === 1, 'an operator\'s mine: another operator walks over it, a player who steps on it is dead, and it is a MINES kill for the operator that laid it');
  }
  /* Hard and Medium have no ordnance */
  const H = sim('boh', 'urbansmall', 150), Md = sim('bom', 'urbansmall', 60);
  ok(H.ev.filter(e => e[0] === 'throw').length === 0 && H.ev.filter(e => e[0] === 'minePlaced').length === 0 && Md.ev.filter(e => e[0] === 'throw' || e[0] === 'minePlaced').length === 0,
    'Hard and Medium are as they were: nothing thrown, nothing laid');
}

/* ------------------------------------------------------------------ E */
console.log('--- E. the parked city ---');
{
  /* the models, built headless from the real file */
  const THREE = require('three');
  const ctx = { THREE, console, performance: { now: () => Date.now() }, Math, Float32Array, Uint16Array, Uint32Array };
  ctx.self = ctx; vm.createContext(ctx);
  vm.runInContext(read('public/src/config/vehicles.config.js') + '\nvar CFG = { VEHICLES: (self.__CFG_PARTS || []).reduce(function (a, p) { return p.VEHICLES || a; }, null), PLAYER: { standH: 1.92 } };', ctx);
  vm.runInContext(read('public/src/vehicles/vehicles.js') + '\nthis.Vehicles = Vehicles;', ctx, { filename: 'vehicles.js' });
  const Vh = ctx.Vehicles, kinds = ['car', 'bus', 'van', 'truck', 'police'], defs = {};
  let built = true; kinds.forEach(k => { try { defs[k] = Vh._propDef(k); } catch (e) { built = false; console.log('        ' + k + ': ' + e.message); } });
  ok(built && kinds.every(k => defs[k].layers.paint && defs[k].layers.matt && defs[k].layers.glass), 'five scenery models build: sedan, bus, van, lorry, police 4x4 — each in three layers (paint, the rest, glass)');
  ok(Vh.propsBegin() === false, 'without a page to draw on (the server, a headless gate) propsBegin says no — and the map builder keeps its boxes');
  const tris = kinds.map(k => Math.round(defs[k].tris));
  ok(tris.every(n => n > 900 && n <= 2100), 'each is light enough to stand in a city by the dozen: ' + kinds.map((k, i) => k + ' ' + tris[i]).join(', ') + ' triangles (a driving sedan is about 13,700)');
  const span = (k) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; ['paint', 'matt', 'glass'].forEach(n => { const P = defs[k].layers[n].attributes.position.array; for (let i = 0; i < P.length; i += 3) { for (let a = 0; a < 3; a++) { if (P[i + a] < b[a]) b[a] = P[i + a]; if (P[i + a] > b[a + 3]) b[a + 3] = P[i + a]; } } }); return b; };
  const sv = span('van'), st = span('truck'), sp = span('police'), sc = span('car'), sb = span('bus');
  const fin = kinds.every(k => { const P = defs[k].layers.matt.attributes.position.array; for (let i = 0; i < P.length; i++) if (!isFinite(P[i])) return false; return true; });
  ok(fin && [sv, st, sp, sc, sb].every(b => b[1] > -0.02 && b[1] < 0.12), 'every vertex is a number, and every one of them stands ON the ground (wheels at 0, nothing sunk)');
  /* the boxes each stands in (world.js): van x -2.65..2.35, w 2.2, top 2.4 · lorry -3.7..3.4, w 2.5, top 3.2 · 4x4 -2.175..1.95 (nose is -z here), w 1.85 */
  ok(sv[2] >= -2.76 && sv[2] <= -2.6 && sv[5] <= 2.42 && sv[5] >= 2.25 && sv[3] - sv[0] <= 2.6 && sv[4] <= 2.46 && sv[4] >= 2.3, 'the van fills the van\'s boxes: nose ' + sv[2].toFixed(2) + ', tail ' + sv[5].toFixed(2) + ', ' + sv[4].toFixed(2) + ' m tall');
  ok(st[2] >= -3.8 && st[2] <= -3.6 && st[5] <= 3.5 && st[5] >= 3.3 && st[4] <= 3.3 && st[4] >= 2.9, 'the lorry fills the lorry\'s: cab at ' + st[2].toFixed(2) + ', tailboard ' + st[5].toFixed(2) + ', ' + st[4].toFixed(2) + ' m tall');
  ok(sp[2] >= -2.36 && sp[2] <= -2.1 && sp[5] <= 2.2 && sp[5] >= 1.9, 'the police 4x4 its own: bull bar at ' + sp[2].toFixed(2) + ', spare wheel at ' + sp[5].toFixed(2));
  ok(Math.abs((sc[5] - sc[2]) * 0.925 - 4.2) < 0.25 && Math.abs((sb[5] - sb[2]) * 0.848 - 8.9) < 0.15, 'the sedan and the bus are the DRIVING models, drawn to the parked footprint: ' + ((sc[5] - sc[2]) * 0.925).toFixed(2) + ' m and ' + ((sb[5] - sb[2]) * 0.848).toFixed(2) + ' m long');
  ok(defs.police.decals.some(d => d.kind === 'mark' && d.text === 'POLICE') && kinds.every(k => defs[k].decals.filter(d => d.kind === 'plate').length === 2), 'number plates front and back on all five; POLICE on the 4x4\'s doors');

  /* the map: the same colliders, to the last number, whether the vehicles are models or boxes */
  const FILES = ['public/src/config/weapons.config.js', 'public/src/config/gameplay.config.js', 'public/src/config/loot.config.js', 'public/src/config/world.config.js',
    'public/src/config/maps-killhouse.config.js', 'public/src/config/maps-kasbah.config.js', 'public/src/config/maps-urbansmall2.config.js', 'public/src/config/index.js', 'public/src/environment/merge.js',
    'public/src/environment/world.js', 'public/src/environment/districts-south.js', 'public/src/environment/districts-north.js', 'public/src/environment/districts-outer.js',
    'public/src/environment/deco.js', 'public/src/environment/killhouse.js', 'public/src/environment/kasbah.js', 'public/src/environment/urbansmall2.js', 'public/src/environment/access.js'];
  function world(mapId, withProps) {
    const got = [];
    const c = { console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, isFinite, isNaN, parseInt, parseFloat, THREE, Float32Array, Uint32Array, Uint16Array, Uint8ClampedArray,
      performance: { now: () => Date.now() }, navigator: {}, setTimeout, setInterval, clearTimeout, clearInterval,
      document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }) }), style: {} }), getElementById: () => null, addEventListener() {} } };
    c.self = c; c.window = c; c.globalThis = c;
    if (withProps) c.Vehicles = { propsBegin: () => true, prop: (...a) => { got.push(a); return true; }, propsBuild: (scene) => { c.__built = (c.__built | 0) + 1; return got.length; } };
    vm.createContext(c);
    FILES.forEach(f => vm.runInContext(read(f), c, { filename: f }));
    const r = vm.runInContext(`(function(){ var s = new THREE.Scene(); World.reset(); World.buildMap(s, ${JSON.stringify(mapId)});
      var G = World._internals().sceneRef(), wheels = 0, ghosts = 0, meshes = 0;
      G.traverse(function (o) { if (!o.isMesh) return; meshes++; if (o.userData && o.userData.ghost) ghosts++; });
      return { c: World.colliders.map(function (c) { return [c[0], c[1], c[2], c[3], c[4], c[5]].join(','); }), props: !!World._props, meshes: meshes, ghosts: ghosts}; })();`, c);
    r.got = got; r.built = c.__built | 0;
    return r;
  }
  const maps = ['urban', 'urbansmall', 'urbansmall2'], res = {};
  let same = true, counts = [];
  maps.forEach(m => {
    let A, B;
    try { A = world(m, false); B = world(m, true); } catch (e) { A = null; console.log('        ' + m + ': ' + e.message); }
    if (!A || !B) { same = false; return; }
    res[m] = { A, B };
    if (A.c.length !== B.c.length || A.c.some((s, i) => s !== B.c[i])) same = false;
    const by = {}; B.got.forEach(g => { by[g[0]] = (by[g[0]] | 0) + 1; });
    counts.push(m + ' ' + B.got.length + ' (' + Object.keys(by).map(k => by[k] + ' ' + k).join(', ') + ')');
  });
  ok(same && maps.every(m => res[m] && res[m].A.c.length > 1000), 'with the parked vehicles drawn as MODELS the collider list is identical, entry for entry, to the one with boxes — on Urban [' + (res.urban ? res.urban.A.c.length : '?') + '], Urban Small and Urban Small 2: cover, pathing and the server\'s map are untouched');
  ok(maps.every(m => res[m] && !res[m].A.props && res[m].B.props && res[m].B.got.length >= 8 && res[m].B.built === 1), 'every parked vehicle is handed to the models: ' + counts.join(' · '));
  ok(maps.every(m => res[m] && res[m].B.ghosts === 0 && res[m].B.meshes < res[m].A.meshes), 'and its boxes are no longer drawn: not one ghost box is in the scene');
  ok(res.urbansmall && res.urbansmall.B.got.some(g => g[0] === 'bus') && res.urbansmall.B.got.some(g => g[0] === 'police') && res.urbansmall.B.got.some(g => g[0] === 'van') && res.urbansmall.B.got.some(g => g[0] === 'truck') && res.urbansmall.B.got.some(g => g[0] === 'car'),
    'Urban Small — where nobody drives — has all five kinds standing in it as models');
  ok(res.urban && res.urban.B.got.every(g => kinds.indexOf(g[0]) >= 0 && typeof g[1] === 'number' && isFinite(g[2]) && isFinite(g[3]) && isFinite(g[4])), 'every one has a kind, a colour, a place and a heading');
  /* each model stands inside the footprint of the box it replaced (centre within the old hull's bounds) */
  const UB = res.urban ? res.urban.B : null;
  ok(UB && UB.got.every(g => UB.c.some(s => { const c = s.split(',').map(Number); return g[2] >= c[0] - 0.01 && g[2] <= c[3] + 0.01 && g[3] >= c[2] - 0.01 && g[3] <= c[5] + 0.01 && c[1] < 1.2 && c[4] > 0.6 && c[4] < 3.4; })),
    'and each model stands where a vehicle\'s hull collider is: none is a picture of a car you can walk through');
}

/* ------------------------------------------------------------------ F */
console.log('--- F. the client, and the wiring ---');
{
  const srv = read('server.js'), sys = read('public/src/weapons/system.js'), net = read('public/src/networking/net.js'), game = read('public/src/core/game.js'), html = read('public/index.html'), fx = read('public/src/effects/effects.js'), ui = read('public/src/ui/ui.js'), css = read('public/css/style.css');
  ok(/d\.type === 'molotov'\) \{ const mp = room\.players\.get\(socket\.id\); if \(mp\) mp\.burnCredit = Math\.min\(6, \(mp\.burnCredit \| 0\) \+ 1\)/.test(srv) && /socket\.on\('burn'/.test(srv) && /if \(\(p\.burnCredit \| 0\) <= 0\) return ack\(\{ ok: false \}\);\s*p\.burnCredit--;\s*ack\(\{ ok: !!Hazards\.burn\(room, p, pos\) \}\)/.test(srv),
    'server: a relayed molotov earns one fire, and "burn" spends it — no bottle thrown, no fire lit');
  ok(/else if \(d\.w === 'molotov'\) \{\s*return;/.test(srv), 'server: a client\'s damage claim for a molotov is no longer a hit (the fire is the server\'s; nothing is counted twice)');
  ok(/Marks\.start\(room\);/.test(srv) && (srv.match(/Marks\.start\(room\)/g) || []).length === 2 && /marks: Marks\.list\(room\)/.test(srv), 'server: marks start clean with every match (both start paths) and ride matchStart for a late joiner');
  ok(!/w: 'molotov'/.test(sys) && /Net\.burn\(\{ p: \[at\.x, at\.y, at\.z\] \}\)/.test(sys) && /FX\.fireSplash/.test(sys) && !/fires\.push/.test(sys), 'client: the thrower reports where the bottle broke and claims no burn damage; everybody sees it break');
  ok(/burn: function \(d, cb\) \{ if \(socket\) socket\.emit\('burn', d, cb\); \}/.test(net) && /FX\.mineBlast\(mp\)/.test(net) && /Marks\.add\(d\.mark\)/.test(net) && (net.match(/Marks\.add\(d\.mark\)/g) || []).length === 2,
    'client: mineBoom draws the mine\'s own blast and lays its crack; fireZone lays its burn');
  ok(/Marks\.init\(scene\)/.test(game) && /Marks\.sync\(d\.marks\)/.test(game) && /Marks\.update\(dt\)/.test(game) && html.indexOf('src/effects/marks.js') > html.indexOf('src/effects/effects.js') && html.indexOf('src/effects/marks.js') < html.indexOf('src/core/game.js'),
    'client: marks.js is loaded, started with the match, synced for a late joiner and stepped each frame');
  ok(/function fire\(pos, radius, sec(, opt)?\)/.test(fx) && /function mineBlast\(pos\)/.test(fx) && /function fireSplash\(pos, radius\)/.test(fx) && /fire: fire, fireStop: fireStop, fireSplash: fireSplash, mineBlast: mineBlast/.test(fx) && !/new THREE\.PlaneGeometry\(1\.4, h\)/.test(fx),
    'effects: a fire, a bottle splash and a mine blast exist and are exported; the upright orange rectangles are gone');
  ok(/s\.on\('toast'/.test(net), 'client: the server\'s warning toast (GRENADE) is shown');
  ok(/id="ops-brief"/.test(html) && /class="ops-fx"/.test(html) && /id="end-ops"/.test(html) && /function opsStage\(d, mode, humans\)/.test(ui) && /function opsDebrief\(d\)/.test(ui) && /#screen-lobby\.ops/.test(css) && /#end-overlay\.ops-end/.test(css) && /@keyframes eoStamp/.test(css),
    'Bot Ops has its own staging area (the threat briefing) and its own ending (the debrief): markup, logic and styles are all present');
  ok(/mode\.cat === 'bots' \? 'LAUNCH OPERATION' : 'START MATCH'/.test(ui) && /if \(opsRoster && t !== 'a'\) return;/.test(ui) && /sidesN === 2 && mBrief\.cat !== 'bots'/.test(ui), 'the staging area: one roster (the strike team), no team names to edit, and the button launches an operation');
  /* the briefing tells the truth: what it says the squad carries and how many they face come from the config the server uses */
  ok(/CFG\.botCountFor\(map, humans\)/.test(ui) && /kit\.frags \+ ' frags'/.test(ui) && /kit\.mines \+ ' mines'/.test(ui), 'the briefing\'s head count and kit are read from the same config the server deals from');
}
/* the debrief, run: the real ui.js against a made-up result */
{
  const cache = {};
  const mk = (id) => { const el = { id, style: { setProperty(k, v) { this[k] = v; } }, dataset: {}, children: [], _cls: {}, innerHTML: '', textContent: '', className: '', value: '', firstChild: { nodeType: 3, nodeValue: '' }, options: [],
    get parentNode() { return el._parent || (el._parent = mk(id + ':parent')); },
    classList: { add(c) { el._cls[c] = 1; }, remove(c) { delete el._cls[c]; }, toggle(c, on) { if (on === undefined) on = !el._cls[c]; if (on) el._cls[c] = 1; else delete el._cls[c]; return !!on; }, contains(c) { return !!el._cls[c]; } },
    appendChild(c) { el.children.push(c); return c; }, removeChild() {}, addEventListener() {}, setAttribute(k, v) { el['@' + k] = v; }, removeAttribute(k) { delete el['@' + k]; }, querySelectorAll() { return []; }, querySelector() { return null; }, focus() {}, offsetWidth: 0 }; return el; };
  const doc = { getElementById: (id) => cache[id] || (cache[id] = mk(id)), createElement: (t) => mk('<' + t + '>'), addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, body: mk('body'), activeElement: null, documentElement: mk('html') };
  const c = { console, Math, Date, JSON, document: doc, navigator: {}, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, localStorage: { getItem: () => null, setItem() {} }, location: { search: '', hash: '' }, performance: { now: () => 0 } };
  c.window = c; c.self = c; vm.createContext(c);
  ['public/src/config/weapons.config.js', 'public/src/config/gameplay.config.js', 'public/src/config/loot.config.js', 'public/src/config/world.config.js', 'public/src/config/index.js'].forEach(f => vm.runInContext(read(f), c, { filename: f }));
  c.Net = new Proxy({}, { get: () => () => {} });
  vm.runInContext(read('public/src/ui/ui.js'), c, { filename: 'ui.js' });
  const P = (win) => [{ id: 'p1', name: 'Rahul', team: 'a', kills: win ? 21 : 5, deaths: 6, assists: 2, damage: 2400, bestStreak: 6, mineKills: 3, blastKills: 5 }, { id: 'p2', name: 'Bubka', team: 'a', kills: 9, deaths: 8, assists: 1, damage: 1300, bestStreak: 3, mineKills: 1, blastKills: 2 },
    { id: 'b1', name: 'Viper', bot: true, team: 'b', kills: 10, deaths: 14, assists: 0, damage: 900, bestStreak: 2, blastKills: 2 }, { id: 'b2', name: 'Ghost', bot: true, team: 'b', kills: 8, deaths: 16, assists: 0, damage: 700, bestStreak: 2, mineKills: 1 }];
  const lobby = (mode) => ({ code: 'ABCDE', hostId: 'p1', state: 'lobby', settings: { mode, map: 'urbansmall', minutes: 10, killTarget: 0, teamNames: {} }, players: [{ id: 'p1', name: 'Rahul', team: mode === 'ffa' ? null : 'a', ready: true, color: '#f0a232' }] });
  const end = (win) => { const pl = P(win), tk = { a: pl[0].kills + pl[1].kills, b: 18 }; return { reason: 'time', winnerId: null, winnerTeam: tk.a > tk.b ? 'a' : tk.a < tk.b ? 'b' : null, teamKills: tk, players: pl, insights: {} }; };
  let threw = null, r = {};
  try {
    vm.runInContext('UI.init();', c);
    c.__l = lobby('box'); vm.runInContext('UI.updateLobby(__l, "p1");', c);
    r.ops = !!cache['screen-lobby']._cls.ops; r.threat = cache['screen-lobby']['@data-threat']; r.host = cache['ops-hostiles'].textContent; r.rows = cache['ops-rows'].innerHTML; r.level = cache['ops-level'].textContent;
    r.start = cache['btn-start'].textContent; r.brief = cache['mode-brief'].innerHTML; r.names = cache['team-name-row'].style.display; r.pips = (cache['ops-pips'].innerHTML.match(/<i /g) || []).length;
    c.__e = end(true); vm.runInContext('UI.showEnd(__e, "p1", true);', c);
    r.win = { cls: !!cache['end-overlay']._cls['ops-end'], html: cache['end-ops'].innerHTML, hidden: !!cache['end-ops']._cls.hidden, title: cache['end-title'].textContent, sub: cache['end-sub'].textContent, share: cache['end-ops'].style['--eo-share'] };
    c.__e2 = end(false); vm.runInContext('UI.showEnd(__e2, "p1", true);', c);
    r.lose = { html: cache['end-ops'].innerHTML, title: cache['end-title'].textContent };
    vm.runInContext('UI.hideEnd();', c); r.put = !!cache['end-ops']._cls.hidden && !cache['end-overlay']._cls['ops-end'];
    c.__l2 = lobby('ffa'); vm.runInContext('UI.updateLobby(__l2, "p1");', c);
    r.off = !cache['screen-lobby']._cls.ops && cache['ops-brief'].style.display === 'none' && cache['btn-start'].textContent === 'START MATCH';
    c.__e3 = end(true); c.__e3.winnerTeam = null; c.__e3.teamKills = null; c.__e3.winnerId = 'p1'; vm.runInContext('UI.showEnd(__e3, "p1", true);', c);
    r.plain = !cache['end-overlay']._cls['ops-end'] && !!cache['end-ops']._cls.hidden && cache['end-ops'].innerHTML === '';
  } catch (e) { threw = e.stack || e.message; }
  ok(!threw && typeof c.UI.updateLobby === 'function', 'the real ui.js renders a Bot Ops lobby, two endings and an ordinary lobby without throwing' + (threw ? ' [' + String(threw).slice(0, 300) + ']' : ''));
  ok(r.ops && r.threat === 'extreme' && r.level === 'EXTREME' && +r.host === CFG.botCountFor('urbansmall', 1) && r.pips === +r.host, 'choosing Bot Ops · Extreme turns the lobby into the briefing: threat EXTREME, ' + r.host + ' hostiles counted for a squad of one, a pip for each');
  ok(/THEY CARRY/.test(r.rows || '') && /3 frags and 2 mines/.test(r.rows || '') && /8 frags/.test(r.rows || '') && /10 mines/.test(r.rows || '') && /WARNING/.test(r.rows || '') && /IT IS WON/.test(r.rows || ''), 'it says what they carry, what you carry, and how it is won — and Extreme adds the grenade warning');
  ok(r.start === 'LAUNCH OPERATION' && /Bot Ops/.test(r.brief || '') && !/3 v 3/.test(r.brief || '') && r.names === 'none', 'the brief no longer calls it "Team Battle · 3 v 3"; the team-name boxes are gone; the button reads LAUNCH OPERATION');
  ok(r.win && r.win.cls && !r.win.hidden && /MISSION COMPLETE/.test(r.win.html) && r.win.title === 'MISSION COMPLETE' && />30<\/b><span>HOSTILES DOWN/.test(r.win.html) && />14<\/b><span>OPERATORS LOST/.test(r.win.html) && />7<\/b><span>KILLS BY BLAST/.test(r.win.html) && />4<\/b><span>KILLS BY MINE/.test(r.win.html),
    'a Bot Ops match the squad wins ends on the debrief: MISSION COMPLETE, 30 hostiles down, 14 operators lost, 7 by blast, 4 by mine — the squad\'s numbers, not the bots\'');
  ok(r.win && r.win.share === '63%' && /STRIKE TEAM 30/.test(r.win.sub) && /18 HOSTILES/.test(r.win.sub), 'the bar is the squad\'s share of the kills [' + (r.win ? r.win.share : '?') + '], and the board under it reads "' + (r.win ? r.win.sub : '') + '"');
  ok(r.lose && /MISSION FAILED/.test(r.lose.html) && r.lose.title === 'MISSION FAILED', 'one the squad loses is stamped MISSION FAILED');
  ok(r.put && r.off && r.plain, 'leaving it puts the debrief away; an ordinary mode gets the ordinary lobby and the ordinary ending');
}

/* ------------------------------------------------------------------ L */
(async function live() {
  const done = () => { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); };
  const URL = process.env.US_URL || 'http://localhost:3000';
  let ioc; try { ioc = require('socket.io-client'); } catch (e) { ioc = null; }
  const up = ioc && await new Promise(r => { const s = ioc(URL, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 1500 }); s.on('connect', () => { s.disconnect(); r(true); }); s.on('connect_error', () => r(false)); setTimeout(() => r(false), 2000); });
  if (!up) { console.log('--- L. live: SKIPPED (no server on ' + URL + ' — npm start, then run again) ---'); return done(); }
  console.log('--- L. live: a bottle, a victim, a real server ---');
  const wait = ms => new Promise(r => setTimeout(r, ms)), ack = (s, ev, d) => new Promise(r => { const t = setTimeout(() => r(null), 2500); s.emit(ev, d, x => { clearTimeout(t); r(x); }); });
  const mk = async () => { const s = ioc(URL, { transports: ['websocket'], forceNew: true }); await new Promise(r => s.on('connect', r)); return s; };
  const A = await mk(), T = await mk();
  const st = { start: null, spawn: {}, zones: [], ends: [], deaths: [], dmg: [] };
  A.on('matchStart', d => { st.start = d; });
  [A, T].forEach(s => s.on('spawn', d => { if (d.id === s.id) st.spawn[s.id] = d; }));
  A.on('fireZone', d => st.zones.push(d)); A.on('fireZoneEnd', d => st.ends.push(d)); A.on('death', d => st.deaths.push(d)); A.on('damaged', d => st.dmg.push(d));
  const res = await ack(A, 'createRoom', { name: 'Victim', settings: { mode: 'ffa', map: 'urbansmall', minutes: 10, killTarget: 0, backfill: false } });
  await ack(T, 'joinRoom', { name: 'Thrower', code: res.code });
  A.emit('setReady', { v: true }); T.emit('setReady', { v: true }); await wait(300); A.emit('startMatch');
  for (let i = 0; i < 100 && !(st.start && st.spawn[A.id] && st.spawn[T.id]); i++) await wait(100);
  if (!st.start) { ok(false, 'the match started'); return done(); }
  const pa = st.spawn[A.id].pos || st.spawn[A.id].p, pt = st.spawn[T.id].pos || st.spawn[T.id].p;
  const say = (s, p) => s.emit('st', { p, ry: 0, rx: 0, cr: 0, mv: 0, ln: 0, wp: 0, ping: 20 });
  /* the thrower walks to within a throw of the victim (15 m/s, which the server accepts), then both stand */
  const hb = setInterval(() => {
    const dx = pa[0] - pt[0], dz = pa[2] - pt[2], d = Math.hypot(dx, dz);
    if (d > 26) { pt[0] += dx / d * 1.5; pt[2] += dz / d * 1.5; }
    say(A, pa); say(T, pt);
  }, 100);
  await wait((CFG.spawnProtectFor ? CFG.spawnProtectFor('urbansmall') : 3) * 1000 + 700);
  for (let i = 0; i < 200 && Math.hypot(pa[0] - pt[0], pa[2] - pt[2]) > 27; i++) await wait(100);
  await wait(400);
  const at = [pa[0], pa[1] - 0.9, pa[2]];
  /* a fire nobody threw */
  const no = await ack(T, 'burn', { p: at }); await wait(300);
  ok(no && no.ok === false && st.zones.length === 0, 'a "burn" with no bottle thrown lights nothing');
  /* a bottle thrown; the old client-side damage claim sent as well */
  T.emit('throw', { type: 'molotov', o: pt, v: [0, 4, 0] }); await wait(120);
  T.emit('hit', { victim: A.id, w: 'molotov', dmg: 95, part: 'body', vp: pa });
  await wait(250);
  ok(st.dmg.length === 0, 'a client\'s molotov damage claim does nothing any more');
  const yes = await ack(T, 'burn', { p: at }); await wait(400);
  const z = st.zones[0];
  ok(yes && yes.ok && z && z.k === 'molotov' && z.by === T.id && z.mark && z.mark[4] === 1, 'the thrown bottle\'s "burn" lights a fire for the whole room, with the burn it will leave');
  const again = await ack(T, 'burn', { p: at });
  ok(again && again.ok === false && st.zones.length === 1, 'one bottle, one fire: a second "burn" for the same throw is refused');
  /* the thrower dies (steps into his own fire far away is not needed: he disconnects from the fight by dying to the zone) — here he simply stops existing for the server */
  for (let i = 0; i < 70 && !st.deaths.some(d => d.victimId === A.id); i++) await wait(100);
  const d = st.deaths.find(x => x.victimId === A.id);
  ok(d && d.weapon === 'molotov' && d.killerId === T.id, 'the victim, standing in it, burns to death on the server\'s clock — killed by the thrower, weapon "molotov"');
  for (let i = 0; i < 80 && !st.ends.length; i++) await wait(100);
  ok(st.ends.some(e => e.id === z.id), 'and the fire goes out when its ' + MO.burnSec + ' s are up');
  /* somebody who joins now was not here for any of it */
  const J = await mk(); let late = null; J.on('matchStart', d2 => { late = d2; });
  await ack(J, 'joinRoom', { name: 'Late', code: res.code });
  for (let i = 0; i < 30 && !late; i++) await wait(100);
  ok(late && Array.isArray(late.marks) && late.marks.length === 1 && late.marks[0][3] === 1 && late.marks[0].length === 5, 'and somebody who joins the match after all that is sent the burn it left: the ground is the same for everyone');
  J.disconnect();
  clearInterval(hb); A.disconnect(); T.disconnect();
  done();
})().catch(e => { console.log('  FAIL  live section threw: ' + (e && e.message)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
