/* verify-endscreen.js — v8.31.2

   WHY THIS GATE EXISTS

   The end screen shipped in v8.29 with 7 columns verified and nothing else.
   What it never checked was whether the result was READABLE, and the screenshot
   that came back showed three separate faults at once:

     - the live 3D map bleeding through a 90%-opaque overlay
     - the minimap and the live mini-scoreboard still drawn on top of it,
       because #end-overlay is a CHILD of #hud-layer and its siblings never
       switched off
     - the table stretched edge to edge while nine insight cards collapsed into
       one narrow column pushed off the bottom

   None of those are catchable by counting table columns. This gate runs the
   real UI.showEnd against a DOM stub with a realistic payload and asserts the
   structure that makes the screen readable. */

const fs = require('fs');
const vm = require('vm');

let pass = 0, fail = 0;
function ok(c, m) { console.log('  ' + (c ? 'PASS' : 'FAIL') + '  ' + m); c ? pass++ : fail++; }

const html = fs.readFileSync('public/index.html', 'utf8');
const css = fs.readFileSync('public/css/style.css', 'utf8');
const REAL_IDS = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));

console.log('--- verify-endscreen: layout, HUD suppression, insight split ---\n');

/* ---------- structure ---------- */
ok(REAL_IDS.has('end-ins-left') && REAL_IDS.has('end-ins-right'),
  'end screen has two insight columns flanking the board');
ok(/<div class="end-stage">/.test(html), 'a three-column stage wraps the result');
ok(/class="end-center"/.test(html), 'the scoreboard sits in the centre column');

// the board must be INSIDE the centre column, not a loose sibling
const stage = (html.match(/<div class="end-stage">[\s\S]*?\n    <\/div>/) || [''])[0];
ok(/end-center[\s\S]*end-table[\s\S]*<\/table>/.test(stage),
  'the table is nested inside the centre column');
ok(stage.indexOf('end-ins-left') < stage.indexOf('end-center') &&
   stage.indexOf('end-center') < stage.indexOf('end-ins-right'),
  'columns are ordered left / centre / right');

/* ---------- the map must not bleed through ---------- */
const endBg = (css.match(/#end-overlay\s*\{[^}]*background:\s*([^;]+);/) || [])[1] || '';
ok(!/rgba\([^)]*0?\.\d+\s*\)/.test(endBg),
  'end overlay background is fully opaque, so the 3D map cannot show through [' + endBg.trim() + ']');

/* ---------- the live HUD must switch off ---------- */
ok(/#hud-layer\.end-active\s*>\s*\*:not\(#end-overlay\)/.test(css),
  'a rule hides the live HUD siblings while the result is up');
const ui = fs.readFileSync('public/src/ui/ui.js', 'utf8');
ok(/classList\.add\('end-active'\)/.test(ui), 'showEnd switches the HUD off');
ok(/classList\.remove\('end-active'\)/.test(ui), 'hideEnd switches the HUD back on');

/* the minimap and live board are exactly the things that were showing */
['minimap', 'live-board', 'hud-top', 'crosshair', 'hud-bottom-right'].forEach(id => {
  ok(REAL_IDS.has(id), 'HUD element #' + id + ' exists and is covered by the end-active rule');
});

/* ---------- the table must be bounded ---------- */
/* v9.12: the stage is FLEX now, not grid — three rigid columns reserved 420px
   for insight cards that are empty in a short match, which pushed the
   scoreboard off centre. The RULE being protected is unchanged and is what is
   asserted here: the table must be bounded so it cannot stretch edge to edge,
   and the stage must be centred so it agrees with the title above it. */
ok(/\.end-center\s*\{[^}]*max-width:/.test(css),
  'the scoreboard column is bounded so the table cannot stretch edge to edge');
ok(/\.end-stage\s*\{[^}]*margin:\s*0 auto/.test(css),
  'the stage is horizontally centred, so it lines up with the title');
ok(/\.end-stage\s*\{[^}]*justify-content:\s*center/.test(css),
  'its columns are centred rather than left-packed');
ok(/\.end-col:empty\s*\{[^}]*display:\s*none/.test(css),
  'an EMPTY insight column reserves no space — the defect that marooned the board');
ok(/\.end-stage\s*\{[^}]*width:\s*min\(/.test(css),
  'the stage has a bounded max width');
ok(/@media \(max-width: 1180px\)[\s\S]*\.end-center\s*\{[^}]*flex:\s*1 1 100%/.test(css),
  'narrow screens stack to a single column instead of crushing three');

/* ---------- insights split across both columns ---------- */
ok(/end-ins-left/.test(ui) && /end-ins-right/.test(ui),
  'showEnd fills both insight columns');
ok(/i % 2 \? Rr : L/.test(ui) || /% 2/.test(ui),
  'cards alternate between columns so the two sides stay level');

/* ---------- run the real showEnd ---------- */
function mkEl(id) {
  const el = {
    id: id || '', children: [], style: {}, innerHTML: '', textContent: '',
    classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); },
      remove(...c) { c.forEach(x => this._s.delete(x)); },
      toggle(c, f) { f === undefined ? (this._s.has(c) ? this._s.delete(c) : this._s.add(c)) : (f ? this._s.add(c) : this._s.delete(c)); },
      contains(c) { return this._s.has(c); } },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {}, setAttribute() {}, getAttribute() { return null; },
    querySelector() { return mkEl(''); }, querySelectorAll() { return []; },
    offsetWidth: 100, dataset: {}
  };
  return el;
}
const cache = {};
const doc = {
  getElementById(id) { if (!REAL_IDS.has(id)) return null; return cache[id] || (cache[id] = mkEl(id)); },
  createElement() { return mkEl(''); },
  querySelectorAll() { return []; }, querySelector() { return mkEl(''); },
  addEventListener() {}, body: mkEl('body'), exitPointerLock() {}
};

