/* verify-v222 — EVERY GUN LOOKED AT AGAIN, AND THE FLAMETHROWER (v2.22).

   Rahul, 3 December (night):
     "Gunshot animations across all guns thora better karo, best to original
      animation karo gunshot gun travel yeh sab ko better karo ekdum original
      type across all modes and across all maps"
     "Ek flamethrower gun add karo uska animation sahi karo jo basically flame
      throw kare 100 bullets ... all modes mei yeh available rehna chahiye, gun
      shot karne se 30m tak saare enemy ka health down ..."
     "Bot mode mei yeh auto rahega in gun scroll from the very second, but
      normal mode mei drop mei rahega ... ekdum solid animation and motion
      graphics hona chahiye iss gun ka."
   and, asked how hard it hits: "100 fuel / 10 shots" -> TEN SHOTS TO KILL.

   A. THE FLAMETHROWER'S NUMBERS, and where it is found.
   B. THE RULE, on the real combat.js: ten shots, fire goes round armour, the
      cadence is kept per victim.
   C. THE EFFECTS, headless (the real effects.js on real three): a round that
      travels, an arrival that waits for it, a flash by class, the jet.
   D. THE WIRING, read.
   L. LIVE (only when a server answers on :3000): three sockets, one stream.

   Run: node tools/verify-v222.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const FW = CFG.WEAPONS.flamer;

/* ------------------------------------------------------------------ A */
console.log('--- A. the flamethrower: its numbers, and where it is found ---');
{
  ok(FW && FW.flame === 1 && FW.mag === 100 && FW.reserve === 0 && FW.reload === 0, '"100 bullets": the tank holds 100, and that is all there is — no reserve, nothing to reload');
  ok(FW.dmg === 10 && Math.ceil(100 / FW.dmg) === 10, '"100 fuel / 10 shots": a shot takes ' + FW.dmg + ' of 100 health — TEN shots kill');
  ok(FW.rpm === 600 && FW.range === 30 && FW.cone >= 5 && FW.cone <= 12, 'ten shots a second (a second of flame on somebody kills; the tank is ten seconds); it reaches 30 m; its cone is ' + FW.cone + ' degrees either side');
  ok(FW.head === 1 && FW.legs === 1 && CFG.WEAPON_ORDER.indexOf('flamer') >= 0, 'no head or leg multiplier — fire is fire — and it is in the weapon order (so it has a place in the hand\'s cycle)');
  const it = CFG.LOOT_ITEMS.wpn_flamer;
  ok(it && it.kind === 'weapon' && it.w === 'flamer' && !it.bigOnly && !it.retired && CFG.AIRDROP.exoticPool.indexOf('wpn_flamer') >= 0, '"normal mode mei drop mei rahega": it is in the supply drop\'s pool, and no longer a big-maps-only item');
  const maps = Object.keys(CFG.MAPS), modes = Object.keys(CFG.MODES);
  const refused = []; modes.forEach(md => maps.forEach(mp => { if (!CFG.lootAllowed(md, mp, 'wpn_flamer')) refused.push(md + '@' + mp); }));
  ok(refused.length === 0, '"all modes mei yeh available rehna chahiye": a drop may carry it in every one of ' + modes.length + ' modes on every one of ' + maps.length + ' maps' + (refused.length ? ' [refused: ' + refused.slice(0, 6).join(' ') + ']' : ''));
  const assault = modes.filter(m => CFG.isAssault(m));
  ok(assault.length >= 1 && assault.every(m => CFG.gunAllowed(m, 'flamer') && !CFG.gunAllowed(m, 'uzi') && CFG.gunAllowed(m, 'ak47')), 'Assault included (' + assault.join(', ') + '): the one firearm there that is not a rifle — an SMG is still refused');
  const sys = read('public/src/weapons/system.js');
  ok(/var BOTOPS_WEAPONS = BASE_WEAPONS\.concat\(\['flamer'\]\);/.test(sys) && /CFG\.MODES\[m\.mode\]\.cat === 'bots' && CFG\.WEAPONS\.flamer\) return BOTOPS_WEAPONS;/.test(sys),
    '"Bot mode mei yeh auto rahega in gun scroll from the very second": Bot Ops\' starting kit is the base kit plus the flamethrower');
  ok(CFG.modesInCat('bots').length === 3 && /baseWeapons\(\)\.forEach\(function \(n\) \{ var bw = CFG\.WEAPONS\[n\]; if \(bw\) ammo\[n\] = \{ mag: eff\(n\)\.mag, reserve: bw\.reserve \}; \}\);/.test(sys), 'and it starts FULL: the match reset loads every starting weapon (a tank that was never filled threw on the first trigger pull)');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. the rule, on the real combat.js ---');
{
  const clock = { t: 9e6 }, ev = [], now = () => clock.t;
  const io = { to: () => ({ emit: (e, d) => ev.push([e, d]) }) };
  const modeInfo = () => ({ teams: false });
  const room = { code: 'V222', state: 'playing', settings: { mode: 'ffa', map: 'urban' }, players: new Map(), teamKills: {}, startedAt: clock.t };
  const Combat = require(path.join(ROOT, 'server/lib/combat.js'))({ io, now, modeInfo, lootAdd() {}, scheduleRespawn() {}, endMatch() {}, Nuke: { onKill() {} }, Rooms: { colorFor: () => '#fff' }, pushLobby() {}, spawnPlayer() {},
    Mines: { clear() {} }, Drones: { onOwnerDeath() {} }, Hazards: {}, vehShield: () => false, onKillStreak() {}, onDeathClearStreakReward() {} });
  const add = (id, extra) => { const p = Object.assign({ id, name: id, alive: true, hp: 100, team: null, pos: [0, 0.9, 0], kills: 0, deaths: 0, streak: 0, armorLvl: 0, armorDur: 0, helmLvl: 0, helmDur: 0, shieldHp: 0, lastShotAt: {}, history: [], rd: {}, assists: 0, connected: true }, extra || {}); room.players.set(id, p); return p; };
  const S = add('Shooter'), Bare = add('Bare'), Vest = add('Vest', { armorLvl: 3, armorDur: 200 }), Shield = add('Shield', { shieldHp: 300, shieldLvl: 2 }), Rifle = add('Rifle', { armorLvl: 3, armorDur: 200 });
  let n = 0; while (Bare.alive && n < 30) { Combat.applyDamage(room, Bare, FW.dmg, 'Shooter', 'flamer', false, false); n++; }
  ok(n === 10 && !Bare.alive, 'ten shots of it kill a player at full health — not nine, not eleven');
  Combat.applyDamage(room, Vest, FW.dmg, 'Shooter', 'flamer', false, false); Combat.applyDamage(room, Shield, FW.dmg, 'Shooter', 'flamer', false, false);
  Combat.applyDamage(room, Rifle, 30, 'Shooter', 'ak47', false, false);
  ok(Vest.hp === 100 - FW.dmg && Vest.armorDur === 200 && Shield.hp === 100 - FW.dmg && Shield.shieldHp === 300, 'fire goes round a Level 3 vest and a Level 2 shield: the shot lands whole, the plates are untouched');
  ok(Rifle.hp > 100 - 30 && Rifle.armorDur < 200, '(a rifle round into the same vest is still soaked: the vest works as it did)');
  const dd = ev.filter(e => e[0] === 'death').map(e => e[1]);
  ok(dd.length === 1 && dd[0].weapon === 'flamer' && dd[0].killerId === 'Shooter' && S.kills === 1, 'the kill is the shooter\'s and reads "flamer"');
  /* the cadence, per victim */
  const R = Combat.fireRateOk, sh = add('Rate');
  const a1 = R(sh, 'flamer', 'v1'), b1 = R(sh, 'flamer', 'v2'), a2 = R(sh, 'flamer', 'v1');
  clock.t += 60; const a3 = R(sh, 'flamer', 'v1'); clock.t += 30; const a4 = R(sh, 'flamer', 'v1');
  ok(a1 && b1 && !a2 && a3 && !a4, 'one shot burns everybody in the stream — two victims in the same instant are both accepted — but nobody is burnt faster than the gun fires (a repeat within ' + Math.round(60000 / FW.rpm * 0.55) + ' ms is refused)');
  const r1 = R(sh, 'ak47', 'v1'), r2 = R(sh, 'ak47', 'v2');
  ok(r1 && !r2, 'every other gun keeps one cadence for the gun, as before');
  ok(!CFG.isBlastKill('flamer'), 'a flame kill is not a BLAST kill on the scorecard');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. the effects ---');
{
  const THREE = require('three');
  const canvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : () => ({ addColorStop() {} })), set: () => true }), style: {} });
  const c = { console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, isFinite, isNaN, parseInt, parseFloat, THREE, Float32Array, Uint32Array, Uint16Array, Uint8Array, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    performance: { now: () => 0 }, navigator: {}, CFG, document: { createElement: canvas, getElementById: () => null, addEventListener() {}, body: null }, AudioSys: { bounce() {}, explosion() {} }, World: { rayHit: () => null } };
  c.self = c; c.window = c; c.globalThis = c;
  vm.createContext(c);
  let threw = null, r = {};
  try {
    vm.runInContext(read('public/src/effects/effects.js') + '\nthis.FX = FX;', c, { filename: 'effects.js' });
    c.__scene = new THREE.Scene(); c.__cam = new THREE.PerspectiveCamera(); c.__cam.position.set(0, 1.6, 0);
    r = vm.runInContext(`(function () {
      var out = {}, s = __scene; FX.init(s, __cam);
      var names = Object.keys(CFG.WEAPONS).filter(function (n) { var w = CFG.WEAPONS[n]; return w.rpm && !w.gear && w.type !== 'melee' && w.type !== 'rocket' && !w.flame && w.type !== 'drone' && w.type !== 'emp' && w.type !== 'c4' && w.type !== 'bow'; });
      out.kinds = {}; names.forEach(function (n) { var K = FX.gunKind(n); out.kinds[n] = K.flash + '/' + K.spd + '/' + K.len; });
      out.names = names;
      var meshes = function () { return s.children.length; };
      /* a round: it takes time, and it is short. What it does when it lands is asked for in the same instant as the shot (as the game does) and WAITS */
      var from = new THREE.Vector3(0, 1.5, 0), to = new THREE.Vector3(0, 1.5, -66), P = new THREE.Vector3(-5, 1.5, -66);
      var n0 = meshes(); out.dur = FX.tracer(from, to, 0xffffff, 'ak47'); out.made = meshes() - n0;
      var core = s.children[n0 + 0];
      var k0 = meshes(); FX.impact(to.clone(), new THREE.Vector3(0, 0, 1)); out.deferred = meshes() - k0; out.queued = FX._later().length;
      out.durSniper = FX.tracer(from, new THREE.Vector3(5, 1.5, -66), 0xffffff, 'sniper'); out.durPistol = FX.tracer(from, P, 0xffffff, 'pistol');
      k0 = meshes(); FX.bloodPuff(P.clone()); out.deferred += meshes() - k0; out.queued2 = FX._later().length;
      FX.update(0.05); out.z1 = core.position.z; out.len1 = core.scale.z; FX.update(0.05); out.z2 = core.position.z;
      out.midair = FX._later().length; out.tHit = 0; out.tBlood = 0; out.jump = 0;
      for (var i = 0, T = 0.1; i < 40; i++) {
        var q0 = FX._later().length, m0 = meshes(); FX.update(0.01); T += 0.01;
        var q1 = FX._later().length;
        if (q0 === 2 && q1 < 2) { out.tHit = T; out.jump = meshes() - m0; }
        if (q0 >= 1 && q1 === 0) out.tBlood = T;
      }
      out.queuedAfter = FX._later().length;
      /* something with no round on its way lands at once */
      var k1 = meshes(); FX.impact(new THREE.Vector3(40, 1, 40)); out.atOnce = meshes() - k1;
      /* a flash by class */
      var count = function (w) { var a = meshes(); FX.muzzle(new THREE.Vector3(0, 1.5, -1), true, w, new THREE.Vector3(0, 0, -1)); return meshes() - a; };
      out.flash = { pistol: count('pistol'), ak47: count('ak47'), shotgun: count('shotgun'), sniper: count('sniper') };
      /* the jet */
      var j0 = meshes(); FX.flameJet('me', new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 0, -1), 30, 30, true);
      var J = FX._jets().me; out.pool = J.parts.length; out.jetMeshes = meshes() - j0; var first = J.parts.slice();
      var far = 0, near = 1e9, alive = 0;
      for (var f = 0; f < 60; f++) { FX.flameJet('me', new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 0, -1), 30, 30, true); FX.update(1 / 60); }
      J.parts.forEach(function (P) { if (!P.on || P.smoke) return; alive++; var d = -P.s.position.z; if (d > far) far = d; if (d < near) near = d; });
      out.alive = alive; out.far = far; out.near = near; out.beam = J.beam.visible && J.beam.scale.z > 10;
      out.same = J.parts.length === first.length && J.parts.every(function (P, k) { return P === first[k]; });
      /* at a wall it stops at the wall */
      for (f = 0; f < 90; f++) { FX.flameJet('me', new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 0, -1), 30, 8, true); FX.update(1 / 60); }
      var past = 0; J.parts.forEach(function (P) { if (P.on && !P.smoke && -P.s.position.z > 9.5) past++; }); out.pastWall = past; out.wallFires = FX._fires().length;
      /* let go: it dies away and is freed */
      for (f = 0; f < 60 * 5; f++) FX.update(1 / 60);
      out.freed = !FX._jets().me; out.afterFree = meshes() - j0 - out.wallFires * 0;
      /* a body on fire carries it */
      var where = { x: 3, y: 0, z: 3 }, F = FX.aflame(function () { return where; }, 1.5);
      where = { x: 9, y: 0, z: -4 }; FX.update(1 / 60);
      out.follow = F ? [F.grp.position.x, F.grp.position.z] : null; out.hull = !!(F && F.hull);
      /* shot after shot on the same body is ONE fire that burns on, not a fire a shot */
      var f0 = FX._fires().length, B1 = FX.aflame(function () { return where; }, 1.5, 'v9'); for (f = 0; f < 30; f++) FX.update(1 / 60);
      var B2 = FX.aflame(function () { return where; }, 1.5, 'v9'), B3 = FX.aflame(function () { return where; }, 1.5, 'v8');
      out.oneFire = !!B1 && B1 === B2 && !!B3 && B3 !== B1 && B1.dur > 1.9 && FX._fires().filter(function (x) { return x === B1 || x === B3; }).length === 2;
      return out; })()`, c);
  } catch (e) { threw = e.stack || e.message; }
  ok(!threw, 'the real effects.js runs headless on real three: rounds, flashes, a jet, a body on fire' + (threw ? ' [' + String(threw).slice(0, 400) + ']' : ''));
  if (!threw) {
    if (process.env.V222_DEBUG) console.log(JSON.stringify(r));
    const K = r.kinds, classes = new Set(Object.values(K));
    ok(r.names.length >= 15 && classes.size === 6 && K.pistol !== K.ak47 && K.shotgun !== K.ak47 && K.sniper !== K.ak47 && K.uzi !== K.ak47 && K.m249 !== K.ak47,
      '"across all guns": every one of the ' + r.names.length + ' firearms is given a class from its own numbers — ' + classes.size + ' classes; a pistol, an SMG, a rifle, a shotgun, a sniper and an LMG do not flash or fly alike');
    const same = (list, ref) => list.filter(n => K[n] !== undefined && K[n] !== K[ref]);
    const wrong = same(['m4a1', 'scarh', 'aug', 'famas', 'akm', 'garand', 'mk14'], 'ak47').concat(same(['p90', 'ump9', 'mp5', 'vector'], 'uzi'), same(['aa12'], 'shotgun'), same(['kar98', 'awm', 'k98w'], 'sniper'));
    ok(wrong.length === 0, 'and each is in the class a player would put it in: the rifles with the AK (a FAMAS is fast but it is a rifle), the pistol-calibre automatics with the UZI, both shotguns, all four bolt-actions' + (wrong.length ? ' [' + wrong.join(' ') + ']' : ''));
    ok(Math.abs(r.dur - 66 / 330) < 1e-6 && r.durSniper < r.dur && r.durPistol > r.dur && r.made >= 2, '"gun travel": a rifle round takes ' + r.dur.toFixed(2) + ' s to cover 66 m — a sniper\'s less, a pistol\'s more');
    ok(r.z1 < -1 && r.z2 < r.z1 - 5 && r.len1 <= 7.01 && r.len1 > 1, 'and it is a short bright streak that MOVES: ' + r.len1.toFixed(1) + ' m long, ' + (-r.z1).toFixed(0) + ' m out after 0.05 s, ' + (-r.z2).toFixed(0) + ' m after 0.1 s');
    ok(r.deferred === 0 && r.queued === 1 && r.queued2 === 2 && r.midair === 2 && r.jump >= 8 && r.queuedAfter === 0 && Math.abs(r.tHit - r.dur) < 0.021 && Math.abs(r.tBlood - r.durPistol) < 0.021,
      'what it does on arrival WAITS for it: the dust, chips and sparks land ' + r.tHit.toFixed(2) + ' s after the trigger (the round took ' + r.dur.toFixed(2) + '), the blood ' + r.tBlood.toFixed(2) + ' s after (' + r.durPistol.toFixed(2) + ') — not when the trigger was pulled');
    ok(r.atOnce >= 8, 'an impact with no round on its way (a simulated sniper round, an explosion\'s) is drawn at once, as before');
    ok(r.flash.pistol < r.flash.ak47 && r.flash.ak47 < r.flash.shotgun && r.flash.sniper > r.flash.ak47, 'the flash is the gun\'s: a pistol ' + r.flash.pistol + ' pieces, a rifle ' + r.flash.ak47 + ', a sniper ' + r.flash.sniper + ', a shotgun ' + r.flash.shotgun + ' (bloom, smoke, burning powder)');
    ok(r.pool >= 60 && r.jetMeshes === r.pool + 2 && r.same, 'the flame jet is ONE pooled set — ' + r.pool + ' sprites, a core and a glare — made once: a second of fire allocates nothing more');
    ok(r.alive >= 50 && r.far > 22 && r.far <= 31.5 && r.near < 3 && r.beam, 'a second of it is a STREAM: ' + r.alive + ' licks alive at once, strung from ' + r.near.toFixed(1) + ' m to ' + r.far.toFixed(1) + ' m, with its core lit');
    ok(r.pastWall === 0 && r.wallFires >= 1, 'against a wall 8 m away it stops at the wall — nothing is drawn beyond it — and leaves something burning there');
    ok(r.freed, 'let go of the trigger and it dies away; a few seconds later its sprites are given back');
    ok(r.hull && r.follow && r.follow[0] === 9 && r.follow[1] === -4, 'somebody who is burning carries the flames with them');
    ok(r.oneFire, 'and shot after shot on the same body is ONE fire that burns on — not a new fire every shot');
  }
}

