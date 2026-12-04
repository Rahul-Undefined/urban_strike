/* World — builds Sector 7 (the map) and owns all static collision.
   Every solid is an axis-aligned box collider: [minX,minY,minZ,maxX,maxY,maxZ].
   Geometry placement uses a SEEDED rng so all clients build the identical map. */
var World = (function () {
  var colliders = [];
  /* Every flight stairFlight() emits, recorded for tools/verify-stairs-quality.
     Reconstructing flights from raw colliders is guesswork; recording them at
     the point of construction is exact. */
  var stairs = [];
  var boxLog = null;
  var flickers = [];
  var scene = null, sun = null, sunDir = null, sunShadowHalf = 100, _sunLastX = 1e9, _sunLastZ = 1e9;
  /* v12.0: every light the builder adds is registered here, so relight() can
     remove exactly what lighting() created and the game-loop sentinel can
     census by count instead of walking the graph every frame. */
  var lights = [];
  var built = false;

  // Deterministic rng (mulberry32) — cover positions must match on every client.
  var seedState = 1337;
  function rnd() {
    seedState |= 0; seedState = seedState + 0x6D2B79F5 | 0;
    var t = Math.imul(seedState ^ seedState >>> 15, 1 | seedState);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }

  // ---------- procedural textures ----------
  function canvasTex(size, draw, repeat) {
    var c = document.createElement('canvas'); c.width = c.height = size;
    var g = c.getContext('2d');
    draw(g, size);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeat) t.repeat.set(repeat, repeat);
    return t;
  }
  function noise(g, s, base, spread, n) {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (var i = 0; i < n; i++) {
      var v = (Math.random() - 0.5) * spread;
      g.fillStyle = 'rgba(' + (v > 0 ? '255,255,255' : '0,0,0') + ',' + Math.abs(v) + ')';
      var w = 1 + Math.random() * 5;
      g.fillRect(Math.random() * s, Math.random() * s, w, w);
    }
  }

  var M = {};
  /* Unlit look, mergeable material. Lambert output is emissive + diffuse*light;
     with a black diffuse the result is exactly the Basic colour, but StaticMerge
     will batch it. Districts get this through the T contract as `emissive` so a
     district-specific sign or glow never has to reach for MeshBasicMaterial. */
  function emissiveMat(hex) {
    return new THREE.MeshLambertMaterial({ color: 0x000000, emissive: hex });
  }
  function makeMaterials() {
    var L = function (opt) { return new THREE.MeshLambertMaterial(opt); };
    M.asphalt = L({ map: canvasTex(256, function (g, s) {
      noise(g, s, '#2e3238', 0.5, 1600);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
      for (var i = 0; i < 5; i++) { g.beginPath(); g.moveTo(Math.random() * s, Math.random() * s); g.lineTo(Math.random() * s, Math.random() * s); g.stroke(); }
    }) });
    M.dirt = L({ map: canvasTex(256, function (g, s) { noise(g, s, '#4a4234', 0.45, 1400); }) });
    M.concrete = L({ map: canvasTex(256, function (g, s) { noise(g, s, '#7b8087', 0.35, 1200); }) });
    /* v8.5 STAIR MATERIAL. Every generic flight in the game was M.concrete, the
       same blue-grey as the walls they climb, so a staircase read as part of the
       wall rather than as something you could use. This is a warm sandstone that
       separates from the cool building palette at a glance, which is the point:
       stairs are a traversal affordance and should announce themselves.

       Deliberately a distinct material rather than a reuse of M.ochre, so the
       stair tone can be retuned later without moving anything else. It shares
       concrete's footstep surface (surfOf returns 0 for anything that is not
       wood, metal or rust), so this changes nothing you can hear. */
    M.stair = L({ map: canvasTex(256, function (g, s) { noise(g, s, '#a8895e', 0.32, 1200); }) });
    M.sidewalk = L({ map: canvasTex(256, function (g, s) {
      noise(g, s, '#9a9ea3', 0.3, 900);
      g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 2;
      g.strokeRect(1, 1, s - 2, s - 2);
    }) });
    M.brick = L({ map: canvasTex(256, function (g, s) {
      g.fillStyle = '#8a5240'; g.fillRect(0, 0, s, s);
      g.fillStyle = '#734334';
      var bh = 16, bw = 40;
      for (var y = 0; y < s; y += bh) {
        var off = (y / bh) % 2 ? bw / 2 : 0;
        for (var x = -bw; x < s; x += bw) {
          g.fillStyle = Math.random() < 0.5 ? '#96594a' : '#7e4a3b';
          g.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
        }
      }
    }) });
    M.plaster = L({ map: canvasTex(256, function (g, s) {
      noise(g, s, '#b7ad9e', 0.28, 900);
      g.fillStyle = 'rgba(60,50,40,0.25)';
      for (var i = 0; i < 8; i++) g.fillRect(Math.random() * s, s - Math.random() * 40, 2 + Math.random() * 3, 20 + Math.random() * 20);
    }) });
    /* ===== v9.10 — URBAN IS NOT ALL GREY =====
       Reported as "most are full grey colours". True, and it is one material's
       fault: M.concrete (#5b5f63) and M.plaster (#8d867a) carry most of the
       city's wall area between them, and both are desaturated.

       These are FACADE skins only — the same plaster recipe with a colour and a
       little grime, so they weather like the rest of the map instead of looking
       painted on. They are applied to building walls, never to slabs, stairs or
       ground: M.concrete keeps its grey precisely because a staircase that
       matches its building is the v8.5 defect M.stair exists to prevent.

       Four, not ten. Each new material is a separate merge batch, and Urban
       sits at 103 draw calls against a budget of 115. Four is what the budget
       affords with headroom left. */
    function facadeSkin(base, streak) {
      return L({ map: canvasTex(256, function (g, s) {
        noise(g, s, base, 0.26, 900);
        g.fillStyle = streak;
        for (var i = 0; i < 9; i++) {
          g.fillRect(Math.random() * s, s - Math.random() * 48, 2 + Math.random() * 4, 18 + Math.random() * 26);
        }
        /* A darker band at the base, where a real wall is dirtiest. Without it
           a saturated colour reads as flat plastic. */
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(0, s - 26, s, 26);
      }) });
    }
    /* v15.0 (fix 13): THE PALETTE, BRIGHTENED. Rahul: "the urban map colours
       are outdated; add a colour scheme that makes it good looking and high
       definition." Every base tone here is lifted 20-35% in value and 10-20%
       in saturation; the grime streaks and the base-band darkening are kept so
       the surfaces still weather rather than reading as plastic. The material
       COUNT is unchanged — a palette pass costs no draw calls. The matching
       sky/light pass is CFG.RENDER in world.config.js. */
    M.facadeTeal  = facadeSkin('#2e8b96', 'rgba(20,45,48,0.28)');
    M.facadeAmber = facadeSkin('#d6913f', 'rgba(70,40,18,0.26)');
    M.facadeRose  = facadeSkin('#c45c72', 'rgba(64,28,34,0.26)');
    M.facadeIndigo = facadeSkin('#5169b5', 'rgba(24,30,54,0.26)');
    M.facadeOlive = facadeSkin('#7f9448', 'rgba(38,44,20,0.26)');
    /* v2.1: four more skins for the Outer City (Rahul: "colourful buildings") */
    M.facadeCoral   = facadeSkin('#c9705a', 'rgba(70,30,22,0.26)');
    M.facadeMustard = facadeSkin('#c9a24a', 'rgba(64,50,14,0.26)');
    M.facadeSky     = facadeSkin('#6f9fc9', 'rgba(24,40,60,0.26)');
    M.facadeMint    = facadeSkin('#6fb0a0', 'rgba(22,52,46,0.26)');

    M.metal = L({ map: canvasTex(256, function (g, s) {
      noise(g, s, '#5f6c7b', 0.3, 800);
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 2;
      for (var x = 0; x <= s; x += 42) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
    }) });
    M.rust = L({ map: canvasTex(256, function (g, s) { noise(g, s, '#8f5a2f', 0.5, 1500); }) });
    M.roof = L({ map: canvasTex(256, function (g, s) { noise(g, s, '#3a3f45', 0.4, 1600); }) });
    M.wood = L({ map: canvasTex(128, function (g, s) {
      g.fillStyle = '#7a5c38'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(40,25,10,0.5)';
      for (var y = 0; y < s; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    }) });
    function ribbed(color, dark) {
      return L({ map: canvasTex(128, function (g, s) {
        for (var x = 0; x < s; x += 16) { g.fillStyle = (x / 16) % 2 ? color : dark; g.fillRect(x, 0, 16, s); }
      }) });
    }
    M.contBlue = ribbed('#2d5f8a', '#254e72');
    M.contRed = ribbed('#8a3b2d', '#723225');
    M.contGreen = ribbed('#3f6d3a', '#345a30');
    M.contGray = ribbed('#5a626b', '#4b525a');
    M.dark = L({ color: 0x15171b });
    M.trim = L({ color: 0x2b313b });

    /* ---- unlit surfaces (v7.5) ----------------------------------------
       These were MeshBasicMaterial, which StaticMerge cannot batch: it only
       accepts MeshLambertMaterial. A Lambert with color 0x000000 and a full
       emissive term produces byte-identical pixels to Basic (diffuse
       contribution is zero, so output == emissive) AND merges. 55 unmergeable
       meshes became merge candidates for free. */
    var E = emissiveMat;
    M.white = E(0xd8d4c8);
    M.amberGlow = E(0xffc069);
    M.redGlow = E(0xff4438);
    M.blueGlow = E(0x3f8dff);
    M.lampGlow = E(CFG.RENDER.lampGlow);

    M.tire = L({ color: 0x111214 });
    M.carGlass = L({ color: 0x1a222c });

    /* ---- shared vehicle palette (v7.5) ---------------------------------
       Every vehicle builder used to construct its own materials on each call.
       bus() alone minted SIX new materials per bus. StaticMerge batches by
       material.uuid, so identical-looking paint could never batch and most
       ended up as singleton groups the merger skips entirely. */
    M.carPaint = [
      L({ color: 0x7a2f2f }), L({ color: 0x2f5a7a }), L({ color: 0x6b6f4a }),
      L({ color: 0x50565e }), L({ color: 0x8a4a20 }), L({ color: 0x2c3e50 })
    ];
    M.busBody = L({ color: 0x2e5f8a });
    M.busRoof = L({ color: 0xd8dde2 });
    M.vanBody = L({ color: 0xb8b0a0 });
    M.jeepBody = M.carPaint[5];
    M.cargoWood = L({ color: 0x5a3b28 });
    M.vGlass = L({ color: 0x151d26 });
    M.headlight = E(0xfff2c0);
    M.taillight = E(0xff5040);

    /* ---- DISTRICT palette (v7.6) ---------------------------------------
       District identity is carried by silhouette first and colour second. Each
       entry below is one draw call, so a district earns a colour only if it
       makes the place callable on comms ("the green canopy", "maroon coach").
       RAILWAY: cream stucco + brick base + dark green ironwork + maroon stock. */
    M.railGreen = L({ color: 0x24443a });     // canopy, ironwork, station trim
    M.cream = L({ color: 0xc9b98f });         // station stucco
    M.maroon = L({ color: 0x6d2f2c });        // passenger coach livery
    M.steelBlue = L({ color: 0x37536e });     // freight shed cladding
    M.signalRed = E(0xff3a2a);
    M.signalGreen = E(0x3ee06a);
    /* RESIDENTIAL: warm render over brick, terracotta pantiles, painted doors.
       Four colours across six houses so a terrace reads as individual homes
       and a callout can be "the ochre house" rather than "the brick one". */
    /* ---- STADIUM SEATING (v10) -----------------------------------------
       The Westbrook terraces were built from M.signalRed, M.steelBlue and
       M.ochre, and Rahul's screenshots showed them as saturated neon bars. The
       cause was not taste, it was the palette: M.signalRed is E(0xff3a2a), an
       EMISSIVE railway signal lamp. It is meant to be a glowing dot the size of
       a fist at 40 m, and it was being used for three tiers of grandstand
       seating, so the bowl lit up like a sign.

       Three muted, non-emissive tones instead - the reds, blues and sand of
       moulded plastic seating that has been in weather for a decade. They still
       alternate, so the bowl still reads as a crowd rather than a kerb, which
       is what the alternation was for. Costs nothing: three materials in, and
       the emissive ones stay where they belong on the railway signals. */
    M.seatRed = L({ color: 0x8c3b34 });
    M.seatBlue = L({ color: 0x3c556b });
    M.seatSand = L({ color: 0x9a8558 });
    M.terracotta = L({ color: 0x9c4f32 });
    M.ochre = L({ color: 0xb8894a });
    M.sage = L({ color: 0x76856a });
    M.doorPaint = L({ color: 0x2f4a5c });
    /* THE COLONY: painted concrete slab blocks. Three washed-out municipal
       colours, one per stair core, so "pink block, third floor" is a callout
       and the three cores are told apart at a glance from the courtyard. */
    M.paleYellow = L({ color: 0xc7b579 });
    M.dustyPink = L({ color: 0xb08279 });
    M.mint = L({ color: 0x7fa298 });
    /* MARKET CROSS: the commercial palette. Pale render and blue shop glazing
       against the residential brick and the industrial rust — the one part of
       the city that looks like it was built this century. */
    M.paperWhite = L({ color: 0xd6d4c9 });
    M.shopGlass = L({ color: 0x35586b });
    /* IRONGATE DEPOT: one new colour for the whole warehouse district. Hazard
       yellow does double duty as dock edging, gantry paint and floor lane
       marking — a single material that makes every industrial surface read
       as industrial. Everything else reuses steelBlue, rust and the container
       set that already exist. */
    M.hazard = L({ color: 0xc9a227 });

    /* ---- shared street / prop palette (v7.5) ---------------------------
       Hoisted out of deco.js, where they were minted per call site. */
    M.roadPaint = L({ color: 0xcfd2c4 });
    M.roadPaintY = L({ color: 0xb99a3a });
    M.foliage = L({ color: 0x2f4a2b });
    M.palletWood = L({ color: 0x6b4a2a });
    M.palletBase = L({ color: 0x59401f });
    M.signFrame = L({ color: 0x1c1f24 });
    // Lambert (not Basic) so StaticMerge can collapse all 17 ground pools into
    // one mesh. Black diffuse + emissive == the unlit look of the original.
    M.glowPool = L({
      color: 0x000000, emissive: CFG.RENDER.lampGlow, transparent: true,
      opacity: CFG.RENDER.lampPool, blending: THREE.AdditiveBlending, depthWrite: false
    });
  }

  // ---------- geometry helpers ----------
  var minimapShapes = [], minimapGround = [];   /* v2.1: ground planes for the maps */
  var outer = null;
  var solids = [];            // v8.10: emitted box <-> collider pairing, for stairwells()
  function addCollider(x0, y0, z0, x1, y1, z1) {
    colliders.push([x0, y0, z0, x1, y1, z1, arguments.length > 6 ? arguments[6] | 0 : 0]); // [6] = footstep surface
    /* Auto-capture eye-height footprints for the minimap static layer.
       v8.0: FILTERED BY FOOTPRINT. The old rule captured anything crossing eye
       height, which by v7.9 meant 1,100 shapes on Urban with a median area of
       0.9 m2 — 740 crates, barrels, bollards, bins and fence posts drawn as
       solid blocks at the same visual weight as a building wall. The minimap
       had not gone stale, it had saturated: the districts were all there and
       none of them were legible. A prop is not a landmark; only things you
       navigate BY belong on a map. */
    var bm0 = World._buildingMap || World.builtMap;
    var arena0 = !!(bm0 && CFG.isArena && CFG.isArena(bm0));
    /* v1.0d: on an arena an elevated DECK (the Killhouse platform, a shed
       roof) is a landmark too — drawn in the strong tone by its footprint. */
    if (arena0 && y0 >= 1.7 && y0 < 4.6 && (x1 - x0) * (z1 - z0) >= 24 && (x1 - x0) < 80 && (z1 - z0) < 80) {
      minimapShapes.push([x0, z0, x1, z1]);
    }
    if (y0 < 1.7 && y1 > 0.95 && (x1 - x0) < 80 && (z1 - z0) < 80) {
      var w = x1 - x0, d = z1 - z0;
      /* v1.0d (Rahul, screenshot of the Killhouse M map: "big map is broken in
         small and medium maps"): the 3.5 m2 footprint floor was tuned for
         Urban's buildings and silently dropped every THIN WALL — a 0.3 x 8 m
         partition is 2.4 m2 — so the arenas, which are made of nothing but thin
         walls, baked as a few grey rectangles on a black square. Arenas now
         also keep any wall-shaped collider (a thin side, 2 m or more long);
         Urban keeps its landmark-only rule so its 320-shape budget holds. */
      var wallLike = Math.min(w, d) <= 0.6 && Math.max(w, d) >= 2.0;
      if ((w * d >= 3.5 && Math.max(w, d) >= 1.8) || (arena0 && wallLike)) minimapShapes.push([x0, z0, x1, z1]);
    }
  }

  function uvScale(geo, w, h, d) {
    // BoxGeometry face order: +x,-x,+y,-y,+z,-z. Scale UVs so textures tile ~ every 2m.
    var uv = geo.attributes.uv, k = 0.5;
    var dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (var f = 0; f < 6; f++) {
      for (var i = 0; i < 4; i++) {
        var idx = f * 4 + i;
        uv.setXY(idx, uv.getX(idx) * dims[f][0] * k, uv.getY(idx) * dims[f][1] * k);
      }
    }
    uv.needsUpdate = true;
  }

  function box(cx, cy, cz, w, h, d, mat, opts) {
    opts = opts || {};
    /* v2.1 (Rahul: "minimap and big map properly aligned and functional"): the
       GROUND PLANES — asphalt, water, turf, ballast — are recorded here (they
       never reach addCollider) so both maps draw the real road network instead
       of v1.0d's fixed 14 m cross through the origin. Axis-aligned only. */
    if (h <= 0.06 && cy + h / 2 <= 0.12 && w * d >= 12 && !opts.rotY) {
      var gk = mat === M.asphalt ? 'road' : mat === M.steelBlue ? 'water' : mat === M.sage ? 'turf' : (mat === M.dirt && w * d < 5000) ? 'dirt' : null;
      if (gk) minimapGround.push([cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, gk]);
    }
    /* Test-only introspection, same idea as _colliders() and _stairs(). Every
       surface in this game is a box, and z-fighting is two boxes sharing a
       plane — but by the time the scene exists they have been merged into ~90
       batches and the individual faces are gone. Recording them here is the
       only place the question can still be asked. Off unless a gate turns it on. */
    if (boxLog) boxLog.push([cx - w / 2, cy - h / 2, cz - d / 2, cx + w / 2, cy + h / 2, cz + d / 2,
      /* Material IDENTITY, not colour. Almost every material here is
         L({ map: canvasTex(...) }) with no explicit colour, so concrete, brick,
         metal, sidewalk, plaster and asphalt ALL report #ffffff. A gate that
         compares hex strings therefore treats them as the same surface and
         skips the pair — which is precisely what verify-zfight was doing to
         most of the map before v8.5. uuid is exact. */
      (mat && mat.uuid) ? mat.uuid : "?",
      (mat && mat.color && mat.color.getHexString) ? mat.color.getHexString() : "?",
      /* v9.14: WAS THIS PIECE ROTATED. Index 8.
         A rotated box is recorded, like every other, as its axis-aligned
         bounding box — and an AABB is not the shape. Lay rotated segments along
         a curve and their AABBs overlap heavily no matter how exactly the
         MESHES are fitted, because each one's corners stick out past its
         neighbour's face. verify-props reads that overlap as one prop buried
         inside another, which for a curved grandstand is simply wrong.
         Recording the flag lets the gate ask the right question instead of
         forcing the geometry to lie about its shape. */
      (opts && opts.rotY) ? 1 : 0]);
    opts = opts || {};
    var geo = new THREE.BoxGeometry(w, h, d);
    /* uvScale tiles a texture at constant world density, which is right for
       concrete and brick and catastrophic for a sign: a 4.2 m board repeated
       the 512 px name several times across its own face. opts.tile === false
       leaves UVs at 0..1 so the texture maps ONCE across each face. */
    if (mat.map && opts.tile !== false) uvScale(geo, w, h, d);
    var m = new THREE.Mesh(geo, mat);
    m.position.set(cx, cy, cz);
    if (opts.rotY) m.rotation.y = opts.rotY;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = opts.recv !== false;
    m.matrixAutoUpdate = false; m.updateMatrix();
    /* v2.19: a GHOST is a box that is there and not drawn — the hull of a parked
       vehicle whose looks are now a model (Vehicles.prop). It is logged, it
       collides and it is on the minimap exactly as before; it is simply never
       added to the scene. */
    if (opts.ghost) m.userData.ghost = true; else scene.add(m);
    if (opts.collide !== false) {
      var W = w, D = d;
      if (opts.rotY) {
        var c = Math.abs(Math.cos(opts.rotY)), s = Math.abs(Math.sin(opts.rotY));
        W = w * c + d * s; D = w * s + d * c;
      }
      addCollider(cx - W / 2, cy - h / 2, cz - D / 2, cx + W / 2, cy + h / 2, cz + D / 2, surfOf(mat));
      /* v8.10 STAIRWELL REGISTRY. Always on, unlike boxLog.

         stairwells() below has to cut holes in floor slabs that a staircase
         climbs into, and to cut a hole you must be able to find the mesh and
         the collider that belong to the same emitted box AFTER the district
         builders have finished. Nothing in the build recorded that pairing.
         ~3.2k small objects on urban; the cost is a push per solid. */
      solids.push({ m: m, ci: colliders.length - 1, cx: cx, cy: cy, cz: cz,
        w: w, h: h, d: d, mat: mat, opts: opts });
    }
    return m;
  }
  // footstep surface from material identity: 0 concrete, 1 metal, 2 wood
  function surfOf(mat) {
    if (mat === M.wood) return 2;
    if (mat === M.metal || mat === M.rust) return 1;
    return 0;
  }
  // Wall/floor segment by min/max coordinates — the workhorse for buildings.
  function seg(x0, x1, y0, y1, z0, z1, mat, opts) {
    return box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, mat, opts);
  }
  function cyl(cx, cy, cz, r, h, mat, opts) {
    opts = opts || {};
    var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = true; m.receiveShadow = true;
    m.matrixAutoUpdate = false; m.updateMatrix();
    scene.add(m);
    if (opts.collide !== false) addCollider(cx - r, cy - h / 2, cz - r, cx + r, cy + h / 2, cz + r, surfOf(mat));
    return m;
  }
  // Solid staircase with a hanging skirt (reads as concrete stairs).
  /* v8.2 stairFlight.

     Two defects, both visible in Rahul's v8.1 screenshots, both from here
     rather than from any individual district:

     1. FLOATING FLIGHTS. The decorative skirt under each tread reached only
        0.9 m down. On a short flight that touches the ground and looks solid;
        on anything taller the skirt stops in mid-air and the upper half of the
        staircase visibly hangs. Every long flight in the game had it.
     2. GIANT STEPS. Call sites use a rise of 0.26-0.35 m. A person is 1.8 m
        tall, so each step was a fifth of the player's height and read as a
        stack of blocks rather than a staircase.

     The FLOATING flights are fixed here. The GIANT STEPS are not, and the
     reason is worth recording so nobody tries this again.

     The obvious fix is to subdivide each logical step inside this function,
     preserving total rise and run so every landing stays put. I built it. It
     broke five staircases outright — "north block A" went from a clean climb to
     the capsule never leaving the ground.

     The cause: subdividing the rise also subdivides the RUN. At a 0.30 m rise
     and 0.33 m run, halving gives a 0.165 m tread. The player is 0.70 m wide,
     so their box now overlaps three or four treads simultaneously. The
     auto-step takes the highest overlapping surface, which is two or three
     steps up — past the 0.42 m step limit — and refuses. Shallower treads make
     stairs LESS climbable, which is the same trap the v6.2 note describes from
     the other direction.

     Rise and run are locked together by the flight's angle, and the angle is
     set by the building: a 3.3 m climb across 3.6 m of floor is a 42 degree
     stair no matter how it is cut. Smaller steps therefore require a LONGER
     flight, which means moving where it lands. That is per-district
     architecture work, not a change to this generator.

     opt.baseY  — where the stringer lands, if not the flight's own start
                  (a flight bridging two decks should skirt to the lower deck).
     opt.stringers === false — open steel flight, no side plates. */
  function stairFlight(sx, sy, sz, dirX, dirZ, steps, stepH, stepD, width, mat, opt) {
    opt = opt || {};
    /* One stair colour across Urban, applied here rather than at 60 call sites.
       Only the GENERIC flights are re-tinted. Steel fire escapes stay M.metal
       and timber stays M.wood on purpose: surfOf() derives the footstep sound
       from the material, so turning a steel fire escape to stone would make it
       sound like concrete underfoot. Material identity that carries audio is
       not decoration. */
    if (mat === M.concrete || mat === M.dirt || mat === M.sidewalk) mat = M.stair;

    /* ===== RUN/RISE CORRECTION — IMPLEMENTED, MEASURED, REVERTED =====

       Rahul approved a map-wide run/rise correction. It was written and it
       does not work, and the arithmetic explains why in a way that matters
       more than the patch would have.

       THE DEFECT IS REAL. A standing capsule has radius 0.35. When stepD is
       smaller than that, the capsule standing on tread i already overlaps
       tread i+2, and controller.moveAxis measures the auto-step against that
       tread: 2 x stepH = 0.58-0.66 m against the 0.42 m limit. Refused. The
       player stops partway up and has to jump. Measured on flight #48:
       standing on tread 1 at foot 0.32, centre x -42.90, leading edge -42.55,
       tread 3 starts at -42.60, rise to it 0.60.

       THE ATTEMPTED FIX kept total rise and total run exactly as the call site
       set them and only re-picked the subdivision, so sy, topY, endX and endZ
       stayed bit-identical and no landing moved:

           stepD = run / N  >  0.37       stepH = rise / N <= 0.42

       For THE COLONY that yields exactly one solution, N = 8, giving stepH =
       stepD = 0.4125. The flights still failed, and they fail for a reason no
       subdivision can escape:

           THE COLONY run 3.30 m, rise 3.30 m. That is a 45 degree staircase.

       At 45 degrees the two constraints collide. Deep enough treads
       (> 0.37) force few enough steps that the rise per step lands at 0.4125
       against a 0.42 limit — a 7 mm margin, which the walker loses the moment
       `grounded` flickers, exactly as it does on every real stair. There is no
       N that gives both a deep tread and a comfortable rise, because the
       ratio, not the subdivision, is wrong.

       THE ONLY FIX IS A LONGER RUN, which moves where the flight lands, which
       is district geometry. HANDOFF section 6 trap #7 already says this: "
       Smaller steps need LONGER flights, which means moving where they land —
       district work, not a generator change." This confirms it with numbers
       and names the threshold: a flight needs run >= 1.14 x rise to be
       climbable at all (0.37 tread over 0.42 rise). Anything steeper cannot
       be fixed here.

       Reverted per rule 11: non-beneficial changes get reported, not kept. */

    var baseY = (opt.baseY === undefined) ? sy - 0.02 : opt.baseY;
    stairs.push({
      sx: sx, sy: sy, sz: sz, dirX: dirX, dirZ: dirZ,
      steps: steps, stepH: stepH, stepD: stepD, width: width,
      baseY: baseY, topY: sy + steps * stepH,
      landing: (opt.landing === false) ? 0 : 0.70,
      endX: sx + dirX * steps * stepD, endZ: sz + dirZ * steps * stepD,
      stringers: opt.stringers !== false
    });
    var lip = Math.min(stepH * 0.55, 0.18);
    var SP = 0.09;                                 // stringer plate thickness

    for (var i = 0; i < steps; i++) {
      var cx = sx + dirX * (i + 0.5) * stepD;
      var cz = sz + dirZ * (i + 0.5) * stepD;
      var top = sy + (i + 1) * stepH;
      var w = dirX !== 0 ? stepD : width;
      var dep = dirX !== 0 ? width : stepD;

      /* The tread COLLIDER stays a thin slab. Kept from v6.2: the auto-step in
         controller.moveAxis refuses a step whenever the destination capsule
         overlaps anything, so a full-depth skirt put the tread two ahead into
         the climber's chest and made 40 of 43 staircases unclimbable. */
      seg(cx - w / 2, cx + w / 2, top - lip, top, cz - dep / 2, cz + dep / 2, mat);

      if (opt.stringers === false || top - lip <= baseY) continue;

      /* v8.4: stringers sit INSIDE the tread width, not outside it.

         v8.2 hung them on the outer faces at +/-(width/2 + SP). That is fine
         for a free-standing flight and wrong for every staircase built flush
         against a wall — the plate landed inside the wall. Rahul reported both
         halves of it from the browser: "stairs and walls are completely merged"
         and "stairs are flickering if inside the room watching from outside".
         An A/B build confirmed the stringers added 6 coplanar surface pairs,
         all of them above roof height.

         Inset, the plate can never reach further out than the tread it belongs
         to, so it cannot enter geometry the staircase was not already touching.
         Its outer face is now coplanar with the tread's — same material, same
         colour, so nothing to see and nothing for verify-zfight to flag. */
      if (dirX !== 0) {
        seg(cx - stepD / 2, cx + stepD / 2, baseY, top - lip,
          cz - width / 2, cz - width / 2 + SP, mat, { collide: false });
        seg(cx - stepD / 2, cx + stepD / 2, baseY, top - lip,
          cz + width / 2 - SP, cz + width / 2, mat, { collide: false });
      } else {
        seg(cx - width / 2, cx - width / 2 + SP, baseY, top - lip,
          cz - stepD / 2, cz + stepD / 2, mat, { collide: false });
        seg(cx + width / 2 - SP, cx + width / 2, baseY, top - lip,
          cz - stepD / 2, cz + stepD / 2, mat, { collide: false });
      }
    }

    /* The top landing is NOT built here. See stairLandings() below: emitting it
       inline gave every flight a slab whether it needed one or not, and 16 of
       them landed inside decks that already existed (verify-props 134 -> 150,
       verify-zfight 110 -> 121). The pass runs once after the whole map is
       built, so it can look at the finished collider set and skip the flights
       that already arrive somewhere. Running it at the end is what makes that
       check deterministic rather than dependent on district build order. */
  }

  /* ===== v10 - UNIFORM GRID BROADPHASE =====

     Every spatial query in this file walked the WHOLE collider array. Urban has
     3,332 of them, and rayHit runs at least once per frame from the viewmodel
     wall probe, plus once per remote shot, plus once per grenade step. losBlocked
     runs per explosion victim. fits() runs on every loot placement.

     None of that was ever measured because it never showed up as a gate
     failure - a linear scan is CORRECT, just slow, and correctness is all the
     board can see.

     This buckets colliders into a 2D grid on x/z. Y is deliberately not
     bucketed: the maps are 200 m across and under 32 m tall, so a third axis
     would add bookkeeping for almost no rejection.

     THE ONLY THING THAT MATTERS HERE IS THAT RESULTS ARE IDENTICAL. A
     broadphase that is 10x faster and 0.1% different is a physics bug that
     will surface as a shot passing through a wall once an hour, which is far
     worse than the cost it saved. So:

       - every query keeps its exact original arithmetic on the candidates;
       - the grid only decides WHICH boxes get tested, never the outcome;
       - a box spanning many cells is registered in all of them, and a `seen`
         stamp stops it being tested twice;
       - tools/verify-broadphase.js compares accelerated against brute force
         over thousands of random rays and boxes on all three maps and requires
         EXACT equality, not a tolerance.

     If the grid is not built - a caller querying mid-build, or a test harness
     poking colliders directly - every function below falls back to the linear
     scan automatically. That is why `grid === null` is checked rather than
     assumed. */
  var CELL = 8;                    // metres. See the note in buildGrid().
  var grid = null, gW = 0, gD = 0, gX0 = 0, gZ0 = 0;
  var seen = null, seenTick = 0;

  function buildGrid() {
    grid = null;
    if (!colliders.length) return;
    var minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, i, c;
    for (i = 0; i < colliders.length; i++) {
      c = colliders[i];
      if (c[0] < minX) minX = c[0];
      if (c[2] < minZ) minZ = c[2];
      if (c[3] > maxX) maxX = c[3];
      if (c[5] > maxZ) maxZ = c[5];
    }
    /* One cell of padding each side so a query just outside the map still has
       a cell to land in rather than needing a bounds special-case. */
    gX0 = minX - CELL; gZ0 = minZ - CELL;
    gW = Math.ceil((maxX - minX) / CELL) + 3;
    gD = Math.ceil((maxZ - minZ) / CELL) + 3;
    if (gW * gD > 200000) return;            // implausible extent; stay linear
    grid = new Array(gW * gD);
    for (i = 0; i < colliders.length; i++) {
      c = colliders[i];
      var cx0 = ((c[0] - gX0) / CELL) | 0, cx1 = ((c[3] - gX0) / CELL) | 0;
      var cz0 = ((c[2] - gZ0) / CELL) | 0, cz1 = ((c[5] - gZ0) / CELL) | 0;
      if (cx0 < 0) cx0 = 0; if (cz0 < 0) cz0 = 0;
      if (cx1 >= gW) cx1 = gW - 1; if (cz1 >= gD) cz1 = gD - 1;
      for (var gx = cx0; gx <= cx1; gx++) {
        for (var gz = cz0; gz <= cz1; gz++) {
          var k = gz * gW + gx;
          (grid[k] || (grid[k] = [])).push(i);
        }
      }
    }
    seen = new Int32Array(colliders.length);
    seenTick = 0;
  }

  /* Walk the cells a ray crosses, nearest first, and hand each candidate to
     `test`. Returns as soon as `test` says stop.

     Nearest-first matters: rayHit wants the closest hit, and visiting cells in
     order lets it stop early instead of testing everything within maxDist. The
     traversal is a standard 2D DDA on the x/z plane.

     `test(index)` returns true to stop the walk. */
  function walkRay(ox, oz, dx, dz, maxDist, test) {
    var gx = ((ox - gX0) / CELL) | 0, gz = ((oz - gZ0) / CELL) | 0;
    if (gx < 0) gx = 0; else if (gx >= gW) gx = gW - 1;
    if (gz < 0) gz = 0; else if (gz >= gD) gz = gD - 1;

    var stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
    var stepZ = dz > 0 ? 1 : (dz < 0 ? -1 : 0);
    var tDX = stepX === 0 ? Infinity : Math.abs(CELL / dx);
    var tDZ = stepZ === 0 ? Infinity : Math.abs(CELL / dz);
    var nx = gX0 + (gx + (stepX > 0 ? 1 : 0)) * CELL;
    var nz = gZ0 + (gz + (stepZ > 0 ? 1 : 0)) * CELL;
    var tMX = stepX === 0 ? Infinity : (nx - ox) / dx;
    var tMZ = stepZ === 0 ? Infinity : (nz - oz) / dz;

    seenTick++;
    /* Int32Array wraps at 2^31; restamping is cheaper than checking every
       frame, and this only happens after two billion queries. */
    if (seenTick >= 2147483647) { seen.fill(0); seenTick = 1; }

    var travelled = 0, guard = 0;
    while (travelled <= maxDist && guard++ < 4096) {
      var bucket = grid[gz * gW + gx];
      if (bucket) {
        for (var b = 0; b < bucket.length; b++) {
          var idx = bucket[b];
          if (seen[idx] === seenTick) continue;
          seen[idx] = seenTick;
          if (test(idx)) return;
        }
      }
      if (tMX < tMZ) {
        travelled = tMX; tMX += tDX; gx += stepX;
        if (gx < 0 || gx >= gW) return;
      } else {
        travelled = tMZ; tMZ += tDZ; gz += stepZ;
        if (gz < 0 || gz >= gD) return;
      }
    }
  }

  /* Candidate indices for an axis-aligned box query. */
  function walkBox(x0, z0, x1, z1, test) {
    var cx0 = ((x0 - gX0) / CELL) | 0, cx1 = ((x1 - gX0) / CELL) | 0;
    var cz0 = ((z0 - gZ0) / CELL) | 0, cz1 = ((z1 - gZ0) / CELL) | 0;
    if (cx0 < 0) cx0 = 0; if (cz0 < 0) cz0 = 0;
    if (cx1 >= gW) cx1 = gW - 1; if (cz1 >= gD) cz1 = gD - 1;
    if (cx1 < 0 || cz1 < 0 || cx0 >= gW || cz0 >= gD) return;
    seenTick++;
    if (seenTick >= 2147483647) { seen.fill(0); seenTick = 1; }
    for (var gx = cx0; gx <= cx1; gx++) {
      for (var gz = cz0; gz <= cz1; gz++) {
        var bucket = grid[gz * gW + gx];
        if (!bucket) continue;
        for (var b = 0; b < bucket.length; b++) {
          var idx = bucket[b];
          if (seen[idx] === seenTick) continue;
          seen[idx] = seenTick;
          if (test(idx)) return;
        }
      }
    }
  }

  // ---------- physics queries ----------
  function overlap(cx, cy, cz, hx, hy, hz, c) {
    return cx - hx < c[3] && cx + hx > c[0] && cy - hy < c[4] && cy + hy > c[1] && cz - hz < c[5] && cz + hz > c[2];
  }
  function fits(cx, cy, cz, hx, hy, hz) {
    if (grid) {
      var bad = false;
      walkBox(cx - hx, cz - hz, cx + hx, cz + hz, function (i) {
        if (overlap(cx, cy, cz, hx, hy, hz, colliders[i])) { bad = true; return true; }
        return false;
      });
      return !bad;
    }
    for (var i = 0; i < colliders.length; i++) if (overlap(cx, cy, cz, hx, hy, hz, colliders[i])) return false;
    return true;
  }
  /* v10 — UNROLLED, AND IT ALLOCATES NOTHING.

     This was `var o = [ox, oy, oz], d = [dx, dy, dz]` followed by a three-step
     loop. Correct, readable, and it built TWO ARRAYS PER COLLIDER TESTED.
     Urban has 3,304 colliders, so one rayHit produced 6,608 short-lived arrays,
     and rayHit runs every frame from the viewmodel wall probe alone. That is
     roughly 400,000 allocations a second at 60 fps from one call site, all of
     it garbage the collector has to sweep — and a GC pause in the middle of a
     frame is precisely what a player calls a stutter.

     Unrolling the three axes is uglier and costs nothing to read once you know
     why. The arithmetic is identical; only the garbage is gone. */
  function raySlab(ox, oy, oz, dx, dy, dz, c) {
    var tmin = 0, tmax = Infinity, t1, t2, tt;
    // x
    if (dx > -1e-9 && dx < 1e-9) { if (ox < c[0] || ox > c[3]) return -1; }
    else {
      t1 = (c[0] - ox) / dx; t2 = (c[3] - ox) / dx;
      if (t1 > t2) { tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmax < tmin) return -1;
    }
    // y
    if (dy > -1e-9 && dy < 1e-9) { if (oy < c[1] || oy > c[4]) return -1; }
    else {
      t1 = (c[1] - oy) / dy; t2 = (c[4] - oy) / dy;
      if (t1 > t2) { tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmax < tmin) return -1;
    }
    // z
    if (dz > -1e-9 && dz < 1e-9) { if (oz < c[2] || oz > c[5]) return -1; }
    else {
      t1 = (c[2] - oz) / dz; t2 = (c[5] - oz) / dz;
      if (t1 > t2) { tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmax < tmin) return -1;
    }
    return tmin;
  }

  /* v10 — NEAREST OF TWO PARALLEL RAYS, IN ONE PASS.

     The viewmodel wall probe needs to test the line the GUN occupies, not the
     line the eye looks along — see weapons/system.js. Those are different by
     0.26 m to the right and 0.22 m down when hip-firing, which is why strafing
     along a wall on your right never registered.

     Testing both by calling rayHit twice would walk the collider array twice.
     This walks it once and tests both origins per collider, which is the same
     memory traffic as the single ray it replaces — the array is the expensive
     part, not the arithmetic. Returns the nearer distance, or -1 for a clear
     path, and allocates nothing.

     Deliberately returns a number rather than a {t, point} object: the caller
     wants a fraction, and a per-frame object is the same garbage problem the
     unrolled raySlab above just removed. */
  function rayDist2(ax, ay, az, bx, by, bz, dx, dy, dz, maxDist) {
    var best = maxDist, found = false, t;
    function consider(c) {
      t = raySlab(ax, ay, az, dx, dy, dz, c);
      if (t >= 0 && t < best) { best = t; found = true; }
      t = raySlab(bx, by, bz, dx, dy, dz, c);
      if (t >= 0 && t < best) { best = t; found = true; }
    }
    if (grid) {
      /* Two origins 0.26 m apart can cross different cells, so BOTH are walked
         and the `seen` stamp keeps a box shared by the two walks from being
         tested twice. The stamp is bumped per walk, so the second walk retests
         boxes the first already saw - correct, because `consider` tests both
         origins each time and is idempotent on `best`. */
      walkRay(ax, az, dx, dz, maxDist, function (i) { consider(colliders[i]); return false; });
      walkRay(bx, bz, dx, dz, maxDist, function (i) { consider(colliders[i]); return false; });
      return found ? best : -1;
    }
    for (var i = 0; i < colliders.length; i++) consider(colliders[i]);
    return found ? best : -1;
  }
  function rayHit(origin, dir, maxDist) {
    var best = maxDist, found = false, t;
    if (grid) {
      /* Cells are visited nearest-first, but a box registered in a far cell can
         still be reached through a near one, so `best` is NOT used to stop the
         walk early - only to keep the nearest hit. Stopping at the first cell
         with any hit would be wrong: a long wall clipped by cell 1 may be hit
         at t=40 while a crate wholly inside cell 2 is hit at t=9. Same answer
         as the linear scan, every time. */
      walkRay(origin.x, origin.z, dir.x, dir.z, maxDist, function (i) {
        var tt = raySlab(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, colliders[i]);
        if (tt >= 0 && tt < best) { best = tt; found = true; }
        return false;
      });
    } else {
      for (var i = 0; i < colliders.length; i++) {
        t = raySlab(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, colliders[i]);
        if (t >= 0 && t < best) { best = t; found = true; }
      }
    }
    if (!found) return null;
    return { t: best, point: new THREE.Vector3(origin.x + dir.x * best, origin.y + dir.y * best, origin.z + dir.z * best) };
  }
  // Line-of-sight helper for explosions / flashbangs
  function losBlocked(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.001) return false;
    dx /= len; dy /= len; dz /= len;
    if (grid) {
      /* This one CAN stop early: it is a boolean, so the first blocker found
         anywhere along the ray is the answer regardless of order. */
      var hit = false;
      walkRay(a.x, a.z, dx, dz, len, function (i) {
        var tt = raySlab(a.x, a.y, a.z, dx, dy, dz, colliders[i]);
        if (tt >= 0 && tt < len - 0.05) { hit = true; return true; }
        return false;
      });
      return hit;
    }
    for (var i = 0; i < colliders.length; i++) {
      var t = raySlab(a.x, a.y, a.z, dx, dy, dz, colliders[i]);
      if (t >= 0 && t < len - 0.05) return true;
    }
    return false;
  }

  // ---------- lighting, sky, ground, roads ----------
  function lighting(urban, mapId) {
    /* v8.18: R is CFG.RENDER with the current map's `render` overrides merged
       over it, so Metro can be night without a second lighting path and
       without adding a single light. See world.config.js NIGHT.

       ===== v12.0 - THE OVERRIDE WAS DEAD, AND THE PROOF WAS A CENSUS =====
       This used to read `CFG.MAPS[World.builtMap || 'urban']`. builtMap is
       assigned AFTER the build completes and nulled by reset() BEFORE it — so
       at the only moment this line runs, it is always null, and every map has
       been built with urban's daylight since whichever refactor introduced
       that ordering. Metro's NIGHT override was dead code. A headless
       sequence-build census (urban→metro→urban) showed metro carrying urban's
       exact sky/sun/fog values. The map is now a PARAMETER, threaded from
       buildMap, because "read ambient global state mid-build" is the whole
       class of bug: the v7.8 PRNG reseed note in reset() is the same lesson
       wearing different clothes. tools/verify-lighting.js now builds the
       sequence and asserts each map's own values, so this can never silently
       regress to daylight again. */
    var R = CFG.RENDER, ov = (CFG.MAPS[mapId || 'urban'] || {}).render;
    if (ov) { R = {}; for (var k in CFG.RENDER) R[k] = CFG.RENDER[k]; for (var k2 in ov) R[k2] = ov[k2]; }

    outer.background = new THREE.Color(R.sky);
    outer.fog = new THREE.FogExp2(R.fogColor, R.fogDensity);

    var hemi = new THREE.HemisphereLight(R.hemiSky, R.hemiGround, R.hemiIntensity);
    scene.add(hemi); lights.push(hemi);

    var amb = new THREE.AmbientLight(R.ambColor, R.ambIntensity);
    scene.add(amb); lights.push(amb);

    sun = new THREE.DirectionalLight(R.sunColor, R.sunIntensity);
    sun.position.set(R.sunPos[0], R.sunPos[1], R.sunPos[2]);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    /* v15.0 (fix 4): 95 -> 122 so the ring districts sit inside the shadow
       frustum. Texel 0.093 -> 0.119 m; normalBias scaled with it below. */
    /* ===== v2.0 - THE SHADOW FRUSTUM FOLLOWS THE PLAYER =====
       The map is 500 x 440 m now. One fixed ortho frustum over all of it would
       be a 0.25 m texel at 2048 — mud and acne everywhere. Instead the frustum
       stays 100 m across (texel 0.049 m, BETTER than v1.1's 0.119) and
       World.followSun(x, z) moves the light and its target with the camera every
       frame, snapped to the texel grid so the edges do not swim. Nothing here is
       per-object. */
    var SH = 100;
    sun.shadow.camera.left = -SH; sun.shadow.camera.right = SH;
    sun.shadow.camera.top = SH; sun.shadow.camera.bottom = -SH;
    sun.shadow.camera.near = 20; sun.shadow.camera.far = 320;
    sunDir = new THREE.Vector3(R.sunPos[0], R.sunPos[1], R.sunPos[2]).normalize();
    sunShadowHalf = SH; _sunLastX = 1e9; _sunLastZ = 1e9;
    /* v8.32 SHADOW ACNE — the black-and-white blinking on wall faces.

       Rahul: "screen flickering on most of the walls corner, black and white
       blinking going on."

       The shadow camera spans 190 m across a 2048 map, so one shadow texel
       covers 190/2048 = 0.093 m of world. On a surface seen at a grazing angle
       — which is every tall wall in a city — a 9 cm texel straddles the depth
       gradient, and the depth comparison flips between lit and shadowed from
       one frame to the next as the camera moves. That flip IS the flicker.

       A constant `bias` alone cannot fix this: it shifts depth by the same
       amount everywhere, so the value that stops acne on a wall detaches
       shadows from the ground. `normalBias` offsets the lookup ALONG THE
       SURFACE NORMAL instead, which scales naturally with how obliquely a
       surface is lit — precisely the case that was failing. Set to roughly
       half a texel; the constant bias is eased back because normalBias is now
       doing the work that was being forced out of it. */
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.030;   /* v2.0: half a texel at the 100 m following frustum */
    scene.add(sun); lights.push(sun);
    scene.add(sun.target);

    // Interior lights — Urban buildings only. On other maps these are four
    // invisible floating lamps (two of them animated by World.flickers), which
    // both cost shading time and wash odd bright patches over open terrain.
    if (urban === false) return;
    /* v7.5 lighting budget. Urban carried 4 interior/street point lights against
       Metro's 0; every Lambert point light multiplies fragment shading across
       every lit surface in range. The two STREET lamps at (8.5,-18) and
       (-8.5,14) were removed: their job — a warm pool under the streetlights —
       is already done by the emissive lamp heads and the merged ground-glow
       discs in deco.js, which cost one draw call between them and zero shading.
       The two INTERIOR lights stay: they light building volumes that no
       emissive prop can fake, and they are the map's atmosphere. */
    var wh = new THREE.PointLight(0xffb35c, 1.1, 36, 1.5); wh.position.set(-32, 6.8, -28); scene.add(wh); lights.push(wh);
    flickers.push(wh);
    var ap = new THREE.PointLight(0x8fb4ff, 0.7, 16, 1.7); ap.position.set(27, 4.6, -35); scene.add(ap); lights.push(ap);
  }

  function groundAndRoads() {
    // Ground: four slabs leaving a hole for the sunken tunnel trench (x[45.4,48.6] z[-28,-9])
    /* v2.0: the ground runs under the whole Outer City — x -290..230, z -230..230 (v2.2: +/-120 on Urban Small). */
    var GX0 = World._buildSmall ? -120 : -290, GX1 = World._buildSmall ? 120 : 230, GZ = World._buildSmall ? 120 : 230;
    seg(GX0, 45.4, -1, 0, -GZ, GZ, M.dirt, { cast: false });
    seg(48.6, GX1, -1, 0, -GZ, GZ, M.dirt, { cast: false });
    seg(45.4, 48.6, -1, 0, -GZ, -28, M.dirt, { cast: false });
    seg(45.4, 48.6, -1, 0, -9, GZ, M.dirt, { cast: false });
    // Roads (visual planes on top of the ground)
    seg(-7, 7, 0.005, 0.02, -68, 68, M.asphalt, { collide: false, cast: false });
    seg(-68, 68, 0.005, 0.02, -7, 7, M.asphalt, { collide: false, cast: false });
    // (center dashes + crosswalks live in environment/deco.js)
    // Alley A (NE, along apartment west wall) + Alley B (SW, north of office)
    seg(20, 24, 0.005, 0.018, -50, -8, M.asphalt, { collide: false, cast: false });
    seg(-50, -8, 0.005, 0.018, 16, 20, M.asphalt, { collide: false, cast: false });
    // Sidewalk curbs (step-up cover edges)
    var curbs = [
      [7.2, 9.2, -46, -9], [7.2, 9.2, 9, 46], [-9.2, -7.2, -46, -9], [-9.2, -7.2, 9, 46]
    ];
    curbs.forEach(function (c) { seg(c[0], c[1], 0, 0.13, c[2], c[3], M.sidewalk, { cast: false }); });
    var curbsE = [
      [-46, -9, 7.2, 9.2], [9, 46, 7.2, 9.2], [-46, -9, -9.2, -7.2], [9, 45, -9.2, -7.2]
    ];
    curbsE.forEach(function (c) { seg(c[0], c[1], 0, 0.13, c[2], c[3], M.sidewalk, { cast: false }); });
  }

  function crater(cx, cz) {
    // Flat cylinder rather than a circle: CylinderGeometry is merge-whitelisted,
    // CircleGeometry is not, and at 8mm thickness they are indistinguishable.
    var disc = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 0.008, 20), M.dark);
    // NO rotation. CircleGeometry lies in the XY plane and needed rotating flat;
    // CylinderGeometry is ALREADY flat in XZ. Keeping the old -90 deg stood the
    // disc on its edge: a 6.2 m black wall at the crossroads. Gates passed.
    disc.position.set(cx, 0.035, cz);
    disc.receiveShadow = true; disc.matrixAutoUpdate = false; disc.updateMatrix();
    scene.add(disc);
    for (var i = 0; i < 7; i++) {
      var a = rnd() * Math.PI * 2, r = 1 + rnd() * 1.6;
      box(cx + Math.cos(a) * r, 0.18 + rnd() * 0.22, cz + Math.sin(a) * r,
        0.5 + rnd() * 0.6, 0.35 + rnd() * 0.5, 0.5 + rnd() * 0.6, M.concrete);
    }
  }

  /* ===== STAIR CONNECTORS — ATTEMPTED, REVERTED, DO NOT RE-ATTEMPT BLIND =====

     The nine "floating" flights on urban are switchback stairwells whose
     half-landing was never built: flight A ends at (24.6, 3.65, -34.1), flight
     B begins at (24.6, 3.65, -36.1), two metres of open air between them.

     A pass that builds those landings was written, and it is not shippable,
     because THE LANDING DOES NOT FIT. Measured per half-flight in the CIVIC
     CENTRE stairwell:

         total rise per half-flight   1.70 - 1.82 m
         clearance a standing player  1.80 m + auto-step lift = 2.02 m

     A landing at the turn sits at the top of the flight below it. With only
     1.73 m between them, that landing IS the low ceiling. The first version of
     the pass proved it empirically: nine floating flights became four, and
     headroom went 0 -> 13 across CIVIC CENTRE, THE COLONY and SECTOR 7. Adding
     a guard that refuses to create a low ceiling made the pass emit ZERO
     connectors, which is the same answer stated honestly.

     So this is not a missing-landing defect. It is a storey-height defect: the
     stairwell needs FEWER, TALLER half-flights (>= 7 steps at 0.29 rather than
     6) so a landing can physically fit. That changes where the flights land,
     which is district work, and Rahul has scoped district changes out of
     Milestone A. Reported, not silently patched.

     Rule 11: non-beneficial changes get reported and reverted, not kept. */

  /* ===== STAIRWELLS (v8.10) =====

     THE DEFECT, AND WHY IT LOOKED LIKE FIVE DIFFERENT BUGS.

     Rahul reported that WEST WORKS and EASTGATE YARD second floors are
     unreachable, while the F3 overlay said `top arrival: OK (0.00m)` on both.
     The overlay was right and useless at the same time. Replaying a standing
     capsule up those flights tread by tread showed the same thing under both:

       flight #44  blocker [72.4, 3.00, -8.8 .. 78.4, 3.30, -1.2]  top 3.30
       flight #47  blocker [-94.0, 7.10, -16.0 .. -83.0, 7.50, -4.0]  top 7.50

     In every case the blocking collider's TOP EQUALS THE FLIGHT'S TOP. The
     staircase is not failing to arrive. It arrives perfectly — at a floor slab
     with no hole cut in it. The flight runs underneath its own destination and
     the headroom shrinks by one rise per tread until the capsule cannot stand.

     That is why `arrival` said OK: a deck IS at the top, at distance 0.00. It
     is also why `headroom` flagged these same flights and the ratchet buried
     it as five acceptable instances. One defect, five coordinates.

     THE FIX IS THE HOLE, NOT THE STAIR. A real building has a stairwell void
     in the floor above the run. This pass cuts one: for every registered
     flight, any thin horizontal slab hanging over the run within the clearance
     a standing player needs is replaced by up to four pieces surrounding a
     rectangular opening.

     WHY IT IS A POST-PASS. Same reason stairLandings() is: the districts
     register their flights while they build, and a slab is often emitted by a
     different district file than the stair beneath it. Anything that inspects
     the finished world has to run after the whole world exists. It runs BEFORE
     StaticMerge so the replacement pieces batch into the same draw calls their
     original did — same material, so no new batch and no new shadow caster.

     WHAT IT REFUSES TO DO. It only cuts thin (<= 0.8 m) horizontal slabs of at
     least 1 m2. A wall across a staircase, a rotated box, or a thick solid is
     a different defect with a different right answer, so those are counted and
     reported rather than silently demolished. Read the count in
     tools/verify-climb.js; do not widen this rule to make a number go green. */
  /* ===== v1.0v - MERGE A MOVING GROUP =====
     The two trains (8 cars x ~60 boxes) and the helicopter (~80) were ~560
     draw calls every frame, because dynamic meshes never go through
     StaticMerge — that is the single biggest constant cost added since v1.0,
     and the frame drops Rahul saw. mergeGroup(g, skip) bakes every mesh
     child (except those `skip` returns true for) into one mesh PER MATERIAL,
     in the group's own frame, so the group still moves as one and a car costs
     ~9 draws instead of ~60. Geometries are BoxGeometry/CylinderGeometry
     (indexed) — made non-indexed and concatenated. */
  function mergeGroup(g, skip) {
    if (!g) return 0;
    var byMat = new Map(), take = [];
    g.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    g.traverse(function (o) {
      if (!o.isMesh || o === g) return;
      if (skip && skip(o)) return;
      if (Array.isArray(o.material)) return;
      take.push(o);
    });
    take.forEach(function (o) {
      var geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      var m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      geo.applyMatrix4(m);
      var key = o.material.uuid;
      if (!byMat.has(key)) byMat.set(key, { mat: o.material, list: [], cast: o.castShadow, recv: o.receiveShadow });
      byMat.get(key).list.push(geo);
    });
    var made = 0;
    byMat.forEach(function (b) {
      var vTot = 0, hasUv = true;
      b.list.forEach(function (geo) { vTot += geo.attributes.position.count; if (!geo.attributes.uv) hasUv = false; });
      var pos = new Float32Array(vTot * 3), nor = new Float32Array(vTot * 3), uv = hasUv ? new Float32Array(vTot * 2) : null, off = 0;
      b.list.forEach(function (geo) {
        var n = geo.attributes.position.count;
        pos.set(geo.attributes.position.array, off * 3);
        if (geo.attributes.normal) nor.set(geo.attributes.normal.array, off * 3);
        if (uv && geo.attributes.uv) uv.set(geo.attributes.uv.array, off * 2);
        off += n; geo.dispose();
      });
      var merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      var mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = b.cast; mesh.receiveShadow = b.recv;
      mesh.frustumCulled = true;
      g.add(mesh); made++;
    });
    take.forEach(function (o) { if (o.parent) o.parent.remove(o); if (o.geometry) o.geometry.dispose(); });
    return made;
  }

  /* ===== v1.0e - THE TRAIN PATH (shared by the rails and the train) =====
     A closed polyline with filleted corners, parametrised by arc length.
     trainPath(cfg) returns { length, at(s) -> {x, z, yaw, k} } where s wraps.
     Each corner is replaced by an arc of radius cfg.fillet tangent to both
     legs (clamped so two fillets never overlap on a short leg). yaw is the
     heading in the +x/+z plane, atan2 convention: yaw 0 = +x. */
  function trainPath(cfg) {
    var W = cfg.waypoints, n = W.length, R = cfg.fillet || 6;
    var segs = [];                      // straight and arc pieces in order, with cumulative s
    function sub(a, b) { return [b[0] - a[0], b[1] - a[1]]; }
    function len(v) { return Math.sqrt(v[0] * v[0] + v[1] * v[1]); }
    function nrm(v) { var l = len(v) || 1; return [v[0] / l, v[1] / l]; }
    // per corner: the tangent points where the arc begins/ends
    var corners = [];
    for (var i = 0; i < n; i++) {
      var P0 = W[(i - 1 + n) % n], P1 = W[i], P2 = W[(i + 1) % n];
      var din = nrm(sub(P0, P1)), dout = nrm(sub(P1, P2));
      var cosT = -(din[0] * dout[0] + din[1] * dout[1]);       // cos of the turn angle
      if (cosT < -0.9995) {
        /* v1.0l: a waypoint the path runs straight THROUGH (the helipad lies
           on the line between its neighbours): no corner, no arc — the path
           passes exactly over the point. */
        corners.push({ pIn: [P1[0], P1[1]], pOut: [P1[0], P1[1]], C: [P1[0], P1[1]], r: 0, a0: 0, da: 0, arcLen: 0 });
        continue;
      }
      cosT = Math.max(-0.9999, Math.min(0.9999, cosT));
      var theta = Math.acos(cosT);                               // interior angle at the corner
      var t = R / Math.tan(theta / 2);                           // tangent distance from the corner
      var lIn = len(sub(P0, P1)), lOut = len(sub(P1, P2));
      var tmax = Math.min(lIn, lOut) * 0.49;
      var r = R;
      if (t > tmax) { t = tmax; r = t * Math.tan(theta / 2); }
      var A = [P1[0] - dout[0] * -1 * 0, 0];                    // placeholder (unused)
      var pIn = [P1[0] - din[0] * -t, P1[1] - din[1] * -t];     // din points from P0 to P1; back off t
      pIn = [P1[0] - din[0] * t, P1[1] - din[1] * t];
      var pOut = [P1[0] + dout[0] * t, P1[1] + dout[1] * t];
      // arc centre: offset from P1 along the bisector by r / sin(theta/2)
      var bis = nrm([ -din[0] + dout[0], -din[1] + dout[1] ]);
      var C = [P1[0] + bis[0] * (r / Math.sin(theta / 2)), P1[1] + bis[1] * (r / Math.sin(theta / 2))];
      var a0 = Math.atan2(pIn[1] - C[1], pIn[0] - C[0]), a1 = Math.atan2(pOut[1] - C[1], pOut[0] - C[0]);
      var da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      corners.push({ pIn: pIn, pOut: pOut, C: C, r: r, a0: a0, da: da, arcLen: Math.abs(da) * r });
    }
    var s = 0;
    for (i = 0; i < n; i++) {
      var c = corners[i], cn = corners[(i + 1) % n];
      segs.push({ kind: 'arc', s0: s, len: c.arcLen, C: c.C, r: c.r, a0: c.a0, da: c.da });
      s += c.arcLen;
      var d = sub(c.pOut, cn.pIn), L = len(d), u = nrm(d);
      segs.push({ kind: 'line', s0: s, len: L, p: c.pOut, u: u });
      s += L;
    }
    var total = s;
    function at(sq) {
      sq = ((sq % total) + total) % total;
      for (var k = 0; k < segs.length; k++) {
        var g = segs[k];
        if (g.len <= 1e-9) continue;                                     // a straight-through waypoint's empty arc
        if (sq > g.s0 + g.len + 1e-9) continue;
        var f = sq - g.s0;
        if (g.kind === 'line') return { x: g.p[0] + g.u[0] * f, z: g.p[1] + g.u[1] * f, yaw: Math.atan2(g.u[1], g.u[0]) };
        var a = g.a0 + g.da * (f / g.len), sgn = g.da >= 0 ? 1 : -1;
        return { x: g.C[0] + Math.cos(a) * g.r, z: g.C[1] + Math.sin(a) * g.r, yaw: a + sgn * Math.PI / 2 };
      }
      var last = segs[segs.length - 1];
      return { x: last.p ? last.p[0] : last.C[0], z: last.p ? last.p[1] : last.C[1], yaw: 0 };
    }
    /* arc length from the start of the loop to the tangent-out point of waypoint i (where its straight begins) */
    function sAtWaypoint(i) { return segs[(2 * i + 1) % segs.length].s0; }
    return { length: total, at: at, sAtWaypoint: sAtWaypoint, segs: segs };
  }

  /* ===== v1.0e - LIFT THE DOORWAY LINTELS FOR THE TALL OPERATOR =====
     Rahul: "make the avatar seriously tall... ensure all doors and places are
     high enough to let the avatar go in and out across all maps."

     The rendered operator is ~2.28 m (avatars.js RIG.y 1.62); the movement
     capsule stays 1.92 (CFG.PLAYER), so no route changed — but the maps were
     built with 2.1-2.3 m door lintels and a 2.28 m head walks through them.
     This post-pass, in the stairwell cutter's style, finds every emitted box
     that is a DOORWAY LINTEL and raises its underside to LINTEL above the floor
     the door serves. A lintel is: a wall-thick box (one horizontal side under
     0.6 m), at least 0.5 m tall, with AIR directly beneath its centre, over a
     walkable surface 1.9-2.55 m below it, and with something solid under both
     of its ends (the jambs). Floor slabs, roofs, stacked containers, sign
     boards on posts and stair treads all fail one of those tests and are left
     alone. Mesh and collider move together through the `solids` registry;
     the pieces stay ≥ 0.25 m thick. Runs on every map before the merge. */
  var LINTEL = 2.65;
  function liftLintels() {
    var n = 0, report = [];
    function inside(x, y, z, skip) {
      for (var i = 0; i < colliders.length; i++) {
        if (i === skip) continue;
        var c = colliders[i];
        if (x >= c[0] && x <= c[3] && y >= c[1] && y <= c[4] && z >= c[2] && z <= c[5]) return true;
      }
      return false;
    }
    function topUnder(x, z, below, skip) {
      var best = null;
      for (var i = 0; i < colliders.length; i++) {
        if (i === skip) continue;
        var c = colliders[i];
        if (x < c[0] || x > c[3] || z < c[2] || z > c[5]) continue;
        if (c[4] <= below && (best === null || c[4] > best)) best = c[4];
      }
      return best;
    }
    for (var k = 0; k < solids.length; k++) {
      var s = solids[k];
      if (!s || s.opts.rotY) continue;
      if (s.opts.tile === false) continue;                              // a sign board / billboard, never a wall
      if (s.h < 0.3 || s.w > 60 || s.d > 60) continue;
      var thin = Math.min(s.w, s.d);
      if (thin > 0.6) continue;
      var alongX = s.w >= s.d;                         // the wall runs along x (door span is in x)
      var y0 = s.cy - s.h / 2, y1 = s.cy + s.h / 2;
      /* Sample along the band: the door may sit anywhere under a merged
         facade row, so the first sample with AIR beneath it is the opening. */
      var L = alongX ? s.w : s.d, F = null, samples = Math.max(1, Math.min(9, Math.round(L / 0.6)));
      for (var q = 0; q < samples && F === null; q++) {
        var u = -L / 2 + 0.15 + (L - 0.3) * (samples === 1 ? 0.5 : q / (samples - 1));
        var px = alongX ? s.cx + u : s.cx, pz = alongX ? s.cz : s.cz + u;
        if (inside(px, y0 - 0.15, pz, s.ci)) continue;
        var f0 = topUnder(px, pz, y0 - 0.15, s.ci);
        if (f0 !== null && y0 - f0 >= 1.9 && y0 - f0 <= 2.55) F = f0;
      }
      if (F === null) continue;                                         // no doorway under this piece
      var rel = y0 - F;
      if (rel < 1.9 || rel > 2.55) { if (lintelDebug && rel > 1.5 && rel < 3.0) report.push(['rel', +s.cx.toFixed(1), +y0.toFixed(2), +s.cz.toFixed(1), +rel.toFixed(2)]); continue; }
      var half = (alongX ? s.w : s.d) / 2 + 0.12;
      var ex = alongX ? [[s.cx - half, s.cz], [s.cx + half, s.cz]] : [[s.cx, s.cz - half], [s.cx, s.cz + half]];
      var jambs = 0;
      for (var e = 0; e < 2; e++) if (inside(ex[e][0], y0 - 0.3, ex[e][1], s.ci)) jambs++;
      /* A short piece needs a jamb under at least one end (a board on posts
         has none); a long band is a facade row that merged the header above a
         door with its neighbours' window headers — lifting it makes the
         windows a little taller and the door tall enough. */
      if (jambs < 1 && Math.max(s.w, s.d) < 3.0) { if (lintelDebug) report.push(['jamb', +s.cx.toFixed(1), +y0.toFixed(2), +s.cz.toFixed(1), jambs, +s.w.toFixed(1), +s.d.toFixed(1)]); continue; }
      var ny0 = F + LINTEL;
      if (ny0 <= y0 + 0.02) continue;
      var c = colliders[s.ci];
      if (y1 - ny0 < 0.25) {
        /* A thin header band (the greedy facade emits the strip between a
           2.3 m door top and the 2.7 m window line as its own 0.4 m piece):
           lifting it would leave a sliver, so the band goes and the opening
           runs up to the band above it, which starts at or beyond LINTEL. */
        s.m.visible = false; scene.remove(s.m);
        c[1] = c[4] - 0.001;
        s.h = 0.001; s.cy = c[4] - 0.0005;
      } else {
        var nh = y1 - ny0, ncy = (ny0 + y1) / 2;
        s.m.scale.y = nh / s.h; s.m.position.y = ncy; s.m.updateMatrix();
        c[1] = ny0;
        s.cy = ncy; s.h = nh;
      }
      n++;
      if (lintelDebug) report.push([+s.cx.toFixed(1), +y0.toFixed(2), +s.cz.toFixed(1), +ny0.toFixed(2), +F.toFixed(2)]);
    }
    lintelsLifted = n;
    lintelReport = report;
    return n;
  }
  var lintelsLifted = 0, lintelReport = null, lintelDebug = false;

  function stairwells() {
    var NEED = CFG.PLAYER.standH + 0.22;   // 2.02 m: stand 1.80 + auto-step lift + slack
    var report = { cut: 0, pieces: 0, refused: [] };
    if (!stairs.length || !solids.length) return report;

    for (var i = 0; i < stairs.length; i++) {
      var f = stairs[i];
      var halfW = f.width / 2 + 0.06;
      // the opening spans the run and stops AT the arrival edge, so the deck
      // the player steps out onto is never removed
      var hx0 = Math.min(f.sx, f.endX) - (f.dirX ? 0 : halfW);
      var hx1 = Math.max(f.sx, f.endX) + (f.dirX ? 0 : halfW);
      var hz0 = Math.min(f.sz, f.endZ) - (f.dirZ ? 0 : halfW);
      var hz1 = Math.max(f.sz, f.endZ) + (f.dirZ ? 0 : halfW);
      if (f.dirX) { hx0 -= 0.06; hx1 += 0.06; }
      if (f.dirZ) { hz0 -= 0.06; hz1 += 0.06; }
      if (f.dirX > 0) hx1 = f.endX; else if (f.dirX < 0) hx0 = f.endX;
      if (f.dirZ > 0) hz1 = f.endZ; else if (f.dirZ < 0) hz0 = f.endZ;

      // highest tread the opening has to clear
      var topTread = f.topY;

      for (var j = solids.length - 1; j >= 0; j--) {
        var S = solids[j];
        if (!S.m) continue;                                   // already cut away
        var sx0 = S.cx - S.w / 2, sx1 = S.cx + S.w / 2;
        var sz0 = S.cz - S.d / 2, sz1 = S.cz + S.d / 2;
        var sy0 = S.cy - S.h / 2, sy1 = S.cy + S.h / 2;
        if (sx1 <= hx0 + 0.01 || sx0 >= hx1 - 0.01) continue;
        if (sz1 <= hz0 + 0.01 || sz0 >= hz1 - 0.01) continue;
        if (sy0 <= f.sy + 0.05) continue;                     // not overhead
        if (sy0 >= topTread + NEED) continue;                 // high enough already

        // the flight's own treads, stringers and landing are not obstacles
        var ocx = S.cx, ocz = S.cz;
        var ox0 = Math.min(f.sx, f.endX) - f.width / 2 - 0.10;
        var ox1 = Math.max(f.sx, f.endX) + f.width / 2 + 0.10;
        var oz0 = Math.min(f.sz, f.endZ) - f.width / 2 - 0.10;
        var oz1 = Math.max(f.sz, f.endZ) + f.width / 2 + 0.10;
        if (ocx > ox0 && ocx < ox1 && ocz > oz0 && ocz < oz1 &&
            sy1 <= f.topY + 0.06 && sy1 >= f.baseY - 0.10) continue;

        if (S.opts.rotY || S.h > 0.8 || (S.w * S.d) < 1.0) {
          report.refused.push({ flight: i, at: [S.cx, S.cy, S.cz],
            why: S.opts.rotY ? 'rotated' : (S.h > 0.8 ? 'not a slab (h ' + S.h.toFixed(2) + ')' : 'too small') });
          continue;
        }

        // clip the opening to this slab, then rebuild the slab around it
        var cx0 = Math.max(sx0, hx0), cx1 = Math.min(sx1, hx1);
        var cz0 = Math.max(sz0, hz0), cz1 = Math.min(sz1, hz1);

        scene.remove(S.m);
        if (S.m.geometry && S.m.geometry.dispose) S.m.geometry.dispose();
        colliders[S.ci] = null;                                // compacted below
        S.m = null;

        var parts = [];
        if (cz0 > sz0 + 0.02) parts.push([sx0, sx1, sz0, cz0]);
        if (cz1 < sz1 - 0.02) parts.push([sx0, sx1, cz1, sz1]);
        if (cx0 > sx0 + 0.02) parts.push([sx0, cx0, cz0, cz1]);
        if (cx1 < sx1 - 0.02) parts.push([cx1, sx1, cz0, cz1]);
        for (var k = 0; k < parts.length; k++) {
          var q = parts[k];
          if (q[1] - q[0] < 0.02 || q[3] - q[2] < 0.02) continue;
          /* Trap #8: do not emit a sliver. A 0.3 m strip left over from a cut
             is a standable surface nobody can reach, and verify-arch counts it
             as a broken promise — the first version of this pass pushed urban
             from 10 to 11 doing exactly that. A gap narrower than the player's
             0.70 m diameter cannot be fallen through, so dropping the sliver
             costs nothing and keeps the ratchet honest. */
          if (Math.min(q[1] - q[0], q[3] - q[2]) < 0.55) continue;
          seg(q[0], q[1], sy0, sy1, q[2], q[3], S.mat, S.opts);
          report.pieces++;
        }
        report.cut++;
      }
    }

    // compact the collider array once, at the end
    if (report.cut) {
      var keep = [];
      for (var n = 0; n < colliders.length; n++) if (colliders[n]) keep.push(colliders[n]);
      colliders.length = 0; grid = null;   // v10: a stale grid indexes a dead map
      for (var n2 = 0; n2 < keep.length; n2++) colliders.push(keep[n2]);
      // indices in `solids` are stale after compaction; nothing reads them again
      // this build, and reset() clears the array.
    }
    return report;
  }

  /* ===== v2.21 - A BUILDING COMES DOWN (Bot Ops, Urban Small) =====
     Rahul: "Buildings and all bhi 3-5 blast lene ke baad gir jana chahiye pura animation ke saath ... place khali phir
     uske upar uth kar bot ko maar sakte h."
     The map is ~75 merged meshes and 3,300 colliders; nothing in it is "a building". structures.js works out which
     colliders are which structure (the server does the same sum on its own build, so the numbers agree), and three
     things here make one removable:
       structTag      at merge time, says which structure each box belongs to, so StaticMerge keeps a structure's
                      vertices together and remembers where they are;
       collapse(id)   takes it out: those vertices are folded to a point (the merged mesh is not rebuilt), its
                      colliders are put out of reach, and the mound it leaves goes in — as colliders you can walk up,
                      0.4 m a step, and as one mesh;
       _altered       the next match on this map rebuilds it, whole. */
  var structs = null, structFx = null, rubbleMats = null, solidAt = null, decos = [];
  function structsInit(mapId) {
    structs = null; structFx = null; solidAt = null;
    if (typeof Structures === 'undefined' || !mapId) return null;
    var maps = (CFG.BOTOPS && CFG.BOTOPS.havoc && CFG.BOTOPS.havoc.structMaps) || [];
    if (maps.indexOf(mapId) < 0) return null;
    try {
      structs = Structures.find(colliders, { bound: (CFG.MAPS[mapId] || {}).bound || 108, parked: (World._parked || []).map(function (v) { return v.box; }) });
    } catch (e) { structs = null; if (typeof console !== 'undefined') console.error('[structures]', e); }
    return structs;
  }
  function structTag(o) {
    if (!structs || !o || !o.position) return -1;
    var p = o.geometry && o.geometry.parameters, h = p ? (p.height || 0) : 0, y = o.position.y;
    if (y + h / 2 <= 0.35) return -1;                                             // the ground it stands on stays
    if (p && Math.max(p.width || 0, p.depth || 0, (p.radiusTop || 0) * 2) > 60) return -1;
    var s = Structures.near(structs, o.position.x, o.position.z, y - h / 2);
    if (s < 0 || y - h / 2 > structs.list[s].top + 3) return -1;
    return s;
  }
  function rubbleMaterials() {
    if (rubbleMats) return rubbleMats;
    var tex = canvasTex(256, function (g, s) {
      noise(g, s, '#8b8881', 0.5, 2600);
      var i, x, y;
      for (i = 0; i < 46; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.04 + Math.random() * 0.13) + ')'; g.fillRect(Math.random() * s, Math.random() * s, 8 + Math.random() * 46, 5 + Math.random() * 30); }
      for (i = 0; i < 20; i++) { g.fillStyle = 'rgba(255,250,240,' + (0.03 + Math.random() * 0.08) + ')'; g.fillRect(Math.random() * s, Math.random() * s, 10 + Math.random() * 50, 6 + Math.random() * 24); }
      g.strokeStyle = 'rgba(18,16,14,0.6)';
      for (i = 0; i < 30; i++) {
        g.lineWidth = 0.8 + Math.random() * 1.8; g.beginPath(); x = Math.random() * s; y = Math.random() * s; g.moveTo(x, y);
        for (var k = 0; k < 4; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; g.lineTo(x, y); }
        g.stroke();
      }
    });
    rubbleMats = { mound: new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }), plain: new THREE.MeshLambertMaterial({ map: tex }) };
    return rubbleMats;
  }
  /* one box into a geometry under construction: turned (ry) and tipped (rx, rz), tinted, textured at 2 m a tile */
  var _rbM = null, _rbE = null, _rbV = null;
  function pushBox(G, cx, cy, cz, w, h, d, ry, rx, rz, r, g, b, noBottom) {
    if (!_rbM) { _rbM = new THREE.Matrix4(); _rbE = new THREE.Euler(0, 0, 0, 'YXZ'); _rbV = new THREE.Vector3(); }
    _rbE.set(rx || 0, ry || 0, rz || 0); _rbM.makeRotationFromEuler(_rbE);
    var half = [w / 2, h / 2, d / 2], uo = (cx * 0.37 + cz * 0.61) % 1, vo = (cx * 0.53 - cz * 0.29) % 1, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (var a = 0; a < 3; a++) for (var sg = -1; sg <= 1; sg += 2) {
      if (noBottom && a === 1 && sg < 0) continue;
      var ua = (a + 1) % 3, va = (a + 2) % 3, base = G.pos.length / 3, p = [0, 0, 0], n = [0, 0, 0];
      n[a] = sg; _rbV.set(n[0], n[1], n[2]).applyMatrix4(_rbM);
      var nx = _rbV.x, ny = _rbV.y, nz = _rbV.z, sh = 0.86 + 0.14 * Math.max(0, ny);
      for (var q = 0; q < 4; q++) {
        p[a] = sg * half[a]; p[ua] = C[q][0] * half[ua]; p[va] = C[q][1] * half[va];
        _rbV.set(p[0], p[1], p[2]).applyMatrix4(_rbM);
        G.pos.push(cx + _rbV.x, cy + _rbV.y, cz + _rbV.z); G.nor.push(nx, ny, nz);
        G.uv.push(p[ua] * 0.5 + uo, p[va] * 0.5 + vo); G.col.push(r * sh, g * sh, b * sh);
      }
      if (sg > 0) G.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else G.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  var RUBBLE_TINT = [[0.86, 0.84, 0.80], [0.76, 0.75, 0.72], [0.69, 0.67, 0.64], [0.90, 0.86, 0.78], [0.78, 0.58, 0.48], [0.64, 0.63, 0.62]];
  function moundMesh(id, boxes) {
    var S = structs.list[id], rn = Structures.rng(id + 3), G = { pos: [], nor: [], uv: [], col: [], idx: [] }, i, t, B = structs.bound, gw = structs.gw;
    for (i = 0; i < boxes.length; i++) {
      var q = boxes[i]; t = RUBBLE_TINT[(i + id) % 4]; var k = 0.9 + rn() * 0.16;
      pushBox(G, (q[0] + q[3]) / 2, (q[1] + q[4]) / 2, (q[2] + q[5]) / 2, q[3] - q[0], q[4] - q[1], q[5] - q[2], 0, 0, 0, t[0] * k, t[1] * k, t[2] * k, true);
    }
    /* v2.25: a structure with nothing on the ground (Urban Small has one: a canopy 5 m up, structure 20) has no cells
       and no heap. It used to get twelve slabs "at" cells[undefined] — a mesh of NaNs, drawn nowhere, and an error from
       three.js the first time the camera looked that way. It gets no mesh. */
    if (!S.cells || !S.cells.length) { if (!boxes.length) return null; }
    /* what lies on it: broken slabs at every angle, and the steel that was inside them. Seen, not stood on. */
    var Lv = Structures.levels(structs, id).d, cells = S.cells || [], nSlab = cells.length ? Math.max(12, Math.min(84, Math.round(cells.length / 3.2))) : 0;
    for (i = 0; i < nSlab; i++) {
      var c = cells[(rn() * cells.length) | 0], a = c % gw, b2 = (c - a) / gw, top = (Lv[c] || 1) * Structures.TIER;
      var w = 0.6 + rn() * 1.5, h = 0.12 + rn() * 0.22, d = 0.5 + rn() * 1.3; t = RUBBLE_TINT[(rn() * RUBBLE_TINT.length) | 0]; var kk = 0.82 + rn() * 0.3;
      pushBox(G, a - B + rn(), top + h * 0.15, b2 - B + rn(), w, h, d, rn() * 6.2832, (rn() - 0.5) * 0.5, (rn() - 0.5) * 0.5, t[0] * kk, t[1] * kk, t[2] * kk);
    }
    var nBar = cells.length ? Math.max(6, Math.min(26, Math.round(cells.length / 14))) : 0;
    for (i = 0; i < nBar; i++) {
      var c2 = cells[(rn() * cells.length) | 0], a2 = c2 % gw, b3 = (c2 - a2) / gw, top2 = (Lv[c2] || 1) * Structures.TIER, len = 0.7 + rn() * 1.1;
      pushBox(G, a2 - B + rn(), top2 + len * 0.3, b3 - B + rn(), 0.05, len, 0.05, rn() * 6.2832, (rn() - 0.5) * 1.5, (rn() - 0.5) * 1.5, 0.23, 0.16, 0.13);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(G.pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(G.nor), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(G.uv), 2));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(G.col), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(G.idx), 1));
    var m = new THREE.Mesh(geo, rubbleMaterials().mound);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  /* Structure `id` is gone. `box` is the server's outline of it: if this build numbered things differently, the
     outline finds the right one. Returns what the effects need to show it going — or null if it is already down. */
  function collapse(id, box) {
    if (!structs || typeof THREE === 'undefined') return null;
    var L = structs.list, S = L[id], i, k;
    if (box && (!S || Math.abs(S.box[0] - box[0]) + Math.abs(S.box[2] - box[2]) + Math.abs(S.box[3] - box[3]) + Math.abs(S.box[5] - box[5]) > 1.2)) {
      var bd = 3; S = null;
      for (i = 0; i < L.length; i++) { var dd = Math.abs(L[i].box[0] - box[0]) + Math.abs(L[i].box[2] - box[2]) + Math.abs(L[i].box[3] - box[3]) + Math.abs(L[i].box[5] - box[5]); if (dd < bd) { bd = dd; S = L[i]; } }
    }
    if (!S || S.down) return null;
    id = S.id; S.down = true; World._altered = true;
    /* its biggest pieces, as they stood (the effects drop them) */
    if (!solidAt) { solidAt = {}; for (i = 0; i < solids.length; i++) solidAt[solids[i].ci] = solids[i]; }
    var pieces = [];
    for (i = 0; i < S.cols.length; i++) {
      var c = colliders[S.cols[i]], so = solidAt[S.cols[i]];
      if (c[4] < -100) continue;
      pieces.push({ x: (c[0] + c[3]) / 2, y: (c[1] + c[4]) / 2, z: (c[2] + c[5]) / 2, w: c[3] - c[0], h: c[4] - c[1], d: c[5] - c[2], mat: (so && so.mat) || M.concrete });
    }
    pieces.sort(function (a, b) { return b.w * b.h * b.d - a.w * a.h * a.d; });
    /* out of the picture */
    var R = structFx && structFx.ranges[id], Lo = structFx && structFx.loose[id];
    if (R) for (i = 0; i < R.length; i++) {
      var pa = R[i].mesh.geometry.attributes.position, arr = pa.array, v1 = (R[i].v0 + R[i].vn) * 3;
      for (k = R[i].v0 * 3; k < v1; k += 3) { arr[k] = S.box[0]; arr[k + 1] = -40; arr[k + 2] = S.box[2]; }
      pa.needsUpdate = true;
    }
    if (Lo) for (i = 0; i < Lo.length; i++) Lo[i].visible = false;
    if (!structFx && scene) scene.children.forEach(function (o) { if (o.isMesh && !o.isInstancedMesh && structTag(o) === id) o.visible = false; });
    /* out of the way */
    var gone = S.cols.concat(S.extra);
    for (i = 0; i < gone.length; i++) { var g = colliders[gone[i]]; g[1] = -1000; g[4] = -999; }
    for (i = minimapShapes.length - 1; i >= 0; i--) { var ms = minimapShapes[i]; if (Structures.at(structs, (ms[0] + ms[2]) / 2, (ms[1] + ms[3]) / 2) === id) minimapShapes.splice(i, 1); }
    /* and what is left */
    var boxes = Structures.rubble(structs, id), mound = null;
    for (i = 0; i < boxes.length; i++) colliders.push([boxes[i][0], boxes[i][1], boxes[i][2], boxes[i][3], boxes[i][4], boxes[i][5], 0]);
    buildGrid();
    try { mound = moundMesh(id, boxes); if (scene && mound) scene.add(mound); } catch (e) { mound = null; if (typeof console !== 'undefined') console.error('[rubble]', e); }
    var top = 0; for (i = 0; i < boxes.length; i++) if (boxes[i][4] > top) top = boxes[i][4];
    return { id: id, box: S.box.slice(), top: S.top, area: S.area, need: S.need, pieces: pieces, mound: mound, moundTop: top,
      center: [(S.box[0] + S.box[3]) / 2, 0, (S.box[2] + S.box[5]) / 2] };
  }
  /* where the pieces thrown out of it land: [x, y, z, size, turn], y on whatever is under them now */
  /* ===== v2.25 - NOTHING IS LEFT HANGING =====
     Rahul, with a screenshot of a flattened district and bits of masonry standing in the sky over it: "jab building
     fall ho raha h toh kuch kuch debris hawa mei reh raha h."
     WHY. A falling building throws pieces up to 55 m, and each was put down on whatever a ray from above found
     there — very often the ROOF of the building next door. When that building fell in its turn, the pieces it had
     been carrying stayed where its roof had been. One building down: nothing wrong. A district down: a sky full of it.
     THE RULE NOW. A piece comes to rest only where nothing can be taken from under it:
       - on the ground (anything up to 0.9 m: a kerb, a slab);
       - or on the rubble of a building that is already down.
     Never on a building that still stands, a vehicle, a container or a canopy. A piece whose landing place is refused
     is pulled in along its line of flight towards the building it came from (whose own rubble always takes it). */
  var REST_TRY = [1, 0.82, 0.64, 0.48, 0.34, 0.2, 0.08];
  function restAt(x, z, from, down) {
    from.set(x, 40, z);
    var hit = rayHit(from, down, 60), y = hit && hit.point ? hit.point.y : 0, own = Structures.at(structs, x, z);
    if (own >= 0) return structs.list[own].down && y <= 3.2 ? y : null;   // rubble, yes; a standing roof (or a crane over the rubble), no
    return y <= 0.9 ? y : null;
  }
  function debrisFor(id, n) {
    if (!structs || !structs.list[id]) return [];
    var D = Structures.debris(structs, id, n), out = [], from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    var b = structs.list[id].box, cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2;
    for (var i = 0; i < D.length; i++) {
      for (var k = 0; k < REST_TRY.length; k++) {
        var x = cx + (D[i][0] - cx) * REST_TRY[k], z = cz + (D[i][1] - cz) * REST_TRY[k], y = restAt(x, z, from, down);
        if (y !== null) { out.push([x, y, z, D[i][2], D[i][3]]); break; }
      }
    }
    return out;
  }

  return {
    /* v9.0: BOUND is now the CURRENT map's half-extent, set by buildMap, not a
       constant. Urban stays 100. Rural is 150 because Hollow Ridge is a 300 m
       map and a validator that assumed 100 would have declared two thirds of
       its loot "out of bounds". Nothing clamps the player against this — it is
       metadata the validators read — but leaving it hardcoded would have meant
       silently failing every new map that is not exactly Urban's size. */
    BOUND: 120,   /* v15.0 (fix 4): urban is 240 m across; buildMap overwrites per map */
    _colliders: function () { return colliders; }, // test-only introspection
    _stairs: function () { return stairs; },       // test-only introspection
    _recordBoxes: function (on) { boxLog = on ? [] : null; return boxLog; },
    _boxes: function () { return boxLog || []; },
    /* opts.urban === false  ->  build shared setup only (materials, sky, fog,
       hemi/ambient/sun) and SKIP groundAndRoads(). groundAndRoads() lays the
       Urban dirt ground with its top face at exactly y=0, plus the asphalt
       avenue cross and eight sidewalk curbs. Rural lays its own grass top at
       y=0, so leaving the Urban layer in produced ~44,000 m2 of exactly
       coplanar surface -> full-screen z-fighting (the "blinking grey/green"),
       a phantom asphalt cross, eight colliding concrete curbs in the forest,
       and an Urban ground collider at y=0 that filled in the river fords. */
    _initPart1: function (sceneRef, opts) {
      var urban = !opts || opts.urban !== false;
      var mapId = (opts && opts.map) || 'urban';   // v12.0: threaded to lighting
      outer = sceneRef;
      solids.length = 0;
      scene = new THREE.Group();
      outer.add(scene);
      makeMaterials(); lighting(urban, mapId);
      if (urban) groundAndRoads();
    },
    _stairwells: function () { return stairwells(); },
    _liftLintels: function () { return liftLintels(); },                       /* v1.0e */
    trainPath: trainPath,                                                        /* v1.0e: rails and train share it */
    mergeGroup: mergeGroup,                                                      /* v1.0v: moving groups become a few draws */
    _lintelStats: function (dbg) { lintelDebug = !!dbg; return { n: lintelsLifted, report: lintelReport }; },
    _internals: function () {
      return { box: box, seg: seg, cyl: cyl, stairFlight: stairFlight, crater: crater, M: M, rnd: rnd, addCollider: addCollider, emissive: emissiveMat, canvasTex: canvasTex, sceneRef: function () { return scene; } };
    },
    colliders: colliders,
    minimapShapes: minimapShapes,
    minimapGround: minimapGround,
    flickers: flickers,
    fits: fits,
    rayHit: rayHit,
    rayDist2: rayDist2,
    losBlocked: losBlocked,
    getSun: function () { return sun; },
    /* v2.0: recentre the shadow frustum on (x, z). Snapped to the texel grid so
       shadow edges do not crawl as the camera moves; a no-op when the snap has
       not changed, so it costs a subtraction per frame. */
    followSun: function (x, z) {
      if (!sun || !sunDir) return;
      var tex = (2 * sunShadowHalf) / (sun.shadow.mapSize.x || 2048);
      var sx = Math.round(x / tex) * tex, sz = Math.round(z / tex) * tex;
      if (sx === _sunLastX && sz === _sunLastZ) return;
      _sunLastX = sx; _sunLastZ = sz;
      sun.target.position.set(sx, 0, sz);
      sun.position.set(sx + sunDir.x * 160, sunDir.y * 160, sz + sunDir.z * 160);
      sun.target.updateMatrixWorld();
    },
    isBuilt: function () { return built; },
    /* The grid is built HERE, once, when the whole map is finished - not
       incrementally in addCollider. A district builder that queries mid-build
       would otherwise see a half-populated grid and get a different answer from
       the linear scan, which is exactly the class of build-order dependence the
       v7.8 PRNG fix existed to remove. Until this runs, grid is null and every
       query falls back to the linear scan, so mid-build queries stay correct. */
    _markBuilt: function () { built = true; buildGrid(); },
    /* v2.21: buildings that come down (see collapse, above) */
    _structsInit: structsInit, _structTag: structTag, _structMerged: function (res) { structFx = res && res.ranges ? { ranges: res.ranges, loose: res.loose || {} } : null; },
    structs: function () { return structs; }, collapse: collapse, debrisFor: debrisFor, rubbleMaterials: rubbleMaterials,
    addDeco: function (o) { if (scene && o) { scene.add(o); decos.push(o); } return o; },
    _decos: function () { return decos; }, _restAt: restAt,   /* v2.25: what has been left lying about (tools and the debris check read it) */
    _altered: false,
    _rebuildGrid: function () { buildGrid(); },
    /* Test-only: drop the grid so the linear fallback can be benchmarked and
       compared against on the SAME built map. Never called by the game. */
    _forceLinear: function () { grid = null; },
    _gridStats: function () {
      if (!grid) return { built: false };
      var used = 0, total = 0, max = 0;
      for (var i = 0; i < grid.length; i++) {
        if (!grid[i]) continue;
        used++; total += grid[i].length;
        if (grid[i].length > max) max = grid[i].length;
      }
      return { built: true, cell: CELL, cells: grid.length, used: used,
               avg: used ? total / used : 0, max: max, colliders: colliders.length };
    },
    builtMap: null,
    /* ===== v12.0 - RELIGHT: THE SENTINEL'S REPAIR ARM =====
       Field screenshots show a state headless builds cannot reproduce: world
       meshes render, minimap renders, background survives — every light gone.
       Lambert geometry under zero lights is pure black; only emissive/basic
       props show. Nothing in the deterministic build paths drops lights (the
       sequence census proves it), so whatever does it is a browser-runtime
       path we have not caught in the act. relight() makes the damage
       repairable in one call: strip every registered light (and any stray
       o.isLight survivors), re-run lighting() for the CURRENT map. Idempotent
       — calling it on a healthy scene yields the same census. The game-loop
       sentinel calls this once per match when it finds a lit world with no
       lights, and REPORTS the census so the next occurrence names its
       trigger instead of just going dark. */
    lightCount: function () { return lights.length; },
    /* v12.0: district builders add their own interior lights (tunnel lamp,
       depot lamp — districts-south.js). They register here so the sentinel's
       registry==census invariant holds and relight() strips them cleanly.
       relight() recreates only lighting()'s core rig + urban interior pair;
       district lamps are geometry-scoped mood, acceptable to lose in a repair
       whose alternative is a black world. */
    registerLight: function (l) { if (l) lights.push(l); return l; },
    relight: function (mapId) {
      if (!scene) return false;
      for (var i = 0; i < lights.length; i++) {
        try { scene.remove(lights[i]); if (lights[i].target) scene.remove(lights[i].target); } catch (e) {}
      }
      lights.length = 0;
      var strays = [];
      scene.traverse(function (o) { if (o.isLight) strays.push(o); });
      strays.forEach(function (o) { try { (o.parent || scene).remove(o); } catch (e) {} });
      flickers.length = 0;   // the two urban interior lights re-register below
      var id = mapId || World.builtMap || 'urban';
      var nBefore = lights.length;
      lighting(id === 'urban' || id === 'urbansmall' || id === 'urbansmall2', id);   /* v2.2; v2.11 */
      /* v2.11: Urban Small 2 is turned a quarter AFTER its first lighting();
         a relight adds Urban's interior pair at the unturned spots, so turn
         those two the same way the map was turned: (x, z) -> (z, -x). */
      if (id === 'urbansmall2') {
        for (var li = nBefore; li < lights.length; li++) {
          var L2 = lights[li];
          if (L2 && L2.isPointLight) { var lx = L2.position.x, lz = L2.position.z; L2.position.x = lz; L2.position.z = -lx; }
        }
      }
      return true;
    },
    reset: function () {
      /* Reseed FIRST, and unconditionally. rnd() is a running PRNG shared by
         every district builder, and it was never reset — so a map's scattered
         props depended on how many rnd() calls the PREVIOUS map made in the
         same process. Editing Urban silently moved Rural's crates. In game it
         only ever mattered on a map switch; in the validators it made every
         gate non-deterministic, which is worse: it means a number that changed
         cannot be trusted to mean anything. */
      seedState = 1337;
      /* v8.1: the collision state is cleared BEFORE the scene guard, not after.
         The guard exists to protect the THREE.js teardown from running without
         a scene — it has no business gating the collider array. With the old
         ordering, calling reset() while `scene` was null returned early and
         left every collider from the previous map in place, so the next
         buildMap APPENDED to them: solid geometry you collide with and cannot
         see. Not reachable from the menu flow today, but it silently corrupted
         verify-collision the first time that gate reset a map twice. */
      colliders.length = 0; grid = null;   // v10: a stale grid indexes a dead map
      structs = null; structFx = null; solidAt = null; World._altered = false;   /* v2.21 */
      decos.length = 0;                                                            /* v2.25: the old map's litter went with its scene */
      stairs.length = 0;
      minimapShapes.length = 0; minimapGround.length = 0;
      if (World._lampSpots) World._lampSpots.length = 0;
      built = false;
      World.builtMap = null;
      lights.length = 0;              // v12.0: the group they lived in is going away
      if (outer) { outer.background = null; outer.fog = null; }   // v12.0: no stale sky on a failed rebuild
      if (!outer || !scene) return;
      outer.remove(scene);
      scene.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
      scene = null;
    },
    build: null // assigned in part 2
  };
})();

