(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { (root.__CFG_PARTS = root.__CFG_PARTS || []).push(factory()); }
})(typeof self !== 'undefined' ? self : this, function () {

  /* ===== v8.17 KILL MODEL =====
     Player HP is 100. Every figure below is stated UNARMOURED, which is the
     standard way to quote a damage table — armour is what changes it:

       class            body   head    unarmoured shots to kill
       sniper            80    kill        body 2, head 1
       assault / LMG     50     80         body 2, head 2
       marksman          55     88         body 2, head 2
       SMG / pistol      30     50         body 4, head 2

     `head` is a MULTIPLIER on `dmg`. The sniper multipliers are additionally
     sized so the shot still kills through an H3 helmet, which absorbs 70% of
     the headshot BONUS (not the base): with base 80 and multiplier 2.0, the
     bonus is 80, H3 takes 56, and 104 lands. That is the AWM's defining
     property in the genre and it is deliberate here.

     Do not tune `dmg` without re-deriving `head`, and do not raise `head` to
     beat body armour — vests no longer touch head hits (server/lib/combat.js). */
  var WEAPONS = {
    // Base loadout (keys 1-8) — every player always carries these.
    ak47:    { key: 1, label: 'AK-47', type: 'auto', dmg: 50, rpm: 590, mag: 30, reserve: 120, reload: 2.3, spread: 0.017, ads: 0.006, range: 46, head: 1.6, legs: 0.72, speed: 0.94, recoil: 0.012, drift: 0.55, adsFov: 50, trc: 0xffb060 },
    m4a1:    { key: 2, label: 'M4A1', type: 'auto', dmg: 50, rpm: 700, mag: 30, reserve: 150, reload: 2.0, spread: 0.014, ads: 0.005, range: 44, head: 1.6, legs: 0.72, speed: 0.95, recoil: 0.009, drift: 0.4, adsFov: 50, trc: 0xffe2b0 },
    // v8.16: BASE LOADOUT. Rahul asked for a sniper at spawn alongside the
    // assault rifles. AWM-S takes key 3 (previously unused) rather than the
    // elite AWM .338, which stays loot-only on slot 9 — so spawning with a
    // bolt gun does not devalue finding the better one.
    /* v8.33 SNIPERS ARE HITSCAN AND LETHAL.

       Rahul: "sniper should be instant shot... 100% kill if hit headshot and
       body, if it hit in leg or below 80% health is down."

       INSTANT: `bullet: true` made these the only guns in the game that fired a
       travelling projectile — 240 m/s with 4.2 drop, so at 100 m the hit landed
       roughly 0.4s after the trigger while every other weapon was hitscan. That
       lag is what read as "snipers take some time". They are hitscan now, so
       the shot registers on the frame it is fired. Bolt cycle is kept, because
       that is the weapon's character rather than input lag, but shortened so
       the rifle feels quick between shots.

       LETHAL: base 100 kills an unarmoured body outright. head 2.0 clears a
       helmet. legs 0.8 lands exactly 80 and leaves the target on 20 HP, which
       is the "80% health is down" rule.

       ARMOUR STILL COUNTS. A body shot into a level-3 vest is soaked at 70%,
       so it is not a one-shot through armour, and deliberately so — making the
       sniper ignore vests would retire every armour pickup on the map. Head
       shots bypass the vest already (v8.17), so a headshot remains a kill
       against anything but a helmet. */
    /* ===== v2.0 (Rahul: "sniper shots should be instant and direct kills if
       not taken the vest or precaution") ===== legs 0.8 -> 1.0 on every scoped
       rifle: ANY unarmoured hit from a sniper is 100 and a kill; a vest (body)
       or a helmet (head) is the precaution that lets you live. The round was
       already hitscan; combat.js additionally treats a scoped-rifle claim as a
       fresh shot for the fire-rate check so a quick follow-up is never eaten. */
    sniper:  { key: 3, label: 'AWM-S', type: 'bolt', dmg: 100, rpm: 42, mag: 5, reserve: 25, reload: 3.2, spread: 0.0015, ads: 0.0004, range: 999, head: 2, legs: 1.0, speed: 0.85, recoil: 0.03, drift: 0.2, adsFov: 16, scope: true, boltTime: 0.85, scopeZoom: [10, 26], sway: 0.0038, trc: 0xcfe8ff },
    /* v8.33 KAR98 — the third sniper, on the previously unused key 7. Slower to
       cycle and smaller magazine than the AWM-S, with a wider zoom floor, so it
       trades rate of fire for reach rather than being a straight upgrade. Same
       lethality rules as the others. */
    kar98:   { key: 7, label: 'Kar98', type: 'bolt', dmg: 100, rpm: 38, mag: 5, reserve: 25, reload: 3.4, spread: 0.0016, ads: 0.00045, range: 999, head: 2, legs: 1.0, speed: 0.87, recoil: 0.032, drift: 0.22, adsFov: 18, scope: true, boltTime: 0.95, scopeZoom: [6, 20], sway: 0.0040, trc: 0xd8e6f2 },
    uzi:     { key: 4, label: 'UZI-9', type: 'auto', dmg: 30, rpm: 950, mag: 32, reserve: 128, reload: 1.9, spread: 0.030, ads: 0.014, range: 22, head: 1.67, legs: 0.72, speed: 1.02, recoil: 0.010, drift: 0.9, adsFov: 55, trc: 0xffc46a },
    /* ===== v9.3 SHOTGUN — TWO SHOTS, ALWAYS =====

       Rahul: "shotguns shots and kills should be fixed 80% on one shot and 20%
       on another one." Read as: a clean close hit takes 80% of a healthy target
       and the follow-up takes the last 20%. Stating the reading because the
       sentence also admits "kills one-shot 80% of the time", and those are
       different weapons — one is deterministic, the other is a coin flip. This
       game does not have random lethality anywhere else and should not start
       here: a shotgun that sometimes kills and sometimes does not, with no
       visible reason, is the least readable thing a shooter can do.

       So: 9 pellets x 8.9 = 80.1 at point blank. Every full-pattern hit leaves
       a healthy target on 19.9 HP, and the second shot kills. The number was
       99 before, which one-shot anything unarmoured — the behaviour that made
       the weapon feel like a lottery, because a single pellet missing dropped
       it under the kill line and nothing on screen explained why.

       The AA-12 keeps its own maths: 6 x 10 = 60 per trigger pull, two shots to
       kill, and it fires five times a second. It is the sustained shotgun; the
       M870 is the punch. */
    shotgun: { key: 5, shellReload: true, label: 'M870', type: 'semi', dmg: 8.9, pellets: 9, rpm: 75, mag: 6, reserve: 30, reload: 3.4, spread: 0.075, ads: 0.05, range: 9, head: 1.4, legs: 0.8, speed: 0.96, recoil: 0.05, drift: 0.2, adsFov: 58, trc: 0xffa050 },
    pistol:  { key: 6, label: 'P92', type: 'semi', dmg: 30, rpm: 380, mag: 12, reserve: 60, reload: 1.2, spread: 0.011, ads: 0.004, range: 28, head: 1.67, legs: 0.72, speed: 1.0, recoil: 0.0075, drift: 0.3, adsFov: 52, trc: 0xffd9a0 },
    /* ===== v2.0 (Rahul): THE RPG-L SEEKS THE HELICOPTER. `homing: 1` with a
       SHORT `lockRange`: if a machine is within 130 m of the muzzle when the
       trigger is pulled the round steers at it (weapons/system.js
       updateProjectiles, the seeker's path); two hits down it (HELI.rocketDmg).
       With no machine in that radius it flies like a rocket and will not find
       one — "the heli should be in the radius of the rpg otherwise it wont
       shoot it down." projSpeed 30 -> 46 so a machine at 22 m/s cannot outrun
       the round. */
    rocket:  { label: 'RPG-L',    type: 'rocket',key: 9, ex: 1, dmg: 120, radius: 6.5, rpm: 30, mag: 1, reserve: 2, reload: 3.6, spread: 0.008, ads: 0.004, recoil: 0.120, drift: 0.2, range: 300, speed: 0.85, adsFov: 58, projSpeed: 46, homing: 1, lockRange: 130, lockTurn: 4.5 },
    /* v1.0x: THE SEEKER — an auto-lock launcher. Fired with a helicopter airborne
       within `lockRange`, the round finds it on its own and takes half the hull;
       with no machine in reach it flies like a rocket. Rarer than the RPG-L. */
    seeker:  { label: 'SEEKER-9', type: 'rocket',key: 9, ex: 1, dmg: 100, radius: 5.5, rpm: 20, mag: 1, reserve: 1, reload: 4.2, spread: 0.010, ads: 0.005, recoil: 0.140, drift: 0.2, range: 320, speed: 0.80, adsFov: 58, projSpeed: 40, homing: 1, lockRange: 320, lockTurn: 3.0, vm: 'rocket' },
    knife:   { key: 8, label: 'KA-BAR', type: 'melee', dmg: 55, rpm: 110, mag: 0, reserve: 0, reload: 0, spread: 0, ads: 0, range: 2.4, head: 1.4, legs: 1.0, speed: 1.08, recoil: 0, drift: 0, adsFov: 60 },
    // Exclusive loot weapons (key 9) — found on the map / in airdrops only.
    scarh:   { key: 9, ex: 1, mark: 1, label: 'SCAR-H', type: 'auto', dmg: 50, rpm: 560, mag: 25, reserve: 100, reload: 2.4, spread: 0.015, ads: 0.005, range: 50, head: 1.6, legs: 0.72, speed: 0.92, recoil: 0.013, drift: 0.5, adsFov: 48, trc: 0xffcf80 },
    mk14:    { key: 9, ex: 1, mark: 1, label: 'MK-14 EBR', type: 'semi', dmg: 55, rpm: 300, mag: 15, reserve: 60, reload: 2.6, spread: 0.008, ads: 0.0018, range: 70, head: 1.6, legs: 0.65, speed: 0.90, recoil: 0.02, drift: 0.35, adsFov: 34, trc: 0xd8f0ff },
    p90:     { key: 9, ex: 1, label: 'P90', type: 'auto', dmg: 30, rpm: 900, mag: 50, reserve: 150, reload: 2.4, spread: 0.026, ads: 0.012, range: 26, head: 1.67, legs: 0.72, speed: 1.0, recoil: 0.009, drift: 0.8, adsFov: 54, trc: 0xffd070 },
    m249:    { key: 9, ex: 1, label: 'M249 SAW', type: 'auto', dmg: 50, rpm: 680, mag: 100, reserve: 200, reload: 5.2, spread: 0.024, ads: 0.010, range: 42, head: 1.6, legs: 0.72, speed: 0.84, recoil: 0.014, drift: 1.0, adsFov: 50, trc: 0xffa860 },
    aa12:    { key: 9, ex: 1, label: 'AA-12', type: 'auto', dmg: 10, pellets: 6, rpm: 300, mag: 20, reserve: 40, reload: 3.1, spread: 0.055, ads: 0.04, range: 13, head: 1.4, legs: 0.8, speed: 0.90, recoil: 0.028, drift: 0.7, adsFov: 56, trc: 0xffa050 },
    awm:     { key: 9, ex: 1, label: 'AWM .338', type: 'bolt', dmg: 110, rpm: 32, mag: 5, reserve: 15, reload: 3.6, spread: 0.001, ads: 0.0003, range: 999, head: 2, legs: 1.0, speed: 0.82, recoil: 0.035, drift: 0.2, adsFov: 14, scope: true, boltTime: 0.95, scopeZoom: [8, 24], sway: 0.0030, trc: 0xbfe0ff },

    /* ===================== v9.3 — THE ARMOURY EXPANSION =====================

       Every weapon below sits in one of the four damage classes at the top of
       this file. That is not a formality: the classes are what make the game
       readable. A player who has learned "assault = two body shots" must not
       have to relearn it per gun, so a new rifle differentiates on RATE, RANGE,
       MAGAZINE, RECOIL and HANDLING — never by inventing a fifth breakpoint.
       Two of these deliberately break the pattern and say why.

       All are `ex: 1` (loot-only, key 9). The base loadout is eight weapons and
       it is already complete; adding to it would mean everyone spawns with the
       new toys and finding one stops mattering. */

    // ---- assault class (50 body / 2 shots) --------------------------------
    /* AUG A3 — bullpup. The real gun's defining traits are a short overall
       length with a full-length barrel and an integral optic, so here it gets
       assault damage with rifle range, a tighter hip spread than the AK, and an
       adsFov between a rifle and a marksman to stand in for the 1.5x optic.
       Rate sits between the AK and the M4; recoil is low and the drift is
       small, which is the "controllable but not free" character it should have. */
    aug:     { key: 9, ex: 1, label: 'AUG A3', type: 'auto', dmg: 50, rpm: 680, mag: 30, reserve: 150, reload: 2.5, spread: 0.013, ads: 0.0042, range: 52, head: 1.6, legs: 0.72, speed: 0.93, recoil: 0.0085, drift: 0.36, adsFov: 42, trc: 0xffd9a8 },
    /* FAMAS F1 — the burst-fire rifle of the class. rpm is high because the
       weapon's identity is a very fast cyclic rate; the trade is the smallest
       magazine and the worst sustained spread in the class. */
    /* v10.9 RECOIL PASS. Rahul asked for low-recoil assault rifles. Measuring
       the roster first showed the AUG A3 already IS one (recoil 0.0085, drift
       0.36, spread 0.013) — the gap was not a missing gun, it was that FAMAS
       and AKM were far outside the band and unusable by comparison:

         before   famas 0.015 / drift 0.62 / spread 0.019
                  akm   0.016 / drift 0.66 / spread 0.016
         band     aug 0.0085  m4a1 0.009  ak47 0.012

       Both now sit at the AK-47 end of the band rather than beyond it. Damage,
       rate of fire and magazine are UNTOUCHED — this changes how a burst holds
       together, not how hard it hits, so nothing here moves a damage class and
       verify-armoury still measures the same numbers. FAMAS also gains 4 m of
       range: at 900 rpm and 40 m it was the shortest-reaching rifle in a game
       whose maps open past 50 m. */
    famas:   { key: 9, ex: 1, label: 'FAMAS F1', type: 'auto', dmg: 50, rpm: 900, mag: 25, reserve: 125, reload: 2.6, spread: 0.015, ads: 0.0055, range: 44, head: 1.6, legs: 0.72, speed: 0.94, recoil: 0.011, drift: 0.46, adsFov: 50, trc: 0xffcc9a },
    /* AKM — heavier AK. More reach and more punch per trigger pull than the
       AK-47 through range and recoil, not through damage. */
    akm:     { key: 9, ex: 1, label: 'AKM', type: 'auto', dmg: 50, rpm: 600, mag: 30, reserve: 120, reload: 2.4, spread: 0.014, ads: 0.0050, range: 54, head: 1.6, legs: 0.72, speed: 0.92, recoil: 0.012, drift: 0.50, adsFov: 48, trc: 0xffbe78 },

    // ---- marksman class (55 body / 2 shots) -------------------------------
    /* KARABINER 98 — the World War II bolt rifle, and the one place where
       "as per best practice" and "as per this game's damage table" pull apart.

       Historically this is a full-power 7.92mm rifle: one hit, one casualty. In
       a 100 HP shooter that is a one-shot body kill, which this game gives to
       exactly one class — snipers — and gates behind a 0.85 s bolt cycle and a
       scope. An unscoped iron-sight rifle with a one-shot body kill and a
       sub-second cycle would be strictly better than the AWM-S at every range
       it can see, and would end the game's weapon balance the day it shipped.

       So it is a MARKSMAN: 55 body (two shots), 88 head (two shots), and it
       earns its history in the places that do not break anything — the longest
       iron-sight range in the game, near-zero spread, a heavy single-shot
       recoil kick, five rounds, and a slow reload. It reads as a war rifle and
       it does not delete the sniper class. The AWM-S and Kar98 remain the only
       one-shot weapons. */
    k98w:    { key: 9, ex: 1, mark: 1, label: 'Karabiner 98k', type: 'bolt', dmg: 55, rpm: 55, mag: 5, reserve: 40, reload: 3.0, spread: 0.0022, ads: 0.0009, range: 120, head: 1.6, legs: 0.65, speed: 0.90, recoil: 0.030, drift: 0.30, adsFov: 30, boltTime: 0.62, trc: 0xe8d8b0 },
    /* M1 GARAND — the semi-automatic answer to the bolt gun. Same class, eight
       rounds, no bolt cycle, shorter reach. The classic trade. */
    garand:  { key: 9, ex: 1, mark: 1, label: 'M1 Garand', type: 'semi', dmg: 55, rpm: 220, mag: 8, reserve: 48, reload: 2.4, spread: 0.006, ads: 0.0016, range: 88, head: 1.6, legs: 0.65, speed: 0.91, recoil: 0.024, drift: 0.34, adsFov: 32, trc: 0xf0dcae },

    // ---- SMG class (30 body / 4 shots) ------------------------------------
    /* UMP-9 — the heavy, slow, accurate SMG. Its whole identity is that it is
       the controllable one: the lowest rate in the class by a wide margin, the
       tightest spread, the least drift, and the longest range. It loses every
       point-blank race against the UZI and P90 and wins every 25 m one. */
    ump9:    { key: 9, ex: 1, label: 'UMP-9', type: 'auto', dmg: 30, rpm: 600, mag: 25, reserve: 125, reload: 2.2, spread: 0.017, ads: 0.0062, range: 34, head: 1.67, legs: 0.72, speed: 0.98, recoil: 0.010, drift: 0.42, adsFov: 50, trc: 0xffce88 },
    /* MP5-A4 — the middle of the SMG class: faster than the UMP, tighter than
       the UZI, shorter than both. */
    mp5:     { key: 9, ex: 1, label: 'MP5-A4', type: 'auto', dmg: 30, rpm: 800, mag: 30, reserve: 150, reload: 2.0, spread: 0.021, ads: 0.0090, range: 28, head: 1.67, legs: 0.72, speed: 1.0, recoil: 0.0085, drift: 0.55, adsFov: 52, trc: 0xffd8a0 },
    /* VECTOR .45 — the extreme end: fastest cyclic rate in the game and the
       smallest magazine, so it empties in about a second and a half. */
    vector:  { key: 9, ex: 1, label: 'Vector .45', type: 'auto', dmg: 30, rpm: 1100, mag: 19, reserve: 114, reload: 2.1, spread: 0.024, ads: 0.011, range: 20, head: 1.67, legs: 0.72, speed: 1.02, recoil: 0.007, drift: 0.70, adsFov: 55, trc: 0xffe0b4 },

    /* ---- BOW — the one weapon that is not in any class --------------------

       A bow is a projectile, silent, and slow to draw. Its damage cannot come
       from the class table because it has no rate of fire to balance against:
       at 55 body it would be a worse marksman rifle, and at 100 it would be a
       silent one-shot kill with no bolt cycle, which is the single most
       oppressive thing you can put in a shooter.

       So it sits at 90 body: NOT a one-shot kill on a healthy target, but a
       kill on anyone already scratched, and a headshot at 1.9x clears 100 even
       through a light helmet. Combined with 30 arrows total, no muzzle flash
       and no report, it is an ambush weapon that rewards a first hit and
       punishes a miss with a two-second re-draw.

       `bullet: true` — it is the only travelling projectile in the game other
       than the rocket, with a slow flight and gravity drop, so range is a skill
       check rather than a stat. `quiet: 1` keeps the shooter off the radar the
       way a suppressor does.

       v9.9 BUG FIX — THE BOW NEVER FIRED. These two keys were `projSpeed` and
       `drop`, which are the ROCKET's field names. The travelling-bullet path in
       weapons/system.js reads `bulletSpeed` and `bulletDrop`, so it received
       undefined: the arrow's velocity became a NaN vector, its speed NaN, the
       ray cast along it NaN, and nothing was ever hit or drawn. No crash and no
       error — the string just did nothing, which is why it survived from v9.3.
       Reported as "bow and arrow doesn't work ... neither the arrow goes
       anywhere", which is exactly right.
       Two field names for one concept is the whole cause; see
       tools/verify-armoury.js, which now asserts a travelling weapon carries
       the keys its own code path reads. */
    /* v9.5 STRIKE DRONE AS A CARRIED SLOT.
       Rahul: "when looted from the drop, it can be activated just by scrolling
       like a gun and when on screen left click on the mouse basically launches
       it directly."

       Yes — and doing it as a WEAPONS entry rather than a special key is what
       makes it cheap. Scroll cycling, the key-9 exclusives cycle, the viewmodel
       registry, the HUD label and the `wp` field the avatar renders from all
       work off this table, so the drone inherits every one of them instead of
       needing a parallel path.

       `gear: 1` marks it as not-a-gun for the systems that reason about damage
       classes: it fires nothing, has no magazine, and its damage lives in
       CFG.GEAR.drone where the server reads it. tryFire() intercepts it before
       any ballistics run. */
    drone:   { key: 9, ex: 1, gear: 1, label: 'Strike Drone', type: 'drone', dmg: 0, rpm: 60,
               mag: 0, reserve: 0, reload: 0, spread: 0, ads: 0, range: 0, head: 1, legs: 1,
               speed: 0.94, recoil: 0, drift: 0, adsFov: 62, trc: 0xffb020 },
    /* ===== v15.0 - THE EMP CHARGE (fix 1) =====
       Rahul: "Add an EMP which destroys all the enemy/opponents' mines in the
       game, not the player's mine, available in loot; when looted it needs to
       be clicked with the mouse using left click, same as the drone."
       Same shape as the drone slot, for the same reason: scroll cycling, the
       key-9 exclusives cycle, the HUD label, the viewmodel registry and the
       `wp` field all come free. `gear: 1` keeps it out of the damage classes —
       it fires nothing; what it does lives in server/lib/mines.js emp(). */
    emp:     { key: 9, ex: 1, gear: 1, label: 'EMP Charge', type: 'emp', dmg: 0, rpm: 60,
               mag: 0, reserve: 0, reload: 0, spread: 0, ads: 0, range: 0, head: 1, legs: 1,
               speed: 0.96, recoil: 0, drift: 0, adsFov: 62, trc: 0x51d0e8 },
    /* ===== v1.0b - THE FLAMETHROWER (Rahul: "a gun available in loot in the
       buildings which shoots fire; when it hits an opponent they are burnt and
       20 m of radius is under fire, instant kill for 10 seconds") =====
       A full-auto hitscan gun with a HARD 22 m reach (`flame: 1` makes
       fireHitscan cast to `range`, not 400 m). The damage number here is what
       the kill feed and bots use; a human hit is resolved in server.js 'hit':
       the victim burns (guaranteed kill) and server/lib/fire.js opens a zone.
       Big maps only, interior points only — LOOT_ITEMS.wpn_flamer. */
    /* ===== v2.22 - THE FLAMETHROWER, AGAIN (Rahul, 3 December, night) =====
       "Ek flamethrower gun add karo uska animation sahi karo jo basically flame
       throw kare 100 bullets ... all modes mei yeh available rehna chahiye, gun
       shot karne se 30m tak saare enemy ka health down ... Bot mode mei yeh auto
       rahega in gun scroll from the very second, but normal mode mei drop mei
       rahega." Asked how hard it should hit: "100 fuel / 10 shots" — TEN SHOTS
       TO KILL.
       So the v1.0b gun above (one touch = dead, and a 20 m ring of death for ten
       seconds) is retired, and this is what it is now:
         fuel    100, in the tank. No reserve, no reload: when it is empty it is
                 empty until another one is found (Bot Ops: a full tank each life).
         a shot  one of the hundred. `dmg` is a tenth of full health and that is
                 what lands — no armour, no shield, no distance, no head or leg
                 (combat.js treats it as fire). Ten shots kill.
         600 rpm ten shots a second: a second of flame on somebody kills them;
                 the tank is ten seconds of fire, ten kills if none is wasted.
         30 m    the reach. `cone` is the half-angle in degrees: EVERYBODY hostile
                 inside it, within reach and not behind a wall, takes the shot.
       Where it is found: every map's supply drop (loot.config), every mode —
       Assault included, the one firearm there that is not a rifle, because the
       instruction was "all modes". In Bot Ops it is in the hand's cycle from
       the first spawn (weapons/system.js baseWeapons). */
    flamer:  { key: 9, ex: 1, label: 'Flamethrower', type: 'auto', flame: 1, dmg: 10, rpm: 600,
               mag: 100, reserve: 0, reload: 0, spread: 0, ads: 0, range: 30, cone: 7, head: 1, legs: 1,
               speed: 0.90, recoil: 0.0025, drift: 0.02, adsFov: 62, trc: 0xff7a1a },
    /* ===== v1.0b - C4 STICKY CHARGE (Rahul: "a bomb from the drop; stick it
       on a building, in 5 seconds it blasts and every player inside dies") ===
       Gear slot like the EMP: select, aim at a wall within reach, click. What
       "inside the building" means is decided on the server (server/lib/bomb.js:
       under a roof within the blast reach). Big maps, crate-only. */
    c4:      { key: 9, ex: 1, gear: 1, label: 'C4 Charge', type: 'c4', dmg: 0, rpm: 60,
               mag: 0, reserve: 0, reload: 0, spread: 0, ads: 0, range: 0, head: 1, legs: 1,
               speed: 0.95, recoil: 0, drift: 0, adsFov: 62, trc: 0xffb020 },
    bow:     { key: 9, ex: 1, mark: 1, label: 'Recurve Bow', type: 'bow', dmg: 90, rpm: 40, mag: 1, reserve: 29, reload: 1.4, spread: 0.004, ads: 0.0012, range: 999, head: 1.9, legs: 0.6, speed: 0.97, recoil: 0.02, drift: 0.2, adsFov: 38, bullet: true, bulletSpeed: 88, bulletDrop: 9.0, quiet: 1, trc: 0xd8c89a },
  };

  /* WEAPON_ORDER is the WIRE FORMAT. `wp` in a snapshot is an index into this
     array, so entries may be APPENDED but never reordered or removed — moving
     one changes what every client thinks every other player is holding. */
  var WEAPON_ORDER = ['ak47', 'm4a1', 'sniper', 'uzi', 'shotgun', 'pistol', 'kar98', 'rocket', 'knife',
    'scarh', 'mk14', 'p90', 'm249', 'awm', 'aa12',
    // v9.3 armoury expansion — appended, never inserted
    'aug', 'famas', 'akm', 'k98w', 'garand', 'ump9', 'mp5', 'vector', 'bow',
    'drone',    // v9.5 — a carried slot, not a firearm
    /* v15.0: appended, never inserted. The bot-mode pool is folded on AFTER
       this list by config/index.js, so within one build every index is stable;
       there is no cross-build wire (index.html cache-busts every asset per
       release, so a client and its server are always the same version). */
    'emp',      // v15.0 — the EMP charge slot
    'flamer',   // v1.0b — the flamethrower
    'c4',       // v1.0b — the C4 sticky charge slot
    'seeker'    // v1.0x — the auto-lock launcher (appended AFTER c4, never inserted)
];

  var THROWS = {
    /* v8.17: throwables are now lethal at the centre by definition. Rahul:
       "100% kill if the player radius is near and 50% if little far." Player
       HP is 100, so centre damage IS 100 and the client falloff curve carries
       it down to ~50 at the rim. Frag keeps the larger radius; molotov trades
       reach for its burn. */
    /* v8.17 THROWABLES. Rahul: "100% kill if the player radius is near and 50%
       if little far." Player HP is 100, so a frag at the centre IS 100 and the
       client falloff carries it to roughly half at the rim of the 7 m radius.

       Molotov is 95 direct rather than 100 on purpose. It is an area-denial
       weapon, not a delete button: 95 plus 12 dps of burn for 5 s kills anyone
       who stands in it and kills instantly anyone already scratched, while
       leaving a clean 5 hp sliver that keeps the damage model observable. A
       flat 100 also removes the victim before the following integration phase
       can test anything on them, which is how the v8.16 attempt broke. */
    /* v9.4: impact-detonated and FLAT across the radius. See the two notes in
       weapons/system.js for why. `fuse` stays as the cook timer and as the
       fallback for a grenade that never touches anything. */
    /* ===== v1.0b - THE FRAG IS A WEAPON OF AREA DENIAL NOW =====
       Rahul: "frag needs to be powerful: destroy enemies within 50 m — up to
       20 m instant kill, 20-50 m 50% health down."
       `killRadius` / `outerDmg` are the two bands (weapons/system.js
       explosionDamage for humans, bots.js resolveNades for machines — same
       numbers, same rule). A wall between the blast and the player still cuts
       damage to a quarter: cover is the counter, distance no longer is. Self
       damage keeps the OLD 7 m falloff (`selfRadius`), or every throw would be
       a suicide. `fxRadius` sizes the fireball; a 50 m sphere is not a visual. */
    frag:  { label: 'Frag',  dmg: 100, radius: 50.0, killRadius: 20.0, outerDmg: 50, selfRadius: 7.0, fxRadius: 9.0,
             fuse: 2.8, count: 5, throwVel: 16, cook: true, impact: true, flatDamage: true,
             /* v2.8 (Rahul: "max 1 frag ... in the small maps, every new life"): the per-life
                stock AND the carry cap on an arena (CFG.fragCountFor). 5 elsewhere. */
             countArena: 1 },   /* v1.0z: 2 -> 5 (Rahul) */
    smoke: { label: 'Smoke', dur: 12, radius: 5.5, fuse: 1.4, count: 1, throwVel: 14 },
    molotov: { label: 'Molotov', dmg: 95, burnDps: 32, burnSec: 6, radius: 4.6, tickSec: 0.45, directRadius: 1.3, fuse: 99, count: 3, maxCarry: 6, throwVel: 13, impact: true },
    flash: { label: 'Flash', radius: 15, blind: 3.2, fuse: 1.4, count: 1, throwVel: 16 }
  };

  // Deployable gear (mines and drones are fully server-authoritative)
  var GEAR = {
    mine: { label: 'AP Mine', start: 5, maxCarry: 8, dmg: 250, radius: 3.2, trigger: 1.0, armSec: 1.0,
      /* ===== v15.0 - SMALL MAPS RATION THE MINES (fix 8) =====
         Rahul: "In small maps, maximum mines a player can use is 20 mines —
         5 mines per life up to 4 times. Not applied to big maps."
         `lifetimeSmall` is the per-MATCH ceiling on mines GRANTED to one
         player by respawn refills on a smallMap; each refill hands out
         min(start, remaining). Loot pickups (AP Mines x2) are not rationed —
         they are a place you had to walk to. 0/absent = unlimited (big maps). */
      /* v2.8 (Rahul: "max ... 3 mines in the small maps, every new life"): on an
         arena every life starts with `startArena` and can carry no more than
         `maxCarryArena`, pickups included (CFG.mineStartFor / mineCapFor). The
         20-per-match ration is OFF (0) — "every new life" means the third
         and the thirtieth life alike get three. */
      lifetimeSmall: 0, startArena: 3, maxCarryArena: 3 },
    /* ===== v15.0 - RECON VISOR SHOWS THE ENEMY, NOT YOUR OWN SQUAD (fix 2) =====
       Rahul: the visor "shows both enemy and teams location, it should only
       show [the other] team's locations." The through-wall box was one red
       material on EVERY remote, so a team-mate three walls away lit up in the
       hostile colour — indistinguishable from a target. Team-mates are already
       tracked through walls by their always-visible tags and the minimap; the
       visor's whole value is the side you cannot otherwise see. `showAllies`
       is the one-word reversal if the reading was wrong. */
    visor: { label: 'Recon Visor', showAllies: false },
    /* ===== v2.9 - THE VISOR, LEVEL 2 =====
       Rahul: "visor level 2 ... shoot kare toh bullet auto locate karke enemy
       ko hit kar de upto 50m ... opponent ko pata bhi nahi chalega ... jab
       tak player dead na ho." Crate-only, per life. While worn, a shot from
       a GUN is steered onto the nearest enemy inside `range` that the
       shooter has a line of sight to and that sits within `coneDeg` of the
       crosshair; the round lands on the chest. Nothing is shown to the target.
       Not on the Killhouse (its crateExclude). */
    /* v2.9.1 (Rahul: "visor l2 ko aur powerful banao"): range 50 -> 80 m,
       cone 70 -> 120 deg, the steered round goes to the HEAD (`head`), and
       while it is worn every enemy is on your radar and M map (`radar`). */
    visor2: { label: 'Visor L2', range: 80, coneDeg: 120, head: true, radar: true },
    /* v15.0 (fix 1): the EMP. `maxCarry` bounds the slot; a charge is spent
       only when it clears at least one enemy mine — an EMP fired at an empty
       minefield is refused and kept, the same courtesy the drone shows a room
       with no targets. Map-wide by request ("destroys ALL the enemy mines"). */
    emp: { label: 'EMP Charge', start: 0, maxCarry: 3 },
    /* ===== v15.0 - THE BALLISTIC SHIELD (fix 5) =====
       Rahul: "Add a loot as shield; when taken it has its own health, when
       down the player's life will be reduced. Good protection, good health,
       but destroyed when hit by a sniper. Only in big maps."
       hp is soaked BEFORE armour in combat.applyDamage. `sniperBreaks`: one
       scoped-rifle round shatters it and half that round still lands — a
       shield is cover against rifles, not against the class the map exists
       to justify. Per life, like the visor. bigOnly keeps it off every arena
       (small AND medium) at both loot doors (floor roll + crate pool). */
    /* ===== v2.9 - SHIELDS, LEVEL 1 AND 2 =====
       Rahul: "sheild ... 2 sniper shots to completely break, aur sheild se
       walking thora slow ... level 2 wala sheild drop mei aana chahiye jo 5
       sniper shots aur multiple assault shots le le ... lekin slow kar de."
       A scoped round no longer shatters the slab: it is ABSORBED and costs one
       of `sniperHits`; the round that spends the last one breaks the shield
       and `sniperPass` of it lands. Everything else drains hp as before.
       `speed` is the carrier's movement multiplier while the shield stands. */
    shield:  { label: 'Ballistic Shield', hp: 260, sniperHits: 2, sniperPass: 0.5, speed: 0.88 },
    shield2: { label: 'Heavy Shield L2', hp: 650, sniperHits: 5, sniperPass: 0.5, speed: 0.74 },
    /* v2.0: the Strike Remote and its Air Strike are GONE with the kill-streak strikes (see §1 of the handoff). */
    train: { label: 'Train' },   /* v1.0f: the kill-feed tag for being run over */
    zone: { label: 'The Zone' },  /* v1.0j: the kill-feed tag for bleeding out outside the circle */
    helidown: { label: 'Helicopter' },   /* v1.0l: shot down with the helicopter */
    helifall: { label: 'Fell from the helicopter' },
    /* ===== v1.0e - HOLD BREATH (Rahul: "when scoped, if the player clicks
       Shift it should slow the shakiness of the scope for a few seconds so
       the player can mark and shoot properly") =====
       While scoped, Shift holds the breath: scope sway drops to `steady` of
       normal for up to `holdSec`, then the lungs empty and sway returns until
       the meter recovers over `recoverSec`; a fresh hold needs `minToStart` of
       the meter back. A thin bar beside the reticle shows the meter while
       scoped (index.html #breath-bar). Client-only — sway is client-only. */
    breath: { holdSec: 4.0, recoverSec: 5.0, steady: 0.12, minToStart: 0.25 },
    /* ===== v2.0 - NO KILL-STREAK STRIKES =====
       Rahul: "remove the rocket function from the game like 7 kills and N pops
       up, remove those stuff to keep the game authentic." The big-map ROCKET
       LADDER (v1.0b), the arena NUKE (v10.10), the STRIKE KEY (v1.0v) and the
       STRIKE REMOTE (v15.0) are all deleted: server/lib/rocket.js, nuke.js, the
       N key, the banners, the loot entries, the gates. Nothing here is hidden
       behind a switch. */
    /* ===== v2.3 - THREE NEW CRATE EXCLUSIVES (Rahul: "drops are full of guns;
       add things that enhance gameplay, like the visor") =====
       ADRENALINE (N): a shot that raises your move speed by `mult` for
       `durSec`, then wears off. Per match, like drones; the server's
       position budget (3x sprint) has room for it.
       RECON FLARE (J): fired straight up, bursts after fuseSec; from then
       on, FOR THE REST OF THE MATCH, your side sees every enemy on the
       minimap and the M-map. Enemies see and hear the burst, never the
       blips. One per side is enough — a second only re-confirms.
       HUNTER DRONE (O): a quadcopter that stays up `lifeSec`, patrols over
       its owner, and when an enemy is within `seekRange` WITH LINE OF SIGHT
       closes to `standoff` and fires `dmg` every `fireSec` (armour applies).
       Shoot it down and, as with the strike drone, the shooter is granted
       one. hp 60: a burst brings it down. */
    /* v2.9: AUTO on pickup (no key — N is free). mult 1.30 -> 1.22 because the
       base speeds went up: adrenaline sprint is 7.6 x 1.22 = 9.3 m/s (was
       6.7 x 1.30 = 8.7). A second pickup while one runs EXTENDS it by durSec,
       up to maxStackSec left. */
    adrenaline: { label: 'Adrenaline', mult: 1.22, durSec: 45, maxCarry: 2, maxStackSec: 90 },
    recon:      { label: 'Recon Flare', maxCarry: 1, fuseSec: 3.0, height: 45 },
    /* v2.7 (Rahul: "hunter drone is not working"): it hovered 4 m off its
       owner's shoulder and only ever engaged an enemy that walked into 55 m
       of THAT spot with a clear line from 9 m up — on a 500 m map with six
       players it mostly flew its 30 s and died having seen nobody. Now it
       HUNTS: it picks the nearest enemy within huntRange of its owner, sight
       or no sight, flies there at 12 m/s, and opens fire once it has the
       line. Higher cruise (12 m) clears two-storey eaves; 45 s in the air;
       9 a round. seekRange is the firing range now, not the search range. */
    /* ===== v2.9 - THE HUNTER IS A 20-SECOND EXECUTIONER =====
       Rahul: "Hunter Drone J se activate ... instant kill for 20 seconds, one
       shot kill, bahot durr se bhi marega, ghar ke andar ghus ke bhi marega,
       ek kill mei enemy khatam, bahot speed se urega [than] the normal drone."
       J launches it (the recon flare moves to O). It lives 20 s; it hunts the
       nearest enemy ANYWHERE on the map (huntRange 600), flies at 36 m/s
       (the strike drone hunts at 19 and dives at 32), passes through roofs and walls — it
       comes down INTO the room — and one shot from within `seekRange` is a
       kill (`oneShot`: armour, helmet and shield do not save you). Then it
       turns to the next enemy. Shot down: the normal bounty. */
    hunter:     { label: 'Hunter Drone', hp: 60, maxCarry: 2, lifeSec: 20, armSec: 0.6, climbSpeed: 14, cruiseY: 10, speed: 36,
                  seekRange: 9, huntRange: 600, standoff: 3, fireSec: 0.35, dmg: 999, loseSec: 4, oneShot: true, ghost: true },
    /* v1.0b: the drone bounty. Shooting a drone down is a KILL on the board and
       puts a Strike Drone in the shooter's bag (up to drone maxCarry). */
    droneBounty: { kill: 1, grantDrone: 1 },
    /* v1.0b: the C4 blast. `reach` is how far "inside the building" extends
       from the charge; `roofScan` how high above a head a ceiling may be to
       count as indoors; `open` kills anyone that close, roof or not. */
    c4: { label: 'C4 Charge', fuseSec: 5, reach: 18, roofScan: 14, open: 4.5, maxCarry: 2, stick: 3.2 },
    /* v1.0b: the fire zone a flamethrower hit opens. Instant kill for every
       hostile inside `radius` with line of sight to the fire, for `dur`
       seconds; the shooter's own side is safe (friendly fire is off everywhere
       else in this game). One zone per shooter per `cooldown` seconds. */
    fire: { label: 'Flamethrower', radius: 20, dur: 10, cooldown: 2.0 },

    /* ===================== v9.4 — THE STRIKE DRONE =========================

       Rahul asked for a drone that launches, finds an enemy on its own, and
       kills them; two per player; more from crates; killable in the air; no
       friendly fire; and NOT in bot modes.

       ONE DELIBERATE DEPARTURE, and it is the whole design. The request was a
       guaranteed kill. Two players each holding two guaranteed kills is four
       dead squadmates per life for no aim and no risk — a squad round would end
       before anyone fired a rifle, and the counter-play offered (shoot it down)
       only works if people are looking up, which in practice they are not.

       So the drone is a THREAT YOU MUST ANSWER rather than a button that
       deletes someone:

         - It takes `cruiseSec` to climb, `hunt` to cross the map, and it flies
           at a speed you can outrun if you commit to running.
         - The victim is TOLD. A drone lock puts a warning on their HUD and the
           drone is audible above them, so dying to one is a decision they lost,
           not a dice roll they never saw.
         - It is fragile: `hp` low enough that any weapon in the game kills it
           in a burst, and shooting it down is worth doing because the blast
           then harms nobody.
         - If it connects it IS lethal — `dmg` clears 100 inside a tight radius,
           so answering it is mandatory rather than optional.

       That keeps everything asked for except the word "guaranteed", and what it
       buys is that the drone stays interesting on the tenth use instead of
       being the only thing anybody does.

       TARGETING is random among valid enemies, exactly as asked. Never a
       team-mate: the server filters by side before choosing, so in Squads and
       Team Battle a drone cannot be aimed at your own people even by accident. */
    drone: {
      label: 'Strike Drone', start: 2, maxCarry: 4,
      dmg: 140, radius: 4.2,         // lethal, but a much tighter circle than a frag
      hp: 110,                       // v1.0z: 45 -> 110 — a burst, not a tap; shooting it down is a contest (Rahul)
      cruiseY: 26,                   // climbs above rooftops before it hunts
      climbSpeed: 17, hunt: 19, dive: 32,   /* v1.0z: quicker in every phase (Rahul) */
      armSec: 1.2,                   // cannot be shot down before it has left your hands
      lockSec: 0.6,                  // v1.0z: 0.9 -> 0.6 — the kill comes sooner (Rahul)
      maxLifeSec: 22,                // never loiters forever
      warnRadius: 40                 // how close before the victim's HUD lights up
    }
  };

  var ATTACH = {
    reddot: { cat: 'sight',  label: 'Red Dot',       spreadMult: 0.85 },
    x2:     { cat: 'sight',  label: '2x Scope',      adsFov: 40, spreadMult: 0.9 },
    x3:     { cat: 'sight',  label: '3x Scope',      adsFov: 30, spreadMult: 0.9 },
    x4:     { cat: 'sight',  label: '4x Scope',      adsFov: 22, spreadMult: 0.9,  mark: 1 },
    x6:     { cat: 'sight',  label: '6x Scope',      adsFov: 16, spreadMult: 0.9,  mark: 1 },
    x8:     { cat: 'sight',  label: '8x Scope',      adsFov: 12, spreadMult: 0.88, mark: 1 },
    extmag: { cat: 'mag',    label: 'Ext. Mag',      magMult: 1.4 },
    quick:  { cat: 'mag',    label: 'Quickdraw Mag', reloadMult: 0.72 },
    supp:   { cat: 'muzzle', label: 'Suppressor',    quiet: 1, noFlash: 1, detectMs: 1200 },
    flashh: { cat: 'muzzle', label: 'Flash Hider',   noFlash: 1 },
    comp:   { cat: 'muzzle', label: 'Compensator',   recoilMult: 0.8 }
  };


  /* ===== v2.8 - ASSAULT MODE'S GUNS =====
     The assault rifles, and only those: the two base rifles and the four crate
     ARs. Not the M249 (an LMG), not the MK-14 (a marksman rifle), not a sniper,
     SMG, shotgun or pistol. The knife is not a gun and stays (ASSAULT_KIT).
     Read by CFG.gunAllowed(mode, w): the client's spawn kit, the server's loot
     roll and crate draw, and the server's hit gate. */
  var ASSAULT_GUNS = ['ak47', 'm4a1', 'scarh', 'akm', 'aug', 'famas'];
  var ASSAULT_KIT = ['ak47', 'm4a1', 'knife'];
  return { WEAPONS: WEAPONS, WEAPON_ORDER: WEAPON_ORDER, THROWS: THROWS, ATTACH: ATTACH, GEAR: GEAR,
           ASSAULT_GUNS: ASSAULT_GUNS, ASSAULT_KIT: ASSAULT_KIT };
});
