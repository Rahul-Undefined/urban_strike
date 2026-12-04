/* structures.js — WHAT IS A BUILDING, AND WHAT IS LEFT OF ONE (v2.21.0).

   Rahul: "Buildings and all bhi 3-5 blast lene ke baad gir jana chahiye ...
   place khali phir uske upar uth kar bot ko maar sakte h ... saare towers and
   all gir sakte h pura tahas nahas ho sakta h." (Bot Ops, Urban Small.)

   The map is not built out of buildings. It is built out of boxes — walls,
   slabs, roofs, treads, 3,300 of them on Urban Small — and nothing in the
   build says which box belongs to which building. This file works it out
   from the finished collider list, the same way on the server (which builds
   the map headless) and in every browser, so "structure 17" is the same
   warehouse for everybody:

     find(colliders, opts)
       Every collider that stands 2.6 m or more above the ground is a piece
       of something. Pieces that touch (0.3 m) are the same thing. A thing
       with a footprint of 12 m2 or more is a STRUCTURE: a building, a tower,
       a canopy, a long wall, a stack of containers. The boundary wall is not.
       Each structure also owns what stands inside its footprint — furniture,
       stairs, low walls — but never the ground it stands on.
       How many blasts it takes is its size: 3 under 60 m2, 4 under 250, else 5.

     rubble(R, id)
       What is left: a stepped mound over the footprint, 0.4 m a step (the
       player's own step height, so you walk up it), a metre a tread, highest
       in the middle, at most 2.4 m. Returned as boxes — the server uses them
       for the operators' line of sight, the client for what you stand on.

     debris(R, id, n)
       Where the pieces thrown out of it come to rest.

   Pure arithmetic: no THREE, no DOM. UMD, like merge.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Structures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var GAP = 0.3, MIN_TOP = 2.6, MIN_AREA = 12, CELL = 1, TIER = 0.4, MAX_TIER = 6, MARGIN = 0.5;
  var NEED = [7, 10, 12];   // blasts a small / middling / big structure takes before it falls (v2.25)

  function find(cols, opts) {
    opts = opts || {};
    var B = opts.bound || 108, parked = opts.parked || [], i, j, c, p;
    function isVehicle(c) {
      var x = (c[0] + c[3]) / 2, z = (c[2] + c[5]) / 2;
      for (var q = 0; q < parked.length; q++) { var b = parked[q]; if (x >= b[0] - 0.1 && x <= b[3] + 0.1 && z >= b[2] - 0.1 && z <= b[5] + 0.1 && c[4] <= b[4] + 2.2) return true; }
      return false;
    }
    /* the pieces */
    var cand = [], veh = new Uint8Array(cols.length);
    for (i = 0; i < cols.length; i++) {
      c = cols[i];
      if (isVehicle(c)) { veh[i] = 1; continue; }
      if (c[4] < MIN_TOP || Math.max(c[3] - c[0], c[5] - c[2]) > 150) continue;
      if (Math.abs((c[0] + c[3]) / 2) > B - 1.5 || Math.abs((c[2] + c[5]) / 2) > B - 1.5) continue;
      cand.push(i);
    }
    /* pieces that touch are one thing */
    var par = new Int32Array(cols.length);
    for (i = 0; i < cols.length; i++) par[i] = i;
    function root(a) { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; }
    var HC = 8, hash = {}, key, a0, a1, b0, b1, a, b;
    for (j = 0; j < cand.length; j++) {
      i = cand[j]; c = cols[i];
      a0 = Math.floor((c[0] - GAP) / HC); a1 = Math.floor((c[3] + GAP) / HC); b0 = Math.floor((c[2] - GAP) / HC); b1 = Math.floor((c[5] + GAP) / HC);
      for (a = a0; a <= a1; a++) for (b = b0; b <= b1; b++) { key = a + ',' + b; (hash[key] || (hash[key] = [])).push(i); }
    }
    for (key in hash) {
      var L = hash[key];
      for (p = 0; p < L.length; p++) for (j = p + 1; j < L.length; j++) {
        var A = cols[L[p]], Bx = cols[L[j]];
        if (A[0] - GAP <= Bx[3] && Bx[0] - GAP <= A[3] && A[2] - GAP <= Bx[5] && Bx[2] - GAP <= A[5] && A[1] - GAP <= Bx[4] && Bx[1] - GAP <= A[4]) {
          var ra = root(L[p]), rb = root(L[j]); if (ra !== rb) { if (ra < rb) par[rb] = ra; else par[ra] = rb; }
        }
      }
    }
    var comps = {}, order = [];
    for (j = 0; j < cand.length; j++) {
      i = cand[j]; var r = root(i), o = comps[r];
      if (!o) { o = comps[r] = { cols: [], box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] }; order.push(o); }
      o.cols.push(i); c = cols[i];
      for (p = 0; p < 3; p++) { if (c[p] < o.box[p]) o.box[p] = c[p]; if (c[p + 3] > o.box[p + 3]) o.box[p + 3] = c[p + 3]; }
    }
    var list = [];
    for (j = 0; j < order.length; j++) {
      o = order[j]; o.area = (o.box[3] - o.box[0]) * (o.box[5] - o.box[2]);
      if (o.area >= MIN_AREA) list.push(o);
    }
    /* the same order everywhere: biggest first, then by where it stands */
    list.sort(function (x, y) { return (y.area - x.area) || (x.box[0] - y.box[0]) || (x.box[2] - y.box[2]) || (x.cols[0] - y.cols[0]); });
    /* who owns which square metre */
    var gw = Math.ceil(2 * B / CELL), gd = gw, owner = new Int16Array(gw * gd), member = new Int16Array(cols.length);
    for (j = 0; j < list.length; j++) {
      o = list[j]; o.id = j; o.top = o.box[4]; o.base = 0; o.cells = []; o.extra = [];   /* (base: these maps stand on flat ground at 0) */
      /* v2.25: 3 / 4 / 5 -> 7 / 10 / 12. Rahul: "Building ka blast 6 se badha ke 12 kar de and similar ratio mei kar de" —
         the biggest takes twelve, the others in the proportion they had (12 x 3/5, 12 x 4/5). */
      o.need = o.area < 60 ? NEED[0] : o.area < 250 ? NEED[1] : NEED[2];
      for (p = 0; p < o.cols.length; p++) {
        i = o.cols[p]; member[i] = j + 1; c = cols[i];
        a0 = Math.max(0, Math.floor((c[0] - MARGIN + B) / CELL)); a1 = Math.min(gw - 1, Math.floor((c[3] + MARGIN + B) / CELL));
        b0 = Math.max(0, Math.floor((c[2] - MARGIN + B) / CELL)); b1 = Math.min(gd - 1, Math.floor((c[5] + MARGIN + B) / CELL));
        for (a = a0; a <= a1; a++) for (b = b0; b <= b1; b++) { var k = b * gw + a; if (!owner[k]) { owner[k] = j + 1; o.cells.push(k); } }
      }
    }
    var R = { list: list, owner: owner, gw: gw, gd: gd, bound: B, cell: CELL, veh: veh };
    /* and what stands inside it */
    for (i = 0; i < cols.length; i++) {
      if (member[i] || veh[i]) continue;
      c = cols[i];
      if (c[4] <= 0.3 || Math.max(c[3] - c[0], c[5] - c[2]) > 60) continue;          // the ground, a kerb, a boundary
      var s = near(R, (c[0] + c[3]) / 2, (c[2] + c[5]) / 2, c[1]);
      if (s >= 0 && c[1] < list[s].top + 1) list[s].extra.push(i);
    }
    return R;
  }
  /* the structure a thing at (x, z) is part of: the one it stands in — or, if it stands on nothing (its underside
     `y0` is off the ground: an awning, a sign, a balcony), the one it hangs within a metre and a half of */
  var RING = [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [1.1, 1.1], [1.1, -1.1], [-1.1, 1.1], [-1.1, -1.1]];
  function near(R, x, z, y0) {
    var s = at(R, x, z);
    if (s >= 0 || !(y0 > 0.5)) return s;
    for (var q = 0; q < RING.length; q++) { s = at(R, x + RING[q][0], z + RING[q][1]); if (s >= 0) return s; }
    return -1;
  }
  /* which structure stands on (x, z): its id, or -1 */
  function at(R, x, z) {
    var a = Math.floor((x + R.bound) / R.cell), b = Math.floor((z + R.bound) / R.cell);
    if (a < 0 || b < 0 || a >= R.gw || b >= R.gd) return -1;
    return R.owner[b * R.gw + a] - 1;
  }
  /* metres from a point to the structure's box (0 inside it) */
  function dist(S, x, y, z) {
    var b = S.box, dx = Math.max(b[0] - x, 0, x - b[3]), dy = Math.max(b[1] - y, 0, y - b[4]), dz = Math.max(b[2] - z, 0, z - b[5]);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /* how high the mound is over each of the structure's cells: { k: steps } (steps of TIER) */
  function levels(R, id) {
    var S = R.list[id], gw = R.gw, gd = R.gd, me = id + 1, own = R.owner, cells = S.cells, d = {}, q = [], qi = 0, i, k, a, b;
    var maxT = Math.max(1, Math.min(MAX_TIER, Math.floor((S.top - S.base) / 1.4)));
    for (i = 0; i < cells.length; i++) {
      k = cells[i]; a = k % gw; b = (k - a) / gw;
      if (a === 0 || b === 0 || a === gw - 1 || b === gd - 1 || own[k - 1] !== me || own[k + 1] !== me || own[k - gw] !== me || own[k + gw] !== me) { d[k] = 1; q.push(k); }
    }
    while (qi < q.length) {
      k = q[qi++]; var nb = [k - 1, k + 1, k - gw, k + gw], dk = d[k];
      for (i = 0; i < 4; i++) { var n = nb[i]; if (n >= 0 && n < own.length && own[n] === me && !d[n]) { d[n] = dk + 1; q.push(n); } }
    }
    for (k in d) if (d[k] > maxT) d[k] = maxT;
    return { d: d, max: maxT };
  }
  /* the mound, as boxes [x0, y0, z0, x1, y1, z1] */
  function rubble(R, id) {
    var S = R.list[id], gw = R.gw, B = R.bound, Lv = levels(R, id), d = Lv.d, out = [], lv, a, b, k;
    var a0 = Math.floor((S.box[0] - MARGIN + B) / CELL) - 1, a1 = Math.floor((S.box[3] + MARGIN + B) / CELL) + 1;
    var b0 = Math.floor((S.box[2] - MARGIN + B) / CELL) - 1, b1 = Math.floor((S.box[5] + MARGIN + B) / CELL) + 1;
    for (lv = 1; lv <= Lv.max; lv++) {
      var open = {};                                   // "a0:a1" -> the rectangle still growing down the rows
      for (b = b0; b <= b1 + 1; b++) {
        var runs = {}, run = -1;
        if (b <= b1) for (a = a0; a <= a1 + 1; a++) {
          k = b * gw + a;
          var inn = a <= a1 && a >= 0 && a < gw && b >= 0 && b < R.gd && (d[k] || 0) >= lv;
          if (inn && run < 0) run = a;
          else if (!inn && run >= 0) { runs[run + ':' + (a - 1)] = 1; run = -1; }
        }
        var key;
        for (key in open) if (!runs[key]) { var o = open[key], ab = key.split(':'); out.push([+ab[0] * CELL - B, S.base, o * CELL - B, (+ab[1] + 1) * CELL - B, S.base + lv * TIER, b * CELL - B]); delete open[key]; }
        for (key in runs) if (open[key] === undefined) open[key] = b;
      }
    }
    return out;
  }
  /* a small seeded generator, so every client throws the same pieces to the same places */
  function rng(seed) { var s = (seed * 2654435761) >>> 0 || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  /* n pieces thrown out of structure id: [x, z, size, turn] where each comes to rest */
  function debris(R, id, n) {
    var S = R.list[id], b = S.box, rnd = rng(id + 11), out = [], cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, hw = (b[3] - b[0]) / 2, hd = (b[5] - b[2]) / 2, lim = R.bound - 3;
    for (var i = 0; i < n; i++) {
      var a = rnd() * 6.2832, far = 3 + rnd() * rnd() * 52, ex = Math.abs(Math.cos(a)) * hw + Math.abs(Math.sin(a)) * hd;
      var x = cx + Math.cos(a) * (ex * 0.7 + far), z = cz + Math.sin(a) * (ex * 0.7 + far);
      out.push([Math.max(-lim, Math.min(lim, x)), Math.max(-lim, Math.min(lim, z)), 0.25 + rnd() * rnd() * 0.9, rnd() * 6.2832]);
    }
    return out;
  }
  return { find: find, at: at, near: near, dist: dist, rubble: rubble, levels: levels, debris: debris, rng: rng, TIER: TIER, MIN_TOP: MIN_TOP, NEED: NEED };
});
