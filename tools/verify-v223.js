/* verify-v223 — THE STAGING AREA'S LINE-UP (v2.23).

   Rahul, 4 December: "staging area ko thora modern kar sakte hai like abhi
   sirf names aata h aisa hota ki pura player ka avatar ek ek karke join
   karta ... Avatar ke neeche player name rehta ... team mode mei opponent team
   ka abhi waise add hoga ache se animation ke saath banao, aur dress wagera
   ussi hisab se karo, phir start karne pe normal jaise animation hota hai
   waise hoga."

   A. WHERE EVERYBODY STANDS — the layout, which is a pure function: one side,
      two sides, squads; one rank and two; empty sides.
   B. THE LIST IS STILL THE LIST — the markup, the handlers and the fallback.
   C. THE WIRING — who starts it, who stops it, what it costs.

   What this cannot check is what it LOOKS like; that is filmed in a real
   browser for every release (CHANGELOG).

   Run: node tools/verify-v223.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
const L = require(path.join(ROOT, 'public/src/ui/lineup.js'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  PASS  ' + m); } else { fail++; console.log('  FAIL  ' + m); } }
const EPS = 1e-6, SLOT = L.SLOT;
const lay = (...ns) => L.layout(ns.map(n => ({ n })));
/* nobody stands on anybody: in the same rank, a full place apart */
const apart = (o) => { let worst = 1e9; for (let i = 0; i < o.slots.length; i++) for (let j = i + 1; j < o.slots.length; j++) if (o.slots[i].line === o.slots[j].line) worst = Math.min(worst, Math.abs(o.slots[i].x - o.slots[j].x)); return worst; };
/* everybody in the rank behind can be seen between two shoulders of the rank in front (or beyond its end) */
const seenBehind = (o) => o.slots.filter(s => s.line).every(b => o.slots.filter(f => !f.line).every(f => Math.abs(f.x - b.x) > SLOT * 0.45));
const once = (o, ns) => ns.every((n, g) => { const mine = o.slots.filter(s => s.g === g).map(s => s.i).sort((a, b) => a - b); return mine.length === n && mine.every((v, k) => v === k); });
const within = (o) => o.slots.every(s => Math.abs(s.x) + SLOT / 2 <= o.half + EPS) && o.marks.every(m => Math.abs(m.x) + SLOT / 2 <= o.half + EPS);