/* ------------------------------------------------------------------ D */
console.log('--- D. the wiring ---');
{
  const srv = read('server.js'), cmb = read('server/lib/combat.js'), sys = read('public/src/weapons/system.js'), net = read('public/src/networking/net.js'), fx = read('public/src/effects/effects.js'), vm2 = read('public/src/weapons/viewmodels.js'), ui = read('public/src/ui/ui.js');
  const fl = srv.slice(srv.indexOf("} else if (d.w === 'flamer') {"), srv.indexOf("} else if (d.w === 'flamer') {") + 1900);
  ok(/applyDamage\(room, victim, FW\.dmg, socket\.id, 'flamer', false, false\);/.test(fl) && !/Hazards\.ignite\(/.test(fl) && !/applyDamage\(room, victim, 999/.test(fl) && /fdist > FW\.range \+ CFG\.NET\.hitTolerance/.test(fl),
    'server: a flamethrower claim lands the gun\'s own amount inside its own reach — the v1.0b kill-by-touch and its 20 m ring of death are gone');
  ok(/io\.to\(room\.code\)\.emit\('aflame', \{ id: victim\.id, ms: 1500 \}\)/.test(fl) && /fireRateOk\(shooter, d\.w, d\.victim\)/.test(srv) && /const fire = weapon === 'molotov' \|\| weapon === 'flamer';/.test(cmb) && /if \(w\.flame && victimId\) weapon = weapon \+ ':' \+ victimId;/.test(cmb),
    'server: everybody is told who is burning; the cadence is the victim\'s; combat treats the stream as fire');
  ok(/if \(w\.flame\) fireFlame\(w\);/.test(sys) && /function fireFlame\(w\)/.test(sys) && /if \(ang > cone \+ Math\.atan2\(0\.55, dist\)\) return;/.test(sys) && /if \(dist > w\.range \+ 0\.6 \|\| dist > A\.stop \+ 1\.2/.test(sys) && /Net\.sendHit\(\{ victim: id, w: current, part: 'body', pellets: 1/.test(sys),
    'client: the flamethrower fires a STREAM — everybody hostile inside its cone, within its reach, this side of the first wall and not behind something is claimed, once a shot');
  ok(/FX\.flameJet\('me', mz, d, w\.range, A\.stop, true\);/.test(sys) && /if \(t < flameUntil && CFG\.WEAPONS\[current\]\.flame && PlayerCtl\.alive && FX\.flameJet\)/.test(sys) && /if \(!w\.flame\) FX\.shell\(/.test(sys),
    'client: the jet is fed every frame the trigger is down (it follows the hand between shots); no brass comes out of a flamethrower');
  ok(/FX\.tracer\(mz, end, w\.trc, current\);/.test(sys) && /FX\.muzzle\(mz, true, current, camera\.getWorldDirection\(tmpMz\)\)/.test(sys) && /FX\.muzzle\(mzB, true, current,/.test(sys) && /if \(FX\.streak\) FX\.streak\(BL\.pos, bend, BL\.w\)/.test(sys),
    'client: every gun\'s shot tells the effects which gun it was — the round and the flash are that gun\'s');
  ok(/FX\.flameJet\('r:' \+ d\.id, o, dir, WD\.range,/.test(net) && /FX\.muzzle\(o, false, d\.w, dir\)/.test(net) && /FX\.tracer\(o, wh \? wh\.point : o\.clone\(\)\.addScaledVector\(dir, 100\), null, d\.w\)/.test(net) && /socket\.on\('aflame'/.test(net),
    'client: somebody else\'s gun is drawn the same way — their flash, their round, their jet of fire, and whoever they set alight');
  ok(/g\.userData\.pilot = pilot;/.test(vm2) && /g\.userData\.gauge = gauge;/.test(vm2) && /if \(mdl\.userData\.pilot\) \{/.test(sys) && /label === 'Flamethrower'\) \{ els\['ammo-mag'\]\.textContent = mag; els\['ammo-reserve'\]\.textContent = 'FUEL'; \}/.test(ui),
    'client: the gun in the hand has a pilot flame that flares when it fires and a gauge that reads the tank; the HUD says FUEL');
  ok(/jetsReset\(\); later\.length = 0;/.test(fx) && /fxClock \+= dt; if \(later\.length\) runLater\(\);/.test(fx) && /updateJets\(dt\);/.test(fx), 'client: no flame and no round still in the air crosses into the next match');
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
  const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await wait(30); } return !!f(); };
  const prot = (m) => (CFG.spawnProtectFor ? CFG.spawnProtectFor(m) : 3) * 1000 + 700;

  console.log('--- L. live: three players, one stream of fire ---');
  const A = await mk(), B = await mk(), C = await mk();
  const st = { start: null, spawn: {}, deaths: [], dmg: {}, aflame: [] };
  A.on('matchStart', d => { st.start = d; });
  [A, B, C].forEach(s => { s.on('spawn', d => { if (d.id === s.id) st.spawn[s.id] = d; }); s.on('damaged', d => { (st.dmg[s.id] = st.dmg[s.id] || []).push(d); }); });
  C.on('death', d => st.deaths.push(d)); C.on('aflame', d => st.aflame.push(d));
  const res = await ack(A, 'createRoom', { name: 'Burner', settings: { mode: 'ffa', map: 'urbansmall', minutes: 10, killTarget: 0, backfill: false } });
  await ack(B, 'joinRoom', { name: 'One', code: res.code }); await ack(C, 'joinRoom', { name: 'Two', code: res.code });
  [A, B, C].forEach(s => s.emit('setReady', { v: true })); await wait(300); A.emit('startMatch');
  await until(() => st.start && st.spawn[A.id] && st.spawn[B.id] && st.spawn[C.id], 12000);
  if (!st.start || !st.spawn[A.id] || !st.spawn[B.id] || !st.spawn[C.id]) { ok(false, 'the match started'); return done(); }
  const pos = {}; [A, B, C].forEach(s => { pos[s.id] = (st.spawn[s.id].pos || st.spawn[s.id].p).slice(); });
  const say = (s) => s.emit('st', { p: pos[s.id], ry: 0, rx: 0, cr: 0, mv: 0, ln: 0, wp: 0, ping: 20 });
  const hb = setInterval(() => [A, B, C].forEach(say), 100);
  const d0 = Math.hypot(pos[A.id][0] - pos[B.id][0], pos[A.id][2] - pos[B.id][2]);
  const claim = (v) => A.emit('hit', { victim: v.id, w: 'flamer', part: 'body', pellets: 1, vp: pos[v.id] });
  await wait(prot('urbansmall'));
  /* from where they spawned (far apart): out of reach */
  if (d0 > FW.range + CFG.NET.hitTolerance + 2) { claim(B); await wait(350); ok(!(st.dmg[B.id] || []).length, 'from ' + Math.round(d0) + ' m away the flame does not reach: the claim is refused'); }
  else ok(true, '(this spawn put them ' + Math.round(d0) + ' m apart — inside reach; the range limit is read in section D)');
  /* the two victims WALK to within 12 m of the shooter (a teleport is refused) */
  const walk = async (s, tx, tz) => { for (let k = 0; k < 400; k++) { const dx = tx - pos[s.id][0], dz = tz - pos[s.id][2], d = Math.hypot(dx, dz); if (d < 0.5) break; const stp = Math.min(1.1, d); pos[s.id][0] += dx / d * stp; pos[s.id][2] += dz / d * stp; pos[s.id][1] = pos[A.id][1]; await wait(100); } };
  await Promise.all([walk(B, pos[A.id][0] + 9, pos[A.id][2]), walk(C, pos[A.id][0] - 9, pos[A.id][2] + 4)]);
  await wait(400);
  /* one shot, two people in the fire */
  claim(B); claim(C);
  await until(() => (st.dmg[B.id] || []).length >= 1 && (st.dmg[C.id] || []).length >= 1, 2500);
  const hB = (st.dmg[B.id] || [])[0], hC = (st.dmg[C.id] || [])[0];
  ok(hB && hC && Math.round(hB.dmg) === FW.dmg && Math.round(hC.dmg) === FW.dmg, 'one shot, two players in the stream: BOTH lose ' + FW.dmg + ' health (the cadence is per victim)' + (hB && hC ? '' : ' [B ' + JSON.stringify(hB) + ' C ' + JSON.stringify(hC) + ']'));
  await until(() => st.aflame.some(e => e.id === B.id), 1500);
  ok(st.aflame.some(e => e.id === B.id && e.ms > 500), 'and the room is told who is burning, so everybody draws them on fire');
  /* a burst faster than the gun: only one lands */
  await wait(200); const n0 = (st.dmg[B.id] || []).length; claim(B); claim(B); claim(B); await wait(400);
  ok((st.dmg[B.id] || []).length === n0 + 1, 'three claims on one player in the same instant: one lands — nobody burns faster than the gun fires');
  /* ten shots in all */
  for (let k = 0; k < 14 && !st.deaths.some(d => d.victimId === B.id); k++) { await wait(130); claim(B); }
  await until(() => st.deaths.some(d => d.victimId === B.id), 1500);
  const dB = st.deaths.find(d => d.victimId === B.id), took = (st.dmg[B.id] || []).length;
  ok(dB && dB.weapon === 'flamer' && dB.killerId === A.id && took === 10, 'the TENTH shot kills: ' + took + ' shots landed, the death reads "flamer", the kill is the shooter\'s' + (dB ? '' : ' [no death; ' + took + ' shots landed]'));
  clearInterval(hb); [A, B, C].forEach(s => s.disconnect());
  done();
})().catch(e => { console.log('  FAIL  live section threw: ' + (e && e.message)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
