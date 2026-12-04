/* UrbanStrike server
   - Serves the client from /public
   - Manages rooms (5-char codes), lobby, match lifecycle, FFA + team modes
   - Relays player state, broadcasts snapshots at CFG.NET.snapRate
   - Owns authoritative HP / tiered armor / pickups; validates reported hits
     against fire-rate limits + a short position-history window (lag-comp lite). */

const path = require('path');
const fs = require('fs');
const express = require('express');
const compression = require('compression');
const http = require('http');
const { Server } = require('socket.io');

/* v8.35 ONE BAD PACKET MUST NOT END TWENTY PEOPLE'S MATCH.

   Every socket handler runs on the shared event loop. An unguarded throw in any
   one of them takes down the PROCESS, which takes down every room on it — and
   at a 20-player cap that is up to twenty operators dropped by a single
   malformed message.

   This logs loudly and keeps serving. That is deliberately not the textbook
   advice, which is to exit on an uncaught exception because process state may
   be suspect. The trade is made knowingly: rooms here are independent
   in-memory objects, a fault in one player's handler does not corrupt another
   room's state, and a stack trace in the log with the game still running is far
   more useful than a silent restart nobody can reproduce. If a fault repeats,
   it repeats visibly in the log rather than as an unexplained disconnect. */
process.on('uncaughtException', (err) => {
  console.error('[UrbanStrike] uncaught exception — server staying up:', err && err.stack || err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[UrbanStrike] unhandled rejection:', reason);
});
const CFG = require('./public/src/config/index.js');
const now = () => Date.now();

// per-map data resolution (urban keeps the legacy top-level keys)
function mapData(room) {
  /* ===== v14.0 — THE IF-CHAIN IS DEAD; LONG LIVE THE LOOKUP =====
     This was one hand-appended line per map since v10.10 (sunsetrow twice,
     which tells you how it was maintained), and v14 shipped Blacksite without
     its line — so a Bot Mode room was served URBAN's spawn and loot tables:
     the human spawned 42 m off the pad over the void, the machines seated at
     x 94, and the floor grew urban's rooftop loot at y 11 with no rooftops
     under it. Found by the first human session, on video.

     The generic lookup is the same fix the spawn-geometry gate got in this
     release for the same disease: the map's OWN table by naming convention,
     urban's bare globals as the one legitimate fallback (urban predates the
     MAPS_<ID> convention). A future map that exports MAPS_<ID> is served
     correctly the moment it is registered; one that does not is caught by
     verify-spawn-geometry's resolver assertions, not by a player. */
  var m = (room.settings && room.settings.map) || 'urban';
  var t = CFG['MAPS_' + String(m).toUpperCase()];
  if (t && t.SPAWNS) return t;
  return { LOOT_POINTS: CFG.LOOT_POINTS, SPAWNS: CFG.SPAWNS, AIRDROP_POINTS: CFG.AIRDROP.points };
}

/* Every connected player must be Ready before the host may launch. Solo hosts
   are not special-cased: one player, one Ready click. */
function allReady(room) {
  return room.players.size > 0 && [...room.players.values()].every(q => q.ready);
}
/* HOST-TRIGGERED launch countdown (v7.4). Was an auto-start that fired the
   instant everyone readied, which made the START MATCH button decorative.
   Once the host commits, the countdown runs to completion — a late unready
   must not become a grief-cancel. It aborts only if the room stops being a
   lobby or empties out. */
function beginCountdown(room) {
  if (room.cdTimer || room.state !== 'lobby') return;
  room.cdN = CFG.MATCH.startCountdown;
  io.to(room.code).emit('countdown', { n: room.cdN });
  room.cdTimer = setInterval(() => {
    if (room.state !== 'lobby' || room.players.size === 0) { cancelCountdown(room); return; }
    room.cdN--;
    io.to(room.code).emit('countdown', { n: room.cdN });
    if (room.cdN <= 0) { cancelCountdown(room, true); startMatch(room); }
  }, 1000);
  pushLobby(room);   // AFTER cdTimer exists — counting is derived from it
}
function cancelCountdown(room, silent) {
  const was = !!room.cdTimer;
  if (room.cdTimer) { clearInterval(room.cdTimer); room.cdTimer = null; }
  if (!silent && room.cdN > 0) io.to(room.code).emit('countdown', { n: -1 });
  room.cdN = 0;
  if (was && !silent && room.state === 'lobby') pushLobby(room);
}

const app = express();
/* ===== v10.7 - GZIP ONLY. NO ASSET CACHING, EVER. =====

   gzip is 66% off a page load on heavily commented JavaScript, it happens once
   per load, it caches nothing and it cannot produce a version mismatch.

   v10.2 also set `maxAge: '1h'`, which was actively dangerous. This game ships
   as a CUMULATIVE UPLOAD and index.html names ~35 scripts by the same URLs
   every build, so after a deploy a browser fetched the new index.html and then
   served the PREVIOUS BUILD'S JAVASCRIPT out of cache for an hour. A client
   from one build talking to a server from another renders nothing and reports
   nothing. Only safe with a build hash in every asset URL, which does not exist
   here. maxAge is pinned to 0 explicitly so the default can never drift. */
/* ===== v10.7 - CACHE BUSTING, SO NOBODY HAS TO HARD-REFRESH =====

   v10.2 put `maxAge: '1h'` on express.static. index.html was excluded, so after
   a deploy a browser fetched the NEW index.html and then served the PREVIOUS
   BUILD'S JAVASCRIPT out of cache for up to an hour. A client from one build
   talking to a server from another renders nothing and reports nothing.

   The header is gone, but that does not help anyone whose browser ALREADY
   cached a file under it - their cache stays valid until its hour is up, and
   telling every player to press Ctrl+Shift+R is not a fix, it is a request.

   So every local asset in index.html now carries `?v=<version>`. The URL a
   stale entry was stored under no longer exists, so the cache cannot match it
   and the browser fetches fresh - once, automatically, for everyone. index.html
   itself is served with max-age 0, so it is always the current one and always
   names the current version.

   CDN and protocol-relative URLs are left alone: three.js and the fonts are
   versioned by their own paths, and /socket.io/socket.io.js is generated by the
   server rather than served from disk.

   Done ONCE at startup, not per request. Bump the version in package.json on
   every release and this handles itself; that is the whole point of it being
   read from there rather than typed here. */
const APP_VERSION = require('./package.json').version;
/* v1.0o: the stamp is the version PLUS a hash of every client file, computed
   once at boot. Fourteen builds shipped under one version string while the
   game was live, and browsers held old scripts against new ones — the
   "helicopter vanished" and half of the next report were a cached game.js
   talking to a new server. Now any change to any client file changes every
   asset URL on deploy, whether or not anyone remembered the version. */
const ASSET_STAMP = (function () {
  try {
    const crypto = require('crypto'), h = crypto.createHash('sha1');
    const walk = (dir) => { for (const f of fs.readdirSync(dir).sort()) { const fp = path.join(dir, f); const st = fs.statSync(fp); if (st.isDirectory()) walk(fp); else if (/\.(js|css|html)$/.test(f)) h.update(fs.readFileSync(fp)); } };
    walk(path.join(__dirname, 'public'));
    return APP_VERSION + '-' + h.digest('hex').slice(0, 8);
  } catch (e) { return APP_VERSION + '-' + Date.now().toString(36); }
})();
const INDEX_HTML = (function () {
  const raw = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  return raw.replace(/(src|href)="(?!https?:|[/][/]|[/]socket[.]io[/]|data:|#)([^"?]+)"/g,
    (m, attr, url) => attr + '="' + url + '?v=' + ASSET_STAMP + '"');
})();
function sendIndex(req, res) {
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(INDEX_HTML);
}
app.get('/', sendIndex);
app.get('/index.html', sendIndex);


app.use(compression({ level: 6, threshold: 1024 }));
/* `index: false` so express.static does NOT answer "/" with the raw
   index.html. The first cut of the cache-busting above registered its route
   AFTER this middleware, so static replied first and the version stamps never
   reached the browser - the routes existed and did nothing. */
app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: 0, index: false }));
app.get('/healthz', (req, res) => res.send('ok'));
app.get('/version', (req, res) => res.type('text').send(APP_VERSION));
/* v9.8 BANDWIDTH METER. Only mounted when NETSTATS=1, so production pays
   nothing — not even the route. Reports what Render's WebSocket figure is
   actually made of: packets per second, average and peak packet size, entities
   per packet, and total outbound bytes across all clients.
       NETSTATS=1 node server.js     then GET /netstats */
if (process.env.NETSTATS === '1') {
  app.get('/netstats', (req, res) => {
    const secs = Math.max(1, (Date.now() - netTotals.since) / 1000);
    res.json({
      windowSec: Math.round(secs),
      packetsPerSec: +(netTotals.packets / secs).toFixed(1),
      avgPacketBytes: netTotals.packets ? Math.round(netTotals.bytes / Math.max(1, netTotals.clients)) : 0,
      maxPacketBytes: netTotals.maxBytes,
      avgEntitiesPerPacket: netTotals.packets ? +(netTotals.entities / netTotals.packets).toFixed(1) : 0,
      outBytesTotal: netTotals.bytes,
      outBytesPerSec: Math.round(netTotals.bytes / secs),
      projectedGBPerMonthAtThisRate: +((netTotals.bytes / secs) * 2592000 / 1073741824).toFixed(2)
    });
  });
  app.get('/netstats/reset', (req, res) => {
    netTotals.packets = netTotals.bytes = netTotals.maxBytes = 0;
    netTotals.entities = netTotals.clients = 0; netTotals.since = Date.now();
    res.send('reset');
  });
}

const server = http.createServer(app);
/* ===== v11.0 - THE ~15-MINUTE DISCONNECT =====

   Rahul: "players sometimes automatically disconnect during long matches,
   especially around 15 minutes."

   tools/soak.js proved the server and the stream clean over long runs (v10.18),
   and v10.17 removed the only thing that ACCUMULATED. A drop that clusters on a
   round number of minutes and does not correlate with load is the signature of
   the path, not the process: reverse proxies and NATs recycle long-lived
   WebSocket connections on fixed lifetimes (900 s is a common default), and
   nothing either end does prevents that.

   So the fix is to make a transport death invisible instead of hoping it stops:

   1. connectionStateRecovery — on a short gap socket.io restores the SAME
      socket id and room membership, so every player record keyed by id is
      simply valid again. The recovered flag is handled in io.on('connection').
      Volatile snapshots are not replayed, which is exactly right: a stale
      snapshot has no value (v10.17) and the next keyframe repairs the world.
   2. pingInterval/pingTimeout widened from the 25/20 s defaults. A laptop
      lid-blink or a mobile tower change routinely exceeds 20 s; declaring the
      seat dead that fast is what turned blips into losses.
   3. Longer gaps fall through to the token rejoin (v9.11) and, from v11.0,
      the name-based reclaim flow — see the 'reclaimSeat' handler. */
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 20000,
  pingTimeout: 30000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: true
  }
});

const rooms = new Map();

// ---------- domain modules (io/state injected; no module touches globals) ----------
const Rooms = require('./server/lib/rooms.js')({ io, rooms, now });
const { makeCode, cleanName, cleanTeamName, num, clampOpt, modeInfo, makeRoom, zeroTeamKills,
  addPlayer, refreshTeamsAndColors, lobbyPayload, pushLobby } = Rooms;
/* v1.0d: bots.js is the headless GEOMETRY HARNESS now (Bot Mode was removed at
   Rahul's request) — buildColliders for the boot warm-up, the spawn ground
   probe, the Intel line-of-sight check and hazards.js. It fields nothing. */
const Bots = require('./server/lib/bots.js')({});
const Loot = require('./server/lib/loot.js')({ io, now, mapData,
  zoneCratePoints: (room, pts, landInSec) => Zone.cratePoints(room, pts, landInSec) });   /* v1.0j */
const { initPickups, pickupList, tryCollect, respawnPickups,
  scheduleAirdrop, clearAirdrop, dropCrate } = Loot;
/* ===== v2.12 - BOT OPS =====
   botnav: the walk graph + line of sight, built from the same headless
   colliders every other server system uses. botai: the operators. Late-bound
   arrows because Combat and spawnPlayer are defined below this line. */
const BotNav = require('./server/lib/botnav.js')({ CFG, Bots });
const BotAI = require('./server/lib/botai.js')({ CFG, io, now, Nav: BotNav, Rooms,
  applyDamage: (...a) => applyDamage(...a), weaponServerDamage: (...a) => weaponServerDamage(...a),
  spawnPlayer: (r, p) => spawnPlayer(r, p),
  /* v2.19 (Extreme): an operator's frag and mine go through the same rules a player's do. Late-bound:
     Mines and Vehicles are made further down this file. */
  minePlace: (room, p, pos) => Mines.place(room, p, pos), mineBlast: (room, by, pos, r) => Mines.blast(room, by, pos, r),
  riding: (room, id) => Vehicles.riding(room, id), vehBlast: (room, by, pos, kind) => Vehicles.blastAt(room, by, pos, kind) });
/* ===== v2.13 - VEHICLES (Urban) =====
   The server owns which vehicles exist, their health and who sits where; the
   driver's client drives. See server/lib/vehicles.js. Late-bound applyDamage
   for the same reason as BotAI above. */
const Marks = require('./server/lib/marks.js');   /* v2.19: what a mine and a fire leave on the ground, for the whole match */
const Blood = require('./server/lib/blood.js');   /* v2.16: where people died — one short list a match, carried on the death event */
const Vehicles = require('./server/lib/vehicles.js')({ CFG, io, now, modeInfo: (r) => modeInfo(r),
  applyDamage: (...a) => applyDamage(...a),
  mark: (room, pos, kind, size) => Marks.add(room, pos, kind, size),   /* v2.19: a wreck burns, and a fire marks the ground */
  /* v2.20: in a Bot Ops room a blast on a vehicle is havoc's — first fire, then the explosion (late-bound: Havoc is built below) */
  havocOn: (room) => Havoc.on(room),
  havocBlast: (room, by, pos, kind) => Havoc.blast(room, by, pos, kind),
  onWreck: (room, v, by) => Havoc.onWreck(room, v, by) });
/* v2.20 BOT OPS HAVOC — vehicles (driving and parked) burn on the first blast, explode on the second, and take
   everybody within 50 m with them. See server/lib/havoc.js. Null state, and so no effect, in every other mode. */
