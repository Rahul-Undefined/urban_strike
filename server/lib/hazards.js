/* ===== v1.0b - HAZARDS: FIRE ZONES and C4 CHARGES =====

   Two area weapons that live for seconds after the shot, so they need a
   server tick and a teardown like mines and drones. Both are decided here, on
   the server, against the server's own map colliders (Bots.buildColliders —
   the same AABB set bots see through and walk on), never on a client claim.

   FIRE ZONE — opened by a flamethrower hit (server.js 'hit'). Rahul: "the
   opponent will be burnt and 20 m of radius will be under fire, instant kill
   for 10 seconds; in that time anyone else who comes in dies as well."
     - every alive player hostile to the zone's owner inside `radius`, with
       line of sight to the fire (a wall is a wall — the zone does not burn
       through the building next door), dies each tick, pointBlank;
     - the owner's own side is safe: friendly fire is off everywhere else in
       this game and a fire that cooked team-mates would be one nobody dared
       use indoors;
     - one zone per shooter per `cooldown` — a hit every 140 ms must not open
       seventy zones.

   C4 — planted on a wall (server.js 'plantBomb', reach-checked). Rahul: "in 5
   seconds the bomb blasts and every player inside the building where it was
   used is 100% killed." There is no building object in this engine — a
   building is walls that happen to be near each other — so "inside" is
   defined by what makes a building a building: A ROOF. At detonation, every
   hostile within `reach` of the charge who has a collider over their head
   (within `roofScan` metres — a ceiling, a floor above, a rooftop over them)
   dies; so does anyone hostile within `open` metres, roof or not, because the
   charge itself is a bomb. A player on the roof, in the street outside, or in
   the open two houses down lives. Owner's side safe, same rule as above. */
const CFG = require('../../public/src/config/index.js');

