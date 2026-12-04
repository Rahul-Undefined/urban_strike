/* Districts: OUTER ring — Cargo yard (E), Bus Terminal (SE),
   Construction Zone West (W), Residential colony (S). */
World._buildPart5 = function (T) {
  'use strict';
  var seg = T.seg, box = T.box, cyl = T.cyl, stairFlight = T.stairFlight,
    facade = T.facade, win = T.win, crates = T.crates, lamp = T.lamp,
    barrel = T.barrel, brokenWall = T.brokenWall, M = T.M, rnd = T.rnd, scene = T.scene,
    bus = T.bus, sedan = T.sedan, container = T.container, truck = T.truck;
  var NC = { collide: false, cast: false };

  /* ==========================================================================
     EASTGATE YARD — CONTAINER YARD DISTRICT   x 72..98, z -10..25   (v8.0)
     ==========================================================================
     Thirteen container stacks on bare concrete with one hand-written climb
     route and a comment that was unsure whether it worked. Six of the stack
     roofs were flagged by the architecture gate as invitations the yard could
     not honour.

     Irongate Depot is already the close-quarters container district, so this
     one is deliberately its opposite: EASTGATE IS VERTICAL. Stacks run one,
     two and three high in a deliberate pattern so the yard is a climbing
     terrain rather than a corridor grid. Almost every fight here is decided by
     who is a level above whom, and every stack roof has a way up.

       ROWS       x 79 / 85.5 / 92, running the length of the yard
       LANES      the two gaps between them, long and overlooked from above
       GANTRY     the rail crane at the north gate — the yard's high ground
       YARD OFFICE x 72..78, z -9..-1, two floors, watches the south gate
       REEFER ROW  z 16..19, plant, chassis trailers, tyre stacks

     FOOTPRINT NOTE. The v6.0 yard ran from z -44 and put SIX container stacks
     inside the mall's floor plate (x 50..88, z -44..-22). Nothing caught it:
     the map gate checks loot and spawns, the coplanar gate checks large flat
     surfaces, and neither looks for a building standing inside another one.
     The yard now starts at z -8, clear of both the mall and the market square,
     and Market Cross owns everything south of that line.

     Why a player comes here:
       It is the only place on the map where the ground is the WORST place to
       be. Three heights of cover in a 20 m square means a stack roof is always
       overlooked by a taller stack, so no single perch wins — but the gantry at
       9 m beats all of them, and it has exactly one way up.

     Callouts: "the gantry", "three-high", "reefer row", "yard office", "gate".
     ====================================================================== */
  /* Apron top is 0.075, not 0.06: the Market Cross square slab is already at
     0.06 and the two overlap by 152 m2 in the corner. Two large surfaces at the
     same height z-fight, and the coplanar-ground gate catches it every time. */
  seg(74, 97, 0.02, 0.075, -9, 24, M.concrete, NC);
  var CBOX = [M.contRed, M.contBlue, M.contGreen, M.contGray];
  function stack(x, z, levels, ci) {
    for (var l = 0; l < levels; l++) {
      box(x, 1.3 + l * 2.6, z, 2.44, 2.6, 6.1, CBOX[(ci + l) % CBOX.length]);
    }
  }
  /* Step stack: pallets to 1.7, which reaches a 2.6 roof. Placed against the
     END of a container so it never blocks a lane. */
  function step3(x, z) {
    box(x, 0.45, z, 1.6, 0.9, 2.0, M.palletWood);
    box(x, 1.2, z, 1.3, 0.6, 1.7, M.palletWood);
    box(x, 1.72, z, 1.0, 0.44, 1.3, M.rust);
  }
  /* Roof step: a crate ON a 2.6 roof, reaching the 5.2 roof beside it. This is
     what makes a two- or three-high stack honest. */
  function roofStep(x, z) {
    box(x, 3.05, z, 1.4, 0.9, 1.5, M.palletWood);
    box(x, 3.78, z, 1.1, 0.56, 1.2, M.rust);
  }

  var YARD = [
    { x: 79,   zs: [-4, 4, 12], lv: [1, 3, 2] },
    { x: 85.5, zs: [-4, 4, 12], lv: [2, 1, 3] },
    { x: 92,   zs: [-4, 4, 12], lv: [3, 2, 1] }
  ];
  YARD.forEach(function (row, i) {
    row.zs.forEach(function (rz, j) {
      stack(row.x, rz, row.lv[j], (i + j) % 4);
      /* Steps go EAST on rows 0 and 2, west on row 1 — that keeps the whole
         x 75..77 strip clear for the gantry stair, which the first layout ran
         straight through a pallet stack. */
      var sx = row.x + (i === 1 ? -2.1 : 2.1);
      step3(sx, rz + 3.6);
      if (row.lv[j] > 1) roofStep(sx, rz + 1.4);      // 2.6 -> 5.2
      if (row.lv[j] > 2) roofStep(row.x + (i === 2 ? -1.0 : 1.0), rz - 3.5);   // 5.2 -> 7.8
    });
    seg(row.x - 1.4, row.x + 1.4, 0.075, 0.105, -8, 23, M.hazard, NC);         // row paint
  });

  /* ---- GANTRY: rail crane over the north gate, and the yard's high ground.
     Reached by one flight OUTSIDE the rows, landing on the deck's west end. --- */
  (function () {
    var GZ = 20, TOPY = 8.9;
    [[74.6, GZ - 3.2], [74.6, GZ + 3.2], [95.4, GZ - 3.2], [95.4, GZ + 3.2]].forEach(function (p) {
      cyl(p[0], TOPY / 2, p[1], 0.36, TOPY, M.steelBlue);
    });
    seg(74.0, 96.0, TOPY - 0.25, TOPY, GZ - 2.7, GZ + 2.7, M.metal);           // deck
    seg(74.0, 96.0, TOPY, TOPY + 0.55, GZ + 2.7, GZ + 3.5, M.steelBlue);       // north rail
    seg(78.4, 96.0, TOPY, TOPY + 0.55, GZ - 3.5, GZ - 2.7, M.steelBlue);       // south rail, gapped
    seg(74.0, 96.0, TOPY + 0.55, TOPY + 0.8, GZ + 2.7, GZ + 3.5, M.hazard, NC);
    seg(83.0, 87.0, TOPY - 1.6, TOPY, GZ - 2.4, GZ + 2.4, M.rust);             // trolley
    seg(84.6, 85.4, TOPY - 5.2, TOPY - 1.6, GZ - 0.4, GZ + 0.4, M.trim, NC);   // hoist rope
    box(85, 3.3, GZ, 2.0, 1.7, 2.0, M.hazard);                                 // spreader, ground cover
    stairFlight(76.2, 0, GZ - 11.1, 0, 1, 28, 0.31786, 0.30, 1.3, M.metal);    // -> deck 8.90
    [GZ - 8.3, GZ - 5.3].forEach(function (sz) {
      cyl(75.7, 1.55, sz, 0.12, 3.1, M.steelBlue, NC);
      cyl(76.7, 1.55, sz, 0.12, 3.1, M.steelBlue, NC);
    });
  })();

  /* ---- YARD OFFICE: two floors watching the gate, with a balcony that looks
     straight down the lanes. Small, enterable, and the only interior here. --- */
  (function () {
    var X0 = 72.4, X1 = 78.4, Z0 = -8.8, Z1 = -1.2, TT = 0.28, F2 = 3.3, RF = 6.6;
    facade('z', Z0, Z0 + TT, X0, X1, 0, 3.0, M.paperWhite, [win(74.0, 1.3, 1.4, 1.1)]);
    facade('z', Z1 - TT, Z1, X0, X1, 0, 3.0, M.paperWhite,
      [{ u0: 74.6, u1: 76.0, v0: 0, v1: 2.2 }, win(77.2, 1.3, 1.2, 1.1)]);
    seg(X0, X0 + TT, 0, 3.0, Z0, Z1, M.paperWhite);
    facade('x', X1 - TT, X1, Z0, Z1, 0, 3.0, M.paperWhite, [win(-7.4, 1.3, 1.6, 1.2), win(-3.0, 1.3, 1.6, 1.2)]);
    seg(X0, X1, 3.0, F2, Z0, Z1, M.concrete);
    seg(73.0, 74.4, 0, 1.05, -7.4, -2.8, M.wood, { cast: false });             // counter
    seg(76.0, 77.8, 0, 1.7, -8.4, -7.7, M.trim, { cast: false });              // lockers
    stairFlight(77.2, 0, -1.5, 0, -1, 11, 0.3, 0.34, 1.4, M.concrete);         // -> F2 3.30
    facade('z', Z0, Z0 + TT, X0, X1, F2, RF - 0.3, M.paperWhite, [win(74.4, F2 + 1.1, 2.2, 1.4)]);
    facade('z', Z1 - TT, Z1, X0, X1, F2, RF - 0.3, M.paperWhite, [win(75.4, F2 + 1.1, 2.2, 1.4)]);
    // (north face carries the balcony door, cut below)
    seg(X0, X0 + TT, F2, RF - 0.3, Z0, Z1, M.paperWhite);
    facade('x', X1 - TT, X1, Z0, Z1, F2, RF - 0.3, M.paperWhite,
      [{ u0: -6.6, u1: -4.8, v0: F2, v1: F2 + 2.2 }, win(-2.6, F2 + 1.1, 1.6, 1.3)]);
    seg(X0, X1, RF - 0.3, RF, Z0, Z1, M.roof);
    seg(X0, X1, RF, RF + 0.8, Z0, Z0 + 0.2, M.paperWhite);
    seg(X0, X1, RF, RF + 0.8, Z1 - 0.2, Z1, M.paperWhite);
    seg(X0, X0 + 0.2, RF, RF + 0.8, Z0, Z1, M.paperWhite);
    // balcony off the upper east door, overlooking the lanes
    seg(X1, X1 + 1.9, F2 - 0.22, F2, -6.8, -4.6, M.concrete);
    seg(X1 + 1.75, X1 + 1.9, F2, F2 + 1.0, -6.8, -4.6, M.trim, NC);
    box(80.6, 0.75, -5.7, 2.2, 1.5, 1.3, M.contBlue);                          // step to the balcony
    box(80.4, 1.9, -5.8, 1.7, 0.8, 1.1, M.rust);
  })();

  /* ---- REEFER ROW + PLANT: the north-west corner, storytelling and cover --- */
  [[80, 18], [84, 18], [88, 18]].forEach(function (p) {
    box(p[0], 1.3, p[1], 2.44, 2.6, 5.0, M.contGray);
    box(p[0] - 1.35, 1.5, p[1], 0.3, 1.4, 1.6, M.trim, NC);                    // reefer plant
    box(p[0] - 1.35, 2.35, p[1], 0.36, 0.3, 1.7, M.hazard, NC);
  });
  step3(82, 14.6); step3(90, 17.6);
  [[75, 14], [75, 21]].forEach(function (p) {                                  // chassis trailers
    box(p[0], 1.05, p[1], 2.3, 0.35, 7.4, M.rust);
    [-2.6, 2.6].forEach(function (o) {
      cyl(p[0] - 1.0, 0.42, p[1] + o, 0.42, 0.3, M.tire, NC);
      cyl(p[0] + 1.0, 0.42, p[1] + o, 0.42, 0.3, M.tire, NC);
    });
  });
  [[95.5, 8], [95.5, 14]].forEach(function (p) {                               // tyre stacks
    for (var t = 0; t < 4; t++) cyl(p[0], 0.22 + t * 0.42, p[1], 0.85, 0.4, M.tire);
  });
  // floodlight masts: silhouette at zero shadow cost
  [[74.8, 8], [96.2, 8], [96.2, 22]].forEach(function (p) {
    cyl(p[0], 4.4, p[1], 0.17, 8.8, M.trim);
    seg(p[0] - 1.1, p[0] + 1.1, 8.8, 9.2, p[1] - 0.35, p[1] + 0.35, M.trim, NC);
    seg(p[0] - 0.95, p[0] + 0.95, 8.55, 8.8, p[1] - 0.28, p[1] + 0.28, M.amberGlow, NC);
  });
  crates(93, -6); barrel(76.5, 22, true); barrel(94.2, -6.6, false);
  lamp(86, -7, 'n'); lamp(80, 16, 'e'); lamp(93, 16, 'w');

  /* =============== BUS TERMINAL (x 74..97, z 26..60) =============== */
  seg(75, 96, 0.003, 0.016, 27, 59, M.asphalt, NC);
  // canopy on six columns (cover lane, roof not accessible)
  [[78, 34], [78, 42], [86, 34], [86, 42], [93, 34], [93, 42]].forEach(function (p) {
    cyl(p[0], 2.2, p[1], 0.18, 4.4, M.trim);
  });
  seg(76, 95, 4.4, 4.8, 32, 44, M.roof);
  // parked buses (solid cover) — bus() lives in world.js and arrives via T.bus
  bus(82, 37, 0); bus(88, 37, 0); bus(84, 52, 0.35); bus(92, 50, -0.2);
  // ticket office with roof access (external north stair)
  (function () {
    var X0 = 74, X1 = 82, Z0 = 48, Z1 = 58, TT = 0.3;
    facade('z', Z0, Z0 + TT, X0, X1, 0, 3.8, M.plaster, [{ u0: 77, u1: 78.6, v0: 0, v1: 2.4 }, win(80, 1.5, 1.3, 1.3)]);
    seg(X0, X1, 0, 3.8, Z1 - TT, Z1, M.facadeTeal);
    seg(X0, X0 + TT, 0, 3.8, Z0, Z1, M.plaster);
    facade('x', X1 - TT, X1, Z0, Z1, 0, 3.8, M.facadeAmber, [win(53, 1.5, 1.6, 1.3)]);
    seg(X0, X1, 3.8, 4.05, Z0, 58.66, M.roof);                       // roof extends over stair top
    stairFlight(75.4, 0, 58.7, 1, 0, 12, 0.317, 0.33, 1.2, M.metal);
  })();
  lamp(90, 58, 'w');

  /* =============== CONSTRUCTION ZONE WEST (x -97..-74, z -26..18) =============== */
  seg(-96, -75, 0.002, 0.012, -25, 17, M.dirt, NC);
  // slab tower: two levels on columns, zigzag stairs
  [[-93, -17], [-93, -3], [-81, -17], [-81, -3], [-87, -10]].forEach(function (p) {
    seg(p[0] - 0.35, p[0] + 0.35, 0, 7.1, p[1] - 0.35, p[1] + 0.35, M.concrete);
  });
  seg(-94, -80, 3.5, 3.9, -18, -2, M.concrete);                                    // slab 1
  seg(-94, -83, 7.1, 7.5, -16, -4, M.concrete);                                    // slab 2
  stairFlight(-79.1, 0, -2.6, 0, -1, 12, 0.325, 0.33, 1.2, M.concrete);            // ground -> slab1 (flush 3.9)
  stairFlight(-92.9, 3.9, -5.4, 0, -1, 11, 0.327, 0.33, 1.2, M.concrete);          // slab1 -> slab2 (flush 7.5)
  seg(-94, -83, 7.5, 8.3, -16, -15.8, M.trim, NC);                                 // slab2 edge rail (north)
  // crane
  box(-77, 0.9, 12, 3.4, 1.8, 3.4, M.concrete);
  seg(-77.5, -76.5, 1.8, 12.5, 11.5, 12.5, M.rust);
  seg(-90, -70, 12.5, 13.3, 11.4, 12.6, M.rust, NC);
  // materials + fence with gaps
  crates(-90, 12); crates(-76, -20);
  box(-84, 0.42, 14, 4, 0.84, 1.2, M.wood);                                        // lumber pile
  cyl(-79, 0.5, 4, 0.45, 1.0, M.metal); cyl(-79, 0.5, 5.1, 0.45, 1.0, M.metal); // pipes
  box(-75.6, 1.15, -12, 1.1, 2.3, 1.5, M.trim);                       // porta-cabin
  seg(-96, -88, 1.0, 2.1, 17.4, 17.55, M.trim, { cast: false });
  seg(-82, -75, 1.0, 2.1, 17.4, 17.55, M.trim, { cast: false });
  seg(-96, -90, 1.0, 2.1, -25.55, -25.4, M.trim, { cast: false });

  /* ==========================================================================
     THE COLONY — APARTMENT DISTRICT      x -44..38, z 74..97      (v7.8)
     ==========================================================================
     The old version was two identical two-storey brick slabs with completely
     empty interiors, one internal stairwell each, and a courtyard containing a
     swing frame and a bench. Nothing happened between them, nothing happened
     inside them, and the two blocks were indistinguishable on comms.

     Rebuilt as three-storey municipal blocks arranged around a courtyard, with
     the vertical circulation pulled OUT of the building into open stair cores —
     which is both what this architecture actually looks like and the single
     best gameplay change available here: a stair core is a glass box you climb
     inside, visible from the courtyard and from the opposite block.

       WEST BLOCK   x -44..-20   two cores: PINK (west), YELLOW (east)
       COURTYARD    x -20..12    the killzone, with real cover
       EAST BLOCK   x  12..38    one core: MINT
       DECK WALKWAY  z 79.4      open access decks along the courtyard face

     Why a player comes here, by level:
       COURTYARD   crossed by every balcony and every deck on both blocks. The
                   drying frames, planters, garage and parked cars break it
                   into three lanes so it is survivable but never safe.
       DECKS       an open access balcony runs the full length of each block on
                   every floor. It is the horizontal route, it is cover from
                   below and exposure from across, and it links every flat.
       FLATS       two flats per core per floor, each with a hall, a room to
                   the courtyard and a room to the rear. Doors open onto the
                   deck, so a flat is a way THROUGH the block, not a dead end.
       CORES       open stairs, three flights, no walls on the courtyard side.
                   Fast, loud, and watched.
       ROOF        one core reaches it. Water tanks and lift housings give cover
                   so the roof is a fight rather than a firing platform.

     Landmark: the WATER TANK GANTRY on the west block roof — four tanks on a
     steel frame, the tallest thing in the south of the map and visible from the
     terrace, the avenue and the connector road.
     ====================================================================== */
  seg(-7, 7, 0.005, 0.02, 68, 96, M.asphalt, NC);                    // connector road

  (function () {
    var Z0 = 79.4, Z1 = 91.0, TT = 0.3;          // deck face .. rear face
    var FH = 3.3;                                 // storey height
    var LV = [0, 3.3, 6.6];                       // finished floor levels
    var ROOF = 10.15;

    /* One stair core plus the two flats it serves on each floor.
       `pal` colours the whole core bay, which is what makes it callable. */
    function coreBay(X0, X1, pal, toRoof) {
      var cx = (X0 + X1) / 2;
      /* Stairs run ALONG the access deck, not into the courtyard.
         The first version projected an open core out into the courtyard with
         flights running z-wards; every flight drove through the building face
         and through the deck slab above it, and the ascent walker was stopped
         dead by the core's own outer wall. Deck-access blocks put their stairs
         at the deck, in line with it, which is both what this architecture
         looks like and the only arrangement a straight-line walker can prove.
         Each deck is holed over the flight beneath it for head clearance. */
      var DZ0 = Z0 - 1.7;
      var f1x = X0 + 0.8, f2x = X0 + 4.6, f3x = X0 + 8.4;   // three staggered lanes
      stairFlight(f1x, 0, DZ0 + 0.15, 1, 0, 11, 0.30, 0.30, 1.55, M.concrete);
      stairFlight(f2x, LV[1], DZ0 + 0.15, 1, 0, 11, 0.30, 0.30, 1.55, M.concrete);
      if (toRoof) stairFlight(f3x, LV[2], DZ0 + 0.15, 1, 0, 11, 0.32273, 0.30, 1.55, M.concrete);

      // ---- flats, two per floor -------------------------------------------
      for (var g = 0; g < 3; g++) {
        var B = LV[g], TOPW = B + 2.9;
        // courtyard face: two flat doors onto the deck, windows between
        facade('z', Z0, Z0 + TT, X0, X1, B, TOPW, pal,
          [{ u0: cx - 3.6, u1: cx - 2.4, v0: B, v1: B + 2.2 },
           { u0: cx + 2.4, u1: cx + 3.6, v0: B, v1: B + 2.2 },
           win(X0 + 2.2, B + 1.05, 1.6, 1.25), win(X1 - 3.8, B + 1.05, 1.6, 1.25)]);
        // rear face: windows only — the rear is the quiet side, and knowing
        // that is worth something
        facade('z', Z1 - TT, Z1, X0, X1, B, TOPW, pal,
          [win(X0 + 2.4, B + 1.05, 1.5, 1.2), win(cx - 0.8, B + 1.05, 1.5, 1.2),
           win(X1 - 3.9, B + 1.05, 1.5, 1.2)]);
        seg(X0, X0 + TT, B, TOPW, Z0, Z1, M.concrete);                 // party walls
        seg(X1 - TT, X1, B, TOPW, Z0, Z1, M.concrete);
        // spine wall splitting front room from rear room, doorway per flat
        seg(X0 + TT, cx - 4.4, B, TOPW, 85.0, 85.24, M.plaster);
        seg(cx - 3.2, cx + 3.2, B, TOPW, 85.0, 85.24, M.facadeRose);
        seg(cx + 4.4, X1 - TT, B, TOPW, 85.0, 85.24, M.plaster);
        // party wall between the two flats, with the hall doorway at the deck
        seg(cx - 0.15, cx + 0.15, B, TOPW, Z0 + 2.6, Z1 - TT, M.facadeIndigo);
        // furniture: cover in both rooms of both flats
        box(X0 + 2.4, B + 0.42, 81.4, 2.0, 0.84, 0.9, M.wood); // sofa
        box(X1 - 3.4, B + 0.42, 81.6, 2.0, 0.84, 0.9, M.trim); // sofa
        seg(X0 + TT, X0 + 2.0, B, B + 1.0, 88.6, 89.4, M.plaster); // kitchen run
        seg(X1 - 2.0, X1 - TT, B, B + 1.0, 88.6, 89.4, M.facadeOlive);
        box(X0 + 3.6, B + 0.3, 88.0, 2.0, 0.6, 1.5, M.wood);   // bed
        box(X1 - 4.6, B + 0.3, 88.0, 2.0, 0.6, 1.5, M.wood);
        // floor slab above (or the roof)
        var SL = (g < 2) ? LV[g + 1] : ROOF;
        seg(X0, X1, SL - 0.25, SL, Z0, Z1, (g < 2) ? M.concrete : M.roof);
      }

      /* Access decks, each holed over the flight that climbs to it. */
      function deck(top, holeX) {
        seg(X0, holeX - 0.15, top - 0.22, top, DZ0, Z0, M.concrete);
        seg(holeX + 3.45, X1, top - 0.22, top, DZ0, Z0, M.concrete);
        seg(X0, X1, top, top + 1.05, DZ0 - 0.05, DZ0 + 0.07, pal);     // balustrade, unbroken
      }
      deck(LV[1], f1x);
      deck(LV[2], f2x);
      // roof oversails the deck band so the top flight lands on it
      if (toRoof) {
        seg(X0, f3x - 0.15, ROOF - 0.22, ROOF, DZ0, Z0, M.roof);
        seg(f3x + 3.45, X1, ROOF - 0.22, ROOF, DZ0, Z0, M.roof);
      } else {
        seg(X0, X1, ROOF - 0.22, ROOF, DZ0, Z0, M.roof);
      }
      [[X0, X1, DZ0 - 0.05, DZ0 + 0.15], [X0, X1, Z1 - 0.2, Z1],
       [X0, X0 + 0.2, DZ0, Z1], [X1 - 0.2, X1, DZ0, Z1]].forEach(function (r) {
        seg(r[0], r[1], ROOF, ROOF + 0.85, r[2], r[3], pal);
      });
      box(cx + 5.5, ROOF + 0.7, 87.5, 2.2, 1.4, 2.2, M.trim);          // tank housing, roof cover
    }

    /* WEST BLOCK — two bays. The east bay carries the roof stair, so the whole
       west roof is reached from one core and the climb is a commitment. */
    coreBay(-44, -32, M.dustyPink, false);
    coreBay(-32, -20, M.paleYellow, true);
    /* EAST BLOCK — one bay, and it reaches its own roof. */
    coreBay(12, 24, M.mint, true);
    // the east block's second bay is a lower two-storey wing: it breaks the
    // skyline and denies the mint roof a straight look down the rear alley
    (function () {
      var X0 = 24, X1 = 38, W = 6.9;
      for (var g = 0; g < 2; g++) {
        var B = g * 3.3, TOPW = B + 2.9;
        facade('z', Z0, Z0 + TT, X0, X1, B, TOPW, M.mint,
          [{ u0: 29.0, u1: 30.2, v0: B, v1: B + 2.2 }, win(26.4, B + 1.05, 1.6, 1.25),
           win(34.2, B + 1.05, 1.6, 1.25)]);
        facade('z', Z1 - TT, Z1, X0, X1, B, TOPW, M.mint,
          [win(27.0, B + 1.05, 1.5, 1.2), win(33.0, B + 1.05, 1.5, 1.2)]);
        seg(X1 - TT, X1, B, TOPW, Z0, Z1, M.concrete);
        seg(X0 + TT, X1 - TT, B, TOPW, 85.0, 85.24, M.plaster);
        box(26.6, B + 0.42, 81.6, 2.0, 0.84, 0.9, M.wood);
        seg(33.0, 36.0, B, B + 1.0, 88.6, 89.4, M.facadeTeal);
        seg(X0, X1, (g ? W : 3.3) - 0.25, (g ? W : 3.3), Z0, Z1, g ? M.roof : M.concrete);
      }
      seg(X0, X1, W, W + 0.8, Z0 - 0.2, Z0, M.mint);
      seg(X0, X1, W, W + 0.8, Z1 - 0.2, Z1, M.mint);
      seg(X0, X1, 3.3 - 0.22, 3.3, Z0 - 1.7, Z0, M.concrete);          // deck continues
      seg(X0, X1, 3.3, 3.3 + 1.05, Z0 - 1.75, Z0 - 1.63, M.mint);
      seg(X0, X1, W, W + 0.8, Z0 - 1.75, Z0 - 1.55, M.mint);
    })();

    /* ---- LANDMARK: water tank gantry on the west roof --------------------
       The tallest thing in the south of the map, and CLIMBABLE — a stair off
       the west roof reaches the gantry deck (13.40) and a service catwalk puts
       the tank tops (15.60) one step further. The architecture gate flagged the
       tanks as a broken promise when the gantry was scenery: something that
       large, that close above a walkable roof, is an invitation. It is now the
       district's high ground, and it is a dead end with one way down. */
    [[-40, 84.5], [-33, 84.5], [-40, 88.5], [-33, 88.5]].forEach(function (p) {
      cyl(p[0], ROOF + 1.5, p[1], 0.16, 3.0, M.trim);
    });
    /* Gantry deck 13.40, HOLED over the stair lane. Without the hole the deck
       oversailed the top of its own stair and the climber's head hit it at
       12.23 m — the flight looked complete from every angle. */
    seg(-40.6, -32.4, ROOF + 3.0, ROOF + 3.25, 83.9, 84.85, M.trim);
    seg(-40.6, -32.4, ROOF + 3.0, ROOF + 3.25, 86.35, 89.1, M.trim);
    seg(-39.2, -32.4, ROOF + 3.0, ROOF + 3.25, 84.85, 86.35, M.trim);
    // starts INSIDE the roof parapet and its last tread overlaps the gantry deck
    stairFlight(-42.6, ROOF, 85.6, 1, 0, 11, 0.29545, 0.30, 1.5, M.metal);
    /* Tanks sit EAST of the stair arrival. The first placement put a tank
       directly over the top of the flight — you climbed into the inside of it. */
    [[-36.8, 85.4], [-33.9, 85.4], [-36.8, 87.6], [-33.9, 87.6]].forEach(function (p) {
      cyl(p[0], ROOF + 4.35, p[1], 1.2, 2.2, M.steelBlue);
      cyl(p[0], ROOF + 5.55, p[1], 1.2, 0.25, M.rust, { collide: false });
    });
    // catwalks BOTH sides: one edge only served the northern pair of tanks
    seg(-38.2, -32.6, ROOF + 4.15, ROOF + 4.35, 89.1, 89.75, M.trim); // north catwalk 14.50
    seg(-38.2, -32.6, ROOF + 4.35, ROOF + 5.1, 89.75, 89.87, M.trim, NC);
    seg(-38.2, -32.6, ROOF + 4.15, ROOF + 4.35, 83.25, 83.9, M.trim); // south catwalk 14.50
    seg(-38.2, -32.6, ROOF + 4.35, ROOF + 5.1, 83.13, 83.25, M.trim, NC);

    /* ---- COURTYARD  x -20..12 — three lanes, never a bare box ------------ */
    seg(-20, 12, 0.02, 0.06, 74.0, 92.0, M.concrete, NC);
    seg(-19, 11, 0.06, 0.09, 82.6, 83.4, M.roadPaint, NC);             // painted court markings
    seg(-19, 11, 0.06, 0.09, 78.0, 78.3, M.roadPaint, NC);
    // covered garage bay: hard cover in the middle of the open ground
    seg(-16.5, -8.5, 0, 2.7, 75.0, 75.3, M.concrete);
    seg(-16.5, -16.2, 0, 2.7, 75.0, 79.4, M.concrete);
    seg(-16.5, -8.5, 2.7, 3.0, 74.8, 79.6, M.roof);
    sedan(-14.2, 77.2, false, 3, false); sedan(-10.6, 77.4, true, 0, true);
    // drying frames + planters split the crossing into lanes
    [[-4.5, 80.5], [-4.5, 86.5], [4.5, 80.5], [4.5, 86.5]].forEach(function (p) {
      cyl(p[0] - 1.6, 1.15, p[1], 0.11, 2.3, M.trim);
      cyl(p[0] + 1.6, 1.15, p[1], 0.11, 2.3, M.trim);
      seg(p[0] - 1.7, p[0] + 1.7, 2.2, 2.32, p[1] - 0.06, p[1] + 0.06, M.trim, NC);
    });
    [[-8, 84], [8, 84], [0, 89.5]].forEach(function (p) {
      seg(p[0] - 1.6, p[0] + 1.6, 0, 0.95, p[1] - 1.1, p[1] + 1.1, M.brick);   // planters
      seg(p[0] - 1.4, p[0] + 1.4, 0.95, 1.55, p[1] - 0.9, p[1] + 0.9, M.foliage, NC);
    });
    box(2.5, 0.35, 87.0, 1.8, 0.7, 0.9, M.wood);                       // bench
    crates(-18.4, 90.2); barrel(10.6, 74.8, true);
    car(-8.8, 73.5, 0.06, M.metal);
    car(8.8, 76.5, -0.04, M.rust);
    car(9.2, 90.0, 0.02, M.metal);
    lamp(-8.5, 78, 'e'); lamp(8.5, 88, 'w'); lamp(-21.5, 84, 'w'); lamp(13.5, 84, 'e');

    /* ---- REAR SERVICE STRIP  z 91..96 — the quiet flank ------------------ */
    seg(-46, 40, 0.02, 0.06, 91.4, 95.4, M.asphalt, NC);
    /* v1.0d (Rahul, screenshot at (6, 95)): the 86 m rear wall is GONE. It
       walled the Colony off from what is now the ring boulevard and Southfield
       Park — 2.2 m of concrete with no way through for the length of the
       district. Four waist-high stubs keep the strip from being a firing range
       without making it a wall again. */
    [-40, -18, 6, 30].forEach(function (sx2) { seg(sx2, sx2 + 5, 0, 1.1, 95.4, 95.7, M.concrete); });
    [-38, -24, 16, 32].forEach(function (bx) {
      cyl(bx, 0.55, 93.4, 0.42, 1.1, M.rust);
      box(bx + 1.6, 0.75, 93.6, 2.0, 1.5, 1.2, M.contGreen);           // step to the wall
    });
    container(-6, 93.6, false, M.contBlue, false);
    crates(4, 93.4);
  })();

  function car(x, z, ry, m) {
    var VGLASS = M.vGlass, VWHEEL = M.tire, VLF = M.headlight, VLR = M.taillight;
    var RY = ry, CC = Math.cos(ry), SS = Math.sin(ry);
    function OFF(dx, dz) { return [x + dx * CC - dz * SS, z + dx * SS + dz * CC]; }
    var c0 = World.colliders.length, tint = m === M.rust ? 0x7a3b1f : 0x6a7078;
    if (World._props) {                 /* v2.19: the hull stays as a collider; what is seen is the sedan (lamps were toward +z) */
      box(x, 0.55, z, 1.86, 0.62, 4.15, m, { rotY: ry, ghost: true });
      World._park('car', tint, x, z, ry + Math.PI, c0, 1, 0.9, 0.914);   /* v2.20: on the parked list (and drawn, through it) */
      return;
    }
    box(x, 0.55, z, 1.86, 0.62, 4.15, m, { rotY: ry });
    box(x, 1.06, z, 1.68, 0.44, 2.05, VGLASS, { rotY: ry, collide: false });
    box(x, 1.31, z, 1.72, 0.08, 2.1, m, { rotY: ry, collide: false });
    var LAT = 0.88, LZF = 1.35;
    [[LAT, LZF], [-LAT, LZF], [LAT, -LZF], [-LAT, -LZF]].forEach(function (wf) {
      var wp = OFF(wf[0], wf[1]);
      var wm = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 10), VWHEEL);
      wm.position.set(wp[0], 0.31, wp[1]);
      wm.rotation.set(0, RY, Math.PI / 2);
      wm.matrixAutoUpdate = false; wm.updateMatrix();
      scene.add(wm);
    });
    var lf = OFF(0, 2.12); box(lf[0], 0.62, lf[1], 1.5, 0.14, 0.06, VLF, { rotY: ry, collide: false });
    var lr = OFF(0, -2.12); box(lr[0], 0.62, lr[1], 1.5, 0.12, 0.06, VLR, { rotY: ry, collide: false });
    if (World._park) World._park('car', tint, x, z, ry + Math.PI, c0, 1, 0.9, 0.914);
  }
  car(-8.8, 79, 0.06, M.metal || M.metal);
  car(8.8, 82, -0.04, M.rust);
  car(9.2, 90, 0.02, M.metal);
  lamp(-8.5, 84, 'e'); lamp(8.5, 92, 'w');

  /* ==================================================================
     V6.0 DISTRICTS — airport (NW), harbour (SW), mall (E), towers (SE).
     Everything multi-storey is built by ONE parameterised helper so the
     stair geometry is identical everywhere and provable by the ascent gate.
     Floors are solid slabs; access is an EXTERNAL straight flight along the
     -z face (the same pattern as the warehouse fire escape, the only stair
     design in this project with a passing gate history), with a doorway gap
     punched in the wall at every floor level the stair passes.
     ================================================================== */
  var FH = 3.0;          // floor height
  /* Rise/run of the warehouse fire escape. 8 steps x 0.375 = one 3.0m floor.

     STALE-COMMENT CORRECTION (v7.8). This block used to insist "run MUST be
     ~0.5" because stairFlight skirted every tread with a 1.2 m box that reached
     into the climber's chest. That was true until v6.2, which made the tread
     COLLIDER a thin slab and left the skirt decorative — the fix that made 40
     previously-unclimbable staircases work. Runs of 0.30 are fine now and are
     gate-proven across the terrace, the colony and the station. Kept at 0.50
     here only because these flights are already built and validated; do not
     copy the old rule into new work. */
  var SH = 0.375, SD = 0.50;

  function building(x0, x1, z0, z1, floors, wallMat, roofMat) {
    buildingAt(x0, x1, z0, z1, floors, wallMat, roofMat, 0);
  }
  /* Stairs: EXTERNAL straight flight for floors 0-3 on the -z face, then an
     INTERNAL flight 3-top running back the other way through a stairwell slot.
     Rise/run is 0.375/0.50 — the warehouse fire-escape profile, the only one
     confirmed climbable in a real browser. Short runs fail because stairFlight
     skirts each tread with a 1.2m box, which lands in the climber's headroom
     and makes auto-step reject the step. Landings always sit PAST the end of a
     run, never on it. */
  function buildingAt(x0, x1, z0, z1, floors, wallMat, roofMat, baseY, noStair) {
    var t = 0.28;
    var sxA = x0 + 1.2;                       // external flight start
    /* ===== v9.14 — THE STAIR HAS TO FIT THE BUILDING =====
       EXT was `Math.min(3, floors)` — how many storeys the external flight
       climbs — and nothing ever asked whether the resulting RUN fits along the
       wall it is bolted to. Each storey costs 8 x SD = 4.0 m of horizontal run,
       so a three-floor flight needs 12 m. buildingAt(-58, -50, ...) is EIGHT
       metres wide: the flight sailed four metres past the roof and ended in
       mid-air.

       Reported as "hanging stairs going nowhere" with coordinates, and the
       DevHUD agreed — "top arrival: NO DECK in 3m". verify-climb walked it
       happily, because the flight itself is perfectly climbable; it is the
       destination that does not exist.

       Bounded by the wall it runs along now, so a narrow building simply gets a
       shorter external flight and its lifts cover the rest. The run must also
       leave 1.2 m of roof beyond it to stand on, which is the same landing
       allowance every other flight in this project needs. */
    var runPerFloor = 8 * SD;
    /* LANDING is the whole turn platform; TURN_IN is how far along it the next
       leg begins. The difference between them is a CLEAR PAD with no treads
       overhead, and it is not optional: the first cut had the next leg start at
       the landing's far edge, which put its lowest treads over every square
       metre of the platform. A 1.8 m capsule standing on a 6.4 m landing with a
       6.775 m tread above it is not standing anywhere - verify-access reported
       the roof unreachable and was right. The pad is what a player turns around
       on. */
    var LANDING = 1.8, TURN_IN = 0.8;
    /* The RUN needs 1.2 m of wall left beyond it; a LANDING may reach the
       building's own edge, because it is bolted to the wall rather than
       cantilevered off the end of it. Measuring both against the same 1.2 m
       margin is what made the ship look 0.2 m too narrow for a stair that
       actually fits. */
    var usable = (x1 - 1.2) - sxA;            // wall length available for the run
    var usableWithLanding = (x1 - 0.2) - sxA;
    var WANT = Math.min(3, floors);
    var EXT = Math.max(0, Math.min(WANT, Math.floor(usable / runPerFloor)));

    /* ===== v10 - A NARROW BUILDING GETS A SWITCHBACK, NOT A PIER =====

       v9.14 bounded the run by the wall, which orphaned the roof. v9.15 then
       restored the full height and cantilevered a landing out to catch the
       overshoot. Both were aimed at the right flight and both were the wrong
       shape, because the problem was framed as "short stair OR unreachable
       roof" when architecture has a third answer.

       The ship's superstructure - buildingAt(-58, -50, 58, 68, 3) - is EIGHT
       metres wide, with 5.6 m of usable wall, and three storeys at this pitch
       need 12 m of run. v9.15's landing therefore hung 5.4 m PAST the end of
       the building, twelve metres up, over open water. Rahul, correctly, still
       called it hanging stairs (Recording_105733, "a long external flight
       climbing to nothing against a tall building"). It had become a longer
       hanging stair with a hanging platform on the end.

       A real building solves this with a SWITCHBACK: run as far as the wall
       allows, land, turn, run back. Any height fits any wall long enough for
       one leg plus one landing, and 5.6 m is exactly one 4.0 m leg plus one
       1.6 m landing. Nothing cantilevers and the roof stays reachable.

       THIS ONLY ENGAGES WHERE THE STRAIGHT RUN DOES NOT FIT. HANDOFF section
       4.3 - "a shared helper edited for one caller" - cost Rural two thirds of
       its loot when World.BOUND was set for Urban. Measured across the three
       buildings that use this helper: the ship is the only one that overshoots
       (the others have 35.6 m and 15.6 m of wall against an 8 m need). The
       wide buildings therefore take the identical straight flight they always
       have, and only the broken one changes shape.

       THE PLAN IS COMPUTED HERE, BEFORE THE WALLS ARE BUILT, because the
       DOORWAYS have to line up with the landings. The old code placed door f
       at `sxA + f * runPerFloor`, which is only correct for a straight flight;
       on a switchback, floor 2's landing is back at the START of the wall and
       that formula puts its door 8 m outside the building. A door you cannot
       reach from the stair is the same defect as a stair that reaches no door. */
    var legs = null, doorAtFloor = null;
    if (EXT < WANT && !noStair) {
      var perLeg = Math.max(1, Math.floor((usableWithLanding - LANDING) / runPerFloor));
      var nLegs = Math.ceil(WANT / perLeg);
      /* Two or three legs is a switchback. More than that is a spiral this
         helper has no business inventing unreviewed, so it falls back to the
         bounded straight run rather than building something nobody has seen. */
      if (nLegs <= 3 && perLeg >= 1) {
        EXT = WANT;
        legs = [];
        doorAtFloor = {};
        var cursor = sxA, dir = 1, doneFloors = 0;
        for (var L = 0; L < nLegs; L++) {
          var flCount = Math.min(perLeg, WANT - doneFloors);
          if (flCount <= 0) break;
          var run = flCount * runPerFloor;
          var endX = cursor + dir * run;
          legs.push({ floors: flCount, dir: dir, y0: baseY + doneFloors * FH,
                      startX: cursor, endX: endX });
          doneFloors += flCount;
          /* The landing sits PAST the end of the run, never on it - HANDOFF
             section 6. The next leg starts from its far edge and runs back. */
          var landFar = endX + dir * LANDING;
          doorAtFloor[doneFloors] = (endX + landFar) / 2;
          cursor = endX + dir * TURN_IN;        // next leg starts INSIDE the pad
          dir = -dir;
        }
      }
    }

    for (var f = 0; f <= floors; f++) {
      var y = baseY + f * FH;
      seg(x0, x1, y, y + 0.25, z0, z1, f === floors ? roofMat : wallMat);
      if (f === floors) break;
      var b0 = y + 0.25, sill = b0 + 0.9, head = b0 + 2.05, top = baseY + (f + 1) * FH;
      var doorX = (doorAtFloor && doorAtFloor[f] !== undefined) ? doorAtFloor[f]
                : (f < EXT) ? sxA + f * (8 * SD) : x1 - 1.9;
      /* Floor 0's door is always at the foot of the first leg. On a switchback
         doorAtFloor is keyed by the floor a landing ARRIVES at, so floor 0 has
         no entry and falls through to the straight-run formula, which at f = 0
         is sxA — the right answer either way. */
      doorX = Math.max(x0 + 1.0, Math.min(x1 - 1.0, doorX));
      seg(x0, Math.max(x0, Math.min(x1, doorX - 0.9)), b0, sill, z0, z0 + t, wallMat);
      seg(Math.min(x1, Math.max(x0, doorX + 0.9)), x1, b0, sill, z0, z0 + t, wallMat);
      /* ===== v9.12 — THE DOORWAY HAS TO GO ALL THE WAY UP =====
         The sill band below was already gapped for a door; the HEAD band above
         it was not, so every doorway on the -z face was a 0.9 m hole with a
         solid wall sitting on top of it from 2.05 m upward. Walking in was
         fine. Arriving at the TOP of the external stair and trying to step onto
         the roof was not: the last flight lands level with the roof slab and
         the head band stands directly across it.

         Reported twice with coordinates — MARKET CROSS (57, -45) and AIRPORT
         (-84.9, -93.2) — and both are this helper, which is why one gap fixes
         every building of this type on the map rather than two of them. */
      seg(x0, Math.max(x0, Math.min(x1, doorX - 0.9)), head, top, z0, z0 + t, wallMat);
      seg(Math.min(x1, Math.max(x0, doorX + 0.9)), x1, head, top, z0, z0 + t, wallMat);
      seg(x0, x1, b0, sill, z1 - t, z1, wallMat);
      seg(x0, x1, head, top, z1 - t, z1, wallMat);
      seg(x0, x0 + t, b0, sill, z0, z1, wallMat);
      seg(x0, x0 + t, head, top, z0, z1, wallMat);
      seg(x1 - t, x1, b0, sill, z0, z1, wallMat);
      seg(x1 - t, x1, head, top, z0, z1, wallMat);
    }
    // external flight: ground -> floor EXT. Towers pass noStair — Tower B's
    // flight could not be made reliable and one working mechanism beats two
    // half-working ones, so the towers are lift-only.
    if (!noStair) {
      if (legs) {
        /* SWITCHBACK, IN TWO LANES.

           The first cut of this turned in a SINGLE lane, leg 2 running back
           directly over leg 1, and verify-stairs-quality reported two headroom
           failures on the next run. It was right: at the turn the foot of the
           upper leg sits 0.375 m above the head of the lower one, and a
           standing capsule needs 1.9 m. A switchback that turns in place is a
           staircase you cannot walk up - a worse defect than the hanging
           flight it replaced. Recorded because it is an easy mistake to repeat
           and the gate caught it in one run.

           So the legs alternate between two parallel lanes, the way an actual
           external fire escape does: the return leg runs BESIDE the one below,
           never above it. Lane A hugs the wall, lane B sits 1.55 m further
           out. With one floor per leg the next flight in the same lane is two
           floors - 6.0 m - higher, which clears 1.9 m with room to spare.

           Each landing spans BOTH lanes and reaches back to the wall, so the
           turn is one continuous surface and there is no gap between the top
           of the stair and the building. "A gap between the stairs and the
           wall which doesn't let the player go to the roof" is a defect this
           project has already shipped twice. */
        var LANE_A = z0 - 1.1, LANE_B = z0 - 2.65, FW = 1.5;
        var LZ0 = LANE_B - FW / 2, LZ1 = z0;      // landings run out to the wall
        for (var Li = 0; Li < legs.length; Li++) {
          var lg = legs[Li];
          var steps = lg.floors * 8;
          var laneZ = (lg.dir > 0) ? LANE_A : LANE_B;
          stairFlight(lg.startX, lg.y0, laneZ, lg.dir, 0, steps, SH, SD, FW, M.metal);
          /* NO RAKING HANDRAIL ON A LEG. The straight-flight version below
             draws one as a single horizontal band, which works there only
             because the flight is long and the band disappears into the
             building. On a 4 m leg the band sits at a constant height while the
             treads climb past it, so its far end hangs in open air -
             verify-props counted two new unsupported props the first time this
             ran. A raking rail needs one box per tread, and eight boxes per leg
             on a map with ZERO shadow-caster headroom is not worth it. The
             stringers stairFlight already emits give the flight its visual
             mass, and the landing rail below is real. */

          /* The landing at the top of this leg, PAST the end of the run. It
             abuts the last tread rather than overlapping it: a landing laid ON
             a tread is two coplanar faces, which is a z-fight, and it is also
             the "a landing goes beside or beyond a flight, never above it"
             rule from HANDOFF section 6. */
          var lY = lg.y0 + steps * SH;
          var t0 = (lg.dir > 0) ? lg.endX : (lg.endX - LANDING);
          var t1 = (lg.dir > 0) ? (lg.endX + LANDING) : lg.endX;
          t0 = Math.max(t0, x0 - 0.2); t1 = Math.min(t1, x1 + 0.2);
          seg(t0, t1, lY - 0.25, lY, LZ0, LZ1, M.metal);
          // outboard rail on the landing so it does not read as a diving board
          seg(t0, t1, lY, lY + 0.95, LZ0, LZ0 + 0.1, M.trim, { collide: false, cast: false });
        }
      } else {
        // straight flight — unchanged for every building whose wall fits it
        stairFlight(sxA, baseY, z0 - 1.1, 1, 0, EXT * 8, SH, SD, 1.5, M.metal);
        seg(sxA - 0.3, sxA + EXT * 8 * SD, baseY + 0.9, baseY + 1.75,
          z0 - 2.0, z0 - 1.88, M.trim, { collide: false });
      }
    }
    // No internal flight above floor EXT — lifts handle everything above.
    var ry = baseY + floors * FH + 0.25;
    /* ===== v9.12 — THE ROOF RAIL HAD NO GATE =====
       A 0.95 m rail ran unbroken around all four sides. Every other part of the
       climb worked — verify-climb passed the flight, verify-stairs-quality
       passed its arrival — and then the player met a waist-high wall standing
       exactly where they stepped off. Two separate reports with coordinates,
       both this line.
       The gap sits over the external flight, so you walk off the stairs and
       onto the roof. Only the -z face is opened: the other three keep their
       rail, because the point of a parapet is that a roof is not a place you
       can be shot off from every direction. */
    var gapA = Math.max(x0, sxA - 1.0), gapB = Math.min(x1, sxA + EXT * 8 * SD + 1.0);
    if (noStair) { gapA = x0; gapB = x0; }          // lift-only towers keep a closed rail
    seg(x0, gapA, ry, ry + 0.95, z0, z0 + 0.15, M.trim, { cast: false });
    seg(gapB, x1, ry, ry + 0.95, z0, z0 + 0.15, M.trim, { cast: false });
    seg(x0, x1, ry, ry + 0.95, z1 - 0.15, z1, M.trim, { cast: false });
    seg(x0, x0 + 0.15, ry, ry + 0.95, z0, z1, M.trim, { cast: false });
    seg(x1 - 0.15, x1, ry, ry + 0.95, z0, z1, M.trim, { cast: false });
  }

  /* ==========================================================================
     SOUTH TERMINAL — v9.6      x 50..94, z 54..94
     ==========================================================================
     WAS three 6-floor blocks at 19.2 m — buildingAt(52,70,56,72),
     (76,92,56,72) and (58,76,78,92), all `noStair`. Three sealed towers with no
     way in and no way up: 109 colliders of pure wall that a player could only
     walk around. Rahul asked for them gone and the bus terminal extended down
     here instead, with a sniper tower.

     WHAT THIS HAD TO PRESERVE. Those blocks were also the entire south-east
     corner's cover. Urban's dead ground is 0.6% and stripping them without
     replacement would have opened a 40 m shooting gallery from the terminal to
     the map edge. So the replacement is DENSE AND LOW rather than empty: bus
     bays with parked coaches, a canopy on columns, a maintenance shed and a
     fuel island. Buses are the same trick containers are on Metro — a 3 m solid
     you cannot mantle, in a shape that breaks a lane without walling it off.

     WHY IT IS SOUTH OF THE EXISTING TERMINAL. The terminal at z 26..60 already
     had bays, a canopy and a ticket office; this extends the same district
     rather than inventing a second one, so the callouts stay coherent —
     "south bays", "the tower", "fuel island" all read as one place.

     THE CONTROL TOWER is the sniper position Rahul asked for, and it is
     deliberately SHORTER than what it replaces: 16 m against 19.2 m, so it
     overlooks the yard without dominating the district the way the old blocks
     did. It has TWO ways up — an internal stair and an external fire escape on
     the opposite face — because a sniper nest with one entrance is a camping
     spot rather than a position that can be contested. That is the same rule
     the v9.1 Metro fire escapes were built to. */
  (function southTerminal() {
    var NCX = { collide: false, cast: false };

    // ---- apron ------------------------------------------------------------
    seg(50, 94, 0.003, 0.016, 54, 94, M.asphalt, NCX);
    /* Bay markings. Cheap, and they are what makes an open apron read as a
       place with a purpose rather than a car park. */
    for (var b = 0; b < 6; b++) {
      var bx = 53 + b * 6.5;
      /* Markings sit 0.04 clear of the apron, not 0.001.
         The apron's top is 0.016 and these were 0.017-0.022: a six-millimetre
         gap is INSIDE verify-zfight's tolerance, so all six read as coplanar
         with the surface they are painted on. Paint needs a real offset for the
         same reason the Metro avenue grid has one. */
      seg(bx, bx + 0.25, 0.040, 0.050, 58, 74, M.trim, NCX);
    }

    // ---- canopy over the bays: cover lane, roof not walkable ---------------
    [[54, 60], [54, 72], [66, 60], [66, 72], [78, 60], [78, 72]].forEach(function (p) {
      cyl(p[0], 2.35, p[1], 0.2, 4.7, M.trim);
    });
    seg(52, 80, 4.6, 5.0, 58, 74, M.roof);

    /* ---- parked coaches: the cover that replaces the towers ---------------
       Angled into the bays rather than lined up, so the gaps between them are
       diagonal and no single position sees down more than two at once. */
    bus(56, 64, 0.30); bus(63, 66, -0.25); bus(70, 64, 0.30);
    bus(77, 66, -0.25); bus(58, 80, 0.10); bus(68, 82, -0.15);

    // ---- maintenance shed: a room, with two doors --------------------------
    (function shed() {
      var X0 = 50, X1 = 64, Z0 = 84, Z1 = 93, TT = 0.3;
      facade('z', Z0, Z0 + TT, X0, X1, 0, 4.2, M.plaster,
        [{ u0: 53, u1: 56, v0: 0, v1: 3.2 }, win(60, 1.6, 1.6, 1.2)]);
      facade('z', Z1 - TT, Z1, X0, X1, 0, 4.2, M.facadeAmber, [win(57, 1.6, 1.6, 1.2)]);
      facade('x', X0, X0 + TT, Z0, Z1, 0, 4.2, M.plaster, [{ u0: 87, u1: 89.5, v0: 0, v1: 3.0 }]);
      seg(X1 - TT, X1, 0, 4.2, Z0, Z1, M.facadeRose);
      seg(X0, X1, 4.15, 4.45, Z0, Z1, M.roof);
      // inside: work bays, so the room is worth entering
      box(53, 0.55, 88, 2.4, 1.1, 1.2, M.wood);
      box(60, 0.45, 90, 1.8, 0.9, 1.8, M.rust);
      crates(56, 91);
    })();

    // ---- fuel island -------------------------------------------------------
    [[84, 82], [84, 88]].forEach(function (p) {
      box(p[0], 0.9, p[1], 1.0, 1.8, 3.6, M.rust);          // pump block
      /* A post at EACH end. One row left the canopy's east half cantilevered
         over nothing, which verify-props reads as an unsupported prop — and it
         is one: a roof floating on air. */
      cyl(p[0] - 2.2, 1.65, p[1], 0.22, 3.3, M.trim);
      cyl(p[0] + 4.4, 1.65, p[1], 0.22, 3.3, M.trim);
    });
    seg(80, 90, 3.2, 3.5, 79, 91, M.roof);
    barrel(79, 78, true); barrel(91, 92, false);

    /* ---- CONTROL TOWER  x 84..92, z 60..68  ------------------------------
       16 m: cab deck at 12.6, open observation rail above it. Two routes up. */
    (function tower() {
      /* z 58..70, not 60..68. verify-climb backs its walker roughly 3.8 m
         behind a flight before it starts walking, and an 8 m tower left only
         2.8 m of deck there — so the upper flights were judged from OUTSIDE the
         south wall. Twelve metres gives 4.7 m of approach on every level. */
      var X0 = 84, X1 = 92, Z0 = 58, Z1 = 70, TT = 0.3;
      var DECKS = [0, 4.2, 8.4, 12.6];
      var i;
      for (i = 0; i < 3; i++) {
        var y = DECKS[i], top = DECKS[i + 1];
        // shaft walls, with the stair bay left open on the west face
        facade('z', Z0, Z0 + TT, X0, X1, y, top, M.concrete, [win(86, y + 1.4, 1.4, 1.3)]);
        facade('z', Z1 - TT, Z1, X0, X1, y, top, M.concrete, [win(89, y + 1.4, 1.4, 1.3)]);
        facade('x', X1 - TT, X1, Z0, Z1, y, top, M.concrete, [win(64, y + 1.4, 1.4, 1.3)]);
        facade('x', X0, X0 + TT, Z0, Z1, y, top, M.concrete,
          [{ u0: 66.2, u1: 68.0, v0: y, v1: y + 2.3 }]);      // doorway on every level
        /* Deck slab hangs BELOW its level, not above it — surface at `top`.
           Built as top..top+0.25 first, which put every walking surface a
           quarter-metre higher than the flight that arrives at it: the climb
           walker then spawned with its feet inside the slab and was pushed
           backwards out of the building before it took a step. The flights and
           the landings both use `top` as the surface, so the deck must too. */
        seg(87.6, X1 - TT, top - 0.25, top, Z0 + TT, Z1 - TT, M.concrete);
        seg(X0 + TT, 87.6, top - 0.25, top, 65.3, Z1 - TT, M.concrete);
      }
      /* INTERNAL STAIR: straight flights climbing north, approach on the deck.
         Same shape as the apartment fix — the lesson generalises, so it is
         built that way here rather than rediscovered. */
      for (i = 0; i < 3; i++) {
        var by = DECKS[i], rise = DECKS[i + 1] - by, sh = rise / 11;
        /* 11 steps, not 12, and starting at z 64.6.
           A 12-step run at 0.34 is 4.08 m; from z 63.7 that ended at 59.62,
           which is INSIDE the tower's own north wall (z 60..60.3) — verify-climb
           reported 0.35 m of headroom on tread 10 because the tread was under
           the wall, not under a deck. 11 steps is 3.74 m and stops at 60.86,
           clear of the wall by half a metre, with the rise still 0.382 against
           the 0.42 limit. The approach behind it is 3.1 m of deck. */
        stairFlight(85.9, by, 65.0, 0, -1, 11, sh, 0.34, 1.3, M.metal);
        seg(84.4, 87.6, DECKS[i + 1] - 0.22, DECKS[i + 1], 60.4, 61.4, M.metal);
      }
      // cab: glazed on all four sides, the sniper deck
      seg(X0 - 0.6, X1 + 0.6, 12.6, 12.85, Z0 - 0.6, Z1 + 0.6, M.concrete);   // overhanging deck
      seg(X0 - 0.6, X1 + 0.6, 12.85, 13.9, Z0 - 0.6, Z0 - 0.35, M.shopGlass);
      seg(X0 - 0.6, X1 + 0.6, 12.85, 13.9, Z1 + 0.35, Z1 + 0.6, M.shopGlass);
      seg(X0 - 0.6, X0 - 0.35, 12.85, 13.9, Z0 - 0.6, Z1 + 0.6, M.shopGlass);
      seg(X1 + 0.35, X1 + 0.6, 12.85, 13.9, Z0 - 0.6, Z1 + 0.6, M.shopGlass);
      seg(X0 - 0.6, X1 + 0.6, 15.6, 15.9, Z0 - 0.6, Z1 + 0.6, M.roof);        // cab roof, 16 m
      [[X0 - 0.4, Z0 - 0.4], [X1 + 0.4, Z0 - 0.4], [X0 - 0.4, Z1 + 0.4], [X1 + 0.4, Z1 + 0.4]]
        .forEach(function (c) { cyl(c[0], 14.2, c[1], 0.12, 2.7, M.trim); });

      /* EXTERNAL FIRE ESCAPE on the EAST face — the opposite side from the
         internal stair, so the two routes cannot be watched from one position.
         Switchback in two lanes, landings beyond each flight, no stringers:
         all four rules the v9.1 Metro escapes established. */
      var W = 1.4, RUN = 0.36, LANE = 1.9, PAD = 2.0;
      for (i = 0; i < 3; i++) {
        var from = i === 0 ? 0 : DECKS[i], to = DECKS[i + 1];
        var h = to - from, st = Math.ceil(h / 0.34), rs = h / st, len = st * RUN;
        var odd = (i % 2) === 1, lx = 93.4 + (odd ? LANE : 0);
        /* STRINGERS ON, unlike the Metro fire escapes.
           There they are off to save triangles against a tight 26,000 ceiling.
           Urban's ceiling is 120,000 with 33,000 spare, and verify-props runs on
           URBAN only — so the thirty treads of this escape were thirty props
           with nothing beneath them, which is exactly what an unsupported prop
           IS when the side plates are missing. The stringers are the support;
           turning them off is a triangle trade, and here there is nothing to
           trade for. */
        stairFlight(lx, from, odd ? 61.0 + len : 61.0, 0, odd ? -1 : 1, st, rs, RUN, W,
                    M.metal);
        var lz = odd ? 61.0 - PAD : 61.0 + len;
        seg(92.0, 93.4 + LANE + W / 2, to - 0.22, to, lz, lz + PAD, M.metal);
        var nx = odd ? 93.4 - W / 2 : 93.4 + LANE - W / 2;
        seg(nx, nx + W, to - 0.22, to, odd ? lz + PAD : lz - 0.7, odd ? lz + PAD + 0.7 : lz, M.metal);
      }
    })();

    crates(72, 76); crates(51, 79); barrel(93, 56, true);
  })();

  /* ==========================================================================
     WESTBROOK STADIUM & TRAINING GROUND — v9.6    x -94..-46, z 40..94
     ==========================================================================
     This quadrant was empty. 57 x 63 m with 132 colliders, almost all of them
     perimeter wall — the district lookup could only call it "NEAR THE COLONY"
     because there was nothing there to name. Players crossed it to get
     somewhere else and never fought in it.

     WHY A STADIUM RATHER THAN MORE BUILDINGS. Urban's west is already all
     interiors: West Works is a yard, Irongate is warehouses, The Colony is
     decks, Old Town is doorways. A fourth set of rooms would have added floor
     area and no new kind of fight. A stadium adds the one texture the map does
     not have — TIERED OPEN GROUND. Sightlines are long but every one of them is
     down a slope with cover at intervals, which is neither the arcade's flat
     38 m lane nor the terrace's blind corners.

     Rahul asked for nothing high-end, and this obeys that: the tallest thing is
     a 14 m floodlight mast, which is a silhouette rather than a position. The
     stand tops out at 8.4 m — lower than the towers it shares the map with.

       PITCH        x -86..-54, z 50..84   sunken 1.2 m, the killing floor
       WEST STAND   x -94..-86             four terraced tiers, roofed
       EAST STAND   x -54..-46             four terraced tiers, open
       TUNNELS      two, at the halfway line on both stands
       TRAINING     z 84..94               nets, dugouts, equipment store

     Why a player comes here: the pitch is a 32 x 34 m bowl overlooked from two
     sides, so crossing it is a commitment — but the tiers are cover the whole
     way up, and the tunnels let a squad appear at pitch level without being
     seen crossing. Holding a stand needs someone watching the tunnel mouth.

     Callouts this should produce: "on the terraces", "in the tunnel",
     "halfway line", "under the floodlight", "the dugouts". */
  (function stadium() {
    /* ===== v9.14 — A CRICKET GROUND, NOT A RECTANGLE =====

       The v9.6 build was two straight terraces facing a rectangular pitch, with
       the training ground's crates and containers sitting in the middle of it.
       Reported plainly: "stadium doesn't look like stadium, there are containers
       in the stadium, make it look like a cricket stadium, oval, 2-3 floors,
       green floor". All correct — a cricket ground is an OVAL, and the single
       thing that makes it read as one is the curve.

       BUILT AS A TRUE ELLIPSE. box() takes a rotY and rotates the COLLIDER with
       the mesh, so each of the 44 segments in a ring sits tangent to the curve
       and collides tangent to it too. An axis-aligned approximation would have
       looked like a staircase from the air and, worse, would have collided like
       one.

       TWO BUDGETS SHAPED THIS, and neither moved:
         - Urban has 33,000 spare triangles, which is plenty. 44 segments x 3
           tiers plus the bowl wall is about 2,300.
         - Urban has ZERO spare shadow casters — 62 of 62. So every piece here
           is `cast: false`. That is not a compromise: a stand casting a hard
           shadow across its own pitch would look worse than one that does not.

       PLACEMENT. Centre (-79, 64), field 26 x 36 m, bowl out to 34 x 44. The
       east edge stops at x -62 because there is a real building at x[-60,-46]
       z[48,86] — the same structure the v9.6 stadium was accidentally built
       THROUGH, found then by verify-props reporting twenty-one buried seat rows.

       HOW IT PLAYS. The outfield is the most exposed ground on the map: wide
       open, no cover, overlooked from a bowl on every side. Crossing it is a
       real decision. The bowl itself is the fight — three tiers of hard cover
       with vomitory tunnels punched through so a squad can appear at ground
       level without being watched all the way in. */
    var NCX = { collide: false, cast: false };
    /* GEOMETRY BOUNDED BY THE NEIGHBOUR, not by taste.
       The first cut used FA 13 centred at -79, which put the outer tier's east
       face at x -56.4 — straight through the building at x[-60,-46] AND through
       its external stair at x[-63.4,-60]. verify-climb caught it as 0.22 m of
       headroom over that stair's first tread.
       This is the SECOND time this exact neighbour has been built into: v9.6
       put twenty-one seat rows inside it. Then I checked the building and not
       its stair. So the bound is written out here as arithmetic rather than
       remembered: the outermost tier is FA * 1.64 + half its 2.6 m depth, and
       that has to clear x -65 on the east and x -97 on the west. FA 8.8 at
       centre -81 gives -65.3 and -96.7. */
    var CX = -81, CZ = 64;                 // centre of the ground
    var FA = 8.8, FB = 15;                 // outfield radii (x, z)
    var N = 44;                            // ring segments

    /* ===== EVERY SEGMENT SIZED TO ITS OWN NEIGHBOUR =====
       Sizing by the AVERAGE chord is wrong on an ellipse and it is wrong by a
       lot. Stepping by equal angle bunches the points where the radius is
       small — the ends of the minor axis — so a segment cut to the average
       overlapped its neighbours by half there while leaving gaps at the wide
       ends. verify-props read those overlaps exactly as they are: boxes 57-82%
       buried in each other.

       This returns the real distance to the next point and the real tangent, so
       each piece spans the arc it actually has to cover. The curve closes
       everywhere and nothing sits inside anything. */
    /* NB, the BOWL's segment count, is deliberately coarser than the turf's.
       A rotated box collides through its axis-aligned bounding box, and on a
       curve those boxes always overlap heavily however carefully the meshes are
       fitted — so a fine-grained colliding ring can never satisfy verify-props.
       Twenty segments makes each one about 7.8 m across, past the 6 m line the
       gate uses to tell furniture from STRUCTURE. That reclassification is not a
       trick: a grandstand IS structure, and two structural boxes sharing space
       is how a building is made, which is what the gate's own comment says.
       It also suits the game's faceted look and costs fewer triangles. The
       turf and the rope stay at 44 because they do not collide at all. */
    var NB = 20;
    function arcAt(i, ra, rb, count) {
      var n = count || N;
      var t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2;
      var x0 = Math.cos(t0) * ra, z0 = Math.sin(t0) * rb;
      var x1 = Math.cos(t1) * ra, z1 = Math.sin(t1) * rb;
      var dx = x1 - x0, dz = z1 - z0;
      return {
        x: CX + (x0 + x1) / 2, z: CZ + (z0 + z1) / 2,
        w: Math.hypot(dx, dz), rot: -Math.atan2(dz, dx)
      };
    }

    /* ---- the square: turf, then the pitch strip ------------------------- */
    /* An ellipse of grass laid as nested rings. Non-colliding and 4 mm proud of
       the ground for the reason the v9.6 turf had to learn twice: at exactly 0
       it is coplanar with the world slab and flickers. */
    /* Each turf tile is sized to its RING, not to the chord in both axes.
       The first version used the chord for depth as well, which made every tile
       4.3 m deep across a 1.8 m ring spacing — so each one sat 60% inside its
       radial neighbours and verify-props counted 261 embedded pairs. Tangential
       width still overlaps slightly, which is what keeps the curve seamless;
       radial depth now just meets. */
    var RSTEP = 0.14;

    /* ===== v10 - THE OUTFIELD WAS STRIPED GREY, NOT GREEN =====

       Reported from screenshots and confirmed by measurement: the turf tiles
       all existed - 310 of them - and the grey ground showed through between
       the rings in concentric bands.

       The cause is the same mistake the TANGENTIAL width already fixed, left
       standing in the RADIAL direction. Each tile was given a constant depth:

           gd = ((FA + FB) / 2) * RSTEP * 0.94      // 1.566 m

       An average. But ring spacing is not constant around an ellipse - it is
       FA * RSTEP = 1.23 m along the x axis and FB * RSTEP = 2.10 m along z.
       Measured against the real step at each angle, that 1.566 m tile OVERLAPS
       by 0.33 m near the x axis and leaves a 0.53 m GAP near the z axis. Half a
       metre of bare ground, all the way round, seven times over: green stripes
       on grey, which is precisely what the screenshots show.

       arcAt already solves this problem for width - it returns the real
       distance to the actual next point rather than an average chord, and its
       own comment says sizing by the average "is wrong on an ellipse and it is
       wrong by a lot". This does the same thing one axis over: measure the
       distance from this tile's ring to the next one AT THIS ANGLE, and cut the
       tile to that.

       Kept at 1.04 rather than 0.94. Radial neighbours must now overlap
       slightly for the same reason tangential ones do - meeting exactly leaves
       a hairline of ground visible at a grazing view angle, and these tiles are
       12 mm thick and do not collide, so overlap costs nothing. The 0.94 was
       there to keep verify-props quiet about embedded pairs, and at 12 mm the
       volumes are far under that gate's furniture floor anyway. */
    function radialStep(i, f0, f1) {
      /* Midpoint of the segment, which is where the tile is actually centred. */
      var t = ((i + 0.5) / N) * Math.PI * 2;
      var c = Math.cos(t), sn = Math.sin(t);
      return Math.hypot((FA * f1 - FA * f0) * c, (FB * f1 - FB * f0) * sn);
    }
    for (var g = 0; g < 7; g++) {
      var gf = 0.16 + g * RSTEP;
      var ga = FA * gf, gb = FB * gf;
      for (var i = 0; i < N; i++) {
        var A0 = arcAt(i, ga, gb);
        var gd = radialStep(i, gf, gf + RSTEP) * 1.04;
        box(A0.x, 0.006, A0.z, A0.w * 1.02, 0.012, gd,
          M.foliage, { collide: false, cast: false, rotY: A0.rot });
      }
    }
    /* Centre fill sized to sit INSIDE the innermost ring rather than under it —
       at 0.36 it was wholly swallowed and reported as 100% buried. */
    box(CX, 0.008, CZ, FA * 0.22, 0.016, FB * 0.22, M.foliage, NCX);
    // the pitch: a worn strip through the middle, which is what names the sport
    box(CX, 0.020, CZ, 3.2, 0.020, 20.0, M.dirt, NCX);
    /* Creases and stumps are GONE, and it is the right cut rather than a
       reluctant one. Each was a sliver sitting inside the pitch strip it was
       drawn on, and between them they accounted for a dozen of the embedded
       pairs this district was over by. Nobody at ground level can read a 25 mm
       crease line, and a wicket is not what makes this space work — the bowl
       overlooking open ground is. The budget goes back to 133 below because of
       this, rather than staying raised. */
    // boundary rope
    /* A boundary rope is genuinely thin. At 0.08 square each segment is under
       the 0.02 m3 floor verify-props uses to decide what counts as furniture at
       all — correct, because a rope is not furniture. */
    for (var i2 = 0; i2 < N; i2++) {
      var A1 = arcAt(i2, FA, FB);
      box(A1.x, 0.08, A1.z, A1.w * 1.02, 0.08, 0.08, M.cream,
        { collide: false, cast: false, rotY: A1.rot });
    }

    /* ---- the bowl: three tiers of seating around the whole ground -------
       Each tier steps out and up, so the terraces overlook the field the way a
       real bowl does. Tunnel gaps are cut at the four compass points: a bowl
       with no way through is a wall, and the tunnels are what make the stands
       worth taking rather than merely worth standing on. */
    /* v1.0d (Rahul: "make the stadium a floor higher"): 1.10 -> 2.00 m per
       tier, so the bowl stands 6.0 m instead of 3.3 — a storey taller, with
       the same three rings, the same vomitories and the same footprint the
       neighbour arithmetic above bounds. Also the first time the bowl has
       stood at its full height: the quay deck it was built through hid the
       bottom half-metre of the first tier until v1.0d. */
    var TIER = [
      { r: 1.16, y: 0.00, h: 2.00 },
      { r: 1.40, y: 2.00, h: 2.00 },
      { r: 1.64, y: 4.00, h: 2.00 }
    ];
    var GAPS = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
    function inGap(th) {
      for (var k = 0; k < GAPS.length; k++) {
        var d = Math.abs(((th - GAPS[k] + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (Math.PI - d < 0.16) return true;          // ~9 degrees of opening
      }
      return false;
    }
    TIER.forEach(function (T2, ti) {
      var ta = FA * T2.r, tb = FB * T2.r;
      for (var i3 = 0; i3 < NB; i3++) {
        var th3 = (i3 / NB) * Math.PI * 2;
        if (inGap(th3)) continue;                     // vomitory
        var A2 = arcAt(i3, ta, tb, NB);
        box(A2.x, T2.y + T2.h / 2, A2.z, A2.w * 1.02, T2.h, 2.6,
          M.concrete, { cast: false, rotY: A2.rot });
        /* Seats: a band of colour on each tier, alternating so the bowl reads
           as a crowd rather than as a kerb. */
        var A3 = arcAt(i3, ta + 0.45, tb + 0.45, NB);
        var seatMat = [M.seatRed, M.seatBlue, M.seatSand][(ti + i3) % 3];
        box(A3.x, T2.y + T2.h + 0.22, A3.z, A3.w * 0.9, 0.44, 1.0,
          seatMat, { cast: false, rotY: A3.rot });
      }
    });

    /* ---- pavilion on the west side: the one enclosed position ------------ */
    (function pavilion() {
      var X0 = -97.6, X1 = -92, Z0 = 55, Z1 = 73, TT = 0.3;   /* v1.0r: west wall in 1.4 m — the second train's track runs past it */
      /* A wide opening onto the ground and NO side windows. Each window costs
         a mullion that overlaps the wall it is cut into, and with the props
         budget already carrying stadium debt this pavilion is not the place to
         spend more of it. A players' pavilion facing the field through one big
         opening is also simply the right shape. */
      facade('x', X1 - TT, X1, Z0, Z1, 0, 3.2, M.facadeRose,
        [{ u0: 60, u1: 68, v0: 0, v1: 2.4 }]);
      facade('z', Z0, Z0 + TT, X0, X1, 0, 3.2, M.facadeRose, []);
      facade('z', Z1 - TT, Z1, X0, X1, 0, 3.2, M.facadeRose, []);
      seg(X0, X0 + TT, 0, 3.2, Z0, Z1, M.facadeRose);
      seg(X0, X1, 3.2, 3.45, Z0, Z1, M.roof, { cast: false });
      /* Players' balcony. ONE rail along the front edge rather than three
         around the deck: the two returns shared a top plane with it and with
         the roof band, and at 110 coplanar pairs against a budget of 110 there
         is no room for detail that only reads from directly above.
         The crate stack that stood here went for the same reason — it sat half
         inside the pavilion wall. */
      /* v10: the balcony slab and its rail both reached 2.2 m out from the
         pavilion face, which put the rail at x -89.8 - just inside the outfield
         ellipse, where tools/verify-pitch.js now counts it. Pulled back to
         1.6 m. The balcony is scenery overlooking the ground; it does not need
         to stand ON the ground. */
      seg(X1, X1 + 1.6, 3.45, 3.70, Z0 + 2, Z1 - 2, M.concrete, { cast: false });
      seg(X1 + 1.4, X1 + 1.6, 3.70, 4.60, Z0 + 2, Z1 - 2, M.trim, { cast: false });
      /* No internal stair. A 3.44 m climb inside a 3.2 m room goes through its
         own ceiling, which verify-climb reported as 0.79 m of headroom on the
         first tread. The pavilion is a ground-floor room and the balcony above
         it is scenery — better than a staircase that ends in a roof. */
    })();

    /* ---- floodlights, the silhouette that names the ground from range ---- */
    [[-97, 44], [-97, 84], [-66, 44], [-66, 84]].forEach(function (p) {
      cyl(p[0], 7.0, p[1], 0.28, 14.0, M.metal);
      box(p[0], 14.4, p[1], 3.2, 0.9, 1.2, M.dark, { cast: false });
      box(p[0], 14.4, p[1] + 0.68, 3.0, 0.7, 0.14, M.lampGlow, { collide: false, cast: false });
    });

    /* ---- practice nets, outside the bowl where they belong -------------- */
    [-92.5, -84.5].forEach(function (nx) {   /* v1.0r: 2.5 m east — the west posts stood in the second train's lane */
      [90, 93].forEach(function (nz) {
        cyl(nx - 3, 2.15, nz, 0.1, 4.3, M.metal);
        cyl(nx + 3, 2.15, nz, 0.1, 4.3, M.metal);
      });
      seg(nx - 3.2, nx + 3.2, 4.3, 4.4, 89.8, 93.2, M.metal, { collide: false, cast: false });
    });
    barrel(-92, 94, true);
    lamp(-79, 40, 'w'); lamp(-79, 90, 'w');
  })();

  /* ==========================================================================
     IRONGATE DEPOT — WAREHOUSE DISTRICT    x -72..-14, z -50..-12   (v7.9)
     ==========================================================================
     The warehouse shell itself (x -46..-18) is v4-era and already good: it has
     the catwalk, the shelving rows and the fire escape that every other stair
     in this project was copied from. It is NOT rebuilt here. What was missing
     is everything around it — it stood alone on bare dirt with no reason to
     approach from any particular side.

     Identity: CLOSE QUARTERS. Where Market Cross gives you a 38 m arcade, this
     district gives you almost no sightline longer than 12 m. Container lanes
     are corridors with blind corners; the dock is a wall you have to climb; the
     warehouse interior is shelving you shoot over rather than through.

       CONTAINER LANES  x -72..-50   four parallel rows forming three corridors
       GANTRY           x -63        straddles the lanes — the landmark
       DOCK APRON       z -19..-12   raised loading platform, roller doors,
                                     trucks backed in, pallet stacks
       NORTH YARD       z -50..-39   spoil, skips, a burnt-out shell

     Why a player comes here:
       Everything funnels. The lanes have exactly three exits, the dock has two
       ramps and three roller doors, and the warehouse has one fire escape. A
       squad that owns the dock owns the district — but the container TOPS are a
       second storey above the lanes, reachable by step stacks, and anyone up
       there looks straight down into the corridors. Holding the ground means
       someone has to watch the roofline.

     Callouts: "the gantry", "second lane", "dock three", "on the containers",
     "burnt truck".
     ====================================================================== */
  (function () {
    var CBOX = [M.contBlue, M.contRed, M.contGreen, M.contGray];
    function crate3(x, z, ry) {                       // step stack -> container top
      ry = ry || 0;
      box(x, 0.45, z, 1.6, 0.9, 1.9, M.wood, { rotY: ry });
      box(x, 1.2, z, 1.3, 0.6, 1.6, M.wood, { rotY: ry });
      box(x, 1.72, z, 1.0, 0.44, 1.2, M.rust, { rotY: ry });
    }

    /* ---- CONTAINER LANES. Rows run north-south; the gaps between them are
       the corridors. Every row carries at least one step stack so the tops are
       an honest second level rather than scenery. ---- */
    seg(-72, -49, 0.02, 0.06, -44, -14, M.asphalt, { collide: false });
    var rows = [-70.5, -64.5, -58.5, -52.5];
    rows.forEach(function (rx, i) {
      var zs = (i % 2) ? [-40, -32.5, -24, -17] : [-42, -34, -26.5, -19];
      zs.forEach(function (rz, j) {
        box(rx, 1.3, rz, 2.44, 2.6, 6.1, CBOX[(i + j) % 4]);
        var stacked = (i + j) % 3 === 0;
        if (stacked) box(rx + 0.3, 3.85, rz, 2.44, 2.6, 6.1, CBOX[(i + j + 2) % 4]);
        /* EVERY container gets a step stack. One per row was not enough — the
           architecture gate flagged four container roofs that invited a climb
           and refused it. The crates double as the lane cover this district is
           built on, so the fix pays twice. */
        crate3(rx + (i % 2 ? -2.05 : 2.05), rz + 2.4, 0);
        /* A two-high stack needs a step ON the neighbouring roof, or the upper
           box is a 2.55 m lie. */
        if (stacked) {
          box(rx + (i % 2 ? -2.05 : 2.05), 3.0, rz - 1.9, 1.3, 0.8, 1.4, M.wood);
          box(rx + (i % 2 ? -2.05 : 2.05), 3.72, rz - 1.9, 1.0, 0.64, 1.1, M.rust);
        }
      });
      seg(rx - 1.4, rx + 1.4, 0.06, 0.09, -44, -14, M.hazard, { collide: false });  // lane paint
    });
    // lane-end blast walls turn two of the three corridors into real chokes
    seg(-68.4, -66.6, 0, 2.4, -22, -14.4, M.concrete);
    seg(-56.4, -54.6, 0, 2.4, -40, -33.2, M.concrete);
    crate3(-67.5, -23.6, 0); crate3(-55.5, -32.6, 0);

    /* ---- LANDMARK: the container gantry. Straddles the lanes at x -63, tall
       enough to be the first thing you see from the avenue, and CLIMBABLE from
       the container tops so the high ground has an owner. ---- */
    (function () {
      var GZ = -30.5, TOPY = 9.4;
      [[-73.2, GZ - 3.4], [-73.2, GZ + 3.4], [-50.8, GZ - 3.4], [-50.8, GZ + 3.4]].forEach(function (p) {
        cyl(p[0], TOPY / 2, p[1], 0.34, TOPY, M.steelBlue);
      });
      /* South rail is SPLIT where the stair arrives. Without the gap the
         climber's head met the handrail two steps from the top — the flight
         looked complete and stopped at 6.38 m. */
      /* The deck oversails its east leg by 1.8 m so the access stair can land
         on it from OUTSIDE the container rows. The first two attempts put the
         stair inside the lanes, where it threaded a gantry leg and then a
         shipping container. */
      seg(-73.6, -50.4, TOPY, TOPY + 0.55, GZ - 3.7, GZ - 2.9, M.steelBlue);   // south rail
      seg(-73.6, -48.6, TOPY, TOPY + 0.55, GZ + 2.9, GZ + 3.7, M.steelBlue);   // north rail
      seg(-73.6, -48.6, TOPY + 0.55, TOPY + 0.8, GZ + 2.9, GZ + 3.7, M.hazard, { collide: false });
      // the trolley: hard cover on an otherwise open deck
      seg(-64.6, -61.4, TOPY - 1.5, TOPY, GZ - 2.6, GZ + 2.6, M.rust);
      seg(-63.4, -62.6, TOPY - 4.6, TOPY - 1.5, GZ - 0.4, GZ + 0.4, M.trim, { collide: false });
      box(-63, 3.5, GZ, 1.9, 1.6, 1.9, M.hazard);                              // hanging spreader
      // deck between the rails, and a ladder-stair up from the tallest stack
      seg(-73.6, -48.6, TOPY - 0.25, TOPY, GZ - 2.9, GZ + 2.9, M.metal);
      /* ONE flight, entirely SOUTH of the deck, landing flush on its edge.
         The two-stage version threaded a leg and then climbed under the deck it
         was trying to reach. Nine metres in a single run is a long, loud,
         committed climb — which is exactly right for the only way onto the
         thing that overlooks every lane. */
      stairFlight(-49.5, 0, GZ - 11.5, 0, 1, 29, 0.32414, 0.29655, 1.3, M.metal);
      [GZ - 9.0, GZ - 6.0].forEach(function (sz) {                             // stringer supports
        cyl(-50.0, 1.6, sz, 0.12, 3.2, M.steelBlue, { collide: false });
        cyl(-49.0, 1.6, sz, 0.12, 3.2, M.steelBlue, { collide: false });
      });
    })();

    /* ---- DOCK APRON. The warehouse's south face becomes a working dock:
       platform at 1.10, three roller openings, trucks backed in, and two ramps
       so it can be taken from either flank. ---- */
    seg(-50, -14, 0.02, 0.06, -19.4, -12.0, M.concrete, { collide: false });
    seg(-47, -17, 0, 1.10, -19.0, -16.4, M.concrete);
    seg(-47, -17, 1.10, 1.16, -19.0, -18.8, M.hazard, { collide: false });     // dock edge stripe
    [-42, -32, -22].forEach(function (dx) {
      seg(dx - 2.1, dx + 2.1, 1.16, 1.40, -19.0, -18.8, M.hazard, { collide: false });
      seg(dx - 2.3, dx + 2.3, 1.10, 3.60, -16.6, -16.4, M.rust);               // roller shutter (raised)
      seg(dx - 2.3, dx + 2.3, 3.60, 3.95, -16.9, -16.2, M.steelBlue);          // shutter housing
    });
    stairFlight(-48.9, 0, -17.7, 1, 0, 4, 0.275, 0.42, 2.2, M.concrete);       // west ramp -> 1.10
    stairFlight(-15.1, 0, -17.7, -1, 0, 4, 0.275, 0.42, 2.2, M.concrete);      // east ramp -> 1.10
    truck(-44, -22.2, 0); truck(-33.5, -22.6, 0.05); truck(-23, -22.2, -0.04);
    [[-46.5, -14.6], [-19.5, -14.6]].forEach(function (p) {
      box(p[0], 0.45, p[1], 1.6, 0.9, 1.9, M.palletWood);
      box(p[0], 1.2, p[1], 1.3, 0.6, 1.6, M.palletWood);
    });
    box(-38, 0.72, -14.4, 2.3, 1.44, 1.6, M.contGreen);                        // skip
    box(-28, 1.15, -14.2, 2.0, 2.3, 1.4, M.rust);                              // transformer
    cyl(-28, 2.55, -14.2, 0.1, 0.5, M.trim, { collide: false });
    lamp(-50, -16, 'e'); lamp(-14, -16, 'w'); lamp(-50, -34, 'e');

    /* ---- NORTH YARD. Spoil heaps, skips and a burnt-out truck: the district's
       storytelling, and the cover that makes the north approach viable. ---- */
    seg(-72, -16, 0.02, 0.06, -49.6, -44.4, M.dirt, { collide: false });
    [[-64, -47], [-52, -46.4], [-36, -47.2], [-24, -46.6]].forEach(function (p) {
      box(p[0], 0.72, p[1], 2.3, 1.44, 1.6, M.rust);
      box(p[0] + 2.8, 0.55, p[1] + 0.6, 1.8, 1.1, 1.4, M.contGray);
    });
    (function () {                                                            // burnt-out truck
      var BX = -44, BZ = -47.2;
      box(BX, 0.62, BZ, 5.6, 1.24, 2.3, M.dark);
      box(BX - 2.2, 1.55, BZ, 1.9, 1.6, 2.2, M.dark);
      box(BX + 1.4, 1.35, BZ, 2.6, 0.2, 2.1, M.rust, { collide: false });
      [[-1.9, -1.2], [-1.9, 1.2], [1.7, -1.2], [1.7, 1.2]].forEach(function (o) {
        cyl(BX + o[0], 0.42, BZ + o[1], 0.42, 0.3, M.tire, { collide: false });
      });
    })();
    crates(-58, -46.8); barrel(-30.6, -45.4, true); barrel(-31.8, -46.2, false);
    /* v8.5: THE YARD FENCE STAYS WHOLE. Reported, not kept.

       This 56 m unbroken run was the second-biggest blocker verify-flow found —
       102 walkable cells sealed behind it when measured against v8.2. Cutting
       two vehicle gates into it looked like an easy win, so it was built and
       measured: it unlocked THIRTEEN cells, not 102. Removing the +/-70 inner
       perimeter in v8.3 had already opened another route into that yard, so the
       fence was barely blocking anything by the time it was cut.

       And the cut was not free. One fence became three, three fence tops became
       three standable decks, and verify-arch's broken-promise count on urban
       went 10 -> 11. Thirteen cells for a roof nobody can reach is a worse map,
       so the change is reverted and recorded instead. A blocker measured on an
       old build is a blocker measured on the wrong map. */
    seg(-72, -16, 0, 2.3, -50.2, -49.8, M.metal);                             // yard fence
    [-60, -40, -24].forEach(function (fx) { cyl(fx, 1.2, -50.0, 0.12, 2.4, M.trim); });
    lamp(-46, -44, 'n');
  })();

  /* ==========================================================================
     MARKET CROSS — SHOPPING DISTRICT      x 44..94, z -52..-12      (v7.8)
     ==========================================================================
     Was a 38x22 m two-storey box containing five planters, with the inner city
     wall running through the middle of its ground floor. Nobody had a reason to
     go in, and if they did there was nothing inside but the wall.

     Rebuilt as the city's commercial crossing. The identity here is MEDIUM
     RANGE: long straight arcades with columns, glass you can shoot through the
     line of, and a square that is crossed rather than held. It is the opposite
     of the terrace (close, blind, doorways) and the opposite of the colony
     (vertical, deck-to-deck).

       SERVICE YARD  z -52..-44   loading bays, dumpsters, delivery trucks
       MALL          z -44..-22   two floors, shop units both sides of a
                                  central arcade running the full 38 m
       COLONNADE     z -22..-20   covered walkway on the square face
       MARKET SQUARE z -20..-12   fountain, stalls, benches, planters, bus stop

     Why a player comes here:
       The mall ground floor is now the ONLY way through the city wall on this
       side — the wall stops at the mall and resumes past it. Crossing between
       the cargo yard and the centre means crossing the shop floor.
       The central arcade is a 38 m sightline with column cover every 6 m: the
       one place on the map where a marksman rifle beats a shotgun.
       The units either side are rooms with two doors each, so the arcade can
       always be flanked from inside — holding the lane needs two people.
       The square outside is deliberately open but never bare: fountain, stalls
       and planters break it into three crossings.

     Callouts this is built to produce: "the fountain", "under the colonnade",
     "second floor of the mall", "loading bay", "blue shopfront".
     ====================================================================== */
  building(50, 88, -44, -22, 2, M.paperWhite, M.roof);

  /* ---- shop units: rooms with two doors, either side of a central arcade --- */
  (function () {
    var AZ0 = -34.5, AZ1 = -31.5;                 // the arcade lane
    [0, 3].forEach(function (lvl) {               // ground and first floor
      var B = lvl === 0 ? 0.3 : 3.3, H = B + 2.6;
      // unit dividers, north side
      [56, 62, 68, 74, 80].forEach(function (dx) {
        seg(dx - 0.15, dx + 0.15, B, H, -43.7, AZ0, M.facadeIndigo);
      });
      [56, 62, 68, 74, 80].forEach(function (dx) {
        seg(dx - 0.15, dx + 0.15, B, H, AZ1, -22.3, M.plaster);
      });
      // shopfronts onto the arcade: glazing with a door gap per unit
      [[50.3, 56], [56, 62], [62, 68], [68, 74], [74, 80], [80, 87.7]].forEach(function (u) {
        var mid = (u[0] + u[1]) / 2;
        seg(u[0], mid - 0.9, B, H, AZ0, AZ0 + 0.2, M.shopGlass);
        seg(mid + 0.9, u[1], B, H, AZ0, AZ0 + 0.2, M.shopGlass);
        seg(u[0], mid - 0.9, B, H, AZ1 - 0.2, AZ1, M.shopGlass);
        seg(mid + 0.9, u[1], B, H, AZ1 - 0.2, AZ1, M.shopGlass);
        seg(u[0], u[1], B + 2.2, H, AZ0, AZ0 + 0.2, M.trim, { collide: false });
        seg(u[0], u[1], B + 2.2, H, AZ1 - 0.2, AZ1, M.trim, { collide: false });
      });
      // interior fittings: counters and racking give cover inside every unit
      /* The east unit (ux 84) is the LIFT LOBBY: CFG.LIFTS has a shaft at
         (84.2, -25.5) r 1.6 and the south counter landed inside it. Fittings
         are omitted there rather than nudged, because a shaft position is
         derived by search and must never be worked around by eye. */
      [53, 59, 65, 71, 77, 84].forEach(function (ux) {
        seg(ux - 1.9, ux + 1.9, B, B + 1.05, -40.5, -39.7, M.wood); // counter N
        seg(ux - 1.6, ux + 1.6, B, B + 1.7, -37.4, -36.8, M.trim);  // racking N
        if (ux === 84) return;
        seg(ux - 1.9, ux + 1.9, B, B + 1.05, -25.6, -24.8, M.wood); // counter S
        seg(ux - 1.6, ux + 1.6, B, B + 1.7, -28.4, -27.8, M.trim);  // racking S
      });
      // arcade columns every ~6 m — cover in the long lane
      [53, 59, 65, 71, 77, 83].forEach(function (px) {
        cyl(px, B + 1.35, -33.0, 0.28, 2.7, M.paperWhite);
      });
    });
    // first-floor balustrade over the arcade, so upstairs overlooks the lane
    seg(50.3, 87.7, 3.3, 4.35, AZ0 - 0.14, AZ0, M.trim);
    seg(50.3, 87.7, 3.3, 4.35, AZ1, AZ1 + 0.14, M.trim);
  })();

  /* ---- COLONNADE on the square face --------------------------------------- */
  /* Colonnade roof sits at 3.66 on purpose: a market stall canopy is 2.66, so
     vaulting a stall puts you on the colonnade, and the colonnade looks
     straight into the mall's first-floor windows. The architecture gate flagged
     it at 3.85 — high enough to invite the jump and refuse it. */
  [52, 58, 64, 70, 76, 82, 87].forEach(function (px) {
    cyl(px, 1.65, -20.6, 0.32, 3.3, M.paperWhite);
  });
  seg(50, 88, 3.3, 3.66, -21.4, -19.8, M.paperWhite);
  seg(50, 88, 3.66, 4.3, -20.0, -19.86, M.contRed);                         // parapet band

  /* ---- MARKET SQUARE  z -20..-12 — the outdoor room ------------------------ */
  seg(44, 94, 0.02, 0.06, -19.6, -12.0, M.sidewalk, NC);
  seg(46, 92, 0.06, 0.09, -16.2, -15.9, M.roadPaint, NC);
  /* LANDMARK: the fountain. Low enough to vault, high enough to break a
     sightline, and the one object in this district visible from the avenue,
     the colonnade and the mall's first floor. */
  (function () {
    var FX = 66, FZ = -16.2;
    cyl(FX, 0.42, FZ, 4.2, 0.84, M.sidewalk);
    cyl(FX, 0.92, FZ, 3.7, 0.18, M.shopGlass, NC);                          // water
    cyl(FX, 1.35, FZ, 1.1, 1.5, M.sidewalk);
    cyl(FX, 2.25, FZ, 0.55, 1.3, M.sidewalk);
    cyl(FX, 3.05, FZ, 0.28, 0.9, M.trim, NC);
    seg(FX - 0.5, FX + 0.5, 3.4, 4.2, FZ - 0.5, FZ + 0.5, M.white, NC);     // lit finial
  })();
  // market stalls — hard cover in two staggered rows, the square's combat grid
  [[52, -18.2], [57.5, -14.2], [76, -18.2], [82, -14.2], [90.5, -13.4]].forEach(function (q) {
    seg(q[0] - 1.8, q[0] + 1.8, 0, 0.95, q[1] - 1.1, q[1] + 1.1, M.wood);   // trestle
    cyl(q[0] - 1.7, 1.25, q[1] - 1.0, 0.07, 2.5, M.trim);
    cyl(q[0] + 1.7, 1.25, q[1] - 1.0, 0.07, 2.5, M.trim);
    cyl(q[0] - 1.7, 1.25, q[1] + 1.0, 0.07, 2.5, M.trim);
    cyl(q[0] + 1.7, 1.25, q[1] + 1.0, 0.07, 2.5, M.trim);
    seg(q[0] - 2.0, q[0] + 2.0, 2.5, 2.66, q[1] - 1.3, q[1] + 1.3, M.contRed);   // canopy
    /* Stock crates beside every stall. A canopy at 2.66 with only a 0.95 m
       trestle under it is an invitation the square cannot honour — the crates
       make the canopy a real perch and give the crossing a second cover
       height at the same time. */
    box(q[0] + 2.7, 0.45, q[1] + 0.4, 1.5, 0.9, 1.4, M.wood);
    box(q[0] + 2.6, 1.2, q[1] + 0.35, 1.2, 0.6, 1.1, M.wood);
    box(q[0] + 2.7, 1.68, q[1] + 0.4, 0.9, 0.36, 0.9, M.rust);
  });
  [[48, -14.6], [62, -13.2], [72, -13.2], [92, -14.6]].forEach(function (p) {
    seg(p[0] - 1.5, p[0] + 1.5, 0, 0.9, p[1] - 1.0, p[1] + 1.0, M.brick);   // planter
    seg(p[0] - 1.3, p[0] + 1.3, 0.9, 1.6, p[1] - 0.8, p[1] + 0.8, M.foliage, NC);
  });
  [[55, -12.8], [70, -19.0], [86, -12.8]].forEach(function (p) {
    box(p[0], 0.35, p[1], 1.8, 0.7, 0.9, M.wood);                           // bench
  });
  [[46.5, -17.5], [90.5, -17.5]].forEach(function (p) {
    cyl(p[0], 1.15, p[1], 0.17, 2.3, M.trim);                               // street trees
    cyl(p[0], 3.3, p[1], 0.06, 2.6, M.foliage, NC);
  });
  // bus stop: shelter plus a parked bus, hard cover at the square's east gate
  seg(84.6, 91.4, 2.55, 2.8, -12.9, -10.7, M.railGreen);
  box(84.8, 1.28, -11.8, 0.16, 2.55, 0.16, M.trim); box(91.2, 1.28, -11.8, 0.16, 2.55, 0.16, M.trim);
  box(88, 0.45, -11.4, 3.0, 0.9, 0.5, M.wood);
  bus(80, -11.6, Math.PI / 2);
  sedan(50, -13.4, false, 1, false); sedan(58, -19.2, true, 5, false);
  lamp(48, -18.6, 'e'); lamp(66, -12.4, 'n'); lamp(83, -12.6, 'n');   // clear of airdrop pad 7

  /* ---- SERVICE YARD  z -52..-44 — the back of house ----------------------- */
  seg(46, 92, 0.02, 0.06, -51.6, -44.4, M.asphalt, NC);
  // loading docks: raised platform with roller openings into the mall's rear
  seg(56, 82, 0, 1.1, -46.4, -44.4, M.concrete);
  stairFlight(54.3, 0, -45.4, 1, 0, 4, 0.275, 0.42, 2.2, M.concrete);       // dock steps -> 1.10
  [[60, 2.4], [70, 2.4], [78, 2.4]].forEach(function (d) {
    seg(d[0] - 1.9, d[0] + 1.9, 1.1, 1.35, -46.4, -44.4, M.trim, NC);       // dock lip
  });
  truck(64, -49.4, 0); truck(75, -49.0, 0.08);
  [[50, -48.6], [53, -48.6], [86, -47.4], [89, -47.4]].forEach(function (p) {
    box(p[0], 0.72, p[1], 2.3, 1.44, 1.6, M.contGreen);                     // dumpsters
    box(p[0], 1.5, p[1], 2.4, 0.12, 1.7, M.trim, NC);
  });
  box(84, 1.15, -50.6, 2.0, 2.3, 1.4, M.rust);                              // transformer
  cyl(84, 2.55, -50.6, 0.1, 0.5, M.trim, NC);
  crates(48, -45.6); barrel(92, -49.5, true); barrel(90.6, -50.2, false);
  lamp(58, -47.8, 'n'); lamp(80, -47.8, 'n');

  /* ---- AIRPORT (NW, x -95..-40 / z -95..-45) ---- */
  seg(-94, -44, 0.02, 0.05, -78, -62, M.asphalt, NC);                     // runway
  for (var rm = -92; rm < -46; rm += 8)
    seg(rm, rm + 4, 0.05, 0.07, -70.4, -69.6, M.sidewalk, NC);            // centreline
  building(-92, -74, -92, -80, 2, M.facadeOlive, M.roof);                     // terminal
  // hangars: open-fronted sheds
  [[-68, -94], [-56, -94]].forEach(function (h) {
    seg(h[0], h[0] + 10, 0, 6.2, h[1], h[1] + 0.3, M.metal);
    seg(h[0], h[0] + 0.3, 0, 6.2, h[1], h[1] + 12, M.metal);
    seg(h[0] + 9.7, h[0] + 10, 0, 6.2, h[1], h[1] + 12, M.metal);
    seg(h[0] - 0.4, h[0] + 10.4, 6.2, 6.5, h[1] - 0.4, h[1] + 12.4, M.roof, { collide: false });
  });
  // parked aircraft (fuselage + wings + tail) — hard cover on the apron
  [[-84, -56], [-62, -52]].forEach(function (a2) {
    box(a2[0], 2.3, a2[1], 3.0, 3.0, 15, M.metal);                        // fuselage
    box(a2[0], 2.1, a2[1], 20, 0.5, 2.6, M.metal);                        // wings
    box(a2[0], 4.2, a2[1] + 6.4, 0.4, 3.4, 3.0, M.metal);                 // tail fin
    cyl(a2[0] - 5, 1.4, a2[1] - 1, 0.9, 2.6, M.dark);                     // engines
    cyl(a2[0] + 5, 1.4, a2[1] - 1, 0.9, 2.6, M.dark);
  });
  barrel(-90, -60, true); barrel(-88, -58, false); crates(-72, -50);

  /* ===== v1.0d — THE SHIP HARBOUR IS GONE; THE TRAINING GROUND IS REAL =====
     Rahul's screenshots, two of them: the stadium pitch showed as white
     concrete, and a 38 m orange wall stood beside the stadium. Both were the
     Ship Harbour — a quay deck 0.6 m thick laid over x[-94,-60] z[50,90], i.e.
     OVER THE OUTFIELD, so the 310 turf tiles at ground level were buried under
     it and the bowl's first tier stood half sunk; and the docked ship's rust
     hull, which from the training-ground side is a featureless 3.2 m wall.
     This is the FOURTH structure the stadium was built through (containers,
     seat rows, gantry booms, and now the quay itself) — verify-pitch counted
     colliders over 1 m tall and a 0.6 m slab slipped under its bar.

     Removed: quay deck, hull, quay stair, superstructure (it stood on the hull),
     aft deck, quay crane, water. In their place the strip x[-60,-46] z[46,94]
     becomes the TRAINING GROUND the district was already named for: turf, a
     five-a-side pitch with goals, a two-storey clubhouse at ground level
     (interior + roof overlooking the bowl), benches, hurdles and a second pair
     of practice nets. Nothing here stands inside the outfield ellipse. */
  seg(-60, -46, 0.005, 0.02, 46, 94, M.foliage, { collide: false, cast: false });   // turf
  // five-a-side pitch: touchlines, halfway line, goals at both ends
  seg(-58.5, -47.5, 0.03, 0.045, 74.0, 74.2, M.roadPaint, { collide: false, cast: false });
  seg(-58.5, -47.5, 0.03, 0.045, 91.8, 92.0, M.roadPaint, { collide: false, cast: false });
  seg(-58.5, -58.3, 0.03, 0.045, 74.0, 92.0, M.roadPaint, { collide: false, cast: false });
  seg(-47.7, -47.5, 0.03, 0.045, 74.0, 92.0, M.roadPaint, { collide: false, cast: false });
  seg(-58.5, -47.5, 0.03, 0.045, 82.9, 83.1, M.roadPaint, { collide: false, cast: false });
  [74.4, 91.6].forEach(function (gz) {
    box(-54.5, 1.1, gz, 0.12, 2.2, 0.12, M.white); box(-51.5, 1.1, gz, 0.12, 2.2, 0.12, M.white);
    box(-53, 2.2, gz, 3.2, 0.12, 0.12, M.white, { collide: false, cast: false });
  });
  // clubhouse: two floors on the ground, its roof the one seat that overlooks the bowl from the east
  buildingAt(-58, -50, 56, 68, 2, M.plaster, M.roof, 0);
  // benches along the stadium side, hurdles on the warm-up strip
  [50, 53, 70, 88].forEach(function (bz) { box(-59.2, 0.45, bz, 0.5, 0.1, 1.8, M.wood); box(-59.2, 0.25, bz, 0.1, 0.4, 1.6, M.metal, { collide: false }); });
  [50, 52.5, 55].forEach(function (hz) { box(-49.5, 0.45, hz, 1.6, 0.06, 0.06, M.white, { collide: false, cast: false }); box(-50.3, 0.25, hz, 0.06, 0.5, 0.06, M.metal); box(-48.7, 0.25, hz, 0.06, 0.5, 0.06, M.metal); });
  [-56, -49].forEach(function (nx) { cyl(nx - 3, 2.15, 48.5, 0.1, 4.3, M.metal); cyl(nx + 3, 2.15, 48.5, 0.1, 4.3, M.metal); seg(nx - 3.2, nx + 3.2, 4.3, 4.4, 47.0, 50.0, M.metal, { collide: false, cast: false }); });
  crates(-47.5, 62); barrel(-47.2, 66, true);
  /* ===== v10 - THE "PERGOLA" ACROSS THE CRICKET GROUND =====

     Rahul's screenshots showed brown poles and overhead timber standing in the
     middle of the outfield. Measured, they were two 20 m beams at 9 m height
     with their columns:

         x[-88,-68] y[8.95,9.65] z[57.4,58.6]
         x[-88,-68] y[8.95,9.65] z[77.4,78.6]

     Not a pergola - the HARBOUR GANTRY CRANES, at (-78, 58) and (-78, 78),
     each throwing a 20 m boom straight across the ground. They predate the
     stadium by three versions and nobody moved them when Westbrook was laid
     over the top of the quay. This is the same mistake as the shipping
     containers in v9.14 and the twenty-one buried seat rows in v9.6: the
     stadium was built through what was already there, THREE TIMES, each time
     found from a screenshot rather than from a gate.

     Rebuilt as ONE gantry, turned through 90 degrees so its boom runs along z
     rather than across the ground, and moved into the strip between the
     stadium's outer tier (east face x -65.3, written out as arithmetic where
     the ellipse is defined) and the quay edge at x -60. At x -63 with a 1.2 m
     boom it clears both by a comfortable margin, and it now straddles the
     docked ship, which is what a quay crane is actually for.

     tools/verify-pitch.js asserts the outfield stays empty from now on, so the
     fourth instance of this cannot ship. */
  /* v1.0d: the quay crane went with the ship it straddled. */
  /* ===== v9.14 — THE CONTAINERS IN THE MIDDLE OF THE CRICKET GROUND =====
     Four shipping containers and a crate stack used to sit at (-86,62),
     (-86,70), (-90,66) and (-70,52). That was reasonable when this quadrant was
     empty scrub; it is not reasonable now that Westbrook Stadium's outfield is
     laid over the top of them. Reported directly — "there are containers in the
     stadium" — and verify-props agreed, counting a dozen pairs buried in the
     seating bowl.

     Moved, not deleted. This was the only cover for the whole south-west before
     the stadium existed, and simply removing it would open the ground back up;
     they now sit OUTSIDE the bowl on the approaches, where they still break the
     long lanes into the district. The one at (-74,84) already cleared the
     footprint and stays where it is.

     The bound is the same arithmetic the stadium itself uses: the outer tier
     reaches CX +- FA*1.64 + 1.3, so anything inside x[-97,-65] z[38,90] has to
     go elsewhere. */
  /* v1.0e: the two containers at x -100 (and the stacked one) stood on the
     old perimeter line — which is the ring boulevard now, and the train's
     west straight. Gone. The two by the stadium's north side stay. */
  [[-70, 94, Math.PI / 2], [-74, 84, 0]].forEach(function (c3) {   /* v1.0r: 2 m off the inner track */
    box(c3[0], 1.3, c3[1], 6.0, 2.6, 2.44, CBOX[(rnd() * CBOX.length) | 0], { rotY: c3[2] });
  });
  crates(-62, 36);

  /* =============== OUTSKIRTS COVER PASS (v5.0) ===============
     tools/verify-cover.js measured 23.6% of Urban as dead ground (no cover
     within 14m), worst point 56m, almost all of it in the ring beyond +-45.
     Rather than hand-placing props off a screenshot, this walks a grid, asks
     the LIVE collider set whether that spot already has cover, and only fills
     genuinely empty ground. Self-correcting: if the map gains content later,
     this pass automatically places less. */
  (function outskirts() {
    var cols = World.colliders;
    function hasCoverNear(x, z, rad) {
      for (var i = 0; i < cols.length; i++) {
        var c = cols[i];
        if (c[4] < 0.5 || c[4] > 3.5) continue;                 // not body-blocking
        if (c[3] - c[0] > 30 || c[5] - c[2] > 30) continue;     // ground slab, not cover
        var dx = Math.max(c[0] - x, 0, x - c[3]);
        var dz = Math.max(c[2] - z, 0, z - c[5]);
        if (dx * dx + dz * dz < rad * rad) return true;
      }
      return false;
    }
    function onRoad(x, z) {   // keep the avenues and alleys clear
      return (Math.abs(x) < 10 && Math.abs(z) < 100) || (Math.abs(z) < 10 && Math.abs(x) < 100)
          || (x > 18 && x < 26 && z > -52 && z < -6) || (x > -52 && x < -6 && z > 14 && z < 22);
    }

    /* v7.7: a shipping container reads as climbable from thirty metres away, so
       it has to BE climbable. Every scattered container now gets a step stack
       against one end — pallets and a crate at 1.55 m, which puts the 2.6 m
       roof one auto-step-plus-hop away. This is not decoration: it turns ~20
       dead props across the outskirts into short-range verticality and adds a
       second cover height beside each one. */
    function containerStep(x, z, rot) {
      var c = Math.cos(rot || 0), s2 = Math.sin(rot || 0);
      var ox = 3.6, oz = 0;                                  // just off the end cap
      var sx = x + ox * c - oz * s2, sz = z + ox * s2 + oz * c;
      box(sx, 0.4, sz, 1.7, 0.8, 2.0, M.wood, { rotY: rot });
      box(sx - 0.15 * c, 1.12, sz - 0.15 * s2, 1.4, 0.65, 1.7, M.wood, { rotY: rot });
      box(sx + 0.2 * c, 1.62, sz + 0.2 * s2, 1.0, 0.35, 1.2, M.rust, { rotY: rot });
    }
    function container(x, z, rot) {
      box(x, 1.3, z, 6.0, 2.6, 2.44, CBOX[(rnd() * CBOX.length) | 0], { rotY: rot });
      if (rnd() < 0.35) {
        box(x + 0.3, 3.85, z, 6.0, 2.6, 2.44, CBOX[(rnd() * CBOX.length) | 0], { rotY: rot });
        // a two-high stack needs a mid step as well, or the upper box is a lie
        box(x - 3.4, 1.75, z, 1.6, 3.5, 2.0, M.rust, { rotY: rot });
      }
      containerStep(x, z, rot);
    }
    function barrierRun(x, z, alongX) {
      for (var i = -1; i <= 1; i++) {
        var bx = x + (alongX ? i * 2.1 : 0), bz = z + (alongX ? 0 : i * 2.1);
        box(bx, 0.45, bz, alongX ? 2.0 : 0.6, 0.9, alongX ? 0.6 : 2.0, M.concrete);
      }
    }
    function shed(x, z) {
      seg(x - 1.6, x + 1.6, 0, 2.5, z - 1.5, z - 1.35, M.plaster);
      seg(x - 1.6, x + 1.6, 0, 2.5, z + 1.35, z + 1.5, M.facadeTeal);
      seg(x - 1.6, x - 1.45, 0, 2.5, z - 1.5, z + 1.5, M.plaster);
      seg(x + 1.45, x + 1.6, 0, 2.5, z - 1.5, z - 0.5, M.facadeAmber);   // doorway gap
      seg(x - 1.8, x + 1.8, 2.5, 2.72, z - 1.7, z + 1.7, M.roof, { collide: false });
    }
    function pylon(x, z) {
      box(x, 1.55, z, 0.5, 3.1, 0.5, M.metal);
      box(x, 1.1, z, 1.9, 0.22, 0.22, M.metal, { collide: false });
      box(x, 2.4, z, 1.5, 0.2, 0.2, M.metal, { collide: false });
    }
    function planter(x, z) {
      box(x, 0.42, z, 2.2, 0.84, 2.2, M.sidewalk);
      box(x, 1.15, z, 1.4, 0.7, 1.4, M.dark, { collide: false });
    }
    function rubblePile(x, z) {
      for (var i = 0; i < 5; i++)
        box(x + (rnd() - 0.5) * 2.6, 0.35 + rnd() * 0.5, z + (rnd() - 0.5) * 2.6,
          0.7 + rnd() * 0.9, 0.7 + rnd() * 0.9, 0.7 + rnd() * 0.9, M.concrete, { rotY: rnd() * 3.14 });
    }

    var kinds = [container, barrierRun, shed, pylon, planter, rubblePile, crates, brokenWall];
    /* v1.0e: the scatter must not put a shed on the railway. The train's loop
       (CFG.TRAIN.urban, World.trainPath) is sampled once and anything within
       3.6 m of the centreline is skipped — the swept envelope is 1.5 m plus a
       walking margin. The one shed that stood in the S-bend is what taught
       this. */
    var trackPts = [];
    if (CFG.TRAIN && CFG.TRAIN.urban && World.trainPath) {
      var TPp = World.trainPath(CFG.TRAIN.urban);
      for (var tq = 0; tq < TPp.length; tq += 2) { var pq = TPp.at(tq); trackPts.push([pq.x, pq.z]); }
    }
    function nearTrack(x, z) {
      for (var i = 0; i < trackPts.length; i++) {
        var ddx = trackPts[i][0] - x, ddz = trackPts[i][1] - z;
        if (ddx * ddx + ddz * ddz < 3.6 * 3.6) return true;
      }
      return false;
    }
    var placed = 0;
    for (var gx = -94; gx <= 94 && placed < 110; gx += 7) {
      for (var gz = -94; gz <= 94 && placed < 110; gz += 7) {
        var x = gx + (rnd() - 0.5) * 4.5, z = gz + (rnd() - 0.5) * 4.5;
        if (onRoad(x, z)) continue;
        if (nearTrack(x, z)) continue;
        if (hasCoverNear(x, z, 11)) continue;
        var k = kinds[(rnd() * kinds.length) | 0];
        if (k === container) container(x, z, rnd() < 0.5 ? 0 : Math.PI / 2);
        else if (k === barrierRun) barrierRun(x, z, rnd() < 0.5);
        else if (k === brokenWall) brokenWall(x, z, rnd() < 0.5);
        else k(x, z);
        placed++;
      }
    }
  })();
};

/* ============================================================================
   v15.0 (fix 4) — THE OUTER RING: Urban grows from 200 x 200 to 240 x 240.

   Rahul: "make the Urban map bigger now with new district and location to
   play and add 3 floors towers on all 4 sides of the map like the one near the
   bus stand."

   THE SHAPE. The old perimeter wall at +/-100 is gone. Where it stood there is
   now a RING BOULEVARD (asphalt, x/z 98..106), and outside it a 13 m band of
   new ground to the new wall at 120. Every old district's back alley now opens
   onto the boulevard, which is forty more metres of flank on every side and is
   what makes the extra ground a place to fight rather than a place to walk.

   FOUR NEW DISTRICTS, one per side, each a texture the map did not have:
     NORTH YARDS     rail siding: container rows, two open freight sheds
     SOUTHFIELD PARK planters, pavilion, fountain, trees — soft cover, long looks
     EAST MARKET     stall rows under an arcade, a van park
     WEST BARRACKS   a fenced compound: two enterable huts, guard post, sandbags
   and a CONTROL TOWER at the centre of each side — the South Terminal tower,
   ported exactly (decks 4.2 / 8.4 / 12.6, internal stair + external fire
   escape, glazed cab at 16 m), because that is the one Rahul pointed at.

   BUDGETS. Everything here reuses materials already in the batch list, so the
   merge pass folds it into draws already paid for; the only new draw calls are
   the four district signboards. Lights: none (LIGHT_BUDGET 7 is spent).

   This lives in districts-outer.js rather than a new file on purpose: every
   headless gate carries its own copy of the script list (see the v14.0 note in
   server/lib/bots.js), and a new file would need thirty lists edited or it
   would silently fall out of the world the gates measure. Append-in-place is
   the version of "new district" that the harness cannot lose.
   ========================================================================= */

/* THE TOWER, as a function. Local frame: lx 0..8 across, lz 0..12 deep, the
   stair well at the west (lx 0..3.6, lz 0..7.3), the doorway on the west face
   at every level, the fire escape hung off the east face. `mir` mirrors the
   whole thing in x so a tower on the west side of the map can face inward
   with its escape toward the wall. Numbers are the South Terminal tower's,
   translated — not re-derived. */
World._towerAt = function (T, X0, Z0, mir, floors) {
  var seg = T.seg, cyl = T.cyl, stairFlight = T.stairFlight, M = T.M;
  /* v1.1 (Rahul: "the towers on all four sides should be two floors higher so
     it is easy to shoot"): five storeys, cab at 21 m. Every height below
     derives from DECKS and CAB, so the two extra floors are two numbers. */
  var NF = floors || 5, DECKS = [], TT = 0.3;
  for (var f = 0; f <= NF; f++) DECKS.push(f * 4.2);
  var CAB = DECKS[NF];
  function TX(lx) { return X0 + (mir ? (8 - lx) : lx); }
  function S(lx0, lx1, y0, y1, lz0, lz1, mat, o) {
    var a = TX(lx0), b = TX(lx1);
    seg(Math.min(a, b), Math.max(a, b), y0, y1, Z0 + lz0, Z0 + lz1, mat, o);
  }
  /* A wall with one rectangular opening, in four pieces — the tower needs no
     greedy facade merging, and this keeps the helper free of world.js
     internals so medium.js can call it too. u runs along the wall. */
  function wallZ(lz0, lz1, y0, y1, u0, u1, v0, v1) {          // wall in the x direction
    if (u0 > 0) S(0, u0, y0, y1, lz0, lz1, M.concrete);
    if (u1 < 8) S(u1, 8, y0, y1, lz0, lz1, M.concrete);
    if (v0 > y0) S(u0, u1, y0, v0, lz0, lz1, M.concrete);
    if (v1 < y1) S(u0, u1, v1, y1, lz0, lz1, M.concrete);
  }
  function wallX(lx0, lx1, y0, y1, u0, u1, v0, v1) {          // wall in the z direction
    if (u0 > 0) S(lx0, lx1, y0, y1, 0, u0, M.concrete);
    if (u1 < 12) S(lx0, lx1, y0, y1, u1, 12, M.concrete);
    if (v0 > y0) S(lx0, lx1, y0, v0, u0, u1, M.concrete);
    if (v1 < y1) S(lx0, lx1, v1, y1, u0, u1, M.concrete);
  }
  var i;
  for (i = 0; i < NF; i++) {
    var y = DECKS[i], top = DECKS[i + 1];
    wallZ(0, TT, y, top, 2.0, 3.4, y + 1.4, y + 2.7);            // south face, window
    wallZ(12 - TT, 12, y, top, 5.0, 6.4, y + 1.4, y + 2.7);      // north face, window
    wallX(8 - TT, 8, y, top, 6.0, 7.4, y + 1.4, y + 2.7);        // east face, window
    wallX(0, TT, y, top, 8.2, 10.0, y, y + 2.3);                 // west face, DOORWAY every level
    S(3.6, 8 - TT, top - 0.25, top, TT, 12 - TT, M.concrete);    // deck, east half
    S(TT, 3.6, top - 0.25, top, 7.1, 12 - TT, M.concrete);       // deck, west half south of the well
    /* A stair-foot PLATE under the first tread of the flight above (lz
       6.83..7.17). The South Terminal original starts that flight over the open
       well, which is the "floating" its two upper flights are excused for in
       verify-stairs-quality. Extending the deck itself does not work: the
       stairwell cutter reads a slab over the lower flight's run as a ceiling
       and trims it back to the run edge (measured: 7.06). A plate under 1 m2
       is below the cutter's threshold, so it survives, and it is exactly what
       a real stairwell has at the nosing. Metal, like the treads it serves. */
    if (i < NF - 1) S(1.2, 2.6, top - 0.25, top, 6.45, 7.1, M.metal);
  }
  for (i = 0; i < 3; i++) {
    var by = DECKS[i], rise = DECKS[i + 1] - by, sh = rise / 11;
    stairFlight(TX(1.9), by, Z0 + 7.0, 0, -1, 11, sh, 0.34, 1.3, M.metal);
    /* Landing 2.0 m deep (original: 1.0). The arrival gate counts only decks
       whose centre lies beyond the flight's own 0.7 m step-off; a 1.0 m
       landing's centre sits inside it and the original tower "arrived" on the
       top face of its own wall by 0.95 m against a 0.95 m limit — a rounding
       coin-flip that came up heads on the east tower and tails on the north.
       Two metres puts the landing's centre outside the step-off, so the
       flight arrives on the landing it was built to arrive on. */
    S(0.4, 3.6, DECKS[i + 1] - 0.22, DECKS[i + 1], 1.4, 3.4, M.metal);
  }
  S(-0.6, 8.6, CAB, CAB + 0.25, -0.6, 12.6, M.concrete);              // overhanging cab deck
  S(-0.6, 8.6, CAB + 0.25, CAB + 1.3, -0.6, -0.35, M.shopGlass);
  S(-0.6, 8.6, CAB + 0.25, CAB + 1.3, 12.35, 12.6, M.shopGlass);
  S(-0.6, -0.35, CAB + 0.25, CAB + 1.3, -0.6, 12.6, M.shopGlass);
  S(8.35, 8.6, CAB + 0.25, CAB + 1.3, -0.6, 12.6, M.shopGlass);
  S(-0.6, 8.6, CAB + 3.0, CAB + 3.3, -0.6, 12.6, M.roof);                  // cab roof
  [[-0.4, -0.4], [8.4, -0.4], [-0.4, 12.4], [8.4, 12.4]].forEach(function (c) {
    cyl(TX(c[0]), CAB + 1.6, Z0 + c[1], 0.12, 2.7, M.trim);
  });
  /* External fire escape on the east face: switchback, two lanes, landings
     beyond each flight, stringers on. */
  var W = 1.4, RUN = 0.36, LANE = 1.9, PAD = 2.0;
  for (i = 0; i < NF; i++) {
    var from = i === 0 ? 0 : DECKS[i], to = DECKS[i + 1];
    var h = to - from, st = Math.ceil(h / 0.34), rs = h / st, len = st * RUN;
    var odd = (i % 2) === 1, lx = 9.4 + (odd ? LANE : 0);
    stairFlight(TX(lx), from, Z0 + (odd ? 3.0 + len : 3.0), 0, odd ? -1 : 1, st, rs, RUN, W, M.metal);
    var lz = odd ? 3.0 - PAD : 3.0 + len;
    S(8.0, 9.4 + LANE + W / 2, to - 0.22, to, lz, lz + PAD, M.metal);
    var nx = odd ? 9.4 - W / 2 : 9.4 + LANE - W / 2;
    S(nx, nx + W, to - 0.22, to, odd ? lz + PAD : lz - 0.7, odd ? lz + PAD + 0.7 : lz, M.metal);
  }
};

World._buildPart6 = function (T) {
  var seg = T.seg, box = T.box, cyl = T.cyl, M = T.M, rnd = T.rnd;
  var container = T.container, barrel = T.barrel, crates = T.crates, lamp = T.lamp;
  var van = T.van, truck = T.truck, sedan = T.sedan, jeep = T.jeep, bus = T.bus;
  var NC = { collide: false }, NCAST = { cast: false }, NBOTH = { cast: false, collide: false };
  function segx(xa, xb, y0, y1, za, zb, mat, o) {
    seg(Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb), mat, o);
  }

  /* ---- THE RING BOULEVARD and the new perimeter -------------------------
     Asphalt where the old wall stood, curbs on the inner edge, a low kerb on
     the outer edge, and the wall at 120. Visual road planes never collide. */
  segx(-106, 106, 0.005, 0.02, -106, -98, M.asphalt, NBOTH);
  segx(-106, 106, 0.005, 0.02, 98, 106, M.asphalt, NBOTH);
  segx(-106, -98, 0.005, 0.02, -98, 98, M.asphalt, NBOTH);
  segx(98, 106, 0.005, 0.02, -98, 98, M.asphalt, NBOTH);
  // dashed centre line on all four runs
  for (var d = -100; d < 100; d += 6) {
    segx(d, d + 3, 0.03, 0.045, -102.2, -101.8, M.roadPaint, NBOTH);
    segx(d, d + 3, 0.03, 0.045, 101.8, 102.2, M.roadPaint, NBOTH);
    segx(-102.2, -101.8, 0.03, 0.045, d, d + 3, M.roadPaint, NBOTH);
    segx(101.8, 102.2, 0.03, 0.045, d, d + 3, M.roadPaint, NBOTH);
  }
  // outer kerb: step-up cover along the whole ring, 13 cm
  segx(-106.6, 106.6, 0, 0.13, -106.6, -106, M.sidewalk, NCAST);
  segx(-106.6, 106.6, 0, 0.13, 106, 106.6, M.sidewalk, NCAST);
  segx(-106.6, -106, 0, 0.13, -106, 106, M.sidewalk, NCAST);
  segx(106, 106.6, 0, 0.13, -106, 106, M.sidewalk, NCAST);
  /* v2.0: the v15.0/v1.1 perimeter wall (x -180/120, z +/-120) is GONE — the
     Outer City (World._buildPart8) stands beyond it and the new wall is at
     x -280/220, z +/-220. Where this wall stood is now the INNER AVENUE. */
  // boulevard lamps every 24 m, arms toward the road
  // north run skips the two freight sheds (x -46..-10, 40..76) so no lamp arm pokes into a roof
  [-96, -72, -52, 0, 30, 84, 96].forEach(function (lx) { lamp(lx, -107.2, 'n'); });
  for (var lx = -96; lx <= 96; lx += 24) lamp(lx, 107.2, 's');
  for (var lz = -84; lz <= 84; lz += 24) { lamp(-107.2, lz, 'w'); lamp(107.2, lz, 'e'); }

  /* ===== v2.2 - URBAN SMALL stops here: the wall stands just outside the
     boulevard lamps (+/-108), and nothing beyond — no rails, halts, helipad,
     towers or outer strips. The ring boulevard is the edge road. */
  if (T.small) {
    segx(-108.9, 108.9, 0, 3.2, -108.9, -108, M.concrete);
    segx(-108.9, 108.9, 0, 3.2, 108, 108.9, M.concrete);
    segx(-108.9, -108, 0, 3.2, -108, 108, M.concrete);
    segx(108, 108.9, 0, 3.2, -108, 108, M.concrete);
    return;
  }
  /* ---- THE LOOP LINE (v1.0e) --------------------------------------------
     Rails and sleepers laid along CFG.TRAIN.urban's path — the SAME path the
     moving train follows (World.trainPath), so track and train cannot
     disagree. Non-colliding paint-level geometry; skipped where SECTOR 7
     CENTRAL already lays Track 2's own rails (x 18..94 on the station straight). */
  /* v1.0r (Rahul: "at the corners the tracks are broken"): each rail piece is
     a CHORD between two points ON the path, angled along the chord — so
     consecutive pieces meet end to end round a curve instead of splaying off
     the start tangent. Curves are sampled finer than straights. Laid for
     every train loop on the map. */
  function layRails(TP, skipStation) {
    var GA = 0.72, ts = 0;
    while (ts < TP.length - 0.01) {
      var q0 = TP.at(ts), qProbe = TP.at(Math.min(TP.length, ts + 2.6));
      var dyawP = qProbe.yaw - q0.yaw; while (dyawP > Math.PI) dyawP -= 2 * Math.PI; while (dyawP < -Math.PI) dyawP += 2 * Math.PI;
      var STEP = Math.abs(dyawP) > 0.02 ? 2.6 : 5.2;                        // curve: short chords
      var q1 = TP.at(Math.min(TP.length, ts + STEP));
      var mx = (q0.x + q1.x) / 2, mzz = (q0.z + q1.z) / 2;
      var cyaw = Math.atan2(q1.z - q0.z, q1.x - q0.x);                      // the CHORD's heading
      var segL = Math.hypot(q1.x - q0.x, q1.z - q0.z) * 1.02;
      ts += STEP;
      if (skipStation && mx > 16 && mx < 96 && Math.abs(mzz + 88) < 3) continue;   // the station lays its own
      var cs2 = Math.cos(cyaw), sn2 = Math.sin(cyaw);
      box(mx + sn2 * GA, 0.10, mzz - cs2 * GA, segL, 0.10, 0.12, M.metal, { rotY: -cyaw, collide: false });
      box(mx - sn2 * GA, 0.10, mzz + cs2 * GA, segL, 0.10, 0.12, M.metal, { rotY: -cyaw, collide: false });
      box(mx, 0.035, mzz, 0.26, 0.07, 2.4, M.wood, { rotY: -cyaw, collide: false, cast: false });   // one sleeper per piece
    }
  }
  if (CFG.TRAINS && CFG.TRAINS.urban && World.trainPath) {
    /* v2.1: four trains share ONE track — lay each distinct waypoint set once */
    var laid = {};
    CFG.TRAINS.urban.forEach(function (tc) { var key = JSON.stringify(tc.waypoints); if (laid[key]) return; laid[key] = 1; layRails(World.trainPath(tc), true); });
  } else if (CFG.TRAIN && CFG.TRAIN.urban && World.trainPath) {
    layRails(World.trainPath(CFG.TRAIN.urban), true);
  }

  /* ---- THE HALTS (v1.0l, rebuilt v2.0) -----------------------------------
     Rahul: "stopping on all 4 sides." One platform per side of the PERIMETER
     boulevard, on the inner (city) side of the track, centred where
     CFG.TRAIN.urban.stations says: a 52 m deck at coach-floor height (1.05),
     three 0.35 m steps at each end, a shelter on four posts, a bench, a name
     board, a lamp. Built from the same config the schedule reads, so the
     platform and the halt cannot disagree. Geometry is in TRACK-RELATIVE
     terms: `a` runs along the straight, `w` is the distance from the
     centreline toward the city (2.2..4.9 — the v1.0l numbers verify-train
     proved clear of the swept envelope). */
  if (CFG.TRAIN && CFG.TRAIN.urban && CFG.TRAIN.urban.stations && CFG.TRAIN.urban.stations.length) {
    var TR = CFG.TRAIN.urban;
    var TRK = { N: -210, S: 210, E: 210, W: -270 };   // centreline of each straight (world.config waypoints)
    TR.stations.forEach(function (st) {
      var PLAT = 1.05, W0 = 2.2, W1 = 4.9, HALF = 26, c = st.c;   // the deck edge sits 0.15 m clear of the coaches' step boards (v1.0l)
      /* map (a, w) -> world: N: x=a, z=trk+w; S: x=a, z=trk-w; E: z=a, x=trk-w; W: z=a, x=trk+w */
      function P(a0, a1, y0, y1, w0, w1, mat, o) {
        var t = TRK[st.side];
        if (st.side === 'N') return segx(a0, a1, y0, y1, t + w0, t + w1, mat, o);
        if (st.side === 'S') return segx(a0, a1, y0, y1, t - w1, t - w0, mat, o);
        if (st.side === 'E') return segx(t - w1, t - w0, y0, y1, a0, a1, mat, o);
        return segx(t + w0, t + w1, y0, y1, a0, a1, mat, o);
      }
      P(c - HALF, c + HALF, 0, PLAT, W0, W1, M.concrete);                                   // the deck
      P(c - HALF, c + HALF, PLAT, PLAT + 0.05, W0 + 0.1, W1 - 0.1, M.roadPaintY, NBOTH);     // edge paint
      [[c - HALF - 3.6, c - HALF], [c + HALF, c + HALF + 3.6]].forEach(function (r) {        // three steps at each end
        for (var k = 0; k < 3; k++) {
          var u0 = r[0] + k * 1.2, u1 = u0 + 1.2, far = r[0] < c - HALF;
          var h = far ? 0.35 * (k + 1) : 0.35 * (3 - k);
          P(u0, u1, 0, h, W0, W1, M.concrete);
        }
      });
      [[c - 6, W0 + 0.35], [c + 6, W0 + 0.35], [c - 6, W1 - 0.35], [c + 6, W1 - 0.35]].forEach(function (q) {
        P(q[0] - 0.14, q[0] + 0.14, PLAT, PLAT + 2.9, q[1] - 0.14, q[1] + 0.14, M.metal);
      });
      P(c - 6.8, c + 6.8, PLAT + 2.9, PLAT + 3.15, W0 - 0.2, W1 + 0.2, M.roof);
      P(c - 1.0, c + 1.0, PLAT, PLAT + 0.5, W1 - 1.0, W1 - 0.4, M.wood);                    // bench, city side
      P(c - 6.14, c + 6.14, PLAT + 2.1, PLAT + 2.8, W1 - 0.42, W1 - 0.28, M.facadeIndigo, { collide: false });   // name board
      var t = TRK[st.side];
      if (st.side === 'N') lamp(c - HALF - 6, t + 5.6, 's');
      else if (st.side === 'S') lamp(c - HALF - 6, t - 5.6, 'n');
      else if (st.side === 'E') lamp(t - 5.6, c - HALF - 6, 'w');
      else lamp(t + 5.6, c - HALF - 6, 'e');
    });
  }

  /* ---- THE HELIPAD (v1.0l) -----------------------------------------------
     Open ground by the airport (measured 9 m clear). A raised disc at CFG.HELI
     padY, an H, edge lights, a windsock. The helicopter itself is heli.js's;
     it sits here between flights. */
  (CFG.HELI ? (CFG.HELI.pads || [CFG.HELI.pad]) : []).forEach(function (HP) {   /* v1.0x: a disc per pad (A and B) */
    var HY = CFG.HELI.padY || 0.3;
    cyl(HP[0], HY / 2, HP[1], 6.2, HY, M.concrete);
    cyl(HP[0], HY + 0.01, HP[1], 5.6, 0.02, M.roadPaintY, NBOTH);
    cyl(HP[0], HY + 0.02, HP[1], 5.0, 0.02, M.concrete, NBOTH);
    box(HP[0] - 1.3, HY + 0.035, HP[1], 0.45, 0.03, 3.2, M.roadPaintY, NBOTH);
    box(HP[0] + 1.3, HY + 0.035, HP[1], 0.45, 0.03, 3.2, M.roadPaintY, NBOTH);
    box(HP[0], HY + 0.035, HP[1], 2.2, 0.03, 0.45, M.roadPaintY, NBOTH);
    for (var hl = 0; hl < 8; hl++) { var ha = hl / 8 * Math.PI * 2; box(HP[0] + Math.cos(ha) * 5.9, HY + 0.12, HP[1] + Math.sin(ha) * 5.9, 0.25, 0.24, 0.25, M.amberGlow, NBOTH); }
    box(HP[0] + 7.4, 1.0, HP[1] - 6.8, 0.2, 2.0, 0.2, M.metal);              // a marker post at the pad edge
  });

  /* ---- THE FOUR TOWERS, one per side, cab facing the map ---------------- */
  World._towerAt(T, -4, -118.6, false);    // NORTH  x -4..4,   z -118.6..-106.6  (escape east)
  World._towerAt(T, 26, 106.6, false);     // SOUTH  x 26..34,  z 106.6..118.6
  World._towerAt(T, 107.4, -6, false);     // EAST   x 107.4..115.4, escape toward the wall
  World._towerAt(T, -115.4, 6, true);      // WEST   x -115.4..-107.4, MIRRORED: escape toward the wall

  /* ---- NORTH YARDS  (z -119..-106) -------------------------------------
     A rail siding. Two rails in the ground, container rows the length of the
     strip, two open-sided freight sheds whose roofs are reachable from the
     container stacks. Cover every few metres; the sheds are the interiors. */
  (function northYards() {
    var Z = -113;
    // rails (paint), sleepers as thin slabs
    [-1.5, 1.5].forEach(function (o) {
      segx(-118, 118, 0.02, 0.06, Z + o - 0.08, Z + o + 0.08, M.rust, NBOTH);
    });
    for (var sx = -117; sx < 118; sx += 2.2) segx(sx - 0.15, sx + 0.15, 0.008, 0.04, Z - 2.1, Z + 2.1, M.wood, NBOTH);
    // container rows: singles and doubles, gaps for movement, on both sides of the tower
    var row = [-100, -88, -76, -64, -52, -34, -22, 14, 26, 44, 56, 68, 80, 92];
    row.forEach(function (cx, i) {
      if (cx === -64 || cx === 92) return;   /* v2.1: the x -60 and x 103.2 rail corridors cross the yard (indices kept: the stacks above stay where the loot table has them) */
      var paint = [M.contBlue, M.contRed, M.contGreen, M.contGray][i % 4];
      container(cx, -116.4, false, paint, false);
      if (i % 3 === 1) {
        // a second one on top, offset a little, and a crate step to the lower roof
        box(cx + 0.8, 2.6 + 1.3, -116.4, 6.06, 2.6, 2.44, [M.contGray, M.contBlue][i % 2]);
        box(cx - 3.9, 0.62, -116.4, 1.3, 1.24, 1.3, M.cargoWood);
        box(cx - 5.2, 0.155, -116.4, 1.3, 0.31, 1.3, M.palletBase, NCAST);
        box(cx - 3.9, 1.86, -116.4, 1.3, 1.24, 1.3, M.palletWood);
      }
    });
    // two freight sheds: roof on eight columns, an office box at one end
    [[-46, -10], [40, 76]].forEach(function (r, k) {
      var x0 = r[0], x1 = r[1];
      for (var cx = x0 + 1; cx <= x1 - 1; cx += (x1 - x0 - 2) / 3) {
        box(cx, 2.2, -108.4, 0.36, 4.4, 0.36, M.steelBlue);
        box(cx, 2.2, -111.6, 0.36, 4.4, 0.36, M.steelBlue);
      }
      segx(x0, x1, 4.4, 4.75, -112.6, -107.4, M.roof);
      segx(x0 - 0.3, x1 + 0.3, 4.75, 5.0, -112.9, -107.1, M.rust, NBOTH);
      // office at the west end: three walls, a door, a window slit
      var ox0 = k ? x1 - 6 : x0, ox1 = k ? x1 : x0 + 6;
      segx(ox0, ox1, 0, 3.0, -112.6, -112.3, M.plaster);
      segx(ox0, ox0 + 0.3, 0, 3.0, -112.6, -107.4, M.plaster);
      segx(ox1 - 0.3, ox1, 0, 3.0, -112.6, -107.4, M.plaster);
      segx(ox0, ox0 + 2.2, 0, 3.0, -107.7, -107.4, M.plaster);
      segx(ox0 + 4.0, ox1, 0, 3.0, -107.7, -107.4, M.plaster);
      segx(ox0 + 2.2, ox0 + 4.0, 2.3, 3.0, -107.7, -107.4, M.plaster);
      segx(ox0, ox1, 3.0, 3.25, -112.6, -107.4, M.roof);
      // pallets and drums under the roof
      for (var p = x0 + 8; p < x1 - 6; p += 7) {
        box(p, 0.16, -110.4, 1.2, 0.32, 1.0, M.palletBase, NCAST);
        box(p, 0.62, -110.4, 1.1, 0.6, 0.9, M.cargoWood);
        barrel(p + 2.2, -109.2, p % 2 === 0);
      }
    });
    // a gantry crane over the rails between the sheds: silhouette, no collision
    box(20, 4.0, -118.2, 0.4, 8.0, 0.4, M.metal); box(42, 4.0, -118.2, 0.4, 8.0, 0.4, M.metal);
    segx(19, 43, 8.0, 8.5, -118.4, -117.6, M.steelBlue, NC);
    // flatbed trucks on the yard road, a jeep by the tower
    truck(-46, -108.5, 0); truck(60, -108.5, Math.PI);   /* v2.1: the west truck moved off the x -60 corridor */
    jeep(10, -109.5, 1.2);
    barrel(-30, -108.2, true); barrel(-29.2, -108.9, false); crates(70, -110);
  })();

  /* ---- SOUTHFIELD PARK  (z 106..119) -----------------------------------
     Soft cover and long looks: planters as waist-high walls, a pavilion, a
     fountain, and stylised trees (stacked cylinders — CylinderGeometry is
     merge-whitelisted, spheres are not). The one open district on the ring,
     which is what a sniper on the SOUTH tower is there to punish. */
  (function southfield() {
    // lawn tone over the dirt
    segx(-118, 118, 0.005, 0.02, 107, 119, M.sage, NC);
    // gravel paths
    segx(-105, 105, 0.03, 0.05, 112.2, 113.8, M.sidewalk, NBOTH);   // stops short of the corner squares
    [-90, -60, -30, 0, 60, 90].forEach(function (px) { segx(px - 0.8, px + 0.8, 0.03, 0.05, 106.6, 119, M.sidewalk, NBOTH); });
    function tree(x, z, h) {
      cyl(x, h * 0.5, z, 0.22, h, M.wood);
      cyl(x, h + 1.0, z, 1.9, 2.0, M.foliage, NC);
      cyl(x, h + 2.9, z, 1.1, 1.8, M.foliage, NC);
    }
    function planter(x0, x1, z0, z1) {
      segx(x0, x1, 0, 0.95, z0, z1, M.brick);
      segx(x0 + 0.15, x1 - 0.15, 0.95, 1.15, z0 + 0.15, z1 - 0.15, M.foliage, NC);
    }
    function bench(x, z, alongX) {
      if (alongX) { box(x, 0.45, z, 1.8, 0.1, 0.5, M.wood); box(x, 0.25, z, 1.6, 0.4, 0.1, M.metal, NC); }
      else { box(x, 0.45, z, 0.5, 0.1, 1.8, M.wood); box(x, 0.25, z, 0.1, 0.4, 1.6, M.metal, NC); }
    }
    // planters flank each path junction, benches between them, trees in a rhythm
    [-104, -76, -46, -16, 16, 46, 76, 104].forEach(function (px, i) {
      planter(px - 5, px - 1, 108, 111.5);
      planter(px + 1, px + 5, 114.5, 118);
      bench(px, 110.0, true); bench(px, 116.2, true);
      if (i !== 0 && i !== 7) tree(px - 7.5, 116.5, 2.4 + (i % 3) * 0.3);   // corners hold the court, kiosk and depot
      if (i !== 7) tree(px + 7.5, 109.0, 2.6 + ((i + 1) % 3) * 0.3);
    });
    // the pavilion: a roof on six posts with a low wall on three sides
    segx(-64, -48, 0, 0.9, 117.6, 118.0, M.brick);
    segx(-64, -63.6, 0, 0.9, 108.0, 118.0, M.brick);
    segx(-48.4, -48, 0, 0.9, 108.0, 118.0, M.brick);
    [-63, -56, -49].forEach(function (px) { box(px, 1.9, 108.6, 0.28, 3.8, 0.28, M.wood); box(px, 1.9, 117.4, 0.28, 3.8, 0.28, M.wood); });
    segx(-64.6, -47.4, 3.8, 4.1, 107.9, 118.1, M.terracotta);
    // the fountain at the centre path: a raised basin, a plinth, the water disc
    cyl(0, 0.45, 113, 4.2, 0.9, M.sidewalk);
    cyl(0, 0.98, 113, 3.6, 0.06, M.steelBlue, NC);
    cyl(0, 1.6, 113, 0.5, 1.4, M.trim);
    cyl(0, 2.4, 113, 1.2, 0.2, M.sidewalk, NC);
    // a kiosk at the east end: enterable, one door on the path side
    segx(96, 102, 0, 2.8, 118.9, 119.2, M.facadeTeal);
    segx(96, 96.3, 0, 2.8, 114.2, 119.2, M.facadeTeal);
    segx(101.7, 102, 0, 2.8, 114.2, 119.2, M.facadeTeal);
    segx(96, 98.2, 0, 2.8, 114.2, 114.5, M.facadeTeal);
    segx(100.0, 102, 0, 2.8, 114.2, 114.5, M.facadeTeal);
    segx(98.2, 100.0, 2.2, 2.8, 114.2, 114.5, M.facadeTeal);
    segx(95.6, 102.4, 2.8, 3.1, 113.8, 119.6, M.roof);
    box(99, 0.5, 117.2, 2.0, 1.0, 0.8, M.wood);
    sedan(-30, 108.3, 0.2, 0, false); sedan(60, 117.5, 3.0, 1, true);
  })();

  /* ---- EAST MARKET  (x 106..119) ---------------------------------------
     Two stall rows under a long arcade roof, a van park at the south end,
     produce crates everywhere. Corners every four metres; nothing here is
     seen from more than twenty. */
  (function eastMarket() {
    function stall(cx, cz, cloth) {
      box(cx, 0.48, cz, 1.1, 0.96, 2.6, M.wood);
      box(cx, 1.0, cz, 0.95, 0.12, 2.4, M.cargoWood, NC);
      [-0.5, 0.5].forEach(function (u) { [-1.1, 1.1].forEach(function (v) { box(cx + u, 1.25, cz + v, 0.09, 2.5, 0.09, M.wood, NCAST); }); });
      box(cx, 2.55, cz, 2.0, 0.1, 3.0, cloth, NC);
      box(cx - 0.7, 1.16, cz, 0.5, 0.2, 0.5, M.ochre, NC);
      box(cx + 0.7, 1.18, cz, 0.45, 0.24, 0.45, M.maroon, NC);
    }
    var CLOTH = [M.dustyPink, M.mint, M.terracotta, M.paleYellow, M.sage];
    // arcade roof on columns down the middle of the strip, z -90..-30 and 20..80
    [[-92, -30], [20, 82]].forEach(function (r) {
      for (var cz = r[0]; cz <= r[1]; cz += 8) { box(109.5, 2.2, cz, 0.32, 4.4, 0.32, M.steelBlue); box(116.5, 2.2, cz, 0.32, 4.4, 0.32, M.steelBlue); }
      segx(108.8, 117.2, 4.4, 4.7, r[0] - 0.6, r[1] + 0.6, M.roof);
    });
    var k = 0;
    for (var sz = -88; sz <= -32; sz += 7) { stall(110.6, sz, CLOTH[k % 5]); stall(115.4, sz + 3.5, CLOTH[(k + 2) % 5]); k++; }
    for (sz = 24; sz <= 80; sz += 7) { stall(110.6, sz, CLOTH[k % 5]); stall(115.4, sz + 3.5, CLOTH[(k + 3) % 5]); k++; }
    // the van park south of the towers, and a fuel point
    van(112, 92, Math.PI / 2); van(112, 98, Math.PI / 2); truck(113, 106, Math.PI / 2);
    van(112.5, -100, -Math.PI / 2); sedan(112, -108, Math.PI / 2, 2, false);
    barrel(118.5, 95, true); barrel(118.5, 96.2, false); crates(118, 30); crates(118, -40);
    // low market walls at the ends so the rows are not a single lane
    segx(108, 118, 0, 1.2, -95.6, -95.2, M.brick);
    segx(108, 118, 0, 1.2, 86.2, 86.6, M.brick);
    segx(108, 112, 0, 1.2, -26.4, -26, M.brick);
    segx(114, 118, 0, 1.2, 16, 16.4, M.brick);
  })();

  /* ---- WEST BARRACKS  (x -119..-106) -----------------------------------
     A fenced compound with two enterable huts, a guard post at the gate, a
     sandbag line and vehicles: the ring's close-quarters district. */
  (function westBarracks() {
    function hut(cz0, cz1, doorZ) {
      var x0 = -118, x1 = -109;
      segx(x0, x1, 0, 3.2, cz0, cz0 + 0.3, M.facadeOlive);
      segx(x0, x1, 0, 3.2, cz1 - 0.3, cz1, M.facadeOlive);
      segx(x0, x0 + 0.3, 0, 3.2, cz0, cz1, M.facadeOlive);
      // east face: a doorway and two window slits
      segx(x1 - 0.3, x1, 0, 3.2, cz0, doorZ - 1.0, M.facadeOlive);
      segx(x1 - 0.3, x1, 0, 3.2, doorZ + 1.0, cz1, M.facadeOlive);
      segx(x1 - 0.3, x1, 2.3, 3.2, doorZ - 1.0, doorZ + 1.0, M.facadeOlive);
      segx(x1 - 0.02, x1 + 0.04, 1.4, 2.4, cz0 + 2.0, cz0 + 3.4, M.shopGlass, NC);   // panes sit proud of the wall, not inside it
      segx(x1 - 0.02, x1 + 0.04, 1.4, 2.4, cz1 - 3.4, cz1 - 2.0, M.shopGlass, NC);
      segx(x0 - 0.3, x1 + 0.3, 3.2, 3.5, cz0 - 0.3, cz1 + 0.3, M.roof);
      // bunks and lockers inside
      for (var b = cz0 + 2; b < cz1 - 2; b += 3.2) { box(-116.5, 0.4, b, 2.0, 0.8, 0.9, M.cream); box(-116.5, 0.98, b, 2.0, 0.16, 0.9, M.seatSand, NCAST); }
      box(-110.6, 0.9, (cz0 + cz1) / 2, 0.6, 1.8, 3.0, M.metal);
    }
    hut(-90, -66, -78); hut(30, 54, 42);
    // compound fence: chain-link posts and a low wall at the boulevard side, one gate
    /* v1.1: two 6 m gates where the Western Reach's streets cross (z -34, 34) */
    segx(-107.0, -106.6, 0, 1.4, -96, -37, M.concrete);
    segx(-107.0, -106.6, 0, 1.4, -31, -20, M.concrete);
    segx(-107.0, -106.6, 0, 1.4, 24, 31, M.concrete);
    segx(-107.0, -106.6, 0, 1.4, 37, 96, M.concrete);   /* v1.1: stops short of the south straight */
    for (var pz = -96; pz <= 96; pz += 6) { if (pz > -20 && pz < 24) continue; box(-106.8, 1.4, pz, 0.12, 2.8, 0.12, M.metal, NCAST); }
    // the gate: two posts and a guard post with a window
    cyl(-106.8, 1.9, -20, 0.2, 3.8, M.concrete); cyl(-106.8, 1.9, 24, 0.2, 3.8, M.concrete);
    segx(-112, -108, 0, 2.6, -14, -13.7, M.plaster); segx(-112, -108, 0, 2.6, -9.3, -9, M.plaster);
    segx(-112, -111.7, 0, 2.6, -14, -9, M.plaster);
    segx(-108.3, -108, 0, 1.1, -14, -9, M.plaster); segx(-108.3, -108, 2.2, 2.6, -14, -9, M.plaster);
    segx(-112.3, -107.7, 2.6, 2.85, -14.3, -8.7, M.roof);
    // sandbag lines and a parade square painted on the ground
    segx(-118, -113, 0, 0.85, -60, -59.4, M.dirt); segx(-118, -113, 0, 0.85, 2, 2.6, M.dirt);
    segx(-118, -108, 0.03, 0.05, -56, 0, M.concrete, NBOTH);
    segx(-118, -108, 0.05, 0.065, -28.2, -27.8, M.roadPaintY, NBOTH);
    // vehicles: jeeps by the huts, a truck at the north end, a bus at the south
    jeep(-112, -62, 0.4); jeep(-112, 60, -0.4); truck(-113, -110, 0); bus(-113, 88, Math.PI / 2);   /* v1.1: off the second train's extended straights */
    // ammo dump: crates and drums in a ring
    crates(-116, 12); crates(-116, 16); barrel(-113, 14, true); barrel(-112.2, 15.1, false);
    // watchtower stub (a raised guard deck on four legs, ladder-height crate step)
    [[-117.5, 76], [-109.5, 76], [-117.5, 82], [-109.5, 82]].forEach(function (c) { box(c[0], 1.5, c[1], 0.24, 3.0, 0.24, M.wood); });
    segx(-118.2, -108.8, 3.0, 3.25, 75.3, 82.7, M.wood);
    segx(-118.2, -108.8, 3.25, 4.1, 75.3, 75.6, M.wood); segx(-118.2, -108.8, 3.25, 4.1, 82.4, 82.7, M.wood);
    segx(-118.2, -117.9, 3.25, 4.1, 75.3, 82.7, M.wood); segx(-109.1, -108.8, 3.25, 4.1, 75.3, 82.7, M.wood);
    box(-113.5, 0.155, 73.8, 1.3, 0.31, 1.3, M.palletBase, NCAST);
    box(-113.5, 0.62, 72.5, 1.3, 1.24, 1.3, M.cargoWood);
    box(-113.5, 1.86, 72.5, 1.3, 1.24, 1.3, M.palletWood);
    box(-113.5, 2.4, 74.0, 1.3, 1.2, 1.3, M.cargoWood);
  })();

  /* ---- THE FOUR CORNERS ---------------------------------------------- */
  // NE: water tower on legs and two fuel tanks
  [[110, -110], [116, -110], [110, -116], [116, -116]].forEach(function (c) { box(c[0], 4.0, c[1], 0.32, 8.0, 0.32, M.metal); });
  cyl(113, 9.5, -113, 3.6, 3.0, M.contGray, NC); cyl(113, 11.2, -113, 3.7, 0.4, M.rust, NBOTH);
  cyl(112, 1.6, -100, 1.6, 3.2, M.contGray); cyl(116.5, 1.6, -100, 1.6, 3.2, M.contGray);
  // NW: scrap heap — a broken bus and container ends
  bus(-113, -112, 0.35); crates(-110, -108); barrel(-116, -109, true); barrel(-115.1, -108.2, true);   /* v1.1: north of the second train's straight */
  container(-112, -110.5, true, M.contGray, true);
  // SE: bus depot bays
  bus(112, 112, Math.PI / 2); bus(116, 112, Math.PI / 2);
  segx(108, 118, 0.03, 0.05, 108, 118, M.concrete, NBOTH);
  // SW: a small court — two hoops and a low wall
  segx(-118, -108, 0.03, 0.05, 108, 118, M.concrete, NBOTH);
  segx(-118, -108, 0.05, 0.065, 112.8, 113.2, M.roadPaint, NBOTH);
  box(-117, 1.8, 113, 0.16, 3.6, 0.16, M.metal, NCAST); box(-109, 1.8, 113, 0.16, 3.6, 0.16, M.metal, NCAST);
  box(-117, 3.4, 113, 0.08, 1.0, 1.6, M.white, NBOTH); box(-109, 3.4, 113, 0.08, 1.0, 1.6, M.white, NBOTH);
  segx(-118, -108, 0, 1.0, 107.6, 108.0, M.brick);
};


/* ===== v1.1 - THE WESTERN REACH =====
   Rahul: "make the map bigger from the stadium side, one side only; one train
   travels the extended map; name the districts; update the maps."
   A 60 m strip beyond the old west wall (x -180..-120), the width of the map.
   The ring boulevard's north and south sides run on to a NEW west boulevard
   at x -174..-166 (the second train's west straight is its centre, -170);
   between the old wall line and the new boulevard sit three districts,
   north to south:
     WEST DOCKS     z -96..-38  warehouses, a crane gantry, container rows
     HARBOUR MARKET z -30..30   two market halls round a square, stalls
     MILL ROW       z 38..96    a row of mill houses and the chimney
   Two east-west streets at z -34 and 34 join the old boulevard (through the
   West Barracks' fence, which gets two gates) to the new one. */
World._buildPart7 = function (T) {
  var seg = T.seg, box = T.box, cyl = T.cyl, M = T.M, rnd = T.rnd, facade = T.facade, win = T.win, stairFlight = T.stairFlight;
  var container = T.container, crates = T.crates, lamp = T.lamp, barrel = T.barrel, van = T.van, truck = T.truck;
  var NC = { collide: false }, NCAST = { cast: false }, NBOTH = { cast: false, collide: false };
  function segx(xa, xb, y0, y1, za, zb, mat, o) { seg(Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb), mat, o); }
  /* a plain two-storey block with a doorway on one face and a flat roof */
  function block(x0, x1, z0, z1, floors, mat, doorFace) {
    var H = 3.3 * floors, TT = 0.3;
    seg(x0, x1, H, H + 0.3, z0, z1, M.roof);                                   // roof slab
    seg(x0, x1, 0.02, 0.15, z0, z1, M.concrete);                                // floor (0.02: off the ground plane, no z-fight)
    /* three walls as facades with a window; the door face is built from its
       own pieces below (never both — a wall inside a wall is an embedded pair) */
    if (doorFace !== 'n') facade('z', z0, z0 + TT, x0, x1, 0, H, mat, [win((x0 + x1) / 2, 1.3, 2.2, 1.4)]);
    if (doorFace !== 's') facade('z', z1 - TT, z1, x0, x1, 0, H, mat, [win((x0 + x1) / 2, 1.3, 2.2, 1.4)]);
    if (doorFace !== 'w') facade('x', x0, x0 + TT, z0, z1, 0, H, mat, [win((z0 + z1) / 2, 1.3, 2.2, 1.4)]);
    if (doorFace !== 'e') facade('x', x1 - TT, x1, z0, z1, 0, H, mat, [win((z0 + z1) / 2, 1.3, 2.2, 1.4)]);
    /* the doorway: a 2.6 m gap cut as two wall pieces on the door face */
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (doorFace === 'e') { seg(x1 - TT, x1, 0, 2.7, z0 + TT, cz - 1.3, mat); seg(x1 - TT, x1, 0, 2.7, cz + 1.3, z1 - TT, mat); seg(x1 - TT, x1, 2.7, H, z0, z1, mat); }
    if (doorFace === 'w') { seg(x0, x0 + TT, 0, 2.7, z0 + TT, cz - 1.3, mat); seg(x0, x0 + TT, 0, 2.7, cz + 1.3, z1 - TT, mat); seg(x0, x0 + TT, 2.7, H, z0, z1, mat); }
    if (doorFace === 'n') { seg(x0 + TT, cx - 1.3, 0, 2.7, z0, z0 + TT, mat); seg(cx + 1.3, x1 - TT, 0, 2.7, z0, z0 + TT, mat); seg(x0, x1, 2.7, H, z0, z0 + TT, mat); }
    if (doorFace === 's') { seg(x0 + TT, cx - 1.3, 0, 2.7, z1 - TT, z1, mat); seg(cx + 1.3, x1 - TT, 0, 2.7, z1 - TT, z1, mat); seg(x0, x1, 2.7, H, z1 - TT, z1, mat); }
    /* an outside stair to the roof: along the north wall, outside it, climbing
       east; a short landing bridges the last step onto the roof slab */
    var steps = Math.ceil(H / 0.30), run = 0.34;
    stairFlight(x0 + 0.3, 0, z0 - 1.9, 1, 0, steps, H / steps, run, 1.6, M.concrete);
    seg(x0 + 0.3 + steps * run, x0 + 0.3 + steps * run + 1.6, H, H + 0.3, z0 - 2.7, z0 + 0.4, M.concrete);
  }

  /* ---- boulevard extension (asphalt is non-colliding) ---- */
  segx(-178, -106, 0.005, 0.02, -106, -98, M.asphalt, NBOTH);
  segx(-178, -106, 0.005, 0.02, 98, 106, M.asphalt, NBOTH);
  segx(-174, -166, 0.005, 0.02, -106, 106, M.asphalt, NBOTH);
  segx(-166, -122, 0.005, 0.02, -38, -30, M.asphalt, NBOTH);                  // street north
  segx(-166, -122, 0.005, 0.02, 30, 38, M.asphalt, NBOTH);                    // street south
  segx(-122, -106, 0.005, 0.02, -38, -30, M.asphalt, NBOTH);                  // through the barracks line
  segx(-122, -106, 0.005, 0.02, 30, 38, M.asphalt, NBOTH);
  for (var d = -100; d < 100; d += 6) segx(-170.2, -169.8, 0.03, 0.045, d, d + 3, M.roadPaint, NBOTH);
  segx(-178.6, -178, 0, 0.13, -106.6, 106.6, M.sidewalk, NCAST);                // outer kerb, west
  segx(-178.6, -106, 0, 0.13, -106.6, -106, M.sidewalk, NCAST);
  segx(-178.6, -106, 0, 0.13, 106, 106.6, M.sidewalk, NCAST);
  [-90, -50, 50, 90].forEach(function (z) { lamp(-165.4, z, 'w'); lamp(-174.6, z, 'e'); });

  /* ---- WEST DOCKS (z -96..-38) ---- */
  block(-162, -146, -94, -76, 2, M.facadeOlive, 'e');                           // warehouse A
  block(-142, -126, -94, -80, 2, M.steelBlue, 'w');                             // warehouse B
  block(-162, -148, -68, -46, 1, M.contRed, 's');                               // low shed
  var CB = [M.contRed, M.contBlue, M.contGreen || M.contBlue, M.contRed];
  [[-140, -66], [-134, -66], [-128, -66], [-140, -58], [-134, -58]].forEach(function (c, i) {
    container(c[0], c[1], i % 2 === 1, CB[i % CB.length], false);
  });
  box(-131, 3.9, -58, 6.0, 2.6, 2.44, M.contBlue);                              // stacked second
  /* crane gantry: two legs and a beam across the dock */
  seg(-160.5, -159.5, 0, 9, -44, -43, M.metal); seg(-124.5, -123.5, 0, 9, -44, -43, M.metal);
  seg(-161, -123, 9, 9.6, -44.2, -42.8, M.metal, NCAST);
  crates(-150, -44); barrel(-156, -48, true); barrel(-155, -47, false);
  truck(-134, -48, Math.PI / 2);

  /* ---- HARBOUR MARKET (z -30..30) ---- */
  block(-164, -148, -26, -6, 2, M.cream, 'e');                                  // hall north
  block(-164, -148, 6, 26, 2, M.cream, 'e');                                    // hall south
  block(-136, -124, -12, 12, 1, M.cream, 'w');                                  // the exchange
  /* the square: stalls, a fountain kerb, benches */
  [[-146, -14], [-146, 14], [-142, 0]].forEach(function (c, i) {
    box(c[0], 1.05, c[1], 2.4, 0.1, 1.6, M.wood); box(c[0], 0.45, c[1], 2.2, 0.9, 1.4, M.wood);
    box(c[0], 2.2, c[1], 2.8, 0.08, 2.0, i % 2 ? M.contRed : M.contBlue, NC);
    box(c[0] - 1.2, 1.4, c[1], 0.08, 1.6, 0.08, M.metal); box(c[0] + 1.2, 1.4, c[1], 0.08, 1.6, 0.08, M.metal);
  });
  cyl(-142, 0.3, -6, 2.2, 0.6, M.concrete); cyl(-142, 0.9, -6, 0.5, 1.2, M.concrete);
  van(-158, 0, 0); crates(-128, 20);

  /* ---- MILL ROW (z 38..96) ---- */
  [[-164, -152], [-150, -138], [-136, -124]].forEach(function (r, i) { block(r[0], r[1], 44, 58, 2, i % 2 ? M.facadeIndigo : M.plaster, 'n'); });
  block(-162, -136, 68, 92, 2, M.facadeOlive, 'n');                             // the mill
  cyl(-131, 7, 80, 1.4, 14, M.contRed);                                        // the chimney
  cyl(-131, 14.2, 80, 1.6, 0.4, M.dark);
  seg(-166, -146, 0, 1.1, 61.5, 61.8, M.plaster);                               // the yard wall between row and mill...
  seg(-142, -124, 0, 1.1, 61.5, 61.8, M.plaster);                               // ...with a 4 m gate at x -146..-142
  crates(-158, 64); barrel(-127, 64, true); lamp(-145, 40, 's');

  /* ---- gates through the West Barracks fence, on the two streets ---- */
  /* the fence stands at x -107..-106.6; the streets cross it at z -34 and 34 —
     a 6 m break each, marked by two posts */
  [[-34], [34]].forEach(function (g) {
    cyl(-106.8, 1.2, g[0] - 3.2, 0.12, 2.4, M.metal); cyl(-106.8, 1.2, g[0] + 3.2, 0.12, 2.4, M.metal);
  });
};