const ctx = {
  console, Math, Date, JSON, Object, Array, String, Number, Boolean, isNaN, parseInt, parseFloat,
  document: doc, window: null, navigator: {}, localStorage: { getItem: () => null, setItem() {} },
  setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {},
  performance: { now: () => 0 }, requestAnimationFrame: () => 0
};
ctx.self = ctx; ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
['public/src/config/weapons.config.js', 'public/src/config/gameplay.config.js',
 'public/src/config/loot.config.js', 'public/src/config/world.config.js',
 
 'public/src/config/index.js'
].forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }));
ctx.Net = new Proxy({}, { get: () => () => {} });
vm.runInContext(fs.readFileSync('public/src/ui/ui.js', 'utf8'), ctx, { filename: 'ui.js' });

const payload = {
  reason: 'time', winnerId: 'p1', winnerTeam: null,
  players: [
    { id: 'p1', name: 'Rahul',  kills: 26, deaths: 23, assists: 5, damage: 4011, bestStreak: 8, mineKills: 3, blastKills: 4, team: null, alive: true },
    { id: 'p2', name: 'Bubka',  kills: 25, deaths: 24, assists: 4, damage: 3415, bestStreak: 4, team: null, alive: true },
    { id: 'p3', name: 'DD BI',  kills: 19, deaths: 19, assists: 4, damage: 2478, bestStreak: 3, team: null, alive: true },
    { id: 'p4', name: 'kaleen', kills: 18, deaths: 16, assists: 1, damage: 2665, bestStreak: 4, team: null, alive: true },
    { id: 'p5', name: 'Sandy',  kills: 7,  deaths: 10, assists: 1, damage: 842,  bestStreak: 3, team: null, alive: true }
  ],
  insights: {
    rivalry: { killer: 'Bubka', victim: 'Rahul', n: 9 },
    nemesis: { p1: { name: 'Bubka', n: 7 } },
    bestStreak: { name: 'Rahul', n: 8 },
    longest: { name: 'Bubka', m: 109, weapon: 'm4a1' },
    favouriteWeapon: { name: 'Rahul', n: 23, w: 'm4a1' },
    headshots: { name: 'Bubka', n: 2, of: 25 },
    mostDamage: { name: 'Rahul', n: 4011 },
    firstBlood: { name: 'Bubka', victim: 'DD BI' },
    finalBlow: { name: 'Rahul', victim: 'DD BI' }
  }
};

let threw = null;
try {
  vm.runInContext('UI.init(); UI.showEnd(__d, "p1", true);',
    Object.assign(ctx, { __d: payload }), { filename: '<showEnd>' });
} catch (e) { threw = e.message; }
ok(!threw, 'UI.showEnd runs without throwing' + (threw ? ' [' + threw + ']' : ''));

