# URBAN STRIKE — browser multiplayer FPS (2–15 players · FFA / teams / squads / Last Stand)

**v2.26.0 — before he tests: no words for a building down, the code box, and v2.25 looked at again.** (1) Nothing is written on the screen when a building falls or a vehicle goes up ("BUILDING DOWN" is gone; the kill feed still names who a blast or a fall killed — asked, he kept it). (2) Buildings keep v2.25's 7 / 10 / 12 blasts (asked whether "thora time lage" meant more blasts or a slower fall: more blasts); measured over two full Extreme matches, the operators alone bring down 0 of 83 — the players' own 8 frags and 10 mines a life do it. (3) The box a room code is typed or pasted into shows all five characters: it was 76 px inside for a code 88-127 px wide, so "WQ8MZ" read "Q8MZ"; it is 128 px inside now, the code sits in the middle, and a paste with a stray space or a whole chat line round it is cleaned before the five-character limit cuts it. (4) The staging area, measured again in the game's real typefaces at the window sizes laptops give Edge: it fits from 560 px of height (was 700 — a 1080p laptop at 150 % has 585, and 650 at Edge's 90 %), with the furniture pulled in under 860 px so the stage keeps 261 px of a 585 px window and 382 px of a 729 px one (was 260); the name plates are inside the stage at every size (they were 21 px off the bottom of a short one); a 1 v 1 to 3 v 3 room shows its sides' names (they were above the stage, never drawn); and the "press READY" cloud is drawn in a room of eight or fewer — in v2.25 it was clipped away there. Details and measurements: CHANGELOG.md.

