/* Net — client networking + remote player rendering.
   Remote players are drawn ~120 ms in the past and interpolated between
   server snapshots, which is what makes movement look smooth over the wire. */
var Net = (function () {
  var socket = null;
  var myIdV = null;
  var phase = 'menu'; // menu | lobby | playing | ended
  var isHost = false;
  var roomCode = '';
  var remotes = {};   // id -> remote record
  var roster = [];    // lobby payload players (names/colors/scores)
  var ping = 0;
  var match = { killTarget: 15, minutes: 10, mode: 'ffa', startedAt: 0, serverOffset: 0 };
  var seatTmp = new THREE.Vector3();   /* v1.0u: scratch for a rider's seat */
  /* v9.8: the delta baseline. snapCache holds the last known state per wire
     slot; slotToId maps a slot back to the player id everything else uses. */
  var snapCache = {}, slotToId = {};
  /* v9.11 RECONNECT. The token is kept in sessionStorage rather than a
     variable, so a page refresh — the most common way people "lose" a match —
     can restore the seat too. sessionStorage and not localStorage: the session
     ends with the tab, which is the right lifetime for a match seat. */
  var SKEY = 'us.session';
  function saveSession(code, token) {
    var v = JSON.stringify({ code: code, token: token, at: Date.now() });
    try { sessionStorage.setItem(SKEY, v); } catch (e) {}
    /* v11.0: localStorage as well. A crashed tab or a "reopen the game" after
       a browser kill is the exact moment reconnect matters most, and
       sessionStorage dies with the tab. TTL below keeps a stale token from
       outliving the seat it names. */
    try { localStorage.setItem(SKEY, v); } catch (e) {}
  }
  function loadSession() {
    try {
      var v = JSON.parse(sessionStorage.getItem(SKEY) || 'null');
      if (!v) { try { v = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e2) { v = null; } }
      /* Older than the server's 180 s hold plus slack is not worth trying. */
      if (!v || Date.now() - v.at > 240000) return null;
      return v;
    } catch (e) { return null; }
  }
  function clearSession() {
    try { sessionStorage.removeItem(SKEY); } catch (e) {}
    try { localStorage.removeItem(SKEY); } catch (e) {}
  }
  var teamKills = {};
  var intel = [], intelAt = 0;          // v12.0: latest approximate-enemy list + arrival time                // v8.34: sized by the server, not assumed
  var myTeam = null;
  var scene = null;
  var P = CFG.PLAYER;

  /* ===== v15.0 - THE CLOCK COMES BACK WITH THE SEAT (fix 7) =====
     Rahul: "when someone is disconnected and reconnected, timer shows 00:00
     and it doesn't show the live countdown."

     Every reconnect door — token rejoin, name reclaim, transport recovery —
     already CARRIED startedAt, serverNow and settings from the server, and
     every one of them dropped the clock on the floor: only `matchStart` ever
     wrote match.startedAt / match.serverOffset. After a page refresh those
     sat at their boot values (startedAt 0), so remain = max(0, 0 + 15 min -
     now) = 0 and the HUD read 0:00 for the rest of the match while the
     server's own clock ran on. The lobby push that follows a rejoin restores
     minutes/killTarget/mode, which is why everything ELSE on the HUD looked
     right — the one field nobody re-sent was the one the timer derives from.

     One helper, three callers, so no door can forget again. Tolerant of a
     payload without a clock (createRoom/joinRoom answers) — it writes only
     what it is given. */
  function absorbMatchClock(res) {
    if (!res) return;
    if (typeof res.startedAt === 'number' && res.startedAt > 0) match.startedAt = res.startedAt;
    if (typeof res.serverNow === 'number' && res.serverNow > 0) match.serverOffset = res.serverNow - Date.now();
    if (res.settings) {
      if (res.settings.killTarget !== undefined) match.killTarget = res.settings.killTarget;
      if (res.settings.minutes !== undefined) match.minutes = res.settings.minutes;
      match.mode = res.settings.mode || match.mode || 'ffa';
      match.enemyIntel = !!res.settings.enemyIntel;
    }
    if (res.team !== undefined) myTeam = res.team || null;
  }

  function init(sceneRef) { scene = sceneRef; }

  function connect() {
    if (socket && socket.connected) return;
    /* ===== v13.1 AUDIT (brief 1/16) - ONE SOCKET PER PAGE, EVER =====
       This used to build a brand-new io() whenever the current socket was
       merely DISCONNECTED — while the old socket's own auto-reconnect stayed
       armed (v9.11 depends on it). One click of JOIN after a drop and the
       page owned TWO live sockets, the old one's handlers still firing into
       stale UI: duplicate toasts, duplicate snap decoding, doubled listeners
       on every subsequent drop. Reconnecting the EXISTING socket keeps the
       one bind() this page ever performed. */
    if (socket) { socket.connect(); return; }
    socket = io();
    bind(socket);
  }

  function ensureRemote(rp) {
    if (rp.id === myIdV) return null;
    var r = remotes[rp.id];
    if (!r) {
      var av = Avatars.buildAvatar(rp.name, rp.color);
      applyVisorTo(av);          // v10.10: joins mid-visor must be visible at once
      scene.add(av.group);
      r = remotes[rp.id] = {
        id: rp.id, name: rp.name, color: rp.color, team: rp.team || null,
        av: av, buf: [], alive: false, crouch: false, mv: 0,
        hp: 100, dispHp: 100, hbDrawn: -1, lastShotAt: 0, lastDamagedAt: 0,
        renderPos: new THREE.Vector3(0, -50, 0), ry: 0, rx: 0, ln: 0,
        stepAcc: 0, lastRP: new THREE.Vector3(0, -50, 0),
        gunName: null
      };
      Avatars.setRemoteGun(r, 0);
      av.group.visible = false;
    }
    return r;
  }
  /* v10.9: scene.remove() unparents; it does not free GPU memory. A leaver's
     name-tag and hp-bar textures survived every departure, and a player who
     refreshed and rejoined arrived under a NEW socket id — so every other
     client built a second avatar and stranded the first. That is the cascade
     behind "one person drops at a time". Avatars owns the list of what is
     genuinely per-player; see disposeAvatar. */
  /* v10.10 RECON VISOR. One flag and a loop over the avatars that already
     exist; new arrivals read `visorOn` when they are built. Toggling
     `visible` on a mesh that is already in the scene graph costs nothing —
     there is no allocation and no material change, which matters because the
     materials are shared (v10.9). */
  /* ===== v10.17 NETWORK DIAGNOSTICS =====

     v10.15 guessed at the freeze-and-teleport and guessed wrong. This exists so
     the next answer is read off the screen instead of reasoned about.

     `snapGaps` is a ring of arrival intervals. At snapRate 15 the expected gap
     is 66.7 ms. If p90 is near 66 the stream is healthy and the fault is
     elsewhere; if p90 is climbing while the match runs, that is the send queue
     backing up, which is what v10.17 made volatile to prevent. */
  var SG = 90, snapGaps = new Float32Array(SG), sgAt = 0, sgSeen = 0, sgLast = 0;
  function noteSnapArrival(t) {
    if (sgLast) {
      var d = t - sgLast;
      if (d > 0 && d < 5000) { snapGaps[sgAt++ % SG] = d; if (sgSeen < SG) sgSeen++; }
    }
    sgLast = t;
  }
  /* ===== v11.0 - SAMPLE TIME COMES FROM THE SERVER TICK, NOT THE MODEM =====

     Every snapshot used to be stamped with performance.now() AT ARRIVAL. Two
     packets that left the server exactly 66.7 ms apart could land 5 ms apart
     (a burst after a hitch) or 130 ms apart (one queued behind a hiccup), and
     the interpolator faithfully rendered those numbers as MOTION: a body that
     lurches, hangs, lurches. Arrival jitter was being transcribed into the
     buffer as if the player had actually moved unevenly.

     The server now sends its tick number (packet.n, server.js) and this maps
     tick -> local time with a one-sided filter:

       est = arrival - n * TICK        // what "tick 0 happened at" implies
       base = min(base, est)           // a packet can be LATE, never early,
                                       // so the smallest estimate is the truth
       base += drift * dt              // and creeps up a few ms/s so slow
                                       // clock skew cannot strand it

     sampleT = base + n * TICK is then perfectly spaced whatever the network
     did on the way, and interpolation between samples is exactly as smooth as
     the sender's own movement. Late packets change nothing but their own
     lateness — which is the adaptive delay's problem, below, not the buffer's. */
  var TICK_MS = 1000 / CFG.NET.snapRate;
  var tickBase = 0, tickSeen = false, lastTickN = -1, tickBaseAt = 0;
  /* ===== v2.0 - SAMPLE TIME COMES FROM THE SERVER'S CLOCK, NOT ITS TICK COUNT =====
     The v11.0 mapping above assumed the server ticked at exactly TICK_MS and
     chased drift at 4 ms/s. It does not (see server.js: setInterval re-arms
     from when the callback RAN), and on a loaded free-tier box the count clock
     falls behind wall time faster than the chase — cumulatively, so by minute
     ten every remote was in SNAP mode and stepping at 15 Hz. That is the
     "avatar jitters after certain minutes".

     The packet now carries `t`, the server's real clock in ms since match
     start. offset = arrival - t is measured per packet; a packet can be LATE
     (offset too large) but never early, so the truth is the MINIMUM — over a
     sliding window (OFF_N packets, ~3 s) rather than all time, so a route
     change that adds 60 ms of latency for good is absorbed in three seconds
     instead of never. The applied base only ever steps DOWN at once (found an
     earlier truth) and creeps UP at OFF_UP ms/s, so sample spacing never jumps.
     Real clock skew between two machines is parts per million; nothing here
     has to chase it. The tick-count path is kept only for an old server that
     sends no `t`. */
  var OFF_N = 45, offRing = new Float64Array(OFF_N), offAt = 0, offSeen = 0, offBase = 0, offSeenAny = false, offLastAt = 0, offLastT = -1;
  var OFF_UP = 30;   // ms per second the base may creep up toward a higher window minimum
  function sampleTimeFor(n, arrival, tServer) {
    if (typeof tServer === 'number' && isFinite(tServer)) {
      if (offSeenAny && tServer < offLastT - 5000) offSeenAny = false;   // a new match: the clock restarted
      offLastT = tServer;
      var off = arrival - tServer;
      offRing[offAt++ % OFF_N] = off; if (offSeen < OFF_N) offSeen++;
      var mn = Infinity; for (var i = 0; i < offSeen; i++) if (offRing[i] < mn) mn = offRing[i];
      if (!offSeenAny) { offBase = mn; offSeenAny = true; offLastAt = arrival; }
      else if (mn < offBase) offBase = mn;
      else { var dtA = Math.min(1000, Math.max(0, arrival - offLastAt)); offBase = Math.min(mn, offBase + OFF_UP * dtA / 1000); offLastAt = arrival; }
      if (typeof n === 'number') lastTickN = n;
      return offBase + tServer;
    }
    if (typeof n !== 'number' || !isFinite(n)) return arrival;   // old server: fall back
    var est = arrival - n * TICK_MS;
    if (!tickSeen || n < lastTickN - 300) {        // fresh match or server restart
      tickBase = est; tickSeen = true; tickBaseAt = arrival;
    } else {
      if (est < tickBase) tickBase = est;          // fast down: found an earlier truth
      else tickBase += Math.min(4, (arrival - tickBaseAt) * 0.004); // slow up: ~4 ms/s drift chase
      tickBaseAt = arrival;
    }
    lastTickN = n;
    return tickBase + n * TICK_MS;
  }
  /* The adaptive render delay. Floor is CFG.NET.interpDelay — the invariant
     verify-interp guards — ceiling and slew rates are named in the config. */
  var delayNow = CFG.NET.interpDelay, jtCache = CFG.NET.interpDelay, jtAt = 0, jtSorted = new Float32Array(SG);
  function jitterTarget() {
    if (sgSeen < 12) return CFG.NET.interpDelay;
    /* v2.0: this used to slice-and-sort 90 floats EVERY FRAME (an allocation
       and a sort per frame, 60 times a second, forever). The p95 of a 3 s ring
       cannot change meaningfully in 16 ms; recompute every 250 ms into a
       preallocated buffer. */
    var t = performance.now();
    if (t - jtAt < 250) return jtCache;
    jtAt = t;
    var a = jtSorted.subarray(0, sgSeen); a.set(snapGaps.subarray(0, sgSeen)); a.sort();
    var p95 = a[Math.min(a.length - 1, (a.length * 0.95) | 0)];
    /* One whole missing tick plus the worst observed gap's excess, plus skin.
       "p95 gap" already contains the nominal 66.7 ms, so the target is that
       gap survived once more, not stacked twice. */
    jtCache = Math.max(CFG.NET.interpDelay,
      Math.min(CFG.NET.interpMax || 320, p95 + TICK_MS * 0.8 + 12));
    return jtCache;
  }
  function stepDelay(dt) {
    var want = jitterTarget();
    var up = (CFG.NET.interpUp || 120) * dt, dn = (CFG.NET.interpDown || 18) * dt;
    if (want > delayNow) delayNow = Math.min(want, delayNow + up);
    else delayNow = Math.max(want, delayNow - dn);
    if (delayNow < CFG.NET.interpDelay) delayNow = CFG.NET.interpDelay;
    return delayNow;
  }
  /* What the dev HUD reads. `worstStale` is the number that matters: how far
     behind the newest sample of the most out-of-date remote is. A frozen body
     IS a large worstStale, so this turns an invisible bug into a number. */
  function netDiag() {
    var t = performance.now();
    var gaps = null;
    if (sgSeen > 8) {
      var a = Array.prototype.slice.call(snapGaps, 0, sgSeen).sort(function (x, y) { return x - y; });
      gaps = { p50: a[(a.length * 0.5) | 0], p90: a[(a.length * 0.9) | 0], max: a[a.length - 1] };
    }
    var worst = 0, worstName = '', n = 0;
    for (var id in remotes) {
      var r = remotes[id];
      if (!r || !r.buf || !r.buf.length) continue;
      n++;
      var age = t - r.buf[r.buf.length - 1].t;
      if (age > worst) { worst = age; worstName = r.name || id; }
    }
    return { gaps: gaps, sinceSnap: sgLast ? t - sgLast : 0,
             delay: Math.round(delayNow),                 // v11.0: the adaptive buffer, live
             worstStale: worst, worstName: worstName, remotes: n };
  }

  var visorOn = false;
  /* v15.0 (fix 2): the visor marks ENEMIES. A remote is an ally when it shares
     the local side; in a mode without sides nobody is, so everyone shows. The
     flag lives in CFG.GEAR.visor so the reading can be reversed in one word. */
  function visorShows(r) {
    if (!visorOn) return false;
    if (CFG.GEAR && CFG.GEAR.visor && CFG.GEAR.visor.showAllies) return true;
    return !(myTeam && r && r.team === myTeam);
  }
  var reconOn = false;   /* v2.3: this side has recon — enemies drawn on both maps until the match ends */
  function reconActive() { return reconOn; }
  /* v2.9.1: the L2 visor puts every enemy on the radar and the M map */
  var visor2On = false;
  function setVisor2(on) { visor2On = !!on; }
  function setVisor(on) {
    visorOn = !!on;
    for (var id in remotes) {
      var r = remotes[id];
      if (r && r.av && r.av.xray) r.av.xray.visible = visorShows(r);
    }
    if (UI.setVisorHud) UI.setVisorHud(visorOn);
  }
  function visorActive() { return visorOn; }

  /* v10.10: a player who joins or respawns while you are wearing a visor must
     be visible through walls immediately. setVisor() only walks the avatars
     that existed when it ran, so the flag is re-read here at build time.
     v15.0: side is unknown at build time (team arrives with the snapshot), so
     this starts it OFF and updateRemotes settles it per frame from r.team. */
  function applyVisorTo(av) { if (av && av.xray) av.xray.visible = false; }

  /* v15.0 (fix 5): a translucent slab the bearer holds in front of the body.
     Built lazily on the first shield, parented to the rig so it follows pose
     and yaw; one shared material for every remote (v10.9's rule). */
  var SHIELD_MAT = null;
  function setRemoteShield(r, on) {
    if (!r || !r.av) return;
    if (!r.shieldMesh) {
      if (!on) return;
      if (!SHIELD_MAT) SHIELD_MAT = new THREE.MeshLambertMaterial({ color: 0x3a5a7c, transparent: true, opacity: 0.72 });
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.05, 0.06), SHIELD_MAT);
      m.position.set(0.05, -0.05, 0.42);   // rig faces local +Z (see the v8.36 note in updateRemotes)
      var slit = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.02),
        new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.8 }));
      slit.position.set(0, 0.3, 0.04); m.add(slit);
      r.av.group.add(m);
      r.shieldMesh = m;
    }
    r.shieldMesh.visible = !!on;
  }

  function removeRemote(id) {
    var r = remotes[id];
    if (r) {
      if (r.shieldMesh) { r.av.group.remove(r.shieldMesh); r.shieldMesh.geometry.dispose(); r.shieldMesh = null; }
      scene.remove(r.av.group); Avatars.disposeAvatar(r.av); delete remotes[id];
    }
  }

  function bind(s) {
    s.on('connect', function () {
      var wasConnected = !!myIdV;
      myIdV = s.id;
      /* First connect is a normal join; a LATER one is a recovery. */
      if (wasConnected) attemptRejoin(s);
    });
    s.on('disconnect', function () {
      if (phase === 'playing') UI.toast('Connection lost \u2014 reconnecting\u2026', true);
    });

    /* The launch countdown fires in the LOBBY, so its handler must exist from
       the moment we connect. It used to live in bindGameplayEvents(), which
       only runs on matchStart — i.e. after the countdown has already finished.
       Every 5..1 tick was emitted by the server and dropped on the floor. */
    s.on('countdown', function (d) { UI.setCountdown(d.n); });

    /* v2.25: somebody in the room nudged somebody who has not readied — a bubble over that avatar, on every screen */
    s.on('nudge', function (d) { try { if (typeof UI !== 'undefined' && UI.nudge) UI.nudge(d, myIdV); } catch (eN) { } });
    s.on('lobby', function (d) {
      roster = d.players;
      roomCode = d.code;
      isHost = (d.hostId === myIdV);
      match.killTarget = d.settings.killTarget;
      match.minutes = d.settings.minutes;
      snapCache = {}; slotToId = {};   // v9.8: never carry slots across a match
      Minimap.clearMarks();            // v9.10: markers do not survive a match
      match.mode = d.settings.mode || 'ffa';
      match.enemyIntel = !!d.settings.enemyIntel;   // v12.0 (item 10): the map reads this gate
      var me = d.players.find(function (p) { return p.id === myIdV; });
      myTeam = me ? (me.team || null) : myTeam;
      d.players.forEach(function (p) {
        if (p.id === myIdV) return;
        var ex = remotes[p.id];
        if (ex && ex.color !== p.color) removeRemote(p.id); // team recolor -> rebuild avatar
        var r2 = ensureRemote(p);
        if (r2) {
          r2.team = p.team || null;
          if (p.shield !== undefined) { r2.shieldHp = p.shield | 0; setRemoteShield(r2, r2.shieldHp > 0); }   // v15.0
        }
      });
      for (var id in remotes) {
        if (!d.players.some(function (p) { return p.id === id; })) removeRemote(id);
      }
      UI.updateLobby(d, myIdV);
      UI.updateScoreboard(roster, myIdV, roomCode, remotesPing());
    });

    s.on('toast', function (d) { UI.toast(d.msg, !!(d && d.bad)); });   /* v2.19: `bad` is a warning (an operator's grenade coming in) */
    s.on('playerLeft', function (d) {
      removeRemote(d.id);
      /* v11.0 silent: a reconnect re-keys the seat, and the retirement of the
         old id must not toast "disconnected" under the "reconnected" it rode
         in with. */
      if (!d.silent) UI.toast(d.name + ' disconnected');
    });
    /* ===== v11.0 - TRANSPORT RECOVERY (see server.js io options) =====
       The server restored our OLD socket id and seat; nothing needs re-keying
       on either side. What the client must do is stop treating the world as
       lost: refresh the local mirrors the gap starved and, if we are dead
       because the disconnect handler killed us, get back on the respawn
       clock. Everything else — roster, positions, scores — arrives in the
       keyframe the server forced. */
    s.on('recovered', function (d) {
      UI.toast('Reconnected');
      absorbMatchClock(d);             // v15.0 (fix 7): the clock rides every reconnect door
      if (d && d.zone !== undefined && typeof Zone !== 'undefined') Zone.set(d.zone);   /* v1.0j */
      if (d && d.heli !== undefined && typeof Heli !== 'undefined') Heli.set(d.heli);   /* v1.0l */
      if (d && typeof d.mines === 'number' && Weapons.setMines) Weapons.setMines(d.mines);
      if (d && typeof d.emps === 'number' && Weapons.setEmps) Weapons.setEmps(d.emps);
      if (d && d.state === 'playing' && phase === 'playing' &&
          typeof Game !== 'undefined' && Game.onRecovered) Game.onRecovered(d);
    });

    s.on('matchStart', function (d) {

      reconOn = false;   /* v2.3: recon is per match */
      if (typeof Zone !== 'undefined') Zone.set(d && d.zone ? d.zone : null);   /* v1.0j: the circle schedule, or none */
      if (typeof Heli !== 'undefined') Heli.set(d && d.heli ? d.heli : null);   /* v1.0l */
      phase = 'playing';
      match.killTarget = d.settings.killTarget;
      match.minutes = d.settings.minutes;
      snapCache = {}; slotToId = {};   // v9.8: never carry slots across a match
      Minimap.clearMarks();            // v9.10: markers do not survive a match
      match.mode = d.settings.mode || 'ffa';
      match.enemyIntel = !!d.settings.enemyIntel;   // v12.0 (item 10): the map reads this gate
      match.startedAt = d.startedAt;
      match.serverOffset = d.serverNow - Date.now();
      roster = d.players;
      var me = d.players.find(function (p) { return p.id === myIdV; });
      myTeam = me ? (me.team || null) : null;
      teamKills = {};                  // v8.34
      Game.onMatchStart(d);
    });

    /* ===== v9.8 DELTA SNAPSHOTS =====
       The packet is now `{ e: [[slot, flags, ...changed], ...], k?, tk?, dr? }`
       and the decode lives in SnapCodec so the server, this file and test.js
       cannot drift apart. See that file's header for the format and for why
       nothing was culled to get the saving.

       Two invariants this handler depends on:
         - every LIVE entity appears in every packet, so a slot that is absent
           has genuinely left and its avatar must be removed;
         - a keyframe (`k`) carries every field of every entity including the
           slot->id mapping, and one is sent on join, so a client that arrives
           mid-match is never decoding against an empty cache. */
    s.on('snap', function (d) {
      var tLocal = performance.now();
      noteSnapArrival(tLocal);          // v10.17: measured, not assumed
      /* v11.0: the time written into the buffer is the tick's, not the
         modem's. See sampleTimeFor above. */
      var tSample = sampleTimeFor(d.n, tLocal, d.t);   /* v2.0: the server's clock (d.t) when it is there */
      if (d.tk !== undefined) teamKills = d.tk || {};
      Pickups.droneSync(d.dr);          // undefined when none are airborne
      if (d.vh && window.Vehicles) Vehicles.sync(d.vh);   /* v2.13: vehicle poses and health */
      /* v12.0 (item 10): approximate enemy blobs. Present only when the host
         toggle is ON and the server hit its 2 s cadence; the timestamp lets
         the map fade a stale feed instead of freezing a lie in place. */
      if (d.it !== undefined) { intel = d.it || []; intelAt = performance.now(); }
      if (!d.e) return;

      var seen = {};
      for (var n = 0; n < d.e.length; n++) {
        var raw = SnapCodec.decodeEntity(d.e[n], snapCache);
        seen[raw.slot] = 1;
        if (!raw.id) continue;                       // no identity yet, wait for a keyframe
        slotToId[raw.slot] = raw.id;
        var st = SnapCodec.toPlayerState(raw);
        var id = raw.id;
        if (id === myIdV) { UI.setVitals(st.hp, st.lv, st.du); continue; }
        var r = remotes[id];
        if (!r) {
          var known = roster.find(function (p) { return p.id === id; });
          r = ensureRemote(known || { id: id, name: '???', color: '#888' });
          if (!r) continue;
        }
        /* ===== v9.13 — A TELEPORT MUST NOT BE INTERPOLATED =====
           Reported as players "achanak se ek jagah se dusre jagah aa ja rahe
           hai" — jumping from one place to another — with shots not registering
           and then the bot dying all at once.

           Measured over a 20 s Overrun match: packet timing was perfect (66 ms
           median, zero gaps over 150 ms) but the stream carried 44 position
           jumps of up to 158 m. Forty-one were respawns and three had no cause
           at all.

           The interpolator was doing exactly what it was built to do with them:
           LERPING. A respawned bot slid smoothly across the whole map over the
           next 67 ms, and for that whole slide the avatar you can see is
           nowhere near where the server says it is — so your shots are refused
           by the 4 m plausibility check, and then land the instant it settles.
           That is precisely the "shoot kar rahe lekin bot ko kuch nhi ho raha,
           aur achanak se marr ja raha" symptom.

           A body cannot cross more than about 0.45 m in one tick at sprint. Two
           and a half metres is impossible by any means the game has, so it is a
           teleport, and a teleport is SNAPPED. The buffer is dropped rather
           than extended, which is what the existing `spawn` handler already
           does for the respawns it knows about — this covers the ones nothing
           announces. */
        var prevBuf = r.buf.length ? r.buf[r.buf.length - 1] : null;
        if (prevBuf) {
          var jx = st.p[0] - prevBuf.p[0], jy = st.p[1] - prevBuf.p[1], jz = st.p[2] - prevBuf.p[2];
          if (jx * jx + jy * jy + jz * jz > 6.25) {          // 2.5 m
            r.buf.length = 0;
            r.renderPos.set(st.p[0], st.p[1], st.p[2]);
            if (r.lastRP) r.lastRP.copy(r.renderPos);
            if (r.smooth) r.smooth.copy(r.renderPos);        // v11.0: never glide a teleport
            r.smoothRy = st.ry;
          }
        }
        r.buf.push({ t: tSample, p: st.p, ry: st.ry, rx: st.rx, cr: st.cr, mv: st.mv, ln: st.ln, rl: st.rl, hl: st.hl, lv: st.lv });
        Avatars.setRemoteGun(r, st.wp); // replicate equipped weapon (switches, pickups, late sync)
        if (r.buf.length > 40) r.buf.shift();
        if (st.hp < r.hp) r.lastDamagedAt = tLocal;
        r.hp = st.hp;
        r.team = st.tm || null;
        if (r.alive && !st.al) r.deadAt = performance.now();
        r.alive = !!st.al;
      }
      /* Absence means gone. Without this a player who disconnects mid-match
         leaves an avatar standing wherever they were last seen. */
      for (var sl in snapCache) {
        if (seen[sl]) continue;
        var goneId = slotToId[sl];
        delete snapCache[sl]; delete slotToId[sl];
        if (goneId && remotes[goneId]) removeRemote(goneId);
      }
    });

    s.on('vitals', function (d) {
      UI.setVitals(d.hp, d.lv, d.du);
      if (d.sh !== undefined && UI.setShield) UI.setShield(d.sh, (d.shl === 2 ? CFG.GEAR.shield2 : CFG.GEAR.shield).hp);
      if (d.shl !== undefined && PlayerCtl.setShieldLevel) PlayerCtl.setShieldLevel(d.sh > 0 ? d.shl : 0);   /* v2.9: the shield slows its carrier */
      if (d.hl !== undefined && UI.setHelmet) UI.setHelmet(d.hl, d.hs);   /* v2.9 */
    });
    /* v10.10 NUKE — killhouse killstreak. The client is told it HAS one; it
       never decides that for itself. See server/lib/nuke.js. */
    /* ===== v15.0 - SHIELD STATE (fix 5) =====
       Server-owned hp, broadcast on every change (pickup, hit, break, death).
       Not in the snapshot codec — the wire format stays untouched — because it
       changes on events, not every tick. For a remote it drives a translucent
       slab on the avatar so everyone can read WHY he is not dying. */
    s.on('shield', function (d) {
      if (!d) return;
      if (d.id === myIdV) {
        if (UI.setShield) UI.setShield(d.hp, d.max || CFG.GEAR.shield.hp);
        if (d.broke) UI.toast(d.sniper ? 'Shield SHATTERED by a sniper round' : 'Shield destroyed', true);
        return;
      }
      var r = remotes[d.id];
      if (!r) return;
      r.shieldHp = d.hp | 0;
      setRemoteShield(r, r.shieldHp > 0);
    });
    /* ===== v15.0 - EMP BLAST (fix 1) ===== the server lists the mines it fried */
    s.on('empBlast', function (d) {
      if (!d) return;
      (d.mines || []).forEach(function (m) { Pickups.mineBoom(m.id); });
      FX.empBlast(d);
      if (AudioSys.empPulse) AudioSys.empPulse(new THREE.Vector3(d.x, d.y, d.z));
    });
    /* v2.0: the air strike, the rocket ladder and the nuke are gone — no handlers. */
    s.on('fireZone', function (d) {
      if (!d) return;
      FX.fireZone(d);
      if (AudioSys.fireCrackle) AudioSys.fireCrackle(new THREE.Vector3(d.p[0], d.p[1], d.p[2]), d.dur || 10);
      try { if (d.mark && window.Marks) Marks.add(d.mark); } catch (e) { /* v2.19: a burn mark is never worth a broken fire */ }
      if (d.k === 'molotov') return;                 /* v2.19: a molotov's fire is seen and heard; only the 20 m zone is announced */
      if (d.by === myIdV) UI.toast('Fire zone \u00b7 ' + (d.r | 0) + ' m for ' + (d.dur | 0) + ' s');
      else UI.toast('FIRE \u2014 ' + (d.r | 0) + ' m burning', true);
    });
    s.on('fireZoneEnd', function (d) { if (d) FX.fireZoneEnd(d.id); });
    s.on('bombPlanted', function (d) {
      if (!d) return;
      Pickups.bombPlanted(d);
      if (d.by !== myIdV) UI.toast('C4 PLANTED nearby \u2014 ' + (d.fuse || 5) + ' s', true);
      if (AudioSys.empPulse) AudioSys.empPulse(new THREE.Vector3(d.p[0], d.p[1], d.p[2]));
    });
    s.on('bombBoom', function (d) {
      if (!d) return;
      Pickups.bombBoom(d.id);
      var p = new THREE.Vector3(d.p[0], d.p[1], d.p[2]);
      FX.explosion(p, 8);
      AudioSys.explosion(p, true);
      FX.shake(Math.max(0.2, 0.9 - p.distanceTo(PlayerCtl.pos) * 0.02));
    });
    s.on('zoneNotice', function (d) { if (typeof Zone !== 'undefined') Zone.notice(d); });   /* v1.0j */
    /* ===== v1.0l - THE HELICOPTER ===== state, health, notices, the crash */
    s.on('heliState', function (d) { if (typeof Heli !== 'undefined') Heli.set(d); });
    s.on('heliHp', function (d) { if (typeof Heli !== 'undefined') Heli.hpUpdate(d); });
    s.on('heliFuel', function (d) { if (typeof Heli !== 'undefined' && Heli.onFuel) Heli.onFuel(d); });   /* v2.0: the low-fuel siren */
    s.on('heliNotice', function (d) {
      /* v1.0u: no popup for anyone else's boarding — the sign at the pad and the
         HUD carry the count; only the lift-off timer state is taken */
      if (d && d.kind === 'boarding' && typeof Heli !== 'undefined' && Heli.state && Heli.state()) Heli.state().liftIn = d.in;
    });
    s.on('heliSeat', function (d) { if (typeof Heli !== 'undefined') Heli.onSeat(d); });   /* v1.0m: the server seats us */
    s.on('heliBoom', function (d) {
      if (!d) return;
      var p = new THREE.Vector3(d.x, d.y, d.z);
      FX.explosion(p, 10); AudioSys.explosion(p, true);
      UI.announce((d.byName || 'Someone') + ' SHOT DOWN THE HELICOPTER');
      if (d.by === myIdV) UI.toast('Helicopter down \u00b7 ' + (d.n | 0) + ' eliminated');
    });
    s.on('pickup', function (d) { Pickups.onCollected(d, d.by === myIdV); });
    s.on('pickupSpawn', function (d) { Pickups.onSpawn(d.id); });
    s.on('grant', function (d) { Weapons.applyGrant(d); });
    /* v2.9: removed from the staging area by the host. Leave cleanly — the
       saved session is cleared so the client does not try to rejoin. */
    s.on('kicked', function (d) {
      leaveRoom();
      UI.showScreen('screen-main');
      try { if (window.Showcase) window.Showcase.start(); } catch (e) { }
      UI.toast('Removed from the room by ' + ((d && d.by) || 'the host'), true);
    });
    s.on('airdrop', function (d) {
      Pickups.airdrop(d.x, d.z, d.landAt);
      UI.toast('SUPPLY DROP INBOUND');
    });
    s.on('lootAdd', function (d) { Pickups.onAdd(d.items); });

    s.on('spawn', function (d) {
      if (d.id === myIdV) {
        Game.onLocalSpawn(d.pos, d.ry, d.prot);
        /* ===== v11.0 - THE REFILL FINALLY REACHES THE HUD =====
           Rahul: "mines are only 5 in the game per player, once those are
           utilised there is no option to get another 5."

           The SERVER has refilled p.mines on every respawn since v10.15, and
           since v10.22 this very message has CARRIED the refilled count — and
           this handler dropped it on the floor. The client mirror (mineCount,
           system.js) kept whatever was left at death, so placing a mine was
           refused client-side before the request was ever sent. The server was
           right the whole time; nobody told the HUD. Grenades/smoke/flash/
           molotov were never broken — resetLoadout() refills them in
           onLocalSpawn — the mine mirror was the one expendable with a second
           copy and it was the one that stuck. */
        if (typeof d.mines === 'number' && Weapons.setMines) Weapons.setMines(d.mines);
        if (d.visor !== undefined) setVisor(!!d.visor);
      }
      else {
        var r = remotes[d.id];
        if (r) {
          r.buf = []; r.alive = true;
          r.shieldHp = 0; setRemoteShield(r, false);   // v15.0: the shield is per life
          r.renderPos.set(d.pos[0], d.pos[1], d.pos[2]);
          /* v11.0: a spawn is a genuine snap — never glide into it. */
          if (r.smooth) r.smooth.copy(r.renderPos); else r.smooth = new THREE.Vector3().copy(r.renderPos);
          r.smoothRy = d.ry || 0;
          if (r.lastRP) r.lastRP.copy(r.renderPos);
        }
      }
    });

    s.on('damaged', function (d) {
      UI.setVitals(d.hp, d.lv, d.du);
      if (d.sh !== undefined && UI.setShield) UI.setShield(d.sh, (PlayerCtl.shieldLevel && PlayerCtl.shieldLevel() === 2 ? CFG.GEAR.shield2 : CFG.GEAR.shield).hp);   // v15.0 (fix 5)
      if (d.sh !== undefined && d.sh <= 0 && PlayerCtl.setShieldLevel) PlayerCtl.setShieldLevel(0);   /* v2.9: a broken shield no longer slows */
      if (d.hl !== undefined && UI.setHelmet) UI.setHelmet(d.hl, d.hs);   /* v2.9 */
      if (d.helmStop) UI.toast('HELMET STOPPED A SNIPER ROUND' + (d.hs > 0 ? ' \u00b7 ' + d.hs + ' left' : ' \u00b7 helmet broken'));
      FX.damageFlash(d.zone ? (d.dmg >= 25 ? 0.4 : 0.18) : d.dmg === 0 ? 0.12 : 0.3);   // a shield hit stings less; the zone bleeds (v2.4: Urban Small Zone's 50% hit flashes hard)
      if (d.zone && AudioSys.zoneTick) AudioSys.zoneTick();          /* v1.0k: the heartbeat */
      FX.shake(0.12);
      if (d.fromPos) {
        var dx = d.fromPos[0] - PlayerCtl.pos.x, dz = d.fromPos[2] - PlayerCtl.pos.z;
        var worldAng = Math.atan2(dx, -dz);
        FX.damageDirection(worldAng - PlayerCtl.yaw);
      }
    });

    var killTimes = [];
    s.on('hitConfirm', function (d) {
      FX.hitmarker(d.kill);
      var vr = remotes[d.v];
      if (vr) FX.damageNumber(vr.renderPos.clone().add(new THREE.Vector3(0, 0.55, 0)), d.dmg, d.headshot, d.kill);
      if (d.kill) {
        var nw = performance.now();
        killTimes.push(nw);
        killTimes = killTimes.filter(function (kt) { return nw - kt < 4200; });
        if (killTimes.length >= 2) {
          var names = ['DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'MEGA KILL'];
          UI.announce(names[Math.min(names.length - 1, killTimes.length - 2)]);
          AudioSys.stinger(killTimes.length > 2);
        }
      }
    });

    s.on('death', function (d) {
      try { if (d.blood && window.Blood) Blood.add(d.blood); } catch (e) { /* v2.16: a stain is never worth a broken kill feed */ }
      UI.addFeed(d, myIdV);
      if (d.killerId === myIdV && !d.self) {
        var SPREE = { 3: 'KILLING SPREE', 5: 'RAMPAGE', 7: 'UNSTOPPABLE', 10: 'GODLIKE' };
        if (SPREE[d.killerStreak]) { UI.announce(SPREE[d.killerStreak]); AudioSys.stinger(d.killerStreak >= 7); }
      }
      if (d.assistIds && d.assistIds.indexOf(myIdV) !== -1) UI.announce('+ ASSIST', true);
      if (d.victimId === myIdV) {
        killTimes = [];
        /* v10.10: both streak rewards die with you. The server clears its own
           copy of each (spawnPlayer for the visor, nuke.js clearArmed for the
           nuke) — these two calls are the client catching up immediately
           rather than waiting for the next vitals, so the through-wall view
           does not linger for a second after you are dead. */
        setVisor(false);
        AudioSys.death(); Game.onLocalDeath(d);
      }
      else {
        var r = remotes[d.victimId];
        if (r) { if (r.alive) r.deadAt = performance.now(); r.alive = false; FX.bloodPuff(r.renderPos.clone().add(new THREE.Vector3(0, 0.4, 0))); }
      }
    });

    s.on('matchEnd', function (d) {
      phase = 'ended';
      roster = d.players;
      Game.onMatchEnd(d, myIdV, isHost);
    });

    s.on('backToLobby', function () {
      if (typeof Zone !== 'undefined') Zone.dispose();   /* v1.0j */
      if (typeof Heli !== 'undefined' && Heli.clear) Heli.clear();   /* v1.0n */
      phase = 'lobby';
      Game.onBackToLobby();
    });

    s.on('disconnect', function () {
      if (phase !== 'menu') UI.toast('Lost connection to server', true);
    });

    setInterval(function () {
      if (!s.connected) return;
      var t0 = Date.now();
      s.emit('pingCheck', t0, function () { ping = Date.now() - t0; });
    }, 2000);
  }

  function remotesPing() { return ping; }

  // ---------- outgoing ----------
  function createRoom(name, settings, cb) {
    connect();
    var send = function () { socket.emit('createRoom', { name: name, settings: settings }, wrapCb(cb)); };
    socket.connected ? send() : socket.once('connect', send);
  }
  function joinRoom(name, code, cb, fresh) {
    connect();
    var send = function () { socket.emit('joinRoom', { name: name, code: code, fresh: !!fresh }, wrapCb(cb)); };
    socket.connected ? send() : socket.once('connect', send);
  }
  /* v11.0: the confirmed half of the reclaim offer. Same wrapCb as join, so a
     successful reclaim saves the session token and sets the phase exactly the
     way a join does — one contract, two doors in. */
  function reclaimSeat(name, code, cb) {
    connect();
    var send = function () { socket.emit('reclaimSeat', { name: name, code: code }, wrapCb(cb)); };
    socket.connected ? send() : socket.once('connect', send);
  }
  function wrapCb(cb) {
    return function (res) {
      if (res && res.ok) {
        phase = (res.inProgress || res.state === 'playing') ? 'playing' : 'lobby';
        roomCode = res.code;
        if (res.token) saveSession(res.code, res.token);   // v9.11
        if (res.id) myIdV = res.id;
        absorbMatchClock(res);           // v15.0 (fix 7): reclaimSeat answers carry startedAt/serverNow
      }
      cb(res);
    };
  }

  /* ===== v9.11 AUTOMATIC RECONNECT =====
     socket.io reconnects the TRANSPORT by itself, but the new socket has a new
     id and the server has no idea it is the same person — which is why a blip
     used to cost the match. On every reconnect we offer the stored token; the
     server either restores the seat or says it is gone, and either way the
     player finds out instead of staring at a frozen world.

     It fires on transport reconnect rather than on a button, because the moment
     that matters is the one where the player did not do anything. */
  function attemptRejoin(s) {
    var sess = loadSession();
    if (!sess) return;
    s.emit('rejoin', { code: sess.code, token: sess.token }, function (res) {
      if (res && res.ok) {
        myIdV = res.id; roomCode = res.code;
        phase = res.state === 'playing' ? 'playing' : 'lobby';
        saveSession(res.code, res.token);
        absorbMatchClock(res);             // v15.0 (fix 7): startedAt + serverOffset, or the HUD reads 0:00
        if (res.zone !== undefined && typeof Zone !== 'undefined') Zone.set(res.zone);   /* v1.0j */
        if (res.heli !== undefined && typeof Heli !== 'undefined') Heli.set(res.heli);   /* v1.0l */
        snapCache = {}; slotToId = {};     // the old wire slots died with the old id
        if (res.pickups) Pickups.init(res.pickups);
        if (typeof res.mines === 'number' && Weapons.setMines) Weapons.setMines(res.mines);
        if (typeof res.emps === 'number' && Weapons.setEmps) Weapons.setEmps(res.emps);      // v15.0
        if (typeof res.c4 === 'number' && Weapons.setC4) Weapons.setC4(res.c4);                 // v1.0b
        UI.toast('Reconnected' + (res.team ? ' \u00b7 TEAM ' + (UI.teamName ? UI.teamName(res.team) : res.team).toUpperCase() : ''));
        if (typeof Game !== 'undefined' && Game.onRejoin) Game.onRejoin(res);
      } else {
        clearSession();
        UI.toast((res && res.error) || 'Could not rejoin', true);
      }
    });
  }
  function leaveRoom() {
    if (socket) socket.disconnect();
    socket = null;
    phase = 'menu'; roomCode = ''; isHost = false;
    clearSession();          // v9.11: leaving is deliberate; do not auto-rejoin
    for (var id in remotes) removeRemote(id);
    roster = [];
  }

  var lastStateSent = 0;
  function sendState() {
    if (!socket || !socket.connected || phase !== 'playing' || !PlayerCtl.alive) return;
    var t = performance.now();
    if (t - lastStateSent < 1000 / CFG.NET.clientRate) return;
    lastStateSent = t;
    socket.emit('st', {
      p: [PlayerCtl.pos.x, PlayerCtl.pos.y, PlayerCtl.pos.z],
      ry: PlayerCtl.yaw, rx: PlayerCtl.pitch,
      cr: PlayerCtl.prone ? 2 : (PlayerCtl.crouch ? 1 : 0),
      mv: PlayerCtl.moveState,
      ln: PlayerCtl.lean,
      wp: Math.max(0, CFG.WEAPON_ORDER.indexOf(Weapons.currentName())),
      /* One flag, 15 times a second, so remote players visibly reload. It is
         the only thing on the animation list that costs bandwidth — strafe,
         turn and stride are all DERIVED client-side from interpolated position
         and yaw, which costs nothing. */
      rl: Weapons.isReloading() ? 1 : 0,
      ping: ping
    });
  }
  function sendShoot(d) { if (socket) socket.emit('shoot', d); }
  /* v10.6: ask the server to collect whatever is underfoot. Carries no item id
     and no position, so it cannot be used to claim loot from across the map -
     the server owns the decision exactly as it did when this ran automatically. */
  function pickup() { if (socket) socket.emit('pickup'); }
  function sendHit(d) { if (socket) socket.emit('hit', d); }
  function sendProj(d) { if (socket) socket.emit('proj', d); }
  function sendThrow(d) { if (socket) socket.emit('throw', d); }
  function requestRespawn() { if (socket) socket.emit('respawn'); }
  function updateSettings(s) { if (socket) socket.emit('updateSettings', s); }
  function startMatch() { if (socket) socket.emit('startMatch'); }
  function returnLobby() { if (socket) socket.emit('returnLobby'); }

  // Remote fire/projectile events → local visuals
  function bindGameplayEvents() {
    socket.on('shoot', function (d) {
      var o = new THREE.Vector3(d.o[0], d.o[1], d.o[2]);
      AudioSys.shot(d.w, o, { supp: !!d.sup });
      var r = remotes[d.id];
      var WD = CFG.WEAPONS[d.w], dir = null;
      if (r) { var cp = Math.cos(r.rx); dir = new THREE.Vector3(Math.sin(r.ry) * cp, Math.sin(r.rx), -Math.cos(r.ry) * cp).normalize(); }
      /* v2.22: somebody else's flamethrower is a jet of fire from their nozzle, the way they are looking, as far as it gets */
      if (WD && WD.flame) {
        if (r && dir && FX.flameJet) { r.lastShotAt = performance.now(); var fw = World.rayHit(o, dir, WD.range); FX.flameJet('r:' + d.id, o, dir, WD.range, fw ? o.distanceTo(fw.point) : WD.range, false); }
        return;
      }
      if (!d.sup) FX.muzzle(o, false, d.w, dir);   /* v2.22: that gun's flash */
      if (r) {
        // suppressed fire pings the minimap for ~1.2 s instead of 3.5 s
        r.lastShotAt = performance.now() - (d.sup ? (CFG.NET.detectMs - CFG.ATTACH.supp.detectMs) : 0);
        var wh = World.rayHit(o, dir, 140);
        FX.tracer(o, wh ? wh.point : o.clone().addScaledVector(dir, 100), null, d.w);   /* v2.22: a round that travels */
        if (wh) FX.impact(wh.point, dir.clone().negate());
      }
    });
    /* v2.22: somebody is burning (the flamethrower). Flames go where they go, for as long as the server says. */
    socket.on('aflame', function (d) {
      if (!d || !d.id || !FX.aflame) return;
      var sec = Math.max(0.4, Math.min(4, (d.ms || 1500) / 1000));
      if (d.id === myIdV) { FX.aflame(function () { return PlayerCtl.alive ? { x: PlayerCtl.pos.x, y: PlayerCtl.pos.y - (PlayerCtl.halfY || 0.9), z: PlayerCtl.pos.z } : null; }, sec, d.id, true); return; }
      var rr = remotes[d.id]; if (!rr) return;
      FX.aflame(function () { var c = rr.renderPos; return c ? { x: c.x, y: c.y - 0.9, z: c.z } : null; }, sec, d.id);
    });
    /* v8.35: the server relays these fields verbatim, so a malformed or
       hostile packet used to reach THREE.Vector3 unchecked — `d.o[0]` on a
       missing array throws, and an unknown `d.type` reaches
       `CFG.THROWS[type].fuse` and throws there. Neither killed the game (the
       v8.31 per-subsystem guards contain it) but both would spam the error
       toast and drop the effect for everyone. Validate at the boundary. */
    function vec3(a) {
      return (a && a.length === 3 && isFinite(a[0]) && isFinite(a[1]) && isFinite(a[2]))
        ? new THREE.Vector3(a[0], a[1], a[2]) : null;
    }
    socket.on('proj', function (d) {
      if (!d) return;
      var o = vec3(d.o), v = vec3(d.v);
      if (!o || !v) return;
      Weapons.spawnRocket(o, v, false);
      AudioSys.shot('rocket', o.clone());
    });
    socket.on('throw', function (d) {
      if (!d || !CFG.THROWS[d.type]) return;          // unknown type = ignore, not crash
      var o = vec3(d.o), v = vec3(d.v);
      if (!o || !v) return;
      Weapons.spawnGrenade(d.type, o, v, false, (typeof d.f === 'number') ? d.f : undefined);
    });
    /* v9.4 STRIKE DRONE. Position comes from the snapshot, not from these —
       these are the discrete events: launched, destroyed, and the warning to
       the player being hunted. */
    socket.on('droneLaunch', function (d) {
      var hunterK = d && d.k === 'hunter';   /* v2.7 */
      UI.toast(d.owner === myIdV ? (hunterK ? 'Hunter away \u00b7 hunting' : 'Drone away \u00b7 acquiring') : (hunterK ? 'Hunter drone in the air' : 'Drone in the air'));
    });
    socket.on('droneBoom', function (d) { Pickups.droneBoom(d); });
    /* v2.13: who sits where, and a vehicle's end */
    socket.on('vehSeat', function (d) { if (window.Vehicles) Vehicles.onSeat(d); });
    socket.on('vehBoom', function (d) { if (window.Vehicles) Vehicles.onBoom(d); });
    socket.on('havoc', function (d) { if (window.Vehicles && Vehicles.onHavoc) Vehicles.onHavoc(d); });   /* v2.20: Bot Ops — a vehicle on fire, a vehicle gone */
    socket.on('vehHorn', function (d) { if (window.Vehicles) Vehicles.onHorn(d); });
    socket.on('droneHit', function (d) { UI.droneHealth && UI.droneHealth(d.id, d.hp); });
    socket.on('droneKilled', function () { UI.toast('Drone destroyed'); });
    /* THE WARNING IS THE WEAPON'S FAIRNESS. Without it a drone is an unblockable
       kill from a direction nobody looks. With it, dying to one is a decision
       the victim lost rather than a dice roll they never saw. */
    socket.on('droneWarn', function (d) { UI.droneWarn && UI.droneWarn(d.d); });
    /* ===== v2.3: the hunter fires; the recon flare goes up, bursts, reveals ===== */
    socket.on('droneFire', function (d) {
      if (!d || !d.from || !d.to) return;
      var a = new THREE.Vector3(d.from[0], d.from[1], d.from[2]), b = new THREE.Vector3(d.to[0], d.to[1], d.to[2]);
      FX.tracer(a, b, 0xff7a4a);
      if (d.hit) FX.bloodPuff && FX.bloodPuff(b); else FX.impact && FX.impact(b, new THREE.Vector3(0, 1, 0), null);
      AudioSys.shot('ump9', a, { vol: 0.35 });
    });
    socket.on('reconLaunch', function (d) { if (d && d.p) FX.reconFlare && FX.reconFlare(new THREE.Vector3(d.p[0], d.p[1], d.p[2]), d.top || 45, d.fuseSec || 3); });
    socket.on('reconBoom', function (d) {
      if (!d || !d.p) return;
      var at = new THREE.Vector3(d.p[0], d.p[1], d.p[2]);
      FX.reconBurst && FX.reconBurst(at);
      AudioSys.explosion && AudioSys.explosion(at, 0.35);
    });
    socket.on('reconReveal', function (d) {
      reconOn = true;
      UI.toast('RECON \u00b7 every enemy is on your map for the rest of the match');
    });
    /* v9.10: a team-mate's map marker. Relayed by the server to that side only,
       so this can be trusted to be from an ally. */
    /* v14.0 BOT MODE: wave changes are worth the centre of the screen. */
    socket.on('wave', function (d) { if (d) UI.waveBanner(d); });

    socket.on('mark', function (d) {
      if (!d) return;
      /* v13.0 (item 7): a removal is the same channel with a different verb —
         the server already vouched for the id, so deletion is unconditional. */
      if (d.remove) { Minimap.removeMark && Minimap.removeMark(d.id); return; }
      Minimap.addMark(d);
      var mine = d.id === myIdV || d.id === 'spot:' + myIdV;
      if (d.kind === 'enemy') {
        UI.toast((mine ? 'Enemy spotted' : (d.name || 'Squad') + ' spotted an enemy') +
                 (d.dist ? ' \u00b7 ' + d.dist + ' m' : ''), false);
        if (FX.teamPing) FX.teamPing({ x: d.x, z: d.z, hostile: true });
      } else if (!mine) {
        UI.toast((d.name || 'Squad') + ' marked a position');
      }
    });
    socket.on('spotMiss', function () { UI.toast('No enemy in view', true); });
    /* v10.13 OUTBREAK LISTENERS REMOVED IN v10.14 along with the mode.

       They are worth a note because of HOW they broke rather than what they
       did. They were written as `s.on('zomb', ...)` and pasted into
       bindGameplayEvents(), where the socket is named `socket`. `s` is the
       parameter of bind() — a real identifier, declared, in the same file,
       four hundred lines away and out of scope here.

       So it was a ReferenceError on the first gameplay bind. It aborted the
       rest of the chain, which is why the screen said "match start: s is not
       defined", then "the map could not be built", then "map failed to load":
       ONE undefined variable produced four unrelated-looking errors and every
       match on every map failed to start.

       verify-scope did not catch it and could not: it looks for identifiers a
       module never declares, and `s` IS declared in this module. Being in the
       wrong scope is invisible to it. tools/verify-bindings.js was added to
       execute bind() and bindGameplayEvents() against a stub socket, which is
       the only thing that would have caught this. */
    /* v9.11: a team-mate's ping. Relayed to this side only, so it can be
       trusted to be from an ally. */
    socket.on('ping', function (d) { FX.teamPing(d); });
    socket.on('minePlaced', function (d) { Pickups.mineAdd(d); });
    socket.on('mineBoom', function (d) {
      Pickups.mineBoom(d.id);
      var mp = new THREE.Vector3(d.x, d.y, d.z);
      /* v2.19: a mine is the biggest blast there is, it brings the ground up with it, and the ground stays broken */
      if (FX.mineBlast) FX.mineBlast(mp); else { FX.explosion(mp); FX.shake(0.6); }
      try { if (d.mark && window.Marks) Marks.add(d.mark); } catch (e) { /* a crack is never worth a broken blast */ }
      AudioSys.explosion(mp, true);
    });
  }

  // ---------- remote interpolation ----------
  var _camPos = new THREE.Vector3();
  function updateRemotes(dt, camera) {
    /* ===== v11.0 - THE INTERPOLATOR, REBUILT AT THE MECHANISM =====

       Rahul's four symptoms — render late, freeze, snap back to life,
       teleport — plus the heavy jitter, and what each actually was:

       JITTER had two sources. (1) Arrival-time stamping: network noise was
       transcribed into the buffer as motion — fixed at the source, see
       sampleTimeFor. (2) f clamped at 1.15: when a sample ran late the body
       was pushed 15% PAST its newest known position, then dragged BACK when
       the real sample landed. A permanent overshoot-and-retract at every late
       edge. f now clamps at 1.0 — hold, never invent — and the brief hold is
       hidden by the smoothing below and absorbed by the adaptive delay.

       FREEZE: v10.17 made snapshots volatile (correct), which means bursts of
       congestion now DROP packets, and a fixed 190 ms buffer only absorbs one.
       The delay now tracks measured jitter (stepDelay): a link that starts
       dropping gets a wider buffer within a second; a clean link drifts back
       to the 190 ms floor. verify-interp's 2.5-tick invariant is the FLOOR of
       this number, never violated.

       TELEPORT stays for genuine teleports (respawns, 2.5 m rule) — those are
       snapped by design. The recovery-teleport after a freeze shrinks to
       whatever the shortened freeze leaves, and the smoothing takes the single-
       frame edge off it without adding perceptible lag: a critically-damped
       ~40 ms follow, reset to identity on every genuine snap so a teleport is
       never smeared into a glide.

       The DRAIN below replaces v10.15's two half-loops with the canonical
       form: advance while the SECOND sample is already due. It terminates with
       buf[0] <= renderT < buf[1] whenever a bracketing pair exists, holds on
       the newest otherwise, and cannot wedge on a stale pair — the exact
       defect the v10.15 note documents — because nothing about it treats
       "two entries" as special. */
    var renderT = performance.now() - stepDelay(dt);
    /* The floor of that delay is CFG.NET.interpDelay — asserted by
       verify-interp against this file: delayNow is clamped in stepDelay and
       starts at the floor, so renderT can never sit closer to the present
       than the fixed delay used to put it. */
    if (camera) camera.getWorldPosition(_camPos);
    for (var id in remotes) {
      var r = remotes[id];
      var buf = r.buf;
      while (buf.length >= 2 && buf[1].t <= renderT) buf.shift();
      var vis = r.alive && phase === 'playing' && buf.length > 0;
      /* v10.15's three-part fix lived here; v11.0 supersedes it at the
         mechanism (see the block above): tick-time stamping removes the noise,
         the canonical drain cannot wedge, the adaptive delay absorbs volatile
         drops, and the SNAP catch-up below is retained as the last resort. The
         v10.15 diagnosis — a stale pair held forever, unshootable because the
         4 m plausibility check measures the REAL position — remains the correct
         description of what the freeze IS, and is why freezes must never be
         "ridden out" by extrapolation. */
      /* v8.23 THE BODY USED TO BE DELETED 50ms AFTER IT FINISHED FALLING.

         The collapse in poseAvatar runs to completion at deadT = 0.85s. This
         window was 900ms. So the corpse was hidden fifty milliseconds after
         landing — you saw a body drop and blink out, which is why Rahul kept
         reporting "it vanishes" even after v8.21 stopped it sinking through
         the floor. The animation was fine; nothing was left on screen to look
         at once it ended.

         Five seconds now: 0.85s to fall, roughly three and a half lying there
         with the name tag standing over it as a marker of who died and where,
         then a half-second fade out so it leaves rather than pops. */
      /* v8.25: back down from 5000ms. v8.23 held the body for five seconds so
         there was a marker of who died and where — Rahul's verdict after
         playing it is that a corpse lying in the middle of a first-to-5
         firefight reads as a live target you keep shooting at, and the kill
         should feel immediate. 1200ms is the fall (850ms) plus a short beat,
         then a 350ms fade so it leaves rather than pops. Raise CORPSE_MS if
         the marker turns out to be worth more than the clarity. */
      /* v8.26: 1200 -> 800ms at Rahul's request. The collapse in poseAvatar was
         compressed to 0.50s in the same change so the fall still completes
         before the fade starts — 0.50 down, 0.02 beat, 0.28 fade, gone at
         0.80. Setting CORPSE_MS to 0 makes a kill vanish instantly if that is
         ever wanted; the fall duration above would want raising back if so. */
      var CORPSE_MS = 800, FADE_MS = 280;
      var deadFor = (!r.alive && r.deadAt) ? (performance.now() - r.deadAt) : 1e9;
      var deadAnim = deadFor < CORPSE_MS;
      r.av.group.visible = vis || deadAnim;
      /* v2.16.2: a rider is the operator, SEATED (it was hidden and a box
         figure stood in). Only a tank's crew, behind armour, is not drawn. */
      var seatS = (r.alive && window.Vehicles && Vehicles.seatOf) ? Vehicles.seatOf(id, r.smoothRy) : null;
      if (seatS && seatS.sealed) { r.av.group.visible = false; seatS = null; }
      else if (seatS) r.av.group.visible = true;
      if (deadAnim && !vis) {
        var fade = deadFor > (CORPSE_MS - FADE_MS)
          ? Math.max(0, (CORPSE_MS - deadFor) / FADE_MS) : 1;
        if (r.av.tag) r.av.tag.material.opacity = fade;
        if (r.av.tag) r.av.tag.material.transparent = true;
      } else if (r.av.tag) {
        r.av.tag.material.opacity = 1;
      }
      if (!vis) continue;

      var a = buf[0], b = buf.length > 1 ? buf[1] : buf[0];

      /* Part 3: the catch-up. If the newest state we hold is more than SNAP_MS
         behind where we are rendering, the buffer has genuinely run dry —
         interpolating between two old samples would hold the body in the past
         indefinitely, which is the defect. Take the newest sample as truth and
         accept one frame of jump.

         SNAP_MS is 3 ticks. Below that the buffer is merely thin and the
         clamp below rides it out smoothly; above it, no amount of waiting
         produces a better answer than the freshest thing we have. */
      var SNAP_MS = (1000 / CFG.NET.snapRate) * 3;
      var newest = buf[buf.length - 1];
      var snapped = false;
      if (renderT - newest.t > SNAP_MS) {
        a = newest; b = newest;
        if (buf.length > 1) buf.splice(0, buf.length - 1);
        snapped = true;
      }

      var span = Math.max(1, b.t - a.t);
      /* v11.0: 1.15 -> 1.0. The 15% overshoot was a permanent
         overshoot-and-retract at every late sample edge — visible as jitter on
         a healthy link. Hold at the newest known truth; the adaptive delay is
         what buys the headroom, and the smoothing below hides the sub-frame
         hold. Extrapolation stays off the table (handoff 7c). */
      var f = Math.min(1, Math.max(0, (renderT - a.t) / span));
      r.renderPos.set(
        a.p[0] + (b.p[0] - a.p[0]) * f,
        a.p[1] + (b.p[1] - a.p[1]) * f,
        a.p[2] + (b.p[2] - a.p[2]) * f
      );
      /* v1.0u: a helicopter rider is drawn in their seat, not where the lagging snapshot has them */
      if (typeof Heli !== 'undefined' && Heli.seatFor) { var seatV = Heli.seatFor(id, seatTmp); if (seatV) r.renderPos.set(seatV.x, seatV.y + CFG.PLAYER.standH / 2, seatV.z); }
      var dry = b.ry - a.ry;
      if (dry > Math.PI) dry -= Math.PI * 2;
      if (dry < -Math.PI) dry += Math.PI * 2;
      r.ry = a.ry + dry * f;
      r.rx = a.rx + (b.rx - a.rx) * f;
      var stc = b.cr | 0;
      r.crouch = stc === 1;
      r.prone = stc === 2;
      r.mv = b.mv;
      r.ln = a.ln + (b.ln - a.ln) * f;

      /* ===== v11.0 - A ~40 ms CRITICALLY-DAMPED FOLLOW =====
         The 20 Hz client rate against the 15 Hz snapshot rate aliases: some
         ticks repeat a position, some skip one, so remote velocity pulses at
         the 5 Hz beat even on a perfect link. The follow integrates that out.
         It is NOT extrapolation — it only ever lags the interpolated truth by
         a frame or two — and it is reset to identity on every genuine snap
         (teleport rule above, spawn handler, and the dry-buffer catch-up here)
         so a jump is a jump, never a glide across the map. */
      if (!r.smooth) { r.smooth = new THREE.Vector3().copy(r.renderPos); r.smoothRy = r.ry; }
      if (snapped) { r.smooth.copy(r.renderPos); r.smoothRy = r.ry; }
      else {
        var k = 1 - Math.exp(-dt * 24);
        r.smooth.lerp(r.renderPos, k);
        var dsy = r.ry - r.smoothRy;
        if (dsy > Math.PI) dsy -= Math.PI * 2;
        if (dsy < -Math.PI) dsy += Math.PI * 2;
        r.smoothRy += dsy * k;
        /* If the follow ever falls more than half a body behind — a burst the
           reset paths did not classify — jump it. Smoothing must never become
           a second interpolator with its own lag. */
        if (r.smooth.distanceToSquared(r.renderPos) > 0.36) { r.smooth.copy(r.renderPos); r.smoothRy = r.ry; }
      }

      var g = r.av.group;
      g.position.copy(r.smooth);
      /* v8.36 EVERY REMOTE PLAYER WAS DRAWN FACING BACKWARDS.

         Rahul: "the player is looking forward but the other player sees his
         backward."

         Two conventions that were never reconciled. A three.js camera looks
         down its own LOCAL -Z, and game.js aims it with `camera.rotation.y =
         -yaw`. The avatar rig faces local +Z — the boot toe is offset +0.025 in
         Z and the rifle is carried at +0.36 Z. Handing the group the camera's
         formula therefore pointed the BODY the exact opposite way to the head
         it belonged to.

         Measured before the fix: the rendered body direction against the look
         direction gave a dot of -0.78 at 0, 90 and 180 degrees of yaw —
         consistently, wildly backwards.

         The PI reconciles the two conventions. Nothing else needs to move: the
         camera keeps its own formula, the minimap arrow reads PlayerCtl.yaw
         directly and never went through the rig, and prone lies along the
         body's own local axis so it rotates with the correction rather than
         against it. */
      g.rotation.y = -r.smoothRy + Math.PI;
      /* v8.15: guard at the source too. A NaN reaching baseY makes the avatar
         invisible and permanently stationary, and nothing downstream repairs
         it. Belt and braces with the isFinite check in poseAvatar. */
      if (isFinite(r.smooth.y)) r.av.baseY = r.smooth.y;

      /* v15.0 (fix 2): the through-wall marker follows the SIDE, settled here
         every frame because r.team arrives with the snapshot, after the avatar
         was built. One boolean write per visible remote — no allocation. */
      if (r.av.xray) {
        var xv = visorShows(r);
        if (r.av.xray.visible !== xv) r.av.xray.visible = xv;
      }
      /* Equipment visibility straight off the snapshot. setGear only touches
         .visible when a tier actually changes, so this is free per frame. */
      var hl = b.hl | 0, al = b.lv | 0;
      if (r.gearH !== hl || r.gearA !== al) {
        r.gearH = hl; r.gearA = al;
        Avatars.setGear(r.av, hl, al);
      }

      /* Movement DIRECTION is derived here, not networked: take the world-space
         step since last frame and rotate it into the avatar's own frame. That
         gives strafe and back-pedal for free at 0 bytes. v11.0: derived from
         the DRAWN (smoothed) position, so the stride matches what the eye sees
         rather than the pre-smooth target it used to shadow. */
      var dxw = r.smooth.x - r.lastRP.x, dzw = r.smooth.z - r.lastRP.z;
      var movedNow = Math.sqrt(dxw * dxw + dzw * dzw) +
        Math.abs(r.smooth.y - r.lastRP.y) * 0.25;
      var cs = Math.cos(r.smoothRy), sn = Math.sin(r.smoothRy);
      /* v2.14.1: into the BODY frame. The operator faces (sin ry, -cos ry) and is
         drawn with rotation.y = -ry + PI, so forward is dx*sin - dz*cos and the
         model's +x (its left) is -(dx*cos + dz*sin). This read `dx*sn + dz*cs` —
         a different compass — so "forward" came out as -cos(2*ry): backwards
         when facing north, a sidestep when facing north-east. */
      var lz = dxw * sn - dzw * cs, lx = -dxw * cs - dzw * sn;
      var mag = Math.sqrt(lx * lx + lz * lz) || 1;
      r.lastRP.copy(r.smooth);
      Avatars.poseAvatar(r.av, {
        moved: movedNow, mx: lx / mag, mz: lz / mag,
        run: r.mv === 2, crouch: r.crouch, prone: r.prone,
        dead: deadAnim, deadT: deadFor / 1000, rx: r.rx, ry: r.ry, lean: r.ln,
        reloading: !!b.rl,
        seat: seatS,
        dist: r.renderPos.distanceTo(_camPos), dt: dt
      });
      if (seatS) Vehicles.sit(g, seatS);   // on the seat, in the vehicle's frame — BEFORE the head is read below (seatOf's object is reused: nothing else may ask in between)

      /* v8.32 ONE SOURCE OF TRUTH FOR WHERE THE HEAD IS.

         The head box in weapons/system.js used to be derived from
         CFG.PLAYER.eyeHeight, a completely separate chain from the rig that
         actually draws the head. They disagreed by up to 0.32 m and bullets
         passed through visible heads. Caching the real world position here —
         right after the pose that produced it — means hit detection reads the
         head instead of predicting it, and prone works for free because a
         rotated body carries its head with it.

         The matrix update is forced because three.js would not otherwise
         refresh it until render, which would leave the cache a frame stale.
         It walks about thirty nodes per remote, which against a 98-draw-call
         map is not measurable. */
      if (r.av.headMesh) {
        r.av.group.updateMatrixWorld(true);
        if (!r.headPos) r.headPos = new THREE.Vector3();
        r.av.headMesh.getWorldPosition(r.headPos);
      }

      // floating health bar — smooth lerp; allies always, enemies only while recently hurt
      var ally = !!(myTeam && r.team === myTeam);
      r.dispHp += (r.hp - r.dispHp) * Math.min(1, dt * 9);
      /* v8.17: bar is ALWAYS up. Rahul: "name and health bar is not showing,
         only when getting a hit it shows a bar and then it hides again." */
      var showBar = true;
      r.av.hb.sprite.visible = true;
      /* v8.17: ENEMY TAGS ARE BACK, BUT OCCLUDED.

         v4.9 hid them entirely, and the reasoning in that commit was sound:
         the sprite is built with depthTest:false, so an enemy tag rendered
         THROUGH walls at unlimited range — a free wallhack.

         Hiding the tag was not the only way to close that. Turning depth
         testing back ON for enemies means a wall occludes their tag exactly
         like it occludes their body, so you can read a name you can actually
         see and nothing more. Allies keep depthTest:false so you can still
         track a teammate through cover, which is the tactical part.

         Enemy tags also fade out past 55 m, where the name is unreadable
         anyway and the only thing it would add is a spotting aid. */
      r.av.tag.material.depthTest = !ally;
      r.av.hb.sprite.material.depthTest = !ally;
      r.av.tag.visible = ally || r.renderPos.distanceTo(_camPos) < 55;
      if (showBar && Math.abs(r.dispHp - r.hbDrawn) > 0.6) { Avatars.drawHpBar(r, ally); r.hbDrawn = r.dispHp; }

      // footstep audio still keys off distance travelled, not the animation
      if (r.mv > 0 && movedNow > 0.001) {
        r.stepAcc += movedNow;
        var stride = r.mv === 2 ? 3.1 : 2.3;
        if (r.stepAcc > stride) {
          r.stepAcc = 0;
          AudioSys.step(r.renderPos, r.crouch, r.mv === 2);
        }
      }
    }
  }

  function eachRemote(fn) { for (var id in remotes) fn(id, remotes[id]); }

  return {
    init: init,
    connect: connect,
    createRoom: createRoom, joinRoom: joinRoom, reclaimSeat: reclaimSeat, leaveRoom: leaveRoom,
    updateSettings: updateSettings, startMatch: startMatch, returnLobby: returnLobby,
    sendState: sendState, sendShoot: sendShoot, sendHit: sendHit, pickup: pickup,
    sendProj: sendProj, sendThrow: sendThrow, requestRespawn: requestRespawn,
    placeMine: function (d, cb) { if (socket) socket.emit('placeMine', d, cb); },
    mark: function (x, z) { if (socket) socket.emit('mark', { x: x, z: z }); },
    /* v13.0 (item 7): take my marker back; id is stamped server-side. */
    unmark: function () { if (socket) socket.emit('mark', { remove: 1 }); },
    getMyId: function () { return myIdV; },
    /* v2.13: vehicle requests (vehEnter, vehExit, veh, vehHit, vehRam) */
    emitVeh: function (ev, d, cb) { if (socket && /^veh/.test(ev)) { if (cb) socket.emit(ev, d, cb); else socket.emit(ev, d); } },
    /* v10.13: the client says where it is LOOKING; the server decides whether
       an enemy is there and whether it can be seen. Nothing about who the
       enemy is comes from this side. */
    spot: function (yaw, pitch) { if (socket) socket.emit('spot', { yaw: yaw, pitch: pitch }); },
    ping: function (kind, x, y, z) { if (socket) socket.emit('ping', { k: kind, x: x, y: y, z: z }); },
    launchDrone: function (cb) { if (socket) socket.emit('launchDrone', {}, cb); },
    /* v15.0: the EMP and the strike remote. Requests only; the server decides. */
    useEmp: function (cb) { if (socket) socket.emit('useEmp', {}, cb); },
    /* v1.0b */
    hitHeli: function (w, idx, cb) { if (typeof idx === 'function') { cb = idx; idx = undefined; } if (socket) socket.emit('hitHeli', { w: w, idx: idx }, cb); },   /* v1.0l/x */
    boardHeli: function (idx, cb) { if (typeof idx === 'function') { cb = idx; idx = undefined; } if (socket) socket.emit('boardHeli', { idx: idx }, cb); },       /* v1.0m/x */
    heliBail: function (cb) { if (socket) socket.emit('heliBail', {}, cb); },         /* v1.0p */
    heliLand: function (cb) { if (socket) socket.emit('heliLand', {}, cb); },         /* v1.0q */
    blast: function (d, cb) { if (socket) socket.emit('blast', d, cb); },              /* v1.0v */
    burn: function (d, cb) { if (socket) socket.emit('burn', d, cb); },                /* v2.19: where my molotov broke */
    plantBomb: function (p, cb) { if (socket) socket.emit('plantBomb', { p: p }, cb); },
    dropItem: function (d, cb) { if (socket) socket.emit('dropItem', d, cb); },
    droneHit: function (id, dmg) { if (socket) socket.emit('droneHit', { id: id, dmg: dmg }); },
    setPlayerTeam: function (id, team) { if (socket) socket.emit('setPlayerTeam', { id: id, team: team }); },
    /* v2.9: the host removes a player from the staging area */
    setVisor2: setVisor2, visor2On: function () { return visor2On; },   /* v2.9.1 */
    kickPlayer: function (id) { if (socket) socket.emit('kickPlayer', { id: id }, function (r) { if (r && !r.ok && r.err) UI.toast(r.err, true); }); },
    shuffleTeams: function () { if (socket) socket.emit('shuffleTeams'); },   // v8.37
    setReady: function (v) { if (socket) socket.emit('setReady', { v: !!v }); },
    nudge: function (id) { if (socket && id) socket.emit('nudge', { id: String(id) }); },   /* v2.25: "press READY" — the server says who it is from */
    peerName: function (id) { var r = remotes[id]; return (r && r.name) || 'Player'; },
    bindGameplayEvents: bindGameplayEvents,
    updateRemotes: updateRemotes,
    eachRemote: eachRemote,
    myId: function () { return myIdV; },
    getPhase: function () { return phase; },
    setPhase: function (p) { phase = p; },
    getRoster: function () { return roster; },
    getPing: function () { return ping; },
    getMatch: function () { return match; },
    getIsHost: function () { return isHost; },
    getRoomCode: function () { return roomCode; },
    getMyTeam: function () { return myTeam; },
    getTeamKills: function () { return teamKills; },
    getIntel: function () { return { list: intel, at: intelAt }; },   // v12.0: M-map blobs
    isAlly: function (id) { var r = remotes[id]; return !!(myTeam && r && r.team === myTeam); },
    netDiag: netDiag,                 // v10.17 — read by the F3 panel
    setVisor: setVisor,               // v10.10 recon visor
    visorActive: visorActive,
    reconActive: reconActive,
    /* v2.3 */
    useAdrenaline: function (cb) { if (socket) socket.emit('useAdrenaline', {}, cb); },
    launchRecon: function (cb) { if (socket) socket.emit('launchRecon', {}, cb); },
    launchHunter: function (cb) { if (socket) socket.emit('launchHunter', {}, cb); }
  };
})();