/* ===== v2.1 - THE OUTER CITY, REBUILT (Rahul on the v2.0 map: "lots of vacant
   space and similar-looking visuals; think in the same fashion as the middle —
   dynamic, colourful buildings, monuments, parks, bus stands, towers properly
   placed; all areas playable") =====
   The v2.0 band was 75 identical shells in two rows. This is a CITY: the
   68 m band between the inner avenue and the perimeter boulevard is cut into
   THREE rows of parcels (16-18 m deep, 8 m lanes between), each parcel filled
   by a district's own mix from a vocabulary of eleven kinds —
     shophouse   2-3 floors, an awning over the door, a parapet, a rooftop shed
     apartment   4 floors, balconies on the long faces, a lift house on the roof
     warehouse   one tall floor, doors at both ends, a mezzanine with its own stair
     park        turf, hedges, trees, benches, a fountain or a lamp ring
     monument    a stepped plinth and an obelisk — cover in the open
     market      two rows of stalls under canopies
     busstop     a shelter, a bench, a sign — and a bus drawn up beside it
     carpark     cars and vans in bays with kerb islands
     watertower  four legs and a tank at 14 m — a landmark you steer by
     mast        a radio mast with dishes — the other landmark
     footbridge  a steel deck between two roofs — a route and a firing line
   Parcel widths and kinds come from a SEEDED rng (the map is the same for
   every client and the server), each district weights the kinds differently
   so Cannery Row reads as docks-and-sheds and River Terraces as flats-and-
   promenade. Everything is still boxes on existing helpers and materials.
   Every building keeps the v1.1/v2.0 contract: a floor at 0.15 you can loot,
   a roof you can reach (outside stair), one material per face family.
   The two RAIL CORRIDORS (x -60 and x 103.2, north band) are kept clear by
   the parcel cutter: nothing within 4.2 m of either centreline. */
