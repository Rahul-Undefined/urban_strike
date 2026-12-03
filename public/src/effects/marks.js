/* Marks — what a mine and a fire leave on the ground (v2.19.0).

   Rahul: "Mine should be a huge blast where the land should show a crack and
   it should be there on the entire time just like the blood stain, same fire
   should leave a mark for the entire map."

   WHAT IT IS. The server keeps the list (server/lib/marks.js): a mark is
   [x, y, z, kind, size] — kind 0 a CRACK where a mine went off, kind 1 a BURN
   where a fire stood, size in metres across. A new one rides the event that
   made it ('mineBoom', 'fireZone'); somebody who joins late gets the whole
   list with match start. This file finds the FLOOR under each point and lays
   the mark on it. Nothing is removed until the match is over.

   WHAT IT LOOKS LIKE. A crack is not a dark circle: it is a pit with the
   ground broken into slabs around it — a dozen jagged fractures running out
   from the middle, forking, cross-breaks joining them into plates, each with
   a pale lip on one side so it reads as a gap you could catch a boot in, and
   the dirt the blast threw lying over all of it. A burn is a charred patch
   with an uneven edge, grey ash in the middle of it and soot thrown past it.
   Two of each are painted (one 1024 px atlas, painted once); every mark takes
   one at its own angle.

   WHAT IT COSTS. The same as the blood: ONE mesh, ONE material, ONE texture
   for every mark on the map — a quad each in a shared geometry, one draw
   call for all of them. A burn SPREADS while its fire burns; only marks that
   are spreading are touched in a frame, and when none is the update returns
   at its first line. */
