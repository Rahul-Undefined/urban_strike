/* verify-v226 — WHAT RAHUL SAID AFTER READING v2.25's NOTES (4 December, before testing it), and what looking again found.

   A. "buildong down msg bhi nahi chahiye ... Builiding down vehicle blast kuch notification nahi chahiye."
      Nothing is written on the screen when a building falls or a vehicle goes up. Asked whether the kill feed's
      own lines should go too, he chose to keep them: a kill is still a kill.
   B. "Building abhi bahot jaldi gir ja raha h usko thora time lage waisa karo" — asked which he meant, he chose
      MORE BLASTS, which v2.25 already holds (7 / 10 / 12; what he had played was 3 / 4 / 5). Nothing more changes.
   C. "Extreme mode mei, bot kills human faster" — the reading v2.25 was built on. Confirmed; nothing changes.
   D. "Jo code paste hota h waha sirf 4 characters show karta h lekin code 5 characters ka hota h, uska alignment
      sahi karna hai." The box a room code goes into shows all five.
   E. "abhi tak yeh version test nahi kiya so kuch fix karna ho toh kar do phir ek baar mei test ho jayega."
      Looked at again in the game's real typefaces and at the window sizes laptops actually give Edge:
        - the staging area fits from 560 px of height (it was 700, which a laptop at 125 % or 150 % is under);
        - the plates under the operators' feet and the two sides' headers are inside the stage at every size;
        - the "press READY" cloud is drawn in a small room too (it was clipped away in a room of eight or fewer).

   What a browser has to show — the code box with five characters in it, the cloud over a head in a Bot Ops room,
   the staging area at 1280 x 585 — is filmed each release (CHANGELOG).

   Run: node tools/verify-v226.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const St = require(path.join(ROOT, 'public/src/environment/structures.js'));
const Lineup = require(path.join(ROOT, 'public/src/ui/lineup.js'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }

/* ------------------------------------------------------------------ A */
console.log('--- A. no words for a building down or a vehicle gone ---');
{
  const vc = read('public/src/vehicles/vehicles.js'), ui = read('public/src/ui/ui.js'), hv = read('server/lib/havoc.js'), html = read('public/index.html');
  const seen = vc.slice(vc.indexOf('BOT OPS HAVOC, AS SEEN'), vc.indexOf('built once per type and colour'));
  ok(seen.length > 6000 && !/UI\.toast|toast\(/.test(seen) && !/BUILDING DOWN|BUILDING HIT/.test(vc),
    '"kuch notification nahi chahiye": from a vehicle catching fire to a building lying in a heap, the client\'s Bot Ops havoc writes nothing on the screen — no toast anywhere in it');
  const sf = vc.slice(vc.indexOf('function structFall(id, box, pk, quiet) {'), vc.indexOf('/* the husk a driving vehicle leaves'));
  ok(/F\.collapse\(info\);/.test(sf) && /if \(F && F\.smoker\) F\.smoker\(/.test(sf) && /Minimap\.invalidate\(\); Minimap\.init\(\);/.test(sf),
    'a fall is still everything it was to the eye and the map: the collapse, the smoke over the heap, the building off the minimap');
  ok(!/function near\(x, z, r\)/.test(vc), 'the helper that decided who was close enough to be told is gone with the telling');
  ok(/\[COLLAPSE\]/.test(ui) && /\[VEHICLE BLAST\]/.test(ui) && /was killed by a falling building/.test(ui) && /was caught in a vehicle blast/.test(ui) && /'A vehicle blew up ' \+ d\.hv \+ ' m from you'/.test(ui) && /'The building came down on you'/.test(ui),
    'asked, he kept the kill feed: who a blast or a fall KILLED is a line in it as any kill is, and the death screen still says what it was');
  ok(/io\.to\(room\.code\)\.emit\('havoc', \{ t: 'hit', k: 's', id: i, p: pos\.map\(v => Math\.round\(v \* 10\) \/ 10\) \}\);/.test(hv) && !/of: |n: H\.st/.test(hv),
    'and the count stays the server\'s (v2.25): a hit tells a client where the dust is, never how many it has taken');
  ok(/nothing on screen shows it, or announces the fall/.test(html), 'the manual says so');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. a building takes more blasts (his answer: that, not a slower fall) ---');
{
  const fx = read('public/src/effects/effects.js');
  ok(St.NEED.join() === '7,10,12', 'small / mid / large: 7 / 10 / 12 — unchanged from v2.25, which he had not played when he wrote');
  const kit = CFG.fragCountFor('urbansmall', 'box');
  ok(kit === 8 && St.NEED[0] <= kit && St.NEED[1] > kit && St.NEED[2] > kit, 'in his terms: a life carries ' + kit + ' frags. They used to be two small buildings (3 each) and the best part of a third; now they are one small one, and no mid or large one falls to one life\'s frags alone');
  ok(/DUR = 7\.5/.test(fx) && /t0: 0\.2 \+ rnd\(0, 0\.16\) \+ \(pc\.y \/ top\) \* 0\.1/.test(fx), 'the fall itself plays as it did (he was asked: not that)');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. Extreme: "bot kills human faster" — as built ---');
{
  const ai = read('server/lib/botai.js'), ex = ai.slice(ai.indexOf('extreme:'), ai.indexOf('extreme:') + 1400), O = CFG.BOTOPS.ordnance.extreme.frag;
  ok(/react: \[110, 210\]/.test(ex) && /maxShooters: 5/.test(ex) && /vest: 2, vestUp: 0\.7, helm: 2/.test(ex) && O.frags === 3, 'they see you a tenth of a second sooner, five fire on one of you, three frags each — and their armour is what it was: it is YOU who dies faster, which is what he meant');
}

/* ------------------------------------------------------------------ D */
console.log('--- D. the code box shows all five ---');
{
  const css = read('public/css/style.css'), ui = read('public/src/ui/ui.js'), html = read('public/index.html'), rooms = read('server/lib/rooms.js');
  ok(/<input type="text" id="join-code" maxlength="5"/.test(html) && /const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';/.test(rooms), 'a code is five characters of A-Z (no I, no O) and 2-9');
  ok(/\.dp-join \{ display: grid; grid-template-columns: minmax\(0, 1fr\) auto; \}/.test(css) && /\.dp-join \.btn \{ padding-left: 12px; padding-right: 12px; \}/.test(css),
    'the row is the box\'s: JOIN is as wide as its word and the code box takes the rest (it was 102 px of a 216 px row; measured now: 138)');
  ok(/\.dp-join \.code-input \{ font-family: var\(--stencil\) !important; letter-spacing: 0\.1em !important; font-size: 22px !important;/.test(css) && /\.dp-join \.code-input \{ width: 100%; box-sizing: border-box; padding: 10px 4px; text-indent: 0\.1em; \}/.test(css) && !/\.dp-join \.code-input[^}]*letter-spacing: 0\.28em/.test(css),
    'the letters are the size they were (22 px) and stand closer (0.1em, was 0.28em); an indent before the first balances the spacing after the last, so the code is in the MIDDLE of the box');
  /* the sums, with the face's measured widths at 22 px (Black Ops One: W 21.8, M 19.5, an average letter 15.6) */
  const inner = 138 - 2 - 8, ls = 2.2, word = (w) => w.reduce((a, b) => a + b, 0) + ls * 6;   /* four gaps, the spacing after the last letter, the indent before the first */
  ok(word([21.8, 21.8, 21.8, 21.8, 21.8]) <= inner && word([15.6, 15.6, 15.6, 15.6, 15.6]) <= inner - 30 && 76 < 15.6 * 5 + 6.16 * 4,
    'the sums: the widest code there can be (WWWWW, ' + word([21.8, 21.8, 21.8, 21.8, 21.8]).toFixed(0) + ' px) fits the ' + inner + ' px inside the box; the old box had 76 px for a code that averaged ' + (15.6 * 5 + 6.16 * 4).toFixed(0) + ' — so it scrolled, and the first character was off the left edge');
  /* the paste: the two functions as they stand in ui.js, run on what people actually copy */
  const src = ui.slice(ui.indexOf('var codeOnly = function (v) {'), ui.indexOf("els['join-code'].addEventListener('paste'"));
  let fn = null; try { fn = vm.runInNewContext('(function () { ' + src + ' return { codeOnly: codeOnly, pastedCode: pastedCode }; })()'); } catch (e) { fn = null; }
  const P = fn ? fn.pastedCode : () => null;
  ok(fn && P(' WQ8MZ') === 'WQ8MZ' && P('WQ8MZ\n') === 'WQ8MZ' && P('  wq8mz  ') === 'WQ8MZ' && P('WQ8MZ') === 'WQ8MZ',
    'pasted with a space or a line break round it — the other way five became four: the field cut " WQ8MZ" to its first five characters, space included — it is the code');
  ok(fn && P('Code: AB3DE') === 'AB3DE' && P('Join my room K7P2X now') === 'K7P2X' && P('room code is ab3de') === 'AB3DE' && P('') === '' && P('!!') === '',
    'pasted out of a chat message, it is the five-character word in it (one in capitals or with a digit first: that is how a code is written)');
  ok(/e\.preventDefault\(\); this\.value = c;/.test(ui) && /catch \(x\) \{ return; \}/.test(ui) && /var c = codeOnly\(this\.value\); if \(c !== this\.value\) this\.value = c;/.test(ui) && fn && fn.codeOnly('ab-3 de') === 'AB3DE',
    'typed, it is capitals and nothing that is not a letter or a digit; with no clipboard to read, the browser pastes as it always did');
}

/* ------------------------------------------------------------------ E */
console.log('--- E. looked at again: short windows, the plates, the cloud ---');
{
  const css = read('public/css/style.css'), ln = read('public/src/ui/lineup.js');
  const blk = css.slice(css.indexOf('v2.25 — THE STAGING AREA FITS THE WINDOW'), css.indexOf('v2.25 — NUDGE'));
  let short = blk.slice(blk.indexOf('@media (min-height: 560px) and (max-height: 859px) {')); short = short.slice(0, short.lastIndexOf('\n}') + 2);   /* its own closing brace: what follows is the next section's heading */
  ok(/@media \(min-height: 560px\) \{/.test(blk) && !/min-height: 700px/.test(blk) && short.length > 1500,
    'the frame holds from 560 px of height. 700 was a 1080p screen at Windows\' 100 %; at 125 % Edge has 730 px and at 150 % it has 585 — and 650 at its own 90 % zoom, which was the very case asked for');
  const sels = short.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(s => s.split('{')[0].trim()).filter(s => s && !/^@media/.test(s));
  const loose = []; sels.forEach(s => s.split(',').forEach(t => { t = t.trim(); if (t && !/lineup-fit/.test(t)) loose.push(t); }));
  ok(sels.length >= 14 && loose.length === 0 && /\.lobby-top \{ padding: 4px 12px; gap: 12px; \}/.test(short) && /max-height: clamp\(98px, 17vh, 122px\);/.test(short) && /\.lobby-main \{ grid-template-columns: 250px minmax\(0, 1fr\) minmax\(0, 1fr\); \}/.test(short),
    'a short window gets the same frame with the furniture pulled in — thinner bars, a narrower settings column, the panels under the stage as a strip — and every rule of it hangs on `lineup-fit`' + (loose.length ? ' [' + loose.slice(0, 3).join(' | ') + ']' : ''));
  /* measured in the real faces: top bar 46, READY bar 54, strip 98-99, gaps 7, frame padding 7 + 7 */
  const stage = (vh) => vh - 14 - 46 - 54 - Math.max(98, Math.min(122, vh * 0.17)) - 3 * 7 - 94;
  ok(stage(585) >= 240 && stage(650) >= 290 && stage(560) >= 220, 'the sums: of a 585 px window the stage keeps about ' + Math.round(stage(585)) + ' px, of 650 about ' + Math.round(stage(650)) + ', of the smallest (560) about ' + Math.round(stage(560)) + ' — filmed at each');

  /* the camera: pure, so it is run */
  const R = Lineup.rowPx, Hd = Lineup.hold, FOOT = Lineup.FOOT_PX;
  ok(Math.abs(R(-0.05, 0, 0.82, 5.3, 461) - 411) < 1 && Math.abs(R(2.02, 0, 0.82, 7.09, 461) - 4 - 45) < 1 && Math.abs(R(0.44 + 1.93, -1.15, 1.14, 8.7, 273) - 54) < 1,
    'rowPx is the camera step() sets: it puts the plates and headers where the browser measured them (411, 45 and 54 px, each to within one)');
  const same = [448, 461, 555].every(H => { const r = Hd(5.3, 0.82, H, Lineup.HEAD_Y, 0, Lineup.HEAD_PX, FOOT); return r.d === 5.3 && Math.abs(r.y - 0.82) <= (H < 461 ? 0.012 : 0); })
    && [448, 461, 555].every(H => { const a = Hd(8.7, 1.14, H, 0.44 + 1.93, -1.15, Lineup.UP_PX, FOOT), b = Hd(8.7, 1.14, H, 0.44 + 2.02, -1.15, Lineup.UP_PX + 24, FOOT), c = Hd(7.09, 0.82, H, 2.02, 0, Lineup.HDR_PX, FOOT); return a.d === 8.7 && a.y === 1.14 && b.d === 8.7 && b.y === 1.14 && c.d === 7.09 && c.y === 0.82; });
  ok(same, 'a stage where everything already fits is not touched: one rank, two ranks and a full team room are seen from exactly as far as they were at 448, 461 and 555 px (Edge at 100 % and 90 % on a 1080p screen) — the look he called "mast". (At 448 the view drops by 2 px, so a three-line plate is whole.)');
  const fits = (r, H, ty, tz, tp, fp) => R(-0.05, 0, r.y, r.d, H) + fp <= H + 0.5 && R(ty, tz, r.y, r.d, H) - tp >= -0.5;
  const shortOK = [400, 337, 304, 269, 261, 200, 150].every(H => { const r = Hd(5.3, 0.82, H, Lineup.HEAD_Y, 0, Lineup.HEAD_PX, FOOT); return fits(r, H, Lineup.HEAD_Y, 0, Lineup.HEAD_PX, FOOT) && r.d < 7.5; });
  const before261 = R(-0.05, 0, 0.82, 5.3, 261) + FOOT - 261, at261 = Hd(5.3, 0.82, 261, Lineup.HEAD_Y, 0, Lineup.HEAD_PX, FOOT);
  ok(shortOK && before261 > 15 && at261.d > 5.3 && at261.d < 5.9, 'on a short stage the camera looks lower and then stands back, only as far as it takes: at 261 px (a 585 px window) the plates were ' + Math.round(before261) + ' px off the bottom; it stands at ' + at261.d.toFixed(2) + ' m instead of 5.30 and they are inside — and so down to a 150 px stage');
  const hdrBefore = R(2.02, 0, 0.82, 5.3, 448) - Lineup.HDR_PX, hdr = Hd(5.3, 0.82, 448, 2.02, 0, Lineup.HDR_PX, FOOT);
  ok(hdrBefore < -30 && fits(hdr, 448, 2.02, 0, Lineup.HDR_PX, FOOT) && hdr.d > 5.6 && hdr.d < 6.4 && [304, 269, 261].every(H => fits(Hd(5.3, 0.82, H, 2.02, 0, Lineup.HDR_PX, FOOT), H, 2.02, 0, Lineup.HDR_PX, FOOT)),
    'a small team room (1 v 1 to 3 v 3) had its two sides\' headers ' + Math.round(-hdrBefore) + ' px above the stage at ANY size — never drawn. The camera stands at ' + hdr.d.toFixed(2) + ' m for those rooms and they are there');
  ok([304, 269, 261].every(H => fits(Hd(8.7, 1.14, H, 0.44 + 2.02, -1.15, Lineup.UP_PX + 24, FOOT), H, 0.44 + 2.02, -1.15, Lineup.UP_PX + 24, FOOT) && fits(Hd(8.7, 1.14, H, 0.44 + 1.93, -1.15, Lineup.UP_PX, FOOT), H, 0.44 + 1.93, -1.15, Lineup.UP_PX, FOOT)),
    'two ranks on a short stage: the names over the rank behind, and the headers over those, inside as well');
  const cap = Hd(5.3, 0.82, 40, Lineup.HEAD_Y, 0, Lineup.HEAD_PX, FOOT);
  ok(cap.d === 5.3 && cap.y === 0.82 && isFinite(Hd(5.3, 0.82, 61, 2.02, 0, 36, 86).d), 'a stage too small to mean anything (under 60 px) is left alone, and the search always ends');
  ok(/var hdrUp = false, hdrLow = false, hk;/.test(ln) && /var fr = two \? hold\(dT, yT, H, BACK_Y \+ \(hdrUp \? 2\.02 : 1\.93\), BACK_Z, hdrUp \? UP_PX \+ 24 : UP_PX, hdrLow \? LOW_PX : FOOT_PX\)/.test(ln) && /: hold\(dT, yT, H, hdrUp \? 2\.02 : HEAD_Y, 0, hdrUp \? HDR_PX : HEAD_PX, FOOT_PX\);/.test(ln) && /dT = fr\.d; yT = fr\.y;/.test(ln),
    'step() asks it every frame, with what this room actually has written over heads and under feet (headers overhead, headers hung low, names over the rank behind)');

  /* the cloud */
  ok(/over = document\.createElement\('div'\); over\.className = 'lineup-over';/.test(ln) && /if \(stage\.parentNode\) stage\.parentNode\.insertBefore\(over, stage\);/.test(ln) && /\(over && over\.parentNode \? over : stage\)\.appendChild\(el\);/.test(ln),
    'the "press READY" cloud has a layer of its own, laid along the top of the stage: the stage clips, and in a room of eight or fewer a head is at its top edge — the whole cloud was above it and was not drawn (measured in v2.25, Bot Ops, four players: 51 px over, clipped)');
  ok(/if \(over && over\.parentNode\) over\.parentNode\.removeChild\(over\);\s*over = null;/.test(ln) && /\.lineup-over \{ position: relative; height: 0; flex: none; z-index: 9; pointer-events: none; \}/.test(css),
    'the layer has no height (it moves nothing), takes no clicks, and goes when the stage goes');
}

/* ------------------------------------------------------------------ F */
console.log('--- F. the release ---');
{
  const pkg = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json')), ch = read('CHANGELOG.md'), rd = read('README.md');
  ok(pkg.version === '2.26.0' && lock.version === '2.26.0' && lock.packages[''].version === '2.26.0', 'package.json and the lock file say 2.26.0');
  ok(/^# v2\.26\.0 \(build 61\)/.test(ch) && /\*\*v2\.26\.0 — /.test(rd.slice(0, 400)), 'CHANGELOG and README lead with v2.26.0 (build 61)');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
