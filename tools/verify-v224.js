/* verify-v224 — BOT OPS: WHO YOU ARE UP AGAINST (v2.24).

   v2.23's report offered it: "enemy operators as dark silhouettes behind your
   strike team in Bot Ops." Rahul: "Build it."

   A. WHERE THEY STAND — a pure function: as many as the room will fight, in
      the dark behind the squad, the wings first.
   B. THE NUMBER IS THE REAL ONE — the same sum the briefing prints.
   C. THE WIRING — Bot Ops only, nobody's shared materials touched, all of it
      freed with the stage.

   What it LOOKS like is filmed in a real browser each release (CHANGELOG).

   Run: node tools/verify-v224.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const L = require(path.join(ROOT, 'public/src/ui/lineup.js'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const EPS = 1e-6;

/* ------------------------------------------------------------------ A */
console.log('--- A. where they stand ---');
{
  /* every count the game can ask for: each map, one to six of you */
  const maps = Object.keys(CFG.MAPS), counts = new Set();
  maps.forEach(m => { for (let h = 1; h <= 6; h++) counts.add(CFG.botCountFor(m, h)); });
  const all = Array.from(counts).sort((a, b) => a - b), most = all[all.length - 1];
  ok(all.length >= 5 && all[0] >= 1 && most <= L.FOE_MAX && all.every(n => L.foeLayout(n).length === n),
    'one shape for every operator: every count Bot Ops can field (' + all[0] + ' to ' + most + ', over ' + maps.length + ' maps and squads of 1 to 6) gets exactly that many places — there is room for ' + L.FOE_MAX);
  let good = true, why = '';
  for (let n = 0; n <= L.FOE_MAX; n++) {
    const P = L.foeLayout(n);
    for (let i = 0; i < P.length && good; i++) for (let j = i + 1; j < P.length; j++) if (P[i].rank === P[j].rank && Math.abs(P[i].x - P[j].x) < L.FOE_STEP - EPS) { good = false; why = 'n=' + n; break; }
  }
  ok(good, 'nobody stands on anybody: in a rank they are ' + L.FOE_STEP + ' m apart' + (why ? ' [' + why + ']' : ''));
  const full = L.foeLayout(L.FOE_MAX), r = (k) => full.filter(p => p.rank === k);
  ok(full.every(p => p.z <= -4.5) && L.BACK_Z > -2 && r(0)[0].y < r(1)[0].y && r(1)[0].y < r(2)[0].y && r(0)[0].z > r(1)[0].z && r(1)[0].z > r(2)[0].z,
    'they are BEHIND the squad — the nearest of them 5 m back, the squad\'s own second rank is at ' + (-L.BACK_Z) + ' m — on ground that rises: three ranks, each further off and a little higher');
  const between = r(1).every(b => r(0).every(f => Math.abs(f.x - b.x) > L.FOE_STEP * 0.45)) && r(2).every(b => r(1).every(f => Math.abs(f.x - b.x) > L.FOE_STEP * 0.45));
  ok(between, 'each rank stands in the gaps of the one in front of it');
  const six = L.foeLayout(6), two = L.foeLayout(2);
  ok(two.length === 2 && two[0].x === -two[1].x && Math.abs(two[0].x) === Math.max.apply(null, full.filter(p => p.rank === 0).map(p => Math.abs(p.x))) && six.every(p => p.rank === 0 && Math.abs(p.x) >= 2),
    'the wings first: the first two are the two ends of the front rank, and a room with six hostiles has none of them hidden behind the squad in the middle (nearest ' + Math.min.apply(null, six.map(p => Math.abs(p.x))).toFixed(1) + ' m off centre)');
  let prefix = true;
  for (let n = 0; n < L.FOE_MAX; n++) { const A = L.foeLayout(n), B = L.foeLayout(n + 1); if (!A.every((p, i) => p.x === B[i].x && p.z === B[i].z)) prefix = false; }
  ok(prefix, 'the squad grows and more of them come: the ones already standing do not move');
  const even = [2, 4, 6, 8, 12, 20].every(n => { const P = L.foeLayout(n).filter(p => p.rank === 0); return P.length % 2 === 1 || Math.abs(P.reduce((a, p) => a + p.x, 0)) < EPS; });
  ok(even && L.foeLayout(0).length === 0 && L.foeLayout(999).length === L.FOE_MAX && L.foeLayout(-3).length === 0, 'they fill from both sides alike; none is none, and a silly number is the most there is room for');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. the number is the real one ---');
{
  const ln = read('public/src/ui/lineup.js'), ui = read('public/src/ui/ui.js');
  ok(/setFoes\(ops \? CFG\.botCountFor\(\(d\.settings && d\.settings\.map\) \|\| 'urbansmall', d\.players\.length\) : 0,/.test(ln) && /var n = CFG\.botCountFor\(map, humans\)/.test(ui) && /var total = d\.players\.length;/.test(ui) && /opsStage\(d, mBrief, total\)/.test(ui),
    'how many stand there is CFG.botCountFor(the map, everybody in the room) — the sum the threat briefing prints as HOSTILES, and the number the match will field');
  ok(/M\.cat === 'bots' && CFG\.botCountFor\)/.test(ln) && CFG.modesInCat('bots').length === 3, 'in Bot Ops (Medium, Hard, Extreme) and in no other mode: every other room asks for none');
  ok(/foeEl\.innerHTML = n > 0 \? '<b>' \+ n \+ '<\/b> HOSTILE OPERATORS' : '';/.test(ln) && /var P = foeLayout\(low \? Math\.min\(n, 12\) : n\)/.test(ln),
    'the corner of the stage says the number; on the lowest graphics tiers twelve are drawn and the corner still says how many there are');
  ok(/screen\.style\.getPropertyValue\('--ops-rgb'\)/.test(ln) && /scr\.style\.setProperty\('--ops-rgb', T\.glow\)/.test(ui) && ui.indexOf('try { opsStage(d, mBrief, total); }') < ui.indexOf('window.Lineup.sync(d, myId)'),
    'the light they stand against is the threat\'s own colour — amber, orange, red — set by the briefing before the stage reads it');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. the wiring ---');
{
  const ln = read('public/src/ui/lineup.js'), html = read('public/index.html'), css = read('public/css/style.css');
  const mk = ln.slice(ln.indexOf('function makeFoe(i) {'), ln.indexOf('function setFoes('));
  ok(/F\.mat = new THREE\.MeshBasicMaterial\(\{ color: 0x05070a, transparent: true, opacity: 0 \}\);/.test(mk) && /av\.group\.traverse\(function \(o\) \{ if \(o\.isMesh\) o\.material = F\.mat; \}\);/.test(mk) && !/\.material\.color\.set|AVM\./.test(mk),
    'a silhouette is the match\'s own operator with every surface given ONE flat black material of its own: the materials every avatar in the match shares are not touched');
  ok(/Avatars\.setGear\(av, 3, 3\);/.test(mk) && /F\.eye = new THREE\.Sprite\(foeEye\)/.test(mk) && /av\.head\.add\(F\.eye\)/.test(mk) && /if \(av\.tag\) av\.tag\.visible = false;/.test(mk),
    'helmet and plates on (the squad in front is bare-headed: the outline is not theirs), no name, and one thing lit: the visor');
  ok(/F\.wait = delay \+ 0\.35 \+ fresh \* 0\.11;/.test(ln) && /first \? 0\.25 \+ order \* 0\.34 : 0\);/.test(ln) && /F\.z = P\[i\]\.z - 1\.7;/.test(ln) && /F\.a \+= \(\(F\.out \? 0 : 1\) - F\.a\)/.test(ln),
    'they step forward out of the dark a tenth of a second apart AFTER the squad has walked on; when there are fewer of them the last step back into it');
  const st = ln.slice(ln.indexOf('  function stop() {'), ln.indexOf('  function makeActor('));
  ok(/for \(var f = 0; f < foes\.length; f\+\+\) dropFoe\(foes\[f\]\);\s*foes = \[\];/.test(st) && /foeGlow = foeHaze = null;/.test(st) && /foeEye\.dispose\(\); foeEye = null;/.test(st) && /F\.mat\.dispose\(\);\s*Avatars\.disposeAvatar\(F\.av\);/.test(ln) && /'lineup-many', 'lineup-foes'\)/.test(st),
    'all of it goes with the stage: every figure, its material, the light, the mist, the visor glint — nothing of it is alive in a match');
  ok(/<div class="lineup-foe" id="lineup-foe" aria-hidden="true"><\/div>/.test(html) && html.indexOf('id="lineup-foe"') > html.indexOf('id="lineup-stage"') && html.indexOf('id="lineup-foe"') < html.indexOf('id="lobby-players"')
    && /\.lineup-foe \{ display: none; \}/.test(css) && /#screen-lobby\.ops\.lineup-on\.lineup-foes \.lineup-foe \{ display: block;/.test(css),
    'the count is one element inside the stage, hidden unless the room is Bot Ops, the stage is up and there is somebody to count');
  ok(typeof L.foeLayout === 'function' && /stepFoes\(dt\);/.test(ln) && /foeLayout: foeLayout, FOE_MAX: FOE_MAX, FOE_STEP: FOE_STEP/.test(ln), 'they are stepped with the stage\'s own clock (30 a second at most); the layout is exported so this gate can ask it');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