const L = cache['end-ins-left'], R = cache['end-ins-right'];
const nL = L ? (L.innerHTML.match(/class="ins[ "]/g) || []).length : 0;
const nR = R ? (R.innerHTML.match(/class="ins[ "]/g) || []).length : 0;
ok(nL + nR === 9, 'all nine insight cards rendered [' + (nL + nR) + ']');
/* v15.0 (fix 9): the MINES KPI — a column on the board and a tenth card. */
{
  const rows = (cache['end-body'] && cache['end-body'].children) || [];
  const r1 = rows.map(r => r.innerHTML).find(h => /Rahul/.test(h)) || '';
  ok(/<\/td><td>3<\/td><td>1\.13<\/td>$/.test(r1),
    'end table: the MINES column sits between STREAK and K/D and reads the mineKills field [3]');
  const r5 = rows.map(r => r.innerHTML).find(h => /Sandy/.test(h)) || '';
  ok(/<\/td><td>0<\/td><td>0\.70<\/td>$/.test(r5),
    'end table: a player with no mine kills reads 0, never undefined');
  const html2 = fs.readFileSync('public/index.html', 'utf8');
  ok(/<th>STREAK<\/th><th>BLAST<\/th><th>MINES<\/th><th>K\/D<\/th>/.test(html2),
    'end table header carries MINES in the same position as the row cell (v2.19: with BLAST before it)');
  const hdrCells = (html2.match(/<table class="end-table"><thead><tr>(.*?)<\/tr>/) || ['', ''])[1];
  const nTh = (hdrCells.match(/<th>/g) || []).length;
  const nTd = (r1.match(/<td>/g) || []).length;
  ok(nTh === nTd && nTh === 9, 'header and row agree on the column count [' + nTh + ' / ' + nTd + ']');
  ok(/'TEAM ' \+ teamName\(t\)\) \+ '<\/td>(<td><\/td>){8}'/.test(fs.readFileSync('public/src/ui/ui.js', 'utf8')),
    'team header rows span the nine columns');
  /* v2.19 (Rahul: "the score card at the end should show the kpi for killed by blast just like mines") */
  ok(/<\/td><td>4<\/td><td>3<\/td><td>1\.13<\/td>$/.test(r1), 'end table: the BLAST column sits before MINES and reads the blastKills field [4]');
  ok(/<\/td><td>0<\/td><td>0<\/td><td>0\.70<\/td>$/.test(r5), 'end table: a player with no blast kills reads 0, never undefined');
  // the tenth card renders when the server sends it
  const payload2 = JSON.parse(JSON.stringify(payload));
  payload2.insights.mineKills = { name: 'Rahul', n: 3 };
  let threw2 = null;
  try { vm.runInContext('UI.showEnd(__d2, "p1", true);', Object.assign(ctx, { __d2: payload2 }), { filename: '<showEnd2>' }); }
  catch (e) { threw2 = e.message; }
  ok(!threw2, 'showEnd with a mineKills insight runs without throwing' + (threw2 ? ' [' + threw2 + ']' : ''));
  const L2 = cache['end-ins-left'].innerHTML + cache['end-ins-right'].innerHTML;
  ok(/MINEFIELD/.test(L2) && /3 mine kills/.test(L2), 'the MINEFIELD card renders from insights.mineKills');
  ok((L2.match(/class="ins[ "]/g) || []).length === 10, 'ten cards when the server supplies all ten');
  /* v2.19: and an eleventh — DEMOLITION, the blast kills */
  const payload3 = JSON.parse(JSON.stringify(payload2));
  payload3.insights.blastKills = { name: 'Rahul', n: 4 };
  let threw3 = null;
  try { vm.runInContext('UI.showEnd(__d3, "p1", true);', Object.assign(ctx, { __d3: payload3 }), { filename: '<showEnd2b>' }); }
  catch (e) { threw3 = e.message; }
  const L3 = cache['end-ins-left'].innerHTML + cache['end-ins-right'].innerHTML;
  ok(!threw3 && /DEMOLITION/.test(L3) && /4 kills by blast/.test(L3) && (L3.match(/class="ins[ "]/g) || []).length === 11, 'the DEMOLITION card renders from insights.blastKills — eleven cards' + (threw3 ? ' [' + threw3 + ']' : ''));
  ok(/else if \(CFG\.isBlastKill\(weapon\)\) attacker\.blastKills = \(attacker\.blastKills \| 0\) \+ 1;/.test(fs.readFileSync('server/lib/combat.js', 'utf8'))
    && /blastKills: p\.blastKills \| 0/.test(fs.readFileSync('server/lib/rooms.js', 'utf8')) && /out\.blastKills = bomber/.test(fs.readFileSync('server.js', 'utf8')),
    'the server counts a blast kill where kills are credited, ships it in the roster and builds the card');
  // server side: the KPI is counted where kills are credited and shipped in the roster
  const combatSrc = fs.readFileSync('server/lib/combat.js', 'utf8');
  ok(/if \(weapon === 'mine'\) attacker\.mineKills = \(attacker\.mineKills \| 0\) \+ 1;/.test(combatSrc),
    'combat.js counts a mine kill at the one place kills are credited');
  ok(/mineKills: p\.mineKills \| 0/.test(fs.readFileSync('server/lib/rooms.js', 'utf8')),
    'lobbyPayload ships mineKills, so the end screen can read it');
  ok(/out\.mineKills = miner/.test(fs.readFileSync('server.js', 'utf8')),
    'buildInsights produces the minefield card');
  // restore the original payload's board for the assertions that follow (the
  // stub's innerHTML='' does not clear its children list, so do it by hand)
  cache['end-body'].children.length = 0;
  vm.runInContext('UI.showEnd(__d, "p1", true);', Object.assign(ctx, { __d: payload }), { filename: '<showEnd3>' });
}
ok(nL > 0 && nR > 0, 'cards land in BOTH columns, not one [' + nL + ' left / ' + nR + ' right]');
ok(Math.abs(nL - nR) <= 1, 'the two columns stay level [' + nL + ' vs ' + nR + ']');
ok(/MATCH INSIGHTS/.test(L ? L.innerHTML : ''), 'the section heading is rendered once');
ok(!/MATCH INSIGHTS/.test(R ? R.innerHTML : ''), 'the heading is NOT duplicated on the right');

