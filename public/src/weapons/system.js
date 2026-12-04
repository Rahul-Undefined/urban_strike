/* Weapons — everything the player holds and throws.
   Data-driven from CFG.WEAPONS / CFG.THROWS (edit shared-config.js to balance). */
var Weapons = (function () {
  var camera = null, scene = null;
  var rig = null;                 // viewmodel root, parented to the camera
  var firstPerson = true;         // v13.0: false in TPP — game.js drives this
  var models = {};                // weaponName -> THREE.Group
  var current = 'ak47';
  /* v14.0 BOT MODE: the starting loadout follows the ROOM. A bot-mode match
     deals the pool's carbine and sidearm; everything else is untouched. One
     function, read wherever 'what do I spawn with' used to be hardcoded —
     including the sentinel in resetLoadout, which used to ask specifically
     for ak47 and would have re-dealt multiplayer guns into a Blacksite match
     every spawn. */
  function baseWeapons() {
    var m = (typeof Net !== 'undefined' && Net.getMatch && Net.getMatch()) || {};
    /* v2.8 ASSAULT: rifles and the knife, nothing else (CFG.ASSAULT_KIT). */
    if (CFG.isAssault && CFG.isAssault(m.mode)) return ASSAULT_WEAPONS;
    /* v2.22 (Rahul: "Bot mode mei yeh auto rahega in gun scroll from the very second"): in Bot Ops the
       flamethrower is in the hand's cycle from the first spawn, with a full tank every life */
    if (CFG.MODES && CFG.MODES[m.mode] && CFG.MODES[m.mode].cat === 'bots' && CFG.WEAPONS.flamer) return BOTOPS_WEAPONS;
    return BASE_WEAPONS;
  }
  /* v2.8: the map the loadout is for — frags and mines are per-life counts
     that depend on it (CFG.fragCountFor / mineStartFor). World.builtMap is set
     by buildMap, which Game.onMatchStart runs before matchReset. */
  function loadoutMap() { return (typeof World !== 'undefined' && World.builtMap) || 'urban'; }
  /* v2.17: and the MODE it is for — Bot Ops issues its own kit (8 frags, 10 mines) on every map */
  function loadoutMode() { var m = (typeof Net !== 'undefined' && Net.getMatch && Net.getMatch()) || {}; return m.mode || null; }
  var ammo = {};                  // name -> {mag, reserve}
  var throwsLeft = { frag: 2, smoke: 1, flash: 1 };
  var zoneFragSched = null;   /* v2.6: the zone schedule the current frag stock was issued for */
  var droneCount = 0;                                    // v9.4, set by the server grant
  var empCount = 0;                                      // v15.0 (fix 1), set by the server grant
  var breath = 1.0, breathHeld = false, breathKey = false;   // v1.0e hold-breath meter (0..1), whether it is being held, Shift state
  var c4Count = 0;                                       // v1.0b, set by the server grant
  var nextFireAt = 0, reloadUntil = 0, boltUntil = 0, switchUntil = 0;
  var reloadingShell = false;
  var triggerDown = false, semiQueued = false;
  var kick = 0, meleeAnim = 0;
  /* ===== v2.16 - A SHOT THAT LOOKS LIKE A SHOT =====
     Rahul: "gunshot ka animation perfect hona chahiye, abhi weird rehta h."
     Three things were weird, all measured in this file:
       1. THE MUZZLE DIPPED. The kick was rig.rotation.x = -kick * 0.06, and a
          negative turn about X on a gun that points down -z lowers its muzzle:
          every shot nodded the barrel 3.4 degrees DOWN. Recoil lifts a muzzle.
       2. IT WAS LATE AND SOFT. The push back was a target the rig was eased
          toward at 10/s while the target itself decayed, so the gun reached
          about a third of the kick, a tenth of a second after the shot.
       3. THE FLASH WAS NOT ON THE GUN. It was drawn at a fixed point in front
          of the camera (muzzleWorld), so it sat halfway along an AWM's barrel,
          ahead of a pistol's, and stayed low-right when the sights were up.
     Now the rig rides four springs — back, muzzle-up, roll, yaw — struck at the
     instant of the shot and settling in about 150 ms with a touch of overshoot;
     how hard depends on the weapon (a bolt rifle bucks, an SMG chatters) and
     less when the sights are up. And the flash, the tracer and the smoke leave
     from the muzzle of the model that is on screen. Aim is untouched: the shot
     is still the camera's ray, as it has been since v9.12. */
  var REC = { z: 0, vz: 0, up: 0, vup: 0, roll: 0, vroll: 0, yaw: 0, vyaw: 0, baseZ: -0.5 };
  var REC_K = 330, REC_C = 27;                    // spring and damping: ~150 ms, slightly under-damped
  function recoilPunch(w, ads) {
    if (w.flame) { REC.vz += 0.5; REC.vroll += (Math.random() - 0.5) * 1.6; REC.vyaw += (Math.random() - 0.5) * 0.5; REC.vup += (Math.random() - 0.5) * 0.7; return; }   /* v2.22: a hose, shuddering */
    var k = w.type === 'bolt' ? 1.7 : w.type === 'rocket' ? 1.9 : w.type === 'bow' ? 0.5 : w.type === 'semi' ? (w.pellets > 1 ? 1.6 : 1.05) : 0.62 + Math.min(0.5, (w.recoil || 0.01) * 22);
    if (ads) k *= 0.5;
    REC.vz += 1.9 * k; REC.vup += 2.6 * k;
    REC.vroll += (Math.random() - 0.5) * 1.5 * k; REC.vyaw += (Math.random() - 0.5) * 0.8 * k;
  }
  function recoilStep(dt) {
    var h = Math.min(0.033, dt), ch = ['z', 'up', 'roll', 'yaw'];
    for (var i = 0; i < 4; i++) { var c = ch[i], v = 'v' + c; REC[v] += (-REC_K * REC[c] - REC_C * REC[v]) * h; REC[c] += REC[v] * h; }
  }
  var pumpAnim = 0, slideAnim = 0, recoilAccum = 0, reloadStartAt = 0, reloadDur = 0;
  var recPitch = 0, recYaw = 0;      // exact un-recovered recoil, in radians
  var atts = { sight: null, muzzle: null, mag: null };   // equipped attachments by slot
  var mineCount = 0;                                     // server-authoritative mirror
  /* v10.22: the mirror needs a way to be REFRESHED, not just initialised. It
     was set at match start and on a loot grant, and never on respawn — so
     after the first death the HUD and the server disagreed for the rest of the
     match, and system.js refused to place a mine the server would have
     allowed. Called from net.js on every 'spawn' for the local player. */
  function setMines(n) {
    mineCount = Math.max(0, n | 0);
    UI.setGear(mineCount, throwsLeft.molotov);
  }
  var bullets = [];                                      // simulated sniper rounds (travel + drop)
  var zoomFov = null, lastScoped = false;                // sniper wheel-zoom state
  var owned = {};                                        // weapon name -> true
  var cooking = null;                                    // { end, beeped } while holding a live frag
  var BASE_WEAPONS = CFG.WEAPON_ORDER.filter(function (n) { return !CFG.WEAPONS[n].ex; });
  var ASSAULT_WEAPONS = (CFG.ASSAULT_KIT || ['ak47', 'm4a1', 'knife']).filter(function (n) { return !!CFG.WEAPONS[n]; });
  var BOTOPS_WEAPONS = BASE_WEAPONS.concat(['flamer']);   /* v2.22 */

  // Effective stats = base weapon modified by equipped attachments.
  function eff(name) {
    var w = CFG.WEAPONS[name];
    var e = { dmg: w.dmg, mag: w.mag, reload: w.reload, spread: w.spread, ads: w.ads,
      recoil: w.recoil, drift: w.drift || 0, adsFov: w.adsFov, speed: w.speed,
      quiet: false, noFlash: false, detectMs: CFG.NET.detectMs };
    var s = atts.sight && CFG.ATTACH[atts.sight];
    // v5.1: 4x/6x/8x are marksman-only (CFG.ATTACH[..].mark vs CFG.WEAPONS[..].mark).
    // The scope stays in your kit and works the moment you switch to a marksman
    // rifle — it just does nothing on an SMG.
    if (s && s.mark && !w.mark) s = null;
    if (s && !w.scope && w.type !== 'melee') {
      if (s.spreadMult) { e.spread *= s.spreadMult; e.ads *= s.spreadMult; }
      if (s.adsFov && w.type !== 'rocket') e.adsFov = s.adsFov;
    }
    var m = atts.mag && CFG.ATTACH[atts.mag];
    if (m && w.mag > 0) {
      if (m.magMult) e.mag = Math.round(w.mag * m.magMult);
      if (m.reloadMult) e.reload = w.reload * m.reloadMult;
    }
    var mu = atts.muzzle && CFG.ATTACH[atts.muzzle];
    if (mu && w.type !== 'melee' && w.type !== 'rocket') {
      if (mu.recoilMult) { e.recoil *= mu.recoilMult; e.drift *= mu.recoilMult; }
      if (mu.quiet) { e.quiet = true; e.detectMs = mu.detectMs || 1500; }
      if (mu.noFlash) e.noFlash = true;
    }
    return e;
  }
  function refreshHud() {
    var w = CFG.WEAPONS[current], a = ammo[current];
    UI.setWeapon(w.label, a.mag, a.reserve, throwsLeft);
    UI.setAttachments(atts);
    UI.setGear(mineCount, throwsLeft.molotov);
  }
  var projectiles = [];           // rockets + grenades (local sim on every client)
  var _vmDir = new THREE.Vector3();   // v9.12: reused for the viewmodel wall probe
  var tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
  var tmpMz = new THREE.Vector3();   /* v2.13.1: the aim direction for a rider's muzzle */

  function init(cam, sc) {
    camera = cam; scene = sc;
    rig = new THREE.Group();
    rig.position.set(0.26, -0.22, -0.5);
    camera.add(rig);
    models = WeaponModels.build();
    for (var k in models) { models[k].visible = false; rig.add(models[k]); }
    resetLoadout();
  }

  // Full reset at match start: back to the base 8, no attachments.
  /* v8.30 THE MISSING ONE-LINER THAT KILLED THREE GRENADES AND THE ROCKET.

     grenadeMesh() and spawnRocket() both called `mat(colour)`. That helper is
     defined privately inside pickups.js and viewmodels.js — two other IIFEs —
     so from in here it was simply an undefined identifier. Every call threw
     ReferenceError.

     Molotov survived only because its branch builds materials inline and
     returns BEFORE reaching the shared line, which is why "same function,
     works for one type and not the others" looked impossible: the bug was one
     level down, in the mesh builder, not in throwGrenade().

     The throw crashed inside hurl() before Net.sendThrow(), so the grenade
     never reached the server either, and the count had already been
     decremented — you heard the pin, lost the grenade, and saw nothing. */
  function mat(c) { return new THREE.MeshLambertMaterial({ color: c }); }

  function matchReset() {
    owned = {};
    baseWeapons().forEach(function (n) { owned[n] = true; });
    current = baseWeapons()[0];   /* v14.0: never boot a Blacksite spawn holding an id it does not own */
    atts = { sight: null, muzzle: null, mag: null };
    /* v2.22: and every one of them is loaded. The first spawn's refill (resetLoadout) can run BEFORE the match is
       known, with the plain kit — a Bot Ops flamethrower then had no tank at all and the trigger threw. */
    baseWeapons().forEach(function (n) { var bw = CFG.WEAPONS[n]; if (bw) ammo[n] = { mag: eff(n).mag, reserve: bw.reserve }; });
    mineCount = CFG.mineStartFor ? CFG.mineStartFor(loadoutMap(), loadoutMode()) : CFG.GEAR.mine.start;   /* v2.8: 3 on an arena */
    /* v9.4: drones are per-MATCH. The server decides the real number (zero in
       bot modes) and corrects this on the first grant; starting at the config
       value keeps the HUD honest for the first second. */
    droneCount = 0;                 // v9.5: crate loot only, nobody spawns with one
    owned.drone = false;
    empCount = 0; owned.emp = false;   // v15.0: per match, like the drone
    c4Count = 0; owned.c4 = false;     // v1.0b
    hunterCount = 0; reconCount = 0; adrenalineCount = 0;   /* v2.7: per match, like the drone — the server zeroes p.hunters at matchStart, this never did */
    if (UI.setShield) UI.setShield(0, 0);
    cooking = null;
    UI.setAttachments(atts);
  }
  // Per-spawn refill: keep exclusives + attachments earned this match.
  function resetLoadout() {
    if (!owned[baseWeapons()[0]]) matchReset();   /* v14.0: sentinel by product, not by 'ak47' */
    visor2 = false;   /* v2.9: the L2 visor dies with you */
    if (Net.setVisor2) Net.setVisor2(false);
    if (UI.setLock) UI.setLock(false);
    if (PlayerCtl.setShieldLevel) PlayerCtl.setShieldLevel(0);
    if (UI.setHelmet) UI.setHelmet(0, 0);
    for (var n in owned) {
      var w = CFG.WEAPONS[n];
      ammo[n] = { mag: eff(n).mag, reserve: w.reserve };
    }
    /* ===== v2.6 - ZONE: FRAGS DO NOT REFILL ON RESPAWN =====
       Rahul: "in the zone mode max 5 grenades are pre-equipped with the
       player, next they can take it from the loot drop." So in a zone match
       the five are issued ONCE, at the match's first spawn, and carried
       across deaths; the crate's Frag Bundle is the only top-up. The
       schedule object the server shipped identifies the match: a new one
       means a new match, and the five are issued again. */
    var zSched = (typeof Zone !== 'undefined' && Zone.schedule) ? Zone.schedule() : null;
    /* v2.8 (Rahul: "max 1 frag ... in the small maps, every new life"): the
       per-life stock is the MAP's — one on an arena, five elsewhere. */
    var fragStock = CFG.fragCountFor ? CFG.fragCountFor(loadoutMap(), loadoutMode()) : CFG.THROWS.frag.count;
    var keepFrag = zSched && zoneFragSched === zSched ? Math.min(fragStock, throwsLeft.frag | 0) : fragStock;
    zoneFragSched = zSched;
    throwsLeft = { frag: keepFrag, smoke: CFG.THROWS.smoke.count, flash: CFG.THROWS.flash.count, molotov: CFG.THROWS.molotov.count };
    cooking = null; UI.setCooking(false, 0);
    setWeapon(owned[current] ? current : 'ak47', true);
  }
  // ---- loot grants (called by Net on server 'grant') ----
  function applyGrant(d) {
    if (d.t === 'weapon') {
      owned[d.w] = true;
      ammo[d.w] = { mag: eff(d.w).mag, reserve: CFG.WEAPONS[d.w].reserve };
      setWeapon(d.w, true);
      UI.toast(CFG.WEAPONS[d.w].label + ' acquired');
    } else if (d.t === 'ammoFor') {
      var a = ammo[d.w];
      /* v9.3: honour an explicit amount when the pickup states one (a Quiver is
         15 arrows, not "half a reserve"), and fall back to the old proportional
         top-up otherwise. If the player does not own the weapon the pickup is
         for, resupply what they DO carry rather than doing nothing — a pickup
         that visibly disappears and grants nothing reads as a lost item. */
      var bump = d.amount > 0 ? d.amount : Math.ceil(CFG.WEAPONS[d.w].reserve * 0.5);
      if (a) {
        a.reserve = Math.min(CFG.WEAPONS[d.w].reserve, a.reserve + bump);
        UI.toast(CFG.WEAPONS[d.w].label + ' ammo  +' + bump);
      } else {
        for (var q in owned) {
          var qw = CFG.WEAPONS[q];
          if (qw.reserve > 0 && ammo[q]) ammo[q].reserve = Math.min(qw.reserve, ammo[q].reserve + Math.ceil(qw.reserve * 0.25));
        }
        UI.toast('Ammo resupplied');
      }
    } else if (d.t === 'helm') {
      /* v2.9: the helmet is confirmed on the HUD the moment it is worn */
      if (UI.setHelmet) UI.setHelmet(d.l, d.s);
      UI.toast('HELMET H' + d.l + ' \u00b7 stops ' + (d.s | 0) + ' sniper headshot' + ((d.s | 0) === 1 ? '' : 's'));
    } else if (d.t === 'ammo') {
      for (var n in owned) {
        var w = CFG.WEAPONS[n];
        if (w.reserve > 0 && ammo[n]) ammo[n].reserve = Math.min(w.reserve, ammo[n].reserve + Math.ceil(w.reserve * 0.4));
      }
      UI.toast('Ammo resupplied');
    } else if (d.t === 'att') {
      var def = CFG.ATTACH[d.a];
      if (!def) return;
      atts[def.cat] = d.a;
      UI.toast(def.label + ' equipped');
      UI.setAttachments(atts);
      /* v9.5: FIT IT TO THE GUN AND UPDATE THE HUD IMMEDIATELY.
         Neither happened before. The optic was invisible, so a red dot looked
         like it had done nothing; and the magazine counter kept showing the old
         capacity until the next reload, so an extended mag looked like it had
         done nothing either. Both were true modifiers with no feedback, which
         is indistinguishable from a broken pickup.

         The rounds ALREADY in the gun are not topped up — that would be a free
         reload — but the cap moves at once, so the counter reads 30/90 -> 42
         on the next reload and the player can see why. */
      if (models[current]) WeaponModels.dress(models[current], atts);
      refreshHud();
    } else if (d.t === 'gear') {
      if (d.g === 'mine') { mineCount = d.n; UI.toast('AP Mines: ' + d.n); }
      else if (d.g === 'drone') {
        droneCount = d.n;
        /* The slot APPEARS when you pick one up, so scrolling reaches it. */
        owned.drone = droneCount > 0;
        if (owned.drone) ammo.drone = ammo.drone || { mag: 0, reserve: 0 };
        UI.toast('Strike Drone \u00b7 ' + d.n + ' carried');
      }
      else if (d.g === 'hunter') { hunterCount = d.n; UI.toast('Hunter Drone \u00b7 ' + d.n + ' carried \u00b7 J launches \u00b7 20 s, one-shot kills, finds them anywhere'); }
      else if (d.g === 'recon') { reconCount = d.n; UI.toast('Recon Flare \u00b7 O fires it \u00b7 your side sees every enemy on the map for the rest of the match'); }
      else if (d.g === 'adrenaline') {
        /* v2.9: AUTO — the server has already started (or extended) it */
        adrenalineCount = 0;
        if (d.auto && d.mult) PlayerCtl.setSpeedMult(d.mult, d.durSec);
        UI.toast('ADRENALINE \u00b7 +' + Math.round(((d.mult || 1) - 1) * 100) + '% speed \u00b7 ' + (d.durSec | 0) + ' s');
      }
      else if (d.g === 'visor2') {
        /* ===== v2.9 - VISOR L2 IS EVERYTHING THE VISOR IS, AND MORE =====
           Rahul: "Visor L2 ko aisa banana jaise game interesting ho aur woh
           visor milne se real benefits ho." Three layers, until you die:
             1. the Recon Visor's through-wall view (Net.setVisor) — you SEE
                every enemy, walls or not;
             2. LOCK — the reticle turns red with a bracket when an enemy is
                steerable (in sight, inside 50 m, inside the cone), so you
                know the moment to fire;
             3. the round steers itself onto that enemy's chest.
           The target is told nothing. Walls still stop the round: you can
           SEE through them, you cannot SHOOT through them — the counter-play
           is cover. */
        visor2 = true;
        if (Net.setVisor) Net.setVisor(true);
        if (Net.setVisor2) Net.setVisor2(true);   /* v2.9.1: every enemy on the radar */
        UI.toast('VISOR L2 \u00b7 enemies through walls and on your radar \u00b7 red LOCK = your rounds find their HEAD (' + CFG.GEAR.visor2.range + ' m) \u00b7 until you die');
      }
      else if (d.g === 'visor') {
        /* v10.10: no slot, no count, no HUD item — it is a passive effect that
           lasts until death. Net.setVisor drives the through-wall render; this
           branch only confirms the pickup to the player. */
        Net.setVisor(true);
        UI.toast('Recon Visor \u00b7 enemies visible through walls');
      }
      else if (d.g === 'emp') {
        /* v15.0 (fix 1): the slot appears with the first charge, exactly as the
           drone's does, so scrolling reaches it and a left click uses it. */
        empCount = d.n;
        owned.emp = empCount > 0;
        if (owned.emp) ammo.emp = ammo.emp || { mag: 0, reserve: 0 };
        UI.toast('EMP Charge \u00b7 ' + d.n + ' carried \u00b7 select it and click to fry enemy mines');
      }
      else if (d.g === 'c4') {
        /* v1.0b: the C4 slot, exactly the EMP's shape. Select it, face a wall
           within reach, click. */
        c4Count = d.n;
        owned.c4 = c4Count > 0;
        if (owned.c4) ammo.c4 = ammo.c4 || { mag: 0, reserve: 0 };
        UI.toast('C4 Charge \u00b7 ' + d.n + ' carried \u00b7 select it, face a wall, click to plant');
      }
      else if (d.g === 'shield') {
        /* v15.0 (fix 5): no slot — it is worn, not held. The HUD bar is the
           whole interface; the server owns the number. */
        if (UI.setShield) UI.setShield(d.n, CFG.GEAR.shield.hp);
        UI.toast('Ballistic Shield \u00b7 ' + d.n + ' hp \u00b7 a sniper round breaks it');
      }
      else if (d.g === 'molotov') {
        throwsLeft.molotov = Math.min(CFG.THROWS.molotov.maxCarry, throwsLeft.molotov + d.n);
        UI.toast('Molotov +' + d.n);
      }
      else if (d.g === 'frag') {   /* v2.6: the zone crate's bundle — back to the full five, never above */
        var before = throwsLeft.frag | 0;
        throwsLeft.frag = Math.min(CFG.fragCountFor ? CFG.fragCountFor(loadoutMap(), loadoutMode()) : CFG.THROWS.frag.count, before + (d.n | 0));
        UI.toast(throwsLeft.frag > before ? 'Frags +' + (throwsLeft.frag - before) + ' \u00b7 ' + throwsLeft.frag + ' carried' : 'Frags already full');
      }
    }
    refreshHud();
  }

  function setWeapon(name, instant) {
    if (!CFG.WEAPONS[name] || !owned[name]) return;
    if (name === current && !instant) return;
    if (models[current]) models[current].visible = false;
    current = name;
    zoomFov = null;
    if (models[current]) { models[current].visible = true; WeaponModels.dress(models[current], atts); }
    reloadUntil = 0; reloadingShell = false; boltUntil = 0;
    switchUntil = instant ? 0 : performance.now() + 380;
    UI.setWeapon(CFG.WEAPONS[name].label, ammo[name].mag, ammo[name].reserve, throwsLeft);
    if (!instant) AudioSys.magIn(null);
  }
  function selectByKey(k) {
    if (k === 9) { // cycle through owned exclusives
      var ex = CFG.WEAPON_ORDER.filter(function (n) { return CFG.WEAPONS[n].ex && owned[n]; });
      if (!ex.length) return;
      var j = (ex.indexOf(current) + 1) % ex.length;
      setWeapon(ex[j]);
      return;
    }
    for (var i = 0; i < CFG.WEAPON_ORDER.length; i++) {
      var n = CFG.WEAPON_ORDER[i];
      if (CFG.WEAPONS[n].key === k && owned[n]) { setWeapon(n); return; }
    }
  }
  function cycle(dir) {
    var i = CFG.WEAPON_ORDER.indexOf(current);
    for (var step = 0; step < CFG.WEAPON_ORDER.length; step++) {
      i = (i + dir + CFG.WEAPON_ORDER.length) % CFG.WEAPON_ORDER.length;
      if (owned[CFG.WEAPON_ORDER[i]]) { setWeapon(CFG.WEAPON_ORDER[i]); return; }
    }
  }

  /* v9.5: one implementation, two callers — the T key and a left click while
     the drone slot is selected. */
  /* ===== v2.3 - the three crate enhancers (keys N / J / O in game.js) ===== */
  var hunterCount = 0, reconCount = 0, adrenalineCount = 0;
  var visor2 = false;   /* v2.9: per life — cleared in resetLoadout */
  function launchHunter() {
    if (!PlayerCtl.alive) return;
    /* v2.7: the SERVER owns the stock. The old client-side refusal could
       disagree with it (a reconnect, a missed grant, a stale count from the
       last match) and then O did nothing at all — the "not working" report.
       Always ask; the server's answer is the toast. */
    Net.launchHunter(function (res) {
      if (res && res.ok) { hunterCount = res.left; UI.toast('Hunter away \u00b7 hunting \u00b7 ' + res.left + ' left'); }
      else { hunterCount = 0; UI.toast((res && res.err === 'No hunter drones left') ? 'No hunter drone \u2014 find one in an airdrop' : ((res && res.err) || 'Cannot launch')); }
    });
  }
  function launchRecon() {
    if (!PlayerCtl.alive) return;
    if (reconCount <= 0) { UI.toast('No recon flare \u2014 find one in an airdrop'); return; }
    Net.launchRecon(function (res) {
      if (res && res.ok) { reconCount = res.left; UI.toast('Flare up \u00b7 bursts in 3 s'); }
      else UI.toast((res && res.err) || 'Cannot fire the flare');
    });
  }
  function useAdrenaline() {
    /* v2.9: kept for old callers; adrenaline fires itself on pickup now */
    if (!PlayerCtl.alive) return;
    if (adrenalineCount <= 0) { UI.toast('No adrenaline \u2014 find one in an airdrop'); return; }
    Net.useAdrenaline(function (res) {
      if (res && res.ok) { adrenalineCount = res.left; PlayerCtl.setSpeedMult(res.mult, res.durSec); UI.toast('ADRENALINE \u00b7 +' + Math.round((res.mult - 1) * 100) + '% speed for ' + res.durSec + ' s'); }
      else UI.toast((res && res.err) || 'Cannot inject');
    });
  }
  function launchDrone() {
    if (!PlayerCtl.alive) return;
    if (droneCount <= 0) { UI.toast('No drones \u2014 find one in an airdrop'); return; }
    Net.launchDrone(function (res) {
      if (res && res.ok) {
        droneCount = res.left;
        UI.toast('Drone away \u00b7 ' + res.left + ' left');
        /* Out of drones means out of the slot: holding an empty launcher you
           cannot use is worse than being put back on your rifle. */
        if (droneCount <= 0) {
          owned.drone = false;
          if (current === 'drone') cycle(1);
        }
      } else UI.toast((res && res.err) || 'Cannot launch drone');
      refreshHud();
    });
  }

  /* ===== v15.0 - EMP (fix 1) =====
     One implementation, one caller shape: a left click while the EMP slot is
     selected. The server decides whether anything was cleared; a charge that
     found no hostile mines is refused and kept, and the toast says why. */
  function useEmp() {
    if (!PlayerCtl.alive) return;
    if (empCount <= 0) { UI.toast('No EMP charge \u2014 find one on the floor or in a drop'); return; }
    Net.useEmp(function (res) {
      if (res && res.ok) {
        empCount = res.left;
        UI.toast('EMP \u00b7 ' + res.cleared + ' enemy mine' + (res.cleared === 1 ? '' : 's') + ' destroyed \u00b7 ' + res.left + ' left');
        if (empCount <= 0) {
          owned.emp = false;
          if (current === 'emp') cycle(1);
        }
      } else UI.toast((res && res.err) || 'Cannot use EMP');
      refreshHud();
    });
  }
  /* ===== v1.0b - C4 (plant on the wall in front of you) =====
     A short ray from the eye; the first static surface within GEAR.c4.stick is
     where it sticks. The server re-checks reach, the map and the count. */
  function plantBomb() {
    if (!PlayerCtl.alive) return;
    if (c4Count <= 0) { UI.toast('No C4 \u2014 it comes from airdrops'); return; }
    var reach = (CFG.GEAR.c4 && CFG.GEAR.c4.stick) || 3.2;
    var o = camera.position.clone();
    var d = camera.getWorldDirection(new THREE.Vector3());
    var hit = World.rayHit(o, d, reach);
    if (!hit) { UI.toast('Face a wall within ' + reach + ' m to plant the C4'); return; }
    var pt = hit.point.clone().addScaledVector(d, -0.08);   // a hair off the surface
    Net.plantBomb([pt.x, pt.y, pt.z], function (res) {
      if (res && res.ok) {
        c4Count = res.left;
        UI.toast('C4 PLANTED \u00b7 ' + res.fuse + ' s \u00b7 clear the building');
        if (c4Count <= 0) { owned.c4 = false; if (current === 'c4') cycle(1); }
      } else UI.toast((res && res.err) || 'Cannot plant here', true);
      refreshHud();
    });
  }

  /* ===== v1.0b - DROP (K: the gun, L: the sight) =====
     Rahul: "a button that throws away guns or scope". The loadout is
     client-side, so the hands empty here; the server puts a matching pickup
     on the floor when one exists (see 'dropItem' in server.js), so what you
     throw away is what somebody else can pick up. The knife and gear slots
     (drone, EMP, C4) are not droppable — they are not guns. */
  function dropCurrent() {
    if (!PlayerCtl.alive) return false;
    var w = CFG.WEAPONS[current];
    if (!w || current === 'knife' || w.gear) { UI.toast('Nothing to throw away'); return false; }
    var dropped = current;
    Net.dropItem({ w: dropped }, function (res) {
      UI.toast((res && res.ok && res.floor) ? (w.label + ' dropped') : (w.label + ' thrown away'));
    });
    owned[dropped] = false;
    /* a slot-1 base gun that is thrown away is gone until the next life */
    cycle(1);
    if (current === dropped) setWeapon('knife', true);
    refreshHud();
    return true;
  }
  /* v1.0v (Rahul: "a Q button for the gun which throws the scope and mags the
     player doesn't want; pick up again with Z"): a TAP of Q drops one fitted
     attachment — sight first, then the magazine, then the muzzle — onto the
     floor as a pickup anybody can take with Z. A HELD Q still leans. */
  function dropAttachment() {
    if (!PlayerCtl.alive) return false;
    var slot = atts.sight ? 'sight' : atts.mag ? 'mag' : atts.muzzle ? 'muzzle' : null;
    if (!slot) { UI.toast('Nothing fitted to drop'); return false; }
    var aid = atts[slot];
    atts[slot] = null;
    Net.dropItem({ a: aid }, function (res) {
      UI.toast(((CFG.ATTACH && CFG.ATTACH[aid] && CFG.ATTACH[aid].label) || aid) + ((res && res.ok && res.floor) ? ' dropped \u00b7 Z to pick up' : ' removed'));
    });
    UI.setAttachments(atts);
    setWeapon(current, true);      // re-dress the viewmodel without it
    refreshHud();
    return true;
  }
  function dropSight() {
    if (!PlayerCtl.alive) return false;
    var sid = atts.sight;
    if (!sid) { UI.toast('No sight fitted'); return false; }
    atts.sight = null;
    Net.dropItem({ a: sid }, function (res) {
      UI.toast((res && res.ok && res.floor) ? 'Sight dropped' : 'Sight removed');
    });
    UI.setAttachments(atts);
    setWeapon(current, true);      // re-dress the viewmodel without the optic, reset the zoom
    refreshHud();
    return true;
  }

  function startReload() {
    var w = CFG.WEAPONS[current], a = ammo[current], E = eff(current);
    if (w.type === 'melee' || a.mag >= E.mag || a.reserve <= 0 || isReloading()) return;
    reloadStartAt = performance.now();
    reloadDur = E.reload * 1000;
    if (w.shellReload) { reloadingShell = true; reloadUntil = reloadStartAt + reloadDur; }
    else { reloadUntil = reloadStartAt + reloadDur; AudioSys.reload(current, null); }
    UI.setReloading(true);
  }
  function isReloading() { return performance.now() < reloadUntil; }

  function finishReload() {
    var w = CFG.WEAPONS[current], a = ammo[current], E = eff(current);
    if (w.shellReload) {
      if (a.mag < E.mag && a.reserve > 0) { a.mag++; a.reserve--; AudioSys.shellIn(null); }
      if (a.mag < E.mag && a.reserve > 0 && reloadingShell) {
        reloadStartAt = performance.now();
        reloadUntil = reloadStartAt + E.reload * 1000; // next shell
      } else { reloadingShell = false; UI.setReloading(false); }
    } else {
      var need = E.mag - a.mag, take = Math.min(need, a.reserve);
      a.mag += take; a.reserve -= take;
      UI.setReloading(false);
    }
    UI.setWeapon(w.label, a.mag, a.reserve, throwsLeft);
  }

  // ---------- firing ----------
  /* v2.13.1: is the local player firing from a vehicle seat? (0 when not) */
  function ridingPenalty() { return (typeof Vehicles !== 'undefined' && Vehicles.mounted && Vehicles.mounted()) ? Vehicles.aimPenalty() : 0; }
  function myVehicle() { return (typeof Vehicles !== 'undefined' && Vehicles.ridden) ? Vehicles.ridden() : null; }
  function muzzleWorld(out) {
    /* from a seat the camera is a chase camera metres behind the vehicle — the
       round and its flash leave from the rider, not from the lens */
    if (myVehicle()) return Vehicles.muzzle(out, camera.getWorldDirection(tmpMz));
    /* v2.16: from the muzzle of the model on screen (its own measured bore,
       and the can if one is fitted) — not from a fixed point near the lens.
       Scoped or in third person there is no model to ask: the old point. */
    var mdl = models[current];
    if (mdl && rig && rig.visible && firstPerson && mdl.userData && mdl.userData.muzzleZ !== undefined && mdl.localToWorld) {
      out.set(0, mdl.userData.muzzleY || 0, mdl.userData.muzzleZ - ((atts && atts.muzzle) ? 0.2 : 0) - 0.02);
      return mdl.localToWorld(out);
    }
    out.set(0.24, -0.15, -0.6).applyQuaternion(camera.getWorldQuaternion(tmpQ)).add(camera.position);
    return out;
  }
  function rayDir(spread, out) {
    camera.getWorldDirection(out);
    if (spread > 0) {
      out.x += (Math.random() - 0.5) * 2 * spread;
      out.y += (Math.random() - 0.5) * 2 * spread;
      out.z += (Math.random() - 0.5) * 2 * spread;
      out.normalize();
    }
    return out;
  }
  function rayBox(o, d, cx, cy, cz, hx, hy, hz) {
    var tmin = 0, tmax = Infinity;
    var lo = [cx - hx, cy - hy, cz - hz], hi = [cx + hx, cy + hy, cz + hz];
    var oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
    for (var i = 0; i < 3; i++) {
      if (Math.abs(dd[i]) < 1e-9) { if (oo[i] < lo[i] || oo[i] > hi[i]) return -1; }
      else {
        var t1 = (lo[i] - oo[i]) / dd[i], t2 = (hi[i] - oo[i]) / dd[i];
        if (t1 > t2) { var t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmax < tmin) return -1;
      }
    }
    return tmin;
  }
  // One hitscan ray: returns {type:'world'|'player', t, point, id?, part?}
  function castRay(o, d, maxDist) {
    var wh = World.rayHit(o, d, maxDist);
    var best = wh ? wh.t : maxDist;
    var hit = wh ? { type: 'world', t: wh.t, point: wh.point } : null;
    /* v9.4 DRONES ARE SHOOTABLE, and this is where that has to happen — a
       separate "shoot at drones" path would drift from the real weapon model
       the first time spread or falloff changed. They are tested BEFORE players
       so a drone hovering in front of somebody eats the round, which is the
       correct outcome and also the one that makes shooting one down feel like a
       decision rather than an accident.

       Sphere-vs-ray, because a drone is small and roughly round; the box test
       used for bodies would make the rotors count as a hit surface and turn a
       0.42 m target into a 0.9 m one. */
    if (typeof Pickups !== 'undefined' && Pickups.droneTargets) {
      Pickups.droneTargets().forEach(function (dr) {
        var ox = dr.pos.x - o.x, oy = dr.pos.y - o.y, oz = dr.pos.z - o.z;
        var proj = ox * d.x + oy * d.y + oz * d.z;
        if (proj <= 0 || proj > best) return;
        var px = o.x + d.x * proj, py = o.y + d.y * proj, pz = o.z + d.z * proj;
        var dx = px - dr.pos.x, dy = py - dr.pos.y, dz = pz - dr.pos.z;
        if (dx * dx + dy * dy + dz * dz > dr.r * dr.r) return;
        best = proj;
        hit = { type: 'drone', t: proj, id: dr.id, point: new THREE.Vector3(px, py, pz) };
      });
    }
    var P = CFG.PLAYER;
    /* v2.13.1: the people in my own vehicle are beside me, not in my line of fire.
       (Spelled out here, not through a helper: tools/verify-hitbox.js lifts this
       function out of the file and runs it alone.) */
    var mineV = (typeof Vehicles !== 'undefined' && Vehicles.ridden) ? Vehicles.ridden() : null;
    Net.eachRemote(function (id, r) {
      if (!r.alive) return;
      if (mineV && Vehicles.riderOf(id) === mineV) return;
      var c = r.renderPos;
      /* v8.19 HIT BOXES FOLLOW THE RENDERED RIG.

         v8.16 scaled the avatar 1.52x wide and 1.22x tall so remote players
         were findable at range, and the changelog claimed "the hitbox does not
         change... the model is easier to SEE, not easier to hit". That was
         wrong, and it broke headshots outright.

         The head box is centred on eyeStand + 0.04 = 0.76 above the capsule
         centre with a half-extent of 0.19. Scaling the model 1.22x put the
         RENDERED head centre at 0.93 — an offset of 0.17, which is almost the
         entire half-extent. Aiming at the middle of a head you can see landed
         on the very top edge of the box it was supposed to hit, and a few
         pixels high missed it completely and fell through to the body. Width
         was worse: shots at visible shoulders passed outside a 0.35 box on a
         0.53-wide model.

         A hitbox that disagrees with the model is a lie told to the player, so
         the boxes now carry the same RIG factors the renderer does. MOVEMENT
         collision is untouched — CFG.PLAYER.radius still drives the capsule in
         controller.js, so nobody's ability to fit through a door changed. Only
         what a bullet can strike. */
      var RG = (typeof Avatars !== 'undefined' && Avatars.RIG) ? Avatars.RIG : { x: 1, y: 1, z: 1 };
      /* v1.0e: the body box spans the RENDERED body — feet to shoulders. The
         rig is scaled about the hip and poseAvatar keeps the feet on the floor
         (RIG_LIFT), so the visible body runs from the capsule BOTTOM up to
         stanceH * RIG.y, not symmetrically about the capsule centre. Centring
         the box on the centre left the top of a crouched torso outside it once
         the rig grew (verify-hitbox: 1 of 11 crouch rays missed). */
      var stH = r.prone ? (P.proneHitH || P.proneH) : r.crouch ? P.crouchH : P.standH;   /* v2.7: the prone box is the body, not the capsule */
      var halfH = (stH * RG.y) / 2 + 0.03;              // +0.03: the boots' soles sit a hair under the capsule bottom
      var bcy = c.y - stH / 2 - 0.03 + halfH;

      /* v8.32 THE HEAD BOX NOW READS THE HEAD, INSTEAD OF RECALCULATING IT.

         v8.19 scaled the boxes by RIG, which fixed the size but left the head
         box POSITION derived from CFG.PLAYER.eyeHeight while the rendered head
         comes from the rig's joint chain (spine 0.02 -> neck +0.625 -> head
         +0.118, all scaled, plus RIG_LIFT). Two independent chains that happen
         to agree prone and diverge everywhere else. Measured against the real
         castRay, firing 11 rays up a visible head: standing returned 4 clean
         misses out of 11 and crouching returned 8. Bullets went through heads.

         net.js now caches the world position of the actual head mesh once per
         frame in r.headPos, so there is ONE source of truth and the two cannot
         drift again. It also fixes prone for free, because a rotated body
         carries its head with it and the cache follows.

         The fallback keeps the old maths for the first frame before a cache
         exists, so a remote is never unhittable. */
      var HH = (typeof Avatars !== 'undefined' && Avatars.HEAD_HALF)
        ? Avatars.HEAD_HALF : { x: P.headR * RG.x, y: P.headR * RG.y, z: P.headR * RG.z };
      var hp = r.headPos;
      var hx = hp ? hp.x : c.x;
      var hy = hp ? hp.y : (c.y + (r.prone ? P.eyeProne : r.crouch ? P.eyeCrouch : P.eyeStand) * RG.y + 0.04 * RG.y);
      var hz = hp ? hp.z : c.z;
      var tHead = rayBox(o, d, hx, hy, hz, HH.x, HH.y, HH.z);
      var tBody = rayBox(o, d, c.x, bcy, c.z, P.radius * RG.x, halfH, P.radius * RG.z);
      var part = null, t = -1;
      /* v8.32: the BODY box is 0.53 half-deep against a torso that is only 0.19
         half-deep — nearly three times the model, inherited from the movement
         capsule. A ray aimed at the head therefore entered the body box before
         it reached the much smaller head box, and `tHead <= tBody` handed the
         shot to the body. Four of eleven rays fired straight down a visible
         head came back 'body' for that reason alone.

         The head box is tight and sits exactly on the rendered head, so if a
         ray passes through it the player HIT THE HEAD, whichever box the ray
         technically entered first. Classification now follows the head box;
         the impact distance still uses the nearest real intersection so the
         effect spawns where the bullet actually landed.

         This does NOT widen the head box. Shots into the shoulders still hit
         only the body box and still read as body. */
      if (tHead >= 0) {
        part = 'head';
        t = (tBody >= 0 && tBody < tHead) ? tBody : tHead;
      } else if (tBody >= 0) {
        t = tBody;
        part = (o.y + d.y * tBody) < (bcy - halfH * 0.25) ? 'legs' : 'body';
      }
      if (t >= 0 && t < best) {
        best = t;
        hit = { type: 'player', t: t, id: id, part: part, point: new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t), vp: [c.x, c.y, c.z] };
      }
    });
    /* ===== v2.13 - A VEHICLE'S HULL IS IN THE WAY =====
       Tested last, against whatever the ray already found. The hull is cover
       for anyone behind it. A RIDER is exposed where the vehicle is open: all
       of a bike or an auto, the glass of a car or a bus (above the sill) — a
       round into the doors meets steel. Nobody inside a sealed hull (the tank)
       can be reached at all. */
    if (typeof Vehicles !== 'undefined' && Vehicles.rayHit) {
      var vh = Vehicles.rayHit(o, d, maxDist);
      if (vh) {
        var ridden = (hit && hit.type === 'player') ? Vehicles.riderOf(hit.id) : null;
        var inThis = !!(ridden && ridden.id === vh.id);
        var exposed = inThis && !vh.sealed && hit.point.y >= vh.sillY;
        if (!exposed && (inThis || !hit || vh.t < hit.t)) hit = { type: 'vehicle', t: vh.t, id: vh.id, point: vh.point };
      }
    }
    return hit;
  }

  /* ===== v2.9 - VISOR L2: THE ROUND FINDS THE ENEMY =====
     Rahul: "shoot kare toh bullet auto locate karke enemy ko hit kar de upto
     50m ... opponent ko pata bhi nahi chalega." While the L2 visor is worn
     (per life), a GUN's shot is steered onto the enemy nearest the
     crosshair among those (a) alive and hostile, (b) within GEAR.visor2.range,
     (c) within coneDeg of where you are looking, and (d) in CLEAR SIGHT — the
     steered ray must reach that player before any wall. A target behind cover
     is not found: through-wall kills would be an aimbot nobody can answer.
     Nothing is sent or shown to the target. Never on a map whose crates
     exclude it (the Killhouse) — a stale flag there does nothing. */
  function visorAim(o, w) {
    if (!visor2 || !w || w.type === 'melee' || w.flame) return null;
    var mapId = (typeof World !== 'undefined' && World.builtMap) || 'urban';
    var mm = CFG.MAPS[mapId] || {};
    if (mm.crateExclude && mm.crateExclude.indexOf('visor2') >= 0) return null;
    var V = CFG.GEAR.visor2 || { range: 50, coneDeg: 70 };
    var look = camera.getWorldDirection(new THREE.Vector3());
    var cosMax = Math.cos((V.coneDeg / 2) * Math.PI / 180);
    var best = null, bestCos = -2;
    Net.eachRemote(function (id, r) {
      if (!r.alive || (Net.isAlly && Net.isAlly(id)) || !r.renderPos) return;
      var c = r.renderPos;
      /* v2.9.1: the HEAD when V.head (the cached head mesh position, the
         same one castRay tests), the chest otherwise */
      var tgt = (V.head && r.headPos) ? new THREE.Vector3(r.headPos.x, r.headPos.y, r.headPos.z)
        : new THREE.Vector3(c.x, c.y + (r.prone ? 0 : 0.15), c.z);
      var dv = tgt.clone().sub(o), dist = dv.length();
      if (dist > V.range || dist < 0.3) return;
      dv.normalize();
      var cs = dv.dot(look);
      if (cs < cosMax || cs <= bestCos) return;
      var h = castRay(o, dv, dist + 1.5);
      if (!h || h.type !== 'player' || h.id !== id) return;   // a wall or another body is first
      best = dv; bestCos = cs;
    });
    return best;
  }
  function fireBullet(w) {
    var E2 = eff(current);
    var sp = (Input.aim ? E2.ads : E2.spread) * (PlayerCtl.prone ? 0.4 : PlayerCtl.crouch ? 0.6 : 1);
    var seatK2 = ridingPenalty();   /* v2.13.1: a scoped rifle from a seat is fired unscoped and it shows */
    if (seatK2) sp = E2.spread * seatK2;
    var vA = visorAim(camera.position, w);   /* v2.9 */
    var d2 = vA ? vA.clone() : rayDir(sp, new THREE.Vector3());
    bullets.push({ pos: camera.position.clone(), vel: d2.multiplyScalar(w.bulletSpeed),
      drop: w.bulletDrop, life: 0, w: current, trc: w.trc || 0xffe2b0 });
    var mzB = muzzleWorld(tmpV2).clone();
    if (!E2.noFlash) FX.muzzle(mzB, true, current, camera.getWorldDirection(tmpMz));   /* v2.22: this gun's flash */
    Net.sendShoot({ w: current, o: [mzB.x, mzB.y, mzB.z], dir: [0, 0, 0], sup: E2.quiet ? 1 : 0 });
  }

  /* ===== v2.22 - THE FLAMETHROWER FIRES A STREAM, NOT A RAY =====
     One shot of it (ten a second) is a moment of a jet of fire `range` metres long. EVERYBODY hostile who is
     inside its cone, within its reach, and not behind something takes that shot — "30m tak saare enemy".
     Each is claimed to the server once per shot (which holds the gun's cadence per victim and decides what
     the shot costs). The jet stops at the first wall: nothing behind a wall is touched, and that is where the
     fire splashes. What you SEE is FX.flameJet, fed every frame the trigger is down (update) so the stream
     follows the hand between shots. */
  var flameUntil = 0, _flD = new THREE.Vector3(), _flT = new THREE.Vector3();
  function flameAim() {
    var o = camera.position, d = camera.getWorldDirection(_flD), w = CFG.WEAPONS[current];
    var wh = World.rayHit(o, d, w.range);
    return { o: o, d: d, stop: wh ? Math.max(0.6, wh.t !== undefined ? wh.t : o.distanceTo(wh.point)) : w.range };
  }
  function fireFlame(w) {
    var A = flameAim(), o = A.o.clone(), d = A.d.clone(), cone = (w.cone || 7) * Math.PI / 180, hits = 0;
    Net.eachRemote(function (id, r) {
      if (!r.alive || (Net.isAlly && Net.isAlly(id)) || !r.renderPos) return;
      var c = r.renderPos;
      _flT.set(c.x - o.x, c.y + (r.prone ? -0.3 : 0.1) - o.y, c.z - o.z);
      var dist = _flT.length();
      if (dist > w.range + 0.6 || dist > A.stop + 1.2 || dist < 0.05) return;
      /* inside the cone — a body is half a metre wide, so up close the cone is as wide as the body */
      var ang = Math.acos(Math.max(-1, Math.min(1, _flT.dot(d) / dist)));
      if (ang > cone + Math.atan2(0.55, dist)) return;
      /* and in the open: the first thing between the nozzle and them is them */
      var dv = _flT.clone().multiplyScalar(1 / dist), wb = World.rayHit(o, dv, dist);
      if (wb && (wb.t !== undefined ? wb.t : o.distanceTo(wb.point)) < dist - 0.7) return;
      hits++;
      Net.sendHit({ victim: id, w: current, part: 'body', pellets: 1, vp: [c.x, c.y, c.z] });
    });
    /* a hunter drone in the stream burns too: a shot's worth each shot (a second of flame brings one down) */
    if (typeof Pickups !== 'undefined' && Pickups.droneTargets) {
      Pickups.droneTargets().forEach(function (dr) {
        _flT.set(dr.pos.x - o.x, dr.pos.y - o.y, dr.pos.z - o.z);
        var dd = _flT.length();
        if (dd > w.range + 0.6 || dd > A.stop + 1.2 || dd < 0.05) return;
        if (Math.acos(Math.max(-1, Math.min(1, _flT.dot(d) / dd))) > cone + Math.atan2(dr.r || 0.42, dd)) return;
        hits++; Net.droneHit(dr.id, w.dmg);
      });
    }
    /* a vehicle in the stream takes it on the hull, as before (the server's table) */
    if (typeof Vehicles !== 'undefined' && Vehicles.rayHit) { var vh = Vehicles.rayHit(o, d, A.stop); if (vh) Vehicles.report(vh.id, current, 1); }
    var mz = muzzleWorld(tmpV2).clone();
    flameUntil = performance.now() + 140;
    FX.flameJet('me', mz, d, w.range, A.stop, true);
    Net.sendShoot({ w: current, o: [mz.x, mz.y, mz.z], dir: [0, 0, 0], sup: 0 });
    return hits;
  }

  function fireHitscan(w) {
    var pellets = w.pellets || 1;
    var E = eff(current);
    var aiming = Input.aim && w.type !== 'melee';
    var spread = aiming ? E.ads : E.spread;
    var seatK = ridingPenalty();   /* v2.13.1: from a vehicle seat — hip spread times the seat's penalty, nothing else */
    if (seatK) spread = E.spread * seatK;
    else {
      if (PlayerCtl.moveState === 2) spread *= 2.6;
      else if (PlayerCtl.moveState === 1) spread *= 1.5;
      if (!PlayerCtl.grounded) spread *= 2.2;
      if (PlayerCtl.prone) spread *= 0.55;
      else if (PlayerCtl.crouch) spread *= 0.75;
    }

    var o = camera.position.clone();
    var mz = muzzleWorld(tmpV2).clone();
    var perVictim = {};
    var perHull = {};   /* v2.13: rounds that met a vehicle this shot */
    /* v1.0b: a flame weapon has a HARD reach — the stream ends at w.range,
       there is no 400 m ray behind it — and draws fire, not a tracer. */
    var reach = 400;   /* (v2.22: the flamethrower no longer comes through here — fireFlame) */
    var vAim = visorAim(o, w);   /* v2.9: the L2 visor steers every pellet */
    for (var i = 0; i < pellets; i++) {
      var d = vAim ? vAim.clone() : rayDir(spread, new THREE.Vector3());
      var hit = castRay(o, d, reach);
      /* v1.0l: the helicopter is a target. If the ray meets its fuselage before
         anything else, the round stops there and the server is told.
         v1.0s (Rahul: "from the helicopter the opponent can't be killed, and
         vice versa"): two holes in this test ate every such shot. A RIDER's
         ray starts INSIDE the hull box, and a box test from inside returns the
         exit point — so the rider's own hull swallowed their rounds. And the
         exemption for a player hit checked a field (`remote`) that player hits
         never carried, so a ground shot at the rider through the open door
         "hit the hull" in front of them. Now: nobody aboard tests the hull,
         and a PLAYER hit always beats the hull. */
      /* v1.0y: a rider's rounds DO test the hull — of the other machine; Heli.rayHit
         excludes the one they stand in */
      if (typeof Heli !== 'undefined' && Heli.active && Heli.active()) {
        var hh = Heli.rayHit(o, d, reach);
        /* v1.0u: the hull COVERS the riders. A shot that reaches a rider must
           enter through an open side (between the hip rail and the roof); one
           that would arrive through the floor, roof, nose or tail meets the
           hull instead. Tough, not impossible: the door band is the shot. */
        /* v1.0v: a rider is untouchable while the machine flies — a shot at them
           is a shot at the hull, whatever door it comes through */
        var riderTarget = hit && hit.type === 'player' && Heli.isRiderId && Heli.isRiderId(hit.id);
        if (hh && (!hit || hh.t < hit.t || riderTarget) && !(hit && hit.type === 'player' && hh.opening && !riderTarget)) {
          var hEnd = hh.point;
          FX.tracer(mz, hEnd, w.trc, current); FX.impact(hEnd, d.clone().negate());
          /* v1.0x: guns CHIP the hull again — the server's per-weapon table (AKM 15,
             M4 12, snipers 20, shotguns 0). A hitmarker only when something came off. */
          Net.hitHeli(current, hh.idx, function (res) {
            if (res && res.ok && res.dmg > 0) UI.hitmarker(res.a2a);          // v1.0y: the heavy marker for air-to-air
            if (res && res.destroyed) UI.toast('HELICOPTER DOWN \u00b7 ' + (res.n | 0) + ' aboard');
          });
          continue;
        }
      }
      var end = hit ? hit.point : o.clone().addScaledVector(d, 120);
      FX.tracer(mz, end, w.trc, current);   /* v2.22: a round that travels — and what it does on arrival waits for it (effects.js) */
      if (hit && hit.type === 'drone') {
        FX.impact(hit.point); AudioSys.impact(hit.point);
        Net.droneHit(hit.id, CFG.WEAPONS[current].dmg);
      }
      if (hit && hit.type === 'world') { FX.impact(hit.point, d.clone().negate()); AudioSys.impact(hit.point); }
      if (hit && hit.type === 'vehicle') { FX.impact(hit.point); AudioSys.impact(hit.point); perHull[hit.id] = (perHull[hit.id] || 0) + 1; }   /* v2.13 */
      if (hit && hit.type === 'player') {
        FX.bloodPuff(hit.point);
        AudioSys.flesh(hit.point);
        var pv = perVictim[hit.id] || (perVictim[hit.id] = { pellets: 0, part: 'legs', vp: hit.vp });
        pv.pellets++;
        if (hit.part === 'head') pv.part = 'head';
        else if (hit.part === 'body' && pv.part === 'legs') pv.part = 'body';
      }
    }
    for (var id in perVictim) {
      var pv2 = perVictim[id];
      Net.sendHit({ victim: id, w: current, part: pv2.part, pellets: pv2.pellets, vp: pv2.vp });
    }
    for (var hullId in perHull) Vehicles.report(+hullId, current, perHull[hullId]);   /* v2.13: the server decides what the hull lost */
    if (!E.noFlash) FX.muzzle(mz, true, current, camera.getWorldDirection(tmpMz));   /* v2.22: this gun's flash */
    Net.sendShoot({ w: current, o: [mz.x, mz.y, mz.z], dir: [0, 0, 0], sup: E.quiet ? 1 : 0 });
  }

  function fireMelee(w) {
    var o = camera.position.clone();
    var d = camera.getWorldDirection(new THREE.Vector3());
    var hit = castRay(o, d, w.range);
    meleeAnim = 1;
    AudioSys.shot('knife', null);
    if (hit && hit.type === 'player') {
      FX.bloodPuff(hit.point);
      AudioSys.flesh(hit.point);
      Net.sendHit({ victim: hit.id, w: 'knife', part: 'body', pellets: 1, vp: hit.vp });
    } else if (hit) { FX.impact(hit.point); }
  }

  function fireRocket(w) {
    var o = muzzleWorld(new THREE.Vector3()).clone();
    var E2 = eff(current);
    var d = rayDir(Input.aim ? E2.ads : E2.spread, new THREE.Vector3());
    var v = d.multiplyScalar(w.projSpeed);
    /* v1.0x: the SEEKER locks the nearest airborne machine in range at launch;
       the round steers at it (updateProjectiles). No machine: a plain rocket. */
    /* v2.0: the RPG-L homes too, but only on a machine INSIDE its lockRange
       (130 m) at the moment of firing — "the heli should be in the radius of
       the rpg otherwise it won't shoot it down". Outside it, or with no
       machine up, the round is a plain rocket. lockTurn is how hard the round
       may steer (rad/s-ish gain). The seeker keeps its 320 m reach. */
    var lock = (w.homing && typeof Heli !== 'undefined' && Heli.lockTarget) ? Heli.lockTarget(o, w.lockRange || 320) : null;
    var pr = spawnRocket(o, v, true);
    if (pr && w.homing && lock) { pr.kind = 'seeker'; pr.lockIdx = lock.idx; pr.turn = w.lockTurn || 6; UI.toast('LOCKED \u00b7 helicopter ' + (lock.idx === 0 ? 'A' : 'B') + ' \u00b7 ' + Math.round(lock.dist) + ' m'); }
    else if (pr && w.homing && w.lockRange < 200) UI.toast('No helicopter within ' + (w.lockRange | 0) + ' m \u00b7 unguided');
    Net.sendProj({ type: 'rocket', o: [o.x, o.y, o.z], v: [v.x, v.y, v.z] });
    FX.muzzle(o, true);
    FX.shake(0.25);
  }

  function tryFire() {
    var w = CFG.WEAPONS[current], a = ammo[current];
    var t = performance.now();
    if (t < nextFireAt || t < switchUntil || t < boltUntil || !PlayerCtl.alive) return;
    /* v9.5: the drone slot launches instead of firing. Intercepted here, before
       any ammo, spread or recoil logic, because none of it applies — it has no
       magazine and no bullet. The cooldown stops a held mouse button emptying
       the whole stock in one frame. */
    if (w.type === 'drone') {
      nextFireAt = t + 700;
      launchDrone();
      return;
    }
    /* v15.0 (fix 1): same intercept for the EMP slot. */
    if (w.type === 'emp') {
      nextFireAt = t + 700;
      useEmp();
      return;
    }
    /* v1.0b: and for the C4 slot. */
    if (w.type === 'c4') {
      nextFireAt = t + 700;
      plantBomb();
      return;
    }
    if (isReloading()) {
      if (w.shellReload && a.mag > 0) { reloadUntil = 0; reloadingShell = false; UI.setReloading(false); } // pump: interrupt shell reload
      else return;
    }
    if (w.type !== 'melee') {
      if (a.mag <= 0) {
        AudioSys.dryFire(current);
        if (a.reserve > 0) startReload();
        nextFireAt = t + 250;
        return;
      }
      a.mag--;
    }
    nextFireAt = t + 60000 / w.rpm;
    kick = 1;
    /* v2.16.1: v2.16.0 passed `aiming` here — a name that exists in update() and
       fireHitscan() but NOT in this function. Every trigger pull threw before the
       round left: the magazine went down and nothing was fired. */
    if (w.type !== 'melee') recoilPunch(w, !!Input.aim);
    var EF = eff(current);
    // Pattern recoil: vertical kick + horizontal drift that wanders as a burst grows.
    recoilAccum += EF.recoil;
    // Record the EXACT kick applied so recovery can hand back the same amount.
    // Previously recoilAccum only tracked EF.recoil while the pitch actually
    // moved by ~1.025x that, and recovery returned 55% of the tracked figure —
    // so ~47% of every burst's climb was permanent, and yaw drift was never
    // returned at all. That is the "never recovers to centre" bug.
    var kp = EF.recoil * (0.9 + Math.random() * 0.25);
    var ky = ((Math.random() - 0.5) + EF.drift * 0.5 * Math.sin(recoilAccum * 24)) * EF.recoil * 0.5;
    PlayerCtl.pitch += kp; recPitch += kp;
    PlayerCtl.yaw += ky;   recYaw += ky;

    if (w.type === 'melee') fireMelee(w);
    else if (w.type === 'rocket') { AudioSys.shot(current, null); fireRocket(w); }   /* v2.16: the Seeker has its own launch */
    else {
      AudioSys.shot(current, null, { supp: EF.quiet, last: a.mag === 0 });   /* v2.16: `last` is the Garand's ping */
      if (w.flame) fireFlame(w);            /* v2.22: a stream of fire — no round, no brass */
      else if (w.bullet) fireBullet(w); else fireHitscan(w);
      // brass ejection from the port, thrown to the shooter's right
      var ep = tmpV.set(0.3, -0.16, -0.35).applyQuaternion(camera.getWorldQuaternion(tmpQ)).add(camera.position);
      var right = new THREE.Vector3(1, 0, 0).applyQuaternion(tmpQ);
      if (!w.flame) FX.shell(ep, right, PlayerCtl.pos.y - 0.93);
      if (w.type === 'bolt') { boltUntil = t + w.boltTime * 1000; setTimeout(function () { AudioSys.bolt(null); }, 260); }
      if (w.type === 'pump') { pumpAnim = 1; setTimeout(function () { AudioSys.bolt(null); }, 130); }
      if (current === 'pistol') slideAnim = 1;
    }
    UI.setWeapon(w.label, a.mag, a.reserve, throwsLeft);
    if (w.type !== 'melee' && a.mag === 0 && a.reserve > 0) setTimeout(startReload, w.type === 'pump' ? 400 : 220);
  }

  // ---------- throwables ----------
  function hurl(type, fuse) {
    var d = camera.getWorldDirection(new THREE.Vector3());
    /* v2.17: from a seat the camera is the chase camera, metres behind and
       above the vehicle. The grenade leaves the RIDER's hand (the same point
       a rider's rounds leave from, a little higher to clear the sill) and
       keeps the vehicle's speed — thrown ahead at 60 km/h it lands ahead. */
    var veh = myVehicle();
    var o = veh ? Vehicles.muzzle(new THREE.Vector3(), d) : camera.position.clone();
    if (veh) o.y += 0.25;
    var spec = CFG.THROWS[type];
    var v = d.multiplyScalar(spec.throwVel).add(new THREE.Vector3(0, 2.6, 0));
    if (veh) { v.x += Math.sin(veh.ry) * (veh.sp || 0); v.z -= Math.cos(veh.ry) * (veh.sp || 0); }
    else { v.x += PlayerCtl.vel.x * 0.4; v.z += PlayerCtl.vel.z * 0.4; }
    spawnGrenade(type, o, v, true, fuse);
    Net.sendThrow({ type: type, o: [o.x, o.y, o.z], v: [v.x, v.y, v.z], f: fuse });
    AudioSys.whoosh(null);
    refreshHud();
  }
  function throwGrenade(type) {
    if (!PlayerCtl.alive || throwsLeft[type] <= 0 || cooking) return;
    if (type === 'frag' && CFG.THROWS.frag.cook) { startCook(); return; }
    throwsLeft[type]--;
    AudioSys.pinPull(null);
    hurl(type, undefined);
  }
  // Hold G to cook a frag — release to throw with the remaining fuse.
  // Hold it too long and it detonates in your hands.
  function startCook() {
    if (!PlayerCtl.alive || cooking || throwsLeft.frag <= 0) return;
    throwsLeft.frag--;
    cooking = { end: performance.now() + CFG.THROWS.frag.fuse * 1000, beeped: 99 };
    AudioSys.pinPull(null);
    UI.setCooking(true, 1);
    refreshHud();
  }
  function releaseCook() {
    if (!cooking) return;
    var remain = Math.max(0.12, (cooking.end - performance.now()) / 1000);
    cooking = null;
    UI.setCooking(false, 0);
    hurl('frag', remain);
  }

  function grenadeMesh(type) {
    if (type === 'molotov') {
      var mg = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.2, 8),
        new THREE.MeshLambertMaterial({ color: 0x2e5b34, transparent: true, opacity: 0.9 }));
      mg.add(body);
      var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.08, 8),
        new THREE.MeshLambertMaterial({ color: 0x2e5b34 }));
      neck.position.y = 0.13; mg.add(neck);
      var rag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.05),
        new THREE.MeshBasicMaterial({ color: 0xff9a3a }));
      rag.position.y = 0.2; mg.add(rag);
      return mg;
    }
    var c = type === 'frag' ? 0x3a4a34 : type === 'smoke' ? 0x777d84 : 0x8a8258;
    var m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), mat(c));
    m.castShadow = true;
    return m;
  }
  /* ===== v2.19 - WHERE THE BOTTLE BREAKS =====
     Rahul: "the fire should be real and damaging on all the modes."
     Every client that watched the bottle fly shows it BREAK: glass, and fire
     thrown out along the ground. The fire that then burns there is not this
     file's any more. The thrower's client tells the server where the bottle
     broke (Net.burn), the server lights it (Hazards.burn), and everybody —
     the thrower included — draws the fire when the server says 'fireZone'.
     So the fire is in one place for everyone, it burns whoever stands in it
     at the server's rate, and it does not go out because its thrower died.
     Burning fuel runs DOWN: a bottle that breaks on a wall sets fire to the
     ground at the foot of it, which is where the people are. */
  var _mfDown = null, _mfFrom = null;
  function igniteFire(p) {
    var spec = CFG.THROWS.molotov, at = p.pos.clone();
    if (World.rayHit) {
      if (!_mfDown) { _mfDown = new THREE.Vector3(0, -1, 0); _mfFrom = new THREE.Vector3(); }
      _mfFrom.set(at.x, at.y + 0.3, at.z);
      var fh = World.rayHit(_mfFrom, _mfDown, 14);
      if (fh && fh.point) at.y = fh.point.y;
    }
    if (FX.fireSplash) FX.fireSplash(at, spec.radius);
    AudioSys.impact(p.pos);
    if (p.mine && Net.burn) Net.burn({ p: [at.x, at.y, at.z] });
  }

  function spawnGrenade(type, o, v, mine, fuseOverride) {
    var m = grenadeMesh(type);
    m.position.copy(o); scene.add(m);
    var fuse = (typeof fuseOverride === 'number') ? fuseOverride : CFG.THROWS[type].fuse + 0.35;
    projectiles.push({ kind: 'nade', type: type, pos: o.clone(), vel: v.clone(), fuse: fuse, mesh: m, mine: mine });
  }
  function spawnRocket(o, v, mine) {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 8), mat(0x4a4438));
    body.rotation.x = Math.PI / 2; g.add(body);
    var tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), mat(0x7a2f22));
    tip.position.z = -0.28; g.add(tip);
    g.position.copy(o); g.lookAt(o.clone().add(v));
    scene.add(g);
    var pr = { kind: 'rocket', pos: o.clone(), vel: v.clone(), mesh: g, mine: mine, life: 0 };
    projectiles.push(pr);
    return pr;
  }

  function resolveGrenade(p, dt) {
    p.vel.y -= 12 * dt;
    p.pos.addScaledVector(p.vel, dt);
    var h = 0.11, cs = World.colliders;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (!(p.pos.x - h < c[3] && p.pos.x + h > c[0] && p.pos.y - h < c[4] && p.pos.y + h > c[1] && p.pos.z - h < c[5] && p.pos.z + h > c[2])) continue;
      var pen = [
        c[3] - (p.pos.x - h), (p.pos.x + h) - c[0],
        c[4] - (p.pos.y - h), (p.pos.y + h) - c[1],
        c[5] - (p.pos.z - h), (p.pos.z + h) - c[2]
      ];
      var m = 0; for (var j = 1; j < 6; j++) if (pen[j] < pen[m]) m = j;
      var axis = m >> 1, sign = (m % 2 === 0) ? 1 : -1;
      if (axis === 0) { p.pos.x += pen[m] * sign; p.vel.x *= -0.42; p.vel.y *= 0.75; p.vel.z *= 0.75; }
      if (axis === 1) { p.pos.y += pen[m] * sign; p.vel.y *= -0.38; p.vel.x *= 0.7; p.vel.z *= 0.7; }
      if (axis === 2) { p.pos.z += pen[m] * sign; p.vel.z *= -0.42; p.vel.x *= 0.75; p.vel.y *= 0.75; }
      if (p.vel.lengthSq() > 3) AudioSys.bounce(p.pos);
      /* v9.4 FRAGS DETONATE ON CONTACT.
         Rahul: "grenade shot should be instant as soon as dropped and when
         dropped it should do 100% damage to the area."
         A 2.8 s fuse meant a frag bounced around a room, gave everyone in it a
         second and a half to leave, and usually killed nobody — the throw felt
         like a suggestion. With `impact` it goes off where it lands, which is
         where the thrower aimed it.

         Cooking still works and is now the ONLY way to airburst: hold G and it
         detonates in flight at the end of the cook. That is a skill the weapon
         gains rather than a behaviour it loses. */
      if (p.type && CFG.THROWS[p.type] && CFG.THROWS[p.type].impact && p.fuse > 0.02) {
        p.fuse = 0;
      }
    }
    p.mesh.position.copy(p.pos);
  }

  function detonate(p) {
    if (p.type === 'molotov') { igniteFire(p); return; }
    var pos = p.pos;
    if (p.type === 'frag' || p.kind === 'rocket' || p.kind === 'seeker') {
      var spec = p.kind === 'seeker' ? { dmg: CFG.WEAPONS.seeker.dmg, radius: CFG.WEAPONS.seeker.radius } : p.kind === 'rocket' ? { dmg: CFG.WEAPONS.rocket.dmg, radius: CFG.WEAPONS.rocket.radius } : (CFG.fragSpecFor ? CFG.fragSpecFor(World.builtMap || 'urban') : CFG.THROWS.frag);   /* v2.3: 20 m on arenas */
      FX.explosion(pos, spec.fxRadius || spec.radius);   // v1.0b: a 50 m frag draws a 9 m fireball
      /* v1.0v: my blast destroys enemy mines in its radius — the server decides whose */
      if (p.mine && Net.blast) Net.blast({ p: [pos.x, pos.y, pos.z], w: (p.kind === 'seeker' || p.kind === 'rocket') ? 'rocket' : 'frag' });
      AudioSys.explosion(pos.distanceTo(camera.position) < 3 ? null : pos, true);
      if (p.mine) explosionDamage(pos, spec.radius, spec.dmg, (p.kind === 'seeker' ? 'seeker' : p.kind === 'rocket' ? 'rocket' : 'frag'));
      selfExplosionFeedback(pos, spec.fxRadius || spec.radius);
    } else if (p.type === 'smoke') {
      FX.smokeCloud(pos, CFG.THROWS.smoke.dur);
      AudioSys.impact(pos);
    } else if (p.type === 'flash') {
      FX.explosion(pos, 1.2);
      AudioSys.shot('pistol', pos);
      flashCheck(pos);
    }
  }
  function explosionDamage(center, radius, maxDmg, weaponName) {
    /* v2.18 (Rahul: a grenade "doesnt damage the player inside the car"): a
       frag's blast is taken by the HULL of a vehicle it goes off beside (the
       server's, from Net.blast) and by nobody aboard one — so no claim is
       sent for a rider, and none for yourself in a seat. The server refuses
       them anyway; not sending them keeps a false hitmarker off the screen. */
    var fragRule = weaponName === 'frag' && typeof Vehicles !== 'undefined';
    Net.eachRemote(function (id, r) {
      if (!r.alive) return;
      if (fragRule && Vehicles.isRider && Vehicles.isRider(id)) return;
      var d = r.renderPos.distanceTo(center);
      if (d > radius) return;
      /* v9.4 FULL DAMAGE ACROSS THE RADIUS.
         The linear falloff meant a frag landing at a player's feet killed them
         and the same frag two metres away did 70 — so the difference between a
         great throw and an average one was invisible, and the weapon read as
         weak. Rahul asked for 100% inside the radius, and that is a coherent
         design: the skill moves entirely into WHERE it lands, and the 7 m
         circle becomes a place you must not be standing.

         Line of sight still matters — a wall between you and the blast keeps
         the 0.25 multiplier, so cover is the counter-play rather than distance.
         Falloff is retained for the ROCKET, which is a direct-fire weapon with
         its own aiming skill and does not need the same treatment. */
      var spec2 = (weaponName === 'frag' && CFG.fragSpecFor) ? CFG.fragSpecFor(World.builtMap || 'urban') : CFG.THROWS[weaponName];   /* v2.3 */
      var flat = spec2 && spec2.flatDamage;
      var dmg;
      /* v1.0b: THE TWO-BAND FRAG. Rahul: "up to 20 m instant kill, 20-50 m
         50% health down." Inside killRadius the full number (the server reads
         a full-damage claim as pointBlank — a guaranteed kill through vest,
         helmet and shield); out to `radius`, outerDmg. Cover still cuts either
         to a quarter. Bots resolve theirs by the same rule in bots.js. */
      if (spec2 && spec2.killRadius) dmg = d <= spec2.killRadius ? maxDmg : (spec2.outerDmg || maxDmg * (1 - d / radius));
      else dmg = flat ? maxDmg : maxDmg * (1 - d / radius);
      if (World.losBlocked(center.clone().add(new THREE.Vector3(0, 0.25, 0)), r.renderPos)) dmg *= 0.25;
      if (dmg > 1) Net.sendHit({ victim: id, w: weaponName, dmg: dmg, part: 'body', vp: [r.renderPos.x, r.renderPos.y, r.renderPos.z] });
    });
    // self-damage
    var selfR = (CFG.THROWS[weaponName] && CFG.THROWS[weaponName].selfRadius) || radius;   // v1.0b: the OLD 7 m for your own frag
    var sd = PlayerCtl.pos.distanceTo(center);
    if (PlayerCtl.alive && sd < selfR && !(fragRule && myVehicle())) {
      /* Self-damage keeps the falloff even when the weapon is flat. Standing at
         the edge of your own frag should hurt, not delete you — a flat 100 here
         would make every close throw a suicide and nobody would ever use it. */
      var dmg2 = maxDmg * (1 - sd / selfR);
      if (World.losBlocked(center.clone().add(new THREE.Vector3(0, 0.25, 0)), PlayerCtl.pos)) dmg2 *= 0.25;
      if (dmg2 > 1) Net.sendHit({ victim: Net.myId(), w: weaponName, dmg: dmg2, part: 'body', vp: [PlayerCtl.pos.x, PlayerCtl.pos.y, PlayerCtl.pos.z] });
    }
  }
  function selfExplosionFeedback(pos, radius) {
    var d = camera.position.distanceTo(pos);
    if (d < radius * 2) FX.shake(0.5 * (1 - d / (radius * 2)));
  }
  function flashCheck(pos) {
    var spec = CFG.THROWS.flash;
    var d = camera.position.distanceTo(pos);
    if (d > spec.radius || !PlayerCtl.alive) return;
    if (World.losBlocked(pos, camera.position)) return;
    var toBlast = pos.clone().sub(camera.position).normalize();
    var fwd = camera.getWorldDirection(tmpV);
    var facing = fwd.dot(toBlast);
    var base = 1 - d / spec.radius;
    var intensity = base * (facing > 0.1 ? 1 : 0.3);
    FX.flashbang(Math.min(1, intensity * 1.4));
  }

  function updateProjectiles(dt) {
    for (var i = projectiles.length - 1; i >= 0; i--) {
      var p = projectiles[i];
      if (p.kind === 'nade') {
        resolveGrenade(p, dt);
        if (p.type === 'molotov') { // shatters on first surface contact
          if (p.prevVy !== undefined && p.prevVy < -0.5 && p.vel.y > p.prevVy + 0.4) p.fuse = 0;
          p.prevVy = p.vel.y;
        }
        p.fuse -= dt;
        if (p.fuse <= 0) { detonate(p); scene.remove(p.mesh); projectiles.splice(i, 1); }
      } else { // rocket
        p.life += dt;
        /* v1.0x: the SEEKER steers at the machine it locked on launch — the
           machine's CURRENT pose, so a turn does not shake it */
        if (p.kind === 'seeker' && p.lockIdx !== undefined && typeof Heli !== 'undefined') {
          var mL = Heli.machines()[p.lockIdx], pL = mL && mL.pose();
          if (pL) { var want = tmpV.set(pL.x - p.pos.x, pL.y + 1.6 - p.pos.y, pL.z - p.pos.z).normalize(); var spd = p.vel.length(); p.vel.lerp(want.multiplyScalar(spd), Math.min(1, dt * (p.turn || 6))).setLength(spd); }
        }
        var step = p.vel.length() * dt;
        var dir = tmpV.copy(p.vel).normalize();
        var wh = World.rayHit(p.pos, dir, step + 0.15);
        var hitPlayer = false;
        var rocketV = myVehicle();
        Net.eachRemote(function (id, r) {
          if (hitPlayer || !r.alive) return;
          if (p.mine && rocketV && Vehicles.riderOf(id) === rocketV) return;   /* v2.13.1: my own rocket does not go off on the passenger beside me */
          if (r.renderPos.distanceTo(p.pos) < 0.85) hitPlayer = true;
        });
        /* v1.0t: the ONE thing that hurts the helicopter's hull. A rocket that
           meets the fuselage this step detonates there and tells the server
           (hitHeli with the rocket's own id: class damage 300). A rider's own
           rocket never tests the hull it is standing in. */
        var hitHeli = false;
        if (p.mine && typeof Heli !== 'undefined' && Heli.active && Heli.active()) {   /* v1.0y: own machine excluded inside rayHit */
          var hhR = Heli.rayHit(p.pos, dir, step + 0.6);
          if (hhR) { hitHeli = true; p.pos.copy(hhR.point).addScaledVector(dir, -0.3); Net.hitHeli(p.kind === 'seeker' ? 'seeker' : 'rocket', hhR.idx, function (res) { if (res && res.destroyed) UI.toast('HELICOPTER DOWN \u00b7 ' + (res.n | 0) + ' aboard'); else if (res && res.ok) UI.hitmarker(false); }); }
        }
        /* v2.13: a rocket that meets a vehicle goes off on the hull and the server is told */
        var hitVeh = false;
        if (p.mine && typeof Vehicles !== 'undefined' && Vehicles.rayHit) {
          var vhR = Vehicles.rayHit(p.pos, dir, step + 0.6);
          if (vhR && (!wh || vhR.t < wh.t)) { hitVeh = true; p.pos.copy(vhR.point).addScaledVector(dir, -0.3); Vehicles.report(vhR.id, p.kind === 'seeker' ? 'seeker' : 'rocket', 1); }
        }
        if (wh || hitPlayer || hitHeli || hitVeh || p.life > 6) {
          if (wh && !hitHeli && !hitVeh) p.pos.copy(wh.point).addScaledVector(dir, -0.05);
          detonate(p); scene.remove(p.mesh); projectiles.splice(i, 1);
        } else {
          p.pos.addScaledVector(dir, step);
          p.mesh.position.copy(p.pos);
        }
      }
    }
  }

  // ---------- per-frame ----------
  var lockCheckAt = 0;
  function update(dt) {
    var w = CFG.WEAPONS[current];
    var E = eff(current);
    var t = performance.now();
    /* v2.9: the L2 visor's LOCK — the same test the shot uses, ten times a second */
    if (t >= lockCheckAt) {
      lockCheckAt = t + 100;
      if (UI.setLock) UI.setLock(!!(visor2 && PlayerCtl.alive && visorAim(camera.position, w)));
    }

    if (reloadUntil > 0 && t >= reloadUntil) { reloadUntil = 0; finishReload(); }

    // simulated sniper rounds: per-frame segment march with gravity drop
    for (var bi = bullets.length - 1; bi >= 0; bi--) {
      var BL = bullets[bi];
      BL.life += dt;
      if (BL.life > 2.2) { bullets.splice(bi, 1); continue; }
      var stepLen = Math.max(0.001, BL.vel.length() * dt);
      var bdir = BL.vel.clone().multiplyScalar(1 / BL.vel.length());
      var bhit = castRay(BL.pos, bdir, stepLen);
      var bend = BL.pos.clone().addScaledVector(bdir, bhit ? bhit.t : stepLen);
      if (FX.streak) FX.streak(BL.pos, bend, BL.w); else FX.tracer(BL.pos, bend, BL.trc);   /* v2.22: the piece it covered this frame */
      if (bhit) {
        if (bhit.type === 'drone') {
          FX.impact(bhit.point); AudioSys.impact(bhit.point);
          Net.droneHit(bhit.id, CFG.WEAPONS[BL.w].dmg);
        } else if (bhit.type === 'player') {
          FX.bloodPuff(bhit.point);
          AudioSys.flesh(bhit.point);
          Net.sendHit({ victim: bhit.id, w: BL.w, part: bhit.part, pellets: 1, vp: bhit.vp });
        } else {
          FX.impact(bhit.point);
          AudioSys.impact(bhit.point);
          if (bhit.type === 'vehicle') Vehicles.report(bhit.id, BL.w, 1);   /* v2.13 */
        }
        bullets.splice(bi, 1);
        continue;
      }
      BL.pos.copy(bend);
      BL.vel.y -= BL.drop * dt;
    }

    /* v2.19: a molotov's fire burns on the server now (Hazards.burn) — no burn ticks are claimed from here */

    // grenade cooking
    if (cooking) {
      var leftS = (cooking.end - t) / 1000;
      UI.setCooking(true, Math.max(0, leftS / CFG.THROWS.frag.fuse));
      var sec = Math.ceil(leftS);
      if (sec < cooking.beeped) { cooking.beeped = sec; if (sec > 0) AudioSys.uiClick(); }
      if (leftS <= 0) { // cooked too long — it goes off in your hands
        cooking = null;
        UI.setCooking(false, 0);
        var o = camera.position.clone();
        spawnGrenade('frag', o, new THREE.Vector3(0, 0.4, 0), true, 0.02);
        Net.sendThrow({ type: 'frag', o: [o.x, o.y, o.z], v: [0, 0.4, 0], f: 0.02 });
      }
    }

    if (triggerDown && (w.type === 'auto')) tryFire();
    if (semiQueued) { semiQueued = false; tryFire(); }

    /* Recoil recovery: once the burst ends, hand back CFG.RECOIL.recover of the
       exact kick that was applied — vertical and horizontal — over roughly
       CFG.RECOIL.settleSec. A small residual is intentional so long sprays still
       cost you something; set recover to 1 for a full return to centre. */
    var RC = CFG.RECOIL || { recover: 0.9, settleSec: 0.35, delayMs: 90 };
    if (t > nextFireAt + RC.delayMs && (recPitch !== 0 || recYaw !== 0)) {
      var f = Math.min(1, dt / RC.settleSec);
      var dp = recPitch * f, dy = recYaw * f;
      PlayerCtl.pitch -= dp * RC.recover;
      PlayerCtl.yaw -= dy * RC.recover;
      recPitch -= dp; recYaw -= dy;
      if (Math.abs(recPitch) < 1e-5) recPitch = 0;
      if (Math.abs(recYaw) < 1e-5) recYaw = 0;
      recoilAccum = Math.max(0, recoilAccum - recoilAccum * f);
    }

    // viewmodel motion
    var aiming = Input.aim && PlayerCtl.alive && w.type !== 'melee';
    var scoped = aiming && w.scope;
    var tx = aiming ? 0 : 0.26;
    var ty = aiming ? -0.115 : -0.22;
    var tz = aiming ? -0.34 : -0.5;
    /* ===== v9.12 — DRAWING A BOW DOES NOT BLIND YOU =====
       Reported: "when bow is locked to shoot, it doesn't let the player see
       where to shoot." Correct — every other weapon centres on the screen when
       aimed, because you look down its sights. A bow has no sights and its
       riser is a vertical plank: centring it puts a solid board across the
       middle of the view, which is what the screenshot shows.

       An archer looks PAST the riser, not through it. So the bow shifts left
       and drops when drawn, the way a real anchor point works, leaving the
       aim point clear. The crosshair is unchanged, so where you shoot is
       exactly where you shot before — only the obstruction moves. */
    if (aiming && w.type === 'bow') { tx = -0.20; ty = -0.30; tz = -0.46; }
    if (isReloading()) { ty -= 0.1; }

    /* ===== v9.12 — THE GUN STOPS GOING THROUGH WALLS =====
       Reported as "guns go blank and look inserted in the container or the
       walls", with a screenshot of an MP5 buried in a shipping container.

       The viewmodel is drawn half a metre in front of the camera and has never
       been tested against the world, so standing against anything put the
       barrel inside it — and because the model is drawn after the wall, the
       visible result is a gun that appears to be embedded in geometry.

       The standard fix, and the one every shooter uses: cast a short ray along
       the view direction and, if something is closer than the muzzle, pull the
       weapon back and down toward the chest. It reads as bringing the gun in
       tight against cover, which is what a person does, rather than as the
       weapon clipping. Aim is untouched — the ray that decides where bullets
       go is a separate cast from the camera, so what you hit does not change. */
    /* ===== v10 — THE PROBE NOW MEASURES THE RIGHT LINE, AND ALL OF IT =====
       Still happening in v9.15. Confirmed from Recording_105559: the AK's
       barrel buried in a blue container while the player faces it. The v9.12
       probe above was right in principle and wrong in all three of its
       specifics.

       ONE — IT WAS TOO SHORT. `CLEAR = 1.05` was a typed number, and the
       barrels were never measured. Measured for real (tools/verify-barrel.js):
       the rig sits at z -0.5 hip-firing and muzzleZ runs from -0.22 on the
       pistol to -1.14 on the AWM, so reach is 0.72 m to 1.64 m — and a
       suppressor adds another 0.20 m on top, for 1.84 m. Every wall between
       1.05 m and 1.84 m was invisible to the probe. A constant could not have
       been right for both the pistol and the AWM anyway: one number is either
       too short for the rifle or shoves the pistol back off walls it is
       nowhere near.

       Worth recording WHY the number was never caught: the gates measure
       muzzleZ under a trimmed THREE whose geometries carry no `.parameters`,
       so the measuring loop in viewmodels.js skipped every part and returned
       its -0.7 fallback for all 25 weapons. The gates were reading a constant
       and reporting it as a measurement. tools/_three-stub.js exists to stop
       that recurring.

       TWO — IT POINTED AT THE WRONG PLACE. The cast started at
       `camera.position` and the hip-fire rig is 0.26 m to the RIGHT of it.
       Strafing along a wall on your right put the whole gun inside the wall
       while the ray sailed down the corridor beside it.

       THREE — AND AT THE WRONG HEIGHT. The rig is also 0.22 m BELOW the eye.
       A chest-high container is the exact case in the recording: you look over
       the top of it, the eye ray passes clean above, and the gun is inside it.
       This is why the reported symptom was a container rather than a wall.

       So: two rays, from the eye and from the gun, in a single pass over the
       colliders (World.rayDist2). Two rays cost what one cost before, because
       the array walk is the expensive part and it is now shared.

       Aim is untouched, exactly as in v9.12 — the ray that decides where
       bullets go is a separate cast from the camera in fire(). Moving the
       viewmodel cannot move a shot. */
    var wallT = 1;
    if (World.isBuilt && World.isBuilt() && World.rayDist2) {
      var mdlNow = models[current];
      /* Derived, not typed. |muzzleZ| is this weapon's barrel measured from
         the geometry it is actually built from, |tz| is where the rig sits
         this frame, SUPP is the length a fitted can adds beyond the bore, and
         0.12 is honest margin so the gun stops just short rather than exactly
         flush. A weapon added later is covered without touching this line. */
      var muz = (mdlNow && mdlNow.userData.muzzleZ !== undefined) ? Math.abs(mdlNow.userData.muzzleZ) : 0.70;
      var SUPP = (atts && atts.muzzle) ? 0.20 : 0;
      var CLEAR = Math.abs(tz) + muz + SUPP + 0.12;

      var fwd = camera.getWorldDirection(_vmDir);
      /* Right-hand vector from the view direction. The world's up is +y, so
         right = forward x up, which for a y-up world reduces to this. No
         allocation and no trig — the camera's own basis would need a matrix
         read to get at. */
      var rl = Math.sqrt(fwd.x * fwd.x + fwd.z * fwd.z) || 1;
      var rx = -fwd.z / rl, rz = fwd.x / rl;

      var gx = camera.position.x + rx * tx;
      var gy = camera.position.y + ty;
      var gz = camera.position.z + rz * tx;

      var d = World.rayDist2(
        camera.position.x, camera.position.y, camera.position.z,
        gx, gy, gz,
        fwd.x, fwd.y, fwd.z, CLEAR);
      if (d >= 0) wallT = Math.max(0, Math.min(1, d / CLEAR));
    }
    if (wallT < 1) {
      /* Fully pressed against a surface the gun sits at the chest; at arm's
         length it is untouched, and it moves smoothly between the two. */
      var press = 1 - wallT;
      tx += (aiming ? 0.10 : 0.06) * press;
      ty -= 0.16 * press;
      tz += 0.30 * press;
    }

    var lerp = Math.min(1, dt * 10);
    rig.position.x += (tx - rig.position.x) * lerp;
    rig.position.y += (ty - rig.position.y) * lerp;
    /* v2.16: the stance eases (REC.baseZ); the recoil is added on top, at once */
    recoilStep(dt);
    REC.baseZ += (tz - REC.baseZ) * lerp;
    rig.position.z = REC.baseZ + REC.z;
    rig.rotation.x = REC.up + (isReloading() ? -0.42 : 0) + meleeAnim * -0.9;
    rig.rotation.y = REC.yaw;
    rig.rotation.z = REC.roll + meleeAnim * 0.4;
    kick *= Math.pow(0.02, dt);
    meleeAnim *= Math.pow(0.003, dt);
    pumpAnim *= Math.pow(0.004, dt);
    slideAnim *= Math.pow(0.001, dt);
    /* v13.0 (item 5): the viewmodel is a FIRST-person prop. This line runs
       every frame, so the perspective flag lives IN it — a one-time hide
       would be overwritten on the next update. */
    rig.visible = PlayerCtl.alive && !scoped && firstPerson;

    // part animations on the active model
    var mdl = models[current];
    if (mdl) {
      if (mdl.userData.mag) {
        var off = 0;
        if (isReloading() && !CFG.WEAPONS[current].shellReload && reloadDur > 0) {
          var ph = (t - reloadStartAt) / reloadDur; // 0..1: mag drops out, pauses, seats back
          off = ph < 0.38 ? Math.min(1, ph / 0.3) : (ph < 0.56 ? 1 : Math.max(0, 1 - (ph - 0.56) / 0.3));
        }
        mdl.userData.mag.position.y = mdl.userData.magHome.y - 0.15 * off;
        mdl.userData.mag.rotation.x = -0.35 * off;
      }
      /* v2.22: the flamethrower — its pilot flame gutters, flares when the gun fires, and its gauge reads the tank */
      if (mdl.userData.pilot) {
        var firingF = t < flameUntil, pk = (firingF ? 1.9 : 1) * (0.8 + Math.random() * 0.4);
        mdl.userData.pilot.scale.set(0.07 * pk, 0.09 * pk, 1);
        mdl.userData.pilot.material.opacity = firingF ? 1 : 0.75 + Math.random() * 0.2;
        if (mdl.userData.gauge) { var fuel = Math.max(0, Math.min(1, (ammo[current] ? ammo[current].mag : 0) / (CFG.WEAPONS[current].mag || 100)));
          mdl.userData.gauge.scale.z = Math.max(0.02, fuel); mdl.userData.gauge.position.z = mdl.userData.gaugeHome - (1 - fuel) * mdl.userData.gaugeLen * 0.5;
          mdl.userData.gauge.material.color.setHex(fuel > 0.5 ? 0x4cff7a : fuel > 0.2 ? 0xffc23a : 0xff4a3a); }
      }
      if (mdl.userData.pump) mdl.userData.pump.position.z = mdl.userData.pumpHome.z + 0.1 * pumpAnim;
      if (mdl.userData.slide) mdl.userData.slide.position.z = mdl.userData.slideHome.z + 0.06 * slideAnim;
    }

    /* v2.22: between two shots of the flamethrower the jet is still coming out of the nozzle — follow the hand */
    if (t < flameUntil && CFG.WEAPONS[current].flame && PlayerCtl.alive && FX.flameJet) {
      var FA = flameAim(); FX.flameJet('me', muzzleWorld(tmpV2), FA.d, CFG.WEAPONS[current].range, FA.stop, true);
    }
    updateProjectiles(dt);
    // dynamic crosshair gap from current effective spread + stance
    var chS = aiming ? E.ads : E.spread;
    if (PlayerCtl.moveState === 2) chS *= 2.6; else if (PlayerCtl.moveState === 1) chS *= 1.5;
    if (!PlayerCtl.grounded) chS *= 2.2;
    if (PlayerCtl.prone) chS *= 0.55;
    else if (PlayerCtl.crouch) chS *= 0.75;
    var crossGap = Math.max(3, Math.min(46, 5 + chS * 1300));
    /* v1.0e: the breath meter. Shift while scoped holds it (game.js feeds the
       key through setBreath); the meter drains while held and refills when
       not. Sway is scaled by `steady` while a hold is live. */
    var BR = CFG.GEAR.breath || { holdSec: 4, recoverSec: 5, steady: 0.12, minToStart: 0.25 };
    if (scoped && breathKey && (breathHeld || breath >= BR.minToStart) && breath > 0) {
      breathHeld = true;
      breath = Math.max(0, breath - dt / BR.holdSec);
      if (breath <= 0) breathHeld = false;                 // lungs empty: forced release
    } else {
      breathHeld = false;
      breath = Math.min(1, breath + dt / BR.recoverSec);
    }
    if (UI.setBreath) UI.setBreath(scoped && w.sway ? breath : -1, breathHeld);
    if (scoped && w.sway) {
      var swA = w.sway * (PlayerCtl.prone ? 0.15 : PlayerCtl.crouch ? 0.45 : 1) * (breathHeld ? BR.steady : 1);
      var swT = t * 0.0011;
      camera.rotation.x += (Math.sin(swT * 2.1) + Math.sin(swT * 3.7) * 0.5) * swA;
      camera.rotation.y += (Math.sin(swT * 1.7 + 1.3) + Math.sin(swT * 2.9) * 0.5) * swA;
    }
    lastScoped = scoped;
    /* v13.0 (item 5): perspective switch. The own-body rig and the camera boom
     live in game.js; the only thing WEAPONS owns is whether its first-person
     prop draws. */
  function setFirstPerson(v) { firstPerson = !!v; }

  return {
    setFirstPerson: setFirstPerson, aiming: aiming, scoped: scoped, adsFov: (scoped && zoomFov) ? zoomFov : E.adsFov, speedMult: w.speed, crossGap: crossGap };
  }

  /* v13.0 (item 5): perspective switch. The own-body rig and the camera boom
     live in game.js; the only thing WEAPONS owns is whether its first-person
     prop draws. */
  function setFirstPerson(v) { firstPerson = !!v; }

  return {
    setFirstPerson: setFirstPerson,
    setBreath: function (pressed) { breathKey = !!pressed; },   /* v1.0e: Shift state from game.js */
    breathHeld: function () { return breathHeld; },
    setMines: setMines,
    init: init,
    update: update,
    isReloading: isReloading,   // v7.9: remote players now play a reload pose
    resetLoadout: resetLoadout,
    matchReset: matchReset,
    applyGrant: applyGrant,
    /* v2.22: what the hand holds, for the gates and the films (read-only) */
    _owned: function () { return owned; }, _current: function () { return current; }, _ammo: function (n) { return ammo[n || current] || null; }, _select: function (n) { if (owned[n]) setWeapon(n, true); return current; },
    startCook: startCook,
    releaseCook: releaseCook,
    wheelZoom: function (dir) {
      var w = CFG.WEAPONS[current];
      if (!w.scope || !w.scopeZoom || !lastScoped) return false;
      zoomFov = Math.max(w.scopeZoom[0], Math.min(w.scopeZoom[1], (zoomFov || w.adsFov) - dir * 3));
      return true;
    },
    placeMine: function () {
      if (!PlayerCtl.alive) return;
      if (mineCount <= 0) { UI.toast('No mines left'); return; }
      Net.placeMine({ p: [PlayerCtl.pos.x, PlayerCtl.pos.y, PlayerCtl.pos.z] }, function (res) {
        if (res && res.ok) { mineCount = res.left; UI.toast('Mine armed \u00b7 ' + res.left + ' left'); }
        else UI.toast((res && res.err) || 'Cannot place mine');
        refreshHud();
      });
    },
    /* v9.4 STRIKE DRONE — the client's only job is to ASK. Everything about the
       flight, the target and the kill is decided on the server, because a drone
       outlives the moment its owner is watching it and a third player can shoot
       it down; see server/lib/drones.js. */
    launchDrone: launchDrone,
    launchHunter: launchHunter, launchRecon: launchRecon, useAdrenaline: useAdrenaline,   /* v2.3 */
    droneCount: function () { return droneCount; },
    /* v15.0 */
    useEmp: useEmp,
    empCount: function () { return empCount; },
    setEmps: function (n) {          // rejoin mirror
      empCount = Math.max(0, n | 0); owned.emp = empCount > 0;
      if (owned.emp) ammo.emp = ammo.emp || { mag: 0, reserve: 0 };
    },
    /* v1.0b */
    plantBomb: plantBomb,
    c4Count: function () { return c4Count; },
    setC4: function (n) { c4Count = Math.max(0, n | 0); owned.c4 = c4Count > 0; if (owned.c4) ammo.c4 = ammo.c4 || { mag: 0, reserve: 0 }; },
    dropCurrent: dropCurrent, dropSight: dropSight, dropAttachment: dropAttachment,   /* v1.0v */
    getDetectMs: function () { return eff(current).detectMs; },
    selectByKey: selectByKey,
    cycle: cycle,
    startReload: startReload,
    throwGrenade: throwGrenade,
    spawnGrenade: spawnGrenade,
    spawnRocket: spawnRocket,
    setTrigger: function (down) { triggerDown = down; if (down && CFG.WEAPONS[current].type !== 'auto') semiQueued = true; },
    currentName: function () { return current; },
    isBoltCycling: function () { return performance.now() < boltUntil; }
  };
})();