/* ---------- PART 2: buildings, vehicles, props ---------- */
World.build = function (sceneRef, opts) {
  if (World.isBuilt()) return;
  var SMALL = !!(opts && opts.small);   /* v2.2: Urban Small — the core and the ring boulevard only */
  World._buildSmall = SMALL;
  World._initPart1(sceneRef, SMALL ? { map: (opts && opts.mapId) || 'urbansmall' } : undefined);   /* v2.11: Urban Small 2 lights as itself */
  /* v2.11: a restyle hook. _initPart1 has just run makeMaterials(), which
     REBUILDS every M entry — a swap made before World.build would be thrown
     away here (verify-v211 caught exactly that). Swapping now, before any
     builder reads M, is the only place it sticks. */
  if (opts && typeof opts.afterInit === 'function') opts.afterInit();
  var H = World._internals();
  var emissiveMat = H.emissive;   // unlit-but-mergeable material factory, for districts
  var seg = H.seg, box = H.box, cyl = H.cyl, stairFlight = H.stairFlight, crater = H.crater, M = H.M, rnd = H.rnd, addCollider = H.addCollider;
  var canvasTex = H.canvasTex;   // district sign faces are drawn, not loaded

  // Wall with openings: fixed-plane facade, greedy row-merged into few boxes.
  // plane 'z': wall at z in [c0,c1], runs along x (u=x). plane 'x': fixed x, runs along z.
  function facade(plane, c0, c1, u0, u1, v0, v1, mat, openings) {
    openings = openings || [];
    var us = [u0, u1], vs = [v0, v1];
    openings.forEach(function (o) { us.push(o.u0, o.u1); vs.push(o.v0, o.v1); });
    function prep(arr, lo, hi) {
      arr = arr.map(function (v) { return Math.min(hi, Math.max(lo, v)); });
      arr.sort(function (a, b) { return a - b; });
      var out = [];
      arr.forEach(function (v) { if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v); });
      return out;
    }
    us = prep(us, u0, u1); vs = prep(vs, v0, v1);
    function open(uc, vc) {
      for (var i = 0; i < openings.length; i++) {
        var o = openings[i];
        if (uc > o.u0 && uc < o.u1 && vc > o.v0 && vc < o.v1) return true;
      }
      return false;
    }
    for (var vi = 0; vi < vs.length - 1; vi++) {
      var va = vs[vi], vb = vs[vi + 1], vc = (va + vb) / 2;
      var runStart = null;
      for (var ui = 0; ui <= us.length - 1; ui++) {
        var solid = ui < us.length - 1 && !open((us[ui] + us[ui + 1]) / 2, vc);
        if (solid && runStart === null) runStart = us[ui];
        if (!solid && runStart !== null) {
          var ue = us[ui];
          if (plane === 'z') seg(runStart, ue, va, vb, c0, c1, mat);
          else seg(c0, c1, va, vb, runStart, ue, mat);
          runStart = null;
        }
      }
    }
  }
  function win(u, v0, w, h) { return { u0: u, u1: u + w, v0: v0, v1: v0 + h }; }

  /* ===== WAREHOUSE  x[-46,-18] z[-37,-19] h9 ===== */
  (function () {
    var X0 = -46, X1 = -18, Z0 = -37, Z1 = -19, T = 0.35, TOP = 8.8;
    facade('x', X1 - T, X1, Z0, Z1, 0, TOP, M.metal, [ // east (front) wall
      { u0: -31, u1: -25, v0: 0, v1: 4.4 }, win(-34, 6, 1.6, 1.4), win(-23.6, 6, 1.6, 1.4)
    ]);
    facade('x', X0, X0 + T, Z0, Z1, 0, TOP, M.metal, [{ u0: -28.7, u1: -27.5, v0: 0, v1: 2.3 }]);
    facade('z', Z0, Z0 + T, X0, X1, 0, TOP, M.metal, [win(-42, 5.5, 2, 1.7), win(-33, 5.5, 2, 1.7), win(-24, 5.5, 2, 1.7)]);
    facade('z', Z1 - T, Z1, X0, X1, 0, TOP, M.metal, [win(-42, 5.5, 2, 1.7), win(-33, 5.5, 2, 1.7), win(-24, 5.5, 2, 1.7)]);
    seg(X0, X1, TOP, TOP + 0.35, Z0, Z1, M.roof);
    // catwalk along west wall + rail + access stair
    seg(-45.6, -42.65, 3.8, 4.05, -36.4, -19.6, M.metal);
    seg(-42.73, -42.65, 4.05, 5.1, -36.4, -19.6, M.trim);
    stairFlight(-38.55, 0, -35.95, -1, 0, 13, 0.293, 0.335, 1.2, M.concrete);
    // shelving rows: low base (shoot-over cover) + top board on posts
    [-34, -30, -26].forEach(function (z) {
      seg(-41, -33, 0, 1.15, z - 0.5, z + 0.5, M.wood);
      seg(-41, -33, 2.0, 2.15, z - 0.5, z + 0.5, M.wood);
      seg(-41, -40.85, 1.15, 2.0, z - 0.5, z + 0.5, M.trim);
      seg(-33.15, -33, 1.15, 2.0, z - 0.5, z + 0.5, M.trim);
    });
    // dark office room in NE interior corner (climbable roof)
    facade('x', -22.6, -22.35, -22.9, Z1 + T, 0, 3, M.plaster, [{ u0: -21.8, u1: -20.6, v0: 0, v1: 2.2 }]);
    facade('z', -22.9, -22.65, -22.6, X1 - T, 0, 3, M.plaster, []);
    seg(-22.6, X1 - T, 3, 3.2, -22.9, Z1 + T, M.concrete);
    seg(-21.9, -19.2, 0.72, 0.78, -22.4, -21.6, M.wood); // desk top
    seg(-21.9, -19.2, 0, 0.72, -22.35, -21.65, M.trim);
  })();

  /* ===== APARTMENT  x[24,40] z[-37,-23]  3 floors + roof ===== */
  (function () {
    var X0 = 24, X1 = 40, Z0 = -37, Z1 = -23, T = 0.3;
    var floorTops = [0, 3.65, 7.05, 10.5];
    var f, base;
    for (f = 0; f < 3; f++) {
      base = f * 3.4; var top = (f < 2) ? (f + 1) * 3.4 : 10.2;
      var north = [win(26, base + 1.1, 1.4, 1.2), win(31, base + 1.1, 1.4, 1.2), win(36, base + 1.1, 1.4, 1.2)];
      if (f === 0) north.push({ u0: 28.6, u1: 29.9, v0: 0, v1: 2.3 });
      facade('z', Z1 - T, Z1, X0, X1, base, top, M.brick, north);
      var west = [win(-34.5, base + 1.1, 1.4, 1.2), win(-27, base + 1.1, 1.4, 1.2)];
      if (f === 0) west.push({ u0: -31, u1: -29.7, v0: 0, v1: 2.3 });
      facade('x', X0, X0 + T, Z0, Z1, base, top, M.brick, west);
      facade('z', Z0, Z0 + T, X0, X1, base, top, M.brick, [win(26, base + 1.1, 1.4, 1.2), win(33, base + 1.1, 1.4, 1.2)]);
      var east = (f === 0) ? [] : [win(-34, base + 1.1, 1.4, 1.2), win(-26.5, base + 1.1, 1.4, 1.2)];
      facade('x', X1 - T, X1, Z0, Z1, base, top, M.brick, east);
      // interior walls (broken doorways: full-height gaps)
      facade('z', -29.15, -28.85, X0 + T, 33, base, top, M.plaster, [{ u0: 30.9, u1: 32.1, v0: base, v1: top }]);
      facade('x', 32.85, 33.15, Z0 + T, -29.15, base, top, M.plaster, [{ u0: -33, u1: -31.8, v0: base, v1: top }]);
    }
    /* v9.6: the shaft hole is DEEPER — x[24.3,29.6] z[-36.7,-31.5].
       It was 3.2 m of z, which is not enough room for a flight plus somewhere
       to stand before it: a 12-step run at the 0.36 m depth this map uses is
       4.3 m on its own. That is the geometric reason the old stairs had to be
       squeezed against a wall. Two extra metres of hole buys a real approach. */
    for (f = 1; f <= 2; f++) {
      var y0 = f * 3.4, y1 = f * 3.4 + 0.25;
      seg(24.3, 29.6, y0, y1, -31.5, -23.3, M.concrete);   // west bay, hole to -31.5
      seg(29.6, 39.7, y0, y1, -36.7, -23.3, M.concrete);   // east bay, full depth
    }
    seg(24, 29.6, 10.2, 10.5, -31.5, -23, M.roof);
    seg(29.6, 40, 10.2, 10.5, -37, -23, M.roof);
    seg(24, 24.3, 10.2, 10.5, -37, -31.5, M.roof);
    // roof parapet — the sniper nest
    seg(X0, X1, 10.5, 11.55, -23.25, -23, M.brick);
    seg(X0, X1, 10.5, 11.55, -37, -36.75, M.brick);
    seg(24, 24.25, 10.5, 11.55, Z0, Z1, M.brick);
    seg(39.75, 40, 10.5, 11.55, Z0, Z1, M.brick);
    /* ===== v9.6 — THE STAIRCASE THAT FACED A WALL =====

       Rahul: "the stairs are completely not usable and user cant go to the top
       floors", with DevHUD coordinates that land on this building.

       verify-climb has been naming this since v8.x — flights #1, #3 and #5 are
       three of Urban's twenty unclimbable flights, and all three were blocked
       by the SAME collider: [24.0 .. 24.3] in x. That is this building's own
       WEST WALL.

       The old flights started at x 24.55 and climbed EAST. The wall's inner
       face is at x 24.3 and a player's radius is 0.35 m, so the nearest a body
       can stand is x 24.65 — already past the first tread. There was nowhere to
       begin the climb from that was not inside the wall. The staircase faced
       the wrong way, on all three floors, for every version this map has had.

       Two more faults in the same shaft, both found by reading it after the
       first: the "landing" was a solid block from -0.9 to +1.82 filling the
       shaft's east half, so the only approach was from the south, PERPENDICULAR
       to the flights; and the roof bulkhead was a closed ring, so even a player
       who reached the top had no way out onto the deck.

       REBUILT AS A PROPER SWITCHBACK ALONG Z, which is the axis the approach
       corridor actually runs on:
         lane A at x 25.4 climbs north, lane B at x 27.6 climbs back south,
         a real landing joins them at the north end, and an arrival landing at
         the south end meets the floor slab.
       Lane A clears the west wall by 0.5 m — the standing room that never
       existed. Rises are unchanged at rise/12, so the geometry the gate already
       accepts elsewhere is untouched.

       Shaft hole is x[24.3,29.6] z[-36.7,-33.5]; both lanes and both landings
       sit inside it. */
    /* Bulkhead with a DOORWAY on the south face. It used to be a closed ring,
       so a player who somehow reached the top emerged into a sealed box. */
    seg(24.3, 26.0, 10.2, 11.9, -31.5, -31.25, M.brick);
    seg(28.4, 29.85, 10.2, 11.9, -31.5, -31.25, M.brick);
    /* THE EAST BULKHEAD IS SPLIT — this wall sealed the roof.
       The stair arrives on a landing at the NORTH end of the shaft (z -36.65 to
       -35.3) and the roof deck it needs is immediately east at x 29.6. This
       wall ran the full depth of the shaft and stood between the two, so a
       player climbed three storeys and then had nowhere to go: the only opening
       was in the south bulkhead, reachable only by crossing the stair hole.
       Reported as "a wall on top of the roof fully blocking access", which is
       exactly what it was.
       The gap is aligned with the landing, so you step out where you arrive. */
    seg(29.6, 29.85, 10.2, 11.9, -35.3, -31.5, M.brick);
    seg(24.25, 24.5, 10.2, 11.9, -36.7, -31.5, M.brick);

    /* ONE STRAIGHT FLIGHT PER FLOOR, ALL CLIMBING NORTH.
       The switchback attempt that replaced the original failed for the mirror
       image of the original's own fault: its second lane started hard against
       the NORTH wall, and verify-climb needs about 1.4 m of standing room
       behind a flight's first tread to put a body there. A 3.2 m shaft cannot
       give two flights that room, whichever way they face.

       Straight flights solve it because the approach is the floor slab itself —
       1.6 m of it, on every level. Circulation between floors runs through the
       east bay, which is what the deeper hole leaves solid.

       10 steps, not 12: 3.6 m of run fits the 5.2 m shaft with the approach
       still intact, and the rise stays at 0.365 or below against the 0.42 auto-
       step limit. Run is 0.36 throughout — above the 0.35 player radius, which
       is the number this project paid for in v8.13.

       Flights on successive floors stack in the same x/z lane; they clear each
       other by a full storey, so headroom is never marginal. */
    for (f = 0; f < 3; f++) {
      var bY = floorTops[f], rise = floorTops[f + 1] - bY, sh = rise / 10;
      var top = floorTops[f + 1];
      stairFlight(26.9, bY, -31.7, 0, -1, 10, sh, 0.36, 1.2, M.concrete);
      // arrival deck at the north wall, reaching east to meet the solid bay
      /* TWO pieces, not one, and this is not cosmetic.
         verify-stairs-quality skips any deck whose centre sits inside the
         flight's OWN landing footprint — otherwise every staircase would count
         itself as its own arrival. A single landing centred on the flight is
         exactly that, so the gate looked past it and found the floor slab 1.4 m
         away, which is further than a body can step.
         Splitting it puts a genuine deck 0.5 m from the top tread, outside the
         own-landing box, while the western half still carries the flight. */
      /* The landing STOPS where the treads stop (z -35.3). Running it to -34.6
         put a 0.25 m slab directly over the last two treads — 3 headroom
         failures, the same defect the Metro fire escapes had in v9.2. A landing
         may sit beside a flight or beyond it, never above it. */
      seg(24.8, 28.0, top - 0.25, top, -36.65, -35.3, M.concrete);
      seg(28.0, 29.6, top - 0.25, top, -36.65, -35.3, M.concrete);
    }
    box(36.5, 0.45, -33.5, 0.9, 0.9, 0.9, M.wood); // crate in the dark room
  })();

  /* ===== OFFICE  x[-37,-23] z[21,31]  2 floors ===== */
  (function () {
    var X0 = -37, X1 = -23, Z0 = 21, Z1 = 31, T = 0.3;
    var f;
    for (f = 0; f < 2; f++) {
      var base = f * 3.2, top = (f + 1) * 3.2;
      var north = [win(-35.4, base + 1.05, 1.4, 1.2), win(-29.3, base + 1.05, 1.4, 1.2), win(-26, base + 1.05, 1.4, 1.2)];
      if (f === 0) north.push({ u0: -33, u1: -31.7, v0: 0, v1: 2.3 });
      facade('z', Z0, Z0 + T, X0, X1, base, top, M.plaster, north);
      var south = (f === 0) ? [{ u0: -27, u1: -25.7, v0: 0, v1: 2.3 }] : [win(-33, base + 1.05, 1.4, 1.2)];
      facade('z', Z1 - T, Z1, X0, X1, base, top, M.plaster, south);
      facade('x', X1 - T, X1, Z0, Z1, base, top, M.plaster, [win(23, base + 1.05, 1.4, 1.2), win(27.6, base + 1.05, 1.4, 1.2)]);
      facade('x', X0, X0 + T, Z0, Z1, base, top, M.plaster, []);
    }
    // slab with stair hole (flight lane x[-36.55,-35.35] rising toward -z)
    seg(-35.2, X1 - T, 3.2, 3.45, Z0 + T, Z1 - T, M.concrete);
    seg(X0 + T, -35.2, 3.2, 3.45, Z0 + T, 25.3, M.concrete);
    seg(X0 + T, -35.2, 3.2, 3.45, 28.3, Z1 - T, M.concrete);
    seg(X0, X1, 6.4, 6.7, Z0, Z1, M.roof);
    seg(X0, X1, 6.7, 7.55, Z0, Z0 + 0.25, M.plaster);
    seg(X0, X1, 6.7, 7.55, Z1 - 0.25, Z1, M.plaster);
    stairFlight(-35.95, 0, 29.4, 0, -1, 11, 0.291, 0.34, 1.2, M.concrete);
    // furniture: desks + reception counter (crouch cover)
    [[-30, 27.5], [-26.5, 23.5], [-33.5, 23.5]].forEach(function (p) {
      seg(p[0] - 0.75, p[0] + 0.75, 0.72, 0.78, p[1] - 0.4, p[1] + 0.4, M.wood);
      seg(p[0] - 0.7, p[0] + 0.7, 0, 0.72, p[1] - 0.35, p[1] + 0.35, M.trim);
    });
    seg(-26.5, -23.6, 0, 1.05, 25.6, 26.4, M.wood);
    seg(-34.5, -33.5, 3.45, 4.9, 29.4, 30.4, M.trim); // filing cabinet upstairs
    seg(-27, -25.4, 3.45, 4.2, 22, 23.2, M.wood);     // upstairs table
  })();

  /* ===== GARAGE  x[-16.5,-7.5] z[34,42] ===== */
  (function () {
    var X0 = -16.5, X1 = -7.5, Z0 = 34, Z1 = 42, T = 0.3, TOP = 4;
    facade('z', Z0, Z0 + T, X0, X1, 0, TOP, M.metal, [{ u0: -15.3, u1: -8.7, v0: 0, v1: 3.1 }]);
    facade('z', Z1 - T, Z1, X0, X1, 0, TOP, M.metal, []);
    facade('x', X0, X0 + T, Z0, Z1, 0, TOP, M.metal, []);
    facade('x', X1 - T, X1, Z0, Z1, 0, TOP, M.metal, [{ u0: 39.4, u1: 40.6, v0: 0, v1: 2.2 }]);
    seg(X0, X1, TOP, TOP + 0.3, Z0, Z1, M.roof);
    seg(-15.8, -11, 0, 0.95, 41, 41.7, M.wood); // workbench
  })();

  /* ===== WATCHTOWER (SE) ===== */
  (function () {
    [[38.5, 40.2], [41.5, 40.2], [38.5, 42.9], [41.5, 42.9]].forEach(function (p) {
      seg(p[0] - 0.15, p[0] + 0.15, 0, 5.6, p[1] - 0.15, p[1] + 0.15, M.rust);
    });
    seg(38.1, 41.9, 5.6, 5.9, 39.5, 43.3, M.metal);
    seg(38.1, 41.9, 5.9, 6.95, 43.22, 43.3, M.trim);
    seg(38.1, 38.18, 5.9, 6.95, 39.5, 43.3, M.trim);
    seg(41.82, 41.9, 5.9, 6.95, 39.5, 43.3, M.trim);
    seg(38.1, 39.3, 5.9, 6.95, 39.5, 39.58, M.trim);
    seg(40.7, 41.9, 5.9, 6.95, 39.5, 39.58, M.trim);
    stairFlight(40, 0, 33.1, 0, 1, 20, 0.286, 0.315, 1.3, M.metal);
  })();

  /* ===== SHIPPING CONTAINERS (SE yard) ===== */
  function container(cx, cz, rot90, mat, open) {
    var L = 6.1, W = 2.44, HT = 2.6;
    var w = rot90 ? W : L, d = rot90 ? L : W;
    if (!open) { box(cx, HT / 2, cz, w, HT, d, mat); return; }
    // open container: floor, roof, two long walls, one end cap — enterable
    seg(cx - w / 2, cx + w / 2, 0, 0.12, cz - d / 2, cz + d / 2, mat);
    seg(cx - w / 2, cx + w / 2, HT - 0.12, HT, cz - d / 2, cz + d / 2, mat);
    if (rot90) {
      seg(cx - w / 2, cx - w / 2 + 0.1, 0, HT, cz - d / 2, cz + d / 2, mat);
      seg(cx + w / 2 - 0.1, cx + w / 2, 0, HT, cz - d / 2, cz + d / 2, mat);
      seg(cx - w / 2, cx + w / 2, 0, HT, cz + d / 2 - 0.1, cz + d / 2, mat);
    } else {
      seg(cx - w / 2, cx + w / 2, 0, HT, cz - d / 2, cz - d / 2 + 0.1, mat);
      seg(cx - w / 2, cx + w / 2, 0, HT, cz + d / 2 - 0.1, cz + d / 2, mat);
      seg(cx + w / 2 - 0.1, cx + w / 2, 0, HT, cz - d / 2, cz + d / 2, mat);
    }
  }
  container(27, 21, false, M.contBlue, false);
  box(27, 3.9, 21, 6.1, 2.6, 2.44, M.rust); // stacked on top
  container(27, 25.2, false, M.contGreen, true); // open — hide inside
  container(34.5, 23.5, true, M.contRed, false);
  container(40, 28.5, false, M.contBlue, false);
  container(30, 31, false, M.contGray, false);

  /* ===== VEHICLES =====
     v2.19 (Rahul: "the vehicles which are currently been there needs to be
     made real like the urban big vehicles ... on all bus stand, roads and
     everywhere"). Every builder below still lays down the SAME boxes — they
     are the vehicle's colliders, and the server builds this map from this
     file too — but when the page can draw models (PROPS) the boxes are ghosts
     and the vehicle you see is Vehicles.prop: the driving sedan and bus, and
     a van, a lorry and a police 4x4 made the same way. Without models (the
     server, a headless gate) the boxes are drawn as they always were.
     A model's nose is -z; each builder says which way its boxes faced. */
  var PROPS = false;
  try { PROPS = typeof Vehicles !== 'undefined' && !!Vehicles.propsBegin && Vehicles.propsBegin() === true; } catch (e) { PROPS = false; }
  World._props = PROPS;
  var GH = PROPS ? { ghost: true } : undefined;
  /* ===== v2.20 - EVERY PARKED VEHICLE IS ON A LIST =====
     World._parked: one entry a parked vehicle, in the order they are built —
     so entry 17 is the same bus on the server and on every client. In a Bot
     Ops match these can be set on fire and blown up (server/lib/havoc.js);
     the server needs to know where each one is, and a client which of its
     models to burn. `box` is the hull as the map collides with it. */
  World._parked = [];
  function park(kind, color, x, z, rotY, c0, sx, sy, sz) {
    var b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], cs = World.colliders, i;
    for (i = c0; i < cs.length; i++) { var c = cs[i]; if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[2] < b[2]) b[2] = c[2]; if (c[3] > b[3]) b[3] = c[3]; if (c[4] > b[4]) b[4] = c[4]; if (c[5] > b[5]) b[5] = c[5]; }
    if (b[0] > b[3]) b = [x - 2, 0, z - 2, x + 2, 1.6, z + 2];
    World._parked.push({ kind: kind, color: color, x: x, z: z, ry: rotY, box: b });
    if (PROPS) Vehicles.prop(kind, color, x, z, rotY, sx, sy, sz);
  }
  World._park = park;                    // the outer districts park cars of their own
  function ghosted(o) { if (!PROPS) return o; var g = { ghost: true }; if (o) for (var k in o) g[k] = o[k]; return g; }
  /* which of a short list a vehicle at (x, z) wears: the same on every screen, different down a row */
  function pick(list, x, z) { var h = Math.abs(Math.round(x * 7.3 + z * 13.7)); return list[h % list.length]; }
  var VAN_PAINT = [0xe4e2dc, 0xb8b0a0, 0x9a2a26, 0x2f5a7a, 0xd3a52a], TRUCK_PAINT = [0xd6d9dc, 0x24517c, 0x8f2b24, 0x2d6a41, 0xc97c1c],
      BUS_PAINT = [0x2e5f8a, 0xa8322a, 0x2c7448, 0xcf9a22];
  function vpart(cx, cz, r, dx, dz, cy, w, h, d, mat, opts) {
    var px = r ? -dz : dx, pz = r ? dx : dz;
    var W = r ? d : w, D = r ? w : d;
    return box(cx + px, cy, cz + pz, W, h, D, mat, ghosted(opts));
  }
  function wheels(cx, cz, r, halfL, halfW, rad) {
    if (PROPS) return;
    [[-halfL, -halfW], [halfL, -halfW], [-halfL, halfW], [halfL, halfW]].forEach(function (o) {
      var px = r ? -o[1] : o[0], pz = r ? o[0] : o[1];
      var m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.28, 10), M.tire);
      m.rotation.x = Math.PI / 2; m.rotation.z = r ? 0 : Math.PI / 2;
      if (r) m.rotation.x = 0, m.rotation.z = Math.PI / 2, m.rotation.y = Math.PI / 2;
      m.position.set(cx + px, rad, cz + pz);
      m.castShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
      H.sceneRef().add(m);
    });
  }
  /* `pi` is an index into the shared M.carPaint palette, not a raw hex. Each
     colour is now one material shared by every car that wears it, so all the
     bodies of a colour batch into a single draw call. */
  function sedan(cx, cz, r, pi, wreck) {
    var paint = M.carPaint[pi % M.carPaint.length], c0 = World.colliders.length;
    vpart(cx, cz, r, 0, 0, 0.67, 4.2, 0.7, 1.9, paint);
    vpart(cx, cz, r, -0.2, 0, 1.3, 2.2, wreck ? 0.3 : 0.56, 1.7, wreck ? paint : M.carGlass);
    wheels(cx, cz, r, 1.4, 0.85, 0.33);
    /* the boxes' bonnet is toward +x (or +z when turned); a burnt-out one is the same car, black */
    /* (the colour is read defensively: the map gates build this file against a cut-down THREE whose materials carry no colour) */
    park('car', wreck ? 0x231f1c : (paint && paint.color && paint.color.getHex ? paint.color.getHex() : 0x6a7078), cx, cz, r ? Math.PI : -Math.PI / 2, c0, 1, wreck ? 0.9 : 0.97, 0.925);
  }
  /* Single definition. districts-outer.js carried a byte-identical copy that
     minted its own six materials; it now calls this one through T.bus. */
  function bus(cx, cz, r) {
    var scene = H.sceneRef();
    var VGLASS = M.vGlass, VWHEEL = M.tire, VLF = M.headlight,
        VLR = M.taillight, VBUS = M.busBody, VROOF = M.busRoof;
    var RY = r, CC = Math.cos(RY), SS = Math.sin(RY);
    function OFF(dx, dz) { return [cx + dx * CC - dz * SS, cz + dx * SS + dz * CC]; }
    var c0b = World.colliders.length;
    if (PROPS) {
      /* the hull is the only one of these boxes that ever collided; its lamps were toward +z */
      box(cx, 1.15, cz, 2.45, 1.2, 8.9, VBUS, { rotY: RY, ghost: true });
      park('bus', pick(BUS_PAINT, cx, cz), cx, cz, (RY || 0) + Math.PI, c0b, 0.93, 0.82, 0.848);
      return;
    }
    /* v1.0d (Rahul, screenshot at the Bus Terminal): the roof slab sat at
       2.63-2.73 over a window band that ended at 1.99 — a 64 cm gap of sky
       between the glass and the roof, so every bus looked like three parts
       stacked by a child. Body 0.55-1.75, glass 1.75-2.35, roof 2.35-2.47:
       every band rests on the one below and the roof is a hair narrower than
       the body, as on a real coach. */
    box(cx, 1.15, cz, 2.45, 1.2, 8.9, VBUS, { rotY: RY });
    box(cx, 2.05, cz, 2.42, 0.6, 7.6, VGLASS, { rotY: RY, collide: false });
    box(cx, 2.41, cz, 2.36, 0.12, 8.8, VROOF, { rotY: RY, collide: false });
    var fc = OFF(0, 4.125), bc = OFF(0, -4.125);                 // body-colour end caps beside the glass band
    box(fc[0], 2.05, fc[1], 2.44, 0.6, 0.65, VBUS, { rotY: RY, collide: false });
    box(bc[0], 2.05, bc[1], 2.44, 0.6, 0.65, VBUS, { rotY: RY, collide: false });
    var LAT = 1.05, LZF = 3.1;
    [[LAT, LZF], [-LAT, LZF], [LAT, -LZF], [-LAT, -LZF]].forEach(function (wf) {
      var wp = OFF(wf[0], wf[1]);
      var wm = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 10), VWHEEL);
      wm.position.set(wp[0], 0.31, wp[1]);
      wm.rotation.set(0, RY, Math.PI / 2);
      wm.matrixAutoUpdate = false; wm.updateMatrix();
      scene.add(wm);
    });
    [OFF(LAT, 0), OFF(-LAT, 0)].forEach(function (wp) {
      var wm = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 10), VWHEEL);
      wm.position.set(wp[0], 0.31, wp[1]);
      wm.rotation.set(0, RY, Math.PI / 2);
      wm.matrixAutoUpdate = false; wm.updateMatrix();
      scene.add(wm);
    });
    /* v2.1: 4.5 -> 4.47 — the lamps sat 2 cm off the body's end and verify-props read every bus as floating */
    var lf = OFF(0, 4.47); box(lf[0], 0.9, lf[1], 2.1, 0.16, 0.06, VLF, { rotY: RY, collide: false });
    var lr = OFF(0, -4.47); box(lr[0], 0.9, lr[1], 2.1, 0.14, 0.06, VLR, { rotY: RY, collide: false });
    park('bus', pick(BUS_PAINT, cx, cz), cx, cz, (RY || 0) + Math.PI, c0b, 0.93, 0.82, 0.848);
  }
  function truck(cx, cz, r) {
    var c0 = World.colliders.length;
    vpart(cx, cz, r, -2.6, 0, 1.35, 2.2, 2.3, 2.4, M.cargoWood);
    vpart(cx, cz, r, 1.1, 0, 1.75, 4.6, 2.9, 2.5, M.contGray);
    wheels(cx, cz, r, 2.6, 1.05, 0.44);
    park('truck', pick(TRUCK_PAINT, cx, cz), cx, cz, r ? 0 : Math.PI / 2, c0);                       // cab toward -x (-z when turned)
  }
  function van(cx, cz, r) {
    var paint = M.vanBody, c0 = World.colliders.length;
    vpart(cx, cz, r, 0.35, 0, 1.35, 4.0, 2.1, 2.2, paint);
    vpart(cx, cz, r, -2.15, 0, 0.95, 1.0, 1.3, 2.1, paint);
    wheels(cx, cz, r, 1.7, 0.95, 0.36);
    park('van', pick(VAN_PAINT, cx, cz), cx, cz, r ? 0 : Math.PI / 2, c0);                           // bonnet toward -x
  }
  function jeep(cx, cz, r) {
    var paint = M.jeepBody, c0 = World.colliders.length;
    vpart(cx, cz, r, 0, 0, 0.8, 3.9, 0.9, 1.85, paint);
    vpart(cx, cz, r, -0.3, 0, 1.62, 1.8, 0.68, 1.75, M.carGlass);
    vpart(cx, cz, r, 2.05, 0, 0.75, 0.25, 0.9, 1.7, M.trim);
    vpart(cx, cz, r, -0.3, -0.35, 2.06, 0.5, 0.2, 0.35, M.redGlow, { collide: false });
    vpart(cx, cz, r, -0.3, 0.35, 2.06, 0.5, 0.2, 0.35, M.blueGlow, { collide: false });
    wheels(cx, cz, r, 1.35, 0.85, 0.38);
    park('police', 0x1c2b40, cx, cz, r ? Math.PI : -Math.PI / 2, c0);                                // grille toward +x
  }
  bus(16, 3, false);
  truck(-9.6, -26, true);
  van(22, -20, true);
  jeep(-24, 12, false);
  sedan(3, 26, true, 0, false);
  sedan(30, 3, false, 1, false);
  sedan(-34, -3, false, 2, false);
  sedan(-20, 18, false, 3, false);
  sedan(-14.5, 38.5, true, 4, false); // inside garage
  // wrecked sedan at the crossroads (visual tilt, fat AABB collider)
  (function () {
    /* Was a THREE.Group. Group children are not scene children, so StaticMerge
       never saw either box and both shipped as their own draw call. Rotated
       offsets are computed here instead, and box() handles rotY natively —
       which also keeps this code working under the lightweight THREE stub the
       map validator uses, where Object3D.matrix does not exist.
       M.dark instead of a bespoke near-black: joins the existing dark batch.
       Collider is the original fat AABB, unchanged. */
    var RY = 0.55, CX = 2, CZ = -15;
    var c = Math.cos(RY), s2 = Math.sin(RY);
    box(CX, 0.6, CZ, 4.2, 0.7, 1.9, M.dark, { rotY: RY, collide: false });
    box(CX - 0.2 * c, 1.1, CZ - 0.2 * s2, 2.1, 0.34, 1.7, M.dark, { rotY: RY, collide: false });
    addCollider(CX - 2.1, 0, CZ - 2.1, CX + 2.1, 1.35, CZ + 2.1);
  })();

  /* ===== COVER PROPS ===== */
  function sandbags(x0, x1, z0, z1) {
    seg(x0, x1, 0, 0.85, z0, z1, M.dirt);
    var alongX = (x1 - x0) > (z1 - z0);
    var n = Math.floor((alongX ? x1 - x0 : z1 - z0) / 0.5);
    for (var i = 0; i < n; i++) {
      var t = (i + 0.5) / n;
      var bx = alongX ? x0 + (x1 - x0) * t : (x0 + x1) / 2;
      var bz = alongX ? (z0 + z1) / 2 : z0 + (z1 - z0) * t;
      box(bx, 0.92, bz, alongX ? 0.48 : (x1 - x0), 0.16, alongX ? (z1 - z0) : 0.48, M.dirt, { collide: false });
    }
  }
  sandbags(7.5, 11.5, -9.1, -8.5);
  sandbags(7.5, 8.1, -12.5, -9.1);
  sandbags(-16.6, -13.2, -23.9, -23.3);
  sandbags(36.2, 36.8, 40, 42.6);
  function barrel(x, z, rusty) { cyl(x, 0.48, z, 0.34, 0.96, rusty ? M.rust : M.metal); }
  barrel(-38.8, -24.3, true); barrel(-38.1, -25.2, false); barrel(-38.6, -23.4, true);
  barrel(-13.2, 36.2, false); barrel(-8.9, 40.8, true);
  barrel(22.6, -33, true); barrel(23.2, -32.4, false);
  barrel(36.8, 25.6, true); barrel(10, -10.6, false);
  function crates(x, z) {
    box(x, 0.45, z, 0.9, 0.9, 0.9, M.wood);
    box(x + 0.15, 1.25, z - 0.1, 0.7, 0.7, 0.7, M.wood);
  }
  crates(-24, -34); crates(28, 18.6); crates(-43, -8);
  function brokenWall(x, z, alongX) {
    if (alongX) {
      seg(x - 2.2, x - 0.4, 0, 1.35, z - 0.15, z + 0.15, M.brick);
      seg(x + 0.5, x + 2.1, 0, 0.9, z - 0.15, z + 0.15, M.brick);
    } else {
      seg(x - 0.15, x + 0.15, 0, 1.35, z - 2.2, z - 0.4, M.brick);
      seg(x - 0.15, x + 0.15, 0, 0.9, z + 0.5, z + 2.1, M.brick);
    }
  }
  brokenWall(-14, -42, true); brokenWall(14, 36, false); brokenWall(-42, 36, true); brokenWall(44, -18, false);

  crater(-1.5, -21); crater(-18, 2);

  /* ===== STREETLIGHTS ===== */
  function lamp(x, z, armToward) {
    cyl(x, 2.5, z, 0.09, 5, M.trim);
    var ax = armToward === 'w' ? -0.7 : armToward === 'e' ? 0.7 : 0;
    var az = armToward === 'n' ? -0.7 : armToward === 's' ? 0.7 : 0;
    box(x + ax, 4.9, z + az, ax ? 1.5 : 0.16, 0.12, az ? 1.5 : 0.16, M.trim, { collide: false });
    box(x + ax * 2, 4.8, z + az * 2, 0.45, 0.15, 0.45, M.amberGlow, { collide: false });
    (World._lampSpots = World._lampSpots || []).push([x + ax * 2, 4.8, z + az * 2]);
  }
  lamp(8.5, -18, 'w'); lamp(-8.5, 14, 'e'); lamp(8.5, 30, 'w');
  lamp(-8.5, -34, 'e'); lamp(24, 8.5, 'n'); lamp(-24, -8.5, 's');

  /* ===== STAIR TOP LANDINGS =====

     The one-for-all stair fix. Every remaining "stairs to nowhere" in Urban was
     the same missing piece, and the symptoms only looked different:

       - six flights ended 1.00 to 1.27 m short of a real deck, at the same
         height. A step, with nothing to step onto.
       - flights in a stairwell began on nothing but the last tread of the one
         below, because no landing was ever built between them.

     A 0.7 m slab at the top of a flight solves both, and the flight only needs
     one where it does not already arrive somewhere. That check needs the
     FINISHED collider set, which is why this runs as a pass at the end of the
     build rather than inside stairFlight — a mid-build query would make the
     output depend on district order, the exact non-determinism the v7.8 PRNG
     fix removed. */
  function stairLandings() {
    var LAND = 0.70, list = World._stairs();
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (f.landing === 0) continue;
      var topY = f.topY;
      var lx = f.endX + f.dirX * LAND / 2, lz = f.endZ + f.dirZ * LAND / 2;
      var lw = f.dirX ? LAND : f.width, ld = f.dirZ ? LAND : f.width;
      // already something walkable at this height across the landing footprint?
      var covered = false;
      var cols = World._colliders();     // part 2 has no closure access to the array
      for (var j = 0; j < cols.length; j++) {
        var c = cols[j];
        if (Math.abs(c[4] - topY) > 0.30) continue;
        if (c[3] <= lx - lw / 2 + 0.05 || c[0] >= lx + lw / 2 - 0.05) continue;
        if (c[5] <= lz - ld / 2 + 0.05 || c[2] >= lz + ld / 2 - 0.05) continue;
        covered = true; break;
      }
      if (covered) { f.landing = 0; continue; }
      var lip = Math.min(f.stepH * 0.55, 0.18);
      seg(lx - lw / 2, lx + lw / 2, topY - lip, topY, lz - ld / 2, lz + ld / 2, M.stair);
    }
  }

  /* ===== DISTRICT SIGNS =====

     Rahul's actual words: "map pe bhi ek sign board add karo taki mai ss lekar
     tumko exact bata saku ki kaha issue hai." Every bug report so far has been a
     screenshot plus a guess at where it was, and I have burned whole turns
     reverse-engineering a location from the shape of a roofline. A readable
     board in frame ends that.

     One board per district, from DISTRICTS in districts.config.js, so the names
     on the map and the names in the gates are literally the same strings.

     The face is a canvas texture with the name drawn into it — this project
     ships no image files, and canvasTex already exists for exactly this. The
     panel is emissive so it reads at night without needing its own light, which
     matters: the lamp budget is full at 7 of 7. */
  /* A sign is a board carried on TWO posts at its ends, with nothing crossing
     the face — that is what a road sign looks like and what Rahul sent as a
     reference. v8.6 used a single centre post, which put a black bar straight
     through the middle of every district name.

     Placement is a search, not a guess. v8.6 checked only the POST footprint for
     clearance, so Market Cross ended up with its board inside the VOLT building
     while the post itself stood in open air. clearFor() tests the whole solid —
     both posts and the board — against the finished collider set, and walks a
     ring of candidate offsets until it finds open ground. This is the general
     form of Rahul's instruction: check what is already there before placing
     anything. */
  function signClear(sx, sz, face, BW, BH, PH) {
    /* v1.0r: never on the ring boulevard — both of its lanes are railway now.
       The four ring-district signs sit at ±96.6 on purpose, just inside. */
    var bmS = (World._buildingMap || World.builtMap);
    if (bmS === 'urban' || bmS === 'urbansmall' || bmS === 'urbansmall2') {   /* v2.11: built unturned, so the same lanes */
      var az = Math.abs(sz);
      var onNS = az > 97.2 && az < 107;                                  // the north/south lanes, the whole width (v1.1)
      var onE = sx > 97.2 && sx < 107 && az < 107;
      var onOldW = sx < -97.2 && sx > -107 && az < 107;
      var onNewW = sx < -162 && sx > -178.5;                             // the Western Reach's boulevard
      if (onNS || onE || onOldW || onNewW) return false;
    }
    var cols = World._colliders();
    var dx = Math.cos(face), dz = Math.sin(face);
    var px = -dz, pz = dx;
    var halfW = BW / 2 + 0.3, halfD = 0.6;
    var x0 = sx - Math.abs(px) * halfW - Math.abs(dx) * halfD;
    var x1 = sx + Math.abs(px) * halfW + Math.abs(dx) * halfD;
    var z0 = sz - Math.abs(pz) * halfW - Math.abs(dz) * halfD;
    var z1 = sz + Math.abs(pz) * halfW + Math.abs(dz) * halfD;
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      if (c[4] < 0.20 || c[1] > PH + BH + 0.4) continue;   // ground plates and high roofs are fine
      if (c[3] <= x0 || c[0] >= x1 || c[5] <= z0 || c[2] >= z1) continue;
      return false;
    }
    return true;
  }

  function districtSigns() {
    if (typeof DISTRICTS === 'undefined') return;
    var list = DISTRICTS.list;
    if (World._buildSmall) list = list.filter(function (d) { return d.sign && Math.abs(d.sign[0]) <= 106 && Math.abs(d.sign[1]) <= 106; });   /* v2.2: only the core's signs */
    var PW = 0.17, PH = 2.55;                      // post thickness / height
    var BW = 5.2, BH = 1.20;                       // board width / height

    /* ===== v10 - ONE ATLAS, ONE DRAW CALL =====

       This built a separate 512x512 CanvasTexture and a separate
       MeshLambertMaterial for EVERY district sign. Fifteen districts, fifteen
       unique materials, and a unique material cannot batch - so fifteen of
       Urban's 112 draw calls, 13% of the budget, were signposts. Measured, not
       assumed: counting meshes carrying an emissiveMap in the built scene
       returns exactly 15.

       Urban has 3 draw calls of headroom against its 115 ceiling and ZERO
       shadow-caster headroom, so 15 recoverable calls is the largest single
       saving available anywhere in this map.

       Metro solved this in v9.5 and Urban never got it (handoff item 9.4). The
       technique is one canvas with the names stacked as rows, one material, and
       a hand-built quad per sign whose UVs select its row. Ported here rather
       than re-invented, including its two hard-won details:

         - BufferAttribute + Float32Array, NOT Float32BufferAttribute. The
           latter is a convenience subclass absent from the trimmed THREE the
           map gates run against, so using it crashes verify-map while the
           render gates pass.
         - TWO QUADS BACK TO BACK, not one DoubleSide quad. A DoubleSide plane
           shows the same texture reversed from behind, so every board read
           backwards from one approach. The back quad has its winding reversed
           and sits 4 mm behind so the two never z-fight.

       The placement search, the clearance test and the posts are unchanged -
       only how the BOARD is drawn has moved. */

    /* Placement first, for every sign, before any geometry: the atlas rows have
       to match the boards that actually got placed, and a district with nowhere
       clear to stand is skipped. Building the canvas before knowing that would
       put the wrong name on every board after the first skip. */
    var placed = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i], face = d.sign[2] || 0;
      var RING = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [0, 4], [0, -4],
                  [3, 3], [-3, 3], [3, -3], [-3, -3], [6, 0], [-6, 0], [0, 6], [0, -6],
                  [8, 0], [-8, 0], [0, 8], [0, -8], [6, 6], [-6, 6], [6, -6], [-6, -6]];
      var sx = null, sz = null;
      for (var r = 0; r < RING.length; r++) {
        var tx = d.sign[0] + RING[r][0], tz = d.sign[1] + RING[r][1];
        if (signClear(tx, tz, face, BW, BH, PH)) { sx = tx; sz = tz; break; }
      }
      if (sx === null) continue;                   // nowhere clear: no sign beats a buried one
      d.placed = [sx, sz];
      placed.push({ d: d, x: sx, z: sz, face: face });
    }
    if (!placed.length) return;

    /* The atlas. Rows are drawn at the BOARD's aspect ratio (5.2 x 1.20, so
       roughly 4.3:1) which is why nothing stretches when a row lands on a
       quad. */
    var ROW_W = 1024, ROW_H = 236;
    var atlas = document.createElement('canvas');
    atlas.width = ROW_W; atlas.height = ROW_H * placed.length;
    var g = atlas.getContext('2d');
    for (var k = 0; k < placed.length; k++) {
      var name = placed[k].d.name, y0 = k * ROW_H;
      g.fillStyle = '#0d2033'; g.fillRect(0, y0, ROW_W, ROW_H);
      g.fillStyle = '#12304a'; g.fillRect(0, y0 + ROW_H * 0.18, ROW_W, ROW_H * 0.64);
      g.fillStyle = '#e8eef4';
      g.fillRect(0, y0 + ROW_H * 0.18, ROW_W, 5);
      g.fillRect(0, y0 + ROW_H * 0.82 - 5, ROW_W, 5);
      /* Shrink to fit rather than letting a long name overflow: IRONGATE DEPOT
         and THE COLONY have to sit in the same margins. */
      var size = 108, pad = 44;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      do {
        g.font = 'bold ' + size + 'px Arial, sans-serif';
        size -= 3;
      } while (g.measureText(name).width > ROW_W - pad * 2 && size > 28);
      g.fillStyle = '#ffffff';
      g.fillText(name, ROW_W / 2, y0 + ROW_H / 2);
    }
    var tex = new THREE.CanvasTexture(atlas);
    tex.anisotropy = 4;

    var pos = [], uv = [], idx = [];
    var yMid = PH + BH / 2;
    for (var q = 0; q < placed.length; q++) {
      var P = placed[q];
      /* The board faces along `face`; its width runs along the perpendicular,
         which matches how the posts below are positioned. */
      var ca = Math.cos(P.face), sa = Math.sin(P.face);
      var hw = BW / 2, hh = BH / 2;
      [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(function (c) {
        pos.push(P.x - sa * c[0], yMid + c[1], P.z + ca * c[0]);
      });
      var eps = 0.004;                             // keeps the two faces apart
      [[hw, -hh], [-hw, -hh], [-hw, hh], [hw, hh]].forEach(function (c) {
        pos.push(P.x - sa * c[0] + ca * eps, yMid + c[1], P.z + ca * c[0] + sa * eps);
      });
      /* Rows are laid top-down on the canvas but V runs bottom-up, so row q
         occupies [1-(q+1)/n , 1-q/n]. Getting this backwards puts the wrong
         name on every board, which is why it is written out. */
      var n = placed.length;
      var v0 = 1 - (q + 1) / n, v1 = 1 - q / n;
      uv.push(0, v0, 1, v0, 1, v1, 0, v1);
      uv.push(0, v0, 1, v0, 1, v1, 0, v1);
      var b = q * 8;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      idx.push(b + 4, b + 5, b + 6, b + 4, b + 6, b + 7);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    var mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide }));
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    /* H.sceneRef(), not a bare `scene`: this half of world.js is a separate
       closure from the one holding the scene variable, and every other raw-mesh
       add in this section goes through the same accessor. */
    H.sceneRef().add(mesh);

    /* Posts go through box() exactly as before, so they merge into the existing
       M.trim batch and cost nothing extra. */
    for (var q2 = 0; q2 < placed.length; q2++) {
      var P2 = placed[q2];
      var px = -Math.sin(P2.face), pz = Math.cos(P2.face);
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        box(P2.x + px * s2 * (BW / 2 - 0.35), PH / 2, P2.z + pz * s2 * (BW / 2 - 0.35),
          PW, PH, PW, M.trim, { cast: false });
      }
    }
  }

  /* ===== PERIMETER + SKYLINE =====

     v8.3: THE INNER CITY WALL IS GONE.

     This ring at +/-70 was the map's perimeter back when the map ended there.
     v4.2 extended the world to +/-100 and built a new outer perimeter, but the
     old one was left standing in the middle of the city. Everything since has
     treated it as deliberate structure and worked around it — v7.6 set the
     station hall into it because it left the railway district with no approach,
     v7.8 set the mall into it because it drove a 3 m wall through the shop
     floor. Two releases spent punching holes in a wall that should not have
     been there, which is what Rahul spotted in images 6, 7 and 19.

     Measured before removal: 3,523 of 33,454 walkable cells in Urban (10.5%)
     could not be reached from a spawn at all, and this ring was the single
     biggest contributor.

     The brick PIERS survive. With the wall gone they read as gateposts on the
     old city line — they still mark where one district ends and the next
     begins, which is what district callouts need, and they are cover in the
     open ground the wall used to occupy. */
  seg(29, 32, 0, 4.4, -71.0, -69.9, M.brick);                     // old south gate, west post
  seg(52, 55, 0, 4.4, -71.0, -69.9, M.brick);                     // old south gate, east post
  seg(62.5, 63.4, 0, 3.9, -71.0, -69.9, M.brick);                 // service gate piers
  seg(66.6, 67.5, 0, 3.9, -71.0, -69.9, M.brick);
  seg(62.5, 67.5, 3.9, 4.3, -71.0, -69.9, M.railGreen);           // service gate lintel
  seg(69.6, 71.3, 0, 4.6, -44.8, -44.4, M.brick);     // piers either side of the mall
  seg(69.6, 71.3, 0, 4.6, -21.6, -21.2, M.brick);
  /* v15.0 (fix 4): the V4.2 perimeter at 100 is GONE — where it stood is the
     ring boulevard, and the new wall at 120 is built with the outer districts
     in World._buildPart6 (districts-outer.js). The connector roads now run to
     the boulevard edge. */
  seg(-7, 7, 0.005, 0.02, -98, -68, M.asphalt, { collide: false, cast: false });
  seg(-7, 7, 0.005, 0.02, 68, 98, M.asphalt, { collide: false, cast: false });
  seg(-98, -68, 0.005, 0.02, -7, 7, M.asphalt, { collide: false, cast: false });
  seg(68, 98, 0.005, 0.02, -7, 7, M.asphalt, { collide: false, cast: false });
  for (var i = 0; i < 12; i++) {
    var ang = (i / 12) * Math.PI * 2;
    var rr = (World._buildSmall ? 150 : 345) + rnd() * 40;   /* v2.0: the skyline steps back beyond the 500 x 440 map (v2.2: 150 on Urban Small) */
    box(Math.cos(ang) * rr, 7 + rnd() * 10, Math.sin(ang) * rr,
      9 + rnd() * 11, 14 + rnd() * 20, 9 + rnd() * 11, M.dark, { collide: false, cast: false, recv: false });
  }

  World._buildPart3({
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win, emissive: emissiveMat,
    bus: bus, sedan: sedan, van: van, jeep: jeep, truck: truck,
    container: container, crates: crates, brokenWall: brokenWall, lamp: lamp, barrel: barrel,
    M: M, rnd: rnd, scene: H.sceneRef()
  });

  if (World._buildPart4) World._buildPart4({
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win, emissive: emissiveMat,
    container: container, crates: crates, brokenWall: brokenWall, lamp: lamp, barrel: barrel,
    bus: bus, sedan: sedan, van: van, jeep: jeep, truck: truck,
    M: M, rnd: rnd, scene: H.sceneRef()
  });
  if (World._buildPart5) World._buildPart5({
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win, emissive: emissiveMat,
    container: container, crates: crates, brokenWall: brokenWall, lamp: lamp, barrel: barrel,
    bus: bus, sedan: sedan, van: van, jeep: jeep, truck: truck,
    M: M, rnd: rnd, scene: H.sceneRef()
  });
  /* v15.0 (fix 4): the outer ring — four districts, four towers, the new wall.
     Before deco so its lamps register their ground-pool spots. */
  if (World._buildPart6) World._buildPart6({
    small: SMALL,
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win, emissive: emissiveMat,
    container: container, crates: crates, brokenWall: brokenWall, lamp: lamp, barrel: barrel,
    bus: bus, sedan: sedan, van: van, jeep: jeep, truck: truck,
    M: M, rnd: rnd, scene: H.sceneRef()
  });
  if (!SMALL && World._buildPart7) World._buildPart7({   /* v1.1: the Western Reach */
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win,
    container: container, crates: crates, lamp: lamp, barrel: barrel, van: van, truck: truck, sedan: sedan,
    M: M, rnd: rnd, scene: H.sceneRef()
  });
  if (!SMALL && World._buildPart8) World._buildPart8({   /* v2.0: the Outer City — ten districts, four towers, the perimeter */
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, facade: facade, win: win,
    container: container, crates: crates, lamp: lamp, barrel: barrel, van: van, truck: truck, sedan: sedan, bus: bus,
    M: M, rnd: rnd, scene: H.sceneRef()
  });
  if (World._buildDeco) World._buildDeco({
    seg: seg, box: box, cyl: cyl, M: M, emissive: emissiveMat, scene: H.sceneRef()
  });
  if (World._buildAccess) World._buildAccess({
    seg: seg, box: box, cyl: cyl, stairFlight: stairFlight, M: M, scene: H.sceneRef()
  });

  /* LAST thing before the merge. Placed at the very end of World.build on
     purpose: the district builders register their flights during the build, and
     an earlier call site saw only 9 of Urban's 68 staircases and emitted nothing
     at all while reporting success. A post-pass has to run after everything it
     claims to inspect. */
  /* Cut the stairwells BEFORE the landings. stairLandings() asks "is anything
     walkable already at the top of this flight"; if a slab has just had a hole
     cut in it, that question has to be asked of the geometry that survived. */
  World._liftLintels();      /* v1.0e: doorways up to 2.65 for the tall operator (before the cutter reads the slabs) */
  World._stairwells();
  stairLandings();
  districtSigns();

  /* v2.21: on a map whose buildings can come down, the merge is told which box is part of which building */
  var SRb = World._structsInit ? World._structsInit(World._buildingMap) : null;
  if (CFG.RENDER.mergeStatic !== false && typeof StaticMerge !== 'undefined') {
    var mres = StaticMerge.merge(THREE, H.sceneRef(), SRb ? World._structTag : undefined);
    if (World._structMerged) World._structMerged(SRb ? mres : null);
  }
  /* v2.19: the parked vehicles, as models (after the merge: they are instanced, not merged) */
  if (World._props) { try { Vehicles.propsBuild(H.sceneRef()); } catch (e) { if (typeof console !== 'undefined') console.error('[props]', e); } }

  World._markBuilt();
  World.builtMap = 'urban';
};