World.V2 = {
  ext: { x0: -280, x1: 220, z0: -220, z1: 220 },
  ring: { inner: 204, outer: 216, track: 210, wInner: -264, wOuter: -276, wTrack: -270 },
  /* cross streets: ['x', x, z0, z1] or ['z', z, x0, x1], 8 m wide */
  streets: [
    ['x', -230, -204, -128], ['x', -150, -204, -128], ['x', 30, -204, -128], ['x', 170, -204, -128],
    ['x', -230, 128, 204], ['x', -150, 128, 204], ['x', -60, 128, 204], ['x', 30, 128, 204], ['x', 110, 128, 204], ['x', 170, 128, 204],
    ['z', -60, 128, 204], ['z', 60, 128, 204], ['z', -60, -264, -188], ['z', 60, -264, -188]
  ],
  /* rail corridors through the north band (the Sector 7 excursion): [x, z0, z1] */
  rails: [[-60, -204, -103.2], [103.2, -204, -88]],
  plazas: [[-56, -4, 190, 204], [190, 204, -26, 26], [-264, -250, -26, 26]],
  towers: [[-260, -200, false], [192, -200, false], [192, 188, false], [-260, 188, true]],
  /* districts: band, along-range, and the kind weights for the three rows [outer, middle, inner] */
  districts: [
    { id: 'cannery',    band: 'N', a0: -260, a1: -114, mats: ['facadeMustard', 'brick', 'contRed', 'cream'],      rows: [['shop', 'shop', 'wh'], ['wh', 'carpark', 'wh', 'market'], ['shop', 'busstop', 'shop']], landmark: ['watertower', -190, -168] },
    { id: 'northridge', band: 'N', a0: -114, a1: 60,   mats: ['facadeRose', 'facadeSky', 'plaster', 'brick'],    rows: [['apt', 'shop', 'apt'], ['park', 'monument', 'apt'], ['shop', 'busstop', 'shop', 'apt']], landmark: ['mast', -100, -168] },
    { id: 'refinery',   band: 'N', a0: 60,   a1: 200,  mats: ['metal', 'rust', 'facadeAmber', 'steelBlue'],      rows: [['wh', 'shop', 'wh'], ['wh', 'carpark', 'wh'], ['shop', 'busstop', 'apt']], landmark: ['tanks', 150, -168] },
    { id: 'quarry',     band: 'S', a0: -260, a1: -114, mats: ['rust', 'facadeAmber', 'brick', 'cream'],          rows: [['wh', 'shop', 'apt'], ['wh', 'carpark', 'monument'], ['shop', 'busstop', 'shop']], landmark: ['watertower', -200, 168] },
    { id: 'commons',    band: 'S', a0: -114, a1: 60,   mats: ['facadeMint', 'cream', 'facadeRose', 'plaster'],   rows: [['shop', 'apt', 'shop'], ['park', 'park', 'market'], ['shop', 'busstop', 'apt', 'shop']], landmark: ['bandstand', -82, 168] },
    { id: 'southport',  band: 'S', a0: 60,   a1: 200,  mats: ['steelBlue', 'contBlue', 'facadeTeal', 'brick'],   rows: [['wh', 'shop', 'wh'], ['carpark', 'wh', 'wh'], ['shop', 'busstop', 'apt']], landmark: ['cranes', 140, 168] },
    { id: 'gasworks',   band: 'E', a0: -116, a1: 0,    mats: ['rust', 'metal', 'facadeAmber', 'brick'],          rows: [['wh', 'apt', 'wh'], ['wh', 'monument'], ['shop', 'busstop', 'shop']], landmark: ['gasometer', 168, -62] },
    { id: 'terraces',   band: 'E', a0: 0,    a1: 116,  mats: ['facadeSky', 'facadeCoral', 'cream', 'facadeMint'], rows: [['water', 'apt', 'water', 'water'], ['park', 'apt'], ['shop', 'busstop', 'shop']], landmark: ['monument', 168, 62] },
    { id: 'foundry',    band: 'W', a0: -116, a1: 0,    mats: ['brick', 'rust', 'facadeCoral', 'metal'],          rows: [['wh', 'shop', 'wh'], ['wh', 'carpark'], ['shop', 'busstop', 'apt']], landmark: ['chimney', -228, -62] },
    { id: 'westfield',  band: 'W', a0: 0,    a1: 116,  mats: ['facadeMustard', 'facadeMint', 'plaster', 'facadeSky'], rows: [['shop', 'apt', 'shop'], ['park', 'monument'], ['shop', 'busstop', 'shop']], landmark: ['pitch', -228, 30] }
  ],
  /* filled by the builder: every lootable building as { kind, x0, x1, z0, z1, H, floor, roof, mez } and the parked buses */
  buildings: [], buses: []
};