/* ------------------------------------------------------------------ A */
console.log('--- A. where everybody stands ---');
{
  const maxPlayers = Math.max.apply(null, Object.keys(CFG.MODES).map(m => CFG.MODES[m].maxPlayers | 0));
  /* one side (free-for-all, Last Stand, Bot Ops' strike team) */
  let good = true, why = '';
  for (let n = 1; n <= Math.max(16, maxPlayers); n++) {
    const o = lay(n), front = o.slots.filter(s => !s.line), back = o.slots.filter(s => s.line);
    const centred = Math.abs(front.reduce((a, s) => a + s.x, 0)) < EPS;
    const c = once(o, [n]) && apart(o) >= SLOT - EPS && within(o) && centred && (n <= L.LINE_MAX ? (back.length === 0 && o.lines === 1) : (o.lines === 2 && front.length >= back.length && front.length <= L.LINE_MAX && seenBehind(o)));
    if (!c && good) { good = false; why = 'n=' + n; }
  }
  ok(good, 'one side, 1 to ' + Math.max(16, maxPlayers) + ' players: everybody has a place of their own, a full place from the next, centred on the stage; up to ' + L.LINE_MAX + ' in one rank, past that a second rank on the step behind — each of them visible between two shoulders' + (why ? ' [' + why + ']' : ''));
  ok(maxPlayers <= L.LINE_MAX * 2, 'the fullest room the game allows (' + maxPlayers + ') fits in two ranks of ' + L.LINE_MAX);
  const o5 = lay(5), o6 = lay(6);
  ok(o5.slots.every((s, i) => s.i === i) && o6.slots[5].x > o6.slots[4].x && Math.abs(o6.slots[0].x - (o5.slots[0].x - SLOT / 2)) < EPS, 'they stand in the order they joined, left to right; a sixth arriving, the five shuffle half a place to make room');
  const b = lay(11).slots.filter(s => s.line)[0];
  ok(b.y === L.BACK_Y && b.z === L.BACK_Z && L.BACK_Y > 0.3 && L.BACK_Z < -1, 'the rank behind stands ' + (-L.BACK_Z) + ' m back on a step ' + L.BACK_Y + ' m high — heads over the heads in front');

  /* two sides */
  good = true; why = '';
  for (let a = 0; a <= 8; a++) for (let c = 0; c <= 8; c++) {
    const o = lay(a, c);
    const sides = o.slots.every(s => (s.g === 0 ? s.x < 0 : s.x > 0)), gap = Math.min.apply(null, [1e9].concat(o.slots.filter(s => s.g === 1 && !s.line).map(s => s.x))) - Math.max.apply(null, [-1e9].concat(o.slots.filter(s => s.g === 0 && !s.line).map(s => s.x)));
    const face = o.slots.every(s => (s.g === 0 ? s.yaw > 0.2 : s.yaw < -0.2));
    const c2 = o.vs && once(o, [a, c]) && sides && face && within(o) && (a + c < 2 || apart(o) >= SLOT - EPS) && (!(a && c) || gap >= L.VS_GAP + SLOT - EPS) && o.heads.length === 2 && o.marks.length === (a ? 0 : 1) + (c ? 0 : 1) && seenBehind(o)
      && o.slots.filter(s => s.g === 0 && !s.line).length <= L.SIDE_MAX && o.slots.filter(s => s.g === 1 && !s.line).length <= L.SIDE_MAX;
    if (!c2 && good) { good = false; why = a + ' v ' + c; }
  }
  ok(good, '"team mode mei opponent team": two sides, 0 to 8 a side — the first on the left, the second on the right, ' + L.VS_GAP + ' m of open floor between them, each turned to face the other; ' + L.SIDE_MAX + ' abreast, the rest on the step behind their own side' + (why ? ' [' + why + ']' : ''));
  const t32 = lay(3, 2), t42 = lay(4, 2), t33 = lay(3, 3);
  const same = (p, q, g, n) => { for (let i = 0; i < n; i++) { const a = p.slots.find(s => s.g === g && s.i === i), b2 = q.slots.find(s => s.g === g && s.i === i); if (Math.abs(a.x - b2.x) > EPS || a.line !== b2.line) return false; } return true; };
  ok(same(t32, t42, 0, 3) && same(t32, t42, 1, 2) && same(t32, t33, 0, 3) && same(t32, t33, 1, 2), 'somebody joining a side moves nobody: each side fills outwards from the gap');
  const e = lay(0, 3);
  ok(e.marks.length === 1 && e.marks[0].g === 0 && e.marks[0].x < 0 && e.heads.some(h => h.g === 0 && h.x < 0), 'a side with nobody on it keeps its place — a ring on the floor and its header over it (the host needs somewhere to move people TO)');

  /* squads */
  const cases = [[2, 2, 1, 0, 3], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [2, 2, 2, 1, 1, 1, 2, 1, 2, 1], [4, 4, 4, 3], [3, 3, 3], [0, 0, 0, 1], [5, 5, 5]];
  good = true; why = '';
  cases.forEach(ns => {
    const o = lay.apply(null, ns);
    /* a squad stands together: one rank, shoulder to shoulder, nobody else's between them */
    const together = ns.every((n, g) => { const m = o.slots.filter(s => s.g === g).sort((a, b2) => a.x - b2.x); if (!m.length) return true;
      const oneLine = m.every(s => s.line === m[0].line), tight = m.every((s, k) => !k || Math.abs(s.x - m[k - 1].x - SLOT) < EPS);
      const clear = o.slots.every(s => s.g === g || s.line !== m[0].line || s.x < m[0].x - SLOT + EPS || s.x > m[m.length - 1].x + SLOT - EPS); return oneLine && tight && clear; });
    const c = !o.vs && once(o, ns) && together && within(o) && (o.slots.length < 2 || apart(o) >= SLOT - EPS) && o.heads.length === ns.length && o.marks.length === ns.filter(n => !n).length;
    if (!c && good) { good = false; why = ns.join(','); }
  });
  ok(good, 'squads (up to ten): each squad stands together, apart from the next; too many for one rank and the later squads take the step behind; an empty squad keeps its ring and its header' + (why ? ' [' + why + ']' : ''));
  const wide = lay(2, 2, 2, 1, 1, 1, 2, 1, 2, 1);
  ok(wide.lines === 2 && wide.half < 6.2, 'ten squads, fifteen players: two ranks, ' + (wide.half * 2).toFixed(1) + ' m across — the camera can hold it');
  ok(lay().slots.length === 0 && lay(0).marks.length === 1, 'an empty roster is an empty stage, not an error');
}

