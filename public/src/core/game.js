/* main.js — boots Three.js, owns Input + the render loop, and wires the
   match lifecycle. Everything else lives in its own module. */

var Input = {
  fwd: false, back: false, left: false, right: false,
  sprint: false, jump: false, crouch: false,
  leanL: false, leanR: false, aim: false
};

var Game = (function () {
  var renderer, scene, camera, canvas;
  var locked = false;
  var lastT = 0;
  var gameplayBound = false;
  var deathInterval = null;
  var flickerBases = null;
  var baseSens = 0.0023;
  var timerAccum = 0;
  var landDip = 0;
  var tpp = false;                                  // v13.0: third-person view
  var wasRiding = false;                            // v2.13: seated in a vehicle last frame
  var proneFogRef = null, proneFogBase = 0;   /* v2.9: the prone view closes in (see the render loop) */
  var _boomO = null, _boomD = null;                 // v13.1: boom ray scratch (allocated at init)
  var ownAv = null;                                 // v13.0: local body rig (TPP)
  var dressTick = 0, dressKey = null;   /* v2.16: whose sleeves the first-person hands are wearing */
  var ownLast = { x: 0, z: 0 };                     // v13.0: stride derivation
  /* v11.0 black-world guards — see the camguard/drawwatch steps in loop(). */
  var _camSafe = { pos: new THREE.Vector3(0, 3, 0), rx: 0, ry: 0 };
  var _blackFrames = 0, _rebuiltThisMatch = false;
  var _lightFrames = 0, _relitThisMatch = false;   // v12.0 light sentinel latch

  /* v8.30 ERROR SURFACE.

     Before this, a client-side throw was invisible: the console had it, the
     player had a black screen, and the report that came back was "it is
     stuck". Every guard added in this version funnels here, so the actual
     message reaches the screen and the bug becomes reportable instead of
     guessable.

     Rate-limited hard, because the render loop runs at 60Hz and an unlucky
     frame would otherwise queue sixty toasts a second and make things worse
     than the fault it is reporting. Each distinct message is shown once. */
  var seenErrors = {};
  var contextLost = false;      // v9.5: set by the WebGL context handlers
  var currentMapId = 'urban';   // v9.5: needed to rebuild after a context restore

  function reportError(where, err) {
    var msg = (err && err.message) ? err.message : String(err);
    var key = where + '|' + msg;
    if (seenErrors[key]) return;
    seenErrors[key] = true;
    try { console.error('[UrbanStrike:' + where + ']', err); } catch (e) {}
    try { UI.toast(where + ': ' + msg, true); } catch (e) {}
  }

  /* v8.31: run one frame subsystem in isolation. Returns its value, or
     undefined if it threw. Containment is the point — a fault in remote
     avatars must not stop effects ageing, the clock ticking, or the frame
     rendering. Reporting is rate-limited by reportError, so a subsystem that
     fails every frame names itself once. */
  function step(name, fn) {
    try { return fn(); }
    catch (err) { reportError(name, err); }
  }

  // ---------- boot ----------
  function init() {
    canvas = document.getElementById('game-canvas');
    /* ===== v10.6 - THE ONLY RENDERER CHANGE, AND IT IS ONE LINE =====

       `powerPreference` was never set. On a laptop with switchable graphics -
       Intel integrated plus a discrete NVIDIA or AMD - a WebGL context created
       with no preference is handed the INTEGRATED chip. This game has run on
       the weakest GPU in the machine for its entire life.

       v10.5 also raised the pixel ratio cap from 1.75 to 2.0 and added a scaler
       that called setPixelRatio/setSize at runtime. BOTH ARE REVERTED HERE.
       2.0 draws 30% more pixels than 1.75, which on a GPU that was already
       struggling makes frames worse, not better - the opposite of what was
       asked for. And changing the pixel ratio at runtime REALLOCATES THE WHOLE
       DRAWING BUFFER; if the scaler oscillated around its threshold it did that
       every 900 ms, which is a hitch by itself.

       So: the GPU hint stays, because it can only help and costs nothing. The
       resolution is exactly what v9.15 shipped. If the discrete GPU turns out
       to be enough, raising the cap is a one-number experiment to run LATER,
       on its own, with a match played in between. */
    /* ===== v12.0 - IF WEBGL ITSELF IS REFUSED, SAY SO ON SCREEN =====
       `new WebGLRenderer` THROWS when the browser cannot create a context
       (blacklisted driver, exhausted contexts, headless policy). Everything
       after this line — UI.init included — then never ran, which is the one
       remaining way to load into a silent black page with no menu and no
       message. The catch paints a plain-DOM diagnostic (no WebGL needed to
       render text) and rethrows so the console still has the real error. */
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        powerPreference: 'high-performance'
      });
    } catch (glErr) {
      try {
        var died = document.createElement('div');
        died.id = 'gl-denied';
        died.innerHTML = '<b>GRAPHICS UNAVAILABLE</b><br>The browser refused a WebGL context, so the game cannot draw.' +
          '<br>Usual causes: hardware acceleration disabled, a blocked GPU driver, or too many open 3D tabs.' +
          '<br>Enable hardware acceleration / close other 3D tabs, then reload.';
        died.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
          'background:#0d1015;color:#e9e4d8;font:14px/1.9 monospace;text-align:center;z-index:99;letter-spacing:0.06em;padding:24px;';
        document.body.appendChild(died);
      } catch (x) {}
      throw glErr;
    }
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    /* ===== v9.5 — THE BLACK SCREEN =====

       Rahul: "the screen turned out black but some player can see the match but
       can't play it, my screen everything was in black mode, I can move the
       screen but everything was black."

       Every detail there points at one thing: WEBGL CONTEXT LOSS. The camera
       still moves because input, networking and the game loop are plain
       JavaScript and keep running perfectly; the world is black because the GPU
       side has been torn down and every texture, buffer and shader with it. It
       hits ONE player because it is a driver or GPU-memory event on their
       machine — a laptop switching graphics chips, a driver reset, another
       application taking the GPU — not anything the server did.

       Left unhandled, the browser NEVER restores the context: the default
       action of the lost event has to be cancelled for `webglcontextrestored`
       to fire at all. That is why it looked permanent and why leaving the match
       was the only escape.

       So: cancel the default, tell the player what happened instead of leaving
       them staring at nothing, and rebuild the world when the context comes
       back. `contextLost` also gates the render loop, because drawing into a
       dead context throws every frame and buries the console. */
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();               // REQUIRED, or restore never fires
      contextLost = true;
      try { UI.setLoading(true); UI.setLoadingMap('Graphics context lost \u2014 recovering'); } catch (x) {}
      try { console.warn('[UrbanStrike] WebGL context lost'); } catch (x) {}
    }, false);

    canvas.addEventListener('webglcontextrestored', function () {
      contextLost = false;
      try {
        /* Everything on the GPU is gone, so the world has to be built again
           from scratch — reset() first, or the builder appends to a scene graph
           whose buffers no longer exist. */
        World.reset();
        World.buildMap(scene, currentMapId || 'urban');
        if (window.Quality) Quality.setSun(World.getSun());   /* v1.0c: the restored context gets the tier's shadow map */
        if (window.Train) { Train.init(scene, currentMapId || 'urban'); if (window.Heli) Heli.init(scene, currentMapId || 'urban'); PlayerCtl.setPlatform(platformProbe); }   /* v1.0e / v1.0l */
        Minimap.invalidate(); Minimap.init();
        Pickups.build(scene);
        UI.toast('Graphics restored');
      } catch (err) {
        reportError('context restore', err);
      }
      try { UI.setLoading(false); } catch (x) {}
    }, false);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 320);
    camera.rotation.order = 'YXZ';
    /* ===== v1.0c - QUALITY TIERS =====
       See src/core/quality.js. AUTO starts at HIGH, which is exactly the 1.75 /
       2048 this file shipped for two years, so the boot frame is unchanged;
       the scaler then climbs to ULTRA on a machine with headroom or steps down
       on one without. The pause panel's QUALITY select overrides it. */
    if (window.Zone) Zone.init(scene);   /* v1.0j */
    if (window.Quality) Quality.init(renderer, scene, {
      onChange: function (id, T, why) {
        if (UI.setQualityReadout) UI.setQualityReadout(Quality.describe());
        if (why === 'lag') UI.toast('Quality \u2193 ' + T.label + ' \u2014 lag detected', true);
        else if (why === 'headroom') UI.toast('Quality \u2191 ' + T.label);
        else if (why === 'manual') UI.toast('Quality \u00b7 ' + T.label);
      }
    });
    _boomO = new THREE.Vector3(); _boomD = new THREE.Vector3();
    /* v13.0 (item 5): perspective survives reloads; the viewmodel obeys it
       from the first frame rather than flashing first-person for one tick. */
    try { tpp = localStorage.getItem('us_tpp') === '1'; } catch (err) { tpp = false; }
    Weapons.setFirstPerson(!tpp);
    scene.add(camera); // required so the viewmodel (a child of the camera) renders

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    UI.init();
    /* v10.12 WELCOME SCREEN. Both calls are guarded: a menu that throws would
       make every unplayed change behind it untestable, which is a far worse
       outcome than a menu without a hero asset. showcase.js fails to a
       collapsed panel rather than an error. */
    try { if (window.Showcase) { window.Showcase.bindParallax(); window.Showcase.start(); } } catch (e) { }
    AudioSys.init();
    /* v13.0 (item 6): arm the welcome cue. The browser will not let it sound
       until the first input; AudioSys parks it and resume() releases it. */
    AudioSys.music('menu');
    Net.init(scene);
    FX.init(scene, camera);
    FX.initDOM();
    Weapons.init(camera, scene);

    wireInput();
    wirePointerLock();

    /* v8.30: catch anything that escapes a handler we do not own — a socket
       callback, an audio decode, a promise nobody awaited. Same rate-limited
       surface, so the player sees a message instead of a silent freeze. */
    window.addEventListener('error', function (e) {
      reportError('script', (e && e.error) || (e && e.message) || 'unknown error');
    });
    window.addEventListener('unhandledrejection', function (e) {
      reportError('async', (e && e.reason) || 'unhandled rejection');
    });

    requestAnimationFrame(loop);
  }

  // ---------- input ----------
  function wireInput() {
    var map = {
      KeyW: 'fwd', KeyS: 'back', KeyA: 'left', KeyD: 'right',
      ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump',
      KeyC: 'crouch', KeyQ: 'leanL', KeyE: 'leanR'
    };
    /* Lifts: teleport the player between derived floor stops. Chosen over a
       moving platform because carrying a capsule on a moving collider is exactly
       the kind of marginal physics that made the tower stairs unreliable. */
    var liftPending = false;
    function rideLift() {
      if (!PlayerCtl.alive) return;
      var L = CFG.LIFTS || [], p = PlayerCtl.pos, half = CFG.PLAYER.standH / 2;
      for (var i = 0; i < L.length; i++) {
        var s = L[i], dx = p.x - s.x, dz = p.z - s.z;
        var liftMap = World.builtMap === 'urbansmall' ? 'urban' : World.builtMap;   /* v2.2: Urban Small keeps the core's two lifts */
        if (s.map && liftMap && s.map !== liftMap) continue;
        if (dx * dx + dz * dz > s.r * s.r) continue;
        var foot = p.y - half, best = 0, bd = 1e9;
        for (var k = 0; k < s.stops.length; k++) {
          var d = Math.abs(s.stops[k] - foot);
          if (d < bd) { bd = d; best = k; }
        }
        if (bd > 1.2) return;                       // not standing on a stop
        if (liftPending) return;                    // already riding
        var next = (best + 1) % s.stops.length;     // wraps to the ground floor
        /* 2s exposure before the move. Implemented as a delay rather than a
           lerped ride because the controller owns pos.y every frame — fighting
           it for 120 frames is precisely the marginal physics that broke the
           stairs. You stand in the shaft, visible and shootable, and if you
           walk out or die the ride is cancelled. */
        liftPending = true;
        UI.toast('Lift called \u2014 hold position (2s)');
        setTimeout(function () {
          liftPending = false;
          if (!PlayerCtl.alive) return;
          var q = PlayerCtl.pos, ex = q.x - s.x, ez = q.z - s.z;
          if (ex * ex + ez * ez > s.r * s.r) { UI.toast('Lift cancelled'); return; }
          PlayerCtl.pos.set(s.x, s.stops[next] + half + 0.05, s.z);
          UI.toast('Floor ' + next + (next === 0 ? ' (ground)' : ''));
        }, 2000);
        return;
      }
    }
    document.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      /* v8.33 THE CALLSIGN BOX WOULD NOT ACCEPT THE LETTER M.

         The M binding below calls preventDefault() and is registered ABOVE the
         pointer-lock guard on purpose, so the map opens while paused. Nothing
         checked whether the player was TYPING at the time, so every M aimed at
         the name field was swallowed and turned into a map toggle instead —
         "Sam" came out as "Sa". The same trap sits under every letter key this
         handler ever claims, so the guard is at the top of the handler rather
         than on the one binding that happened to be reported.

         ui.js already does exactly this for push-to-talk; this is the same
         check in the file that needed it. */
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
                t.tagName === 'SELECT' || t.isContentEditable)) return;
      var playing = Net.getPhase() === 'playing';
      var riding = !!(window.Vehicles && Vehicles.mounted());   /* v2.13: hands are on the wheel (or the grab rail) */
      /* v8.9 dev overlay. Registered BEFORE the pointer-lock guard below on
         purpose: the panel has to be readable while paused, which is exactly
         when a bug gets examined. F4 copies the readout so coordinates are
         pasted into a report, not re-typed off a screenshot. */
      /* v8.22: M opens the whole map, north-up, with district names. Placed
         with the other always-available keys so it works while paused — that
         is when you actually want to study a layout. */
      if (e.code === 'KeyM') { e.preventDefault(); Minimap.toggleFull(); return; }
      /* ===== v13.0 (item 5) - P TOGGLES THE PERSPECTIVE =====
         Sits with M in the always-available keys: switching view while paused
         or dead is harmless and sometimes exactly what you want. P was free —
         the v10.13 key audit lists I, J, K, L, O, P as the only unclaimed
         letters, and verify-models' duplicate-keydown gate is what checks
         that claim rather than my memory of it. */
      if (e.code === 'KeyP') {
        e.preventDefault();
        tpp = !tpp;
        try { localStorage.setItem('us_tpp', tpp ? '1' : '0'); } catch (err) {}
        Weapons.setFirstPerson(!tpp && !riding);
        if (ownAv) ownAv.group.visible = tpp && !riding;
        UI.toast(tpp ? 'THIRD PERSON \u00b7 P to switch back' : 'FIRST PERSON');
        return;
      }
      /* v1.0l: jumping out of the flying helicopter is a choice — the floor lets go */
      if (e.code === 'Space' && window.Heli && Heli.isRiding && Heli.isRiding()) Heli.bail();
      /* v1.0q: Q aboard the flying helicopter brings it down (a lean is pointless up there) */
      if (e.code === 'KeyQ' && window.Heli && Heli.isRiding && Heli.isRiding()) { Heli.landRequest(); e.preventDefault(); return; }
      if (e.code === 'KeyQ') qDownAt = performance.now();   /* v1.0v: a TAP drops an attachment (see keyup); a HOLD leans */
      /* v2.9 (Rahul: "Hunter Drone J se activate"): J launches the HUNTER, O
         fires the recon flare (they swapped), and adrenaline has no key — it
         fires itself on pickup. N is left free. */
      if (e.code === 'KeyJ' && playing && !riding) { e.preventDefault(); Weapons.launchHunter(); return; }
      if (e.code === 'KeyO' && playing && !riding) { e.preventDefault(); Weapons.launchRecon(); return; }
      /* v1.0b: K throws the gun in your hands away, L the sight on it. Every
         map, every mode. The server drops a matching pickup on the floor where
         one exists (see 'dropItem' in server.js). */
      if (e.code === 'KeyK' && playing && !riding) { e.preventDefault(); Weapons.dropCurrent(); return; }
      if (e.code === 'KeyL' && playing && !riding) { e.preventDefault(); Weapons.dropSight(); return; }
      /* v10.13: V spots whatever enemy is in the crosshair for the team.

         This was KeyX for exactly one gate run. X is toggleProne, bound
         eighteen lines below, and my handler returned FIRST — so binding it
         would have silently taken prone away from every player on every map.
         verify-models caught it as a duplicate keydown claim, which is the
         only thing that would have: both handlers are valid code, and the
         conflict is only visible if something compares them.

         V was the second guess and V is placeMine. The gate caught that one
         too, which is the point of it — every letter from A to Z except
         I, J, K, L, O, P and U is already claimed on this build, and none of
         those collisions is visible by reading a single file.

         KeyU it is: unbound, reachable without leaving WASD, and next to Y
         (already a comms key) so the spot sits with the other callouts. */
      if (e.code === 'KeyU' && playing) {
        e.preventDefault();
        Net.spot(PlayerCtl.yaw, PlayerCtl.pitch);
        return;
      }
      if (e.code === 'F3') { e.preventDefault(); DevHUD.toggle(); return; }
      if (e.code === 'F4') { e.preventDefault(); DevHUD.copy(); return; }
      if (e.code === 'Tab' && playing) {
        e.preventDefault();
        UI.updateScoreboard(Net.getRoster(), Net.myId(), Net.getRoomCode(), Net.getPing());
        UI.showScoreboard(true);
        return;
      }
      if (!locked || !playing) return;
      /* ===== v2.13 - N GETS IN AND OUT OF A VEHICLE =====
         Rahul: "vehicles PUBG style mei road pe khade rahenge, usko lekar drive
         kar sakte hai." N was the last free letter beside the movement cluster
         (E is lean-right, F the flashbang). While seated only the movement
         keys, N, H (horn) and L (headlights) do anything — plus, v2.13.1
         (Rahul: "car mei baithe avatar shoot kar sakte h ... usko bhi include
         kar do"), R and the number row in an open vehicle: a rider FIRES,
         reloads and changes guns. The tank's crew, behind its armour, does
         not fire at all.
         v2.17 (Rahul: "player cannot throw bombs from inside the car"): G
         throws a frag from the seat — hold to cook, release to throw, as on
         foot — and F a flash. It leaves from the RIDER, not from the chase
         camera, and carries the vehicle's speed (Weapons.hurl). H, B and L
         stay the horn, the radio and the lights. */
      /* v2.17: N also steps aboard (and off) a standing train — unless a
         vehicle is asking for the key, which comes first */
      if (e.code === 'KeyN') {
        if (window.Vehicles && (Vehicles.mounted() || (Vehicles.offering && Vehicles.offering()))) Vehicles.use();
        else if (!(window.Train && Train.use && Train.use()) && window.Vehicles) Vehicles.use();
        return;
      }
      if (riding) {
        if (e.code === 'KeyH') Vehicles.horn();          // H is the horn at the wheel (a molotov on foot)
        else if (e.code === 'KeyL') Vehicles.lights();   // L the headlights (drop-sight on foot)
        else if (e.code === 'KeyB' && window.Soundtrack) UI.toast(Soundtrack.toggleRadio() ? 'RADIO ON' : 'RADIO OFF');   // v2.15: B the radio (smoke on foot)
        else if (Vehicles.canFire() && e.code === 'KeyG') Weapons.startCook();
        else if (Vehicles.canFire() && e.code === 'KeyF') Weapons.throwGrenade('flash');
        else if (map[e.code]) { Input[map[e.code]] = true; if (e.code === 'Space') e.preventDefault(); }
        else if (Vehicles.canFire() && e.code === 'KeyR') Weapons.startReload();
        else if (Vehicles.canFire() && e.code.indexOf('Digit') === 0) { var seatN = parseInt(e.code.slice(5), 10); if (seatN >= 1 && seatN <= 9) Weapons.selectByKey(seatN); }
        return;
      }
      if (map[e.code]) { Input[map[e.code]] = true; if (e.code === 'Space') e.preventDefault(); return; }
      if (e.code === 'KeyR') { Weapons.startReload(); return; }
      if (e.code === 'KeyG') { Weapons.startCook(); return; } // hold to cook, release to throw
      if (e.code === 'KeyX') { PlayerCtl.toggleProne(); return; }
      if (e.code === 'KeyH') { Weapons.throwGrenade('molotov'); return; }
      if (e.code === 'KeyV') { Weapons.placeMine(); return; }
      /* v9.4 STRIKE DRONE on KeyT.
         B was the first choice and verify-models refused it: B already throws
         smoke, and the gate that checks for two actions on one key caught the
         collision before it ever reached a keyboard. T is free, sits next to R
         and G so the whole utility cluster stays under the left hand, and is
         not used by the lift, prone, lean or any throwable.
         The server rejects the launch in bot modes and the toast says why, so
         the key never silently does nothing. */
      if (e.code === 'KeyT') { Weapons.launchDrone(); return; }
      /* ===== v9.11 PING WHEEL =====
         Hold Z for the wheel, or tap it for the default "enemy spotted" — the
         call you make most often should not cost a menu. The wheel is six
         choices on the number row while held, which works on a keyboard without
         needing a mouse gesture that would fight with aiming.

         Y, not Z: Z already rides the lift, and verify-models refuses two
         actions on one key — the same gate that caught the drone on B in
         v9.4. The free letters were Y, I, J, K, L, N, O, P and U; Y sits
         beside T (drone) and R (reload), keeping the utility cluster together
         under the left hand. */
      if (e.code === 'KeyY' && !pingWheel) { pingWheel = true; UI.setPingWheel(true); return; }
      if (pingWheel) {
        var slot = { Digit1: 'enemy', Digit2: 'here', Digit3: 'going',
                     Digit4: 'need', Digit5: 'careful', Digit6: 'loot' }[e.code];
        if (slot) { sendPing(slot); pingWheel = false; UI.setPingWheel(false); return; }
      }
      if (spectating && (e.code === 'ArrowRight' || e.code === 'Space')) { e.preventDefault(); cycleSpectate(1); return; }
      if (spectating && e.code === 'ArrowLeft') { e.preventDefault(); cycleSpectate(-1); return; }
      // PTT is registered once, at document level, in ui.js wireV43() — it must
      // work in the lobby too, so it does NOT live here. The old duplicate also
      // shadowed the smoke grenade, which had been unbindable ever since.
      if (e.code === 'KeyZ') {
        /* v1.0m: near the helicopter on its pad, Z boards it (or steps off) and
           nothing else — a pickup at your feet can wait a second. */
        if (window.Heli && Heli.canBoard && Heli.canBoard()) { Heli.board(); e.preventDefault(); return; }
        /* v10.6: Z is the one INTERACT key. It rides a lift when you are stood
           in a shaft and picks up loot when you are stood on some; the two can
           never both apply, because a lift stop is not a loot spawn. Loot no
           longer picks itself up - see the note on the server's 'pickup'
           handler for why. */
        Net.pickup();
        rideLift();
        return;
      }
      /* Smoke is B. v8.21 briefly moved it to T, which collided with the old
         push-to-talk bind; v8.30 moved it back and v8.33 removed voice chat
         entirely, so T is now simply free. Left on B because that is what the
         HUD label says and what muscle memory now expects — verify-models.js
         asserts the bind and the label agree. */
      if (e.code === 'KeyB') { Weapons.throwGrenade('smoke'); return; }
      if (e.code === 'KeyF') { Weapons.throwGrenade('flash'); return; }
      if (e.code.indexOf('Digit') === 0) {
        var n = parseInt(e.code.slice(5), 10);
        if (n >= 1 && n <= 9) Weapons.selectByKey(n);
      }
    });
    document.addEventListener('keyup', function (e) {
      if (e.code === 'Tab') { UI.showScoreboard(false); return; }
      if (e.code === 'KeyQ' && qDownAt && performance.now() - qDownAt < 220 && playing && !(window.Heli && Heli.isRiding && Heli.isRiding())) { qDownAt = 0; if (Weapons.dropAttachment) Weapons.dropAttachment(); }   /* v1.0v */
      if (e.code === 'KeyQ') qDownAt = 0;
      if (e.code === 'KeyG') { Weapons.releaseCook(); return; }
      if (e.code === 'KeyY' && pingWheel) { pingWheel = false; UI.setPingWheel(false); sendPing('enemy'); return; }
      var map2 = {
        KeyW: 'fwd', KeyS: 'back', KeyA: 'left', KeyD: 'right',
        ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump',
        KeyC: 'crouch', KeyQ: 'leanL', KeyE: 'leanR'
      };
      if (map2[e.code]) Input[map2[e.code]] = false;
    });

    document.addEventListener('mousemove', function (e) {
      if (!locked || !PlayerCtl.alive) return;
      var s = baseSens * UI.getSensitivity();
      PlayerCtl.yaw += e.movementX * s;
      PlayerCtl.pitch -= e.movementY * s;
    });
    document.addEventListener('mousedown', function (e) {
      if (!locked) return;
      /* v2.13.1: a rider in an open vehicle fires from the hip — no ADS, no scope — and the tank's crew not at all */
      if (window.Vehicles && Vehicles.mounted()) { if (e.button === 0 && Vehicles.canFire()) Weapons.setTrigger(true); return; }
      if (e.button === 0) Weapons.setTrigger(true);
      if (e.button === 2) Input.aim = true;
    });
    document.addEventListener('mouseup', function (e) {
      if (e.button === 0) Weapons.setTrigger(false);
      if (e.button === 2) Input.aim = false;
    });
    document.addEventListener('contextmenu', function (e) {
      if (Net.getPhase() === 'playing') e.preventDefault();
    });
    document.addEventListener('wheel', function (e) {
      if (!locked || Net.getPhase() !== 'playing') return;
      if (Weapons.wheelZoom(e.deltaY < 0 ? 1 : -1)) return; // scoped: wheel = zoom
      Weapons.cycle(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
  }

  /* v1.0l: one moving-floor probe for the controller — the train's, then the
     helicopter's. Whichever has the player answers. */
  var qDownAt = 0;   /* v1.0v: when Q went down, for tap-vs-hold */
  function platformProbe(pos, halfY) {
    var r = (window.Train && Train.isActive()) ? Train.floorAt(pos, halfY) : null;
    if (r) r.src = 'train';
    if (!r && window.Heli && Heli.active()) { r = Heli.floorAt(pos, halfY); if (r) r.src = 'heli'; }
    return r;
  }
  function clearInput() {
    for (var k in Input) Input[k] = false;
    Weapons.setTrigger(false);
  }

  // ---------- pointer lock / pause ----------
  function requestLock() {
    AudioSys.resume();
    canvas.requestPointerLock();
  }
  function wirePointerLock() {
    document.addEventListener('pointerlockchange', function () {
      locked = document.pointerLockElement === canvas;
      if (locked) {
        UI.showPause(false);
        UI.showClickToPlay(false);
      } else {
        clearInput();
        if (Net.getPhase() === 'playing') UI.showPause(true);
      }
    });
    UI.el('click-to-play').addEventListener('click', requestLock);
    UI.el('btn-resume').addEventListener('click', requestLock);
    canvas.addEventListener('click', function () {
      if (Net.getPhase() === 'playing' && !locked &&
        UI.el('pause-overlay').classList.contains('hidden')) requestLock();
    });
  }

  // ---------- match lifecycle (called by Net) ----------
  /* v8.30 THE BLACK SCREEN WAS A MISSING ERROR BOUNDARY, NOT A MISSING FEATURE.

     `#loading` is a full-screen overlay at z-index 80 filled with var(--bg),
     which is #0d1015 — near black. Everything below used to run unguarded
     between `setLoading(true)` and `setLoading(false)`. If ANY line in that
     chain threw — the map build, a pickup, the minimap, a bad settings
     payload — the exception escaped the timer callback and the last four
     calls never ran. No `setLoading(false)`, no `showHUD()`, no
     `showClickToPlay()`. The player was left staring at a near-black overlay
     with faint dim text, unable to click into the game, forever. That is the
     "stuck on a single black screen" report, and it is why guessing at
     individual triggers never fixed it: the trigger varies, the trap does not.

     The build is now wrapped so the recovery calls run in a `finally`. Worst
     case the player lands in a half-built match and is TOLD so, which they
     can leave and rejoin. Best case nothing throws and this costs nothing.
     `reportError` puts the real message on screen so the actual trigger can
     finally be identified instead of guessed at. */
  function onMatchStart(d) {
    /* v10.12: free the menu's WebGL context BEFORE the map build. The showcase
       holds a second renderer while the welcome screen is up; leaving it alive
       during a match is exactly the sort of invisible cost v10.9 was spent
       chasing. Guarded because nothing in the match-start path may throw —
       see the black-screen note above this function. */
    try { if (window.Showcase) window.Showcase.stop(); } catch (e) { }
    try { if (window.Lineup) window.Lineup.stop(); } catch (e) { }   /* v2.23: the staging area's stage gives its context back before the match draws */
    _rebuiltThisMatch = false; _blackFrames = 0;   // v11.0: one watchdog rescue per match
    _relitThisMatch = false; _lightFrames = 0;     // v12.0: light sentinel, same rule
    /* v2.13: somebody who joins mid-match never saw the staging area — tell the map art which map this is before the loading screen wears it */
    try { var mapNow = (d.settings && d.settings.map) || 'urban'; if (window.MapArt) MapArt.setMatch(mapNow, (CFG.MAPS[mapNow] || CFG.MAPS.urban).label, (CFG.MODES[d.settings && d.settings.mode] || {}).label); } catch (e) { }
    UI.setLoading(true);
    setTimeout(function () {           // let the loading bar paint before the ~1s map build
      var built = buildWorld((d.settings && d.settings.map) || 'urban', d.pickups);
      try { if (built && window.Vehicles && d.vehicles) Vehicles.sync(d.vehicles); } catch (e) { reportError('vehicles', e); }   /* v2.13 */
      try { if (built && window.Vehicles && Vehicles.havocStart) Vehicles.havocStart(d.havoc || null); } catch (e) { reportError('havoc', e); }   /* v2.20: Bot Ops — what is burning, what is a wreck; null in every other mode */
      try { if (built && window.Blood && d.blood) Blood.sync(d.blood); } catch (e) { reportError('blood', e); }                  /* v2.16 */
      try { if (built && window.Marks && d.marks) Marks.sync(d.marks); } catch (e) { reportError('marks', e); }                  /* v2.19 */
      try {
        var teams = CFG.MODES[d.settings.mode] && CFG.MODES[d.settings.mode].teams;
        UI.setKillTarget(killTargetLabel(d.settings.killTarget, teams));
        /* v8.35: seed a zero for every side this mode fields, not just a/b.
           Harmless with two, but in a squad match the HUD would otherwise open
           against a two-key object and read the wrong shape for one frame. */
        var zero = {};
        CFG.activeTeams(d.settings.mode).forEach(function (t) { zero[t] = 0; });
        UI.setTeamScore(zero, Net.getMyTeam(), !!teams);
      } catch (err2) {
        reportError('match start hud', err2);
      }
      UI.showClickToPlay(true);
      if (!built) UI.toast('Map failed to load \u2014 press ESC and rejoin the room', true);
    }, 60);
  }

  /* ===== v11.0 - ONE BUILD PATH, TWO CALLERS =====
     onMatchStart and onRejoin need the identical sequence — build, minimap,
     weapons, pickups, gameplay binds, ambience — with the identical guards and
     the identical retry. Duplicating it is how the two would drift; the rejoin
     path in particular exists precisely because a reconnect must land in a
     world indistinguishable from the one a match start builds. Returns true if
     the world stands. The finally block owns the screen either way, exactly as
     the v8.30 note above demands. */
  function buildWorld(mapId, pickups) {
    var built = false;
    try {
      currentMapId = mapId;
      UI.setLoadingMap((CFG.MAPS[mapId] || CFG.MAPS.urban).label);
      World.buildMap(scene, mapId);
      if (window.Quality) Quality.setSun(World.getSun());   /* v1.0c: the tier's shadow map applies to the new sun */
      if (window.Train) { Train.init(scene, mapId); if (window.Heli) Heli.init(scene, mapId); PlayerCtl.setPlatform(platformProbe); }   /* v1.0e / v1.0l */
      Minimap.invalidate();
      Weapons.matchReset();
      Pickups.build(scene);
      Pickups.init(pickups);
      if (window.Vehicles) Vehicles.init(scene);   /* v2.13: empty until the server's list arrives (matchStart, or the next keyframe on a rejoin) */
      if (window.Blood) Blood.init(scene);         /* v2.16: a clean floor; pools arrive with deaths (and with matchStart for a late joiner) */
      if (window.Marks) Marks.init(scene);         /* v2.19: and unbroken ground; cracks and burns arrive the same two ways */
      Minimap.init();
      if (!gameplayBound) { Net.bindGameplayEvents(); gameplayBound = true; }
      AudioSys.ambient();
      AudioSys.music('game');   // v13.0 (item 6): the score under the city
      built = true;
    } catch (err) {
      /* v9.5 RETRY ONCE. A half-built world is the other way to end up
         staring at black: the builder threw partway, leaving a scene with
         some geometry and no ground. reset() clears it and a second attempt
         usually succeeds, because the common causes (a transient allocation
         failure, a texture that was not ready) do not repeat. If it fails
         twice the message stays on screen and says so, which is far better
         than a silent black screen the player cannot diagnose. */
      reportError('match start', err);
      try {
        World.reset();
        World.buildMap(scene, currentMapId);
        if (window.Quality) Quality.setSun(World.getSun());   /* v1.0c */
        if (window.Train) { Train.init(scene, currentMapId); if (window.Heli) Heli.init(scene, currentMapId); PlayerCtl.setPlatform(platformProbe); }   /* v1.0e / v1.0l */
        Minimap.invalidate();
        Weapons.matchReset();
        Pickups.build(scene);
        Pickups.init(pickups);
        Minimap.init();
        if (!gameplayBound) { Net.bindGameplayEvents(); gameplayBound = true; }
        AudioSys.ambient();
      AudioSys.music('game');   // v13.0 (item 6): the score under the city
        built = true;
        UI.toast('Recovered after a map build error');
      } catch (err2) {
        reportError('match start (retry)', err2);
        try { UI.toast('The map could not be built \u2014 leave and rejoin the room', true); } catch (x) {}
      }
    } finally {
      /* These four own the screen. They run whether the build succeeded or
         not, so a failure is a visible, playable-or-leavable state rather
         than a black hole. */
      UI.setLoading(false);
      UI.hideEnd(); UI.hideDeath();
      UI.setCountdown(-1);
      UI.showHUD();
    }
    return built;
  }

  /* ===== v11.0 - A REJOIN LANDS YOU BACK IN THE MATCH, NOT IN LIMBO =====
     Rahul: reconnecting must "preserve their active-match state... handle
     repeated disconnect/reconnect scenarios reliably."

     net.js has called Game.onRejoin since v9.11 and NOTHING ANSWERED — the
     call was guarded on existence and the function never existed. So a token
     rejoin restored the seat server-side and left the client wherever it was:
     after a page refresh that meant the WELCOME SCREEN with a live match's
     snapshots arriving behind it, and even in the same tab the player was
     dead with no death screen, no countdown, and no way to ask for a respawn.
     "The game dropped me" was the only reasonable description a player could
     give of that, and it is half of the long-match disconnect report.

     The other half was one missing line on the server (socket.data.roomCode,
     see the rejoin handler) that made every input from a rejoined player fall
     into a void. Both halves are fixed in this version; either alone leaves
     reconnect broken. */
  function onRejoin(res) {
    try {
      if (!res || res.state !== 'playing') {
        UI.hideEnd(); UI.hideDeath();
        UI.showMenu(); UI.showScreen('screen-lobby');
        return;
      }
      var mapId = (res.settings && res.settings.map) || 'urban';
      var needBuild = !World.isBuilt() || World.builtMap !== mapId;
      var after = function () {
        var teams = CFG.MODES[res.settings.mode] && CFG.MODES[res.settings.mode].teams;
        try { UI.setKillTarget(killTargetLabel(res.settings.killTarget, teams)); } catch (e) {}
        stopSpectating();
        UI.showHUD();
        UI.showClickToPlay(true);
        /* The server put us on the respawn clock the moment the seat was
           restored; mirror it. The death overlay is the honest state — you
           are not alive — and the countdown ends in the same requestRespawn
           an ordinary death uses. */
        onLocalDeath({ self: true, killerName: '', weapon: null, silent: true });
      };
      if (needBuild) {
        try { if (window.Showcase) window.Showcase.stop(); } catch (e) { }
        try { if (window.Lineup) window.Lineup.stop(); } catch (e) { }   /* v2.23 */
        try { if (window.MapArt) MapArt.setMatch(mapId, (CFG.MAPS[mapId] || CFG.MAPS.urban).label); } catch (e) { }   /* v2.13 */
        UI.setLoading(true);
        setTimeout(function () { buildWorld(mapId, res.pickups); after(); }, 60);
      } else {
        if (res.pickups) { try { Pickups.init(res.pickups); } catch (e) { reportError('rejoin pickups', e); } }
        after();
      }
    } catch (err) { reportError('rejoin', err); }
  }

  /* v11.0: transport recovery (same socket id, world still built). All that is
     needed is to get a dead player back on the respawn clock — the forced
     keyframe repairs everything visual. */
  function onRecovered() {
    try {
      if (!PlayerCtl.alive) onLocalDeath({ self: true, killerName: '', weapon: null, silent: true });
    } catch (err) { reportError('recovered', err); }
  }

  /* v8.30: 0 kills means UNLIMITED — the match runs until the clock expires.
     Mirrors how `minutes: 0` already reads as an infinity symbol on the HUD. */
  function killTargetLabel(target, teams) {
    if (!(target > 0)) return 'UNLIMITED KILLS';
    return (teams ? 'FIRST TEAM TO ' : 'FIRST TO ') + target;
  }

  function onLocalSpawn(pos, ry, prot) {
    PlayerCtl.spawnAt(pos, ry);
    Weapons.resetLoadout();
    UI.hideDeath();
    UI.setVitals(CFG.PLAYER.hp, 0, 0);
    UI.setCrosshair(true);
    FX.softFlash(0.22);
    if (prot) UI.toast('Spawn protection ' + prot + 's');
    if (deathInterval) { clearInterval(deathInterval); deathInterval = null; }
  }

  /* ===== SPECTATOR CAMERA (v9.11) =====
     Deliberately a CHASE camera on a real player rather than a free-fly.
     Free-fly in a live match is a wallhack: an eliminated player on voice comms
     could read the whole map for their surviving team-mates. Following someone
     who is still playing shows you only what they can see, which is the same
     information their team already has.
     Left click / right arrow cycles to the next survivor. */
  var spectating = false, specIdx = 0, specId = null;

  /* The ping's world point comes from the player's OWN aim ray, so a call-out
     lands on the thing being called out rather than at the caller's feet. If
     the ray hits nothing — pinging the sky — it falls back to a point 40 m
     ahead, which still gives a usable bearing. */
  var pingWheel = false;
  function sendPing(kind) {
    if (!PlayerCtl.alive) return;
    var o = camera.position.clone();
    var d = camera.getWorldDirection(new THREE.Vector3());
    var hit = World.rayHit(o, d, 200);
    var pt = hit ? hit.point : o.clone().add(d.multiplyScalar(40));
    Net.ping(kind, pt.x, pt.y, pt.z);
  }

  function spectateTargets() {
    var out = [], myTeam = Net.getMyTeam();
    Net.eachRemote(function (id, r) { if (r.alive) out.push({ id: id, r: r, ally: myTeam && r.team === myTeam }); });
    /* Team-mates first: in a squad mode the question you actually have is
       whether your side is still alive. */
    out.sort(function (a, b) { return (b.ally ? 1 : 0) - (a.ally ? 1 : 0); });
    return out;
  }
  function startSpectating() {
    spectating = true; specIdx = 0; specId = null;
    UI.toast('Spectating \u00b7 click to change view');
  }
  function stopSpectating() { spectating = false; specId = null; UI.clearSpectateName(); }
  function cycleSpectate(dir) {
    if (!spectating) return;
    var t = spectateTargets();
    if (!t.length) return;
    specIdx = ((specIdx + (dir || 1)) % t.length + t.length) % t.length;
    specId = t[specIdx].id;
  }
  /* Runs from the frame loop while eliminated. The camera sits behind and above
     the subject and looks where they look, so the view reads as "over their
     shoulder" rather than as a detached drone. */
  function updateSpectator(dt) {
    if (!spectating) return false;
    var t = spectateTargets();
    if (!t.length) { UI.setSpectateName('\u2014 no survivors \u2014'); return true; }
    if (specIdx >= t.length) specIdx = 0;
    var cur = t[specIdx];
    specId = cur.id;
    var r = cur.r;
    var back = 3.4, up = 1.9;
    var tx = r.renderPos.x + Math.sin(r.ry) * back;
    var tz = r.renderPos.z + Math.cos(r.ry) * back;
    var ty = r.renderPos.y + up;
    camera.position.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, dt * 6));
    camera.lookAt(r.renderPos.x, r.renderPos.y + 1.1, r.renderPos.z);
    UI.setSpectateName((Net.peerName(cur.id) || 'Operator') + (cur.ally ? '  \u00b7 your side' : ''));
    return true;
  }

  function onLocalDeath(d) {
    PlayerCtl.alive = false;
    clearInput();
    UI.setCrosshair(false);
    UI.setScope(false);
    /* v11.0 silent: the rejoin/recovery paths reuse this to get back on the
       respawn clock — the overlay reads REDEPLOYING rather than K.I.A. because
       nobody killed anyone. */
    UI.showDeath(d && d.silent ? Object.assign({}, d, { rejoin: true }) : d);
    /* v8.37 LAST STAND: one life. There is no countdown to show because there
       is no coming back — the server refuses the respawn either way, so a
       ticking clock that leads nowhere would be a lie. The player keeps the
       map (M) and the scoreboard (TAB) and watches it out. */
    if (d && d.out) {
      if (deathInterval) { clearInterval(deathInterval); deathInterval = null; }
      UI.setDeathEliminated();
      /* ===== v9.11 SPECTATE AFTER ELIMINATION =====
         Last Stand gives one life. Before this, an eliminated player got a
         death screen and then sat looking at it for up to eight minutes — the
         mode's whole tension is watching it come down to the last two, and the
         player who cared most about that was the one who could not see it.
         Now the camera follows a survivor: team-mates first, because in squads
         you want to see whether your side is still in it, and anyone still
         alive otherwise. */
      startSpectating();
      return;
    }
    /* v1.0d: the server names the wait — the arena ladder rung for this death,
       or the flat delay on big maps — so the HUD count matches its gate. */
    var left = (d && typeof d.respawnSec === 'number' && d.respawnSec > 0) ? d.respawnSec : CFG.MATCH.respawnDelay;
    UI.setDeathCountdown(left);
    if (deathInterval) clearInterval(deathInterval);
    deathInterval = setInterval(function () {
      left--;
      UI.setDeathCountdown(left);
      if (left <= 0) {
        clearInterval(deathInterval); deathInterval = null;
        Net.requestRespawn();
      }
    }, 1000);
  }

  function onMatchEnd(d, myId, isHost) {
    PlayerCtl.alive = false;
    clearInput();
    try { if (window.Vehicles) Vehicles.reset(); } catch (e) { }   /* v2.13: no HUD, no engine note on the scoreboard */
    if (deathInterval) { clearInterval(deathInterval); deathInterval = null; }
    UI.hideDeath();
    UI.setScope(false);
    UI.showScoreboard(false);
    UI.showPause(false);
    UI.showEnd(d, myId, isHost);
    document.exitPointerLock();
  }

  function onBackToLobby() {
    AudioSys.music('menu');   // v13.0 (item 6): bed only — the cue is once per load
    UI.hideEnd();
    UI.showMenu();
    UI.showScreen('screen-lobby');
    /* v11.0: the hero renderer was stopped for the match; the menu without it
       is the fail-safe look, not the intended one. Guarded like every other
       showcase entry point. */
    try { if (window.Showcase) window.Showcase.start(); } catch (e) { }
  }

  function setShadows(on) {
    renderer.shadowMap.enabled = on;
    var sun = World.getSun();
    if (sun) sun.castShadow = on;
    scene.traverse(function (o) {
      if (o.material) {
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) { m.needsUpdate = true; });
      }
    });
  }

  // ---------- render loop ----------
  var fwdV = new THREE.Vector3(), upV = new THREE.Vector3(0, 1, 0);
  function loop(t) {
    requestAnimationFrame(loop);
    /* ===== v10.16 - THESE TWO WERE OUTSIDE THE GUARD =====

       v8.31 put every subsystem in its own step() guard precisely so one fault
       could not skip renderer.render() and black the screen. These two lines
       were never brought inside it, so a throw in the dev HUD or the full map
       skipped EVERY REMAINING LINE OF THE FRAME, every frame, forever — and
       the loop kept rescheduling, so there was no error storm to notice, just
       a black screen and a game that would not respond.

       That is the whole class Rahul hit after v10.15 ("whole map is showing
       black and it is not playable"). Both now run through step() like
       everything else, so a fault in either is contained to itself and the
       frame still renders. */
    step('devhud', function () { DevHUD.update(t); });
    step('fullmap', function () { if (Minimap.isFullOpen()) Minimap.drawFull(); });
    var dt = Math.min(0.05, Math.max(0.0001, (t - lastT) / 1000));
    lastT = t;

    /* v8.31 ONE GUARD AROUND THE WHOLE FRAME WAS NOT ENOUGH.

       v8.30 wrapped this entire block in a single try/catch so that
       `renderer.render()` — the last statement — could never be skipped. That
       fixed the black screen, but it swapped one failure for a quieter one:
       when `Net.updateRemotes` threw (the myTeam bug), everything AFTER it in
       the block was skipped too. `FX.update` never aged anything, so muzzle
       flashes and tracers stayed on screen forever; the match clock froze at
       10:00 and the team score stayed 0-0, because both live below it.

       Each subsystem now runs in its own guard. A fault is contained to the
       thing that faulted: effects still expire, the clock still ticks, and the
       frame still renders. `step()` reports through the same rate-limited
       surface, so the first failure names itself once and does not spam. */
    var playing = Net.getPhase() === 'playing';
    /* v1.0c: the quality scaler measures only in-match with the pointer locked —
       menus, the lobby and a hidden tab are not lag. */
    if (window.Quality) step('quality', function () { Quality.setActive(playing && locked && World.isBuilt()); Quality.tick(dt * 1000, t); });

    if (window.Train && World.isBuilt()) step('train', function () { Train.update(dt); });   /* v1.0e: the train runs in the lobby too (deterministic clock) */
    if (window.Zone && World.isBuilt()) step('zone', function () { Zone.update(dt); });      /* v1.0j: the circle */
    if (window.Heli && World.isBuilt()) step('heli', function () { Heli.update(dt); });      /* v1.0l: the helicopter */
    if (playing && World.isBuilt()) {
      if (Weapons.setBreath) Weapons.setBreath(Input.sprint);   /* v1.0e: Shift while scoped = hold breath */
      var wu = step('weapons', function () { return Weapons.update(dt); });
      /* Every later line reads wu. If the weapons update itself failed, fall
         back to inert values rather than letting one fault cascade. */
      if (!wu) wu = { speedMult: 1, aiming: false, crossGap: 0, adsFov: 75, scoped: false };
      /* ===== v2.13 - IN A VEHICLE =====
         The vehicle module moves the player instead of the controller, the
         camera is its chase camera, and there is no gun in hand: no ADS zoom,
         no scope, no viewmodel, no own-body rig standing through the roof. */
      var riding = !!(window.Vehicles && Vehicles.mounted());
      if (riding !== wasRiding) {
        wasRiding = riding;
        Weapons.setFirstPerson(riding ? false : !tpp);
        if (riding) { Weapons.setTrigger(false); Input.aim = false; }
      }
      if (riding) wu = { speedMult: 1, aiming: false, crossGap: wu.crossGap, adsFov: 75, scoped: false };
      if (window.Vehicles) step('vehicles', function () { Vehicles.update(dt); });
      if (window.Blood) step('blood', function () { Blood.update(dt); });   /* v2.16: returns at once unless a pool is spreading */
      if (window.Marks) step('marks', function () { Marks.update(dt); });   /* v2.19: the same, for a burn that is still spreading */

      step('player', function () {
        if (riding) Vehicles.drive(dt, Input);
        else PlayerCtl.update(dt, Input, wu.speedMult, wu.aiming);
        UI.setCrosshairGap(wu.crossGap);

        var land = PlayerCtl.consumeLand();
        if (land) landDip = Math.max(landDip, land);
        landDip *= Math.pow(0.0004, dt);
      });

      step('camera', function () {
        PlayerCtl.eyePosition(camera.position);
        /* v2.0: the shadow frustum follows the player (World.followSun) */
        if (World.followSun) World.followSun(camera.position.x, camera.position.z);

        camera.position.y -= landDip * 0.2;
        camera.rotation.y = -PlayerCtl.yaw;
        camera.rotation.x = PlayerCtl.pitch;
        camera.rotation.z = -PlayerCtl.lean * CFG.MOVE.leanAngle;
        /* ===== v2.12.1 - LYING DOWN COSTS YOU THE VIEW, NOT A STEADY SCREEN =====
           Rahul: "screen shake bahot galat show karta h ... visibility bhi 50%
           rahegi aur baki sab hazy ho jayega." The v2.3 settle shake and the
           v2.9 prone jitter are both gone — the camera is rock steady in every
           stance. What prone costs now: the fog closes to MOVE.proneFog x the
           map's density (2x = you see half as far, the rest is haze), eased so
           it reads as the view narrowing rather than a switch, and a round
           fired from the ground carries 20% of its damage (server:
           weaponServerDamage; v2.13). */
        if (scene.fog && scene.fog.density !== undefined) {
          if (scene.fog !== proneFogRef) { proneFogRef = scene.fog; proneFogBase = scene.fog.density; }
          var fogWant = proneFogBase * (PlayerCtl.prone && PlayerCtl.alive ? (CFG.MOVE.proneFog || 1) : 1);
          scene.fog.density += (fogWant - scene.fog.density) * Math.min(1, dt * 4);
        }

        var targetFov = wu.aiming ? wu.adsFov : 75;
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 11);
        camera.updateProjectionMatrix();
        UI.setScope(!!wu.scoped);

        /* ===== v13.0 (item 5) - THIRD PERSON IS A CAMERA OFFSET, NOT A MODE =====
           Everything above ran unchanged: the eye position, the rotations, the
           ADS fov. TPP only MOVES the camera back along a collision-clamped
           boom (tppcam.js — pure math, gate-tested), keeping the exact same
           rotation, so the crosshair raycast in shoot() stays camera-centred
           and aiming works over the shoulder the way every TPP shooter does.
           Nothing here is networked: the server keeps receiving the same
           PlayerCtl state either way, which is what keeps multiplayer sync
           untouched by construction. Scoped ADS stays first-person — a sniper
           overlay from behind your own head is nonsense — so the boom simply
           does not apply while scoped. */
        if (riding) Vehicles.camera(camera);   /* v2.13: the chase camera, pulled in when a wall is behind it */
        else if (tpp && !wu.scoped) {
          var boom = TPPCam.computeBoom(
            { x: camera.position.x, y: camera.position.y, z: camera.position.z },
            PlayerCtl.yaw, PlayerCtl.pitch,
            function (o, d, m) {
              /* v13.1 audit (brief 4): scratch vectors, not two allocations
                 per frame — the boom runs inside the render loop. */
              _boomO.set(o.x, o.y, o.z); _boomD.set(d.x, d.y, d.z);
              return World.rayHit(_boomO, _boomD, m);
            });
          camera.position.set(boom.x, boom.y, boom.z);
        }
      });

      /* ===== v13.0 (item 5) - THE OWN BODY, DRIVEN LIKE A REMOTE =====
         In TPP the player must see themself. Rather than invent a second
         animation path, the local body is a standard Avatars rig fed the SAME
         pose contract net.js feeds a remote — position from PlayerCtl, yaw
         with the same -ry + PI convention v8.36 reconciled, stride derived
         from frame-to-frame displacement rotated into the body frame. One
         pose pipeline, two callers; a walk-cycle fix lands on both.
         The rig is NOT a collider and is not in Net's remotes map, so bullets,
         the camera ray and hit detection never meet it. */
      /* v2.16: the first-person sleeves and wrists are YOURS — your side's colour,
         your callsign's skin (viewmodels.js setDress). Looked up twice a second,
         applied when it changes: a new match on the other team re-dresses you. */
      step('dress', function () {
        if ((dressTick = (dressTick + 1) % 30) !== 1 || !window.WeaponModels || !WeaponModels.setDress) return;
        var row = null, list = Net.getRoster() || [];
        for (var di = 0; di < list.length; di++) if (list[di].id === Net.myId()) row = list[di];
        var key = row ? (row.name + '|' + row.color) : '';
        if (!row || key === dressKey) return;
        dressKey = key;
        WeaponModels.setDress(row.color, Avatars.lookFor(row.name).skin);
      });
      step('ownbody', function () {
        /* v2.16.2: aboard, your own operator is on the seat (the chase camera
           is always third person). It was hidden, and a box figure sat there. */
        var ownSeat = (riding && window.Vehicles && Vehicles.seatOf) ? Vehicles.seatOf(Net.myId(), PlayerCtl.yaw) : null;
        if (ownSeat && ownSeat.sealed) ownSeat = null;
        if (!PlayerCtl.alive || (riding ? !ownSeat : !tpp)) { if (ownAv) ownAv.group.visible = false; return; }
        /* v2.14: your own body wears what everyone else sees on you — your
           callsign's face (Avatars.lookFor) and your side's colour — and is
           rebuilt if either changes (a new match on the other team). It was
           the anonymous default rig. */
        var meRow = null;
        try { var rosterNow = Net.getRoster() || []; for (var ri = 0; ri < rosterNow.length; ri++) if (rosterNow[ri].id === Net.myId()) meRow = rosterNow[ri]; } catch (e) { meRow = null; }
        var ownKey = meRow ? (meRow.name + '|' + meRow.color) : '';
        if (ownAv && ownAv._key !== ownKey) { try { scene.remove(ownAv.group); Avatars.disposeAvatar(ownAv); } catch (e) { } ownAv = null; }
        if (!ownAv) {
          ownAv = meRow ? Avatars.buildAvatar(meRow.name, meRow.color) : Avatars.buildAvatar();
          ownAv._key = ownKey;
          ownAv._r = { av: ownAv, gunName: null };
          if (ownAv.tagHolder) ownAv.tagHolder.visible = false;   // no name tag over your own head
          scene.add(ownAv.group);
        }
        /* v2.14.1: your own body carries what you carry and wears what you wear.
           It walked about empty-handed and bare-headed whatever you had picked
           up — the one avatar a player looks at most. Same two calls net.js
           makes for everyone else; both return at once when nothing changed. */
        Avatars.setRemoteGun(ownAv._r, Math.max(0, CFG.WEAPON_ORDER.indexOf(Weapons.currentName())));
        Avatars.setGear(ownAv, UI.worn.h, UI.worn.a);
        ownAv.group.visible = true;
        var g2 = ownAv.group;
        g2.position.set(PlayerCtl.pos.x, PlayerCtl.pos.y, PlayerCtl.pos.z);
        g2.rotation.y = -PlayerCtl.yaw + Math.PI;
        if (isFinite(PlayerCtl.pos.y)) ownAv.baseY = PlayerCtl.pos.y;
        var dxw = PlayerCtl.pos.x - ownLast.x, dzw = PlayerCtl.pos.z - ownLast.z;
        var movedNow = Math.sqrt(dxw * dxw + dzw * dzw);
        var cs = Math.cos(PlayerCtl.yaw), sn = Math.sin(PlayerCtl.yaw);
        var lz = dxw * sn - dzw * cs, lx = -dxw * cs - dzw * sn;   /* v2.14.1: the body frame, as in net.js (it was the wrong compass) */
        var mag = Math.sqrt(lx * lx + lz * lz) || 1;
        ownLast.x = PlayerCtl.pos.x; ownLast.z = PlayerCtl.pos.z;
        Avatars.poseAvatar(ownAv, {
          moved: movedNow, mx: lx / mag, mz: lz / mag,
          run: PlayerCtl.moveState === 2, crouch: PlayerCtl.crouch, prone: PlayerCtl.prone,
          dead: false, deadT: 0, rx: PlayerCtl.pitch, ry: PlayerCtl.yaw, lean: PlayerCtl.lean,
          reloading: Weapons.isReloading(),
          seat: ownSeat,
          dist: 4, dt: dt
        });
        if (ownSeat) Vehicles.sit(g2, ownSeat);
      });

      /* Remote avatars are their own step. This is the one that broke in team
         mode, and starving everything below it is exactly what must not
         happen again. */
      step('remotes', function () {
        Net.updateRemotes(dt, camera);   // camera drives avatar distance LOD
      });
      step('netsend', function () { Net.sendState(); });

      /* FX ageing is deliberately its own step and deliberately AFTER nothing
         it depends on. If this is skipped, effects never expire and the screen
         fills with permanent muzzle flashes and tracers. */
      step('fx', function () {
        FX.update(dt);
        FX.applyShake(camera);
        FX.updateFlash(dt);
      });
      step('pickups', function () { Pickups.update(dt); });
      step('minimap', function () { Minimap.update(); });
      /* v11.0 PUBG-style compass strip, top of the HUD. One transform per
         frame on a strip built once — see UI.updateCompass. Its own step so a
         DOM fault in it cannot starve audio or the clock below. */
      step('compass', function () { UI.updateCompass(PlayerCtl.yaw); });

      step('audio', function () {
        camera.getWorldDirection(fwdV);
        AudioSys.updateListener(camera.position, fwdV, upV);
      });

      // match timer + team score
      timerAccum += dt;
      if (timerAccum > 0.25) {
        timerAccum = 0;
        step('hud', function () {
          var m = Net.getMatch();
          // roof-overhead probe -> indoor echo routing
          var CC = World.colliders, px = PlayerCtl.pos.x, py = PlayerCtl.pos.y, pz = PlayerCtl.pos.z, ind = false;
          for (var ci = 0; ci < CC.length; ci++) {
            var cc = CC[ci];
            if (px >= cc[0] && px <= cc[3] && pz >= cc[2] && pz <= cc[5] && cc[1] > py + 0.6 && cc[1] < py + 9) { ind = true; break; }
          }
          AudioSys.setIndoors(ind);
          var teamsOn = CFG.MODES[m.mode] && CFG.MODES[m.mode].teams;
          if (teamsOn) UI.setTeamScore(Net.getTeamKills(), Net.getMyTeam(), true);
          if (m.minutes > 0) {
            var serverNow = Date.now() + m.serverOffset;
            var remain = Math.max(0, m.startedAt + m.minutes * 60000 - serverNow);
            var mm = Math.floor(remain / 60000);
            var ss = Math.floor((remain % 60000) / 1000);
            UI.setTimer(mm + ':' + (ss < 10 ? '0' : '') + ss);
          } else UI.setTimer('\u221e');
        });
      }

      // flickering warehouse / street light
      step('flicker', function () {
        if (!flickerBases) flickerBases = World.flickers.map(function (l) { return l.intensity; });
        World.flickers.forEach(function (l, i) {
          if (Math.random() < 0.06) l.intensity = flickerBases[i] * (0.55 + Math.random() * 0.6);
        });
      });
    }

    /* v9.11: while eliminated the camera is driven by the spectator instead of
       the player controller. Placed here, after everything else has updated, so
       it follows the subject's INTERPOLATED position for this frame rather than
       last frame's. */
    updateSpectator(dt);

    /* ===== v11.0 - THE LAST TWO ROUTES TO A BLACK WORLD =====

       Context loss (v9.5) and the outside-the-guard throws (v10.16) are
       handled above. What remained:

       1. A NaN CAMERA. One bad frame of physics (a NaN velocity, a corrupted
          collider) poisons camera.position, and three.js then culls the entire
          scene against NaN planes — every mesh fails the test and the frame
          renders pure black while the loop hums along at 60 fps. Input still
          works, the HUD still draws (it is DOM), which is exactly the "map
          turned black but I can move the screen" report. The guard restores
          the last finite camera pose and names the fault once.

       2. A SILENT ZERO-DRAW FRAME. Whatever the cause — a future regression,
          a driver event the context handlers missed — if the world is built,
          the match is on, and the renderer reports 0 draw calls for two whole
          seconds, something upstream has emptied the scene. The watchdog
          rebuilds once per match and says so. It is a net, not a fix: the
          reportError names it so the actual trigger can be found, which is the
          same philosophy as v8.30's error surface. */
    step('camguard', function () {
      if (isFinite(camera.position.x) && isFinite(camera.position.y) &&
          isFinite(camera.position.z) && isFinite(camera.rotation.x) &&
          isFinite(camera.rotation.y)) {
        _camSafe.pos.copy(camera.position);
        _camSafe.rx = camera.rotation.x; _camSafe.ry = camera.rotation.y;
      } else {
        camera.position.copy(_camSafe.pos);
        camera.rotation.x = _camSafe.rx; camera.rotation.y = _camSafe.ry;
        camera.rotation.z = 0;
        reportError('camera', 'non-finite camera pose restored from last good frame');
      }
    });

    /* v9.5: never draw into a dead context. Every call throws while the GPU
       side is gone, which floods the console and hides the one message that
       matters — the context-lost warning. */
    if (!contextLost) renderer.render(scene, camera);

    /* ===== v12.0 - THE LIGHT SENTINEL (screenshot: world black, HUD alive) =====
       Field evidence shows a state the deterministic paths cannot produce
       (probed): meshes render, minimap renders, sky survives — every light
       gone, so the whole Lambert world draws pure black while emissive props
       float in it. drawwatch is blind to it BY DESIGN (draw calls > 0). This
       sentinel checks the one cheap invariant instead: a built, playing world
       must have at least one registered light. On violation it reports a
       census (registered count, stray isLight count, background/fog state) —
       so the NEXT occurrence names its trigger — and repairs through
       World.relight(), once per match, same latch philosophy as drawwatch.
       Every 30 frames: the check is three property reads, but there is no
       reason to pay even that per-frame. */
    step('lightwatch', function () {
      if (contextLost || !playing || !World.isBuilt()) { _lightFrames = 0; return; }
      if ((_lightFrames = (_lightFrames + 1) % 30) !== 0) return;
      if (World.lightCount && World.lightCount() > 0) return;
      if (_relitThisMatch) return;
      _relitThisMatch = true;
      var strays = 0; try { scene.traverse(function (o) { if (o.isLight) strays++; }); } catch (e) {}
      reportError('lightwatch', 'built world has 0 registered lights (strays=' + strays +
        ', bg=' + (scene.background ? 'set' : 'null') + ', fog=' + (scene.fog ? 'set' : 'null') +
        ', map=' + (World.builtMap || '?') + ') — relighting');
      try { if (World.relight(currentMapId || World.builtMap)) UI.toast('Lighting recovered'); }
      catch (err) { reportError('lightwatch relight', err); }
    });

    step('drawwatch', function () {
      if (contextLost || !playing || !World.isBuilt()) { _blackFrames = 0; return; }
      var calls = renderer.info && renderer.info.render ? renderer.info.render.calls : 1;
      if (calls > 0) { _blackFrames = 0; return; }
      if (++_blackFrames < 120) return;                    // ~2 s of provably empty frames
      _blackFrames = 0;
      if (_rebuiltThisMatch) return;                       // one rescue per match, then it is a report
      _rebuiltThisMatch = true;
      reportError('blackscreen', 'renderer drew 0 calls for 2s — rebuilding the world');
      var hsnap = null;
      try { hsnap = window.Vehicles && Vehicles.havocSnap ? Vehicles.havocSnap() : null; } catch (e0) { hsnap = null; }   /* v2.20: what is burning and what is a wreck */
      try {
        World.reset();
        World.buildMap(scene, currentMapId || 'urban');
        Minimap.invalidate(); Minimap.init();
        Pickups.build(scene);
        UI.toast('Display recovered');
      } catch (err) { reportError('blackscreen rebuild', err); }
      try { if (hsnap) Vehicles.havocRedo(hsnap); } catch (err3) { reportError('havoc redo', err3); }                       /* ...goes back on the rebuilt vehicles */
    });
  }

  return {
    /* v8.22: exposed so Minimap can read the LIVE fov for its wedge. It is
       lerped every frame for ADS and sniper zoom, so a constant would leave
       the dial claiming a 75-degree cone while the player is scoped at 8. */
    getCamera: function () { return camera; },
    init: init,
    onMatchStart: onMatchStart,
    onRejoin: onRejoin,               // v11.0: token/name reclaim resume
    onRecovered: onRecovered,         // v11.0: transport-recovery resume
    onLocalSpawn: onLocalSpawn,
    onLocalDeath: onLocalDeath,
    cycleSpectate: cycleSpectate,
    stopSpectating: stopSpectating,
    onMatchEnd: onMatchEnd,
    onBackToLobby: onBackToLobby,
    setShadows: setShadows
  };
})();

window.addEventListener('DOMContentLoaded', function () { Game.init(); });