var Marks = (function () {
  'use strict';
  var MAX = 220;                       // the server's ceiling (server/lib/marks.js)
  var LIFT = 0.018;                    // m above the floor: under a blood pool (0.03), clear of the floor itself
  var SPREAD = 5.0;                    // s for a burn to reach its size
  var scene = null, mesh = null, geo = null, pos = null, uv = null, tex = null;
  var marks = [];                      // by the server's index: { x, y, z, kind, rot, cell, size, from, to, t, ok, fy }
  var live = [];
  var _from = null, _down = null;

  function rng(seed) { var s = (seed * 2654435761) >>> 0; return function () { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

  /* one fracture: a walk outward from (x, y) along `ang`, jagged, thinning, forking. Returns the points it passed. */
  function fracture(g, r, x, y, ang, len, w, depth, pts) {
    var steps = Math.max(3, Math.round(len / 13)), i, px = x, py = y, a = ang, ww = w, path = [[x, y]];
    for (i = 0; i < steps; i++) {
      a += (r() - 0.5) * 0.75;
      a += (ang - a) * 0.35;                               // it wanders but keeps going out
      var sl = (len / steps) * (0.7 + r() * 0.6);
      var nx = px + Math.cos(a) * sl, ny = py + Math.sin(a) * sl, w2 = Math.max(1.1, ww * (0.82 + r() * 0.1));
      /* the gap, as a quad that narrows: black, and it IS a hole */
      var ox = -Math.sin(a), oy = Math.cos(a);
      g.fillStyle = 'rgba(6,5,5,0.96)';
      g.beginPath();
      g.moveTo(px + ox * ww / 2, py + oy * ww / 2); g.lineTo(nx + ox * w2 / 2, ny + oy * w2 / 2);
      g.lineTo(nx - ox * w2 / 2, ny - oy * w2 / 2); g.lineTo(px - ox * ww / 2, py - oy * ww / 2);
      g.closePath(); g.fill();
      /* the lip: the far edge of the gap catches the light */
      g.strokeStyle = 'rgba(205,196,180,' + (0.34 * Math.min(1, ww / 3)).toFixed(3) + ')'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(px + ox * (ww / 2 + 0.9), py + oy * (ww / 2 + 0.9)); g.lineTo(nx + ox * (w2 / 2 + 0.9), ny + oy * (w2 / 2 + 0.9)); g.stroke();
      /* and the near edge is in its own shadow */
      g.strokeStyle = 'rgba(0,0,0,' + (0.30 * Math.min(1, ww / 3)).toFixed(3) + ')'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(px - ox * (ww / 2 + 1.2), py - oy * (ww / 2 + 1.2)); g.lineTo(nx - ox * (w2 / 2 + 1.2), ny - oy * (w2 / 2 + 1.2)); g.stroke();
      if (depth > 0 && i > 0 && r() < 0.2) fracture(g, r, nx, ny, a + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.6), len * (0.28 + r() * 0.25) * (1 - i / steps * 0.5), w2 * 0.7, depth - 1, null);
      px = nx; py = ny; ww = w2; path.push([nx, ny]);
    }
    if (pts) pts.push(path);
  }
  function paintCrack(g, cell, ox, oy) {
    var S = 512, cx = ox + S / 2, cy = oy + S / 2, r = rng(cell * 13 + 5), i, a, d;
    /* the ground it threw: a pale, uneven apron of dirt */
    for (i = 0; i < 26; i++) {
      a = r() * 6.283; d = 40 + r() * 150; var rad = 26 + r() * 46;
      var gr = g.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
      gr.addColorStop(0, 'rgba(64,54,42,0.30)'); gr.addColorStop(1, 'rgba(64,54,42,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, 6.283); g.fill();
    }
    /* soot burnt into the middle */
    var soot = g.createRadialGradient(cx, cy, 6, cx, cy, 150);
    soot.addColorStop(0, 'rgba(8,7,6,0.94)'); soot.addColorStop(0.32, 'rgba(14,12,10,0.80)'); soot.addColorStop(0.7, 'rgba(22,18,14,0.34)'); soot.addColorStop(1, 'rgba(26,20,14,0)');
    g.fillStyle = soot; g.beginPath(); g.arc(cx, cy, 150, 0, 6.283); g.fill();
    /* the fractures */
    var n = 11 + ((r() * 3) | 0), paths = [];
    for (i = 0; i < n; i++) {
      a = (i / n) * 6.283 + (r() - 0.5) * 0.42;
      d = 10 + r() * 16;
      fracture(g, r, cx + Math.cos(a) * d, cy + Math.sin(a) * d, a, 150 + r() * 74, 10 + r() * 7, 2, paths);
    }
    /* cross-breaks: neighbouring fractures joined, so the ground is in PLATES */
    for (var ring = 0; ring < 3; ring++) {
      var at = ring === 0 ? 0.22 : ring === 1 ? 0.45 : 0.7;
      for (i = 0; i < paths.length; i++) {
        if (r() < (ring === 2 ? 0.5 : 0.22)) continue;
        var A = paths[i], B = paths[(i + 1) % paths.length];
        var pa = A[Math.min(A.length - 1, Math.max(1, Math.round(A.length * (at + (r() - 0.5) * 0.12))))];
        var pb = B[Math.min(B.length - 1, Math.max(1, Math.round(B.length * (at + (r() - 0.5) * 0.12))))];
        var dx = pb[0] - pa[0], dy = pb[1] - pa[1], L = Math.sqrt(dx * dx + dy * dy);
        if (L < 12 || L > 190) continue;
        fracture(g, r, pa[0], pa[1], Math.atan2(dy, dx), L, (ring === 0 ? 7 : ring === 1 ? 5 : 3.2) + r() * 2, 0, null);
      }
    }
    /* the pit itself */
    var pit = g.createRadialGradient(cx - 5, cy - 4, 0, cx, cy, 46);
    pit.addColorStop(0, 'rgba(0,0,0,1)'); pit.addColorStop(0.6, 'rgba(5,4,4,0.97)'); pit.addColorStop(1, 'rgba(10,8,7,0)');
    g.fillStyle = pit;
    g.beginPath();
    for (i = 0; i <= 14; i++) { a = (i / 14) * 6.283; d = 30 + r() * 15; if (i === 0) g.moveTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); else g.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); }
    g.closePath(); g.fill();
    /* rubble: clods thrown out of it, each with its own small shadow */
    for (i = 0; i < 90; i++) {
      a = r() * 6.283; d = 34 + Math.pow(r(), 0.7) * 196; var s = 1.2 + r() * (d < 110 ? 5.5 : 3.2), x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, rot = r() * 6.283;
      g.fillStyle = 'rgba(0,0,0,0.42)'; g.beginPath(); g.ellipse(x + 1.6, y + 1.8, s * 1.1, s * 0.8, rot, 0, 6.283); g.fill();
      g.fillStyle = r() < 0.5 ? 'rgba(74,64,52,0.92)' : 'rgba(40,36,32,0.92)'; g.beginPath(); g.ellipse(x, y, s, s * (0.6 + r() * 0.3), rot, 0, 6.283); g.fill();
      g.fillStyle = 'rgba(160,148,128,0.30)'; g.beginPath(); g.ellipse(x - s * 0.25, y - s * 0.25, s * 0.45, s * 0.3, rot, 0, 6.283); g.fill();
    }
  }
  function paintBurn(g, cell, ox, oy) {
    var S = 512, cx = ox + S / 2, cy = oy + S / 2, r = rng(cell * 17 + 9), i, a, d, rad, gr;
    /* soot thrown past the edge */
    for (i = 0; i < 34; i++) {
      a = r() * 6.283; d = 130 + r() * 90; rad = 28 + r() * 44;
      gr = g.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
      gr.addColorStop(0, 'rgba(30,22,16,0.34)'); gr.addColorStop(1, 'rgba(30,22,16,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, 6.283); g.fill();
    }
    /* the char: lobes that overlap into one uneven black patch */
    for (i = 0; i < 46; i++) {
      a = r() * 6.283; d = Math.pow(r(), 0.8) * 136; rad = 38 + r() * 52;
      gr = g.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad * 0.25, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
      gr.addColorStop(0, 'rgba(9,8,7,0.86)'); gr.addColorStop(0.75, 'rgba(12,10,8,0.5)'); gr.addColorStop(1, 'rgba(16,12,9,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, 6.283); g.fill();
    }
    /* its edge is not a circle: smaller patches where burning fuel ran or was thrown */
    for (i = 0; i < 22; i++) {
      a = r() * 6.283; d = 138 + r() * 62; rad = 14 + r() * 26;
      gr = g.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad * 0.2, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
      gr.addColorStop(0, 'rgba(10,9,8,0.8)'); gr.addColorStop(0.7, 'rgba(18,13,9,0.42)'); gr.addColorStop(1, 'rgba(34,22,12,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, 6.283); g.fill();
    }
    /* ash lying in it: pale grey flecks and a few larger drifts */
    for (i = 0; i < 9; i++) {
      a = r() * 6.283; d = r() * 96; rad = 18 + r() * 34;
      gr = g.createRadialGradient(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0, cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad);
      gr.addColorStop(0, 'rgba(150,146,140,0.20)'); gr.addColorStop(1, 'rgba(150,146,140,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, 0, 6.283); g.fill();
    }
    for (i = 0; i < 260; i++) {
      a = r() * 6.283; d = Math.pow(r(), 0.6) * 176;
      g.fillStyle = r() < 0.6 ? 'rgba(170,166,158,' + (0.10 + r() * 0.22).toFixed(3) + ')' : 'rgba(0,0,0,' + (0.3 + r() * 0.4).toFixed(3) + ')';
      g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.7 + r() * 2.3, 0, 6.283); g.fill();
    }
    /* heat-cracked surface in the middle: a few hair fractures */
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1.2;
    for (i = 0; i < 9; i++) {
      a = r() * 6.283; d = r() * 70; var x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, b = r() * 6.283;
      g.beginPath(); g.moveTo(x, y);
      for (var k = 0; k < 4; k++) { b += (r() - 0.5) * 1.2; x += Math.cos(b) * (10 + r() * 14); y += Math.sin(b) * (10 + r() * 14); g.lineTo(x, y); }
      g.stroke();
    }
  }
  function paint() {
    var cv = document.createElement('canvas'); cv.width = cv.height = 1024;
    var g = cv.getContext('2d'); if (!g) return null;
    for (var cell = 0; cell < 4; cell++) {
      var ox = (cell % 2) * 512, oy = (cell >> 1) * 512;
      g.save(); g.beginPath(); g.rect(ox, oy, 512, 512); g.clip();
      if (cell < 2) paintCrack(g, cell, ox, oy); else paintBurn(g, cell, ox, oy);
      /* every mark ends before its quad does: no square edges on the ground */
      g.globalCompositeOperation = 'destination-in';
      var fade = g.createRadialGradient(ox + 256, oy + 256, 196, ox + 256, oy + 256, 254);
      fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fade; g.fillRect(ox, oy, 512, 512);
      g.restore();
    }
    var t = new THREE.CanvasTexture(cv);
    t.minFilter = THREE.LinearMipMapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    return t;
  }

  function init(sc) {
    reset();
    scene = sc;
    if (!scene || typeof THREE === 'undefined' || typeof document === 'undefined') return;
    if (!tex) tex = paint();
    if (!tex) return;
    geo = new THREE.BufferGeometry();
    pos = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3);
    uv = new THREE.BufferAttribute(new Float32Array(MAX * 8), 2);
    var idx = new Uint16Array(MAX * 6), nor = new Float32Array(MAX * 12);
    for (var k = 0; k < MAX; k++) {
      idx.set([k * 4, k * 4 + 2, k * 4 + 1, k * 4, k * 4 + 3, k * 4 + 2], k * 6);
      for (var v = 0; v < 4; v++) nor[k * 12 + v * 3 + 1] = 1;
    }
    geo.setAttribute('position', pos); geo.setAttribute('uv', uv);
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    var mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
    mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;             // before every other see-through thing: fire and smoke are drawn OVER the ground, and so is the blood (2) of somebody who dies on it
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  function reset() {
    if (mesh && mesh.parent) mesh.parent.remove(mesh);
    if (geo) geo.dispose();
    if (mesh && mesh.material) mesh.material.dispose();
    mesh = null; geo = null; pos = null; uv = null; scene = null;
    marks = []; live = [];
  }
  function floorUnder(x, y, z) {
    if (typeof World === 'undefined' || !World.rayHit) return null;
    if (!_from) { _from = new THREE.Vector3(); _down = new THREE.Vector3(0, -1, 0); }
    _from.set(x, y + 0.5, z);
    var hit = World.rayHit(_from, _down, 60);
    return hit && hit.point ? hit.point.y : null;
  }
  function write(k) {
    var p = marks[k]; if (!p || !p.ok || !pos) return;
    var h = p.size / 2, c = Math.cos(p.rot) * h, s = Math.sin(p.rot) * h, y = p.fy + LIFT + (k % 6) * 0.0012, o = k * 12, a = pos.array;
    a[o] = p.x - c + s;      a[o + 1] = y; a[o + 2] = p.z - s - c;
    a[o + 3] = p.x + c + s;  a[o + 4] = y; a[o + 5] = p.z + s - c;
    a[o + 6] = p.x + c - s;  a[o + 7] = y; a[o + 8] = p.z + s + c;
    a[o + 9] = p.x - c - s;  a[o + 10] = y; a[o + 11] = p.z - s + c;
    pos.needsUpdate = true;
  }
  /* one mark from the server: m = [index, x, y, z, kind, size]. `quiet` = it was there when we arrived */
  function add(m, quiet) {
    if (!m || !pos || !(m[0] >= 0) || m[0] >= MAX) return;
    var k = m[0] | 0, p = marks[k];
    if (p) return;                                   // a mark does not move or change
    var r = rng(k + 23), kind = m[4] ? 1 : 0;
    p = marks[k] = { x: m[1], y: m[2], z: m[3], kind: kind, rot: r() * 6.283, cell: kind * 2 + ((r() * 2) | 0), size: 0, from: 0, to: Math.max(1, +m[5] || 6), t: 1, ok: false, fy: 0 };
    var fy = floorUnder(p.x, p.y, p.z);
    if (fy === null) return;
    p.fy = fy; p.ok = true;
    var u0 = (p.cell % 2) * 0.5, v0 = 1 - ((p.cell >> 1) + 1) * 0.5, o = k * 8, a = uv.array;
    a[o] = u0; a[o + 1] = v0; a[o + 2] = u0 + 0.5; a[o + 3] = v0; a[o + 4] = u0 + 0.5; a[o + 5] = v0 + 0.5; a[o + 6] = u0; a[o + 7] = v0 + 0.5;
    uv.needsUpdate = true;
    if (k + 1 > geo.drawRange.count / 6) geo.setDrawRange(0, (k + 1) * 6);
    if (quiet || kind === 0) { p.size = p.to; write(k); }          // a crack is simply there when the dust lifts
    else { p.from = p.to * 0.3; p.size = p.from; p.t = 0; write(k); live.push(k); }
  }
  /* the whole list, for a match joined late: [[x, y, z, kind, size], ...] by index */
  function sync(list) {
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) if (list[i]) add([i, list[i][0], list[i][1], list[i][2], list[i][3], list[i][4]], true);
  }
  function update(dt) {
    if (!live.length) return;
    for (var i = live.length - 1; i >= 0; i--) {
      var k = live[i], p = marks[k];
      p.t = Math.min(1, p.t + dt / SPREAD);
      p.size = p.from + (p.to - p.from) * (1 - Math.pow(1 - p.t, 2));
      write(k);
      if (p.t >= 1) live.splice(i, 1);
    }
  }
  return { init: init, reset: reset, add: add, sync: sync, update: update, MAX: MAX,
    _marks: function () { return marks; }, _mesh: function () { return mesh; }, _live: function () { return live; }, _paint: paint };
})();