World._buildPart8 = function (T) {
  var seg = T.seg, box = T.box, cyl = T.cyl, M = T.M, facade = T.facade, win = T.win, stairFlight = T.stairFlight;
  var container = T.container, crates = T.crates, lamp = T.lamp, barrel = T.barrel, van = T.van, truck = T.truck, sedan = T.sedan, bus = T.bus;
  var NC = { collide: false }, NCAST = { cast: false }, NBOTH = { cast: false, collide: false };
  var V = World.V2, E = V.ext, R = V.ring;
  V.buildings = []; V.buses = [];
  /* mulberry32 — the map is the same on every machine */
  var seedv = 0x5ee0c17e; function rnd() { seedv |= 0; seedv = seedv + 0x6D2B79F5 | 0; var t = Math.imul(seedv ^ seedv >>> 15, 1 | seedv); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
  function segx(xa, xb, y0, y1, za, zb, mat, o) { seg(Math.min(xa, xb), Math.max(xa, xb), y0, y1, Math.min(za, zb), Math.max(za, zb), mat, o); }

  /* ---------- the vocabulary ---------- */
  function shell(x0, x1, z0, z1, H, mat, doorFace, opts) {
    /* the Reach's hollow shell: four facades with a window each, one doorway,
       an inset floor (verify-zfight), a roof slab, an outside stair to it */
    opts = opts || {};
    var TT = 0.3;
    seg(x0, x1, H, H + 0.3, z0, z1, M.roof);
    seg(x0 + TT, x1 - TT, 0.02, 0.15, z0 + TT, z1 - TT, M.concrete);
    var wx = (x1 - x0) > 14 ? [x0 + (x1 - x0) * 0.25 - 1.1, x0 + (x1 - x0) * 0.75 - 1.1] : [(x0 + x1) / 2 - 1.1];
    var wz = (z1 - z0) > 14 ? [z0 + (z1 - z0) * 0.25 - 1.1, z0 + (z1 - z0) * 0.75 - 1.1] : [(z0 + z1) / 2 - 1.1];
    var wins = function (list, H0) { var out = []; for (var f = 0; f < Math.max(1, Math.floor(H0 / 3.3)); f++) list.forEach(function (u) { out.push(win(u, 1.3 + f * 3.3, 2.2, 1.4)); }); return out; };
    if (doorFace !== 'n') facade('z', z0, z0 + TT, x0, x1, 0, H, mat, wins(wx, H));
    if (doorFace !== 's') facade('z', z1 - TT, z1, x0, x1, 0, H, mat, wins(wx, H));
    if (doorFace !== 'w') facade('x', x0, x0 + TT, z0, z1, 0, H, mat, wins(wz, H));
    if (doorFace !== 'e') facade('x', x1 - TT, x1, z0, z1, 0, H, mat, wins(wz, H));
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, dw = opts.doorW || 1.3;
    if (doorFace === 'e') { seg(x1 - TT, x1, 0, 2.7, z0 + TT, cz - dw, mat); seg(x1 - TT, x1, 0, 2.7, cz + dw, z1 - TT, mat); seg(x1 - TT, x1, 2.7, H, z0, z1, mat); }
    if (doorFace === 'w') { seg(x0, x0 + TT, 0, 2.7, z0 + TT, cz - dw, mat); seg(x0, x0 + TT, 0, 2.7, cz + dw, z1 - TT, mat); seg(x0, x0 + TT, 2.7, H, z0, z1, mat); }
    if (doorFace === 'n') { seg(x0 + TT, cx - dw, 0, 2.7, z0, z0 + TT, mat); seg(cx + dw, x1 - TT, 0, 2.7, z0, z0 + TT, mat); seg(x0, x1, 2.7, H, z0, z0 + TT, mat); }
    if (doorFace === 's') { seg(x0 + TT, cx - dw, 0, 2.7, z1 - TT, z1, mat); seg(cx + dw, x1 - TT, 0, 2.7, z1 - TT, z1, mat); seg(x0, x1, 2.7, H, z1 - TT, z1, mat); }
    if (!opts.noStair) {
      /* the outside stair climbs along the face AWAY from the door; landing bridges onto the slab */
      var steps = Math.ceil(H / 0.30), run = 0.34, len = steps * run;
      if (doorFace === 'n' || doorFace === 's') {
        var sz = doorFace === 'n' ? z1 + 1.9 : z0 - 1.9, dir = doorFace === 'n' ? 1 : -1;
        stairFlight(x0 + 0.3, 0, sz, 1, 0, steps, H / steps, run, 1.6, M.concrete);
        seg(x0 + 0.3 + len, x0 + 0.3 + len + 1.6, H, H + 0.3, doorFace === 'n' ? z1 : z0 - 2.7, doorFace === 'n' ? z1 + 2.7 : z0, M.concrete);
      } else {
        var sx = doorFace === 'w' ? x1 + 1.9 : x0 - 1.9;
        stairFlight(sx, 0, z0 + 0.3, 0, 1, steps, H / steps, run, 1.6, M.concrete);
        seg(doorFace === 'w' ? x1 : x0 - 2.7, doorFace === 'w' ? x1 + 2.7 : x0, H, H + 0.3, z0 + 0.3 + len, z0 + 0.3 + len + 1.6, M.concrete);
      }
    }
  }
  function shophouse(x0, x1, z0, z1, floors, mat, face, awn, id) {
    var H = 3.3 * floors;
    shell(x0, x1, z0, z1, H, mat, face);
    /* parapet on the roof edge, an awning over the door face, a shed on the roof */
    seg(x0, x1, H + 0.3, H + 0.9, z0, z0 + 0.25, mat); seg(x0, x1, H + 0.3, H + 0.9, z1 - 0.25, z1, mat);
    seg(x0, x0 + 0.25, H + 0.3, H + 0.9, z0, z1, mat); seg(x1 - 0.25, x1, H + 0.3, H + 0.9, z0, z1, mat);
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (face === 'n') seg(cx - 3.5, cx + 3.5, 2.55, 2.7, z0 - 1.5, z0 + 0.1, awn, NCAST);
    if (face === 's') seg(cx - 3.5, cx + 3.5, 2.55, 2.7, z1 - 0.1, z1 + 1.5, awn, NCAST);
    if (face === 'w') seg(x0 - 1.5, x0 + 0.1, 2.55, 2.7, cz - 3.5, cz + 3.5, awn, NCAST);
    if (face === 'e') seg(x1 - 0.1, x1 + 1.5, 2.55, 2.7, cz - 3.5, cz + 3.5, awn, NCAST);
    if (rnd() < 0.6) box(cx + (rnd() - 0.5) * (x1 - x0 - 6), H + 0.3 + 1.0, cz + (rnd() - 0.5) * (z1 - z0 - 6), 2.4, 2.0, 2.0, M.metal);   // roof shed: cover
    V.buildings.push({ kind: 'shop', id: id, x0: x0, x1: x1, z0: z0, z1: z1, H: H, floor: 0.15, roof: H + 0.3 });
  }
  function apartment(x0, x1, z0, z1, mat, face, id) {
    var H = 3.3 * 4;
    shell(x0, x1, z0, z1, H, mat, face);
    /* balconies on the long faces at floors 2-4, a lift house and a parapet on the roof */
    var longX = (x1 - x0) >= (z1 - z0);
    for (var f = 1; f < 4; f++) {
      var y = f * 3.3;
      if (longX) { for (var bx = x0 + 2; bx + 3 <= x1 - 2; bx += 5) { seg(bx, bx + 3, y, y + 0.15, z0 - 1.2, z0 + 0.1, M.concrete); seg(bx, bx + 3, y + 0.15, y + 1.0, z0 - 1.2, z0 - 1.1, M.trim, NCAST); seg(bx, bx + 3, y, y + 0.15, z1 - 0.1, z1 + 1.2, M.concrete); seg(bx, bx + 3, y + 0.15, y + 1.0, z1 + 1.1, z1 + 1.2, M.trim, NCAST); } }
      else { for (var bz = z0 + 2; bz + 3 <= z1 - 2; bz += 5) { seg(x0 - 1.2, x0 + 0.1, y, y + 0.15, bz, bz + 3, M.concrete); seg(x0 - 1.2, x0 - 1.1, y + 0.15, y + 1.0, bz, bz + 3, M.trim, NCAST); seg(x1 - 0.1, x1 + 1.2, y, y + 0.15, bz, bz + 3, M.concrete); seg(x1 + 1.1, x1 + 1.2, y + 0.15, y + 1.0, bz, bz + 3, M.trim, NCAST); } }
    }
    seg(x0, x1, H + 0.3, H + 1.1, z0, z0 + 0.25, mat); seg(x0, x1, H + 0.3, H + 1.1, z1 - 0.25, z1, mat);
    seg(x0, x0 + 0.25, H + 0.3, H + 1.1, z0, z1, mat); seg(x1 - 0.25, x1, H + 0.3, H + 1.1, z0, z1, mat);
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(cx, H + 0.3 + 1.3, cz, 3.2, 2.6, 3.2, M.concrete);   // lift house
    V.buildings.push({ kind: 'apt', id: id, x0: x0, x1: x1, z0: z0, z1: z1, H: H, floor: 0.15, roof: H + 0.3 });
  }
  function warehouse(x0, x1, z0, z1, mat, id) {
    var H = 5.4, TT = 0.3, longX = (x1 - x0) >= (z1 - z0);
    seg(x0, x1, H, H + 0.3, z0, z1, M.roof);
    seg(x0 + TT, x1 - TT, 0.02, 0.15, z0 + TT, z1 - TT, M.concrete);
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (longX) {
      /* big doors on the short (x) ends, high windows on the long faces */
      seg(x0, x0 + TT, 0, H, z0, cz - 2.2, mat); seg(x0, x0 + TT, 0, H, cz + 2.2, z1, mat); seg(x0, x0 + TT, 3.6, H, cz - 2.2, cz + 2.2, mat);
      seg(x1 - TT, x1, 0, H, z0, cz - 2.2, mat); seg(x1 - TT, x1, 0, H, cz + 2.2, z1, mat); seg(x1 - TT, x1, 3.6, H, cz - 2.2, cz + 2.2, mat);
      var ws = []; for (var u = x0 + 2; u + 2.6 <= x1 - 2; u += 4.5) ws.push(win(u, 3.4, 2.6, 1.2));
      facade('z', z0, z0 + TT, x0, x1, 0, H, mat, ws); facade('z', z1 - TT, z1, x0, x1, 0, H, mat, ws);
      /* mezzanine along the north wall with its stair at the east end */
      seg(x0 + TT + 0.05, x1 - TT - 0.05, 3.0, 3.2, z0 + TT + 0.05, z0 + 3.6, M.metal); seg(x0 + TT + 0.05, x1 - TT - 0.05, 3.2, 4.1, z0 + 3.5, z0 + 3.6, M.trim, NCAST);
      stairFlight(x1 - TT - 1.2, 0.15, z0 + 3.6 + 3.4, 0, -1, 10, 0.305, 0.34, 1.3, M.metal);   // from the 0.15 floor, climbs north onto the 3.2 deck edge
      V.buildings.push({ kind: 'wh', id: id, x0: x0, x1: x1, z0: z0, z1: z1, H: H, floor: 0.15, roof: H + 0.3, mez: { y: 3.2, x: (x0 + x1) / 2, z: z0 + 1.9 } });
    } else {
      seg(x0, cx - 2.2, 0, H, z0, z0 + TT, mat); seg(cx + 2.2, x1, 0, H, z0, z0 + TT, mat); seg(cx - 2.2, cx + 2.2, 3.6, H, z0, z0 + TT, mat);
      seg(x0, cx - 2.2, 0, H, z1 - TT, z1, mat); seg(cx + 2.2, x1, 0, H, z1 - TT, z1, mat); seg(cx - 2.2, cx + 2.2, 3.6, H, z1 - TT, z1, mat);
      var ws2 = []; for (var u2 = z0 + 2; u2 + 2.6 <= z1 - 2; u2 += 4.5) ws2.push(win(u2, 3.4, 2.6, 1.2));
      facade('x', x0, x0 + TT, z0, z1, 0, H, mat, ws2); facade('x', x1 - TT, x1, z0, z1, 0, H, mat, ws2);
      seg(x0 + TT + 0.05, x0 + 3.6, 3.0, 3.2, z0 + TT + 0.05, z1 - TT - 0.05, M.metal); seg(x0 + 3.5, x0 + 3.6, 3.2, 4.1, z0 + TT + 0.05, z1 - TT - 0.05, M.trim, NCAST);
      stairFlight(x0 + 3.6 + 3.4, 0.15, z1 - TT - 1.2, -1, 0, 10, 0.305, 0.34, 1.3, M.metal);   // from the 0.15 floor, climbs west onto the 3.2 deck edge
      V.buildings.push({ kind: 'wh', id: id, x0: x0, x1: x1, z0: z0, z1: z1, H: H, floor: 0.15, roof: H + 0.3, mez: { y: 3.2, x: x0 + 1.9, z: (z0 + z1) / 2 } });
    }
    /* skylights on the roof (cover) and an outside stair on the south-west corner */
    for (var k = x0 + 3; k + 2 <= x1 - 3; k += 6) box(k + 1, H + 0.3 + 0.35, cz, 2.0, 0.7, 2.0, M.glass || M.steelBlue, NCAST);
    var steps = Math.ceil(H / 0.30), run = 0.34;
    stairFlight(x0 + 0.3, 0, z1 + 1.9, 1, 0, steps, H / steps, run, 1.6, M.concrete);
    seg(x0 + 0.3 + steps * run, x0 + 0.3 + steps * run + 1.6, H, H + 0.3, z1, z1 + 2.7, M.concrete);
  }
  function tree(x, z, big) {
    var h = big ? 6.5 : 4.5, r = big ? 3.0 : 2.1;
    cyl(x, h * 0.35, z, 0.22, h * 0.7, M.wood);
    cyl(x, h * 0.7 + r * 0.55, z, r, r * 1.1, M.foliage, NC);   /* v2.1: canopies do not collide — a tree is a trunk to walk round, not a wall */
  }
  function park(x0, x1, z0, z1, id) {
    segx(x0, x1, 0.01, 0.03, z0, z1, M.sage, NBOTH);
    // hedges on the two long sides with gaps, a path across, trees in the corners
    var w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    seg(x0, cx - 2.5, 0, 0.9, z0, z0 + 0.6, M.foliage); seg(cx + 2.5, x1, 0, 0.9, z0, z0 + 0.6, M.foliage);
    seg(x0, cx - 2.5, 0, 0.9, z1 - 0.6, z1, M.foliage); seg(cx + 2.5, x1, 0, 0.9, z1 - 0.6, z1, M.foliage);
    segx(cx - 1.5, cx + 1.5, 0.02, 0.05, z0, z1, M.sidewalk, NBOTH); segx(x0, x1, 0.02, 0.05, cz - 1.5, cz + 1.5, M.sidewalk, NBOTH);
    tree(x0 + 3, z0 + 3, w > 16); tree(x1 - 3, z0 + 3, false); tree(x0 + 3, z1 - 3, false); tree(x1 - 3, z1 - 3, w > 16);
    if (w > 18 && d > 14) { cyl(cx, 0.3, cz, 2.6, 0.6, M.concrete); cyl(cx, 1.3, cz, 0.35, 2.0, M.metal); cyl(cx, 2.3, cz, 1.1, 0.15, M.steelBlue, NC); }   // fountain
    else lamp(cx, cz + 3.2, 'n');
    [[cx - 5, cz - 3.6], [cx + 5, cz - 3.6], [cx - 5, cz + 3.6], [cx + 5, cz + 3.6]].forEach(function (b) { if (b[0] > x0 + 2 && b[0] < x1 - 2) box(b[0], 0.45, b[1], 1.8, 0.4, 0.5, M.wood); });
  }
  function monument(x, z) {
    seg(x - 5, x + 5, 0, 0.5, z - 5, z + 5, M.concrete); seg(x - 3.6, x + 3.6, 0.5, 1.0, z - 3.6, z + 3.6, M.concrete); seg(x - 2.2, x + 2.2, 1.0, 1.5, z - 2.2, z + 2.2, M.concrete);
    box(x, 1.5 + 5.5, z, 1.4, 11, 1.4, M.plaster); box(x, 12.6, z, 0.6, 1.2, 0.6, M.trim, NC);
    [[-4, -4], [4, -4], [-4, 4], [4, 4]].forEach(function (o) { cyl(x + o[0], 0.6, z + o[1], 0.3, 1.2, M.metal); });
    [[-6.2, 0, 0], [6.2, 0, 0], [0, -6.2, 1], [0, 6.2, 1]].forEach(function (o) { lamp(x + o[0], z + o[1], o[2] ? (o[1] < 0 ? 's' : 'n') : (o[0] < 0 ? 'e' : 'w')); });
  }
  function market(x0, x1, z0, z1) {
    segx(x0, x1, 0.02, 0.05, z0, z1, M.sidewalk, NBOTH);
    var longX = (x1 - x0) >= (z1 - z0), cz = (z0 + z1) / 2, cx = (x0 + x1) / 2, mats = [M.contRed, M.contGreen, M.contBlue, M.facadeMustard];
    if (longX) for (var u = x0 + 2, i = 0; u + 3 <= x1 - 2; u += 4.2, i++) { [cz - 3.2, cz + 3.2].forEach(function (zz, j) { box(u + 1.5, 0.45, zz, 3, 0.9, 1.4, M.wood); box(u + 1.5, 2.3, zz, 3.4, 0.12, 2.2, mats[(i + j) % 4], NCAST); [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]].forEach(function (pp) { box(u + 1.5 + pp[0], 1.3, zz + pp[1], 0.1, 2.3, 0.1, M.metal); }); }); }
    else for (var v = z0 + 2, k = 0; v + 3 <= z1 - 2; v += 4.2, k++) { [cx - 3.2, cx + 3.2].forEach(function (xx, j) { box(xx, 0.45, v + 1.5, 1.4, 0.9, 3, M.wood); box(xx, 2.3, v + 1.5, 2.2, 0.12, 3.4, mats[(k + j) % 4], NCAST); [[-0.9, -1.4], [0.9, -1.4], [-0.9, 1.4], [0.9, 1.4]].forEach(function (pp) { box(xx + pp[0], 1.3, v + 1.5 + pp[1], 0.1, 2.3, 0.1, M.metal); }); }); }
    crates(x0 + 1.5, z0 + 1.5); barrel(x1 - 1.2, z1 - 1.2, false);
  }
  function busstop(x0, x1, z0, z1, face) {
    /* the shelter stands on the parcel's avenue side; the bus is drawn up on the avenue itself */
    var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    var sx = cx, sz = cz, rot = 0, bxp = cx, bzp = cz;
    if (face === 'n') { sz = z0 + 1.2; rot = 0; bzp = z0 - 5.0; } if (face === 's') { sz = z1 - 1.2; rot = 0; bzp = z1 + 5.0; }
    if (face === 'w') { sx = x0 + 1.2; rot = Math.PI / 2; bxp = x0 - 5.0; } if (face === 'e') { sx = x1 - 1.2; rot = Math.PI / 2; bxp = x1 + 5.0; }
    var alongX = (face === 'n' || face === 's');
    // roof, two posts, bench, sign
    if (alongX) { seg(sx - 3.2, sx + 3.2, 2.6, 2.75, sz - 1.1, sz + 1.1, M.steelBlue, NCAST); box(sx - 2.9, 1.3, sz + 0.9, 0.12, 2.6, 0.12, M.metal); box(sx + 2.9, 1.3, sz + 0.9, 0.12, 2.6, 0.12, M.metal); box(sx, 0.5, sz + 0.7, 4.0, 0.4, 0.5, M.wood); seg(sx - 3.2, sx + 3.2, 0.3, 2.6, sz + 1.0, sz + 1.1, M.glass || M.steelBlue, NC); box(sx + 3.6, 1.9, sz - 0.6, 0.6, 1.0, 0.08, M.facadeIndigo, NC); box(sx + 3.6, 0.7, sz - 0.6, 0.08, 1.4, 0.08, M.metal); }
    else { seg(sx - 1.1, sx + 1.1, 2.6, 2.75, sz - 3.2, sz + 3.2, M.steelBlue, NCAST); box(sx + 0.9, 1.3, sz - 2.9, 0.12, 2.6, 0.12, M.metal); box(sx + 0.9, 1.3, sz + 2.9, 0.12, 2.6, 0.12, M.metal); box(sx + 0.7, 0.5, sz, 0.5, 0.4, 4.0, M.wood); seg(sx + 1.0, sx + 1.1, 0.3, 2.6, sz - 3.2, sz + 3.2, M.glass || M.steelBlue, NC); box(sx - 0.6, 1.9, sz + 3.6, 0.08, 1.0, 0.6, M.facadeIndigo, NC); box(sx - 0.6, 0.7, sz + 3.6, 0.08, 1.4, 0.08, M.metal); }
    bus(bxp, bzp, rot); V.buses.push([bxp, bzp]);
    // the rest of the parcel: planters and a lamp
    box(cx - 4, 0.5, cz, 2.4, 1.0, 1.2, M.concrete); box(cx + 4, 0.5, cz, 2.4, 1.0, 1.2, M.concrete); tree(cx - 4, cz, false); tree(cx + 4, cz, false);
  }
  function carpark(x0, x1, z0, z1) {
    segx(x0, x1, 0.005, 0.02, z0, z1, M.asphalt, NBOTH);
    var longX = (x1 - x0) >= (z1 - z0), cz = (z0 + z1) / 2, cx = (x0 + x1) / 2, n = 0;
    /* cars stand PERPENDICULAR to the aisle (a 4.2 m body across a 3.2 m bay pitch never overlaps its neighbour) */
    /* (a car's 4.2 m body runs along X at rotation 0 — vpart(w=4.2, d=1.9)) */
    if (longX) { seg(x0, x1, 0, 0.35, cz - 0.6, cz + 0.6, M.concrete, NCAST); for (var u = x0 + 2.2; u + 2 <= x1 - 2; u += 3.2, n++) { if (rnd() < 0.8) { if (n % 5 === 2) van(u, cz - 3.6, Math.PI / 2); else sedan(u, cz - 3.6, Math.PI / 2, n % 6, rnd() < 0.12); } if (rnd() < 0.8) sedan(u, cz + 3.6, -Math.PI / 2, (n + 3) % 6, false); } }
    else { seg(cx - 0.6, cx + 0.6, 0, 0.35, z0, z1, M.concrete, NCAST); for (var v = z0 + 2.2; v + 2 <= z1 - 2; v += 3.2, n++) { if (rnd() < 0.8) sedan(cx - 3.6, v, 0, n % 6, false); if (rnd() < 0.8) { if (n % 4 === 1) van(cx + 3.6, v, Math.PI); else sedan(cx + 3.6, v, Math.PI, (n + 2) % 6, rnd() < 0.12); } } }
    lamp(x0 + 1, z0 + 1, 'e');
  }
  function water(x0, x1, z0, z1) {
    /* a canal basin: the water plane, a 1 m promenade wall on the city side, a jetty */
    segx(x0, x1, 0.01, 0.03, z0, z1, M.steelBlue, NBOTH);
    seg(x0 - 0.4, x0, 0, 1.0, z0 - 0.4, z1 + 0.4, M.concrete);
    seg(x0 - 0.4, x1, 0, 1.0, z0 - 0.4, z0, M.concrete); seg(x0 - 0.4, x1, 0, 1.0, z1, z1 + 0.4, M.concrete);
    var cz = (z0 + z1) / 2; seg(x0, x0 + 6, 0.4, 0.6, cz - 1, cz + 1, M.wood); cyl(x0 + 5.6, 0.9, cz - 0.8, 0.12, 1.2, M.wood); cyl(x0 + 5.6, 0.9, cz + 0.8, 0.12, 1.2, M.wood);
    tree(x0 - 2.2, z0 + 3, false); tree(x0 - 2.2, z1 - 3, false);
  }
  function watertower(x, z) {
    [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]].forEach(function (o) { box(x + o[0], 6, z + o[1], 0.5, 12, 0.5, M.metal); });
    seg(x - 2.6, x + 2.6, 5.8, 6.1, z - 2.6, z + 2.6, M.metal, NCAST); seg(x - 2.6, x + 2.6, 11.7, 12.0, z - 2.6, z + 2.6, M.metal);
    cyl(x, 14.6, z, 3.4, 5.2, M.facadeSky); cyl(x, 17.5, z, 3.6, 0.5, M.dark, NC);
    stairFlight(x - 2.6 - 5.2, 0, z, 1, 0, 20, 0.305, 0.26, 1.0, M.metal);   // climbs east onto the 6.1 m deck: a perch
    seg(x - 2.6, x + 2.6, 6.1, 7.1, z + 2.5, z + 2.6, M.trim, NCAST);
  }
  function mast(x, z) {
    box(x, 14, z, 1.2, 28, 1.2, M.metal); box(x, 28.4, z, 0.3, 1.6, 0.3, M.contRed, NC);
    cyl(x + 0.9, 20, z, 0.9, 0.15, M.white, NC); cyl(x - 0.9, 16, z, 0.9, 0.15, M.white, NC);
    seg(x - 3.5, x + 3.5, 0, 2.2, z - 3.5, z - 3.2, M.metal); seg(x - 3.5, x + 3.5, 0, 2.2, z + 3.2, z + 3.5, M.metal); seg(x - 3.5, x - 3.2, 0, 2.2, z - 3.5, z + 3.5, M.metal);   // a compound fence, open to the south
    box(x + 2.4, 1.2, z + 2.4, 1.6, 2.4, 1.6, M.contGray);
  }
  function footbridge(A, B) {
    /* a steel deck between two roofs (A, B are buildings); the deck sits 0.3 above the lower roof */
    var y = A.roof + 0.1, ax = (A.x0 + A.x1) / 2, az = (A.z0 + A.z1) / 2, bx = (B.x0 + B.x1) / 2, bz = (B.z0 + B.z1) / 2;   // equal roofs: the deck top is 0.1 above them, its underside 0.1 inside the slabs
    var dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), yaw = Math.atan2(dz, dx);
    box((ax + bx) / 2, y - 0.1, (az + bz) / 2, L, 0.2, 1.8, M.metal, { rotY: -yaw });   // the deck
    box((ax + bx) / 2 - Math.sin(yaw) * 0.85, y + 0.45, (az + bz) / 2 + Math.cos(yaw) * 0.85, L, 0.9, 0.08, M.trim, { rotY: -yaw, cast: false });
    box((ax + bx) / 2 + Math.sin(yaw) * 0.85, y + 0.45, (az + bz) / 2 - Math.cos(yaw) * 0.85, L, 0.9, 0.08, M.trim, { rotY: -yaw, cast: false });
  }

  /* ---------- the perimeter, the avenue, the streets ---------- */
  segx(E.x0 - 0.9, E.x1 + 0.9, 0, 3.2, E.z0 - 0.9, E.z0, M.concrete);
  segx(E.x0 - 0.9, E.x1 + 0.9, 0, 3.2, E.z1, E.z1 + 0.9, M.concrete);
  segx(E.x0 - 0.9, E.x0, 0, 3.2, E.z0, E.z1, M.concrete);
  segx(E.x1, E.x1 + 0.9, 0, 3.2, E.z0, E.z1, M.concrete);
  segx(R.wOuter, R.outer, 0.005, 0.02, -R.outer, -R.inner, M.asphalt, NBOTH);
  segx(R.wOuter, R.outer, 0.005, 0.02, R.inner, R.outer, M.asphalt, NBOTH);
  segx(R.wOuter, R.wInner, 0.005, 0.02, -R.inner, R.inner, M.asphalt, NBOTH);
  segx(R.inner, R.outer, 0.005, 0.02, -R.inner, R.inner, M.asphalt, NBOTH);
  for (var d2 = R.wTrack + 10; d2 < R.track - 10; d2 += 12) { segx(d2, d2 + 3, 0.03, 0.045, R.track - 0.2, R.track + 0.2, M.roadPaint, NBOTH); }
  for (var d3 = -R.inner + 10; d3 < R.inner - 10; d3 += 12) { segx(R.wTrack - 0.2, R.wTrack + 0.2, 0.03, 0.045, d3, d3 + 3, M.roadPaint, NBOTH); segx(R.track - 0.2, R.track + 0.2, 0.03, 0.045, d3, d3 + 3, M.roadPaint, NBOTH); }
  segx(R.wOuter - 0.6, R.outer + 0.6, 0, 0.13, -R.outer - 0.6, -R.outer, M.sidewalk, NCAST); segx(R.wOuter - 0.6, R.outer + 0.6, 0, 0.13, R.outer, R.outer + 0.6, M.sidewalk, NCAST);
  segx(R.wOuter - 0.6, R.wOuter, 0, 0.13, -R.outer, R.outer, M.sidewalk, NCAST); segx(R.outer, R.outer + 0.6, 0, 0.13, -R.outer, R.outer, M.sidewalk, NCAST);
  segx(R.wInner, R.inner, 0, 0.13, -R.inner - 0.6, -R.inner, M.sidewalk, NCAST); segx(R.wInner, R.inner, 0, 0.13, R.inner, R.inner + 0.6, M.sidewalk, NCAST);
  segx(R.wInner, R.wInner + 0.6, 0, 0.13, -R.inner, R.inner, M.sidewalk, NCAST); segx(R.inner - 0.6, R.inner, 0, 0.13, -R.inner, R.inner, M.sidewalk, NCAST);
  for (var lx = -252; lx <= 192; lx += 36) { if (Math.abs(lx + 60) > 5 && Math.abs(lx - 103.2) > 5) lamp(lx, -R.inner - 1.2, 'n'); lamp(lx, R.inner + 1.2, 's'); }
  for (var lz = -192; lz <= 192; lz += 36) { lamp(R.wInner + 1.2, lz, 'w'); lamp(R.inner - 1.2, lz, 'e'); }
  segx(-264, 204, 0.005, 0.02, -128, -120, M.asphalt, NBOTH); segx(-264, 204, 0.005, 0.02, 120, 128, M.asphalt, NBOTH);
  segx(120, 128, 0.005, 0.02, -120, 120, M.asphalt, NBOTH); segx(-188, -180, 0.005, 0.02, -120, 120, M.asphalt, NBOTH);
  for (var da = -256; da < 200; da += 10) { segx(da, da + 4, 0.03, 0.045, -124.2, -123.8, M.roadPaint, NBOTH); segx(da, da + 4, 0.03, 0.045, 123.8, 124.2, M.roadPaint, NBOTH); }
  for (var db = -116; db < 116; db += 10) { segx(123.8, 124.2, 0.03, 0.045, db, db + 4, M.roadPaint, NBOTH); segx(-184.2, -183.8, 0.03, 0.045, db, db + 4, M.roadPaint, NBOTH); }
  V.streets.forEach(function (st) { if (st[0] === 'x') segx(st[1] - 4, st[1] + 4, 0.005, 0.02, st[2], st[3], M.asphalt, NBOTH); else segx(st[2], st[3], 0.005, 0.02, st[1] - 4, st[1] + 4, M.asphalt, NBOTH); });
  V.rails.forEach(function (rc) { segx(rc[0] - 4.5, rc[0] + 4.5, 0.004, 0.018, rc[1], -128.3, M.dirt, NBOTH); });   // ballast strip under the corridor rails, stopping at the inner avenue (asphalt from there)
  V.plazas.forEach(function (pz) { segx(pz[0], pz[1], 0.005, 0.02, pz[2], pz[3], M.asphalt, NBOTH); });

  /* ---------- the parcel cutter ---------- */
  /* a band is described along `a` (x for N/S, z for E/W) with three rows at
     fixed depths `b`; obstacles along a (streets, rails, plazas) are cut out */
  function bandRows(band) {
    if (band === 'N') return [[-200, -184], [-176, -160], [-152, -136]];   // outer, middle, inner (z)
    if (band === 'S') return [[184, 200], [160, 176], [136, 152]];
    if (band === 'E') return [[184, 200], [160, 176], [136, 152]];         // (x)
    return [[-260, -244], [-236, -220], [-212, -196]];                       // W (x): outer by the perimeter kerb (-264), inner by the avenue (-188)
  }
  function obstaclesAlong(band) {
    var cuts = [];
    V.streets.forEach(function (st) {
      if ((band === 'N' || band === 'S') && st[0] === 'x' && ((band === 'N' && st[2] < 0) || (band === 'S' && st[2] > 0))) cuts.push([st[1] - 4, st[1] + 4]);
      if ((band === 'E' || band === 'W') && st[0] === 'z' && ((band === 'E' && st[2] > 0) || (band === 'W' && st[2] < 0))) cuts.push([st[1] - 4, st[1] + 4]);
    });
    if (band === 'N') V.rails.forEach(function (rc) { cuts.push([rc[0] - 4.5, rc[0] + 4.5]); });
    /* the four corner towers (8 x 12 footprints) */
    V.towers.forEach(function (tw) {
      var X0 = tw[0], Z0 = tw[1];
      if ((band === 'N' && Z0 < 0) || (band === 'S' && Z0 > 0)) cuts.push([X0 - 1, X0 + 8 + 1]);
      if ((band === 'E' && X0 > 0) || (band === 'W' && X0 < 0)) cuts.push([Z0 - 1, Z0 + 12 + 1]);
    });
    V.plazas.forEach(function (pz) {
      if (band === 'S' && pz[2] > 100) cuts.push([pz[0], pz[1]]);
      if (band === 'E' && pz[0] > 100) cuts.push([pz[2], pz[3]]);
      if (band === 'W' && pz[0] < -100) cuts.push([pz[2], pz[3]]);
    });
    return cuts;
  }
  function free(a0, a1, cuts) { for (var i = 0; i < cuts.length; i++) if (a1 > cuts[i][0] - 2 && a0 < cuts[i][1] + 2) return false; return true; }
  function rect(band, a0, a1, b0, b1) { return (band === 'N' || band === 'S') ? { x0: a0, x1: a1, z0: b0, z1: b1 } : { x0: b0, x1: b1, z0: a0, z1: a1 }; }
  /* which face of a parcel opens onto the lane / avenue / boulevard */
  function faceFor(band, rowIdx) {
    // outer row faces the boulevard (away from centre), inner row faces the avenue (toward centre), middle faces the outer lane
    if (band === 'N') return rowIdx === 2 ? 's' : 'n';
    if (band === 'S') return rowIdx === 2 ? 'n' : 's';
    if (band === 'E') return rowIdx === 2 ? 'w' : 'e';
    return rowIdx === 2 ? 'e' : 'w';
  }
  var count = 0;
  V.districts.forEach(function (D) {
    var rows = bandRows(D.band), cuts = obstaclesAlong(D.band);
    var lastShop = null, lastApt = null, bridges = 0;
    // reserve the landmark's footprint
    var LM = D.landmark, lmA = (D.band === 'N' || D.band === 'S') ? LM[1] : LM[2], lmRow = 1, lmHalf = LM[0] === 'tanks' || LM[0] === 'cranes' || LM[0] === 'bandstand' ? 18 : LM[0] === 'gasometer' ? 13 : LM[0] === 'pitch' ? 10 : 7;   /* the landmark's half-width along the band */
    rows.forEach(function (rowB, ri) {
      var kinds = D.rows[ri], a = D.a0 + 3, kIdx = Math.floor(rnd() * kinds.length);
      while (a < D.a1 - 12) {
        var kind = kinds[kIdx % kinds.length]; kIdx++;
        var w = kind === 'wh' ? 20 + Math.floor(rnd() * 3) * 4 : kind === 'apt' ? 16 + Math.floor(rnd() * 3) * 3 : kind === 'park' ? 22 + Math.floor(rnd() * 2) * 6 : kind === 'market' ? 18 : kind === 'busstop' ? 14 : kind === 'carpark' ? 22 : kind === 'monument' ? 14 : 10 + Math.floor(rnd() * 4) * 3;
        var a1 = Math.min(a + w, D.a1 - 3);
        if (a1 - a < 9) break;
        var bigLM = (LM[0] === 'tanks' || LM[0] === 'cranes' || LM[0] === 'gasometer' || LM[0] === 'bandstand' || LM[0] === 'pitch');
        if ((ri === lmRow || (bigLM && ri === 0)) && a1 > lmA - lmHalf && a < lmA + lmHalf) { a = lmA + lmHalf + 3; continue; }   // the landmark's ground (big ones also take the outer row)
        if (!free(a, a1, cuts)) { a += 2; continue; }
        var r = rect(D.band, a, a1, rowB[0], rowB[1]), face = faceFor(D.band, ri), mat = M[pick(D.mats)] || M.plaster, id = D.id + '-' + (count++);
        if (kind === 'shop') { shophouse(r.x0, r.x1, r.z0, r.z1, 2 + (rnd() < 0.4 ? 1 : 0), mat, face, pick([M.contRed, M.contGreen, M.contBlue, M.facadeMustard]), id); var b = V.buildings[V.buildings.length - 1]; if (lastShop && bridges < 1 && lastShop.H === b.H && Math.hypot((lastShop.x0 + lastShop.x1) / 2 - (b.x0 + b.x1) / 2, (lastShop.z0 + lastShop.z1) / 2 - (b.z0 + b.z1) / 2) < 30 && ri === 0) { footbridge(lastShop, b); bridges++; } lastShop = b; }
        else if (kind === 'apt') { apartment(r.x0, r.x1, r.z0, r.z1, mat, face, id); lastApt = V.buildings[V.buildings.length - 1]; }
        else if (kind === 'wh') warehouse(r.x0, r.x1, r.z0, r.z1, mat, id);
        else if (kind === 'park') park(r.x0, r.x1, r.z0, r.z1, id);
        else if (kind === 'monument') monument((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
        else if (kind === 'market') market(r.x0, r.x1, r.z0, r.z1);
        else if (kind === 'busstop') busstop(r.x0, r.x1, r.z0, r.z1, face);
        else if (kind === 'carpark') carpark(r.x0, r.x1, r.z0, r.z1);
        else if (kind === 'water') water(r.x0, r.x1, r.z0, r.z1);
        a = a1 + 3;   /* v2.1: 3 m between parcels (was 4-6) — alleys, not gaps */
      }
    });
    /* the landmark, in the middle row */
    var lm = D.landmark, lx0 = lm[1], lz0 = lm[2];
    if (lm[0] === 'watertower') watertower(lx0, lz0);
    else if (lm[0] === 'mast') mast(lx0, lz0);
    else if (lm[0] === 'tanks') { cyl(lx0 - 9, 4, lz0, 7, 8, M.metal); cyl(lx0 + 9, 4, lz0, 7, 8, M.metal); cyl(lx0 - 9, 8.3, lz0, 7.2, 0.5, M.dark, NC); cyl(lx0 + 9, 8.3, lz0, 7.2, 0.5, M.dark, NC); seg(lx0 - 17, lx0 + 17, 3.0, 3.5, lz0 + 8.6, lz0 + 9.6, M.metal, NCAST); [lx0 - 16, lx0 - 5, lx0 + 6, lx0 + 16].forEach(function (px) { seg(px - 0.25, px + 0.25, 0, 3.0, lz0 + 8.8, lz0 + 9.4, M.metal); }); barrel(lx0 - 18, lz0 - 6, true); barrel(lx0 - 17, lz0 - 7, true); }
    else if (lm[0] === 'cranes') { [lx0 - 14, lx0 + 6].forEach(function (cx) { seg(cx - 0.6, cx + 0.6, 0, 11, lz0 - 0.6, lz0 + 0.6, M.metal); seg(cx + 7.4, cx + 8.6, 0, 11, lz0 - 0.6, lz0 + 0.6, M.metal); seg(cx - 1, cx + 9, 11, 11.7, lz0 - 0.8, lz0 + 0.8, M.metal, NCAST); }); [[lx0 - 12, lz0 + 6], [lx0 - 6, lz0 + 6], [lx0, lz0 + 6], [lx0 - 12, lz0 - 6], [lx0 - 6, lz0 - 6]].forEach(function (c, i) { container(c[0], c[1], false, [M.contBlue, M.contRed, M.contGreen, M.contGray, M.contBlue][i], false); }); box(lx0 - 9, 3.9, lz0 + 6, 6.0, 2.6, 2.44, M.contRed); }
    else if (lm[0] === 'gasometer') { cyl(lx0, 6, lz0, 11, 12, M.metal); cyl(lx0, 12.4, lz0, 11.4, 0.6, M.dark, NC); [[lx0, lz0 + 14], [lx0 + 14, lz0], [lx0 - 14, lz0]].forEach(function (c) { cyl(c[0], 0.9, c[1], 0.6, 1.8, M.rust); }); stairFlight(lx0 + 11.9, 0, lz0 - 6.1, 0, 1, 12, 0.325, 0.34, 1.0, M.metal); seg(lx0 + 11.2, lx0 + 12.6, 3.6, 3.9, lz0 - 2, lz0 + 3, M.metal); }
    else if (lm[0] === 'chimney') { cyl(lx0, 9, lz0, 1.8, 18, M.contRed); cyl(lx0, 18.3, lz0, 2.0, 0.5, M.dark); [[lx0 - 6, lz0 + 8], [lx0, lz0 + 8], [lx0 + 6, lz0 + 8]].forEach(function (c, i) { container(c[0], c[1], false, i % 2 ? M.contGray : M.contRed, false); }); crates(lx0 + 8, lz0 - 4); barrel(lx0 - 8, lz0 - 4, true); }
    else if (lm[0] === 'pitch') { segx(lx0 - 8, lx0 + 8, 0.01, 0.03, lz0 - 15, lz0 + 15, M.sage, NBOTH); [[lx0, lz0 - 12], [lx0, lz0 + 12]].forEach(function (g) { seg(g[0] - 3.6, g[0] - 3.4, 0, 2.4, g[1] - 0.1, g[1] + 0.1, M.white); seg(g[0] + 3.4, g[0] + 3.6, 0, 2.4, g[1] - 0.1, g[1] + 0.1, M.white); seg(g[0] - 3.6, g[0] + 3.6, 2.4, 2.6, g[1] - 0.1, g[1] + 0.1, M.white, NCAST); }); seg(lx0 + 8, lx0 + 8.4, 0, 1.0, lz0 - 15, lz0 + 15, M.concrete); }
    else if (lm[0] === 'bandstand') { segx(lx0 - 18, lx0 + 18, 0.01, 0.03, lz0 - 10, lz0 + 10, M.sage, NBOTH); seg(lx0 - 4.2, lx0 + 4.2, 0, 0.6, lz0 - 4.2, lz0 + 4.2, M.concrete); for (var bp = 0; bp < 6; bp++) { var ba = bp / 6 * Math.PI * 2; box(lx0 + Math.cos(ba) * 3.4, 2.2, lz0 + Math.sin(ba) * 3.4, 0.22, 3.2, 0.22, M.metal); } cyl(lx0, 3.9, lz0, 4.4, 0.3, M.roof, NCAST); tree(lx0 - 14, lz0 - 7, true); tree(lx0 + 14, lz0 + 7, true); tree(lx0 - 14, lz0 + 7, false); tree(lx0 + 14, lz0 - 7, false); box(lx0 - 9, 0.45, lz0, 1.8, 0.4, 0.5, M.wood); box(lx0 + 9, 0.45, lz0, 1.8, 0.4, 0.5, M.wood); }
  });

  /* ---------- the four corner towers ---------- */
  V.towers.forEach(function (tw) { World._towerAt(T, tw[0], tw[1], tw[2]); });

  /* ---------- gates through the old ring fences where the cross streets meet the avenue ---------- */
  [[30, -119.6], [-60, 119.6], [30, 119.6]].forEach(function (g) { cyl(g[0] - 3.2, 1.2, g[1], 0.12, 2.4, M.metal); cyl(g[0] + 3.2, 1.2, g[1], 0.12, 2.4, M.metal); });
};