/* ------------------------------------------------------------------ B */
console.log('--- B. the list is still the list ---');
{
  const html = read('public/index.html'), ui = read('public/src/ui/ui.js'), css = read('public/css/style.css'), ln = read('public/src/ui/lineup.js');
  const st = html.slice(html.indexOf('<div class="lineup-stage" id="lineup-stage">'), html.indexOf('<div class="ready-meter">'));
  ok(st.length > 50 && /<canvas id="lineup-cv" aria-hidden="true"><\/canvas>/.test(st) && /<ul class="player-list" id="lobby-players"><\/ul>/.test(st) && /id="lineup-vs"/.test(st) && (html.match(/id="lobby-players"/g) || []).length === 1,
    'the roster is the same one list, `#lobby-players`, now inside the stage with a canvas behind it');
  ok(/li\.setAttribute\('data-pid', p\.id\);/.test(ui) && /hdr\.setAttribute\('data-team', t\);/.test(ui) && /li\.innerHTML = '<i class="dot" style="background:' \+ p\.color \+ '"><\/i><b>' \+ p\.name \+ '<\/b>' \+ host \+ you \+ botTag \+ vc \+ rdy \+ swap \+ kick;/.test(ui),
    'each row is built exactly as it was — name, HOST, YOU, BOT, READY, the host\'s move and kick — and now says whose it is');
  ok(/els\['lobby-players'\]\.addEventListener\('click'/.test(ui) && /Net\.kickPlayer\(kb\.getAttribute\('data-id'\)\)/.test(ui) && /Net\.setPlayerTeam\(b\.getAttribute\('data-id'\), b\.getAttribute\('data-to'\)\)/.test(ui) && /pushTeamName\(inp\.getAttribute\('data-team'\), inp\.value\)/.test(ui),
    'the handlers on it are the ones it had: kick, move to the other side, pick a squad, rename a side, its dress colour');
  ok(/var groups = \[\], cur = null, rows = ul\.children;/.test(ln) && /if \(li\.classList\.contains\('hdr'\)\) \{ cur = \{ hdr: li, team: li\.getAttribute\('data-team'\)/.test(ln) && /var pid = li\.getAttribute\('data-pid'\);/.test(ln),
    'who stands with whom is READ BACK from the list the staging area has just built — the stage cannot show a different roster from the list');
  /* the fallback: nothing in the new block touches the list unless the stage is up */
  /* (the v2.23 block: what v2.25 added after it — the fit to the window, the nudge — is verify-v225's) */
  const blk = css.slice(css.indexOf('v2.23 — THE STAGING AREA\'S LINE-UP'), css.indexOf('v2.25 — THE STAGING AREA FITS THE WINDOW'));
  const rules = blk.split('}').map(r => r.split('{')[0].trim()).filter(Boolean).filter(sel => !/^@|^from$|^to$|^\d|^0%/.test(sel) && !/^\/\*/.test(sel.replace(/\s+/g, ' ').replace(/^.*\*\/\s*/, '')) );
  const sels = []; rules.forEach(r => r.replace(/\/\*[\s\S]*?\*\//g, '').split(',').forEach(s => { s = s.trim(); if (s && !/^@/.test(s) && !/^(from|to|\d+%)/.test(s)) sels.push(s); }));
  const loose = sels.filter(s => /player-list|lobby-main|lobby-col|panel/.test(s) && !/lineup-on/.test(s));
  ok(blk.length > 500 && sels.length > 25 && loose.length === 0 && /#lineup-cv, \.lineup-vs \{ display: none; \}/.test(blk),
    'every rule that restyles the roster or the room starts at `#screen-lobby.lineup-on`: without that class — no WebGL, a narrow screen, a fault — the staging area is the list it was' + (loose.length ? ' [' + loose.slice(0, 3).join(' | ') + ']' : ''));
  ok(/#screen-lobby\.lineup-on \.lobby-actions \{ position: sticky; bottom: -26px;/.test(css) && /#screen-lobby\.lineup-on \.lobby-main \{ grid-template-columns: 288px minmax\(0, 1fr\); \}/.test(css) && /#screen-lobby\.lineup-on \.lobby-col\.intel \{ grid-column: 2; flex-direction: row;/.test(css),
    'the stage takes the width (the two intel panels move to a row beneath it) and READY / START stay at the foot of the window however far the page is scrolled');
  ok(/function fail\(why\) \{\s*failed = true;\s*stop\(\);/.test(ln) && /screen\.classList\.remove\('lineup-on', 'lineup-two', 'lineup-many'(, 'lineup-foes')?\)/.test(ln) && /\(window\.innerWidth \|\| 0\) >= 900/.test(ln) && /catch \(e\) \{ fail\('sync threw: '/.test(ln) && /catch \(e\) \{ fail\('frame threw: '/.test(ln) && /if \(!renderer \|\| !renderer\.getContext \|\| !renderer\.getContext\(\)\) \{ fail\('no webgl context'\); return false; \}/.test(ln),
    'and it takes that class away itself: no context, a throw while syncing or drawing, a screen under 900 px — the stage goes, the list stays, for the session');
  ok(/try \{ if \(window\.Lineup\) window\.Lineup\.sync\(d, myId\); \} catch \(eLn\)/.test(ui), 'the staging area calls it inside a try: nothing the stage does can stop the room updating');
}

/* ------------------------------------------------------------------ C */
console.log('--- C. the wiring ---');
{
  const html = read('public/index.html'), ui = read('public/src/ui/ui.js'), game = read('public/src/core/game.js'), ln = read('public/src/ui/lineup.js');
  const at = (s) => html.indexOf(s);
  ok(at('src/networking/avatars.js') > 0 && at('src/networking/avatars.js') < at('src/ui/lineup.js') && at('src/ui/lineup.js') < at('src/ui/ui.js') && at('src/ui/ui.js') < at('src/core/game.js'), 'loaded after the avatars it draws and before the UI that drives it');
  ok(/Avatars\.buildAvatar\(p\.name, p\.color\)/.test(ln) && /Avatars\.poseAvatar\(a\.av, \{ moved: moved \/ LIFE, mx: mx, mz: mz, run: run,/.test(ln) && /Avatars\.setRemoteGun\(a, /.test(ln),
    '"dress wagera ussi hisab se": each operator is the match\'s own avatar, built from the same callsign and the same colour the match will use — the same face, the same side\'s dress — walking with the match\'s own walk');
  ok(/if \(a && \(a\.name !== p\.name \|\| a\.color !== p\.color\)\)/.test(ln), 'the host picks another dress colour: they are re-dressed where they stand');
  ok(/a\.wait = first \? 0\.25 \+ order \* 0\.34 : 0\.05;/.test(ln) && /var wing = two \? \(s\.g \? 1 : -1\) : \(s\.x >= 0 \? 1 : -1\);/.test(ln) && /a\.state = 'out'; a\.li = null;/.test(ln),
    '"ek ek karke join karta": walking into a full room, everybody in it walks on one after another, a third of a second apart; after that, as they arrive — each side from its own wing; whoever leaves walks off');
  ok(/var rxT = a\.ready \? 0\.03 : -0\.34;/.test(ln) && /a\.ring\.material\.color\.set\(a\.ready \? READY : a\.color\)/.test(ln) && /if \(a\.ready !== !!p\.ready\) \{ a\.ready = !!p\.ready; a\.pulse = 1; \}/.test(ln),
    'READY is something you see: the weapon comes up, and the ring at their feet turns green and beats once');
  ok(/a\.hold\.scale\.setScalar\(LIFE\); a\.hold\.add\(av\.group\);/.test(ln) && /LIFE = 0\.62/.test(ln) && Math.abs(0.62 * 1.62 - 1) < 0.01,
    'they stand at life size: the match draws its operators 1.62 times as tall (they must read at 150 m); here they are three metres from the lens');
  ok(/if \(!want\(\) \|\| !d \|\| !d\.players \|\| \(d\.state && d\.state !== 'lobby'\) \|\| d\.counting\) \{ if \(live\) stop\(\); return; \}/.test(ln),
    '"phir start karne pe normal jaise animation": the moment the launch starts counting the stage is gone and its context given back — the countdown and the deployment are the ones the game always had; a room that is in a match shows no stage');
  ok(/var fresh = cv\.cloneNode\(false\); cv\.parentNode\.replaceChild\(fresh, cv\);/.test(ln) && /stage = document\.getElementById\('lineup-stage'\); cv = document\.getElementById\('lineup-cv'\);/.test(ln),
    'and it comes back after the match: a canvas whose context was given back cannot have another, so every stage is built on a new canvas (the first build did not, and the line-up never returned after match one)');
  ok(/if \(groups\.length === 1\) \{ gh\.hdr\.classList\.remove\('ln-in'\); continue; \}/.test(ln) && /screen\.classList\.toggle\('lineup-many', groups\.length > 2\);/.test(ln),
    'one side only (Bot Ops\' strike team): no header on the stage, the panel\'s heading says it; squads: each header a small tag');
  ok((game.match(/if \(window\.Lineup\) window\.Lineup\.stop\(\);/g) || []).length === 2 && /if \(!onScreen\(\)\) \{ stop\(\); return; \}/.test(ln) && /else if \(id !== 'screen-lobby'\) window\.Lineup\.stop\(\);/.test(ui) && /if \(id === 'screen-lobby' && lastLobby\) window\.Lineup\.sync\(lastLobby, lastLobbyMe\);/.test(ui),
    'the match starting takes the stage down too (both ways into a match), so does leaving the room, and the frame loop takes it down itself if it ever finds the screen gone; coming back to the staging area puts it up again');
  ok(/ext\.loseContext\(\)/.test(ln) && /renderer\.dispose\(\);/.test(ln) && /Avatars\.disposeAvatar\(a\.av\)/.test(ln) && /if \(t - lastDraw < 31\) return;/.test(ln) && /powerPreference: 'low-power'/.test(ln) && !/shadowMap/.test(ln),
    'what it costs: 30 frames a second at most, no shadows, a low-power context — and nothing once a match starts (the renderer is disposed, the context given back, every avatar freed)');
  ok(/sync: sync, stop: stop, isLive:/.test(ln) && typeof L.layout === 'function' && typeof L.sync === 'function' && typeof L.stop === 'function', 'one module, three verbs: sync, stop, isLive');
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