const Havoc = require('./server/lib/havoc.js')({ CFG, io, now, modeInfo: (r) => modeInfo(r),
  applyDamage: (...a) => applyDamage(...a),
  parkedFor: (mapId) => Bots.parkedFor(mapId),
  hullDist: (v, pos) => Vehicles.hullDist(v, pos),
  wreck: (room, v, by, kind) => Vehicles.wreck(room, v, by, undefined, kind),
  mark: (room, pos, kind, size) => Marks.add(room, pos, kind, size),
  /* v2.21: buildings come down (Urban Small). When one does: the operators' map changes, and what lay inside it is gone */
  structsFor: (mapId) => Bots.structsFor(mapId),
  onFall: (room, id, SR) => {
    try { BotAI.onCollapse(room, id, SR); } catch (e) { console.error('[havoc] bots:', e && e.message); }
    const inside = (x, z) => SR.at(x, z) === id;
    /* a mine that lay in it goes off under it: drawn (the same "mineBoom" every client knows), and it hurts nobody — the fall already has */
    if (room.mines) for (let i = room.mines.length - 1; i >= 0; i--) {
      const m = room.mines[i];
      if (inside(m.x, m.z)) { room.mines.splice(i, 1); io.to(room.code).emit('mineBoom', { id: m.id, x: m.x, y: m.y, z: m.z }); }
    }
    if (room.pickups) for (let i = room.pickups.length - 1; i >= 0; i--) {
      const pk = room.pickups[i];
      if (pk && pk.pos && inside(pk.pos[0], pk.pos[2])) { room.pickups.splice(i, 1); io.to(room.code).emit('pickup', { id: pk.id, by: null, expired: true, gone: true }); }
    }
  } });
const Combat = require('./server/lib/combat.js')({ io, now, modeInfo, pushLobby,
  vehShield: (room, victim) => Vehicles.shields(room, victim),   /* v2.13: a tank's crew is behind armour */
  endMatch: (...a) => endMatch(...a),
  /* v10.10: late-bound on purpose. Nuke needs applyDamage, which Combat
     returns, so Nuke cannot exist yet at this line. Arrow functions defer the
     lookup to call time, by which point both modules are built. */
  /* v1.0b: the nuke (arenas) and the rocket ladder (big maps) ride the same
     two seams; each refuses the other's maps, so exactly one is live anywhere. */
  onKillStreak: () => {},             /* v2.0: no kill-streak strikes */
  onDeathClearStreakReward: () => {} });
const { weaponServerDamage, applyDamage, positionPlausible, fireRateOk } = Combat;
const Mines = require('./server/lib/mines.js')({ io, now, applyDamage: (...a) => applyDamage(...a), modeInfo,
  /* v2.18: a mine by a vehicle hits the hull, not the people in it */
  riding: (room, id) => Vehicles.riding(room, id),
  vehBlast: (room, by, pos, kind) => Vehicles.blastAt(room, by, pos, kind),
  mark: (room, pos, kind, size) => Marks.add(room, pos, kind, size) }); // code -> room
/* v10.10 NUKE KILLSTREAK — killhouse only. Server-authoritative for the same
   reason as the strike drone: the client is told it HAS one and asked WHERE to
   put it, never whether it has one. See server/lib/nuke.js. */
/* v1.0b: big-map rocket ladder (server/lib/rocket.js) and the two timed
   hazards — flamethrower fire zones and C4 charges (server/lib/hazards.js).
   Hazards read the SAME collider set the bots see through, so "line of sight
   to the fire" and "under a roof" are decided against the real map. */
const Heli = require('./server/lib/heli.js')({ io, now, applyDamage: (...a) => applyDamage(...a), modeInfo,
  pathFrom: (wp, fillet) => Bots.pathFrom(wp, fillet) });   /* v1.0l/q: the helicopter, Urban only; per-flight routes */
const Zone = require('./server/lib/zone.js')({ io, now, applyDamage: (...a) => applyDamage(...a),
  colliders: (mapId) => Bots.buildColliders(mapId) });   /* v1.0j: Urban Zone; colliders for the open-ground crate fallback */
const Hazards = require('./server/lib/hazards.js')({ io, now, applyDamage: (...a) => applyDamage(...a), modeInfo,
  colliders: (mapId) => Bots.buildColliders(mapId),
  trainPath: (mapId) => Bots.trainPath(mapId),
  pathFrom: (wp, fillet) => Bots.pathFrom(wp, fillet),
  /* v2.17: and what they hit includes vehicles — the whole car, with everyone in it */
  vehList: (room) => (room.veh ? room.veh.list : null),
  vehWreck: (room, v, cause) => Vehicles.wreck(room, v, null, cause),
  /* v2.18: and C4 beside a vehicle ends it; the riders are the hull's to kill */
  riding: (room, id) => Vehicles.riding(room, id),
  vehBlast: (room, by, pos, kind) => Vehicles.blastAt(room, by, pos, kind),
  mark: (room, pos, kind, size) => Marks.add(room, pos, kind, size) });   /* v1.0f/r: the moving trains kill what they hit; v2.19: fire marks the ground */
/* v10.14: OUTBREAK REMOVED. It shipped in v10.13 having never been run, and it
   did not work: the zombies stood still holding rifles and could not be killed.

   The cause was not the wave logic — that was gate-covered and correct. It was
   that a zombie was a bot-shaped record in room.players and NOTHING told the
   client it was a zombie. The snapshot carries position, yaw, weapon index and
   health; it has no field for "this one is dead and wants to eat you". So every
   client built an ordinary operator, gave it the default AK, and rendered it
   with the standard idle pose. makeZombie() was never reached.

   Making it work properly means extending the wire format, which is the one
   thing this project treats as sacred (snapcodec.js, append-only). That is a
   real piece of design and it deserves to be done deliberately in a build of
   its own rather than bolted onto the end of a session. Rahul asked for it to
   come out and he is right. server/lib/zombies.js is DELETED, not commented
   out — the reasoning survives in the v10.13 changelog entry. */
/* v9.4 STRIKE DRONE. Server-authoritative for the reason recorded in
   server/lib/drones.js: a drone outlives the moment its owner is watching it,
   and a third player can shoot it down, so no single client can be trusted with
   the flight or the kill. */
/* v9.8 — the snapshot wire format, shared with the browser and test.js.
   One definition, three consumers; see the header of that file. */
const SnapCodec = require('./public/src/networking/snapcodec.js');
/* A keyframe every 60 ticks (4 s at 15 Hz). Deltas are exact over an ordered,
   reliable transport, so this is a bound on the damage any future bug can do
   rather than a correctness requirement. */
/* v10.17: 60 -> 30 ticks (4 s -> 2 s). Deltas are volatile now, so a keyframe
   is no longer just insurance against a hypothetical bug — it is the mechanism
   that repairs a genuinely dropped packet. Halving the interval halves the
   worst case, and a keyframe is roughly 3x a delta, so at 15 Hz this costs
   about 5% more outbound. Cheap for the guarantee it buys. */
const KEYFRAME_EVERY = 30;
/* v9.11: how long a seat is held for a dropped player. Long enough for a phone
   changing towers or a laptop resuming from sleep; short enough that a genuine
   quitter does not hold a slot for a whole round. */
/* v11.0: 45 s -> 180 s. Rahul's brief asks for reconnect-by-code to restore the
   same operator reliably, including repeated drops. 45 s was shorter than one
   router reboot; three minutes still frees a genuine quitter's seat well inside
   a ten-minute match. connectionStateRecovery (above) covers the first two
   minutes transparently; this window is what the token/name reclaim path gets. */
const RECONNECT_WINDOW = 180000;
/* Bandwidth instrumentation, off unless NETSTATS=1 is set in the environment.
   Counting bytes means stringifying the packet a second time, which is real
   CPU on the hot path — it must never run in production by accident. */
const NETSTATS = process.env.NETSTATS === '1';
const netTotals = { packets: 0, bytes: 0, maxBytes: 0, entities: 0, since: Date.now(), clients: 0 };
function netstat(room, packet) {
  const n = Buffer.byteLength(JSON.stringify(packet)) + 15;   // + socket.io framing
  const sockets = io.sockets.adapter.rooms.get(room.code);
  const recips = sockets ? sockets.size : 0;
  netTotals.packets++;
  netTotals.bytes += n * recips;
  netTotals.entities += packet.e.length;
  netTotals.clients += recips;
  if (n > netTotals.maxBytes) netTotals.maxBytes = n;
}

const Drones = require('./server/lib/drones.js')({ io, now, applyDamage: (...a) => applyDamage(...a), modeInfo, CFG,
  colliders: (mapId) => Bots.buildColliders(mapId), segmentBlocked: (...a) => Bots.segmentBlocked(...a),   /* v2.3: the hunter's line of sight */
  /* v1.0b: the drone bounty — a downed hostile drone is a KILL on the board.
     Credited here, where the team score, the roster push and the kill target
     live, through the same checks a kill in combat.js runs. */
  onDroneBounty: (room, shooter, n) => {
    if (!n || !shooter) return;
    shooter.kills += n;
    const teams = modeInfo(room).teams;
    if (teams && shooter.team && room.teamKills) room.teamKills[shooter.team] = (room.teamKills[shooter.team] || 0) + n;
    io.to(shooter.id).emit('toast', { msg: 'Drone destroyed \u00b7 +' + n + ' \u00b7 a Strike Drone is in your bag' });
    pushLobby(room);
    const target = room.settings.killTarget;
    if (target > 0 && (teams ? room.teamKills[shooter.team] >= target : shooter.kills >= target)) endMatch(room, shooter.id, 'kills');
  } });
const Intel = require('./server/lib/intel');   // v12.0: approximate enemy blobs (brief item 10)

/* ===== v9.5 — WARM THE BOT COLLIDER CACHE BEFORE ANYBODY NEEDS IT =====

   Rahul: "Bot mode after the countdown takes a good 5-7 second for the game to
   start."

   The spawn probe and the Intel LOS check call buildColliders(), which runs the whole world builder
   inside a vm to get the collision set. Measured cold: ~900 ms per map on this
   machine, and it is SYNCHRONOUS — so it happens on the event loop, inside
   startMatch, between the countdown ending and the matchStart emit. Every
   client sits on a frozen countdown for the duration, and on a slower machine
   that single call is seconds rather than one.

   The cache made this a first-match-only cost, which is the worst shape for it:
   it never showed up in testing because the second match was always fast.

   Warming at boot moves the whole cost to server start, where nobody is
   waiting. Deferred with setTimeout so it cannot delay listen(), and wrapped
   because a warm failure must never stop the server coming up — buildColliders
   already falls back to an empty set and logs. */
setTimeout(() => {
  const maps = Object.keys(CFG.MAPS || { urban: 1 });
  let i = 0;
  (function warmNext() {
    if (i >= maps.length) return;
    const m = maps[i++];
    try { Bots.buildColliders(m); } catch (e) { console.error('[UrbanStrike] collider warm failed for ' + m + ':', e.message); }
    setTimeout(warmNext, 20);   // one map per turn, so boot stays responsive
  })();
}, 250);

/* v8.29: turn the raw counters into the handful of lines worth reading. Every
   field is optional and every consumer must treat it as such — a two-player
   match with one kill produces most of these as null, and the end screen has
   to render cleanly in that case rather than showing empty rows. */
function buildInsights(room) {
  const S = room.insights;
  if (!S) return null;
  const nameOf = id => (room.players.get(id) || {}).name || 'Someone';
  const out = {};

  let topPair = null;
  for (const k in S.pairs) {
    if (!topPair || S.pairs[k] > topPair.n) {
      const [a, b] = k.split('>');
      topPair = { n: S.pairs[k], killer: nameOf(a), victim: nameOf(b) };
    }
  }
  if (topPair && topPair.n > 1) out.rivalry = topPair;

  out.nemesis = {};                       // per player: who killed them most
  for (const k in S.pairs) {
    const [a, b] = k.split('>');
    const cur = out.nemesis[b];
    if (!cur || S.pairs[k] > cur.n) out.nemesis[b] = { n: S.pairs[k], name: nameOf(a) };
  }

  const bestW = {};
  for (const k in S.weapons) {
    const parts = k.split('|');
    const id = parts[0];
    const w = parts[1];   /* v1.0d: explicit, not destructured — verify-undeclared reads declarations, not patterns */
    if (!bestW[id] || S.weapons[k] > bestW[id].n) bestW[id] = { n: S.weapons[k], w };
  }
  let topGun = null;
  for (const id in bestW) if (!topGun || bestW[id].n > topGun.n) topGun = { ...bestW[id], name: nameOf(id) };
  if (topGun) out.favouriteWeapon = topGun;

  if (S.longest && S.longest.m >= 5) out.longest = S.longest;
  if (S.first) out.firstBlood = S.first;
  if (S.last && (!S.first || S.last.name !== S.first.name || S.last.victim !== S.first.victim)) out.finalBlow = S.last;

  let streak = null, carry = null, heads = null;
  for (const p of room.players.values()) {
    if (!streak || p.bestStreak > streak.n) streak = { n: p.bestStreak || 0, name: p.name };
    if (!carry || p.damage > carry.n) carry = { n: Math.round(p.damage || 0), name: p.name };
    const h = S.heads[p.id] || 0;
    if (h > 0 && (!heads || h > heads.n)) heads = { n: h, name: p.name, of: p.kills };
  }
  if (streak && streak.n > 1) out.bestStreak = streak;
  if (carry && carry.n > 0) out.mostDamage = carry;
  if (heads) out.headshots = heads;
  /* v15.0 (fix 9): the minefield card — who got the most kills with mines. */
  let miner = null;
  for (const p of room.players.values()) {
    const mk = p.mineKills | 0;
    if (mk > 0 && (!miner || mk > miner.n)) miner = { n: mk, name: p.name };
  }
  if (miner) out.mineKills = miner;
  /* v2.19: and the demolition card — who got the most kills by blast (frags, rockets, C4, drones). */
  let bomber = null;
  for (const p of room.players.values()) {
    const bk = p.blastKills | 0;
    if (bk > 0 && (!bomber || bk > bomber.n)) bomber = { n: bk, name: p.name };
  }
  if (bomber) out.blastKills = bomber;
  return out;
}

