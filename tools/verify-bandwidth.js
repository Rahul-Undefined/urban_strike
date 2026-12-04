/* verify-bandwidth — this game runs on a 5 GB monthly budget.

   Render bills outbound traffic, and measured before v10.2 the numbers were:

     static assets   855 KB RAW per fresh page load, 35 files, NO compression
                     and NO cache headers
     snapshots       21.1 MB per player-HOUR (409 B x 15 Hz, handoff §8)
     bot gunfire     5.7 MB per player-hour at twelve bots — a 27% increase
                     that v10 itself introduced

   That is about 240 player-hours in total, or roughly 30 hours of an
   eight-player match. Disk is not the constraint and never was: the whole
   source tree is 2.1 MB and node_modules is 41 MB, under 1% of the limit.
   Anyone reaching for this file to shrink files on disk is solving the wrong
   problem.

   The point of a gate rather than a one-off fix is that bandwidth regressions
   are INVISIBLE. Nothing crashes, no gate reddens, the game plays identically,
   and the bill arrives four weeks later. Every check below is something that
   was actually wrong at some point in this project.

   Run: node tools/verify-bandwidth.js */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS  ' + m)) : (fail++, console.log('  FAIL  ' + m)); };

const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

console.log('--- static assets are compressed and cacheable ---');
ok(/require\(['"]compression['"]\)/.test(serverSrc), 'the compression middleware is required');
ok(/app\.use\(compression\(/.test(serverSrc), 'and mounted');
/* Order matters and is easy to get wrong: compression has to be mounted BEFORE
   express.static or the static handler answers first and nothing is compressed.
   The symptom is silent — correct files, full size. */
const iComp = serverSrc.indexOf('app.use(compression(');
const iStat = serverSrc.indexOf('express.static(');
ok(iComp > 0 && iStat > 0 && iComp < iStat,
  'compression is mounted BEFORE express.static (order is silent when wrong)');
/* ===== v10.6 - ASSET CACHING IS FORBIDDEN HERE =====

   v10.2 set `maxAge: '1h'` on express.static and excluded index.html so a
   deploy would still be picked up. That combination is worse than either
   choice on its own.

   This game ships as a CUMULATIVE UPLOAD, and index.html names ~35 script
   files by the same URLs every build. After a deploy the browser fetched the
   new index.html and then served the PREVIOUS BUILD'S JAVASCRIPT out of cache
   for up to an hour. A v10.3 client decoding a binary `d.b` entity block
   against a v10.5 server sending a JSON `d.e` one hits `if (!d.e) return;` on
   every snapshot: nothing renders, nothing errors, everything freezes.

   Asserted OFF. The only safe way to cache these assets is a build hash in
   every URL so a new build cannot collide with an old cache entry, and until
   that exists this must stay at zero. */
const staticCall = serverSrc.slice(iStat, iStat + 500);
ok(!/maxAge:\s*['"][0-9]/.test(staticCall) && !/maxAge:\s*[1-9]/.test(staticCall),
  'express.static sets NO positive maxAge — a cumulative upload cannot cache assets by name');
ok(/maxAge:\s*0/.test(staticCall), 'and says so explicitly rather than relying on the default');
/* Gzip is a different thing entirely: it compresses the response, caches
   nothing, and cannot produce a version mismatch. */
ok(/app\.use\(compression\(/.test(serverSrc), 'gzip is still on — it cannot cause a stale client');

console.log('\n--- the payload is actually small enough ---');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
/* v2.16: index.html now names two PICTURES as well (the boot cover's mark and
   the menu's first wallpaper — an <img>, two preload links and one inline
   style). Each file is counted ONCE however many tags name it, and code and
   pictures are counted apart: the budget below has always been the code
   (scripts, stylesheet, the page), and a picture does not gzip. */
const allRefs = Array.from(new Set(((html.match(/(?:src|href)="(?!http|\/socket)([^"]+)"/g) || [])
  .map(m => m.replace(/.*="/, '').replace(/"/, '')))
  .concat((html.match(/url\((?!['"]?(?:http|data:))['"]?([^'")]+)['"]?\)/g) || []).map(m => m.replace(/^url\(['"]?/, '').replace(/['"]?\)$/, '')))));
const isPicture = f => /\.(webp|png|jpe?g|gif|svg|avif)$/i.test(f);
const refs = allRefs.filter(f => !isPicture(f));
const pictures = allRefs.filter(isPicture);
let raw = html.length, gz = zlib.gzipSync(Buffer.from(html), { level: 6 }).length;
let missing = [];
refs.forEach(f => {
  const p = path.join(ROOT, 'public', f);
  if (!fs.existsSync(p)) { missing.push(f); return; }
  const b = fs.readFileSync(p);
  raw += b.length; gz += zlib.gzipSync(b, { level: 6 }).length;
});
let picBytes = 0;
pictures.forEach(f => { const p = path.join(ROOT, 'public', f); if (!fs.existsSync(p)) { missing.push(f); return; } picBytes += fs.statSync(p).size; });
ok(missing.length === 0, 'every file index.html references exists' +
  (missing.length ? ' — MISSING ' + missing.join(', ') : ''));
console.log('        ' + refs.length + ' files: ' + (raw / 1024).toFixed(0) +
  ' KB raw, ' + (gz / 1024).toFixed(0) + ' KB gzipped');
/* The pictures the page itself names. NOT new bandwidth: since v2.13 the
   film's gate has fetched the logo and the menu its first wallpaper on every
   fresh load — from scripts, where this gate could not see them. v2.16 names
   them in the markup so they arrive WITH the page instead of two seconds
   after it. Listed and capped here so a third one cannot arrive unnoticed. */
const PICTURE_BUDGET_KB = 110;
console.log('        ' + pictures.length + ' pictures named by the page: ' + (picBytes / 1024).toFixed(0) + ' KB  [' + pictures.join(', ') + ']');
ok(pictures.length <= 2 && picBytes / 1024 <= PICTURE_BUDGET_KB,
  'the page names at most two pictures, ' + (picBytes / 1024).toFixed(0) + ' KB together (budget ' + PICTURE_BUDGET_KB + ' KB) — the same two a fresh load always fetched');

/* A budget, not a target. It may fall and never rise. If a change pushes past
   it, the question is whether that file needed to grow — not whether the number
   can go up. */
/* ===== v10.14 — 340 -> 355 KB. A RATCHET RISING, WHICH THE HANDOFF SAYS
   SHOULD NOT HAPPEN, SO IT IS WRITTEN DOWN RATHER THAN QUIETLY EDITED. =====

   What was checked first, per the v10.12 lesson: is the gate pointing at waste
   or at content? Last time it was two duplicate <script> tags shipping a map
   twice and the answer was to delete them, not to raise this. This time:

     removed  Outbreak's HUD markup, its CSS block and its UI logic — dead the
              moment the mode came out, 2 KB gzipped
     removed  server/lib/zombies.js and tools/verify-outbreak.js (not first
              load, but gone)
     left     three new maps: freightyard, bazaar, substation

   After deleting everything dead, first load is 344 KB. The remaining 4 KB is
   three real maps, and a budget that can never rise is a budget that forbids
   content. Raised to 355 with 11 KB of headroom, which is roughly two more
   small maps and no more.

   THE REAL FIX, NOT DONE: every map builder ships to every player on every
   load, and exactly one of them is ever used in a match. Eight builders is
   ~90 KB raw of code that 7/8 of the time does nothing. Loading a map's
   builder on demand would take first load BELOW where it was three versions
   ago and make this budget stop being the thing that argues with new content.
   That is an architecture change and it deserves its own build.

   Bandwidth impact of this rise, stated plainly: 15,375 -> ~14,700 fresh loads
   per 5 GB. */
/* ===== v11.0 — 355 -> 375 KB. THE RISE IS FEATURES, STATED PLAINLY =====
   What the ~10 KB gzipped bought: the merged operations lobby + welcome
   redesign (markup/CSS/logic), the HUD compass, the reclaim flow, the
   operator hero, and the adaptive-delay netcode with its teaching comments —
   the house style ships its reasoning, and that is a deliberate cost. 20 KB
   grants ~10 KB of headroom, the same allowance the v10.14 rise left.
   Bandwidth impact: ~14,700 -> ~13,980 fresh loads per 5 GB. The real fix
   remains the one v10.14 names: per-map builder loading, its own build. */
/* ===== v13.0 — 375 -> 382 KB. THE RISE IS FEATURES, STATED PLAINLY =====
   What the 7 KB gzipped bought, itemized: the TPP boom module and the
   own-body drive (item 5, ~3.5 KB gz across tppcam.js + game.js), the score —
   welcome cue, menu bed, game bed (item 6, ~2.5 KB gz), and the marker
   remove/attribution verbs (item 7, ~1 KB gz). Raised BY the spend, exactly
   the v11 discipline above: the next feature argues for its own bytes, this
   line does not pre-pay for it.
   Bandwidth impact, stated plainly: ~13,970 -> ~13,700 fresh loads per 5 GB. */
/* ===== v14.0 — 382 -> 392 KB. THE RISE IS A GAME MODE, STATED PLAINLY =====
   Measured 391 gzipped. What the ~9 KB bought: botmode.config (5 weapons,
   Blacksite spawn/loot tables, difficulty ladders, wave plan), the Blacksite
   builder, the BOT MODE panel + wave banner (markup, css, ui logic), and the
   loot labels. One spare KB against gzip jitter, same margin every previous
   raise carried. The v10.14 note still names the real fix: per-map builder
   loading. */
/* ===== v15.0 / v1.0 — 392 -> 408 KB. THE RISE IS CONTENT, STATED PLAINLY =====
   Measured 406 gzipped, AFTER Rural (builder + config, ~9 KB gz) left the
   payload. What the net ~14 KB bought, itemized: the Urban outer ring — four
   districts, the reusable control tower, the palette pass (~8 KB gz in
   districts-outer.js); Killhouse's deck and corridors, the small-map outer
   rings and the two medium-map landmark sets (~3.5 KB gz); the EMP, shield
   and strike-remote items across weapons/net/pickups/effects/ui (~2.5 KB gz).
   Two spare KB against gzip jitter, the same margin every previous raise
   carried. Bandwidth impact, stated plainly: ~13,380 -> ~12,900 fresh loads
   per 5 GB. The v10.14 note still names the real fix: per-map builder
   loading — with nine builders shipping to every player it is now the single
   largest thing on this list. */
/* ===== v1.0b — 408 -> 416 KB. THE RISE IS FOUR WEAPON SYSTEMS, STATED PLAINLY =====
   Measured 412 gzipped. What ~4 KB gz bought: the flamethrower (viewmodel,
   third-person tube, fire-stream FX, the 20 m fire-zone renderer), the C4
   charge (slot, plant ray, planted-brick visual), the big-map rocket ladder
   (banner + FX) and the K/L drop keys, across weapons/net/pickups/effects/
   ui. Two spare KB against gzip jitter, as every raise before it. Bandwidth
   impact: ~12,900 -> ~12,700 fresh loads per 5 GB. Per-map builder loading
   remains the real fix and is still the largest item on this list. */
/* ===== v1.0c — 416 -> 420 KB. THE QUALITY SYSTEM, STATED PLAINLY =====
   Measured 416.4 gzipped: src/core/quality.js (five tiers, the hysteresis
   scaler, the pause-panel preference) and its hooks in game.js/ui.js, ~2 KB gz.
   Two spare KB, as always. ~12,600 fresh loads per 5 GB. */
/* ===== v1.0e — 420 -> 426 KB. THE TRAIN, THE TALL OPERATOR, HOLD BREATH =====
   Measured 420.3 gzipped: src/environment/train.js (schedule, loco + three
   coaches, the rider floor), the controller's moving-floor hook, the shared
   path math and lintel pass in world.js, the breath meter. Two spare KB, as
   always. ~12,400 fresh loads per 5 GB. */
/* ===== v1.0j — 426 -> 432 KB. URBAN ZONE, STATED PLAINLY =====
   Measured 427 gzipped: src/environment/zone.js (wall, banner, outside warning),
   the M-map/radar overlays, the shared schedule math in world.config.js and the
   mode/category entries. ~3 KB gz. Two spare KB, as every raise before it. */
/* ===== v1.0l — 432 -> 440 KB. THE HELICOPTER, STATED PLAINLY =====
   Measured 437 gzipped: src/environment/heli.js (the machine, its pose,
   cabin floor and hit box), the halts and helipad in districts-outer.js, the
   multi-stop schedule in world.config.js, the HUD and the zone squad variants.
   ~5 KB gz. Two spare KB, as every raise before it. */
/* ===== v1.0q — 440 -> 444 KB. THE WANDERING FLIGHT + Q-LANDING, STATED PLAINLY =====
   Measured 441 gzipped: the seeded route generator and endless/return poses in
   world.config.js, the client route-from-seed and Q-landing in heli.js. ~2 KB gz. */
/* ===== v1.0t — 444 -> 448 KB. Builds 18-20 stated plainly: the second train
   (train.js factory), dress colours (ui.js pickers), the rocket-on-hull path
   and its comments. ~3 KB gz over three builds. */
/* ===== v1.0x — 448 -> 454 KB. Stated plainly: the helicopter as a two-machine
   factory with fuel and refuel, the SEEKER launcher and its viewmodel, the
   rider's hull bar. ~2 KB gz. */
/* ===== v1.1 — 454 -> 460 KB. THE WESTERN REACH, STATED PLAINLY: three new
   districts in districts-outer.js, the asymmetric extent in minimap.js, the
   parametric tower. ~1 KB gz. */
/* ===== v2.13 — 460 -> 485 KB, WRITTEN DOWN, NOT QUIETLY EDITED. =====
   First load went 455 -> 479 KB gzipped. What it bought, checked for waste
   first: src/vehicles/vehicles.js (five models, the driving, the chase camera
   — 13 KB gz), the generated parking table (2 KB), src/ui/mapart.js and its
   CSS (6 KB), the horn/engine voices (1 KB). None of it is dead; the only way
   to get it back is to load vehicles.js on Urban alone, which is the same
   on-demand-builders change described above and deserves the same build.
   THE BIGGER NUMBER IS NOT IN THIS GATE: the intro film is 3.1 MB (re-encoded
   from the pack's 8.7) and the menu wallpapers up to 0.4 MB — once per DEVICE
   (they are cached), nothing per match. A hundred new players is ~0.35 GB. */
/* ===== v2.15 — 485 -> 494 KB, RAISED BY THE SPEND AND NO FURTHER. =====
   v2.14.1 came in UNDER 485 by deleting, not by raising: 12 KB of superseded
   history in avatars.js (notes about the box rig that no longer exists) was
   condensed to the lessons it left, which paid for the three-level kit, the
   new walk and the pickups. That well is dry now, so this one is content:
     src/audio/track.js   the soundtrack's player — drop-on-zero countdown,
                          car radio, menu loop, fallbacks          3.7 KB gz
     src/ui/mapart.js     the scorecard's lightning (one canvas)   2.7 KB gz
     audio.js, CSS, HTML  thunder, wake-on-first-click, the switch 1.6 KB gz
   493 KB measured; 494 leaves one kilobyte, deliberately — the next feature
   argues for its own bytes.
   THE BIGGER NUMBER IS NOT IN THIS GATE, AGAIN: assets/music/track.mp3 is
   1.2 MB (re-encoded from the 4.6 MB upload). It is fetched after the first
   click, once per DEVICE (ETag, 304 afterwards). With the film and the
   wallpapers a brand-new player now costs about 5.2 MB instead of 4.0:
   ~960 new devices per 5 GB instead of ~1,250. Returning players: nothing. */
/* ===== v2.16 — 494 -> 514 KB, RAISED BY THE SPEND AND NO FURTHER. =====
   Checked first, as always: is this waste or content? One piece of waste was
   found and deleted (the v14 alias()/dup()/stubCopy() helpers in viewmodels.js
   that nothing had called since every weapon got its own model). The rest is
   Rahul's eight-point list, itemised (gzipped, against v2.15.0):
     weapons/viewmodels.js  finishes (5 painted sheets + a sky), gloved and
                            sleeved hands, furniture on every gun, and the
                            fold that draws it all as ~11 meshes      6.5 KB
     effects/blood.js       the pools (one mesh for the whole map)    4.1 KB
     audio/audio.js         25 weapon voices in place of 12 patches   2.6 KB
     vehicles/vehicles.js   the speedometer and the seat counts       2.2 KB
     audio/track.js         the radio's speaker                       1.3 KB
     weapons/system.js      recoil springs, the muzzle of the model   1.3 KB
     index.html             the boot cover and the first wallpaper    1.2 KB
     effects/effects.js     a painted muzzle flash                    0.8 KB
     ui/mapart.js           the cover's hand-over to the film / menu  0.7 KB
     game.js, CSS, config   wiring                                    0.8 KB
   513 KB measured; 514 leaves one kilobyte, deliberately.
   Bandwidth, stated plainly: ~10,630 -> ~10,210 fresh loads per 5 GB.
   THE REAL FIX IS STILL NOT DONE, AND IT IS NOW THE OBVIOUS ONE: measured,
   211 KB of the 479 KB of scripts is block comments (44%; system.js alone is
   12 KB gzipped of them). Serving the scripts with comments stripped — the
   files in the repository untouched — would take first load to roughly
   300 KB. It changes what the browser is sent, so it is proposed to Rahul
   rather than slipped in. */
/* ===== v2.16.2 — 514 -> 517 KB: THE RIDER IS THE AVATAR. =====
   networking/avatars.js  the seated pose for four vehicles, the size
                          change on and off                          1.8 KB
   vehicles, net, game    seatOf / sit and their two callers; the box
                          figures and their two materials deleted    0.7 KB
   516 KB measured. ~10,210 -> ~10,160 fresh loads per 5 GB. The comment
   stripping proposed under v2.16 above is still the real answer. */
/* ===== v2.17 — 517 -> 521 KB: N BOARDS THE TRAIN. =====
   environment/train.js   the board / step-off offer, its prompt, the
                          step itself                                2.3 KB
   config (world, index)  Bot Ops on Killhouse, the per-map head
                          counts, the mode's own frag and mine kit   0.9 KB
   game.js, system.js     N for the train; G and F from a seat, the
                          grenade leaving from the rider             0.5 KB
   index.html, others     the field manual's train line, wiring      0.2 KB
   520 KB measured. ~10,160 -> ~10,090 fresh loads per 5 GB. */
/* ===== v2.18 — 521 -> 538 KB: VEHICLES THAT LOOK LIKE VEHICLES, AND THE BLAST. =====
   The largest step this budget has taken, for the three things Rahul asked
   to SEE: "Cars, Bike, Bus graphics ... very close to real", "a blast with
   yellow tint and fire", and getting in as an animation.
   vehicles/vehicles.js   five models rebuilt (bevelled bodies, glazed
                          cabins with interiors, wire and alloy wheels,
                          hinged doors), the kit that builds them, wheels
                          and doors moving, the path a rider takes in    10.3 KB
   effects/effects.js     the blast: painted billows, fire / smoke /
                          mushroom / ground ring / embers / scorch        5.5 KB
   networking/avatars.js  the body getting in (fold, leg over, hop)       0.6 KB
   system.js, config,     explosives and the hull; the field manual
   index.html                                                             0.5 KB
   537 KB measured. ~10,090 -> ~9,770 fresh loads per 5 GB — the first time
   under ten thousand. No model files and no texture files were added: it is
   all code, and 44% of this download is still comments (see v2.16). */
/* ===== v2.19 — 538 -> 563 KB: THE LARGEST STEP YET, FOR FIVE REQUESTS. =====
   Rahul's five points of 3 December (parked vehicles as models; fire, the
   mine and marks that stay; the blast KPI; Extreme; Bot Ops' own staging
   area and ending). Itemised, gzipped, against v2.18.0:
     vehicles/vehicles.js   three new models (van, lorry, police 4x4), the
                            kit's scenery mode, the instanced drawing     6.9 KB
     effects/marks.js       NEW: the crack and the burn, painted, and the
                            one mesh that holds every mark on the map     5.4 KB
     ui/ui.js               the Bot Ops briefing and the debrief; the
                            BLAST column and card                         3.8 KB
     effects/effects.js     fire that burns (not squares), the bottle's
                            splash, the mine's blast                      3.6 KB
     css/style.css          the staging area's look, the debrief's film   2.7 KB
     environment/world.js,  the parked vehicles handed to the models;
     districts-outer.js     ghost boxes                                   1.3 KB
     config (world, index,  the Extreme mode and its ordnance; what
     weapons)               counts as a blast kill; the molotov's numbers 1.2 KB
     index.html             the briefing and debrief markup; three lines
                            of the field manual                           0.7 KB
     net, game, system      the burn message, the marks' hooks            0.4 KB
   562 KB measured. ~9,770 -> ~9,330 fresh loads per 5 GB.
   Two things did NOT cost a byte of download and are worth saying: no model
   files and no picture files were added (the vehicles, the fire, the crack
   and the burn are all drawn by code), and the server-side half of this
   release (the fire, Extreme's frags and mines, the marks list) is never
   sent to a browser at all.
   THE STANDING PROPOSAL, a third time, because this release makes it worth
   more: about 44% of what is downloaded is comments. Serving the scripts
   with comments stripped (the repository untouched) would take first load
   from 562 KB to roughly 330 KB. It changes what the browser is sent, so it
   waits for Rahul's yes.

   v2.20.0 - 563 -> 571. A BOMB THROWN IS A BOMB THROWN; BOT OPS VEHICLES BURN
   AND BLOW UP. +8 KB, itemised:
     effects.js             the fire shaped like the vehicle that is burning
                            (out of the windows, along the roof), the vehicle
                            blast (pressure ring to 50 m, the dust wave, metal,
                            fuel, a second bang for a bus), smoke that does not
                            stop, and the budgets that keep many of them cheap  3.4 KB
     vehicles.js            a parked copy set alight, burnt, re-posed and made
                            whole again (also after a display rescue); the husk
                            a driving vehicle leaves                            2.9 KB
     world.js, districts    the parked list (which vehicle is "number 17")      0.5 KB
     world.config, ui,
     net, game, index.html  the rule's numbers, the death line, the hooks,
                            two field-manual lines                              0.7 KB
   570 KB measured. ~9,330 -> ~9,205 fresh loads per 5 GB.
   The dead-thrower fix cost nothing here: it is three lines on the server.
   The standing proposal (serve the scripts with comments stripped: 570 KB ->
   about 335 KB) still waits for Rahul's yes.

   v2.21.0 - 571 -> 584. BUILDINGS COME DOWN (Bot Ops, Urban Small). +13 KB,
   itemised:
     structures.js (new)    which boxes are which building, the mound one
                            leaves, where its pieces land                       4.0 KB
     world.js               taking one building out of the merged map, the
                            mound as a mesh and as colliders                    4.0 KB
     effects.js             the fall: charges, the building's own pieces
                            dropping, dust, the pieces thrown clear             3.4 KB
     vehicles.js, merge.js  hearing "hit" and "fall", burying what was parked
                            inside; the merge remembering each structure's run  1.5 KB
     ui, config, index.html the death line, the rule's numbers, a manual line   0.3 KB
   583 KB measured. ~9,205 -> ~8,990 fresh loads per 5 GB.
   About a third of all of it is comments. The standing proposal (serve the
   scripts with comments stripped: 583 KB -> about 340 KB) still waits for
   Rahul's yes.

   v2.22.0: 584 -> 595. "Gunshot animations across all guns thora better karo
   ... gunshot gun travel" and "Ek flamethrower gun add karo ... ekdum solid
   animation and motion graphics hona chahiye iss gun ka." 11.2 KB gz,
   itemised (measured per file against v2.21.0):
     effects.js             a round that travels and what waits for it, the
                            flash by class, the flame jet (pool, ramp, wall
                            splash, core and glare), a body on fire            7.4 KB
     weapons/system.js      the stream — who is in the cone — the Bot Ops kit,
                            the gun's own animation, every shot naming its gun  1.6 KB
     viewmodels.js          the flamethrower in the hand                        0.8 KB
     weapons.config.js      its numbers and the reasoning                       0.6 KB
     net.js                 other people's rounds, flashes, jets; 'aflame'      0.4 KB
     index.html, ui, config two manual lines, FUEL on the HUD, drops everywhere 0.4 KB
   594 KB measured. ~8,990 -> ~8,820 fresh loads per 5 GB. The proposal to
   serve scripts with comments stripped (594 KB -> about 345 KB) still waits. 
   v2.23.0: 595 -> 608. "staging area ko thora modern kar sakte hai ... pura
   player ka avatar ek ek karke join karta ... Avatar ke neeche player name."
   12.7 KB gz, itemised (measured per file against v2.22.0):
     ui/lineup.js (new)     where everybody stands (one side, two, squads; one
                            rank and two), the stage, the walking on and off,
                            the plates following their operators               10.0 KB
     style.css              the stage, the plates, VS, the page round it        2.1 KB
     ui.js, index.html,     rows that say whose they are, the stage round the
     game.js                list, the stage coming down for the match           0.6 KB
   607 KB measured. ~8,820 -> ~8,635 fresh loads per 5 GB. Serving scripts
   with comments stripped (607 KB -> about 350 KB) still waits for a yes. 
   v2.24.0: 608 -> 611. Bot Ops: the hostile operators as silhouettes behind
   the strike team ("Build it"). 2.6 KB gz, itemised (measured per file
   against v2.23.0):
     ui/lineup.js           where they stand, the figures, the light and mist,
                            stepping out and back                               2.4 KB
     style.css, index.html  the count in the corner; the manual line            0.2 KB
   610 KB measured. ~8,635 -> ~8,594 fresh loads per 5 GB. Serving scripts
   with comments stripped (610 KB -> about 350 KB) still waits for a yes. 
   v2.25.0: 611 -> 618. Six asks in one message (debris left hanging; the
   vehicle blast 50 -> 10 m; buildings 7/10/12 and their tally off the
   screen; Extreme sharper; the staging area fitted to the window; nudge).
   6.9 KB gz, itemised (measured per file against v2.24.0):
     style.css              the frame that fits the window; the nudge cloud     1.9 KB
     ui/ui.js               nudge: who may be nudged, the cloud, the READY beat  1.4 KB
     ui/lineup.js           whose avatar is under the pointer; carrying a
                            cloud over a head; the fit flag                     1.2 KB
     environment/world.js   where a piece may come to rest (and why)            0.9 KB
     effects.js             letting landed pieces down when a building goes     0.8 KB
     structures, vehicles,  the new numbers, the hit with no tally, the nudge
     net, audio, config,    call and its two notes, the manual
     index.html                                                                 0.7 KB
   617 KB measured. ~8,594 -> ~8,500 fresh loads per 5 GB. Serving scripts
   with comments stripped (617 KB -> about 355 KB) still waits for a yes.
   v2.26.0: 618 -> 621. What Rahul said on reading v2.25's notes (no words
   for a building down), the code box that showed four characters of five,
   and what looking again at the staging area found. 3.0 KB gz, itemised
   (measured per file against v2.25.0):
     ui/lineup.js           the camera that keeps the plates and the headers
                            inside the stage; the clouds' own layer            1.3 KB
     style.css              the short-window frame; the code box              1.2 KB
     ui/ui.js               a pasted code, cleaned before it is cut to five   0.5 KB
   620 KB measured. ~8,500 -> ~8,459 fresh loads per 5 GB. Serving scripts
   with comments stripped (620 KB -> about 357 KB) still waits for a yes. */
const GZ_BUDGET_KB = 621;
ok(gz / 1024 <= GZ_BUDGET_KB,
  'first load is ' + (gz / 1024).toFixed(0) + ' KB gzipped (budget ' + GZ_BUDGET_KB + ' KB)' +
  '  → ' + Math.round(5 * 1024 * 1024 / (gz / 1024)).toLocaleString() + ' fresh loads per 5 GB');
ok(gz < raw * 0.5, 'gzip is worth having here (' + (100 - gz / raw * 100).toFixed(0) + '% saved)');

/* three.js is 600 KB. Serving it ourselves would nearly triple a page load, so
   it comes from a CDN and is not our bandwidth. */
console.log('\n--- the heavy dependencies are not on our bill ---');
ok(/cdnjs\.cloudflare\.com[^"]*three/.test(html), 'three.js is loaded from a CDN, not from us');
/* Anchored to a RELATIVE src. The first version matched the CDN URL itself,
   because it ends in /three.min.js — the gate failed on the very thing it was
   written to require. */
ok(!/src="(?!https?:)[^"]*three(\.min)?\.js"/.test(html),
  'no local copy of three.js is served from our own origin');

console.log('\n--- per-tick traffic ---');
const CFG = require(path.join(ROOT, 'public/src/config/index.js'));
ok(CFG.NET.snapRate <= 15,
  'snapRate is ' + CFG.NET.snapRate + ' (raising it scales the whole bill linearly)');

console.log('\n--- the snapshot format is the known-good one ---');
/* ===== v10.5 - THIS SECTION USED TO ASSERT THE OPPOSITE =====

   v10.3 shipped a binary entity block and a split PY flag to cut Render egress
   from 5.8 GB, and this gate asserted both were in place. They are gone, and
   the assertions are inverted, because the bandwidth work made the game
   unplayable and Rahul chose to pay for bandwidth instead.

   THE REASON MATTERS MORE THAN THE REVERT. socket.io does not put a binary
   event on the wire as one frame. It sends a JSON ENVELOPE carrying a
   `_placeholder`, then the attachment as a SEPARATE frame, and the client must
   hold the envelope until the attachment lands before it can emit the event at
   all. Every snapshot became two frames plus a reassembly step, fifteen times a
   second. The payload got 54% smaller and the STREAM got worse - avatars
   teleporting, hits refused - which for a shooter is the wrong trade in the
   wrong direction.

   So these now assert the format STAYS simple. Not because small packets are
   bad, but because the next person to look at the Render bill will have the
   same good idea, and the thing they need to know is not in the bill. */
const snapSrc = fs.readFileSync(path.join(ROOT, 'public/src/networking/snapcodec.js'), 'utf8');
const SnapCodec = require(path.join(ROOT, 'public/src/networking/snapcodec.js'));

ok(typeof SnapCodec.encodeEntities !== 'function',
  'there is NO binary entity encoder — socket.io would split it across two frames');
ok(/packet = \{ e: ents \}/.test(serverSrc),
  'the entity block travels as one JSON array in a single frame');
ok(SnapCodec.FLAGS.PY === undefined,
  'POS carries x, y and z together — the PY split went with the binary format');
ok(SnapCodec.ORDER.length === 14, 'the field order is the v9.15 one [' + SnapCodec.ORDER.length + ' fields]');

/* The delta encoder is the saving that DOES work and costs nothing: it only
   sends fields that changed. It is worth ~87% against idle players and much
   less against bots, which never stand still - that is a fact about bots, not a
   defect to fix. */
ok(/full \|\| s\.px !== prev\.px/.test(snapSrc), 'the v9.8 delta encoder is intact');
ok(/POS_Q = 100/.test(snapSrc), 'positions are still quantised to centimetres');

console.log('\n--- and nothing sits between the server and the socket ---');
/* socket.io leaves permessage-deflate OFF by default, and server.js is back to
   the v9.15 constructor which passes no such option - so absence is the correct
   state, not a missing setting. v10.3 turned it ON reasoning that quantised
   integers "compress well"; measured, it saves 2%, and `ws` compresses
   ASYNCHRONOUSLY on the threadpool, adding a scheduling round trip of jitter to
   every snapshot. Asserted absent so it is not switched on by plausible
   reasoning a second time. */
ok(!/perMessageDeflate:\s*(true|\{)/.test(serverSrc),
  'permessage-deflate is not enabled — 2% saving for real added jitter');
ok(/app\.use\(compression\(/.test(serverSrc),
  'HTTP gzip on static assets is unaffected — that is 66% once per page load, nowhere near the frame path');
ok(CFG.NET.snapRate === 15,
  'snapRate is 15 — the documented floor before rubber-banding');

console.log('\n--- bots do NOT broadcast gunfire ---');
/* ===== v10.7 - THIS ASSERTED THE OPPOSITE THREE VERSIONS RUNNING =====

   v10 made bots emit a 'shoot' event so they would stop firing invisibly, and
   this gate checked the payload was well formed. Nobody checked what RECEIVING
   it costs, and the cost is entirely on the client where no server-side meter
   can see it:

     AudioSys.shot()  10-15 Web Audio nodes per call
     World.rayHit()   a 140 m raycast through the collider grid
     FX.tracer/impact geometry and particles

   Nineteen bots fire ~25 times a second between them. Bot mode was asking for
   roughly 300 Web Audio nodes and 25 long raycasts every second on top of
   rendering, and every player froze for seconds while the main thread caught
   up - reported as "bots wala mode bahot laggy", entities stagnant then
   suddenly active.

   Asserted OFF, because the idea is a good one and somebody will have it again.
   The missing piece is a GLOBAL budget - a few events a second for the whole
   match, nearest-first, AUDIO ONLY, no raycast and no tracer - measured with a
   frame-time percentile on real hardware before it ships. */
ok(!/botFired/.test(serverSrc), 'the server does not broadcast bot gunfire');
/* v1.0d: bots.js is the geometry harness now — it fires nothing at all. */
const botsSrc = fs.readFileSync(path.join(ROOT, 'server/lib/bots.js'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
ok(!/botFired|botShoot|addBots/.test(botsSrc), 'and bots.js fields no bot to fire it');

console.log('\n--- nothing else was added to the per-frame client path ---');
/* The rule this whole section exists to protect: anything that runs once per
   remote EVENT lands on the client's main thread, and the main thread is what
   renders. A server-side meter cannot see any of it. */
const netSrc2 = fs.readFileSync(path.join(ROOT, 'public/src/networking/net.js'), 'utf8');
const shootHandler = netSrc2.slice(netSrc2.indexOf("socket.on('shoot'"), netSrc2.indexOf("socket.on('shoot'") + 900);
ok(/World\.rayHit/.test(shootHandler),
  'a HUMAN shot still gets its full tracer - that is a few events a second, not hundreds');

console.log('\n--- disk, for the record ---');
/* Included so nobody optimises the wrong axis. */
function dirSize(d, skip) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip && skip.test(e.name)) continue;
    const p = path.join(d, e.name);
    n += e.isDirectory() ? dirSize(p, skip) : fs.statSync(p).size;
  }
  return n;
}
const srcMB = dirSize(ROOT, /^(node_modules|\.git)$/) / 1048576;
ok(srcMB < 50, 'the source tree is ' + srcMB.toFixed(1) + ' MB — disk is not the constraint');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
