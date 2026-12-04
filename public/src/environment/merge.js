/* Static draw-call collapse: bakes every static Lambert Box/Cylinder mesh
   (identified by matrixAutoUpdate === false) into one merged mesh per
   material+shadow combination. ~1500 draw calls -> ~20. Pure geometry math,
   no visual change. Toggle: CFG.RENDER.mergeStatic = false.
   UMD so tools/verify-merge.js can unit-test it against real three. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.StaticMerge = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  /* v2.21: `tagOf(mesh)` (optional) names the STRUCTURE a mesh is part of (an integer, or -1). With it, every batch
     keeps each structure's pieces together and the result says where they went — ranges[tag] = [{ mesh, v0, vn }],
     the run of vertices in each merged mesh, and loose[tag] = [meshes left un-merged] — so that one building can
     later be taken out of the picture (World.collapse) without un-merging the map. Without it nothing changes. */
  function merge(THREE, sc, tagOf) {
    var batches = {}, victims = [], ranges = {}, loose = {}, t;
    function keep(o) { if (!tagOf || !o.isMesh || o.isInstancedMesh) return; t = tagOf(o); if (t >= 0) (loose[t] = loose[t] || []).push(o); }
    for (var i = 0; i < sc.children.length; i++) {
      var o = sc.children[i];
      if (!o.isMesh || o.matrixAutoUpdate !== false) { keep(o); continue; }
      var gt = o.geometry && o.geometry.type;
      if (gt !== "BoxGeometry" && gt !== "CylinderGeometry" && gt !== "ConeGeometry") { keep(o); continue; }
      if (!o.material || o.material.type !== "MeshLambertMaterial") { keep(o); continue; }
      if (!o.geometry.index || !o.geometry.attributes.uv) { keep(o); continue; }
      var key = o.material.uuid + "|" + (o.castShadow ? 1 : 0) + "|" + (o.receiveShadow ? 1 : 0);
      (batches[key] = batches[key] || { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, list: [] }).list.push(o);
    }
    var made = 0;
    for (var k in batches) {
      var b = batches[k];
      if (b.list.length < 2) { keep(b.list[0]); continue; }
      var segs = null;
      if (tagOf) {
        /* each structure's pieces side by side (a stable sort: within a structure the build order stands) */
        var tagged = b.list.map(function (m, n) { return { m: m, t: tagOf(m), n: n }; });
        tagged.sort(function (x, y) { return (x.t - y.t) || (x.n - y.n); });
        b.list = tagged.map(function (e) { return e.m; }); b.tags = tagged.map(function (e) { return e.t; });
        segs = [];
      }
      var vTot = 0, iTot = 0;
      b.list.forEach(function (m) { vTot += m.geometry.attributes.position.count; iTot += m.geometry.index.count; });
      var pos = new Float32Array(vTot * 3), nor = new Float32Array(vTot * 3), uv = new Float32Array(vTot * 2);
      var idx = new Uint32Array(iTot);
      var vo = 0, io = 0;
      b.list.forEach(function (m, mi) {
        if (segs && b.tags[mi] >= 0) {
          var last = segs.length ? segs[segs.length - 1] : null, nv = m.geometry.attributes.position.count;
          if (last && last[0] === b.tags[mi] && last[1] + last[2] === vo) last[2] += nv; else segs.push([b.tags[mi], vo, nv]);
        }
        var e = m.matrix.elements;
        var pa = m.geometry.attributes.position.array, na = m.geometry.attributes.normal.array;
        var ua = m.geometry.attributes.uv.array, ia = m.geometry.index.array;
        var n = m.geometry.attributes.position.count;
        for (var j = 0; j < n; j++) {
          var x = pa[j * 3], y = pa[j * 3 + 1], z = pa[j * 3 + 2];
          pos[(vo + j) * 3]     = e[0] * x + e[4] * y + e[8] * z + e[12];
          pos[(vo + j) * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          pos[(vo + j) * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
          var nx = na[j * 3], ny = na[j * 3 + 1], nz = na[j * 3 + 2];
          nor[(vo + j) * 3]     = e[0] * nx + e[4] * ny + e[8] * nz;
          nor[(vo + j) * 3 + 1] = e[1] * nx + e[5] * ny + e[9] * nz;
          nor[(vo + j) * 3 + 2] = e[2] * nx + e[6] * ny + e[10] * nz;
          uv[(vo + j) * 2] = ua[j * 2]; uv[(vo + j) * 2 + 1] = ua[j * 2 + 1];
        }
        for (var q = 0; q < ia.length; q++) idx[io + q] = ia[q] + vo;
        vo += n; io += ia.length;
        victims.push(m);
      });
      var mg = new THREE.BufferGeometry();
      mg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      mg.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      mg.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      mg.setIndex(new THREE.BufferAttribute(idx, 1));
      var mm = new THREE.Mesh(mg, b.mat);
      mm.castShadow = b.cast; mm.receiveShadow = b.recv;
      mm.matrixAutoUpdate = false; mm.updateMatrix();
      sc.add(mm);
      made++;
      if (segs) for (var sg = 0; sg < segs.length; sg++) (ranges[segs[sg][0]] = ranges[segs[sg][0]] || []).push({ mesh: mm, v0: segs[sg][1], vn: segs[sg][2] });
    }
    victims.forEach(function (m) { sc.remove(m); m.geometry.dispose(); });
    return { merged: made, absorbed: victims.length, ranges: ranges, loose: loose };
  }
  return { merge: merge };
});