function pickSpawn(room, forP) {
  const teams = modeInfo(room).teams;
  /* v8.27: NEVER LET THE FILTER RETURN NOTHING.

     In a team mode this keeps only spawns tagged with the player's own team
     or 'n'. If `forP.team` is ever null or undefined — a player who joined at
     the wrong moment, a mode switched while someone was mid-handshake — the
     filter matches only 'n' spawns. Urban has 4 of those and Rural 6, but
     METRO HAS ZERO. `candidates[0]` is then undefined, `best.s` throws inside
     the match-start path, and the client sits on a black screen because the
     match never actually began.

     Falling back to the full spawn set is strictly better than throwing: the
     worst case is one player spawning on a tile meant for the other team,
     which is a fairness annoyance for one life. A crash ends the match for
     everybody. */
  const all = mapData(room).SPAWNS.map((s, i) => ({ s, i }));
  let candidates = all.filter(c => !teams || c.s[3] === forP.team || c.s[3] === 'n');
  if (!candidates.length) candidates = all;
  if (room.zone) candidates = Zone.spawnFilter(room, candidates);   /* v1.0u: inside the circle */
  /* v2.21 (Bot Ops, Urban Small): nobody is put down under a building that has fallen. Demoted, like every filter here: never to nothing. */
  if (room.havoc) { const clear = candidates.filter(c => !Havoc.buried(room, c.s[0], c.s[1])); if (clear.length) candidates = clear; }
  const alive = [...room.players.values()].filter(p => p.alive && p.id !== forP.id);
  const enemies = alive.filter(p => !teams || p.team !== forP.team);
  const friends = alive.filter(p => teams && p.team === forP.team);

  /* ===== v9.4 — WHY EVERY BOT SPAWNED ON THE SAME TILE =====

     This scored a spawn purely on "how far is the nearest ENEMY", and took the
     maximum. That is the right instinct and it has one fatal property: it is
     DETERMINISTIC AND IDENTICAL for everyone on a side. Teammates are not
     enemies, so they contribute nothing to the score, so the furthest-from-the-
     other-team tile is the furthest for every single one of them.

     Rahul: "all bot are spawning in the same location." Twelve bots, one tile,
     stacked inside each other — and the same fault applies to a 5v5 of humans,
     where an entire team lands on one corner at every respawn. It was invisible
     in free-for-all (no teams, so the random branch ran) and in Overrun (bots
     have no side, so every bot is an enemy of every other and they pushed each
     other apart). Adding a mode where twelve players share one team is what
     finally made it obvious.

     THE FIX IS TO SCORE CROWDING, NOT TO FORBID IT. A hard "this tile is taken"
     filter can empty the candidate list — the exact failure the v8.27 comment
     above exists to prevent — so occupancy DEMOTES a spawn instead. A tile with
     a team-mate standing on it scores a fiftieth of its distance value, which
     loses to any free tile anywhere and still wins over nothing at all.

     The jitter matters too: with integer-identical scores the first candidate
     always won, so two players picking simultaneously still collided. */
  let best = candidates[0], bestScore = -1;
  candidates.forEach(c => {
    let d = 1e9;
    enemies.forEach(e => {
      const dx = c.s[0] - e.pos[0], dz = c.s[1] - e.pos[2];
      d = Math.min(d, dx * dx + dz * dz);
    });
    if (enemies.length === 0) d = 400 + Math.random() * 1000;
    // crowding: how close is the nearest team-mate to this tile?
    let near = 1e9;
    friends.forEach(f => {
      const fx = c.s[0] - f.pos[0], fz = c.s[1] - f.pos[2];
      near = Math.min(near, fx * fx + fz * fz);
    });
    let score = d;
    if (near < 64) score *= 0.02;          // within 8 m of a team-mate
    else if (near < 400) score *= 0.4;     // within 20 m
    score *= 0.85 + Math.random() * 0.3;   // break ties so simultaneous picks differ
    if (score > bestScore) { bestScore = score; best = c; }
  });
  return best.s;
}

function spawnPlayer(room, p) {
  const s = pickSpawn(room, p);
  p.hp = CFG.PLAYER.hp; p.armorLvl = 0; p.armorDur = 0; p.alive = true;
  /* v10.10 RECON VISOR is PER LIFE. Cleared here in spawnPlayer, which runs on
     every respawn as well as at match start — unlike drones, which are cleared
     in the match-start block below because they are per MATCH. Rahul:
     "available until the player is killed, once killed this is gone."

     Cleared before the vitals emit further down, so the client is told in the
     same message that brings it back to life. */
  p.visor = false;
  p.visor2 = false;      /* v2.9: the L2 visor is per life too */
  /* v2.9: the HELMET is per life, like the vest. It never was — the first
     helmet of a match stayed on through every death, and every later helmet of
     its tier or lower was refused, which is why "helmet pick nahi hota". */
  p.helmLvl = 0; p.helmDur = 0; p.helmStops = 0;
  p.trainAboardAt = 0;   /* v1.0g: a fresh life was never on the train */
  /* v15.0 (fix 5): the shield is PER LIFE like the visor. Cleared here, and the
     room told, so the slab on this operator's avatar drops with the body. */
  if ((p.shieldHp | 0) > 0) io.to(room.code).emit('shield', { id: p.id, hp: 0, max: CFG.GEAR.shield.hp });
  p.shieldHp = 0; p.shieldLvl = 0; p.shieldHits = 0;
  p.adrenalineUntil = 0;   /* v2.9: an auto-fired adrenaline dies with you */
  /* ===== v10.15 - EVERY EXPENDABLE REFILLS ON RESPAWN =====

     Rahul: "mines are only 5 in the game per player, once those are utilised
     there is no option to get another 5... it should be reset once the player
     is dead and spawn is back, all the grenades and everything should be
     again fueled up."

     Mines were set once, in the per-MATCH block, so a player who spent five
     had none for the rest of the round with no way to earn more. Grenades and
     molotovs had the same shape: a starting stock and no refill.

     Moved here, to spawnPlayer, which runs on every respawn. The reasoning
     that keeps DRONES per-match (v9.4: refilling them on death would give an
     unlimited supply to anyone willing to die) does not apply to these —
     drones are crate loot with no starting stock, and a mine you have to die
     to replace is a mine nobody uses. Dying already costs a life and your
     position; it should not also cost your kit.

     `lastMolo` is cleared with them: it is the per-throw cooldown map, and a
     refilled stock with a live cooldown would hand back the count and refuse
     the throw. */
  /* v15.0 (fix 8): the refill is rationed on small maps — see Mines.refillFor. */
  p.mines = Mines.refillFor(room, p);
  p.fragThrows = 0;   /* v2.8: frags thrown THIS life — counted against CFG.fragCountFor on an arena */
  if (p.mines === 0 && CFG.GEAR.mine.start > 0 && !p.bot) {
    io.to(p.id).emit('toast', { msg: 'Mine ration spent \u2014 ' + CFG.GEAR.mine.lifetimeSmall + ' per match on small maps' });
  }
  p.lastMolo = {};
  /* Grenades, smoke, flash and molotov are NOT reset here, and that is not an
     omission: their stock lives on the client in Weapons.throwsLeft, and
     Game.onLocalSpawn already calls Weapons.resetLoadout() on every respawn,
     which refills all four. Adding a server-side copy would be a second source
     of truth for the same number. Verified before writing this: the only
     expendable the SERVER owned was p.mines, and it was the only one broken. */
  /* v10.15: per-map. 1.0 s on the small maps, 2.5 s elsewhere. Both the timer
     and the number sent to the client come from the same call, so the HUD
     countdown can never disagree with the server's own deadline. */
  const prot = CFG.spawnProtectFor(room.settings.map || 'urban');
  p.protUntil = now() + prot * 1000;
  p.pos = [s[0], 0.95, s[1]]; p.ry = s[2]; p.history = [];
  /* v2.3: a side that has recon keeps it across deaths and late joins */
  if (room.recon) { const qk = (modeInfo(room).teams && p.team) ? 't:' + p.team : 'p:' + p.id; if (room.recon[qk]) io.to(p.id).emit('reconReveal', { by: null }); }
  p.justSpawned = true;   /* v13.1 audit: the next st may legitimately jump — see the st gate */
  /* v10.22: the spawn message now carries the refilled gear.

     Rahul: "mines and all are coming when spawned but not everytime, after a
     certain spawn it is not showing."

     v10.15 refilled p.mines here on every respawn and the server was right
     from then on — but the CLIENT keeps its own mirror (`mineCount` in
     system.js, set once at match start) and nothing ever told it. So the
     server had five and the HUD had whatever was left when you died, and
     placing one was refused client-side before the request was even sent.

     Sent to the whole room because `spawn` already is; only the owner reads
     the gear fields. */
  io.to(room.code).emit('spawn', {
    id: p.id, pos: p.pos, ry: p.ry, prot: prot,
    mines: p.mines | 0, visor: !!p.visor
  });
}

// ---------- dynamic loot (server-authoritative) ----------
// Every match rolls fresh loot across CFG.LOOT_POINTS by point class + rarity
// weights, with guarantees: an L3 vest and at least one legendary weapon exist.
function startMatch(room) {
  room.state = 'playing';
  room.startedAt = now();
  room.teamKills = zeroTeamKills(room.settings.mode);   // v8.34: sized to the mode
  for (const p of room.players.values()) {
    p.kills = 0; p.deaths = 0; p.assists = 0; p.damage = 0; p.streak = 0; p.bestStreak = 0;
    p.out = false;                    // v8.37: Last Stand elimination flag, cleared per match
    room.insights = null;   // v8.29: insights are per match, never cumulative
    p.att = { sight: null, muzzle: null, mag: null }; p.exW = {}; p.rd = {};
    p.ready = false; p.mines = CFG.mineStartFor(room.settings.map || 'urban', room.settings.mode); p.lastMolo = {};   /* v2.8: per map; v2.17: and per mode */
    p.mineIssued = 0; p.mineKills = 0;   /* v15.0: fix 8 ration budget, fix 9 KPI — both per match */
    p.blastKills = 0; p.blastCredit = 0; p.burnCredit = 0;   /* v2.19: the blast KPI, and no explosions owed from the last match */
    p.rocketCredit = 0; p.ordAt = null; p.ordSeen = null;      /* v2.20 */
    /* v9.4: drones are per-MATCH, not per-life. Refilling them on respawn
       would mean an unlimited supply for anybody willing to die. */
    /* v9.5: NOBODY SPAWNS WITH A DRONE. It is crate loot now, so the starting
       stock is zero in every mode — otherwise the drop-only rule would be
       cosmetic and everyone would still open the match with two. */
    p.drones = 0;
    p.hunters = 0; p.recons = 0; p.adrenalines = 0; p.adrenalineUntil = 0;   /* v2.3: per match, like drones */
    /* v15.0: EMP charges and the strike remote are per match, like drones.
       The shield is per life and is cleared in spawnPlayer. */
    p.emps = 0; p.shieldHp = 0;
    p.c4 = 0; p.rocketArmed = false; p.rocketIdx = 0;   /* v1.0b */
    p.respawnSec = 0;                                    /* v1.0d: the ladder starts again with the deaths count */
  }
  Hazards.reset(room);
  refreshTeamsAndColors(room, true);   // v10.22: preserve what the lobby showed
  /* ===== v11.0 - THE LOBBY'S TEAMS ARE THE MATCH'S TEAMS. FROZEN. =====
     Rahul: "Players must never be automatically moved to another team after
     the game begins."

     v10.22's preserve flag stopped THIS call from re-balancing, but any later
     refreshTeamsAndColors — a mid-match join runs one from addPlayer — would
     still round-robin every UNLOCKED player. Locking every seat the moment the
     match starts closes the class: from here on the balancer may only fill a
     genuinely empty side on a genuinely new player, never touch a settled one.
     rooms.js additionally forces preserve whenever the room is not a lobby,
     so both halves of the guarantee hold independently. */
  for (const p of room.players.values()) {
    if (p.team) p.teamLocked = true;
  }
  initPickups(room);
  /* v8.38: bots must exist BEFORE the matchStart payload is built, or clients
     receive a roster without them and never render the ones they are fighting. */
  Drones.reset(room);          // v9.4: no drone survives a match boundary
  /* v9.5: PUSH THE ROSTER THE INSTANT THE BOTS EXIST.
     Rahul: "bot takes 3-4 sec to join the game and show on the live scorecard."
     That was exact, and it was arithmetic rather than a race — the lobby
     payload is refreshed every 60 snapshots, which at the configured snap rate
     is almost exactly three seconds. Bots were in the match immediately and in
     the SCOREBOARD three seconds later, so the first thing a player did was
     look at an incomplete roster and conclude the mode had not filled.
     One push here costs one message per match. */
  pushLobby(room);
  const zoneSched = Zone.start(room);   /* v1.0j: null unless the mode is Urban Zone */
  const heliSnap = Heli.start(room);    /* v1.0l: null unless the map is Urban */
  const vehSnap = Vehicles.start(room); /* v2.13: null unless the map has vehicles */
  const havocSnap = Havoc.start(room);  /* v2.20: null unless the mode is Bot Ops */
  Blood.start(room);                    /* v2.16: a new match has a clean floor */
  Marks.start(room);                    /* v2.19: and unbroken ground */
  io.to(room.code).emit('matchStart', {
    settings: room.settings,
    startedAt: room.startedAt,
    serverNow: now(),
    players: lobbyPayload(room).players,
    pickups: pickupList(room),
    zone: zoneSched,
    heli: heliSnap,
    vehicles: vehSnap,
    havoc: havocSnap                    /* v2.20: Bot Ops — which vehicles are burning or gone (none yet), and the kill radius */
  });
  for (const p of room.players.values()) spawnPlayer(room, p);
  BotAI.onMatchStart(room);   /* v2.12: Bot Ops fields its operators (no-op in every other mode) */
  cancelCountdown(room);
  Mines.reset(room);
  startSnapshots(room);
  scheduleAirdrop(room);
  if (room.settings.minutes > 0) {
    room.timer = setTimeout(() => endMatch(room, null, 'time'), room.settings.minutes * 60000);
  }
}

/* v4.9 out-of-combat health regeneration. Server-authoritative like all other
   HP changes; the client just receives the higher hp in the next snapshot, so
   no new message type and no trust change. Armor does NOT regenerate. */
function regenTick(room) {
  const R = CFG.REGEN;
  if (!R || !R.enabled || !room.startedAt) return;
  const t = now();
  if (t - (room.lastRegenAt || 0) < 250) return;   // 4Hz, not snapshot rate
  const dt = Math.min(1, (t - (room.lastRegenAt || t - 250)) / 1000);
  room.lastRegenAt = t;
  const cap = CFG.PLAYER.hp * (R.maxFrac || 1);
  for (const p of room.players.values()) {
    if (!p.alive || p.hp >= cap) continue;
    if (t - (p.lastHitAt || 0) < R.delaySec * 1000) continue;
    p.hp = Math.min(cap, p.hp + R.perSec * dt);
  }
}

