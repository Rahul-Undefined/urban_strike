/* lineup.js — THE STAGING AREA'S LINE-UP (v2.23.0)

   Rahul, 4 December: "staging area ko thora modern kar sakte hai like abhi
   sirf names aata h aisa hota ki pura player ka avatar ek ek karke join
   karta ... Avatar ke neeche player name rehta ... team mode mei opponent team
   ka abhi waise add hoga ache se animation ke saath banao, aur dress wagera
   ussi hisab se karo, phir start karne pe normal jaise animation hota hai
   waise hoga."

   WHAT IT IS. The roster in the middle of the staging area was a list of
   names. It is now a stage: everybody in the room stands on it as the operator
   they will be in the match — the same body Avatars builds for the match, the
   face their callsign gives them, the dress colour of their side — and their
   name is on a plate at their feet. They WALK ON, one at a time. Two sides
   stand facing each other across a gap, each in its own colour, each walking
   on from its own wing. Somebody who leaves walks off; somebody moved to the
   other side walks across; when the room fills, everybody shuffles up and the
   camera pulls back; past eight, a second rank stands on a step behind.

   THE LIST IS STILL THE LIST. Nothing about the roster's markup changed: every
   row UI.updateLobby builds — the name, HOST / YOU / READY / BOT, the host's
   move and kick buttons, the side headers with their rename box and dress
   colour — is the same element with the same handlers. This file only MOVES
   those elements to where their operator stands, every frame. Who stands with
   whom is read back from the list itself, so the stage cannot disagree with it.

   BOT OPS: WHO YOU ARE UP AGAINST (v2.24.0). Rahul, asked whether he wanted
   the enemy drawn behind the strike team: "Build it." In a Bot Ops room the
   hostile operators stand in the dark behind your squad: black shapes against
   the threat's colour, one for every operator the room will actually fight
   (CFG.botCountFor — the same number the briefing prints). They step out of
   the dark after the squad has walked on; more come when the squad grows.
   They are nobody: no names, no faces, no plates.

   IT MUST NEVER BE THE REASON THE ROOM IS UNUSABLE (the rule showcase.js set).
   It is a second WebGL context. If there is no WebGL, if the context will not
   allocate, if anything here throws, the stage switches itself off for the
   session, `#screen-lobby` loses its `lineup-on` class, and the staging area
   is the list it was in v2.22. Narrow screens (under 900 px) keep the list.

   AND IT COSTS THE MATCH NOTHING. It draws at 30 frames a second at most,
   without shadows, only while the staging area is on screen; stop() frees the
   renderer and the context the moment a match starts (game.js) or the room is
   left, and the frame loop stops itself if it ever finds the screen gone. */