const hud = cache['hud-layer'];
ok(hud && hud.classList.contains('end-active'), 'showEnd put the HUD into end-active');
vm.runInContext('UI.hideEnd();', ctx, { filename: '<hideEnd>' });
ok(hud && !hud.classList.contains('end-active'), 'hideEnd released the HUD again');

const rows = (cache['end-body'] ? cache['end-body'].children.length : 0);
ok(rows === 5, 'all five operators are in the board [' + rows + ']');

/* ---- STYLESHEET STRUCTURAL INTEGRITY (v8.36) ----

   The v8.33 voice removal stripped style.css line by line on a /voice/i match.
   That deleted selector LINES such as `#voice-ind {` while leaving their
   declaration bodies behind as orphans. An orphan has no `{`, so the CSS parser
   treats it as a malformed selector and keeps consuming forward looking for
   one — swallowing the NEXT WHOLE RULE. `#live-board` was the next rule, which
   is why the live scoreboard lost its 224px width and sprayed across the entire
   screen. Brace depth had been -2 since v8.33 and three releases shipped that
   way, because no gate had ever read the stylesheet as a structure.

   Deleting by line is the mistake. These assertions are the cheap insurance. */
const braceDepth = (css.match(/\{/g) || []).length - (css.match(/\}/g) || []).length;
ok(braceDepth === 0, 'style.css braces balance [depth ' + braceDepth + ']');

let depth = 0, orphans = [];
css.split('\n').forEach((line, n) => {
  const st = line.trim();
  if (depth === 0 && st && !st.startsWith('/*') && !st.startsWith('*') &&
      !st.startsWith('@') && !st.startsWith('}') && !st.startsWith('.') &&
      !st.startsWith('#') && st.indexOf(':') > -1 && st.indexOf('{') < 0 &&
      (st.endsWith(';') || st.endsWith(','))) {
    orphans.push(n + 1);
  }
  depth += (line.split('{').length - 1) - (line.split('}').length - 1);
});
ok(orphans.length === 0,
  'no orphaned declaration blocks at top level of style.css' +
  (orphans.length ? ' [lines ' + orphans.slice(0, 5).join(', ') + ']' : ''));

/* The elements the orphans were swallowing must actually be styled. */
['#live-board', '#end-overlay', '#minimap', '#hud-layer'].forEach(sel => {
  ok(new RegExp(sel.replace('#', '#') + '\\s*[,{]').test(css),
    'a rule for ' + sel + ' survives in the stylesheet');
});
ok(/#live-board\s*\{[^}]*width:\s*\d+px/.test(css),
  'the live scoreboard still has an explicit width (it sprayed full-screen without one)');