function startSnapshots(room) {
  stopSnapshots(room);
  room.snapN = 0;
  /* Every match starts from a clean baseline: no slot numbers, no remembered
     state, and the first packet is a keyframe. */
  room.snapSlots = new Map(); room.snapPrev = new Map();
  room.snapSlotNext = 1; room.snapTk = null; room.snapKeyframe = true;
  room.snapTimer = setInterval(() => {
    /* v8.30 THE CLOCK HIT 0:00 AND THE MATCH KEPT GOING.

       There were two independent clocks. The HUD counted down from
       `startedAt + minutes`, while the only thing that actually ended the
       match was a single `setTimeout(minutes * 60000)` armed a few
       milliseconds later. Node does not fire a ten-minute timer to the
       millisecond — under a snapshot loop running fifteen times a second it
       fires LATE — so the display reliably reached zero before the server
       agreed, and the players sat in a match the scoreboard said was over.

       Ending it from the tick means both sides now derive the end from the
       same quantity, so they cannot disagree by more than one tick (~67ms).
       The setTimeout stays armed as a backstop; endMatch() guards on
       `room.state !== 'playing'`, so whichever fires first wins and the
       second is a no-op. */
    if (room.settings.minutes > 0 && room.startedAt &&
        now() - room.startedAt >= room.settings.minutes * 60000) {
      endMatch(room, null, 'time');
      return;
    }
    Drones.tick(room, 1 / CFG.NET.snapRate); // v9.4
    BotAI.tick(room, 1 / CFG.NET.snapRate);  // v2.12 Bot Ops
    Vehicles.tick(room);                     // v2.13 seats of the dead, respawns
    Havoc.tick(room);                        // v2.20 Bot Ops: chain explosions waiting their moment
    respawnPickups(room);
    Mines.tick(room);
    Hazards.tick(room);                      // v1.0b fire zones + C4 fuses
    Zone.tick(room);                         // v1.0j the circle
    Loot.expireDrops(room);                  // v1.0u untaken crate loot expires
    Heli.tick(room);                         // v1.0l the helicopter
    regenTick(room);
    if (++room.snapN % 60 === 0) pushLobby(room); // live K/D/assists/damage refresh (~4 s)

    /* ===== v9.8 DELTA SNAPSHOTS — see public/src/networking/snapcodec.js =====

       The old packet named every field and resent every value fifteen times a
       second: 153-198 bytes per entity per tick, to every client. An Overrun
       match — one human, nineteen bots — was 46 KB/s outbound to a single
       player, about 166 MB an hour, which is where a 5.8 GB month comes from.

       What travels now is what CHANGED. Positions and angles change every tick
       and still do; hp, armour, weapon, helmet, team and the alive flag change
       on events and are sent when they do.

       A KEYFRAME is forced on match start, whenever a client joins, and every
       `KEYFRAME_EVERY` ticks. The periodic one is not strictly required —
       WebSocket is ordered and reliable — but it bounds the cost of any future
       bug to a few seconds of drift instead of a whole match, and at one every
       four seconds it is cheap insurance.

       Every live entity appears every tick, at minimum as [slot, 0]. Absence
       therefore means REMOVED, which is what lets a client drop a player who
       left without a separate message. */
    room.snapSlots = room.snapSlots || new Map();     // player id -> wire slot
    room.snapPrev = room.snapPrev || new Map();       // slot -> last state SENT
    room.snapSlotNext = room.snapSlotNext || 1;

    const keyframe = room.snapKeyframe || (room.snapN % KEYFRAME_EVERY === 0);
    room.snapKeyframe = false;

    const ents = [];
    const liveSlots = new Set();
    for (const p of room.players.values()) {
      let slot = room.snapSlots.get(p.id);
      if (slot === undefined) { slot = room.snapSlotNext++; room.snapSlots.set(p.id, slot); }
      liveSlots.add(slot);
      const st = SnapCodec.stateOf(p, slot);
      const prev = keyframe ? null : room.snapPrev.get(slot);
      ents.push(SnapCodec.encodeEntity(st, prev, keyframe));
      room.snapPrev.set(slot, st);
    }
    // a player who left frees their slot, so the map cannot grow without bound
    for (const slot of room.snapPrev.keys()) if (!liveSlots.has(slot)) room.snapPrev.delete(slot);
    for (const [id, slot] of room.snapSlots) if (!liveSlots.has(slot)) room.snapSlots.delete(id);

    /* Team kills changed on a kill, not on a tick. Sent when they move. */
    const tkNow = modeInfo(room).teams ? JSON.stringify(room.teamKills) : null;
    const tkChanged = tkNow !== (room.snapTk || null);
    room.snapTk = tkNow;

    const packet = { e: ents };
    const vh = Vehicles.snapshot(room, keyframe); if (vh) packet.vh = vh;   /* v2.13: all on a keyframe, what moved otherwise */
    /* v11.0: the SERVER TICK NUMBER rides the envelope. The client used to
       timestamp every snapshot with its own performance.now() AT ARRIVAL —
       so network jitter and main-thread hitches were written straight into
       the interpolation buffer as if the players had actually moved unevenly.
       With the tick number the client reconstructs each sample's true time on
       a smoothed clock and arrival noise stops being motion. Envelope field,
       not snapcodec: the wire format proper is untouched. */
    packet.n = room.snapN;
    /* ===== v2.0 - THE SERVER'S CLOCK RIDES THE ENVELOPE (the jitter that grew
       with the match) =====
       v11.0 stamped each sample as base + n * 66.67 ms — the TICK COUNT as a
       clock — and let the client chase drift at 4 ms/s. Node's setInterval
       re-arms from when the callback ran, not from when it was due, so under
       event-loop stalls (a shared free-tier CPU, GC, other rooms) the real
       tick period is 67-70 ms and the count clock falls behind wall time by
       1-5 ms/s, CUMULATIVELY: measured 4.7 ms/s under 30 ms stalls. After a
       few minutes the client's newest sample looks hundreds of ms old, the
       SNAP catch-up fires every frame and remote bodies step at 15 Hz — the
       "avatar jitters after some minutes". `t` is the real server clock,
       relative to match start (six digits, not thirteen); net.js maps it to
       local time with a windowed minimum. */
    packet.t = room.startedAt ? (now() - room.startedAt) : now();
    if (keyframe) packet.k = 1;
    /* v12.0 intel blobs: envelope field, wire codec untouched (packet.n
       precedent). Host-gated, playing only, INTERVAL_MS cadence; wander state
       lives on the room and dies with it. */
    if (room.settings.enemyIntel && room.state === 'playing') {
      const nowI = now();
      if (!room._intelAt || nowI - room._intelAt >= Intel.INTERVAL_MS) {
        room._intelAt = nowI;
        room._intelSt = room._intelSt || {};
        const list = [];
        for (const p of room.players.values()) {
          if (p.bot ? p.dead : (p.dead || p.connected === false)) continue;
          if (!p.pos) continue;
          const a = Intel.approxOne(p.id, p.pos[0], p.pos[2], nowI, room._intelSt, Math.random);
          list.push({ i: p.id, t: p.team || null, x: a.x, z: a.z });
        }
        room._intel = list;
      }
      if (room._intel && room._intel.length) packet.it = room._intel;
    }
    /* v9.4: drones ride the normal snapshot rather than a channel of their own,
       so every client renders them with the code that already interpolates
       remote entities. Omitted entirely when none are airborne. */
    const dr = Drones.snapshot(room);
    if (dr) packet.dr = dr;
    if (tkChanged || keyframe) packet.tk = modeInfo(room).teams ? room.teamKills : null;
    /* `t` is GONE. It carried now() — thirteen digits plus the key, every tick
       — and the client never read it: the interpolation buffer timestamps
       arrivals with its own performance.now(), and the clock offset comes from
       matchStart. Eighteen bytes a tick for a field nothing consumed. */
    /* ===== v10.17 - SNAPSHOTS ARE VOLATILE. KEYFRAMES ARE NOT. =====

       THE BUG THIS FIXES, and why the v10.15 attempt missed it.

       Rahul: "there is lag AFTER A CERTAIN TIME in the game where the avatar
       seems standing without moving but the player is playing... usko goli
       maarne se bhi nahi marta... achanak se active hota h aur dusre jagah aa
       jata h."

       v10.15 read that as network jitter and widened the interpolation buffer.
       It did not fix it, and the reason is in his own words: AFTER A CERTAIN
       TIME. Jitter is not time-correlated. Something that grows over a match
       is.

       Everything else was checked and is sound: every live entity is encoded
       every tick (above), the codec diffs correctly, keyframes fire every 60
       ticks, and the client buffers every entity it receives. So the packets
       were not arriving on time — and the thing that grows is the SOCKET SEND
       QUEUE.

       This loop emits 15 times a second unconditionally. If a client's downlink
       cannot keep up, engine.io does not drop anything: it QUEUES. The queue
       grows, every snapshot arrives progressively later, and the remote bodies
       that client renders fall further and further behind where the server
       says they are. Shots at them are refused by the 4 m plausibility check —
       "goli maarne se bhi nahi marta". Then the queue drains and everything
       catches up at once, which is the teleport.

       WHY VOLATILE IS SAFE HERE, WHICH IS THE PART THAT MATTERS.

       "Delta" in this format means only WHICH FIELDS are sent. Every value is
       ABSOLUTE — encodeEntity pushes `s.px, s.py, s.pz`, never a difference
       from the previous position. So a dropped packet costs one sample, not a
       diverging position. The next packet in which a field changes carries its
       full current value.

       The one exposure is a field that stops changing immediately after a drop:
       the server believes the client has it and stops sending it. That is what
       the periodic keyframe is for, and it is why the keyframe itself must
       stay RELIABLE while the deltas do not. Worst case is one keyframe
       interval of staleness on one field, which is bounded and self-healing —
       against a queue that was bounded by nothing.

       A stale snapshot has no value. The next one is 66 ms behind it. Dropping
       one is strictly better than delivering it late and delaying every
       snapshot after it. */
    if (keyframe) io.to(room.code).emit('snap', packet);
    else io.to(room.code).volatile.emit('snap', packet);
    if (NETSTATS) netstat(room, packet);
    return;
  }, 1000 / CFG.NET.snapRate);
}

/* v13.1 audit: THE one place an empty room is dismantled. Every timer the
   room can own dies here — snapshot loop, airdrop pair, match clock, lobby
   countdown — because a timer that outlives its room is a callback holding a
   corpse. Returns true if the room was destroyed. */
function destroyRoomIfEmpty(room) {
  /* v2.12: a room with nobody but AI operators in it is an empty room */
  if (room && room.players.size) { let people = 0; for (const q of room.players.values()) if (!q.bot) people++; if (!people) BotAI.removeBots(room); }
  if (!room || room.players.size !== 0) return false;
  stopSnapshots(room);
  clearAirdrop(room);
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
  if (room.cdTimer) { clearInterval(room.cdTimer); room.cdTimer = null; }
  rooms.delete(room.code);
  return true;
}

function stopSnapshots(room) {
  if (room.snapTimer) { clearInterval(room.snapTimer); room.snapTimer = null; }
}

function endMatch(room, winnerId, reason) {
  if (room.state !== 'playing') return;
  room.state = 'ended';
  BotAI.onMatchEnd(room);   /* v2.12: operators stop; they stay on the scoreboard until the lobby */
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
  stopSnapshots(room);
  clearAirdrop(room);
  Mines.clear(room);
  room.recon = {};   /* v2.3: recon is per match */
  Hazards.reset(room);   // v1.0b
  Zone.reset(room); Heli.reset(room);        // v1.0j / v1.0l
  const teams = modeInfo(room).teams;
  const insights = buildInsights(room);
  let winnerTeam = null;
  if (teams) {
    /* v8.34: highest-scoring side wins, across however many are in play. A
       clean tie for first has no winner, exactly as a-vs-b did. */
    const ids = CFG.activeTeams(room.settings.mode);
    let top = -1, tied = false;
    ids.forEach(t => {
      const v = room.teamKills[t] | 0;
      if (v > top) { top = v; winnerTeam = t; tied = false; }
      else if (v === top) tied = true;
    });
    if (tied || top < 0) winnerTeam = null;
    if (winnerId) winnerTeam = (room.players.get(winnerId) || {}).team || winnerTeam;
    if (!winnerId) {
      let best = null;
      for (const p of room.players.values())
        if (winnerTeam && p.team === winnerTeam && (!best || p.kills > best.kills)) best = p;
      winnerId = best ? best.id : null;
    }
  } else if (!winnerId) {
    let best = null;
    for (const p of room.players.values()) if (!best || p.kills > best.kills) best = p;
    winnerId = best ? best.id : null;
  }
  io.to(room.code).emit('matchEnd', {
    winnerId, winnerTeam, reason, insights,
    teamKills: teams ? room.teamKills : null,
    players: lobbyPayload(room).players
  });
}