module.exports = function initHazards(ctx) {
  const { io, now, applyDamage, modeInfo, colliders } = ctx;

  function F() { return CFG.GEAR.fire || { radius: 20, dur: 10, cooldown: 2 }; }
  function C() { return CFG.GEAR.c4 || { fuseSec: 5, reach: 18, roofScan: 14, open: 4.5, maxCarry: 2, stick: 3.2 }; }
  function hostile(room, owner, ownerTeam, q) {
    if (!q.alive || q.out) return false;
    if (q.id === owner) return false;
    const teams = modeInfo(room).teams;
    if (teams && q.team && ownerTeam && q.team === ownerTeam) return false;
    return true;
  }
  function cols(room) {
    try { return colliders(room.settings.map || 'urban') || []; } catch (e) { return []; }
  }
  /* Axis-aligned segment/AABB test, the same arithmetic bots.js uses. */
  function segmentBlocked(cs, ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      let t0 = 0, t1 = 1, ok = true;
      for (let a = 0; a < 3; a++) {
        const o = a === 0 ? ax : a === 1 ? ay : az;
        const d = a === 0 ? dx : a === 1 ? dy : dz;
        const lo = c[a], hi = c[a + 3];
        if (Math.abs(d) < 1e-8) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let n = (lo - o) / d, f = (hi - o) / d;
        if (n > f) { const tmp = n; n = f; f = tmp; }
        if (n > t0) t0 = n;
        if (f < t1) t1 = f;
        if (t0 > t1) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }
  function roofAbove(cs, x, y, z, scan) {
    const head = y + 1.0;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (x < c[0] || x > c[3] || z < c[2] || z > c[5]) continue;
      if (c[1] > head && c[1] < head + scan) return true;
    }
    return false;
  }

  /* ---------------- fire zones ---------------- */
  function ignite(room, pos, owner) {
    if (!room.fireZones) room.fireZones = [];
    const S = F();
    const t = now();
    const recent = room.fireZones.find(z => z.owner === owner.id && z.kind !== 'molotov' && t - z.born < S.cooldown * 1000);   /* v2.19: a molotov's fire is not a flamethrower's cooldown */
    if (recent) return null;
    const z = {
      id: room.nextFireId = (room.nextFireId || 1) + 1,
      x: pos[0], y: pos[1], z: pos[2], owner: owner.id, team: owner.team || null,
      born: t, until: t + S.dur * 1000, lastTick: 0
    };
    room.fireZones.push(z);
    io.to(room.code).emit('fireZone', { id: z.id, p: [z.x, z.y, z.z], r: S.radius, dur: S.dur, by: owner.id,
      mark: ctx.mark ? ctx.mark(room, [z.x, z.y, z.z], 1, S.radius * 1.1) : null });   /* v2.19: the ground stays burnt */
    return z;
  }
  /* ===== v2.19 - A MOLOTOV'S FIRE IS THE SERVER'S =====
     Rahul: "the fire should be real and damaging on all the modes."
     Until now a molotov's fire burned only while its THROWER's client kept
     sending a damage claim every 0.45 s — so it stopped hurting anybody the
     moment the thrower died (the server drops a dead player's claims), it was
     worth 6 a tick against a vest that soaked it, and standing in it for the
     whole five seconds cost 66 of 100. A fire that cannot kill and goes out
     when its owner does is not a fire.
     Now the thrower's client says once where the bottle broke ('burn'), and
     the fire is a zone here like the flamethrower's: it burns for burnSec
     whoever lives or dies, takes burnDps off everyone it is hostile to who
     stands in it — and off its own thrower — straight through a vest (combat.js), and
     whoever the bottle broke on takes `dmg` at once. Same in every mode: this
     is the only path a molotov's damage has. */
  function burn(room, owner, pos) {
    const M = CFG.THROWS.molotov;
    if (!owner || !Array.isArray(pos) || pos.length !== 3 || pos.some(v => typeof v !== 'number' || !isFinite(v))) return null;
    if (!room.fireZones) room.fireZones = [];
    const t = now();
    const z = { id: room.nextFireId = (room.nextFireId || 1) + 1, x: pos[0], y: pos[1], z: pos[2], owner: owner.id, team: owner.team || null,
      born: t, until: t + M.burnSec * 1000, lastTick: t, kind: 'molotov', r: M.radius };
    room.fireZones.push(z);
    io.to(room.code).emit('fireZone', { id: z.id, p: [z.x, z.y, z.z], r: M.radius, dur: M.burnSec, by: owner.id, k: 'molotov',
      mark: ctx.mark ? ctx.mark(room, [z.x, z.y, z.z], 1, M.radius * 1.9) : null });
    /* whoever it broke on */
    let best = null, bd = (M.directRadius || 1.3);
    for (const q of room.players.values()) {
      if (q.id === owner.id || !hostile(room, z.owner, z.team, q)) continue;
      const d = Math.hypot(q.pos[0] - z.x, q.pos[1] - z.y - 0.9, q.pos[2] - z.z);
      if (d < bd) { bd = d; best = q; }
    }
    if (best && !(ctx.riding && ctx.riding(room, best.id))) applyDamage(room, best, M.dmg, z.owner, 'molotov', false, false);   // an amount, through armour (combat.js: fire) — not a kill switch
    return z;
  }
  function tickFire(room) {
    const zones = room.fireZones;
    if (!zones || !zones.length) return;
    const S = F(), t = now(), cs = cols(room);
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      if (t >= z.until) { zones.splice(i, 1); io.to(room.code).emit('fireZoneEnd', { id: z.id }); continue; }
      if (z.kind === 'molotov') {                         /* v2.19: a molotov's fire — burnDps, through a vest, its thrower included */
        const MO = CFG.THROWS.molotov, step = (MO.tickSec || 0.45) * 1000;
        if (t - z.lastTick < step) continue;
        z.lastTick = t;
        const dmg = Math.ceil(MO.burnDps * (MO.tickSec || 0.45));
        for (const q of room.players.values()) {
          if (!q.alive || q.connected === false) continue;
          if (q.id !== z.owner && !hostile(room, z.owner, z.team, q)) continue;
          const mx = q.pos[0] - z.x, mz = q.pos[2] - z.z;
          if (mx * mx + mz * mz > z.r * z.r || Math.abs(q.pos[1] - 0.9 - z.y) > 2.2) continue;
          if (ctx.riding && ctx.riding(room, q.id)) continue;   // aboard a vehicle the fire is under the floor, not on you
          applyDamage(room, q, dmg, z.owner, 'molotov', false, false);
        }
        continue;
      }
      if (t - z.lastTick < 250) continue;
      z.lastTick = t;
      for (const q of room.players.values()) {
        if (!hostile(room, z.owner, z.team, q)) continue;
        const dx = q.pos[0] - z.x, dz = q.pos[2] - z.z, dy = q.pos[1] - z.y;
        if (Math.abs(dy) > 6 || dx * dx + dz * dz > S.radius * S.radius) continue;
        if (segmentBlocked(cs, z.x, z.y + 1.2, z.z, q.pos[0], q.pos[1] + 1.0, q.pos[2])) continue;
        applyDamage(room, q, 999, z.owner, 'flamer', false, true);
      }
    }
  }

  /* ---------------- C4 ---------------- */
  function plant(room, p, at) {
    const S = C();
    if (!p || !p.alive) return { ok: false, err: 'Not alive' };
    if ((p.c4 | 0) <= 0) return { ok: false, err: 'No C4 charge' };
    if (CFG.isArena && CFG.isArena(room.settings.map || 'urban')) return { ok: false, err: 'C4 is not issued on this map' };
    if (!at || at.length !== 3 || at.some(v => typeof v !== 'number' || !isFinite(v))) return { ok: false, err: 'Nothing to stick it to' };
    const dx = at[0] - p.pos[0], dy = at[1] - (p.pos[1] + 0.9), dz = at[2] - p.pos[2];
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) > S.stick + 0.6) return { ok: false, err: 'Get closer to the wall' };
    p.c4--;
    if (!room.bombs) room.bombs = [];
    const b = {
      id: room.nextBombId = (room.nextBombId || 1) + 1,
      x: at[0], y: at[1], z: at[2], owner: p.id, ownerName: p.name, team: p.team || null,
      at: now() + S.fuseSec * 1000
    };
    room.bombs.push(b);
    io.to(room.code).emit('bombPlanted', { id: b.id, p: [b.x, b.y, b.z], by: p.id, at: b.at, fuse: S.fuseSec });
    return { ok: true, left: p.c4, fuse: S.fuseSec };
  }
  function tickBombs(room) {
    const bombs = room.bombs;
    if (!bombs || !bombs.length) return;
    const S = C(), t = now();
    for (let i = bombs.length - 1; i >= 0; i--) {
      const b = bombs[i];
      if (t < b.at) continue;
      bombs.splice(i, 1);
      const cs = cols(room);
      let n = 0;
      /* v2.18: a charge beside a vehicle ends the vehicle, and its riders with
         it; riders are otherwise out of the charge's own count (see mines.js) */
      const aboard = new Set();
      if (ctx.riding) for (const q of room.players.values()) if (q.alive && ctx.riding(room, q.id)) aboard.add(q.id);
      if (ctx.vehBlast) ctx.vehBlast(room, room.players.get(b.owner) || { id: b.owner, team: b.team }, [b.x, b.y, b.z], 'c4');
      for (const q of room.players.values()) {
        if (aboard.has(q.id)) { if (!q.alive && q.id !== b.owner) n++; continue; }   // went with the vehicle, or was shielded by it
        if (!hostile(room, b.owner, b.team, q)) continue;
        const dx = q.pos[0] - b.x, dy = q.pos[1] - b.y, dz = q.pos[2] - b.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d > S.reach) continue;
        const indoors = roofAbove(cs, q.pos[0], q.pos[1], q.pos[2], S.roofScan);
        if (!indoors && d > S.open) continue;
        applyDamage(room, q, 999, b.owner, 'c4', false, true);
        n++;
      }
      io.to(room.code).emit('bombBoom', { id: b.id, p: [b.x, b.y, b.z], n: n, by: b.owner });
      const owner = room.players.get(b.owner);
      if (owner && !owner.bot) io.to(b.owner).emit('toast', { msg: 'C4 \u00b7 ' + n + ' eliminated inside' });
    }
  }

  /* ===== v1.0f - THE TRAIN KILLS WHAT IT HITS =====
     Rahul: "any player that gets hit by the train is a 100% kill." The server
     places the train exactly where every client draws it — the same path
     (through the geometry harness) and the same schedule functions, on the
     match clock — and each tick asks: is anyone alive standing IN a car's body
     at ground level while the train moves? Riders stand on the floor, the
     step or the roof and are exempt; a bystander on the platform is outside
     the body. The death is tagged 'train' with no killer: nobody earns it. */
  const HALF_W = 1.5;
  function tickTrain(room) {
    if (!CFG.trainHeadAt || !room.startedAt) return;
    const mapId = room.settings.map || 'urban';
    const cfgs = (CFG.TRAINS && CFG.TRAINS[mapId]) || (CFG.TRAIN && CFG.TRAIN[mapId] ? [CFG.TRAIN[mapId]] : []);
    for (let ti = 0; ti < cfgs.length; ti++) tickOneTrain(room, cfgs[ti], ti);
  }
  function tickOneTrain(room, cfg, ti) {
    let P = null;
    try { P = ti === 0 && ctx.trainPath ? ctx.trainPath(room.settings.map || 'urban') : (ctx.pathFrom ? ctx.pathFrom(cfg.waypoints, cfg.fillet) : null); } catch (e) { P = null; }
    if (!P) return;
    room.trainScheds = room.trainScheds || {};
    if (!room.trainScheds[ti]) room.trainScheds[ti] = CFG.trainSchedule(cfg, P.length, CFG.trainStops(cfg, P));
    const t = now();
    const h = CFG.trainHeadAt(room.trainScheds[ti], (t - room.startedAt) / 1000 + (CFG.trainOffset ? CFG.trainOffset(cfg, room.trainScheds[ti]) : (cfg.tOffset || 0)));   /* v2.1 */
    const cars = CFG.trainCars(cfg), FLOOR = cfg.floor || 1.05, half = CFG.PLAYER.standH / 2;
    const poses = cars.map(c => { const p = P.at(h.s - c.off); return { c, p, cs: Math.cos(p.yaw), sn: Math.sin(p.yaw) }; });
    /* local coordinates of a player against each car; `inBody` with the tight
       margins is "the train is on top of you"; `aboardish` with generous
       margins (the snapshot lags a rider by up to a metre at speed) is "you
       are riding". */
    function scan(q, alongPad, sidePad) {
      for (const k of poses) {
        const dx = q.pos[0] - k.p.x, dz = q.pos[2] - k.p.z;
        const lx = dx * k.cs + dz * k.sn, lz = -dx * k.sn + dz * k.cs;
        if (Math.abs(lx) <= k.c.L / 2 + alongPad && Math.abs(lz) <= HALF_W + sidePad) return true;
      }
      return false;
    }
    /* ===== v2.17 - A TRAIN DOES NOT STOP FOR A CAR =====
       Rahul: "when the car is getting hit by the train ... only the driver
       is getting killed not the entire team."
       The rule below is per PERSON and its box is tight (0.2 m, 0.1 m): of
       four people in a sedan across the rails, the train's body covered one
       seat — whoever sat on that side died and the car stood there with the
       rest alive in it. A vehicle on the line is now hit as a VEHICLE: if any
       part of its hull is under a moving car of the train it is wrecked, and
       everyone aboard dies with it (Vehicles.wreck, cause 'train' — nobody
       scores it, exactly like a person the train hits). Done BEFORE the
       people, so one hit reads as one event. */
    const vl = ctx.vehList ? ctx.vehList(room) : null;
    if (vl && vl.length && h.v >= 1.0 && CFG.VEHICLES) {
      for (let vi = vl.length - 1; vi >= 0; vi--) {
        const v = vl[vi], VT = CFG.VEHICLES.types[v.type];
        if (!VT || v.y > FLOOR - 0.25) continue;                       // up on a deck beside the line, not on it
        const fx = Math.sin(v.ry), fz = -Math.cos(v.ry), rx = Math.cos(v.ry), rz = Math.sin(v.ry);
        let under = false;
        for (let a = -1; a <= 1 && !under; a++) for (let b = -1; b <= 1 && !under; b++) {
          under = scan({ pos: [v.x + fx * a * VT.len / 2 + rx * b * VT.wid / 2, 0, v.z + fz * a * VT.len / 2 + rz * b * VT.wid / 2] }, 0.2, 0.1);
        }
        if (under && ctx.vehWreck) ctx.vehWreck(room, v, 'train');
      }
    }
    for (const q of room.players.values()) {
      if (!q.alive || q.out) continue;
      const feet = q.pos[1] - half;
      const riding = feet >= FLOOR - 0.25 && scan(q, 2.0, 0.6);
      if (riding) { q.trainAboardAt = t; continue; }               // aboard: floor, step or roof
      /* ===== v1.0g - LEAVING A MOVING TRAIN IS FATAL =====
         Rahul: "if a player gets down from the moving train, 100% kill." Seen
         aboard within the last 1.2 s, the train doing more than 2 m/s, and now
         at GROUND level — that is a jump from a moving train. Stepping onto
         the platform deck (1.05 m) is not ground level, so the station is
         safe even while the train is still creeping in. */
      if (h.v > 2.0 && q.trainAboardAt && t - q.trainAboardAt < 1200 && feet < 0.45) {
        q.trainAboardAt = 0;
        applyDamage(room, q, 999, q.id, 'train', false, true);
        /* v1.1.1: no popup — the feed carries it */
        continue;
      }
      if (h.v < 1.0) continue;                                        // a standing train hurts nobody
      if (feet >= FLOOR - 0.25) continue;                             // on a platform deck beside it
      if (!scan(q, 0.2, 0.1)) continue;                               // not under it
      applyDamage(room, q, 999, q.id, 'train', false, true);   /* v1.1.1: no popup — the feed says it */
    }
  }

  function tick(room) { tickFire(room); tickBombs(room); tickTrain(room); }
  function reset(room) { room.fireZones = []; room.bombs = []; room.trainSched = null; room.trainScheds = null; }

  return { ignite, burn, plant, tick, reset, roofAbove, segmentBlocked, tickTrain };
};