/* ===== v12.0 - the two scoreboards group by side and rank by score ===== */
console.log('\n--- v12.0: team-grouped boards (brief item 4) ---');
try {
  /* The harness's default Net is a get-trapped Proxy (every read is a noop
     fn), so property assignment is invisible — REPLACE it with a plain object
     for this block, then run UI's init again? No: UI captured `Net` at load.
     ui.js reads Net.* at CALL time (Net.getMatch(), Net.getTeamKills()), and
     `Net` resolves through the context global each call, so swapping the
     global works. Mode comes from CFG so a renamed ladder cannot break the
     gate. */
  var teamMode = ctx.CFG.modesInCat('team')[0];
  ctx.Net = {
    getMatch: function () { return { mode: teamMode }; },
    getTeamKills: function () { return { a: 2, b: 7 }; },
    getMyTeam: function () { return 'a'; },
    getMyId: function () { return '1'; }
  };
  var roster = [
    { id: '1', name: 'Alfa', team: 'a', kills: 2, deaths: 1, assists: 0, damage: 100, streak: 0, ping: 20, color: '#f00' },
    { id: '2', name: 'Bravo', team: 'b', kills: 4, deaths: 0, assists: 1, damage: 300, streak: 2, ping: 30, color: '#00f' },
    { id: '3', name: 'Charlie', team: 'b', kills: 3, deaths: 2, assists: 0, damage: 220, streak: 0, ping: 25, color: '#00f' }
  ];
  ctx.UI.updateScoreboard(roster, '1', 'ABCDE', 20);
  var sb = doc.getElementById('sb-body');
  var sbRows = Array.prototype.map.call(sb.children || [], function (r) { return r.innerHTML; });
  ok(/TEAM/.test(sbRows[0] || '') && /<td>7<\/td>/.test(sbRows[0] || ''),
    'TAB board: the first header is the LEADING side with its team score (7)');
  ok(/LEAD/.test(sbRows[0] || ''), 'TAB board: the leader is marked on the first header');
  var lobby = { players: roster, settings: { mode: teamMode, minutes: 15, map: 'urban' }, teams: { a: 2, b: 7 }, hostId: '1', code: 'ABCDE' };
  ctx.UI.renderBoard(lobby);   // exported seam — updateLobby drags the whole lobby DOM in, which is not under test here
  var lb = doc.getElementById('live-board').innerHTML;
  ok(lb.indexOf('lb-side') >= 0, 'mini board: sides are grouped blocks, not a flat list');
  ok(lb.indexOf('LEAD') >= 0, 'mini board: the leading side is flagged');
  ok(lb.indexOf('lb-side') < lb.indexOf('Alfa') || lb.indexOf('Bravo') < lb.indexOf('Alfa'),
    'mini board: the leading side renders FIRST (Bravo\'s side before Alfa\'s)');
} catch (e) { fail++; console.log('  FAIL  grouped-board execution threw: ' + e.message); }

/* structural compass/clock non-overlap: one stack, no independent absolutes */
console.log('\n--- v12.0: compass and clock share one stack (brief item 3) ---');
var path12 = require('path'), ROOT12 = path12.join(__dirname, '..');
var htmlSrc = fs.readFileSync(path12.join(ROOT12, 'public/index.html'), 'utf8');
var stackI = htmlSrc.indexOf('id="hud-topstack"');
ok(stackI >= 0, 'the hud-topstack exists');
ok(htmlSrc.indexOf('id="compass"') > stackI && htmlSrc.indexOf('id="hud-top"') > stackI &&
   htmlSrc.indexOf('id="compass"') < htmlSrc.indexOf('id="hud-top"'),
  'compass and hud-top are BOTH children of the stack, compass first');
var cssSrc = fs.readFileSync(path12.join(ROOT12, 'public/css/style.css'), 'utf8');
ok(/#hud-topstack\s*\{[^}]*flex-direction:\s*column/.test(cssSrc),
  'the stack is a flex column — overlap is unrepresentable, not tuned away');
ok(!/#compass\s*\{[^}]*position:\s*absolute/.test(cssSrc) && !/#hud-top\s*\{[^}]*position:\s*absolute/.test(cssSrc),
  'neither child positions itself absolutely anymore');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