// ---------- combat validation ----------
io.on('connection', (socket) => {
  /* ===== v11.0 - A RECOVERED SOCKET IS THE SAME SEAT =====
     connectionStateRecovery hands the reconnecting client its OLD id and its
     room membership back. Every player record here is keyed by that id, so the
     seat does not need re-keying — it needs un-marking: the disconnect handler
     below set connected=false / alive=false and armed the purge timer. Undo
     exactly that, force a keyframe (the volatile snapshots missed during the
     gap were rightly dropped), and put the player on the respawn clock the way
     the token rejoin always has. */
  if (socket.recovered) {
    const room = rooms.get(socket.data.roomCode);
    const p = room && room.players.get(socket.id);
    if (room && p) {
      if (p.purgeTimer) { clearTimeout(p.purgeTimer); p.purgeTimer = null; }
      const wasOut = !p.connected;
      p.connected = true;
      if (room.state === 'playing' && !p.alive && !p.out) {
        p.respawnAt = now() + (p.respawnSec || CFG.MATCH.respawnDelay) * 1000;   /* v1.0d: the rung they died on */
      }
      room.snapKeyframe = true;
      if (wasOut) io.to(room.code).emit('toast', { msg: p.name + ' reconnected' });
      socket.emit('recovered', {
        state: room.state, settings: room.settings,
        startedAt: room.startedAt, serverNow: now(),
        team: p.team || null, mines: p.mines | 0,
        emps: p.emps | 0, shield: p.shieldHp | 0, c4: p.c4 | 0, hunters: p.hunters | 0, recons: p.recons | 0, adrenalines: p.adrenalines | 0,   /* v15.0 / v1.0b */
        zone: room.zone ? room.zone.sched : null,   /* v1.0j */
        heli: Heli.snapshot(room),   /* v1.0l */
        respawnSec: p.respawnSec || CFG.MATCH.respawnDelay
      });
      pushLobby(room);
    }
  }

  socket.on('createRoom', (data, cb) => {
    const room = makeRoom(socket, data && data.name, data && data.settings);
    /* v9.11: the reconnect token, read from the record rather than a local —
       `p` is not in scope here and makeRoom owns the player it creates. */
    if (cb) cb({ ok: true, code: room.code, id: socket.id,
      token: (room.players.get(socket.id) || {}).token });
    pushLobby(room);
  });

  socket.on('joinRoom', (data, cb) => {
    const code = String((data && data.code) || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb && cb({ ok: false, error: 'Room not found. Check the code.' });
    /* ===== v11.0 - RECONNECT BY CODE, WITH THE TEAM CONFIRMED =====
       Rahul: rejoining with the same room code must "recognize the returning
       player correctly... ask/confirm which team they were previously on...
       never automatically place them into another team... prevent duplicate
       player entries."

       The v9.11 token already does all of that silently when the same tab
       comes back. The case it cannot cover is the one people actually hit — a
       crashed browser, a different device — where the token is gone and the
       only identity left is the callsign they type. So: if a DISCONNECTED seat
       in this room carries the same cleaned name, the join is paused and the
       seat is OFFERED, with its team, for the player to confirm. Confirming
       re-keys the original record (score, team, gear — nothing is rebuilt), so
       a duplicate entry cannot exist; declining joins fresh and the old seat
       purges on its own clock.

       The v9.11 warning about name-guessing still holds, which is why this is
       an OFFER gated on the seat being disconnected and on an explicit human
       confirmation — a guessed name can only ever pick up a seat its owner has
       genuinely dropped, inside the reconnect window. */
    if (!(data && data.fresh)) {
      const nm = cleanName(data && data.name);
      const held = [];
      for (const q of room.players.values()) {
        if (!q.bot && q.connected === false && q.name === nm) {
          held.push({ name: q.name, team: q.team || null,
            teamName: q.team ? ((room.settings.teamNames || {})[q.team] || (CFG.TEAMS[q.team] || {}).name) : null,
            kills: q.kills | 0, deaths: q.deaths | 0 });
        }
      }
      if (held.length) {
        return cb && cb({ ok: false, reclaim: { code: room.code, seats: held } });
      }
    }
    const cap = modeInfo(room).maxPlayers;
    /* v9.2: count HUMANS, not room.players.size. Bots live in the same map as
       real players, so once a Strike Team or Overrun match starts, size is
       humans + bots and a room with a genuinely free slot reports itself full.
       The cap has always meant "how many people", and now it says so. */
    /* v9.8: a joiner has no delta baseline, so the next snapshot must be a
       keyframe. Without this they would see an empty world until the periodic
       one arrived up to four seconds later. */
    room.snapKeyframe = true;
    let humanCount = 0;
    for (const q of room.players.values()) if (!q.bot) humanCount++;
    if (humanCount >= cap) return cb && cb({ ok: false, error: 'Room is full (' + cap + ' players max for this mode).' });
    /* v9.11: a backfilled room is full of bots by design. Free a seat so the
       human can take it — otherwise the feature that makes modes playable is
       the feature that makes them unjoinable. */
    addPlayer(room, socket, data && data.name);
    cb && cb({ ok: true, code: room.code, id: socket.id,
      token: (room.players.get(socket.id) || {}).token,
      inProgress: room.state === 'playing' });
    pushLobby(room);
    if (room.state === 'playing') {
      const p = room.players.get(socket.id);
      socket.emit('matchStart', {
        settings: room.settings, startedAt: room.startedAt, serverNow: now(),
        players: lobbyPayload(room).players,
        pickups: pickupList(room),
        zone: room.zone ? room.zone.sched : null,   /* v1.0j */
        heli: Heli.snapshot(room),                  /* v1.0l */
        vehicles: Vehicles.snapshot(room, true),    /* v2.13 */
        havoc: Havoc.snapshot(room),                /* v2.20: what is burning and what is already a wreck */
        blood: Blood.list(room),                    /* v2.16: every pool so far, for somebody who joins late */
        marks: Marks.list(room)                     /* v2.19: every crack and burn so far, the same way */
      });
      spawnPlayer(room, p);
    }
  });

  socket.on('updateSettings', (s) => {
    const room = getRoom(socket); if (!room || socket.id !== room.hostId || room.state !== 'lobby') return;
    if (room.cdTimer) return;                     // no rule changes mid-countdown
    room.settings.killTarget = clampOpt(s && s.killTarget, CFG.MATCH.killOptions, room.settings.killTarget);
    room.settings.minutes = clampOpt(s && s.minutes, CFG.MATCH.timeOptions, room.settings.minutes);
    /* v12.0 (item 10): host toggle for approximate enemy blobs on the M map.
       A boolean, not an option list — clampOpt has nothing to clamp. */
    if (s && s.enemyIntel !== undefined) room.settings.enemyIntel = !!s.enemyIntel;
    if (s && s.map && CFG.MAPS[s.map] && CFG.MAPS[s.map].ready !== false
        && !(CFG.MODES[room.settings.mode] || {}).mapLock) room.settings.map = s.map;   /* v1.0j: a locked mode owns its map */
    { const ml = (CFG.MODES[room.settings.mode] || {}).mapLock; if (ml) room.settings.map = ml; }
    room.settings.map = CFG.mapFor(room.settings.mode, room.settings.map);   /* v2.12: Bot Ops plays on its own list */
    /* v8.33: only the host may rename a team, and only in the lobby — both
       already guaranteed by the guard at the top of this handler. */
    /* v1.0d: backfill, botCount, bmDiff and botSkill are no longer settings —
       Bot Mode was removed. A stale client sending them is ignored. */
    /* v1.0r: dress colours — a hex per team id, or 'all' for FFA; merged, then
       everyone is recoloured so the lobby list and the avatars agree at once */
    if (s && s.dressColors && typeof s.dressColors === 'object') {
      const dc = Object.assign({}, room.settings.dressColors || {});
      for (const k of Object.keys(s.dressColors)) {
        if (k !== 'all' && !CFG.TEAMS[k]) continue;
        const v = s.dressColors[k];
        if (v === null || v === '') { delete dc[k]; continue; }             // reset to default
        const hx = Rooms.cleanHex(v); if (hx) dc[k] = hx;
      }
      room.settings.dressColors = dc;
      Rooms.recolor(room);
    }
    if (s && s.teamNames) {
      /* v8.34: rename any side the mode fields. Sides not sent keep whatever
         they had, so editing team A never blanks team B. */
      const tn = Object.assign({}, room.settings.teamNames);
      CFG.activeTeams(room.settings.mode).forEach(t => {
        if (s.teamNames[t] !== undefined) tn[t] = cleanTeamName(s.teamNames[t], CFG.TEAMS[t].name);
      });
      room.settings.teamNames = tn;
    }
    if (s && CFG.MODES[s.mode]
        ) {
      let humansNow = 0;
      for (const q of room.players.values()) if (!q.bot) humansNow++;
      if (humansNow > CFG.MODES[s.mode].maxPlayers) {
        socket.emit('toast', { msg: 'Too many players in room for that mode' });
      } else {
        room.settings.mode = s.mode;
        refreshTeamsAndColors(room);
      }
    }
    /* ===== v2.5 - THE LAST WORD, AFTER THE MODE HAS MOVED =====
       The map lock above ran before the mode assignment, so switching INTO a
       locked mode left the old map on the room until the next push. It is
       re-applied here, last; and the duration is clamped to what the final
       mode + map may run (a 30-minute Urban room that switches to a zone
       mode, or to an arena, drops to 15 — a zone's schedule is cut to the
       15:00 clock and must not outlive it). */
    { const ml2 = (CFG.MODES[room.settings.mode] || {}).mapLock; if (ml2) room.settings.map = ml2; }
    room.settings.minutes = clampOpt(room.settings.minutes, CFG.timeOptionsFor(room.settings.mode, room.settings.map), CFG.MATCH.defaultMinutes);
    /* ===== v12.0 (item 7) - THE MAP LOCK RUNS LAST, AND THAT IS THE FIX =====
       First cut of this coercion sat ABOVE the `s.map` and `s.mode`
       assignments, so the payload overwrote the lock one line later — caught
       by test.js phase 15, which asked for metro mid-lobby in a Strike Team
       room and got it. Placement IS the semantics here: the lock must be the
       final word after every field the payload can move has moved, covering
       both directions at once — switching INTO a bot mode drags the room to
       Urban, and a map change while IN one is silently coerced back. */
    pushLobby(room);
  });

  socket.on('setReady', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'lobby') return;
    const p = room.players.get(socket.id); if (!p) return;
    p.ready = !!(d && d.v);
    pushLobby(room);   // the START gate is derived from this payload, client-side
  });
  /* ===== v2.25 - NUDGE =====
     Rahul: "koi player ready nahi kiya h toh uska avatar pe double click karne se uske screen pe mere taraf se
     notification bubble dikhe ki to press ready — mai nudge karu toh mere taraf se msg jaye koi aur kare toh uske
     taraf se jaye ... game mei hi msg cloud jaisa bubble."
     Anybody in a staging area may nudge anybody in it who has not readied. The server says who it is from — the
     name is the sender's own record, never what the client typed — and the whole room is told, so everybody sees
     the bubble over the right avatar. It is a room message and nothing else: nothing leaves the game.
     The brake: one nudge at the same player every 4 s, and one at anybody every 0.9 s. A bot, somebody who is ready,
     somebody who has dropped, yourself, a room that is counting down or in a match: nothing is sent. */
  socket.on('nudge', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'lobby' || room.cdTimer) return;
    const me = room.players.get(socket.id), to = d && typeof d.id === 'string' ? room.players.get(d.id) : null;
    if (!me || !to || to.id === me.id || to.bot || to.ready || to.connected === false) return;
    const t = now(); me.nudges = me.nudges || {};
    if (t - (me.nudges[to.id] || 0) < 4000 || t - (me.nudgeAt || 0) < 900) return;
    me.nudges[to.id] = t; me.nudgeAt = t;
    io.to(room.code).emit('nudge', { from: me.id, name: me.name, color: me.color, to: to.id });
  });
  /* ===== v12.0 - DRONES RETURN TO BOT MODES: A DOCUMENTED REVERSAL =====
     The v10 rule here refused human drone launches in Overrun/Strike Team,
     quoting "Drone should not be there in Bot fight", reasoning there was no
     opponent to be unfair to. The v12 brief supersedes it explicitly — item 5
     lists "launching drones" among the things BOTS must now do, and a mode
     where the machines fly drones at you while yours is refused would be the
     unfair one. So the refusal is gone in both directions: bots launch
     (bots.js, skill-gated + long cooldown) and humans launch, through the one
     Drones.launch path. test.js phase 14, which asserted the old refusal, is
     rewritten to assert the new symmetry — a product change recorded as one,
     not a weakened test. */
  /* ===== v2.3 - ADRENALINE / RECON FLARE / HUNTER ===== */
  socket.on('useAdrenaline', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket); if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id); if (!p || !p.alive) return ack({ ok: false, err: 'Down' });
    if ((p.adrenalines | 0) <= 0) return ack({ ok: false, err: 'No adrenaline' });
    const A = CFG.GEAR.adrenaline;
    if (p.adrenalineUntil && now() < p.adrenalineUntil) return ack({ ok: false, err: 'Already running' });
    p.adrenalines--; p.adrenalineUntil = now() + A.durSec * 1000;
    ack({ ok: true, left: p.adrenalines, mult: A.mult, durSec: A.durSec });
  });
  socket.on('launchRecon', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket); if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id); if (!p || !p.alive) return ack({ ok: false, err: 'Down' });
    if ((p.recons | 0) <= 0) return ack({ ok: false, err: 'No recon flare' });
    const R = CFG.GEAR.recon, teamKey = (modeInfo(room).teams && p.team) ? 't:' + p.team : 'p:' + p.id;
    room.recon = room.recon || {};
    if (room.recon[teamKey]) return ack({ ok: false, err: 'Your side already has recon' });
    p.recons--;
    const at = { x: p.pos[0], y: p.pos[1] + R.height, z: p.pos[2] };
    io.to(room.code).emit('reconLaunch', { by: p.id, p: [p.pos[0], p.pos[1] + 1.4, p.pos[2]], top: R.height, fuseSec: R.fuseSec });
    const code = room.code;
    setTimeout(() => {
      const r2 = rooms.get(code); if (!r2 || r2.state !== 'playing') return;
      r2.recon = r2.recon || {}; r2.recon[teamKey] = true;
      io.to(code).emit('reconBoom', { p: [at.x, at.y, at.z] });
      for (const q of r2.players.values()) {
        const qKey = (modeInfo(r2).teams && q.team) ? 't:' + q.team : 'p:' + q.id;
        if (qKey === teamKey) io.to(q.id).emit('reconReveal', { by: p.name });
      }
      io.to(code).emit('toast', { msg: p.name + "'s recon flare is up" });
    }, R.fuseSec * 1000);
    ack({ ok: true, left: p.recons });
  });
  socket.on('launchHunter', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket); if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id); if (!p) return ack({ ok: false, err: 'Not in a room' });
    /* v2.17 (Rahul: "hunter drone should be active in the mode"): this line
       refused the launch in any mode with bots - a rule written for the bot
       modes removed in v1.0d, and still standing in front of Bot Ops. Gone:
       a hunter from a crate hunts AI operators like anyone else. */
    ack(Drones.launch(room, p, 'hunter'));
  });
  socket.on('launchDrone', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    ack(Drones.launch(room, p));
  });
  socket.on('droneHit', (d) => {
    const room = getRoom(socket);
    if (!room || room.state !== 'playing' || !d) return;
    Drones.damage(room, d.id | 0, Math.max(0, Math.min(200, +d.dmg || 0)), socket.id);
  });
  /* ===== v9.10 — TEAM MAP MARKERS =====
     Rahul: "in the team match a team member can mark a place on the map and
     other fellow team mates can follow the marked location."

     Server-relayed rather than peer-to-peer, because the server is the only
     thing that knows who is on whose side — a client deciding for itself who
     to send a marker to is a client that can be modified to send it to
     everyone. It goes to the TEAM ROOM only, so an opponent never sees it.

     Free-for-all has no team, so a marker there would either go to nobody or
     to everybody; both are wrong, so the mode simply does not offer it.

     Deliberately NOT part of the snapshot. A marker is placed a handful of
     times a match — putting it in a 15 Hz stream to save an event would undo
     the v9.8 bandwidth work for a feature that fires once a minute. */
  socket.on('mark', (d) => {
    const room = getRoom(socket);
    if (!room || room.state !== 'playing' || !d) return;
    const p = room.players.get(socket.id);
    if (!p || !p.alive || !p.team) return;            // FFA and the dead do not mark
    if (!modeInfo(room).teams) return;
    /* ===== v13.0 (item 7) - REMOVE IS A FIRST-CLASS VERB =====
       One marker per player already made PLACING again a replace; this makes
       taking it back explicit. Same relay, same throttle, no coordinates to
       validate — a removal cannot be out of bounds. The relay carries only
       {id, remove} so a modified client cannot delete anyone else's pin: the
       id is the socket's own, stamped here, never read from the payload. */
    if (d.remove) {
      if (now() - (p.lastMark || 0) < 250) return;
      p.lastMark = now();
      for (const q of room.players.values()) {
        if (q.bot || !q.connected || q.team !== p.team) continue;
        io.to(q.id).emit('mark', { id: socket.id, remove: 1 });
      }
      return;
    }
    const x = +d.x, z = +d.z;
    if (!isFinite(x) || !isFinite(z)) return;
    /* v10.13: was `CFG.MAPS[map] ? 110 : 110` — a ternary with the same value
       on both arms, so the map's own bound was looked up and then thrown away.
       Harmless on urban and metro at 100, but it silently refused every mark
       past 110 m on rural, whose bound is 150. Read the real number. */
    const MCm = CFG.MAPS[room.settings.map || 'urban'] || {};
    const Bm = (MCm.bound || 100) + 10;
    /* v2.0: the map's true extent when it has one — a marker in the Outer City (x -250) is on the map */
    const EXm = MCm.ext || { x0: -Bm, x1: Bm, z0: -Bm, z1: Bm };
    if (x < Math.min(-Bm, EXm.x0 - 10) || x > Math.max(Bm, EXm.x1 + 10) || z < Math.min(-Bm, EXm.z0 - 10) || z > Math.max(Bm, EXm.z1 + 10)) return;
    /* Throttled per player: a marker is a deliberate act, and without this a
       held mouse button becomes a broadcast loop. */
    if (now() - (p.lastMark || 0) < 700) return;
    p.lastMark = now();
    /* v13.0 (item 7): the placer's colour rides along so every pin is
       attributable at a glance, not just by reading the name label. */
    const payload = { id: socket.id, name: p.name, color: p.color || null,
      x: Math.round(x * 10) / 10,
      z: Math.round(z * 10) / 10, at: now(), team: p.team };
    for (const q of room.players.values()) {
      if (q.bot || !q.connected || q.team !== p.team) continue;
      io.to(q.id).emit('mark', payload);
    }
  });
  /* ===== v10.13 — SPOT AN ENEMY =====

     Rahul: "in team mode add the option to mark places for the team mates to
     guide where the enemy are, make it smartly so that it doesn't effect the
     gameplay."

     The existing 'mark' needs the full map open and a click. That is fine for
     planning and useless in a firefight, which is exactly when you want to
     tell someone where the enemy is. This spots what you are LOOKING at.

     FOUR RULES KEEP IT FROM BECOMING A WALLHACK, which is the whole of "does
     not affect the gameplay":

       1. LINE OF SIGHT IS REQUIRED. Checked server-side with the same
          segmentBlocked the bot AI uses. You cannot spot through a wall, so
          this reports what you can already see — it just tells your team.
       2. IT MARKS A PLACE, NOT A PLAYER. The marker is a position stamped at
          the moment of the spot and it expires. It never follows him. A
          marker that tracked would be a wallhack with extra steps.
       3. 60-DEGREE CONE, 90 m. It is a crosshair callout, not a radar sweep.
       4. THROTTLED HARDER THAN THE MAP MARK (1.2 s vs 0.7 s), because this one
          needs no menu and could otherwise be held down.

     Server-authoritative throughout: the client sends where it is looking, and
     the server decides whether anything is there. The client is never asked
     who the enemy is. */
  socket.on('spot', (d) => {
    const room = getRoom(socket);
    if (!room || room.state !== 'playing' || !d) return;
    const p = room.players.get(socket.id);
    if (!p || !p.alive || !p.team) return;              // FFA and the dead do not spot
    if (!modeInfo(room).teams) return;
    const yaw = +d.yaw, pitch = +d.pitch;
    if (!isFinite(yaw) || !isFinite(pitch)) return;
    if (now() - (p.lastSpot || 0) < 1200) return;
    p.lastSpot = now();

    const dirX = -Math.sin(yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = -Math.cos(yaw) * Math.cos(pitch);
    const eye = p.pos[1] + CFG.PLAYER.eyeStand;
    const cols = Bots.buildColliders(room.settings.map || 'urban');

    let best = null, bestDot = Math.cos(Math.PI / 6);   // 60-degree cone
    for (const q of room.players.values()) {
      if (!q.alive || q.out || q.id === p.id) continue;
      if (q.team && q.team === p.team) continue;        // never spot your own side
      const vx = q.pos[0] - p.pos[0], vy = q.pos[1] - p.pos[1], vz = q.pos[2] - p.pos[2];
      const dist = Math.hypot(vx, vy, vz);
      if (dist < 0.5 || dist > 90) continue;
      const dot = (vx * dirX + vy * dirY + vz * dirZ) / dist;
      if (dot < bestDot) continue;
      if (cols.length && Bots.segmentBlocked(cols, p.pos[0], eye, p.pos[2],
            q.pos[0], q.pos[1] + 0.4, q.pos[2])) continue;   // rule 1
      bestDot = dot; best = { q, dist };
    }
    if (!best) { io.to(p.id).emit('spotMiss'); return; }

    /* A position, stamped now. Not a subscription to where he goes next. */
    const payload = {
      id: 'spot:' + socket.id, name: p.name, kind: 'enemy',
      x: Math.round(best.q.pos[0] * 10) / 10,
      z: Math.round(best.q.pos[2] * 10) / 10,
      at: now(), team: p.team, dist: Math.round(best.dist)
    };
    for (const q of room.players.values()) {
      if (q.bot || !q.connected || q.team !== p.team) continue;
      io.to(q.id).emit('mark', payload);
    }
  });

  /* ===== v9.11 — PING WHEEL =====
     Same relay shape as the v9.10 map marker and for the same reason: the
     server is the only thing that knows who is on whose side, so it decides the
     recipients rather than trusting a client to.

     A ping is a WORLD POINT plus a type. The client supplies the point by
     casting its aim ray, so "enemy spotted" lands on the wall the enemy is
     standing next to rather than in the middle of the map — a bearing you can
     actually push toward.

     Team modes only. In free-for-all there is nobody to tell. */
  socket.on('ping', (d) => {
    const room = getRoom(socket);
    if (!room || room.state !== 'playing' || !d) return;
    const p = room.players.get(socket.id);
    if (!p || !p.alive || !p.team || !modeInfo(room).teams) return;
    const kind = String(d.k || '').slice(0, 12);
    if (['enemy', 'here', 'going', 'need', 'careful', 'loot'].indexOf(kind) < 0) return;
    const x = +d.x, y = +d.y, z = +d.z;
    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return;
    /* Throttled harder than markers: a ping is one keypress and a held key
       would otherwise be a broadcast loop with audio attached. */
    if (now() - (p.lastPing || 0) < 900) return;
    p.lastPing = now();
    const payload = { id: socket.id, name: p.name, k: kind,
      x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, z: Math.round(z * 10) / 10,
      at: now() };
    for (const q of room.players.values()) {
      if (q.bot || !q.connected || q.team !== p.team) continue;
      io.to(q.id).emit('ping', payload);
    }
  });
  socket.on('placeMine', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    ack(Mines.place(room, p, d && d.p));
  });
  /* ===== v15.0 - EMP (fix 1) =====
     The client sends nothing but the request. Whether it has a charge, which
     mines are hostile and whether anything happened is decided in Mines.emp. */
  socket.on('useEmp', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    /* v1.0v: the EMP also fells an airborne helicopter within reach — with or
       without enemy mines to disable */
    const hr = Heli.emp(room, p);
    const mr = Mines.emp(room, p);
    if (hr.ok && !mr.ok) { p.emps = Math.max(0, (p.emps | 0) - 1); return ack({ ok: true, left: p.emps, cleared: 0, heli: hr.n }); }
    if (hr.ok) mr.heli = hr.n;
    ack(mr);
  });
  /* ===== v1.0l - SHOOTING THE HELICOPTER ===== the client claims a hit with a
     weapon id; the server checks reach and aboard-ness and applies the class
     damage (Heli.hit). Fire-rate is the weapon's own, checked as for any hit. */
  socket.on('hitHeli', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    const w = d && CFG.WEAPONS[d.w] ? d.w : null;
    if (!w) return ack({ ok: false, err: 'Unknown weapon' });
    if (!fireRateOk(p, w)) return ack({ ok: false, err: 'Too fast' });
    ack(Heli.hit(room, p, w, d && typeof d.idx === 'number' ? d.idx : undefined));   /* v1.0x: which machine */
  });
  /* ===== v1.0v - A BLAST DESTROYS ENEMY MINES ===== the thrower reports where
     their frag or rocket went off; the server clears enemy mines in the radius */
  socket.on('blast', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false });
    const p = room.players.get(socket.id);
    if (!p || !d || !Array.isArray(d.p) || d.p.length !== 3) return ack({ ok: false });
    const w = d.w === 'rocket' ? CFG.WEAPONS.rocket : CFG.THROWS.frag;
    const radius = Math.min(12, (w && (w.radius || w.fxRadius || w.killRadius)) || 6);
    const pos = d.p.map(Number);
    if (pos.some(v => !isFinite(v)) || Math.hypot(pos[0] - p.pos[0], pos[2] - p.pos[2]) > 160) return ack({ ok: false });
    /* ===== v2.18 - A FRAG BY A VEHICLE HITS THE HULL =====
       Rahul: "grenads damage the car too ... 4 granade blasts the car with the
       players inside it." This message is the thrower's client saying where
       its frag went off; the hull damage is the server's (Vehicles.blastAt).
       It is paid for with a THROW: every frag relayed (see 'throw') leaves one
       credit, and a blast spends it — so a client cannot report explosions it
       never threw and take the city's vehicles apart from a rooftop. Rockets
       are not counted here: a rocket that hits a hull already says so itself. */
    if (d.w !== 'rocket' && (p.blastCredit | 0) > 0) { p.blastCredit--; Vehicles.blastAt(room, p, pos, 'frag'); }
    /* v2.20: in Bot Ops a rocket's blast counts on vehicles too (it sets one alight, or finishes one) — paid for by the shot */
    else if (d.w === 'rocket' && Havoc.on(room) && (p.rocketCredit | 0) > 0) { p.rocketCredit--; Havoc.blast(room, p, pos, 'rocket'); }
    ack(Mines.blast(room, p, pos, radius));
  });
  /* ===== v1.0q - LANDING THE HELICOPTER (a rider presses Q) ===== */
  socket.on('heliLand', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false });
    const p = room.players.get(socket.id);
    if (!p) return ack({ ok: false });
    ack(Heli.land(room, p));
  });
  /* ===== v1.0p - JUMPING FROM THE HELICOPTER (the rider says so) ===== */
  socket.on('heliBail', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false });
    const p = room.players.get(socket.id);
    if (!p) return ack({ ok: false });
    ack(Heli.bail(room, p));
  });
  /* ===== v1.0m - BOARDING THE HELICOPTER (Z near it on the pad) ===== */
  socket.on('boardHeli', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p) return ack({ ok: false, err: 'Not in the room' });
    ack(Heli.board(room, p, d && typeof d.idx === 'number' ? d.idx : undefined));
  });
  /* v2.0: callStrike (Strike Remote), launchRocket (rocket ladder) and
     nukeStrike (arena nuke / Strike Key) are GONE — no kill-streak strikes. */
  /* ===== v1.0b - C4 ===== the client sends the wall point its ray found;
     reach, economy and the map are re-checked in Hazards.plant. */
  socket.on('plantBomb', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    ack(Hazards.plant(room, p, d && Array.isArray(d.p) ? d.p.map(Number) : null));
  });
  /* ===== v1.0b - DROP (K drops the gun, L drops the sight) =====
     Rahul: "a button that throws away guns or scope, all maps and modes."
     The loadout itself is client-side (it always was — the server validates
     shots by weapon id, not by ownership), so the server's part is the FLOOR:
     if a loot item exists for what was dropped it appears at the player's
     feet as a one-off pickup anybody may take, through the same lootAdd path
     an airdrop uses. Base weapons and attachments with no loot entry simply
     leave the hands. Rate-limited so a macro cannot carpet the ground. */
  socket.on('dropItem', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false, err: 'Not in a match' });
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return ack({ ok: false, err: 'Not alive' });
    if (now() - (p.lastDrop || 0) < 800) return ack({ ok: false, err: 'Too fast' });
    const key = d && (d.w ? 'wpn_' + String(d.w) : d.a ? 'att_' + String(d.a) : null);
    const it = key && CFG.LOOT_ITEMS[key];
    if (!it || it.retired) return ack({ ok: true, floor: 0 });          // nothing to leave behind — it just leaves the hands
    p.lastDrop = now();
    const a = (p.yaw || 0), fx = Math.sin(a), fz = -Math.cos(a);
    const pk = { id: room.nextLootId++, t: key, pos: [p.pos[0] + fx * 0.9, p.pos[1] + 0.55, p.pos[2] + fz * 0.9],
      cls: 'g', active: true, respawnAt: 0, noRespawn: true, expireAt: now() + (CFG.AIRDROP.itemTtlSec || 150) * 1000 };   /* v1.0u */
    room.pickups.push(pk);
    io.to(room.code).emit('lootAdd', { items: [{ id: pk.id, t: pk.t, p: pk.pos, active: true }] });
    ack({ ok: true, floor: 1 });
  });
  /* v8.28 HOST-ASSIGNED TEAMS.

     Teams were auto-balanced by join order with no way to change them. This
     lets the host move anybody, and sets `teamLocked` so the auto-balancer
     fills around the choice instead of wiping it on the next join, leave or
     settings change — which is every time refreshTeamsAndColors() runs.

     Lobby only and host only, both checked here rather than trusted from the
     client. Mid-match team switching would hand someone a free look at the
     other side's spawns. */
  /* v8.37: host re-rolls the sides. Clears every lock first, otherwise a
     previously-moved player would pin in place and the shuffle would look
     broken rather than partial. */
  socket.on('shuffleTeams', () => {
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostId || room.state !== 'lobby') return;
    if (room.cdTimer) return;
    if (!modeInfo(room).teams) return;
    if ((CFG.MODES[room.settings.mode] || {}).bots) return;   /* v2.12: Bot Ops has one human side */
    const list = [...room.players.values()];
    for (let i = list.length - 1; i > 0; i--) {          // Fisher-Yates
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const ids = CFG.activeTeams(room.settings.mode);
    list.forEach((p, i) => {
      p.team = ids[i % ids.length];
      /* v10.22: LOCKED. A shuffle is a deliberate arrangement and must survive
         the next join, leave or settings change — and, before v10.22, the
         balancer that ran again at match start. */
      p.teamLocked = true;
      p.color = Rooms.colorFor(room, p, 0);   /* v1.0r */
    });
    Rooms.rememberSides(room);   /* v2.9 */
    pushLobby(room);
  });

  socket.on('setPlayerTeam', (d) => {
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostId || room.state !== 'lobby') return;
    if (room.cdTimer) return;                       // no shuffling mid-countdown
    if (!modeInfo(room).teams) return;              // meaningless in FFA
    if ((CFG.MODES[room.settings.mode] || {}).bots) return;   /* v2.12: Bot Ops has one human side */
    /* v8.34: any side the CURRENT mode fields, not just a/b. Validating against
       activeTeams rather than CFG.TEAMS matters — 'g' is a real team but not a
       legal destination in 5v5, and putting someone there would leave them
       unable to score. */
    if (!d || CFG.activeTeams(room.settings.mode).indexOf(d.team) < 0) return;
    const p = room.players.get(d.id);
    if (!p) return;
    p.team = d.team;
    p.teamLocked = true;
    p.color = Rooms.colorFor(room, p, 0);   /* v1.0r */
    Rooms.rememberSides(room);              /* v2.9: a host's move is the side they come back to */
    pushLobby(room);
  });

  /* ===== v2.9 - THE HOST MAY REMOVE A PLAYER FROM THE STAGING AREA =====
     Rahul: "add an option for the host to kick someone out from the game on
     the staging area." Lobby only (never mid-match, never mid-countdown),
     host only, never the host himself. The kicked client is told first
     ('kicked' — it clears its saved session so it does not auto-rejoin), then
     taken out of the socket room and the record deleted. Their name is also
     forgotten from room.sides. Not a ban: they may join again with the code. */
  socket.on('kickPlayer', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostId) return ack({ ok: false, err: 'Only the host can remove players' });
    if (room.state !== 'lobby' || room.cdTimer) return ack({ ok: false, err: 'Only in the staging area' });
    const id = d && d.id;
    if (!id || id === room.hostId) return ack({ ok: false, err: 'Cannot remove that player' });
    const p = room.players.get(id);
    if (!p) return ack({ ok: false, err: 'No such player' });
    const ts = io.sockets.sockets.get(id);
    if (ts) {
      ts.emit('kicked', { by: (room.players.get(room.hostId) || {}).name || 'The host' });
      ts.leave(room.code);
      ts.data.roomCode = null;
    }
    room.players.delete(id);
    if (room.sides) delete room.sides[p.name];
    io.to(room.code).emit('playerLeft', { id: id, name: p.name });
    io.to(room.code).emit('toast', { msg: p.name + ' was removed by the host' });
    refreshTeamsAndColors(room);
    pushLobby(room);
    ack({ ok: true });
  });

  socket.on('startMatch', () => {
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostId) return;
    if (room.state === 'playing') return;
    if (room.cdTimer) return;                     // already counting down
    if (!allReady(room)) {                        // authoritative gate, not just a greyed button
      socket.emit('toast', { msg: 'All operators must be READY before launch.' });
      return;
    }
    beginCountdown(room);
  });

  socket.on('returnLobby', () => {
    const room = getRoom(socket);
    if (!room || socket.id !== room.hostId || room.state !== 'ended') return;
    room.state = 'lobby';
    BotAI.removeBots(room);   /* v2.12: the staging area is for people */
    Vehicles.reset(room);     /* v2.13 */
    Havoc.reset(room);        /* v2.20 */
    Blood.start(room);        /* v2.16 */
    Marks.start(room);        /* v2.19 */
    cancelCountdown(room);
    Mines.clear(room);
    clearAirdrop(room);
    for (const p of room.players.values()) {
      p.alive = false; p.kills = 0; p.deaths = 0;
      p.assists = 0; p.damage = 0; p.streak = 0; p.ready = false;
      p.mines = 0; p.rd = {}; p.lastMolo = {};
      p.mineIssued = 0; p.mineKills = 0;   /* v15.0 */
      p.blastKills = 0; p.blastCredit = 0; p.burnCredit = 0;   /* v2.19 */
    }
    io.to(room.code).emit('backToLobby');
    pushLobby(room);
  });

  // ~20 Hz player state
  /* ===== v2.13 - VEHICLES =====
     vehEnter/vehExit: a seat is the server's to give. veh: the driver's pose,
     checked against the vehicle's top speed. vehHit: rounds on a hull, no
     faster than the gun fires. vehRam: the driver says who it ran into; the
     server checks they were there and how fast it was going. */
  socket.on('vehEnter', (d, cb) => {
    const room = getRoom(socket), p = room && room.players.get(socket.id);
    const res = (room && room.state === 'playing' && p) ? Vehicles.enter(room, p, d) : { ok: false, err: 'Not now' };
    if (typeof cb === 'function') cb(res);
  });
  socket.on('vehExit', () => {
    const room = getRoom(socket), p = room && room.players.get(socket.id);
    if (room && p) Vehicles.exit(room, p);
  });
  socket.on('veh', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id); if (!p || !p.alive) return;
    Vehicles.drive(room, p, d);
  });
  socket.on('vehHit', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id); if (!p || !p.alive) return;
    Vehicles.hit(room, p, d);   /* v2.13.1: a rider may shoot ANOTHER vehicle (hit() refuses their own, and a sealed crew) */
  });
  socket.on('vehHorn', () => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id); if (p && p.alive) Vehicles.horn(room, p);
  });
  socket.on('vehRam', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id); if (!p || !p.alive) return;
    Vehicles.ram(room, p, d);
  });

  socket.on('st', (s) => {
    const room = getRoom(socket); if (!room) return;
    const p = room.players.get(socket.id); if (!p || !p.alive) return;
    if (!s || !Array.isArray(s.p) || s.p.length !== 3) return;
    /* ===== v13.1 AUDIT (brief 17) - POSITION GETS A PLAUSIBILITY GATE =====
       This handler accepted any finite triple: a modified client could
       teleport at will, and every downstream consumer — hit lag-comp,
       victim-position checks, intel, markers — would treat the lie as truth.
       Full server-side movement is a rewrite this codebase does not need;
       what closes the OBVIOUS exploit is a budget: no update may move a
       player further than a generous multiple of top speed since the last
       accepted update, and never outside the map's own bounds. Rejected
       updates keep the previous position — the client that lied simply
       rubber-bands, which is the correct experience for a teleporter.
       Legitimate teleports (spawns) are server-initiated and flagged by
       spawnPlayer; the first st after one passes freely and clears the flag.
       The budget is deliberately loose (3x sprint + slack): its job is to
       stop cross-map blinks, not to litigate lag. */
    const nx = num(s.p[0]), ny = num(s.p[1]), nz = num(s.p[2]);
    const MC = CFG.MAPS[room.settings.map || 'urban'] || {};
    const B2 = (MC.bound || 100) + 15;
    const EX = MC.ext || { x0: -B2, x1: B2, z0: -B2, z1: B2 };   /* v1.1: an asymmetric extent when the map has one */
    if (nx < Math.min(-B2, EX.x0 - 15) || nx > Math.max(B2, EX.x1 + 15) || nz < Math.min(-B2, EX.z0 - 15) || nz > Math.max(B2, EX.z1 + 15) || ny < -12 || ny > 140) return;
    const tSt = now();
    if (p.justSpawned) { p.justSpawned = false; }
    else if (p.lastStAt) {
      const dtS = Math.max(0.02, (tSt - p.lastStAt) / 1000);
      const budget = (Vehicles.speedCap(room, p) || 21) * dtS + 2.5;      // 3x top sprint (or 1.5x the vehicle they sit in), plus lag slack
      const ddx = nx - p.pos[0], ddz = nz - p.pos[2];
      if (ddx * ddx + ddz * ddz > budget * budget) return;
    }
    p.lastStAt = tSt;
    p.pos = [nx, ny, nz]; p.posAt = now();   /* v2.1: when this position was reported — heli.js judges a fall only on a FRESH position */
    p.ry = num(s.ry); p.rx = num(s.rx);
    p.crouch = Math.max(0, Math.min(2, (s.cr | 0))); p.mv = s.mv | 0; p.wp = s.wp | 0; p.ln = num(s.ln); // cr: 0 stand, 1 crouch, 2 prone
    p.rl = s.rl ? 1 : 0;                       // reloading — cosmetic only, never trusted for anything
    if (typeof s.ping === 'number') p.ping = Math.max(0, Math.min(999, s.ping | 0));
    p.history.push({ t: now(), pos: p.pos });
    const cutoff = now() - CFG.NET.historyMs;
    while (p.history.length && p.history[0].t < cutoff) p.history.shift();
    /* ===== v10.7 - NO AUTO-PICKUP =====
       This called tryCollect on EVERY state update, so walking within
       pickupRadius took whatever was there - including a weapon you never asked
       for, mid-fight. Rahul: "loot k pass jane se gun auto pick ho jata hai,
       this is not required." Driven by the interact key now; see the 'pickup'
       handler. Every rule inside tryCollect is unchanged - only what asks it to
       run. */
  });

  /* v10.7: explicit pickup, bound to the same interact key that rides lifts.
     Carries no item id and no position - the server still decides everything,
     exactly as it did when this ran automatically. Rate-limited because a held
     key would otherwise repeat at whatever rate the browser chooses. */
  socket.on('pickup', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id);
    if (!p || !p.alive) return;
    const t = now();
    if (p.lastPickAt && t - p.lastPickAt < 120) return;
    p.lastPickAt = t;
    tryCollect(room, p);
  });

  // Cosmetic shot relay (muzzle flash / tracer / sound on other clients)
  socket.on('shoot', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id);
    if (p) p.protUntil = 0;
    if (p) BotAI.onShot(room, p, d && d.w, !!(d && d.sup));   /* v2.12: operators hear gunfire */
    socket.to(room.code).emit('shoot', { id: socket.id, w: d && d.w, o: d && d.o, dir: d && d.dir, sup: d && d.sup ? 1 : 0 });
  });

  socket.on('proj', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    /* v2.20: a rocket in the air outlives the hand that fired it (see 'hit') */
    const rp = room.players.get(socket.id);
    if (rp && rp.alive) (rp.ordAt || (rp.ordAt = {})).rocket = now();
    if (rp && rp.alive) rp.rocketCredit = Math.min(4, (rp.rocketCredit | 0) + 1);   /* v2.20: one rocket fired is one blast a Bot Ops vehicle can take from it */
    socket.to(room.code).emit('proj', { id: socket.id, type: d && d.type, o: d && d.o, v: d && d.v });
  });

  socket.on('throw', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    /* ===== v2.8 - ONE FRAG A LIFE ON THE SMALL MAPS =====
       The frag stock lives on the client (Weapons.throwsLeft), which issues
       CFG.fragCountFor(map) per life. The server counts the throws it relays
       so a client that ignores its own stock gets nothing past the cap: the
       extra throw is not relayed and its blast claims are refused ('hit'). */
    if (d && d.type === 'frag' && CFG.isArena(room.settings.map || 'urban')) {
      const tp = room.players.get(socket.id);
      if (tp) {
        tp.fragThrows = (tp.fragThrows | 0) + 1;
        if (tp.fragThrows > CFG.fragCountFor(room.settings.map || 'urban', room.settings.mode)) return;
      }
    }
    /* v2.18: one relayed frag is one hull-damaging blast, no more (see 'blast') */
    if (d && d.type === 'frag') { const bp = room.players.get(socket.id); if (bp) bp.blastCredit = Math.min(8, (bp.blastCredit | 0) + 1); }
    /* v2.20: and it is live from this moment whatever happens to its thrower (see 'hit') */
    if (d && d.type === 'frag') { const op = room.players.get(socket.id); if (op && op.alive) (op.ordAt || (op.ordAt = {})).frag = now(); }
    /* v2.19: and one relayed molotov is one fire (see 'burn') */
    if (d && d.type === 'molotov') { const mp = room.players.get(socket.id); if (mp) mp.burnCredit = Math.min(6, (mp.burnCredit | 0) + 1); }
    socket.to(room.code).emit('throw', { id: socket.id, type: d && d.type, o: d && d.o, v: d && d.v });
  });
  /* ===== v2.19 - WHERE A MOLOTOV BROKE =====
     The thrower's client flies the bottle (it has the map; the server does
     not simulate throws) and says once where it broke. From there the fire is
     the server's: Hazards.burn lights a zone that burns everybody in it for
     its whole life, whether or not the thrower is still alive to see it.
     Paid for with a throw, exactly like a frag's hull damage: no bottle
     relayed, no fire; and not further off than a bottle can be thrown. */
  socket.on('burn', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    const room = getRoom(socket);
    if (!room || room.state !== 'playing') return ack({ ok: false });
    const p = room.players.get(socket.id);
    if (!p || !d || !Array.isArray(d.p) || d.p.length !== 3) return ack({ ok: false });
    const pos = d.p.map(Number);
    if (pos.some(v => !isFinite(v)) || Math.hypot(pos[0] - p.pos[0], pos[2] - p.pos[2]) > 90) return ack({ ok: false });
    if ((p.burnCredit | 0) <= 0) return ack({ ok: false });
    p.burnCredit--;
    ack({ ok: !!Hazards.burn(room, p, pos) });
  });

  // Damage claim from the shooting client — validated here.
  socket.on('hit', (d) => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const shooter = room.players.get(socket.id); if (!shooter) return;
    /* ===== v2.20 - A BOMB THROWN IS A BOMB THROWN =====
       Rahul: "maine bomb pheka aur bomb drop hone se pehle mujhe kill kar
       diya toh bomb jab gir raha h woh opponent ko damage nahi kar raha ...
       bomb phek diya mtlb mai dead ho jau phir bhi kill hona chahiye."
       The cause was the first line of this handler: a dead player's claims
       were dropped, all of them — and a frag's damage is claimed by its
       thrower's client when it lands, which is after the throw. So a frag in
       the air died with its thrower.
       A dead hand still cannot FIRE. What it may do is finish what it started:
       a frag or a rocket that the server relayed while this player was alive
       (ordAt, stamped in 'throw' / 'proj') may land its damage for as long as
       that weapon can stay in the air, once per victim. The kill is theirs. */
    let fromBeyond = null;
    if (!shooter.alive) {
      const kind = d && d.w === 'frag' ? 'frag' : (d && (d.w === 'rocket' || d.w === 'seeker')) ? 'rocket' : null;
      const at = kind && shooter.ordAt ? shooter.ordAt[kind] : 0;
      if (!at || now() - at > (kind === 'frag' ? (CFG.THROWS.frag.fuse + 1.6) * 1000 : 9000)) return;
      const seen = shooter.ordSeen || (shooter.ordSeen = {});
      if (seen[kind + ':' + d.victim] === at) return;        // this one has already hit them
      fromBeyond = () => { seen[kind + ':' + d.victim] = at; };
    } else shooter.protUntil = 0;
    if (!d || !CFG.WEAPONS[d.w] && d.w !== 'frag' && d.w !== 'molotov') return;
    /* ===== v2.8 - ASSAULT: RIFLES ONLY, AND THE SERVER SAYS SO =====
       The client never deals an Assault room anything but CFG.ASSAULT_KIT and
       the crates never draw a non-AR gun; this is the authoritative half — a
       hit claimed with any other firearm is not a hit. Knife, throwables and
       gear pass (CFG.gunAllowed answers true for anything that is not a gun). */
    if (!CFG.gunAllowed(room.settings.mode, d.w)) return;
    /* v2.8: a frag past this life's arena stock (see 'throw') deals nothing */
    if (d.w === 'frag' && CFG.isArena(room.settings.map || 'urban')
        && (shooter.fragThrows | 0) > CFG.fragCountFor(room.settings.map || 'urban', room.settings.mode)) return;
    const victim = room.players.get(d.victim); if (!victim || !victim.alive) return;
    if (Vehicles.shields(room, shooter)) return;    /* v2.13.1: riders of an open vehicle fire; the tank's sealed crew does not */
    /* v2.18 (Rahul: a grenade "doesnt damage the player inside the car"): aboard
       ANY vehicle a frag's blast is the hull's to take ('blast', above). The
       thrower's own, thrown from the seat, included. */
    if (d.w === 'frag' && Vehicles.riding(room, victim.id)) return;

    const explosive = d.w === 'frag' || d.w === 'rocket' || d.w === 'molotov';
    if (!explosive && d.victim === socket.id) return;
    if (!explosive && !fireRateOk(shooter, d.w, d.victim)) return;   /* v2.22: the victim matters for a flame — one stream burns several people */
    if (!positionPlausible(victim, d.vp)) return;
    /* v1.1.2 (Rahul): the v1.0z line-of-sight check is REVERTED. In play it
       refused legitimate rounds — the shooter's client and the server's
       collider set disagree by a body width at the edge of every wall, and
       that edge is where most kills happen. Hits are judged as they were
       before v1.0z: fire-rate, and the victim's claimed position against
       their recent history (NET.hitTolerance / historyMs, restored). */
    let dmg, pointBlank = false;
    if (d.w === 'frag') {
      dmg = Math.max(0, Math.min(CFG.THROWS.frag.dmg, num(d.dmg)));
      pointBlank = dmg >= CFG.THROWS.frag.dmg - 0.5; // hugged the blast -> guaranteed kill
    } else if (d.w === 'rocket') {
      dmg = Math.max(0, Math.min(CFG.WEAPONS.rocket.dmg, num(d.dmg)));
      pointBlank = dmg >= CFG.WEAPONS.rocket.dmg - 0.5;
    } else if (d.w === 'molotov') {
      return;   /* v2.19: a molotov's fire is the server's now ('burn' -> Hazards.burn); a client's claim for it is not a hit */
    } else if (d.w === 'flamer') {
      /* ===== v2.22 - THE FLAMETHROWER: TEN SHOTS, NOT ONE =====
         v1.0b: a hit was a guaranteed kill and opened a 20 m ring that killed for ten seconds. Rahul's new rule
         (weapons.config.js): a shot takes a tenth of full health from everybody in the stream, to 30 m.
         So a claim here is one shot on one victim: inside the gun's reach (plus the hit tolerance) it lands its
         fixed amount — fire goes round armour and shields (combat.js) — and everyone is told they are burning,
         so they are DRAWN burning. No kill by touch; no ring. Team-mates cannot be hit. */
      const FW = CFG.WEAPONS.flamer;
      const fdx = shooter.pos[0] - victim.pos[0], fdy = shooter.pos[1] - victim.pos[1], fdz = shooter.pos[2] - victim.pos[2];
      const fdist = Math.sqrt(fdx * fdx + fdy * fdy + fdz * fdz);
      if (fdist > FW.range + CFG.NET.hitTolerance) return;
      const teamsF = modeInfo(room).teams;
      if (teamsF && shooter.team && victim.team === shooter.team) return;
      const hp0 = victim.hp;
      applyDamage(room, victim, FW.dmg, socket.id, 'flamer', false, false);
      if (victim.hp < hp0 || !victim.alive) {
        const tA = now();
        if (tA - (victim.aflameAt || 0) > 500) { victim.aflameAt = tA; io.to(room.code).emit('aflame', { id: victim.id, ms: 1500 }); }
      }
      return;
    } else {
      const dx = shooter.pos[0] - victim.pos[0], dy = shooter.pos[1] - victim.pos[1], dz = shooter.pos[2] - victim.pos[2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      dmg = weaponServerDamage(d.w, d.part, d.pellets, dist, shooter.crouch === 2);   /* v2.9: a prone shooter fires at half power */
    }
    if (dmg <= 0) return;
    if (fromBeyond) fromBeyond();
    applyDamage(room, victim, dmg, socket.id, d.w, d.part === 'head', pointBlank);
  });

  socket.on('respawn', () => {
    const room = getRoom(socket); if (!room || room.state !== 'playing') return;
    const p = room.players.get(socket.id); if (!p || p.alive) return;
    if (p.out) return;                       // v8.37: Last Stand — one life, no coming back
    if (now() < p.respawnAt - 250) return;
    spawnPlayer(room, p);
  });

  socket.on('pingCheck', (t, cb) => { if (cb) cb(t); });

  /* v11.0: the confirmed half of the joinRoom reclaim offer above. Shares the
     re-key shape with 'rejoin' below — the record moves to the new socket id,
     so identity, team, score and gear are the SAME OBJECT and cannot drift. */
  socket.on('reclaimSeat', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    if (!d || !d.code || !d.name) return ack({ ok: false, error: 'Nothing to reclaim.' });
    const room = rooms.get(String(d.code).toUpperCase().trim());
    if (!room) return ack({ ok: false, error: 'That match has ended.' });
    const nm = cleanName(d.name);
    let oldId = null;
    for (const [id, q] of room.players) {
      if (!q.bot && q.connected === false && q.name === nm) { oldId = id; break; }
    }
    if (!oldId) return ack({ ok: false, error: 'That seat is no longer held.' });
    const p = room.players.get(oldId);
    if (p.purgeTimer) { clearTimeout(p.purgeTimer); p.purgeTimer = null; }
    room.players.delete(oldId);
    p.id = socket.id;
    p.connected = true;
    /* THE TEAM IS RESTORED, NEVER REASSIGNED. It was on the record the whole
       time; locking it here makes any later balancer pass leave it alone. */
    p.teamLocked = !!p.team;
    p.respawnAt = now() + (p.respawnSec || CFG.MATCH.respawnDelay) * 1000;   /* v1.0d */
    room.players.set(socket.id, p);
    if (room.hostId === oldId) room.hostId = socket.id;
    if (room.snapSlots) room.snapSlots.delete(oldId);
    room.snapKeyframe = true;
    socket.join(room.code);
    socket.data.roomCode = room.code;
    io.to(room.code).emit('playerLeft', { id: oldId, name: p.name, silent: true });
    io.to(room.code).emit('toast', { msg: p.name + ' reconnected' });
    ack({ ok: true, code: room.code, id: socket.id, token: p.token,
          team: p.team || null, mines: p.mines | 0,
          emps: p.emps | 0, shield: p.shieldHp | 0, c4: p.c4 | 0,   /* v15.0 / v1.0b */
        zone: room.zone ? room.zone.sched : null,   /* v1.0j */
        heli: Heli.snapshot(room),   /* v1.0l */
          settings: room.settings, state: room.state,
          startedAt: room.startedAt, serverNow: now(),
          pickups: pickupList(room).filter(k => k.active) });
    pushLobby(room);
  });

  /* Rejoin by TOKEN, not by name. A name is guessable and a name collision
     would let one player steal another's seat and score; the token is issued
     once, on join, and never broadcast in the lobby payload. */
  socket.on('rejoin', (d, cb) => {
    const ack = typeof cb === 'function' ? cb : () => {};
    if (!d || !d.code || !d.token) return ack({ ok: false, error: 'No session to restore.' });
    const room = rooms.get(String(d.code).toUpperCase());
    if (!room) return ack({ ok: false, error: 'That match has ended.' });
    let oldId = null;
    for (const [id, q] of room.players) if (q.token === d.token && !q.connected) { oldId = id; break; }
    if (!oldId) return ack({ ok: false, error: 'That seat is no longer held.' });

    const p = room.players.get(oldId);
    if (p.purgeTimer) { clearTimeout(p.purgeTimer); p.purgeTimer = null; }
    /* The player is re-keyed to the NEW socket id, because every emit path in
       this server addresses a player by id. Everything score-shaped rides on
       the record itself and moves with it. */
    room.players.delete(oldId);
    p.id = socket.id;
    p.connected = true;
    p.teamLocked = !!p.team;   // v11.0: a restored seat's team is a settled fact
    p.respawnAt = now() + (p.respawnSec || CFG.MATCH.respawnDelay) * 1000;   /* v1.0d */
    room.players.set(socket.id, p);
    if (room.hostId === oldId) room.hostId = socket.id;
    /* The old wire slot dies with the old id, and the next snapshot must be a
       keyframe or the returning client decodes deltas against nothing. */
    if (room.snapSlots) room.snapSlots.delete(oldId);
    room.snapKeyframe = true;
    socket.join(room.code);
    socket.data.roomCode = room.code;   // v11.0: was missing — every getRoom() after a token rejoin read undefined
    /* v11.0 silent: this playerLeft only retires the OLD avatar on every
       client. Toasting "<name> disconnected" one line above "<name>
       reconnected" read as a contradiction. */
    io.to(room.code).emit('playerLeft', { id: oldId, name: p.name, silent: true });
    io.to(room.code).emit('toast', { msg: p.name + ' reconnected' });
    ack({ ok: true, code: room.code, id: socket.id, token: p.token,
          team: p.team || null, mines: p.mines | 0,
          emps: p.emps | 0, shield: p.shieldHp | 0, c4: p.c4 | 0,   /* v15.0 / v1.0b */
        zone: room.zone ? room.zone.sched : null,   /* v1.0j */
        heli: Heli.snapshot(room),   /* v1.0l */
          settings: room.settings, state: room.state,
          startedAt: room.startedAt, serverNow: now(),
          pickups: pickupList(room).filter(k => k.active) });
    pushLobby(room);
  });

  /* v8.37: leaving is the same as being eliminated in Last Stand, so a
     disconnect can be the event that ends the match. Without this a room with
     one survivor and one quitter would sit there forever — there is no clock to
     rescue it. */
  function lastStandOnLeave(room) {
    if (!room || room.state !== 'playing') return;
    if (!CFG.isElimination(room.settings.mode)) return;
    const live = [];
    for (const p of room.players.values()) if (!p.out && p.connected !== false) live.push(p);
    if (modeInfo(room).teams) {
      const sides = new Set(live.map(p => p.team));
      if (sides.size <= 1) endMatch(room, sides.size === 1 && live[0] ? live[0].id : null,
        sides.size === 1 ? 'laststand' : 'draw');
    } else if (live.length <= 1) {
      endMatch(room, live.length === 1 ? live[0].id : null,
        live.length === 1 ? 'laststand' : 'draw');
    }
  }

  socket.on('disconnect', () => {
    const room = getRoom(socket); if (!room) return;
    const p = room.players.get(socket.id);

    /* ===== v9.11 RECONNECT =====
       A dropped connection used to delete the player outright: score, kills,
       team and streak gone, and rejoining meant arriving as a stranger in a
       match you were winning. A Wi-Fi blip is not a decision to quit.

       So during a MATCH the record is kept for RECONNECT_WINDOW and the seat is
       held. The player is marked disconnected and set not-alive — leaving them
       standing would hand the enemy a free kill on someone who cannot fight
       back, which is worse than removing them.

       Only during a match. In a lobby there is nothing to preserve and holding
       a seat would block a real player from taking it. */
    if (p && room.state === 'playing') {
      p.connected = false;
      p.alive = false;
      p.disconnectedAt = now();
      p.respawnAt = Infinity;
      io.to(room.code).emit('toast', { msg: p.name + ' lost connection' });
      pushLobby(room);
      /* The purge timer is what stops a held seat becoming a permanent ghost.
         Cleared on a successful rejoin. */
      p.purgeTimer = setTimeout(() => {
        const r2 = rooms.get(room.code);
        if (!r2) return;
        const q = r2.players.get(socket.id);
        if (!q || q.connected) return;
        r2.players.delete(socket.id);
        io.to(r2.code).emit('playerLeft', { id: socket.id, name: q.name });
        /* ===== v13.1 AUDIT (brief 3/16) - THE PURGE PATH LEAKED ROOMS =====
           When EVERY player of a live match disconnected, each purge removed
           its player but nobody removed the room: snapshots kept
           broadcasting to an empty io room until the match clock fired, and
           the ended room then sat in the map forever. Rooms only empty here
           or in the disconnect handler; both now run the same teardown. */
        if (destroyRoomIfEmpty(r2)) return;
        if (r2.hostId === socket.id && r2.players.size) {
          r2.hostId = r2.players.keys().next().value;
        }
        pushLobby(r2);
        lastStandOnLeave(r2);
      }, RECONNECT_WINDOW);
      return;
    }
    room.players.delete(socket.id);
    if (destroyRoomIfEmpty(room)) return;   /* v13.1: one teardown, all paths (see purge timer) */
    if (room.hostId === socket.id) {
      room.hostId = room.players.keys().next().value;
      io.to(room.code).emit('toast', { msg: (room.players.get(room.hostId).name) + ' is now the host' });
    }
    if (p) io.to(room.code).emit('playerLeft', { id: socket.id, name: p.name });
    if (room.state === 'lobby') refreshTeamsAndColors(room);
    pushLobby(room);
    if (room.state === 'playing' && room.players.size === 1) {
      endMatch(room, room.players.keys().next().value, 'forfeit');
    }
    lastStandOnLeave(room);
    /* v8.38: bots cannot finish a match on their own. If the last human leaves
       a bot room, end it rather than leaving robots duelling forever. */
  });

  function getRoom(sock) { return rooms.get(sock.data.roomCode); }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('UrbanStrike server running on http://localhost:' + PORT);
});
