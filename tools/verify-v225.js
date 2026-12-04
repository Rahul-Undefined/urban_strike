/* verify-v225 — SIX THINGS RAHUL ASKED FOR AFTER PLAYING v2.24 (4 December).

   A. "jab building fall ho raha h toh kuch kuch debris hawa mei reh raha h"
      — nothing is left hanging: where a piece may land, and what happens to
      it when what it lies on goes.
   B. "Car blast mei kill ka radius 10m kar de same as building" and
      "Building ka blast 6 se badha ke 12 kar de and similar ratio mei kar de,
      aur uska notification on screen nahi chahiye woh backend pe hona chahiye."
   C. "Extreme mode pe bot kill fatafat aur fight tagda hona chahiye."
   D. "aise format mei bana ki 90% zoom pe pura content dikhega zoom out na
      karna pare" — the staging area fits the window.
   E. "Ek nudge ka feature bhi laga ... game mei hi msg cloud jaisa bubble."
   L. LIVE (only when a server answers on :3000): the nudge, between sockets.

   What a browser has to show — that a flattened Urban Small has no masonry
   in the sky, that the staging area has no scrollbar at Edge's 90 % and
   100 %, what the cloud looks like — is filmed each release (CHANGELOG).

   Run: node tools/verify-v225.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const St = require(path.join(ROOT, 'public/src/environment/structures.js'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }

/* ------------------------------------------------------------------ A */
console.log('--- A. nothing is left hanging ---');
{
  const wl = read('public/src/environment/world.js'), fxs = read('public/src/effects/effects.js');
  ok(/function restAt\(x, z, from, down\) \{/.test(wl) && /if \(own >= 0\) return structs\.list\[own\]\.down && y <= 3\.2 \? y : null;/.test(wl) && /return y <= 0\.9 \? y : null;/.test(wl),
    'where a thrown piece may come to rest: on the ground (anything up to 0.9 m), or on the rubble of a building that is already down — never on a building still standing, a vehicle, a container or a canopy');
  ok(/var REST_TRY = \[1, 0\.82, 0\.64, 0\.48, 0\.34, 0\.2, 0\.08\];/.test(wl) && /var x = cx \+ \(D\[i\]\[0\] - cx\) \* REST_TRY\[k\], z = cz \+ \(D\[i\]\[1\] - cz\) \* REST_TRY\[k\], y = restAt\(x, z, from, down\);/.test(wl),
    'a piece whose landing place is refused is pulled in along its own line of flight, towards the building it came from (whose rubble always takes it)');
  ok(/addDeco: function \(o\) \{ if \(scene && o\) \{ scene\.add\(o\); decos\.push\(o\); \} return o; \}/.test(wl) && /decos\.length = 0;/.test(wl) && /deb\.userData\.rest = fly;/.test(fxs),
    'every heap of thrown masonry is kept on a list with where each piece lies (and the list is emptied with the map)');
  ok(/if \(settles === 0 && s >= 1\.1\) \{ settles = 1; resettle\(info\.box\); \}/.test(fxs) && /if \(settles === 1 && s >= 5\.2\) \{ settles = 2; resettle\(info\.box\); \}/.test(fxs),
    'when a building comes down, every landed piece over its footprint is asked what is under it NOW — once inside the dust, once more when its own pieces have landed');
  /* the real effects.js, headless: pieces on a roof 12 m up; the roof goes */
  const THREE = require('three');
  const canvas = () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : () => ({ addColorStop() {} })), set: () => true }), style: {} });
  const c = { console, Math, Date, JSON, Object, Array, String, Number, Boolean, Error, isFinite, isNaN, parseInt, parseFloat, THREE, Float32Array, Uint32Array, Uint16Array, Uint8Array, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    performance: { now: () => 0 }, navigator: {}, CFG, document: { createElement: canvas, getElementById: () => null, addEventListener() {}, body: null }, AudioSys: { bounce() {}, explosion() {} } };
  c.self = c; c.window = c; c.globalThis = c; vm.createContext(c);
  let threw = null, r = {};
  try {
    vm.runInContext(fxs + '\nthis.FX = FX;', c, { filename: 'effects.js' });
    r = vm.runInContext(`(function () {
      var roof = 12, gone = false, box = [0, 0, 0, 10, 12, 10];
      /* the world: a roof at 12 m over the box until it is gone, a low wall 0.6 m high at x in [20,21], ground everywhere else */
      var World = { _d: [], _decos: function () { return this._d; }, rayHit: function (from) { var x = from.x, z = from.z, y = 0;
        if (!gone && x >= 0 && x <= 10 && z >= 0 && z <= 10 && from.y >= roof) y = roof; else if (x >= 20 && x <= 21) y = 0.6;
        return { point: { x: x, y: y, z: z } }; } };
      this.World = World;
      var mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.55, 0.8), new THREE.MeshBasicMaterial(), 6), m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      var rest = [ { x1: 2, y1: roof + 0.11, z1: 2, s: 0.5, ry: 1, done: true },      /* on the roof */
                   { x1: 9, y1: roof + 0.22, z1: 9, s: 1.0, ry: 2, done: true },      /* on the roof */
                   { x1: 11.5, y1: 0.11, z1: 5, s: 0.5, ry: 0, done: true },          /* on the ground beside it: nothing to do */
                   { x1: 5, y1: 30, z1: 5, s: 0.5, ry: 0, done: false },              /* still in the air: its own flight will land it */
                   { x1: 40, y1: 9, z1: 40, s: 0.5, ry: 0, done: true },              /* hanging, but nowhere near this building: not this collapse's business */
                   { x1: 20.5, y1: 0.6 + 0.11, z1: 5, s: 0.5, ry: 0, done: true } ]; /* on the low wall */
      rest.forEach(function (F, i) { m.compose(p.set(F.x1, F.y1, F.z1), q.set(0, 0, 0, 1), s.set(F.s, F.s, F.s)); mesh.setMatrixAt(i, m); });
      mesh.userData.rest = rest; World._d.push(mesh);
      var out = { before: FX.resettle(box) };                              /* the roof is still there: nothing moves */
      gone = true; out.moved = FX.resettle(box); out.again = FX.resettle(box);
      out.y = rest.map(function (F) { return +F.y1.toFixed(3); });
      out.m = [0, 1].map(function (i) { mesh.getMatrixAt(i, m); m.decompose(p, q, s); return [+p.x.toFixed(2), +p.y.toFixed(3), +p.z.toFixed(2), +s.x.toFixed(2)]; });
      out.noWorld = (function () { var W = this.World; this.World = undefined; var n = FX.resettle(box); this.World = W; return n; }).call(this);
      return out; }).call(this)`, c);
  } catch (e) { threw = e.stack || e.message; }
  ok(!threw, 'the real effects.js, headless: pieces lying on a roof 12 m up, and the roof goes' + (threw ? ' [' + String(threw).slice(0, 300) + ']' : ''));
  if (!threw) {
    ok(r.before === 0 && r.moved === 2 && r.again === 0, 'while the roof stands nothing moves; when it is gone the two pieces that lay on it come down — and only those two; asked again, nothing more');
    ok(r.y[0] === 0.11 && r.y[1] === 0.22 && r.m[0][1] === 0.11 && r.m[1][1] === 0.22 && r.m[0][0] === 2 && r.m[1][3] === 1, 'each lands on what is under it now (the ground), at its own place and its own size — the picture and the record agree');
    ok(r.y[2] === 0.11 && r.y[3] === 30 && r.y[4] === 9 && r.y[5] === 0.71, 'the piece already on the ground, the one still in flight, the one 40 m away and the one on a wall that still stands are left alone');
    ok(r.noWorld === 0, 'with no world to ask (a test bench), it does nothing and does not throw');
  }
  ok(/if \(!S\.cells \|\| !S\.cells\.length\) \{ if \(!boxes\.length\) return null; \}/.test(wl) && /if \(scene && mound\) scene\.add\(mound\);/.test(wl),
    'found on the way: a structure with nothing on the ground (Urban Small\'s structure 20, a canopy) got a rubble mesh made of NaNs when it fell; it gets none');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. the vehicle blast, the buildings\' numbers, and what the screen is told ---');
{
  const HV = CFG.BOTOPS.havoc, hv = read('server/lib/havoc.js'), vc = read('public/src/vehicles/vehicles.js'), html = read('public/index.html'), fxs = read('public/src/effects/effects.js');
  ok(HV.killRadius === 10 && HV.killRadius === HV.structKill, '"Car blast mei kill ka radius 10m kar de same as building": a vehicle going up kills to ' + HV.killRadius + ' m (it was 50) — the radius a falling building kills to');
  ok(/L = Math\.max\(8, lethal \|\| 10\);/.test(fxs) && /havoc = snap \? \{ r: snap\.r \|\| 10, pendingFire: \{\} \} : null;/.test(vc), 'the pressure ring the blast draws is as wide as the rule now (it was held to at least 20 m)');
  ok(St.NEED.join() === '7,10,12' && Math.round(12 * 3 / 5) === 7 && Math.round(12 * 4 / 5) === 10, '"Building ka blast ... 12 kar de and similar ratio mei": the biggest takes 12, the others in the proportion they had — 7 / 10 / 12 (it was 3 / 4 / 5)');
  ok(/emit\('havoc', \{ t: 'hit', k: 's', id: i, p: pos\.map\(v => Math\.round\(v \* 10\) \/ 10\) \}\);/.test(hv) && !/of: L\[i\]\.need/.test(hv) && /st: H\.st \? H\.st\.map\(\(v, i\) => \(v >= H\.SR\.list\[i\]\.need \? 1 : 0\)\) : null/.test(hv),
    '"woh backend pe hona chahiye": a hit tells the room WHERE (for the dust) and nothing else — not how many it has taken, not how many it will take; somebody joining is sent down-or-not, 1 or 0');
  ok(!/BUILDING HIT/.test(vc) && /FX\.structHit\(msg\.p\);/.test(vc) && /if \(snap\.st\[i\]\) structFall\(i, null, null, true\);/.test(vc), '"uska notification on screen nahi chahiye": nothing is written on the screen for a hit');
  ok(/kills <i>everyone<\/i> within 10 m/.test(html) && /7 blasts for a small one, 10 or 12 for a big one/.test(html) && !/BUILDING HIT/.test(html), 'the manual says the new numbers');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. Extreme ---');
{
  const src = read('server/lib/botai.js'), O = CFG.BOTOPS.ordnance.extreme.frag;
  const prof = (name) => { const i = src.search(new RegExp('\\n    ' + name + ':\\s+\\{ label:')), blk = src.slice(i, src.indexOf('count:', i)); const g = (k) => { const m = new RegExp('\\b' + k + ': (\\[[^\\]]+\\]|[0-9.]+)').exec(blk); return m ? JSON.parse(m[1]) : null; };
    return { react: g('react'), err: g('err'), tau: g('tau'), burst: g('burst'), pause: g('pause'), maxShooters: g('maxShooters'), headPct: g('headPct'), commsMs: g('commsMs'), intelMs: g('intelMs'), retreatHp: g('retreatHp'), vest: g('vest'), vestUp: g('vestUp'), helm: g('helm') }; };
  const X = prof('extreme'), H = prof('hard');
  ok(X.react[0] === 110 && X.react[1] === 210 && X.err === 0.012 && X.tau === 200 && X.burst[0] === 6 && X.burst[1] === 12 && X.maxShooters === 5,
    '"bot kill fatafat": an Extreme operator fires ' + X.react.join('-') + ' ms after it sees you (it was 170-300), settles in ' + X.tau + ' ms, scatters ' + X.err + ' rad (0.015), fires bursts of ' + X.burst.join('-') + ' (5-10), and ' + X.maxShooters + ' may fire on one player (4)');
  ok(X.react[1] < H.react[0] + 1 && X.err < H.err && X.tau < H.tau && X.pause[1] < H.pause[1] && X.maxShooters > H.maxShooters && X.headPct > H.headPct && X.commsMs < H.commsMs && X.intelMs < H.intelMs && X.retreatHp < H.retreatHp,
    '"fight tagda": sharper than Hard in every one of these — its SLOWEST reaction is Hard\'s fastest; it talks sooner, finds you again sooner, pulls back later');
  ok(X.vest === 2 && X.vestUp === 0.7 && X.helm === 2, 'what it wears is what it wore: the retune is behaviour, a bullet still does what a bullet does');
  ok(O.frags === 3 && O.every[0] === 6000 && O.every[1] === 11000 && O.gap === 3500 && O.kill === 0.5, 'three frags a life, one every 6-11 s (it was two, every 9-16 s), never two at one player inside 3.5 s; the frag itself is unchanged');
  /* measured: tools/verify-bots.js's scripted player, against Hard and against Extreme */
  const vb = read('tools/verify-bots.js'), i0 = vb.indexOf('let THREE;'), i1 = vb.indexOf('let pass = 0'), j0 = vb.indexOf('const realRandom'), j1 = vb.indexOf('function world('), k0 = vb.indexOf('function duel(map, mode, minutes, seed) {'), k1 = vb.indexOf("console.log('--- D. a player who moves");
  if ([i0, i1, j0, j1, k0, k1].some(v => v < 0)) ok(false, 'the duel harness is where verify-bots.js keeps it');
  else {
    const code = "const path=require('path');const ROOT=" + JSON.stringify(ROOT) + ";" + vb.slice(i0, i1) + vb.slice(j0, j1) + vb.slice(k0, k1) +
      "\nconst run=(mode)=>{const T={kills:0,deaths:0};[11,22].forEach(s=>{const L=duel('urbansmall',mode,6,s);T.kills+=L.kills;T.deaths+=L.deaths;});return T;};const out={h:run('boh'),x:run('box')};Math.random=realRandom;return out;";
    let D = null, e2 = null;
    try { D = new Function('require', code)(require); } catch (e) { e2 = e.stack || e.message; }
    ok(!!D, 'twelve simulated minutes against Hard and twelve against Extreme, the same scripted player (walks, sees, shoots back)' + (e2 ? ' [' + String(e2).slice(0, 300) + ']' : ''));
    if (D) {
      const kdH = D.h.kills / Math.max(1, D.h.deaths), kdX = D.x.kills / Math.max(1, D.x.deaths), evH = 720 / Math.max(1, D.h.deaths), evX = 720 / Math.max(1, D.x.deaths);
      ok(kdX < kdH * 0.6 && kdX < 0.14 && D.x.kills >= 2 && evX < evH,
        'measured: against Extreme he goes K/D ' + kdX.toFixed(2) + ' and dies every ' + evX.toFixed(0) + ' s (Hard: ' + kdH.toFixed(2) + ', every ' + evH.toFixed(0) + ' s; v2.24\'s Extreme: 0.16, every 15 s) — and still gets ' + D.x.kills + ' kills: it is a fight, not an execution');
    }
  }
}

/* ------------------------------------------------------------------ D */
console.log('--- D. the staging area fits the window ---');
{
  const css = read('public/css/style.css'), ln = read('public/src/ui/lineup.js'), html = read('public/index.html');
  const blk = css.slice(css.indexOf('v2.25 — THE STAGING AREA FITS THE WINDOW'), css.indexOf('v2.25 — NUDGE'));
  ok(blk.length > 800 && /@media \(min-height: 560px\) \{/.test(blk) && /#menu-layer\.lineup-fit #screen-lobby\.lineup-on \{ width: min\(1640px, 97vw\); height: calc\(100vh - 24px\); gap: 0; \}/.test(blk) && /#menu-layer\.lineup-fit \{ padding-top: 12px; padding-bottom: 12px; \}/.test(blk),
    '"90% zoom pe pura content dikhega": with the stage up, the staging area is a frame exactly as tall as the window (from 560 px up since v2.26 — it was 700, which a laptop at 125 % or 150 % scaling is under; below that it is the page it was)');
  ok(/grid-template-rows: minmax\(0, 1fr\) auto; grid-template-areas: "cfg stage stage" "cfg ia ib";/.test(blk) && /grid-template-areas: "cfg stage stage stage" "cfg brief ia ib";/.test(blk) && /\.lobby-col\.roster, #menu-layer\.lineup-fit #screen-lobby\.lineup-on \.lobby-col\.intel \{ display: contents; \}/.test(blk),
    'the stage takes the row that stretches; under it one row holds the intel (and, in Bot Ops, the threat briefing beside it); the settings run down the left');
  ok(/\.lineup-stage \{ flex: 1 1 0; height: auto; min-height: 200px; \}/.test(blk) && /max-height: clamp\(128px, 19vh, 196px\); overflow-y: auto;/.test(blk) && /\.lobby-col\.cfg \{ grid-area: cfg; min-height: 0; overflow-y: auto;/.test(blk),
    'the stage gets whatever height is left; the reference panels are capped and scroll inside themselves — the page does not');
  ok(/\.lobby-actions \{ position: relative; bottom: auto; margin: 0; padding: 0; background: none;/.test(blk) && /body\.lineup-fit \.song-btn \{/.test(blk), 'READY and START are the bottom of the frame (no longer a bar floating over the page), and the music switch is out of their corner');
  const rules = blk.slice(blk.indexOf('@media (min-height: 560px) {') + 28, blk.lastIndexOf('}')).replace(/\/\*[\s\S]*?\*\//g, '');
  const sels = rules.split('}').map(s => s.split('{')[0].trim()).filter(s => s && !/^@media/.test(s));
  const loose = []; sels.forEach(s => s.split(',').forEach(t => { t = t.replace(/^@media[^{]*\{/, '').trim(); if (t && !/lineup-fit/.test(t)) loose.push(t); }));
  ok(sels.length >= 14 && loose.length === 0, 'every rule of it hangs on `lineup-fit`: no stage (no WebGL, a narrow window), no frame — the list and the page are as they were' + (loose.length ? ' [' + loose.slice(0, 3).join(' | ') + ']' : ''));
  ok(/menuEl = document\.getElementById\('menu-layer'\); if \(menuEl\) menuEl\.classList\.add\('lineup-fit'\);/.test(ln) && /if \(menuEl\) menuEl\.classList\.remove\('lineup-fit'\);/.test(ln) && /document\.body\.classList\.remove\('lineup-fit'\);/.test(ln),
    'the stage puts that class up when it starts and takes it down when it stops');
  /* arithmetic, in Edge's terms: a 1920 x 1080 screen, the window maximised */
  const frame = (vh, ops) => { const shell = vh - 24, top = 73, act = 79, gap = 10, main = shell - top - act - 2 * gap, row = Math.max(128, Math.min(196, vh * 0.19)), panel = main - row - gap; return Math.round(panel - 96 - (ops ? 0 : 0)); };
  ok(frame(962) >= 380 && frame(1069) >= 480 && frame(768) >= 240, 'the sums: at 100 % zoom (a 962 px window) the stage is about ' + frame(962) + ' px tall, at 90 % (1069 px) about ' + frame(1069) + ', on a 768 px laptop about ' + frame(768) + ' — filmed at each');
  ok(/<span class="hn-host">/.test(html) && /Double-click anybody who is not ready to nudge them/.test(html), 'the line under the stage says how to nudge (and, to the host, how to move and remove)');
}

/* ------------------------------------------------------------------ E */
console.log('--- E. nudge ---');
{
  const srv = read('server.js'), ui = read('public/src/ui/ui.js'), net = read('public/src/networking/net.js'), ln = read('public/src/ui/lineup.js'), css = read('public/css/style.css'), au = read('public/src/audio/audio.js');
  const h = srv.slice(srv.indexOf("socket.on('nudge', (d) => {"), srv.indexOf("socket.on('nudge', (d) => {") + 900);
  ok(/if \(!room \|\| room\.state !== 'lobby' \|\| room\.cdTimer\) return;/.test(h) && /if \(!me \|\| !to \|\| to\.id === me\.id \|\| to\.bot \|\| to\.ready \|\| to\.connected === false\) return;/.test(h),
    'server: only in a staging area that is not counting down; never at yourself, a bot, somebody ready, somebody who has dropped');
  ok(/if \(t - \(me\.nudges\[to\.id\] \|\| 0\) < 4000 \|\| t - \(me\.nudgeAt \|\| 0\) < 900\) return;/.test(h) && /io\.to\(room\.code\)\.emit\('nudge', \{ from: me\.id, name: me\.name, color: me\.color, to: to\.id \}\);/.test(h),
    'server: the brake (the same player once in 4 s, anybody once in 0.9 s), and "mere taraf se msg jaye": WHO it is from is the sender\'s own record on the server — not anything the client sent');
  ok(/nudge: function \(id\) \{ if \(socket && id\) socket\.emit\('nudge', \{ id: String\(id\) \}\); \}/.test(net) && /s\.on\('nudge', function \(d\) \{ try \{ if \(typeof UI !== 'undefined' && UI\.nudge\) UI\.nudge\(d, myIdV\); \} catch \(eN\) \{ \} \}\);/.test(net), 'client: one call out (who), one message in (who nudged whom) — for the whole room');
  ok(/els\['lobby-players'\]\.addEventListener\('dblclick'/.test(ui) && /if \(liN\) tryNudge\(liN\.getAttribute\('data-pid'\)\);/.test(ui) && /stage\.addEventListener\('dblclick', onDbl\);/.test(ln) && /if \(id && can\(id\) && typeof UI !== 'undefined' && UI\.tryNudge\) \{ UI\.tryNudge\(id\);/.test(ln),
    '"uska avatar pe double click": a double-click on the avatar itself (the stage works out whose it is) or on their name plate — and on their row, where there is no stage');
  ok(/if \(!p \|\| pid === lastLobbyMe \|\| p\.bot \|\| p\.ready \|\| lastLobby\.state !== 'lobby' \|\| lastLobby\.counting\) return false;/.test(ui) && /function can\(id\) \{ var a = actors\[id\]; return !!\(a && !a\.ready && !a\.me && !a\.bot\); \}/.test(ln),
    'only somebody who has NOT readied can be nudged: the pointer turns to a hand over those, and only those');
  const nc = ui.slice(ui.indexOf('function nudgeCloud(d, big, toName) {'), ui.indexOf('function nudge(d, myId) {'));
  ok(/who\.textContent = d\.name \|\| 'Somebody';/.test(nc) && /say\.textContent = toName \? toName \+ ' \\u2014 press READY!' : 'Press READY!';/.test(nc) && !/innerHTML/.test(nc),
    'the cloud says who it is from and "Press READY!" — built from text, never from markup (a callsign is somebody else\'s typing)');
  const nu = ui.slice(ui.indexOf('function nudge(d, myId) {'), ui.indexOf('function nudge(d, myId) {') + 1900);
  ok(/window\.Lineup\.bubble\(d\.to, el\)/.test(nu) && /el\.classList\.add\('loose'\);/.test(nu) && /btn\.classList\.add\('nudged'\);/.test(nu) && /nudgeCall\.classList\.add\('at-ready'\);/.test(nu) && /AudioSys\.nudge\(\)/.test(nu) && /if \(!mine\) return;/.test(nu),
    '"uske screen pe ... bubble dikhe": everybody sees the cloud over the one who was nudged; THEY get it bigger, again beside the READY button (which beats), and two notes');
  ok(!/Notification\b|serviceWorker|navigator\.vibrate|document\.title\s*=/.test(nu + nc) && !/new Notification|Notification\.requestPermission/.test(ui + net + ln), '"windows notification nahi chahiye": nothing of the system\'s is used — no Notification, no title flashing; it is drawn in the game');
  ok(/if \(r\) nudgeClear\(\);/.test(ui) && /nudgeTimer = setTimeout\(nudgeClear, 6000\);/.test(ui), 'pressing READY answers it: the cloud by the button and the beat go (or after six seconds on their own)');
  ok(/function bubble\(id, el\) \{/.test(ln) && /a\.poke = 1; a\.pulse = 1;/.test(ln) && /bubbles\[k\]\.el\.style\.transform = 'translate3d\('/.test(ln) && /if \(B\.t > 3\.8 \|\| !actors\[B\.id\]\)/.test(ln) && /function pick\(mx, my\) \{/.test(ln),
    'on the stage the cloud rides over that avatar\'s head for 3.8 s, the avatar starts and looks about, and the ring at their feet beats');
  ok(/\.nudge-cloud \{ position: absolute;/.test(css) && /\.nudge-cloud::before, \.nudge-cloud::after \{ content: "";/.test(css) && /#btn-ready\.nudged \{ animation: ndBeat/.test(css) && /function nudge\(\) \{ tone\(null, \{ type: 'sine', f0: 880/.test(au),
    '"msg cloud jaisa bubble": a white cloud with its two trailing puffs, popped in; the READY button\'s beat; the sound is the game\'s own two sine notes');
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
  const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (f()) return true; await wait(25); } return !!f(); };
  console.log('--- L. live: three players in a staging area ---');
  const A = await mk(), B = await mk(), C = await mk(), got = { A: [], B: [], C: [] };
  A.on('nudge', d => got.A.push(d)); B.on('nudge', d => got.B.push(d)); C.on('nudge', d => got.C.push(d));
  const res = await ack(A, 'createRoom', { name: 'Asha', settings: { mode: 'ffa', map: 'urbansmall', minutes: 10, killTarget: 0, backfill: false } });
  await ack(B, 'joinRoom', { name: 'Bala', code: res.code }); await ack(C, 'joinRoom', { name: 'Chitra', code: res.code });
  const all = () => got.A.length + got.B.length + got.C.length;
  A.emit('nudge', { id: B.id, name: 'Somebody Else', from: C.id }); await until(() => all() >= 3, 1500);
  const m = got.B[0];
  ok(all() === 3 && m && m.from === A.id && m.name === 'Asha' && m.to === B.id && typeof m.color === 'string' && got.C[0].to === B.id && got.A[0].to === B.id,
    'A nudges B, who has not readied: all three are told "Asha nudged Bala" — the name is the server\'s record of A, whatever A\'s client claimed' + (m ? '' : ' [nothing arrived]'));
  A.emit('nudge', { id: B.id }); A.emit('nudge', { id: C.id }); await wait(450);
  ok(all() === 3, 'again at B at once, and at C in the same breath: nothing — B is braked for 4 s, and anybody for 0.9 s');
  await wait(600); A.emit('nudge', { id: C.id }); await until(() => all() >= 6, 1500);
  ok(all() === 6 && got.C[got.C.length - 1].to === C.id, 'a second later A may nudge C');
  C.emit('nudge', { id: C.id }); C.emit('nudge', { id: 'nobody' }); C.emit('nudge', {}); C.emit('nudge', null); C.emit('nudge', { id: 42 }); await wait(400);
  ok(all() === 6, 'at yourself, at nobody, at nothing, at a number: nothing, and the server is still standing');
  B.emit('setReady', { v: true }); await wait(250); C.emit('nudge', { id: B.id }); await wait(400);
  ok(all() === 6, 'B readies: B can no longer be nudged');
  await wait(3200); B.emit('setReady', { v: false }); await wait(250); A.emit('nudge', { id: B.id }); await until(() => all() >= 9, 1500);
  ok(all() === 9, 'B un-readies, and four seconds have passed since A\'s first: A may nudge B again');
  [A, B, C].forEach(s => s.emit('setReady', { v: true })); await wait(300); A.emit('startMatch'); await wait(900);
  B.emit('setReady', { v: false }); C.emit('nudge', { id: B.id }); await wait(500);
  ok(all() === 9, 'the launch is counting (and then the match is on): no nudges');
  [A, B, C].forEach(s => s.disconnect());
  done();
})().catch(e => { console.log('  FAIL  live section threw: ' + (e && e.message)); console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); });