/* ---------- PART 3: expansion districts (tunnel, construction, Depot B, row houses, rail yard) ---------- */

/* Map dispatcher (v4.6): urban uses the untouched build(); rural composes the
   same helper contract via World._buildRural (registered by environment/rural-*.js).
   Rebuild-on-map-change is safe: reset() disposes the previous world group. */
World.buildMap = function (sceneRef, map) {
  map = (CFG.MAPS && CFG.MAPS[map]) ? map : 'urban';
  World.BOUND = (CFG.MAPS[map] && CFG.MAPS[map].bound) || 100;   // v9.0: per map
  if (World.isBuilt()) {
    if (World.builtMap === map && !World._altered) return;   /* v2.21: a map with a building down is built again, whole */
    World.reset();
  }
  /* v10.10: killhouse joins the same contract. A lookup rather than another
     nested ternary — three was already one too many and a fourth map would
     have made the line unreadable. */
  World._buildingMap = map;   /* v1.0d: the id is needed DURING the build (minimap shape filter); builtMap is only set after */
  var builder = ({                             /* v2.0: metro removed; v15.0: rural removed */
                   killhouse: World._buildKillhouse,
                   kasbah: World._buildKasbah })[map] || null;   /* v2.8: the six small/medium maps removed; Kasbah added */
  if (map === 'urbansmall') {        /* v2.2: the core of Urban, walled at +/-108 */
    World.build(sceneRef, { small: true });
    World.builtMap = 'urbansmall';
    return;
  }
  /* v2.11: Urban Small 2 — Urban Small in realistic materials, then turned a
     quarter as a whole (environment/urbansmall2.js). The restyle is undone
     the moment the build is over, so no other map inherits it. */
  if (map === 'urbansmall2' && World._turnQuarter) {
    var restore = null;
    try {
      World.build(sceneRef, { small: true, mapId: 'urbansmall2',
        afterInit: function () { restore = World._restyleRealistic ? World._restyleRealistic() : null; } });
    } finally { if (restore) restore(); }
    World._turnQuarter(sceneRef);
    World.builtMap = 'urbansmall2';
    return;
  }
  if (map === 'urban' || !builder) {
    World.build(sceneRef);            // urban's own lighting: _initPart1 defaults map:'urban'
    World.builtMap = 'urban';
    return;
  }
  World._initPart1(sceneRef, { urban: false, map: map });   // v12.0: the override finally reaches lighting()
  var H = World._internals();
  World.mapPlan = null;      /* v2.10: a builder that draws its own map plan sets it (Kasbah); nobody inherits a stale one */
  builder({
    seg: H.seg, box: H.box, cyl: H.cyl, stairFlight: H.stairFlight,
    M: H.M, rnd: H.rnd, scene: H.sceneRef(), addCollider: H.addCollider
  });
  World._liftLintels();      /* v1.0e: doorways up to 2.65 for the tall operator */
  World._stairwells();
  if (CFG.RENDER.mergeStatic !== false && typeof StaticMerge !== 'undefined') {
    StaticMerge.merge(THREE, H.sceneRef());
  }
  World._markBuilt();
  World.builtMap = map;
};