**v2.25.0 — six things after playing v2.24.** (1) Masonry no longer hangs in the air after buildings fall: a thrown piece lands only on the ground or on rubble, and anything lying on a building comes down with it (measured with all 83 of Urban Small's buildings down: 334 of 3,650 pieces were hanging, 15 m up at worst; now none). (2) A vehicle going up kills to 10 m, not 50 — the same as a falling building. (3) Buildings take 7 / 10 / 12 blasts (were 3 / 4 / 5) and the tally is the server's: nothing on screen counts the hits. (4) Extreme operators fire a third sooner, miss less, five may fire on one player, and they carry three frags. (5) The staging area is a frame the height of the window: no page scroll at Edge's 100 % or 90 % on a 1080p screen. (6) Nudge: double-click anybody who has not readied — a cloud over their avatar says who is waiting, and on their own screen it sits by the READY button until they press it.

**v2.24.0 — Bot Ops: who you are up against.** In a Bot Ops staging area the hostile operators now stand in the dark behind your strike team: black, helmeted shapes against the threat's colour (amber, orange, red), a lit visor each, one shape for every operator the room will actually fight — the same number the briefing prints, 6 to 25 by map and squad size. They step out of the dark after your squad has walked on, and more come when the squad grows.

**v2.23.0 — the staging area is a line-up.** The roster in the middle of the staging area was a list of names; it is now a stage. Everybody in the room stands on it as the operator they will be in the match — the same body, the face their callsign gives them, their side's dress colour — with their name on a plate at their feet. They walk on one at a time; two sides stand facing each other across a VS, each walking on from its own wing; ready is a raised weapon and a green ring; whoever leaves walks off, whoever is moved to the other side walks across. Past eight, a second rank stands on a step behind. The stage takes the width of the page, the intel panels sit under it, and READY / START stay at the foot of the window. Starting the match is the countdown and deployment it always was. If the browser will not give the stage a WebGL context, or the window is under 900 px, the staging area is the list it was.

**v2.22.0 — every gun looked at again; the flamethrower.** Every mode, every map: a shot is now a short bright round you watch cross the street at that gun's speed (a pistol's is slow, a sniper's leaves a line in the air), the dust, chips and sparks land when it gets there, and the flash at the muzzle is that gun's — a pistol's pop, a rifle's star, a shotgun's bloom of burning powder. Damage is still instant. The Flamethrower is rebuilt: 100 fuel, a 30 m stream, everybody in it loses 10 a shot at ten shots a second through armour — a second of flame kills, a tank is ten kills. In Bot Ops it is in your hands from the first spawn; everywhere else it comes from supply drops, on every map. The old one-touch kill and its 20 m ring of fire are gone.

**v2.21.0 — buildings come down.** Bot Ops on Urban Small: all 83 structures on the map — buildings, towers, canopies, long walls — take 3, 4 or 5 blasts by their size and then fall: charges at the base, the building's own walls and floors dropping into the ground, dust down the street, pieces thrown up to 55 m that stay where they land. Everyone inside or within 10 m of the walls dies. What is left is a heap in 0.4 m steps that you walk up and shoot from; the operators see across it and route round it. Urban and every other mode are unchanged.

**v2.20.0 — a bomb thrown is a bomb thrown; Bot Ops vehicles burn and blow up.** Every mode: a frag or rocket already in the air still lands, and still scores for you, if you are killed before it does (the server used to drop every claim from a dead player). Bot Ops on Urban and Urban Small: every vehicle, parked or driven, takes two blasts — the first sets it on fire, the second blows it up and kills everyone within 50 m, the thrower and the squad included; explosions chain through vehicles already alight; the wreck smokes for the rest of the match. Buildings that come down are v2.21.0.

**v2.19.0 — fire that kills, ground that remembers, a city of real vehicles, Extreme.** Every parked vehicle on every map is now a model: the driving sedan and bus, plus a van, a box lorry and a police 4x4 (still not drivable; their colliders have not moved). A molotov's fire is the server's: 95 on impact, then 32 a second for 6 s to everyone in it, through armour, and it burns on after its thrower dies — it used to tickle and go out. A mine is the biggest blast in the game and leaves a crack; every fire leaves a burn; both stay all match like the blood. The end scorecard counts kills by BLAST beside MINES. Bot Ops gets a third difficulty, Extreme, whose operators throw frags and lay mines, its own staging area (a threat briefing) and its own ending (a mission debrief).

**v2.18.0 — what you see: the blast, the vehicles, getting in.** An explosion is now a yellow flash, rolling fire that cools to red, a mushroom of smoke, a ring along the ground, embers and a scorch. Cars, the bike and the bus are rebuilt: glossy rounded bodies, tinted glass with a cabin behind it, wheels that turn and steer, doors that open. Pressing N plays getting in — the sedan's door opens and you sit, a leg goes over the bike, a hop up into the bus. And a rule: a frag beside a vehicle hits the hull, not the riders — four wreck a sedan with everyone in it (bike 2, auto 3, bus 9, tank 26; a mine is two).

**v2.17.0 — the rules: wrecks, trains, grenades from a seat, Bot Ops.** A wrecked vehicle kills everyone aboard, whoever wrecked it (a team-mate's bullets used to leave the riders standing in the road), and a train now wrecks the vehicle it hits with everyone in it. From a seat, G cooks and throws a frag and F a flash — from the rider, at the vehicle's speed. Bot Ops: 8 frags and 10 mines a life, the hunter drone launches (the server used to refuse it), Killhouse is a Bot Ops map, and the map sets the head count — Urban 20-25, Urban Small 8-12, Killhouse 6-8. At a halt, N steps aboard a train and N again steps off onto the platform.

**v2.16.2 — the rider is the operator.** Aboard a vehicle you were five grey boxes; now it is your own avatar sitting there — face, colours, helmet and vest — hands on the bars, a pillion who turns and aims, leaning with the bike. Drawn life size aboard (on foot the rig is 1.62x, and a motorbike is 2.2 m long). The auto rickshaw's riders sit on its seats instead of in its windscreen.

**v2.16.1 — guns fire again.** v2.16.0 could not shoot: the new recoil was handed a name that did not exist in the firing function, so every trigger pull threw after the magazine went down. One line fixed; the client gate now pulls the trigger on all 29 weapons.

**v2.16.0 — seats, a speedometer, blood, and guns worth looking at and listening to.** Sedan 4 / bike 2 / bus 6 seats, shown on the prompt and the dash. A small analog speedometer bottom-centre with petrol, hull, speed and seats in its LCD. The car radio is 12 LU quieter and plays through a small mono speaker with hiss. Start-up no longer flashes the old backdrop: a boot cover is painted first and becomes the film's gate or lifts off a finished menu. Every weapon has a brushed/polymer/wood finish with shine, gloved hands in a sleeve of the avatar's colour, recoil that lifts the muzzle on springs, a painted flash at the real muzzle, and a voice of its own (25 voices; twelve weapons used to play the pistol). Every death, in every mode on every map, leaves a pool of blood that grows with more deaths there and stays to the end of the match.

**v2.15.0 — the soundtrack, the car radio, and a scorecard with lightning.** A supplied track (one swappable file — it is a commercial recording; see public/assets/music/README.txt) plays where it should: the match countdown is cut so the bass drops on zero and it fades out once the fight starts; it is the radio in a vehicle somebody is driving (B switches it); and a quiet loop on the menu (♪ MUSIC ON/OFF). The result screen now has lightning striking the title and the board, with thunder. Also fixed: the menu had been silent since v13.0 — the audio only woke when a match took the pointer.

**v2.14.1 — legs that walk, kit that has levels.** The knees bent backwards and "forward" depended on the compass: the walk is rebuilt (stance and swing, forward / back / sideways / run), both hands stay on the rifle, helmet and vest have three distinct levels in one uniform, loot on the ground is the piece you will wear, and your own third-person body carries your weapon and wears your kit.

**v2.14.0 — the v3 operator.** A new avatar that looks like a person — face, skin and hair from the callsign, a plate carrier and helmet that appear with the gear, all 29 weapons in the hands — measured against the old rig before the swap: same height, same head box, same hit detection.

**v2.13.1 — riders shoot.** Everyone in an open vehicle (bike, auto, sedan, bus) fires from the seat, the driver included — from the hip, with a spread penalty that grows with speed. The tank's crew does not. In team modes a vehicle carries one side.

**v2.13.0 — VEHICLES, and the game's own art.** Urban now has 22 vehicles parked at the kerb — motorbike, auto rickshaw, sedan, city bus, battle tank. N gets in and out; W/S A/D drive, Space brakes, H is the horn, L the headlights. Each has a hull you can shoot until it blows up (everyone aboard dies with it), petrol that runs out, and it hurts or kills whoever it runs over. The server only keeps the list — the driver's own client drives — so a parked vehicle costs it nothing. Also: an intro film once per session, map wallpapers behind the menu, the map you are about to play as a moving photograph under the 5-second countdown and on the loading screen, and behind the scorecard. Prone is now 20% damage, half the view.

**v2.12.1 — Bot Ops fixed after the first playtest.** Operators can no longer end up standing in the air (their height now follows the path they walk), and they are tuned by measurement: against a scripted player who moves and shoots back, Medium went from a walkover (player K/D 4.4) to a fight (0.68) and Hard from 0.83 to 0.24. Prone: no camera shake anywhere, 20% gun range, half the view.

**v2.12.0 — BOT OPS.** A new lobby category: you — alone or in a squad of up to six — against AI operators on Urban Small or Urban, at Medium or Hard. They see, hear and remember rather than know; six playing styles (rusher, assault, flanker, anchor, sniper, marksman); they use 21 guns, take cover, flank, climb to roofs and hold rooms. Same guns and damage at both difficulties — Hard is a better operator, not a stronger bullet.

**v2.11.0 — URBAN SMALL 2.** Urban Small's districts in a realistic look (brick, concrete, stone, dark asphalt) and turned a quarter as a whole — the station is on the west edge now, the mall on the north, the airport in the south-west — with 188 loot points (Urban Small 109) and 35 drop points (14).

**v2.10.0 — KASBAH IN COLOUR.** Nine named quarters, each its own colour; 103 numbered houses with a tile over every main door; a redrawn minimap and M map (quarters, streets, every house with its number, landmarks); twice the loot and more drop points. The Killhouse is mirrored with 12 walls instead of 23. Visor L2: 80 m, headshots, enemies on your maps.

**v2.9.0 — GEAR THAT WORKS.** Faster walk and sprint; adrenaline fires on pickup; prone (X) shoots at half power and half range with a jittering, fogged view; vests take everything until spent; helmets fixed (they now pick up) and stop 1/2/3 sniper headshots; shields take 2 sniper rounds (L1) or 5 (new L2) and slow you; the Hunter drone (J) is a 20-second through-walls one-shot hunter; new Visor L2 (wallhack + LOCK + rounds that find the enemy within 50 m); the host can KICK in the staging area; a returning operator always gets their own side back.

**v2.8.0 — KASBAH, ASSAULT, A HARDER KILLHOUSE.** Built on v2.7.0. The roster is now Urban, Urban Small, Killhouse and **Kasbah** — a new 200 × 200 m walled sandstone old town (souk square, citadel and keep, caravanserai roof ring, medina, tannery and garden; every rooftop reached by an outside stair) with Urban Small's rules. Sunset Row, Freightyard, Bazaar, Substation, Riverside and Airfield are removed. A **10-minute** match joins 15 and 30 (30 on Urban, Urban Small and Kasbah; zone modes stay 15). New **Assault** category (FFA, 2v2, 3v3, 4v4): assault rifles and the knife only, ARs only in crates, the server refuses any other gun. **Killhouse**: partitions 2.4 → 3.5 m (heads and name tags stay hidden), enemies show on the radar only when they fire or come within 8 m, no drones / hunter / recon flare / visor in its crates, and every life gets 1 frag and 3 mines.

**v2.7.0 — THE HUNTER HUNTS.** The hunter drone now flies to the nearest enemy within 160 m of its owner and fires once it has the line (45 s, 12 m cruise); the O key always asks the server. A prone operator's hitbox is the body (0.46 m), not the 0.75 m capsule — harder to hit, every mode.

**v2.6.0 — ZONE RULES.** In a zone match the five frags are issued once and only the crate's Frag Bundle refills them; dying to the zone costs the team (or, solo, the player) one point.

**v2.5.0 — WAR-GRADE.** Black Ops One stencil for the wordmark, the room-code plate and the result title; Teko for every heading and button; a LIVE OPS stamp, a theatre ticker, chamfered rails, searchlights over the skyline. The end screen stamps its title, names the MVP, ranks every row with a kill bar and counts every number up from zero. Urban and Urban Small may run 15 or 30 minutes; zone modes and arenas are always 15.

**v2.4.0 — URBAN SMALL ZONE.** Three setups in the Urban Zone category on Urban Small (Solo, Duos 4 × 2, Squads 2 × 4 — eight players): a new circle every 2 minutes, placed at random anywhere on the map (not nested — the wall slides there over 75 s, the next circle is shown for 45 s first), 50% of your life every 10 s outside, respawns only on ground that is safe now and stays safe. Urban Zone itself is unchanged.

**v2.3.0 — ENHANCERS.** Crates are enhancer-heavy now: Adrenaline (N, +30% speed for 45 s), the Recon Flare (J: your side sees every enemy on the map for the rest of the match), the Hunter Drone (O: 30 s in the air, hunts what it can see; shoot it down and it's yours). Going prone shakes your aim for a moment. Grenades reach 20 m on arenas, 50 m on Urban.

**v2.2.0 — URBAN SMALL.** The core inside the ring boulevard as its own 8-player map: no train, no helicopter, full loot rules, the two lifts, crates. Pick it in the lobby.

**v2.1.0 — THE OUTER CITY, REBUILT.** Ten dense, varied, colourful districts (shophouses, apartments, warehouses, parks, monuments, markets, bus stands with buses, car parks, canals, water towers, masts, footbridges); four trains on one track through Sector 7 Central; the maps draw the real roads. Below, the v2.0 note it builds on.

**v2.0.0 — THE OUTER CITY.** Urban is 500 × 440 m: 100 m of new city on every
side — CANNERY ROW, NORTH RIDGE, REFINERY, QUARRY, SOUTH COMMONS, SOUTHPORT,
GASWORKS, RIVER TERRACES, FOUNDRY, WESTFIELD — with sniper towers in the four
corners and one fast train (30 m/s) round the whole perimeter stopping at a
halt on each side. The helicopter flies at 80 m over all of it and, out of fuel,
goes down with everyone aboard (a siren at 30 s; Q lands). Every weapon is
airdrop-only (a crate a minute, exclusive contents, gone after 60 s); the floor
carries heals, ammo, armour, mags and gear indoors and on roofs only. No Metro,
no kill-streak strikes. The twelve-minute lag and the late-match avatar jitter
are fixed at their causes (server clock on the wire, shared loot meshes, audio
chain teardown, disposed crates). Details: CHANGELOG.md; HANDOFF-v2.3.md (repo root) for
the code map.

**v1.0 build 5 — THE TRAIN (superseded in v2.0).** An 800 m loop around Urban's ring boulevard
through SECTOR 7 CENTRAL: a locomotive and three coaches, deterministic
schedule (3 s at the station, 8 m/s around the map, ~110 s a lap), board at the
platform or jump on from the road, ride the coaches or the roof, shoot from the
doors. The station hall is a floor higher. Also: the operator is ~2.3 m tall and
every doorway it can prove is a doorway is 2.65 m; nuke/rocket kills no longer
count toward the next strike; Shift while scoped holds your breath.

**v1.1.0 — THE WESTERN REACH.** Urban grows 60 m to the west: WEST DOCKS,
HARBOUR MARKET and MILL ROW beyond the old wall, the second train's loop running
through them, five-storey towers on all four sides, and maps that show the new
shape.

**v1.0.12 — RAHUL'S TEN.** Hull 4000, faster trains, both helicopters on the
M map, five grenades, a tougher and quicker drone, exclusive-only airdrops every
100 s, unreachable Urban loot removed, a line-of-sight check so nobody dies
behind a wall they reached, two minutes of fuel, and spark effects that no
longer rebuild the shader every impact.

**v1.0.10 — TWO HELICOPTERS, FUEL, A 5000-POINT HULL, THE SEEKER.** Guns chip
the hull (AKM 15, M4 12, snipers 20, shotguns 0); the RPG-L and the auto-lock
SEEKER-9 each take half. Three minutes of fuel, one minute to refuel. A second
machine arrives on pad B two minutes after the first lifts off.

**v1.0.8 — PROTECTED RIDERS, THE STRIKE KEY.** Helicopter riders can't be shot;
only an RPG or an EMP downs the machine (and them). Blasts destroy enemy mines.
One Strike Key hides on Urban each match — find it, press N, every hostile dies.
Tap Q to drop an attachment. Trains and the helicopter merged to a few draws.

**v1.0.7 — RESPAWNS IN THE ZONE.** Urban Zone respawns (inside the circle);
helicopter riders sit in the cabin behind the rails and can only be hit through
the open door band; no boarding popups; untaken loot expires so late matches
stay smooth.

**v1.0.6 — ONLY A ROCKET.** Guns no longer scratch the helicopter's hull; three
RPG-L hits (legendary airdrop loot) bring it down. The riders are still fair game.

**v1.0.5 — SHOOT FROM THE HELICOPTER, AND AT IT.** Riders' rounds no longer
stop at their own hull; a ground shot at a rider through the open door lands.

**v1.0.4 — A SECOND TRAIN.** Two trains on the ring, opposite hands, provably
never touching; rails that meet round the corners; the host picks dress colours.

**v1.0.3 — THE HELICOPTER FLIES FREE.** It stays airborne on a different
wandering route every match until a rider presses Q to land; Z re-launches a
landed one; shoot the ground from the cabin; next one 3 minutes after it leaves.

**v1.0.2 — NOBODY FALLS WITHOUT A REASON.** A rider leaves the flying
helicopter only by jumping (Space); lag, clock skew and frame hitches can no
longer count as a fall.

**v1.0.1 — THE HELICOPTER, PROPERLY.** Walk up to it on the airport pad and
press Z to board (Z again to step off); it lifts 3 s after the first boarding.
Asset URLs now carry a content hash, so a deploy never serves a stale client.

**v1.0 build 12 — THE HELICOPTER.** Board it on the airport pad (3 s), fly a
loop over the city and shoot from the cabin; 900 hull points, assault rifles
hurt it, snipers barely, rockets a lot; fall out and you die, shoot it down and
everyone aboard dies; back on the pad five minutes later. The train now stops
at four halts, one per side. Urban Zone can be played Solo, Duos or Squads.

**v1.0 build 10 — URBAN ZONE.** A new category: one life on Urban, the circle
closes minute by minute from 2:00 to 12:00 (random every match), 10% health a
second outside it, drops land inside, the train still runs. Red is danger,
green is safe on the M map.

**v1.0 build 4 — FROM THE SCREENSHOTS.** Bus geometry fixed; the Colony's 86 m
rear wall and the terrace block opened; the stadium is green again (the old
Ship Harbour was built through it — gone, a Training Ground stands there) and
a storey taller; the M map works on every arena; the Bazaar court is a market;
every map redeploys in a flat 5 s; **Bot Mode removed completely**.

**v1.0 build 3 — HD.** Quality tiers with an AUTO scaler: ULTRA renders at
native resolution with 4K shadows and climbs/drops with your machine; pin a
tier from the pause panel (QUALITY) if you prefer.

**v1.0 build 2 — THE ARSENAL.** K drops your gun, L drops your sight (a pickup
appears for others); big-map ROCKET ladder on N (5, 7, 10 kills without dying);
shooting down a drone is a kill and gives you one; frags kill within 20 m and
halve health to 50 m; C4 from crates levels everyone under a roof; a
Flamethrower found indoors burns its target and opens a 20 m fire zone. See
CHANGELOG.

**v1.0 — THE FIFTEEN.** Rahul's fifteen-item list, shipped: EMP Charge (fries
every enemy mine), Ballistic Shield (260 hp, a sniper round breaks it), the
hidden Strike Remote (hold Z, helicopter, everyone hostile dies), mine-kill KPI,
5 s respawn, small-map mine ration, FFA map/visor/reconnect-timer fixes; Urban
grown to 240 x 240 with four ring districts and four control towers plus a new
colour pass; Killhouse rebuilt around THE DECK; every small map enlarged for 15
players; Airfield and Riverside given landmarks; Rural removed. See CHANGELOG.

**Bot Mode was removed in v1.0 build 4 at Rahul's request, and is not to be
reintroduced.** There are no bots in this game: no Overrun, no Strike Team, no
Blacksite, no seat backfill. `server/lib/bots.js` is a headless geometry harness
the gates and the server's line-of-sight checks read, nothing more.

A Counter-Strike-inspired shooter you run yourself. No accounts, no downloads for your friends — you share a 5-letter room code, they open a link.

**Map:** "Sector 7" industrial district — enterable warehouse, 3-floor apartment with rooftop sniper nest, office with a **roof fire-escape**, garage, watchtower, container yards, a **sunken tunnel**, a **construction site** with crane and open sniper decks, the huge **Depot B** warehouse with roof access, **row houses** — all three roofs climbable, each with a **floor-2 balcony** — and a west **rail yard bunker**.

**Modes:** Free For All (up to 10), 3v3, 5v5 — automatic team balancing, team colors, friendly fire off, first team to the kill target wins.

**Weapons:** AK-47, M4A1, bolt-action sniper (with scope), Uzi, pump shotgun, pistol, rocket launcher, knife + frag / smoke / flash grenades. **Frags can be cooked** — hold G, release to throw with the remaining fuse; hold too long and it goes off in your hands. Point-blank explosions are a guaranteed kill through any armor. Five **exclusive weapons** (SCAR-H, MK14 EBR, P90, M249, AWM) exist only as loot — pick one up and it lives in slot 9.

**Dynamic loot:** every match rolls fresh loot across ~47 points (streets, interiors, rooftops) by rarity — common / rare / legendary rings under each item. Bandages, health packs, med kits, energy drinks, painkillers, ammo caches, L1/L2/L3 vests, **8 attachments** (red dot, 2x, 4x, extended mag, quickdraw mag, suppressor, flash hider, compensator — auto-equipped, stats update instantly), and the exclusive weapons. One L3 vest and at least one legendary weapon are guaranteed per match. **Airdrops** arrive every ~2.5 minutes: a crate falls from the sky with a smoke column, gold light beacon, and minimap blip — inside: a legendary weapon, L3 vest, med kit, and a strong attachment.

**HUD:** every player's equipped weapon is rendered in third person on their avatar and swaps instantly on pickup or switch — all 13 weapons have first-person and third-person models. Rotating minimap with airdrop beacons and enemy detection (suppressors shrink your ping window), floating damage numbers, dynamic spread crosshair, kill-streak and multikill announcements, assist credit, live TAB scoreboard (K / D / A / damage / streak / ping), enemy health bars, kill feed, grenade cook bar, equipped-attachment tags.

**V4.3 gameplay:** prone (X) with a true low profile replicated to every client; AP mines (V, start with 5, server-authoritative — instant kill on trigger, splash falloff, owner immune to trigger but not splash); molotovs (H, start with 3 — shatter on impact, 80 direct, burning area with damage ticks); sniper scope zoom on the mouse wheel with per-weapon configurable ranges; lobby ready-up with all-ready auto-countdown, lobby chat, kill-feed weapon chips, and a full match-summary table (K/D/A/DMG). Mines and molotovs also spawn as loot.

**V4.5 voice:** in-game voice chat for up to ~10 players over a WebRTC peer-to-peer mesh — JOIN VOICE in the lobby (asks for the mic once), then hold T to talk anywhere. Signaling rides the game socket; audio flows directly between players, so the server carries zero voice traffic. Uses echo cancellation + noise suppression; push-to-talk keeps idle bandwidth near zero. Known limit: STUN-only, so a small share of NAT combinations cannot connect peer-to-peer (those two players simply will not hear each other; everyone else is unaffected).

**V4.4 polish:** static geometry merged per material (~1,500 draw calls collapse to ~20 — the FPS headroom for the big map; instant rollback: set RENDER.mergeStatic to false); indoor echo that fades in under any roof; surface-aware footsteps (concrete / metal / wood); distant-traffic and rare-siren ambience; smooth crouch/prone transitions and a fall-over death animation on other players; prone hit-capsules now match the prone pose (real V4.3 hitbox bug, fixed); prone grants a 45 percent accuracy bonus; snapshot bandwidth cut roughly a third via coordinate rounding; damage-number textures pooled (48-entry LRU); return-to-lobby now fully resets assists/damage/streak/ready/mines and clears mines, airdrops, and countdowns.

**Netcode:** server-authoritative health, armor, loot, grants, assists, streaks, and spawn protection (2.5 s, ends when you attack); hit validation with fire-rate + position-history checks; 15 Hz snapshots with client interpolation.

**Audio:** every sound is synthesized in the browser (Web Audio) — zero audio files, including the airdrop plane and suppressed gunfire.

---

## Controls

| Key | Action |
|---|---|
| W A S D | Move |
| SHIFT (hold) | Sprint (forward only) · while SCOPED: hold breath — steadies the scope for ~4 s (v1.0) |
| K / L | Throw away the gun in your hands / the sight on it (v1.0) |
| N | Big maps: launch the earned ROCKET · arenas: call the earned NUKE (v1.0) |
| Z (hold 1.2 s) | Call the helicopter when you hold the Strike Remote (v1.0) |
| SPACE | Jump |
| C (hold) | Crouch |
| Q / E (hold) | Lean left / right |
| Mouse | Look · **Left click** fire · **Right click (hold)** aim / scope |
| 1–8 or mouse wheel | Switch weapon |
| R | Reload |
| G / T / F | Frag / Smoke / Flash grenade |
| TAB (hold) | Scoreboard |
| ESC | Pause (sensitivity, volume, shadows) |

---

## 1. Run it on your PC (5 minutes, one-time setup)

1. Install **Node.js** (LTS version) from https://nodejs.org — click Next through the installer.
2. Unzip this folder somewhere, e.g. `C:\urban-strike`.
3. Open the folder, click the address bar, type `cmd`, press Enter. A black window opens **in this folder**.
4. Type these two commands (the first one only needed once):

```
npm install
npm start
```

5. You should see `UrbanStrike server running on http://localhost:3000`.
6. Open **http://localhost:3000** in Chrome or Edge → CREATE ROOM.

> The game loads one library (three.js) from a CDN, so the playing device needs internet even on LAN.

## 2. Play with friends on the same WiFi

1. In that black window, type `ipconfig` and find your **IPv4 Address** (looks like `192.168.1.23`).
2. Friends on the same WiFi open `http://192.168.1.23:3000` and JOIN with your room code.
3. If it doesn't load, Windows Firewall is blocking Node — allow it when prompted, or temporarily allow "Node.js" in firewall settings.

## 3. Play over the internet — free (Render.com)

Friends anywhere in the world, no router setup:

1. Create a free account at https://github.com and click **New repository** → name it `urban-strike` → create.
2. On the repo page: **uploading an existing file** → drag ALL files/folders from this project **except `node_modules`** → Commit.
3. Create a free account at https://render.com → **New → Web Service** → connect that GitHub repo.
4. Settings: Runtime **Node**, Build command `npm install`, Start command `npm start`, Instance type **Free**. Click Create.
5. After ~2 minutes you get a URL like `https://urban-strike.onrender.com`. Share it — everyone plays there.

> Free tier note: the server sleeps after ~15 idle minutes; the first visit after that takes ~40 s to wake. Fine for evening sessions with friends.

---

## Tuning the game

All balance lives in **`public/js/shared-config.js`** — damage, fire rate, recoil, movement speed, grenade counts, respawn delay. Change a number, restart with `npm start`, done. The server reads the same file, so hits stay validated.

## Testing

With the server running in one window, open a second `cmd` in the folder and run `npm test` — it simulates two players (room → join → match → kills → respawn) and prints PASS/FAIL.

## Troubleshooting

- **"port 3000 in use"** → another copy is running; close old windows, or run `set PORT=3100 && npm start` and use :3100.
- **Low FPS on an old laptop** → ESC → untick *Dynamic shadows*.
- **Black screen** → the device has no internet (three.js CDN) or the browser is very old; use current Chrome/Edge/Firefox.
- **Can't aim / mouse not captured** → click the game once ("CLICK TO TAKE CONTROL"); browsers require a click before locking the mouse.