var Lineup = (function () {
  'use strict';

  var SLOT = 0.78;          // metres between two operators standing side by side
  var LINE_MAX = 8;         // a rank holds this many before a second rank forms
  var SIDE_MAX = 4;         // ...and with two sides, each side's rank holds this many
  var GAP = 0.5;            // between two squads in the same rank
  var VS_GAP = 1.5;         // between two SIDES: they stand apart
  var BACK_Z = -1.15, BACK_Y = 0.44;   // the second rank: behind, on a step
  var TURN = 0.30;          // everybody stands a quarter-turned, the weapon towards you (a line of people square-on is a row of pegs)
  var FACE = 0.52;          // two sides turn this far to face each other
  var WIDE = 9.6 * SLOT;    // a rank wider than this is split in two

  /* ---------- PURE: where everybody stands ----------
     groups: [{ n }] in the order the roster lists them (a side with nobody in it still has its place).
     Returns { slots: [{ g, i, x, y, z, line, yaw }], marks: [{ g, x, y, z, line }], heads: [{ g, x, line }],
               half, lines, vs }
     slots[k] is where member i of group g stands; marks are the empty places of sides with nobody; heads is where
     each group's header goes. x is across the stage (+x is the right of the picture), z towards the camera. */
  function layout(groups) {
    var G = groups.length, out = { slots: [], marks: [], heads: [], half: SLOT, lines: 1, vs: G === 2 };
    if (!G) return out;
    var i, g, n, f, b, x;
    function put(gi, mi, px, line, yaw) {
      out.slots.push({ g: gi, i: mi, x: px, y: line ? BACK_Y : 0, z: line ? BACK_Z : 0, line: line, yaw: yaw });
      if (Math.abs(px) + SLOT / 2 > out.half) out.half = Math.abs(px) + SLOT / 2;
      if (line) out.lines = 2;
    }
    if (G === 1) {
      n = groups[0].n | 0;
      f = n <= LINE_MAX ? n : Math.ceil(n / 2); b = n - f;
      for (i = 0; i < f; i++) { x = (i - (f - 1) / 2) * SLOT; put(0, i, x, 0, TURN - x * 0.03); }
      /* the rank behind looks between the shoulders of the rank in front */
      for (i = 0; i < b; i++) { x = (i - (b - 1) / 2) * SLOT + (b === f ? SLOT / 2 : 0); put(0, f + i, x, 1, TURN - x * 0.03); }
      if (!n) out.marks.push({ g: 0, x: 0, y: 0, z: 0, line: 0 });
      out.heads.push({ g: 0, x: 0, line: b ? 1 : 0 });
      return out;
    }
    if (G === 2) {
      /* two sides: the first on the left, the second on the right, each filling outwards from the gap — so somebody
         joining never moves anybody who is already standing — and turned a little to face the other */
      for (g = 0; g < 2; g++) {
        var s = g ? 1 : -1; n = groups[g].n | 0;
        f = n <= SIDE_MAX ? n : Math.ceil(n / 2); b = n - f;
        for (i = 0; i < f; i++) put(g, i, s * (VS_GAP / 2 + SLOT / 2 + i * SLOT), 0, -s * FACE);
        for (i = 0; i < b; i++) put(g, f + i, s * (VS_GAP / 2 + SLOT + i * SLOT), 1, -s * FACE);
        if (!n) { out.marks.push({ g: g, x: s * (VS_GAP / 2 + SLOT / 2), y: 0, z: 0, line: 0 }); if (VS_GAP / 2 + SLOT > out.half) out.half = VS_GAP / 2 + SLOT; }
        out.heads.push({ g: g, x: s * (VS_GAP / 2 + Math.max(1, f) * SLOT / 2), line: b ? 1 : 0 });
      }
      return out;
    }
    /* squads: each stands together; too many for one rank and the later squads stand on the step behind */
    var w = [], total = 0, people = 0;
    for (g = 0; g < G; g++) { w[g] = Math.max(1, groups[g].n | 0) * SLOT; total += w[g]; people += Math.max(1, groups[g].n | 0); }
    total += (G - 1) * GAP;
    var lineOf = [], cut = G;
    if (total > WIDE) { var acc = 0; cut = 0; for (g = 0; g < G; g++) { if (acc >= people / 2) break; acc += Math.max(1, groups[g].n | 0); cut = g + 1; } }
    for (g = 0; g < G; g++) lineOf[g] = g < cut ? 0 : 1;
    for (var line = 0; line < 2; line++) {
      var span = 0, cnt = 0;
      for (g = 0; g < G; g++) if (lineOf[g] === line) { span += w[g]; cnt++; }
      if (!cnt) continue;
      span += (cnt - 1) * GAP;
      var cx = -span / 2;
      for (g = 0; g < G; g++) {
        if (lineOf[g] !== line) continue;
        n = groups[g].n | 0;
        for (i = 0; i < n; i++) { x = cx + SLOT / 2 + i * SLOT; put(g, i, x, line, TURN - x * 0.03); }
        if (!n) { out.marks.push({ g: g, x: cx + SLOT / 2, y: line ? BACK_Y : 0, z: line ? BACK_Z : 0, line: line }); if (line) out.lines = 2; if (Math.abs(cx) + SLOT > out.half) out.half = Math.abs(cx) + SLOT; }
        out.heads.push({ g: g, x: cx + w[g] / 2, line: line });
        cx += w[g] + GAP;
      }
    }
    return out;
  }

  /* ---------- PURE: where the hostiles stand (Bot Ops) ----------
     n of them, on rising ground behind the squad: three ranks, each further back and a little higher, each standing
     in the gaps of the one in front. Filled from the FLANKS in, front rank first — the middle of the front rank is
     behind your own squad, where nobody would see them; the wings are in the open.
     Returns [{ x, y, z, rank }] in the order they step out. */
  var FOE_RANKS = [{ z: -5.0, y: 0.40, n: 9 }, { z: -6.2, y: 0.60, n: 8 }, { z: -7.4, y: 0.76, n: 9 }];
  var FOE_STEP = 1.05, FOE_MAX = 26;
  function foeLayout(n) {
    var out = [], r, k;
    n = Math.max(0, Math.min(FOE_MAX, n | 0));
    for (r = 0; r < FOE_RANKS.length && out.length < n; r++) {
      var R = FOE_RANKS[r], xs = [];
      for (k = 0; k < R.n; k++) xs.push((k - (R.n - 1) / 2) * FOE_STEP);
      /* outermost first, a left then a right, working in */
      xs.sort(function (p, q) { return (Math.abs(q) - Math.abs(p)) || (p - q); });
      for (k = 0; k < xs.length && out.length < n; k++) out.push({ x: xs[k], y: R.y, z: R.z, rank: r });
    }
    return out;
  }

  /* ---------- v2.26: THE FRAME HOLDS WHAT IS WRITTEN ----------
     The camera's distance and height were set by eye for a stage about 460 px tall. On a shorter one — a laptop at
     125 % or 150 % scaling gives the whole window 585 to 730 px — the plates under the operators' feet were off the
     bottom edge (21 px of them at 269 px), and with a small team room (1 v 1, 2 v 2) the two sides' headers were off
     the top at ANY size (46 px over, at 461). The stage clips, so they were simply not there.
     rowPx: where a point of the stage (height y, depth z) is drawn, in px from the top of a stage H px tall, by a
            camera 0.42 m above the height `cy` it looks at and `d` m back — the same camera step() sets.
     hold:  that camera, moved only as far as it takes: it looks lower or higher while there is room at the other
            edge, and stands back when there is none. A stage where everything already fits is returned untouched.
     Both pure. */
  var FOOT_PX = 50, HEAD_PX = 6, HEAD_Y = 1.80, HDR_PX = 36, UP_PX = 34, LOW_PX = 86;
  function rowPx(y, z, cy, d, H) {
    var fy = -0.42, fz = -(d + 0.35), len = Math.sqrt(fy * fy + fz * fz), vy = y - (cy + 0.42), vz = z - d;
    var depth = (vy * fy + vz * fz) / len, up = (vy * -fz + vz * fy) / len;
    return H / 2 * (1 - up / (depth * Math.tan(FOV * Math.PI / 360)));
  }
  function hold(d, cy, H, topY, topZ, topPx, footPx) {
    if (!(H > 60)) return { d: d, y: cy };
    var tanH = Math.tan(FOV * Math.PI / 360);
    for (var i = 0; i < 48; i++) {
      var under = rowPx(-0.05, 0, cy, d, H) + footPx - (H - 1), over = 1 - (rowPx(topY, topZ, cy, d, H) - topPx);
      if (under <= 1 && over <= 1) break;
      var mpp = 2 * d * tanH / H;                                          // what a pixel is worth in metres, at the line
      if (under > 1 && over < -1) cy -= Math.min(under, -over) * mpp;           // room overhead: look lower, and the line rises
      else if (over > 1 && under < -1) cy += Math.min(over, -under) * mpp;      // room underfoot: look higher
      else d *= 1.02;                                                      // no room either way: stand back
    }
    return { d: d, y: cy };
  }

  /* ---------- everything below needs a browser ---------- */
  var cv = null, stage = null, ul = null, vsEl = null, screen = null;
  var renderer = null, scene = null, cam = null, raf = 0, live = false, failed = false;
  var actors = {}, marks = [], L = null, groupsNow = [], headEls = [];
  var lastT = 0, lastDraw = 0, W = 0, H = 0, camD = 6.2, camY = 0.82, called = false;
  var floor = null, riser = null, glow = [null, null], ringGeo = null, markGeo = null, blobMat = null, blobGeo = null;
  var V = null, GUNS = ['ak47', 'm4a1', 'uzi', 'shotgun', 'sniper'], RIFLES = ['ak47', 'm4a1'];
  var READY = 0x5fe08a, FOV = 24, LIFE = 0.62;
  var foes = [], foeGlow = null, foeHaze = null, foeEl = null, foeRgb = '', foeEye = null, foeShown = -1;
  var bubbles = [], menuEl = null, hoverId = null, over = null;

  function hash(str) { var h = 2166136261; str = String(str || ''); for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function angDiff(a, b) { var d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
  function onScreen() {
    if (!screen) screen = document.getElementById('screen-lobby');
    var menu = document.getElementById('menu-layer');
    return !!(screen && screen.classList.contains('active') && menu && !menu.classList.contains('hidden'));
  }
  function want() {
    return !failed && typeof THREE !== 'undefined' && typeof Avatars !== 'undefined' && onScreen() && (window.innerWidth || 0) >= 900;
  }

  function fail(why) {
    failed = true;
    stop();
    if (window.console && console.info) console.info('[lineup] off for this session: ' + why);
  }

  function floorTex() {
    var c = document.createElement('canvas'); c.width = 512; c.height = 512;
    var x = c.getContext('2d');
    x.clearRect(0, 0, 512, 512);
    var g = x.createRadialGradient(256, 256, 10, 256, 256, 250);
    g.addColorStop(0, 'rgba(78,90,108,0.9)'); g.addColorStop(0.5, 'rgba(32,39,50,0.62)'); g.addColorStop(1, 'rgba(10,12,16,0)');
    x.fillStyle = g; x.fillRect(0, 0, 512, 512);
    /* painted lines, like a parade square — they give the feet something to stand on */
    x.strokeStyle = 'rgba(190,205,225,0.11)'; x.lineWidth = 1;
    for (var i = 0; i <= 32; i++) { x.beginPath(); x.moveTo(i * 16, 0); x.lineTo(i * 16, 512); x.stroke(); x.beginPath(); x.moveTo(0, i * 16); x.lineTo(512, i * 16); x.stroke(); }
    /* ...and it goes out to nothing before its edge: there is no edge to see */
    var m = x.createRadialGradient(256, 256, 96, 256, 256, 252);
    m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(1, 'rgba(0,0,0,1)');
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = m; x.fillRect(0, 0, 512, 512);
    return new THREE.CanvasTexture(c);
  }
  function softTex(inner) {
    var c = document.createElement('canvas'); c.width = 64; c.height = 64;
    var x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, inner); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  function start() {
    if (live) return true;
    try {
      stage = document.getElementById('lineup-stage'); cv = document.getElementById('lineup-cv');
      ul = document.getElementById('lobby-players'); vsEl = document.getElementById('lineup-vs');
      if (!stage || !cv || !ul) { failed = true; return false; }
      renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'low-power' });
      if (!renderer || !renderer.getContext || !renderer.getContext()) { fail('no webgl context'); return false; }
      renderer.setClearColor(0x000000, 0);
      scene = new THREE.Scene();
      cam = new THREE.PerspectiveCamera(FOV, 2, 0.1, 60);
      V = new THREE.Vector3();
      scene.add(new THREE.HemisphereLight(0x97a4b8, 0x1b2028, 1.0));
      var key = new THREE.DirectionalLight(0xffe2bd, 1.05); key.position.set(2.4, 4.2, 5.5); scene.add(key);
      var rim = new THREE.DirectionalLight(0x78a8dc, 0.55); rim.position.set(-3.5, 2.6, -3); scene.add(rim);
      floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), new THREE.MeshBasicMaterial({ map: floorTex(), transparent: true, depthWrite: false }));
      floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.001, -0.6); floor.renderOrder = 0; scene.add(floor);
      riser = new THREE.Mesh(new THREE.BoxGeometry(1, BACK_Y, 1.15), new THREE.MeshLambertMaterial({ color: 0x232a34 }));
      riser.position.set(0, BACK_Y / 2 - 0.001, BACK_Z); riser.visible = false; scene.add(riser);
      var gt = softTex('rgba(255,255,255,0.9)');
      for (var k = 0; k < 2; k++) {
        glow[k] = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 4.2), new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow[k].rotation.x = -Math.PI / 2; glow[k].position.set(k ? 3 : -3, 0.002, -0.3); glow[k].renderOrder = 1; scene.add(glow[k]);
      }
      /* Bot Ops: the light the hostiles stand against, and the mist at their feet. Both dark until there is somebody to show. */
      foeGlow = new THREE.Mesh(new THREE.PlaneGeometry(34, 9), new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      foeGlow.position.set(0, 2.0, -9.5); foeGlow.renderOrder = 0; foeGlow.userData.on = 0; scene.add(foeGlow);
      foeHaze = new THREE.Mesh(new THREE.PlaneGeometry(30, 2.6), new THREE.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      foeHaze.position.set(0, 0.5, -4.1); foeHaze.renderOrder = 4; scene.add(foeHaze);
      foeEl = document.getElementById('lineup-foe'); foeRgb = ''; foeShown = -1;
      ringGeo = new THREE.RingGeometry(0.33, 0.40, 40); markGeo = new THREE.RingGeometry(0.30, 0.325, 40);
      blobGeo = new THREE.PlaneGeometry(1.05, 1.05);
      blobMat = new THREE.MeshBasicMaterial({ map: softTex('rgba(0,0,0,0.72)'), transparent: true, depthWrite: false });
      live = true; called = false; lastT = 0; lastDraw = 0; W = 0; H = 0;
      if (!screen) screen = document.getElementById('screen-lobby');
      screen.classList.add('lineup-on');
      /* v2.25: with the stage up, the staging area is laid out to the window's height (style.css, .lineup-fit) */
      menuEl = document.getElementById('menu-layer'); if (menuEl) menuEl.classList.add('lineup-fit');
      if (document.body) document.body.classList.add('lineup-fit');     // (the music switch in the corner steps out of the READY button's way)
      stage.addEventListener('dblclick', onDbl); stage.addEventListener('mousemove', onMove); stage.addEventListener('mouseleave', onLeave);
      /* v2.26: the clouds' own layer. The stage clips (its light, its plates), and a cloud stands OVER a head that is
         already at the stage's top edge — in a room of eight or fewer the whole of it was above that edge, and so not
         drawn at all. This is a strip of no height laid exactly along the stage's top: the same origin, nothing clipped. */
      over = document.createElement('div'); over.className = 'lineup-over';
      if (stage.parentNode) stage.parentNode.insertBefore(over, stage);
      raf = requestAnimationFrame(frame);
      return true;
    } catch (e) { fail('start threw: ' + (e && e.message)); return false; }
  }

  function dropActor(a) {
    try {
      if (scene) { scene.remove(a.hold); scene.remove(a.ring); scene.remove(a.blob); }
      if (a.ring && a.ring.material) a.ring.material.dispose();
      Avatars.disposeAvatar(a.av);
    } catch (e) { /* teardown */ }
  }

  function stop() {
    var was = live;
    live = false; called = false; L = null; groupsNow = []; headEls = [];
    try {
      for (var bi = 0; bi < bubbles.length; bi++) if (bubbles[bi].el.parentNode) bubbles[bi].el.parentNode.removeChild(bubbles[bi].el);
      bubbles = []; hoverId = null;
      if (over && over.parentNode) over.parentNode.removeChild(over);
      over = null;
      if (menuEl) menuEl.classList.remove('lineup-fit');
      if (document.body) document.body.classList.remove('lineup-fit');
      if (stage) { stage.removeEventListener('dblclick', onDbl); stage.removeEventListener('mousemove', onMove); stage.removeEventListener('mouseleave', onLeave); stage.style.cursor = ''; stage.removeAttribute('title'); }
    } catch (e0) { /* teardown */ }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    try {
      for (var id in actors) dropActor(actors[id]);
      actors = {};
      for (var f = 0; f < foes.length; f++) dropFoe(foes[f]);
      foes = [];
      [foeGlow, foeHaze].forEach(function (m) { if (m) { if (scene) scene.remove(m); m.material.dispose(); m.geometry.dispose(); } });   // their texture is the floor glow's: freed with it
      foeGlow = foeHaze = null;
      if (foeEye) { if (foeEye.map) foeEye.map.dispose(); foeEye.dispose(); foeEye = null; }
      for (var i = 0; i < marks.length; i++) { if (scene) scene.remove(marks[i]); if (marks[i].material) marks[i].material.dispose(); }
      marks = [];
      [floor, riser, glow[0], glow[1]].forEach(function (m) { if (m && m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } if (m && m.geometry) m.geometry.dispose(); });
      floor = riser = null; glow = [null, null];
      [ringGeo, markGeo, blobGeo].forEach(function (g) { if (g) g.dispose(); });
      if (blobMat) { if (blobMat.map) blobMat.map.dispose(); blobMat.dispose(); }
      ringGeo = markGeo = blobGeo = blobMat = null;
      if (renderer) {
        var gl = renderer.getContext && renderer.getContext();
        renderer.dispose();
        var ext = gl && gl.getExtension && gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
        renderer = null;
        /* a canvas whose context has been given back cannot be given another: the next stage gets a new canvas */
        if (cv && cv.parentNode) { var fresh = cv.cloneNode(false); cv.parentNode.replaceChild(fresh, cv); }
        cv = null;
      }
      scene = null; cam = null;
    } catch (e) { /* teardown must not throw into the match start path */ }
    try {
      if (!screen) screen = document.getElementById('screen-lobby');
      if (screen) screen.classList.remove('lineup-on', 'lineup-two', 'lineup-many', 'lineup-foes');
      if (foeEl) { foeEl.innerHTML = ''; foeEl = null; }
      if (was && ul) for (var k = 0; k < ul.children.length; k++) { ul.children[k].style.transform = ''; ul.children[k].classList.remove('ln-in', 'ln-up', 'ln-low'); }
    } catch (e2) { /* the list renders without us */ }
  }

  function makeActor(p, mode) {
    var av = Avatars.buildAvatar(p.name, p.color), h = hash(p.name);
    if (av.tag) av.tag.visible = false;
    if (av.hb && av.hb.sprite) av.hb.sprite.visible = false;
    if (av.xray) av.xray.visible = false;
    /* nobody has found a helmet yet: bare heads, so the face the callsign gives is the face you see. A light vest. */
    Avatars.setGear(av, 0, 1);
    var a = { id: p.id, av: av, gunName: null, name: p.name, color: p.color, x: 0, y: 0, z: 0, yaw: 0, tx: 0, ty: 0, tz: 0, tyaw: 0,
      state: 'in', wait: 0, ready: !!p.ready, rx: -0.3, seed: (h % 628) / 100, line: 0, li: null, look: 0, seen: false };
    var pool = (typeof CFG !== 'undefined' && CFG.isAssault && CFG.isAssault(mode)) ? RIFLES : GUNS;
    Avatars.setRemoteGun(a, Math.max(0, CFG.WEAPON_ORDER.indexOf(pool[h % pool.length])));
    a.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    a.ring.rotation.x = -Math.PI / 2; a.ring.renderOrder = 3;
    a.blob = new THREE.Mesh(blobGeo, blobMat); a.blob.rotation.x = -Math.PI / 2; a.blob.renderOrder = 2;
    /* the match draws its operators 1.6 times life size (Avatars.RIG — they have to read at 150 m). Here they stand
       three metres from the lens: life size, so a place is a place and the camera's sums are in metres */
    a.hold = new THREE.Group(); a.hold.scale.setScalar(LIFE); a.hold.add(av.group);
    a.hold.visible = false; a.ring.visible = false; a.blob.visible = false;
    scene.add(a.hold); scene.add(a.ring); scene.add(a.blob);
    return a;
  }

  /* ---------- Bot Ops: the hostiles ---------- */
  function dropFoe(F) {
    try {
      if (scene) scene.remove(F.hold);
      if (F.eye && F.eye.parent) F.eye.parent.remove(F.eye);
      F.mat.dispose();
      Avatars.disposeAvatar(F.av);
    } catch (e) { /* teardown */ }
  }
  function makeFoe(i) {
    /* the match's own operator, helmet and plates on, with every surface of it — and of its rifle — given ONE flat
       near-black material of this figure's own (the avatars' shared materials are the match's: they are not touched) */
    var av = Avatars.buildAvatar('hostile ' + (i % 5), '#101010');
    if (av.tag) av.tag.visible = false;
    if (av.hb && av.hb.sprite) av.hb.sprite.visible = false;
    if (av.xray) av.xray.visible = false;
    Avatars.setGear(av, 3, 3);
    var F = { av: av, gunName: null, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, wait: 0, seen: false, out: false, a: 0, seed: (i * 2.399) % 6.283, rank: 0 };
    Avatars.setRemoteGun(F, Math.max(0, CFG.WEAPON_ORDER.indexOf(RIFLES[i % RIFLES.length])));
    F.mat = new THREE.MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0 });
    av.group.traverse(function (o) { if (o.isMesh) o.material = F.mat; });
    /* one thing about them is lit: the visor */
    if (!foeEye) foeEye = new THREE.SpriteMaterial({ map: softTex('rgba(255,255,255,1)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    if (av.head) { F.eye = new THREE.Sprite(foeEye); F.eye.scale.set(0.22, 0.06, 1); F.eye.position.set(0, 0.118, 0.215); av.head.add(F.eye); }
    F.hold = new THREE.Group(); F.hold.scale.setScalar(LIFE); F.hold.add(av.group); F.hold.visible = false;
    scene.add(F.hold);
    return F;
  }
  /* n hostiles, in this colour; `delay` is how long the squad's own roll-call still has to run */
  function setFoes(n, rgb, delay) {
    var low = typeof Quality !== 'undefined' && Quality.getTier && /low|potato/i.test(String(Quality.getTier()));
    var P = foeLayout(low ? Math.min(n, 12) : n), i, F, fresh = 0;
    if (rgb && rgb !== foeRgb) {
      foeRgb = rgb;
      var c = new THREE.Color('rgb(' + rgb.replace(/\s+/g, '') + ')');
      foeGlow.material.color.copy(c); foeHaze.material.color.copy(c);
      if (!foeEye) foeEye = new THREE.SpriteMaterial({ map: softTex('rgba(255,255,255,1)'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      foeEye.color.copy(c);
    }
    for (i = 0; i < P.length; i++) {
      F = foes[i];
      if (!F) {
        F = foes[i] = makeFoe(i);
        /* they come forward out of the dark, a tenth of a second apart, once the squad is on */
        F.x = P[i].x; F.y = P[i].y; F.z = P[i].z - 1.7; F.wait = delay + 0.35 + fresh * 0.11; fresh++;
      }
      F.out = false; F.tx = P[i].x; F.ty = P[i].y; F.tz = P[i].z; F.rank = P[i].rank;
    }
    /* fewer than before (somebody left, another map): the last ones step back into it */
    for (i = P.length; i < foes.length; i++) { foes[i].out = true; foes[i].tz = foes[i].z - 1.4; }
    foeGlow.userData.on = P.length ? 1 : 0;
    if (screen) screen.classList.toggle('lineup-foes', n > 0);
    if (foeEl && n !== foeShown) { foeShown = n; foeEl.innerHTML = n > 0 ? '<b>' + n + '</b> HOSTILE OPERATORS' : ''; }
  }
  function stepFoes(dt) {
    for (var i = foes.length - 1; i >= 0; i--) {
      var F = foes[i];
      if (F.wait > 0) { F.wait -= dt; if (F.wait > 0) continue; }
      if (!F.seen) { F.seen = true; F.hold.visible = true; }
      var dz = F.tz - F.z, moved = 0;
      if (Math.abs(dz) > 0.01) { moved = Math.min(Math.abs(dz), (1.5 + Math.abs(dz) * 1.2) * dt); F.z += (dz > 0 ? 1 : -1) * moved; }
      F.x += (F.tx - F.x) * Math.min(1, dt * 4); F.y += (F.ty - F.y) * Math.min(1, dt * 4);
      F.a += ((F.out ? 0 : 1) - F.a) * Math.min(1, dt * (F.out ? 3.2 : 1.9));
      if (F.out && F.a < 0.03) { dropFoe(F); foes.splice(i, 1); continue; }
      F.mat.opacity = F.a;
      F.av.baseY = 0.9;
      F.hold.position.set(F.x, F.y, F.z);
      F.av.group.rotation.y = Math.sin(lastT * 0.0005 + F.seed) * 0.07 - F.x * 0.035;      // they are all looking at the squad
      Avatars.poseAvatar(F.av, { moved: moved / LIFE, mx: 0, mz: F.out ? -1 : 1, run: false, crouch: false, prone: false, dead: false, deadT: 0, rx: -0.22, ry: 0, lean: 0, reloading: false, dist: 60, dt: dt });
    }
    if (foeGlow) {
      var on = foeGlow.userData.on ? 1 : 0, beat = 0.5 + Math.sin(lastT * 0.0011) * 0.07;
      foeGlow.material.opacity += (on * beat - foeGlow.material.opacity) * Math.min(1, dt * 1.6);
      foeHaze.material.opacity += (on * 0.16 - foeHaze.material.opacity) * Math.min(1, dt * 1.6);
      if (foeEye) foeEye.opacity += (on * (0.72 + Math.sin(lastT * 0.004) * 0.12) - foeEye.opacity) * Math.min(1, dt * 1.2);
    }
  }

  /* Read who stands with whom back from the list UI.updateLobby has just built, and send everybody to their place. */
  function sync(d, myId) {
    try {
      /* a room that is in a match has no line-up: its players are in the match (the list is for whoever is waiting).
         Nor has one that is counting down to it: the countdown covers the whole screen, and the context is better
         given back before the map is built than after */
      if (!want() || !d || !d.players || (d.state && d.state !== 'lobby') || d.counting) { if (live) stop(); return; }
      if (!live && !start()) return;
      var mode = d.settings && d.settings.mode, by = {}, i, k;
      for (i = 0; i < d.players.length; i++) by[d.players[i].id] = d.players[i];
      var groups = [], cur = null, rows = ul.children;
      for (i = 0; i < rows.length; i++) {
        var li = rows[i];
        if (li.classList.contains('hdr')) { cur = { hdr: li, team: li.getAttribute('data-team'), ids: [], n: 0 }; groups.push(cur); continue; }
        var pid = li.getAttribute('data-pid');
        if (!pid || !by[pid]) continue;
        if (!cur) { cur = { hdr: null, team: null, ids: [], n: 0 }; groups.push(cur); }
        cur.ids.push(pid); cur.n++;
        li.__pid = pid;
      }
      L = layout(groups); groupsNow = groups;
      var two = L.vs, here = {}, order = 0, first = !called;
      for (k = 0; k < L.slots.length; k++) {
        var s = L.slots[k], id = groups[s.g].ids[s.i], p = by[id], a = actors[id];
        if (!p) continue;
        here[id] = 1;
        /* a new callsign or a new dress colour is a new body, standing where the old one stood */
        if (a && (a.name !== p.name || a.color !== p.color)) {
          var keep = { x: a.x, y: a.y, z: a.z, yaw: a.yaw, state: a.state, wait: a.wait, seen: a.seen };
          dropActor(a); a = actors[id] = makeActor(p, mode);
          a.x = keep.x; a.y = keep.y; a.z = keep.z; a.yaw = keep.yaw; a.state = keep.state === 'out' ? 'idle' : keep.state; a.wait = keep.wait; a.seen = keep.seen; a.pulse = 1;
          a.hold.visible = a.ring.visible = a.blob.visible = keep.seen;
        }
        if (!a) {
          a = actors[id] = makeActor(p, mode);
          /* they come on from a wing: their side's, or the nearer one */
          var wing = two ? (s.g ? 1 : -1) : (s.x >= 0 ? 1 : -1);
          a.x = wing * (Math.max(L.half, 2.4) + 2.6 + (s.line ? 0.8 : 0)); a.z = s.z - 0.55; a.y = s.y; a.yaw = -wing * Math.PI / 2;
          /* the first time the room is seen, everybody already in it walks on one after another; after that, as they arrive */
          a.wait = first ? 0.25 + order * 0.34 : 0.05;
          order++;
        } else if (a.state === 'out') a.state = 'idle';
        a.tx = s.x; a.ty = s.y; a.tz = s.z; a.tyaw = s.yaw; a.line = s.line;
        if (a.ready !== !!p.ready) { a.ready = !!p.ready; a.pulse = 1; }
        a.me = id === myId; a.bot = !!p.bot;
      }
      called = true;
      /* whoever is no longer on the list walks off the way they are nearest to */
      for (id in actors) {
        if (here[id] || actors[id].state === 'out') continue;
        a = actors[id]; a.state = 'out'; a.li = null;
        a.tx = (a.x >= 0 ? 1 : -1) * (Math.max(L.half, 2.4) + 3.2); a.tz = a.z - 0.4; a.tyaw = (a.x >= 0 ? 1 : -1) * Math.PI / 2;
      }
      /* the places of sides with nobody on them */
      while (marks.length < L.marks.length) {
        var mk = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0x8793a3, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
        mk.rotation.x = -Math.PI / 2; scene.add(mk); marks.push(mk);
      }
      for (k = 0; k < marks.length; k++) { marks[k].visible = k < L.marks.length; if (k < L.marks.length) marks[k].position.set(L.marks[k].x, L.marks[k].y + 0.006, L.marks[k].z); }
      /* each plate remembers whose it is; the headers remember where they hang */
      for (i = 0; i < rows.length; i++) {
        li = rows[i];
        if (li.classList.contains('hdr')) continue;
        a = actors[li.__pid]; if (!a) continue;
        a.li = li; li.style.setProperty('--pc', a.color);
        li.classList.toggle('ln-up', !!a.line); li.classList.toggle('ln-me', !!a.me);
        if (a.seen) li.classList.add('ln-in');
      }
      headEls = [];
      for (k = 0; k < L.heads.length; k++) {
        var hd = L.heads[k], gh = groups[hd.g];
        if (!gh.hdr) continue;
        /* one side only (Bot Ops' strike team): the panel's own heading already says who they are */
        if (groups.length === 1) { gh.hdr.classList.remove('ln-in'); continue; }
        /* with squads in two ranks, the front rank's headers hang under their plates; every other header is overhead */
        var low = groups.length > 2 && L.lines === 2 && hd.line === 0;
        gh.hdr.classList.toggle('ln-low', low); gh.hdr.classList.add('ln-in');
        headEls.push({ el: gh.hdr, x: hd.x, line: hd.line, low: low });
      }
      /* the two sides' colours, on the floor and in the VS */
      var cA = null, cB = null;
      if (two) {
        var tc = function (g) { var m = by[g.ids[0]]; return m ? m.color : ((typeof CFG !== 'undefined' && CFG.TEAMS && CFG.TEAMS[g.team] && CFG.TEAMS[g.team].color) || '#8793a3'); };
        cA = tc(groups[0]); cB = tc(groups[1]);
        glow[0].material.color.set(cA); glow[1].material.color.set(cB);
        if (vsEl) { vsEl.style.setProperty('--ca', cA); vsEl.style.setProperty('--cb', cB); }
      }
      glow[0].userData.on = glow[1].userData.on = two ? 1 : 0;
      screen.classList.toggle('lineup-two', two);
      screen.classList.toggle('lineup-many', groups.length > 2);
      /* Bot Ops: the operators this room will fight — as many as the briefing says, in the threat's colour */
      var M = (typeof CFG !== 'undefined' && CFG.MODES && CFG.MODES[mode]) || null, ops = !!(M && M.cat === 'bots' && CFG.botCountFor);
      setFoes(ops ? CFG.botCountFor((d.settings && d.settings.map) || 'urbansmall', d.players.length) : 0,
        ops ? ((screen.style.getPropertyValue('--ops-rgb') || '').trim() || '226,60,50') : '', first ? 0.25 + order * 0.34 : 0);
      riser.visible = L.lines === 2;
      if (riser.visible) {
        var lo = 1e9, hi = -1e9;
        for (k = 0; k < L.slots.length; k++) if (L.slots[k].line) { lo = Math.min(lo, L.slots[k].x); hi = Math.max(hi, L.slots[k].x); }
        for (k = 0; k < L.marks.length; k++) if (L.marks[k].line) { lo = Math.min(lo, L.marks[k].x); hi = Math.max(hi, L.marks[k].x); }
        riser.scale.x = Math.max(1, hi - lo + SLOT * 1.5); riser.position.x = (lo + hi) / 2;
      }
      place();
    } catch (e) { fail('sync threw: ' + (e && e.message)); }
  }

  function resize() {
    var w = stage.clientWidth | 0, h = stage.clientHeight | 0;
    if (w < 40 || h < 40 || (w === W && h === H)) return;
    W = w; H = h;
    var low = typeof Quality !== 'undefined' && Quality.getTier && /low|potato/i.test(String(Quality.getTier()));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 1.5));
    renderer.setSize(W, H, false);
    cam.aspect = W / H; cam.updateProjectionMatrix();
  }

  function step(dt) {
    var id, a, moving = false;
    for (id in actors) {
      a = actors[id];
      if (a.wait > 0) { a.wait -= dt; if (a.wait > 0) continue; }
      if (!a.seen) { a.seen = true; a.hold.visible = true; a.ring.visible = true; a.blob.visible = true; if (a.li) a.li.classList.add('ln-in'); }
      var dx = a.tx - a.x, dz = a.tz - a.z, dist = Math.sqrt(dx * dx + dz * dz), moved = 0, mx = 0, mz = 1, run = false;
      if (dist > 0.012) {
        /* a jog across the stage, a walk for the last of it, a shuffle to make room */
        var vmax = dist > 2.2 ? 4.6 : 2.5, v = Math.min(vmax, dist * 3.2 + 0.35);
        run = v > 3.4; moved = Math.min(dist, v * dt);
        a.x += dx / dist * moved; a.z += dz / dist * moved;
        var head = dist > 0.5 ? Math.atan2(dx, dz) : a.tyaw;
        a.yaw += angDiff(a.yaw, head) * Math.min(1, dt * 9);
        var sn = Math.sin(a.yaw), cs = Math.cos(a.yaw);
        mz = (dx * sn + dz * cs) / dist; mx = (dx * cs - dz * sn) / dist;
        moving = true;
      } else {
        if (a.state === 'out') { dropActor(a); delete actors[id]; continue; }
        if (a.state === 'in') a.state = 'idle';
        /* standing: they breathe (the pose does that) and their weight shifts */
        a.yaw += angDiff(a.yaw, a.tyaw + Math.sin(lastT * 0.0006 + a.seed) * 0.05) * Math.min(1, dt * 6);
      }
      a.y += (a.ty - a.y) * Math.min(1, dt * 7);
      /* nudged: they start, and look about (v2.25) */
      if (a.poke > 0) { a.poke = Math.max(0, a.poke - dt * 1.1); a.yaw += Math.sin(lastT * 0.028) * 0.11 * a.poke; }
      /* weapon low until they are ready; up when they are */
      var rxT = a.ready ? 0.03 : -0.34;
      a.rx += (rxT - a.rx) * Math.min(1, dt * 6);
      a.av.baseY = 0.9;
      a.hold.position.set(a.x, a.y, a.z); a.av.group.rotation.y = a.yaw;
      /* the pose reads distance covered in its own (life-and-a-half) metres */
      Avatars.poseAvatar(a.av, { moved: moved / LIFE, mx: mx, mz: mz, run: run, crouch: false, prone: false, dead: false, deadT: 0, rx: a.rx, ry: a.yaw, lean: 0, reloading: false, dist: 3, dt: dt });
      /* standing, they look at you (two sides look mostly at each other); walking, where they are going */
      a.look += ((moved > 0 ? 0 : 1) - a.look) * Math.min(1, dt * 5);
      if (a.av.head) a.av.head.rotation.y = -a.yaw * (L && L.vs ? 0.45 : 0.85) * a.look;
      a.blob.position.set(a.x, a.y + 0.004, a.z);
      a.ring.position.set(a.x, a.y + 0.008, a.z);
      a.pulse = Math.max(0, (a.pulse || 0) - dt * 1.6);
      var rs = 1 + (a.pulse || 0) * 0.9 + (a.me ? 0.06 : 0);
      a.ring.scale.set(rs, rs, 1);
      a.ring.material.color.set(a.ready ? READY : a.color);
      var ro = a.state === 'out' ? 0 : (a.ready ? 0.9 : 0.5 + Math.sin(lastT * 0.003 + a.seed) * 0.14) * (1 - (a.pulse || 0) * 0.4);
      a.ring.material.opacity += (ro - a.ring.material.opacity) * Math.min(1, dt * 8);
    }
    for (var k = 0; k < 2; k++) if (glow[k]) glow[k].material.opacity += ((glow[k].userData.on ? 0.20 : 0) - glow[k].material.opacity) * Math.min(1, dt * 3);
    stepFoes(dt);
    for (var bi = bubbles.length - 1; bi >= 0; bi--) {
      var B = bubbles[bi]; B.t += dt;
      if (B.t > 3.3 && !B.out) { B.out = true; B.el.classList.add('out'); }
      if (B.t > 3.8 || !actors[B.id]) { if (B.el.parentNode) B.el.parentNode.removeChild(B.el); bubbles.splice(bi, 1); }
    }
    /* the camera stands back far enough for everybody, and comes forward again when they leave */
    if (L) {
      var tanH = Math.tan(FOV * Math.PI / 360), need = (L.half + 0.42) / (tanH * (W / Math.max(1, H)));
      /* two ranks: further back and looking higher — the rank behind, their names over their heads, their side's header over those */
      var two = L.lines === 2, dT = Math.max(two ? 8.7 : 5.3, need), yT = two ? (groupsNow.length > 2 ? 1.02 : 1.14) : 0.82;
      /* v2.26: ...and far enough, and looking at the right height, for the plates and the headers to be inside the stage */
      var hdrUp = false, hdrLow = false, hk;
      for (hk = 0; hk < headEls.length; hk++) { if (headEls[hk].low) hdrLow = true; else hdrUp = true; }
      var fr = two ? hold(dT, yT, H, BACK_Y + (hdrUp ? 2.02 : 1.93), BACK_Z, hdrUp ? UP_PX + 24 : UP_PX, hdrLow ? LOW_PX : FOOT_PX)
                   : hold(dT, yT, H, hdrUp ? 2.02 : HEAD_Y, 0, hdrUp ? HDR_PX : HEAD_PX, FOOT_PX);
      dT = fr.d; yT = fr.y;
      camD += (dT - camD) * Math.min(1, dt * 2.6); camY += (yT - camY) * Math.min(1, dt * 2.6);
    }
    cam.position.set(0, camY + 0.42, camD); cam.lookAt(0, camY, -0.35);
    return moving;
  }

  /* put every plate at its operator's feet (or over their head, in the rank behind), and every header over its side */
  function px(x, y, z) { V.set(x, y, z).project(cam); return [(V.x * 0.5 + 0.5) * W, (-V.y * 0.5 + 0.5) * H]; }
  function place() {
    if (!live || !cam || !W) return;
    cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    var id, a, p, slotPx = Math.abs(px(SLOT, 0, 0)[0] - px(0, 0, 0)[0]);
    stage.style.setProperty('--pw', Math.round(Math.max(58, Math.min(132, slotPx - 4))) + 'px');
    for (id in actors) {
      a = actors[id]; if (!a.li || !a.seen) continue;
      p = a.line ? px(a.x, a.y + 1.93, a.z) : px(a.x, a.y - 0.05, a.z);
      a.li.style.transform = 'translate3d(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px,0)' + (a.line ? ' translateY(-100%)' : '');
    }
    for (var k = 0; k < headEls.length; k++) {
      var h = headEls[k];
      if (h.low) { p = px(h.x, 0, 0); h.el.style.transform = 'translate3d(' + p[0].toFixed(1) + 'px,' + (p[1] + 54).toFixed(1) + 'px,0) translate(-50%,0)'; }
      else { p = px(h.x, (h.line ? BACK_Y : 0) + 2.02, h.line ? BACK_Z : 0); h.el.style.transform = 'translate3d(' + p[0].toFixed(1) + 'px,' + (p[1] - (h.line ? 26 : 4)).toFixed(1) + 'px,0) translate(-50%,-100%)'; }
    }
    for (k = 0; k < bubbles.length; k++) {
      a = actors[bubbles[k].id]; if (!a) continue;
      p = px(a.x, a.y + 1.96, a.z);
      bubbles[k].el.style.transform = 'translate3d(' + p[0].toFixed(1) + 'px,' + (p[1] - (a.line ? 30 : 6)).toFixed(1) + 'px,0) translate(-50%,-100%)';
    }
    if (vsEl && L && L.vs) { p = px(0, 1.05, 0); vsEl.style.transform = 'translate3d(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px,0) translate(-50%,-50%)'; }
  }

  /* ---------- v2.25: nudge ----------
     pick: whose avatar is under this point of the stage (the nearest to the camera, if two overlap).
     A double-click on an avatar is a double-click on that player (UI.tryNudge decides whether it is a nudge);
     bubble: UI hands over the cloud, and it rides over that avatar's head for as long as it lasts. */
  function pick(mx, my) {
    if (!live || !cam || !W) return null;
    var best = null, bz = -1e9, id, a, slotPx = Math.abs(px(SLOT, 0, 0)[0] - px(0, 0, 0)[0]);
    for (id in actors) {
      a = actors[id]; if (!a.seen || a.state === 'out') continue;
      var f = px(a.x, a.y, a.z), h = px(a.x, a.y + 1.9, a.z), half = Math.max(16, slotPx * 0.42) * (a.line ? 0.86 : 1);
      if (mx >= f[0] - half && mx <= f[0] + half && my >= h[1] - 8 && my <= f[1] + 8 && a.z > bz) { bz = a.z; best = id; }
    }
    return best;
  }
  function can(id) { var a = actors[id]; return !!(a && !a.ready && !a.me && !a.bot); }
  function at(e) { var r = stage.getBoundingClientRect(); return pick(e.clientX - r.left, e.clientY - r.top); }
  function onDbl(e) {
    try {
      if (e.target && e.target.closest && e.target.closest('li')) return;        // a plate: the list's own handler has it
      var id = at(e);
      if (id && can(id) && typeof UI !== 'undefined' && UI.tryNudge) { UI.tryNudge(id); e.preventDefault(); }
    } catch (x) { /* a nudge is not worth a fault */ }
  }
  function onMove(e) {
    try {
      var id = (e.target && e.target.closest && e.target.closest('li')) ? null : at(e), ok = id && can(id) ? id : null;
      if (ok === hoverId) return;
      hoverId = ok; stage.style.cursor = ok ? 'pointer' : '';
      if (ok) stage.title = 'Double-click to nudge: \u201cpress READY\u201d'; else stage.removeAttribute('title');
    } catch (x) { }
  }
  function onLeave() { hoverId = null; if (stage) { stage.style.cursor = ''; stage.removeAttribute('title'); } }
  function bubble(id, el) {
    var a = actors[id];
    if (!live || !a || !a.seen || a.state === 'out' || !el) return false;
    for (var i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].id === id) { if (bubbles[i].el.parentNode) bubbles[i].el.parentNode.removeChild(bubbles[i].el); bubbles.splice(i, 1); }   // one cloud a head
    (over && over.parentNode ? over : stage).appendChild(el); bubbles.push({ id: id, el: el, t: 0, out: false });
    a.poke = 1; a.pulse = 1;
    place();
    return true;
  }

  function frame(t) {
    if (!live) return;
    raf = requestAnimationFrame(frame);
    try {
      if (!onScreen()) { stop(); return; }                 // the match started, or the room was left: free everything
      if (t - lastDraw < 31) return;                       // 30 a second is plenty for people standing in a line
      var dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0.033;
      lastT = t; lastDraw = t;
      resize();
      if (!W) return;
      step(dt);
      place();
      renderer.render(scene, cam);
    } catch (e) { fail('frame threw: ' + (e && e.message)); }
  }

  return {
    sync: sync, stop: stop, isLive: function () { return live; }, bubble: bubble, pick: pick,
    layout: layout, SLOT: SLOT, LINE_MAX: LINE_MAX, SIDE_MAX: SIDE_MAX, VS_GAP: VS_GAP, BACK_Y: BACK_Y, BACK_Z: BACK_Z,
    rowPx: rowPx, hold: hold, FOOT_PX: FOOT_PX, HDR_PX: HDR_PX, HEAD_Y: HEAD_Y, HEAD_PX: HEAD_PX, UP_PX: UP_PX,
    foeLayout: foeLayout, FOE_MAX: FOE_MAX, FOE_STEP: FOE_STEP, _foes: function () { return foes; },
    _actors: function () { return actors; }, _layout: function () { return L; }, _cam: function () { return cam; }, _failed: function () { return failed; },
    _step: function (dt) { lastT += dt * 1000; step(dt); place(); if (renderer) renderer.render(scene, cam); }
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Lineup;
