/* FX — pooled visual effects + HUD feedback. All meshes are cheap primitives. */
var FX = (function () {
  var scene = null, camera = null;
  var live = []; // {mesh, life, ttl, update}
  var shakeAmt = 0;
  var muzzleLight = null;

  var tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9 });
  var sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc36b });
  var smokeMat = new THREE.SpriteMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.55, depthWrite: false });
  var fireMat = new THREE.SpriteMaterial({ color: 0xffa640, transparent: true, opacity: 0.95, depthWrite: false });
  var bloodMat = new THREE.MeshBasicMaterial({ color: 0x8f1d12 });

  function init(sc, cam) {
    scene = sc; camera = cam;
    muzzleLight = new THREE.PointLight(0xffb060, 0, 9, 2);
    scene.add(muzzleLight);
  }

  function add(mesh, ttl, update) {
    scene.add(mesh);
    live.push({ mesh: mesh, life: 0, ttl: ttl, update: update });
  }

  /* ===== v2.22 - EVERY GUN, LOOKED AT AGAIN =====
     Rahul: "Gunshot animations across all guns thora better karo ... gunshot gun travel yeh sab ko better
     karo ekdum original type across all modes and across all maps."
     Until now a shot was a line: a 3 cm bar from the muzzle to wherever the round ended, all of it at once,
     gone in 90 ms — the same bar for a pistol and for an AWM. Now:
       THE ROUND TRAVELS  a short bright streak leaves the muzzle and FLIES to where it lands, at a speed and
                          a length that are the gun's (a pistol's is short and slow, a sniper's long and fast
                          and it leaves a thread of vapour); what it does on arrival — the dust, the sparks,
                          the blood — happens when it ARRIVES, not when the trigger was pulled
       THE FLASH          is the gun's too: a pistol pops, a rifle barks, a shotgun and a sniper bloom and
                          throw sparks, an LMG keeps a haze of smoke at the muzzle
       THE IMPACT         throws dust off the surface, chips, sparks and a spark of light
     Nothing here is hit registration: where a round lands and what it does was decided before any of this is
     drawn. One table, read by weapon id (CFG.WEAPONS), so a new gun gets a class without being listed. */
  var KIND = {
    pistol:  { flash: 0.72, bloom: 0, smoke: 1, sparks: 0, light: 0.8, spd: 250, len: 4.5, wid: 0.026, shake: 0.010, vapour: 0 },
    smg:     { flash: 0.82, bloom: 0, smoke: 1, sparks: 0, light: 0.9, spd: 270, len: 5.5, wid: 0.026, shake: 0.010, vapour: 0 },
    rifle:   { flash: 1.00, bloom: 0, smoke: 2, sparks: 0, light: 1.0, spd: 330, len: 7.0, wid: 0.030, shake: 0.016, vapour: 0 },
    lmg:     { flash: 1.22, bloom: 1, smoke: 3, sparks: 2, light: 1.25, spd: 330, len: 8.0, wid: 0.034, shake: 0.024, vapour: 0 },
    shotgun: { flash: 1.65, bloom: 1, smoke: 3, sparks: 5, light: 1.6, spd: 230, len: 3.2, wid: 0.022, shake: 0.060, vapour: 0 },
    sniper:  { flash: 1.95, bloom: 1, smoke: 3, sparks: 4, light: 1.9, spd: 560, len: 12.0, wid: 0.042, shake: 0.080, vapour: 1 }
  };
  function gunKind(id) {
    var W = id && typeof CFG !== 'undefined' && CFG.WEAPONS ? CFG.WEAPONS[id] : null;
    if (!W) return KIND.rifle;
    if ((W.pellets || 1) > 1) return KIND.shotgun;
    if (W.scope === true || W.type === 'bolt') return KIND.sniper;
    if (id === 'pistol' || W.type === 'pistol') return KIND.pistol;
    if ((W.mag || 0) >= 75) return KIND.lmg;
    if ((W.dmg || 99) <= 32) return KIND.smg;          // a pistol-calibre automatic (a FAMAS is fast, but it is a rifle)
    return KIND.rifle;
  }
  /* things that happen a moment from now, on the effects' own clock (a round arriving) */
  var fxClock = 0, later = [], eta = null;
  function after(sec, fn) { later.push({ at: fxClock + sec, fn: fn }); }
  function runLater() {
    for (var i = later.length - 1; i >= 0; i--) if (later[i].at <= fxClock) { var f = later[i].fn; later.splice(i, 1); try { f(); } catch (e) { /* an effect is never worth an error */ } }
  }
  /* how long until the round that was just fired reaches `point` (0 if none is on its way there) */
  function etaFor(point) {
    if (!eta || fxClock - eta.at > 0.05 || !point) return 0;
    for (var i = 0; i < eta.list.length; i++) { var e = eta.list[i]; if (Math.abs(e.x - point.x) < 0.3 && Math.abs(e.y - point.y) < 0.3 && Math.abs(e.z - point.z) < 0.3) return e.t; }
    return 0;
  }
  var roundGeo = new THREE.BoxGeometry(1, 1, 1);
  var roundMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  var haloMat = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false });
  var vapourMat = new THREE.MeshBasicMaterial({ color: 0xcfd6dc, transparent: true, opacity: 0.22, depthWrite: false });
  var _trDir = new THREE.Vector3();
  /* a piece of a round's path, all of it at once (a SIMULATED round — a sniper's — is already moving: each frame draws the piece it covered) */
  function streak(from, to, w) {
    var dir = new THREE.Vector3().subVectors(to, from), len = dir.length();
    if (len < 0.05) return;
    var K = gunKind(w), core = new THREE.Mesh(roundGeo, roundMat); core.userData.sharedGeo = true; core.userData.sharedMat = true;
    core.position.copy(from).addScaledVector(dir, 0.5); core.lookAt(to); core.scale.set(K.wid, K.wid, len);
    add(core, 0.07, null);
    var halo = new THREE.Mesh(roundGeo, haloMat); halo.userData.sharedGeo = true; halo.userData.sharedMat = true;
    halo.position.copy(core.position); halo.quaternion.copy(core.quaternion); halo.scale.set(K.wid * 3.4, K.wid * 3.4, len);
    add(halo, 0.07, null);
  }
  /* A round from `from` to `to`. `w` is the weapon's id (its class decides the streak); returns the seconds it takes. */
  function tracer(from, to, color, w) {
    var dir = new THREE.Vector3().subVectors(to, from);
    var len = dir.length();
    if (len < 0.5) return 0;
    dir.multiplyScalar(1 / len);
    var K = gunKind(w), dur = len / K.spd, streak = Math.min(len * 0.6, K.len), fx0 = from.x, fy0 = from.y, fz0 = from.z;
    var core = new THREE.Mesh(roundGeo, roundMat); core.userData.sharedGeo = true; core.userData.sharedMat = true;
    var halo = new THREE.Mesh(roundGeo, haloMat); halo.userData.sharedGeo = true; halo.userData.sharedMat = true;
    core.position.copy(from); core.lookAt(to); core.scale.set(K.wid, K.wid, 0.05);
    halo.quaternion.copy(core.quaternion); halo.position.copy(from); halo.scale.set(K.wid * 3.4, K.wid * 3.4, 0.05);
    var place = function (m, t, wide) {
      var head = Math.min(len, t * (len + streak)), tail = Math.max(0, t * (len + streak) - streak), mid = (head + tail) / 2, L = Math.max(0.05, head - tail);
      m.position.set(fx0 + dir.x * mid, fy0 + dir.y * mid, fz0 + dir.z * mid);
      /* a round 3 cm across is under a pixel at 20 m: it is drawn wider the further from the eye it is, so it stays a
         bright line you can follow all the way out (it is about as wide on screen at 60 m as at 8) */
      if (camera) { var cd = camera.position.distanceTo(m.position); if (cd > 8) wide *= Math.min(7, cd / 8); }
      m.scale.set(wide, wide, L);
    };
    var life = dur * (len + streak) / len;
    add(core, life, function (e, t) { place(e.mesh, t, K.wid); });
    add(halo, life, function (e, t) { place(e.mesh, t, K.wid * 3.4); });
    if (K.vapour && len > 12) {                                        // a heavy round leaves the air it went through
      var vp = new THREE.Mesh(roundGeo, vapourMat); vp.userData.sharedGeo = true; vp.userData.sharedMat = true;
      vp.quaternion.copy(core.quaternion); vp.position.set(fx0 + dir.x * len / 2, fy0 + dir.y * len / 2, fz0 + dir.z * len / 2); vp.scale.set(0.001, 0.001, len);
      add(vp, dur + 0.75, function (e, t) { var a = t * (dur + 0.75); var k = a < dur ? 0.2 : Math.max(0, 1 - (a - dur) / 0.75); e.mesh.scale.set(0.05 * k + 0.001, 0.05 * k + 0.001, len); e.mesh.position.y += 0.08 * (1 / 60); });
    }
    if (!eta || fxClock - eta.at > 0.05) eta = { at: fxClock, list: [] };
    eta.list.push({ x: to.x, y: to.y, z: to.z, t: dur });
    return dur;
  }

  /* v1.0z: one spark geometry for every spark ever — five fresh BoxGeometries
     per bullet impact was hundreds of GPU buffer creations a second in a
     busy fight, and their disposal churned the same. Shared geometry is
     flagged so the cleanup below leaves it alone. */
  var sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  var puffMat = new THREE.SpriteMaterial({ color: 0x9aa0a6, transparent: true, opacity: 0.3, depthWrite: false });
  var holeMat = new THREE.SpriteMaterial({ color: 0x14171c, transparent: true, opacity: 0.85, depthWrite: false });
  var _holeTmp = new THREE.Vector3();
  var chipGeo = new THREE.BoxGeometry(0.045, 0.03, 0.04), chipMat = new THREE.MeshBasicMaterial({ color: 0x4a4a48 });
  var glintMat = null;
  /* `normal` (optional): the way the surface faces — the dust comes off it. A round still in the air lands when it lands. */
  function impact(point, normal) {
    var wait = etaFor(point);
    if (wait > 0.03) { var p0 = point.clone(), n0 = normal && normal.clone ? normal.clone() : null; after(wait, function () { impactNow(p0, n0); }); return; }
    impactNow(point, normal);
  }
  function impactNow(point, normal) {
    var nx = normal && isFinite(normal.x) ? normal.x : 0, ny = normal && isFinite(normal.y) ? normal.y : 1, nz = normal && isFinite(normal.z) ? normal.z : 0;
    /* a spark of light where it struck */
    flashArt();
    if (puffTex) {
      if (!glintMat) glintMat = new THREE.SpriteMaterial({ map: puffTex, color: 0xffd9a0, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
      var gl = new THREE.Sprite(glintMat); gl.userData.sharedMat = true; gl.position.copy(point); gl.scale.set(0.34, 0.34, 1);
      add(gl, 0.07, function (e, t) { var k = 0.34 * (1 - t * 0.8); e.mesh.scale.set(k, k, 1); });
    }
    /* chips of whatever it hit, thrown back the way it faces */
    for (var c = 0; c < 3; c++) {
      var ch = new THREE.Mesh(chipGeo, chipMat); ch.userData.sharedGeo = true; ch.userData.sharedMat = true;
      ch.position.copy(point);
      (function (cv, rr) {
        add(ch, 0.5 + Math.random() * 0.25, function (e, t, dt) { cv.y -= 13 * dt; e.mesh.position.addScaledVector(cv, dt); e.mesh.rotation.x += rr * dt; e.mesh.rotation.z += rr * 0.7 * dt; });
      })(new THREE.Vector3(nx * (1.5 + Math.random() * 2) + (Math.random() - 0.5) * 2.2, ny * (1.5 + Math.random() * 2) + Math.random() * 1.8, nz * (1.5 + Math.random() * 2) + (Math.random() - 0.5) * 2.2), (Math.random() - 0.5) * 30);
    }
    /* a second, slower puff that drifts off the surface: the dust hangs for a moment */
    var dust = new THREE.Sprite(puffMat); dust.userData.sharedMat = true;
    dust.position.copy(point); dust.scale.set(0.2, 0.2, 1);
    add(dust, 0.9, function (e, t, dt) { e.mesh.position.x += nx * 0.7 * dt; e.mesh.position.y += (ny * 0.7 + 0.25) * dt; e.mesh.position.z += nz * 0.7 * dt; e.mesh.scale.setScalar(0.2 + t * 1.25); });
    for (var i = 0; i < 6; i++) {
      var m = new THREE.Mesh(sparkGeo, sparkMat); m.userData.sharedGeo = true; m.userData.sharedMat = true;
      m.position.copy(point);
      var v = new THREE.Vector3((Math.random() - 0.5) * 4 + nx * 2.2, Math.random() * 3.5 + ny * 1.2, (Math.random() - 0.5) * 4 + nz * 2.2);
      (function (vv) {
        add(m, 0.3 + Math.random() * 0.2, function (e, t, dt) {
          vv.y -= 12 * dt;
          e.mesh.position.addScaledVector(vv, dt);
        });
      })(v);
    }
    /* v2.0: shared materials — the puff grows and the hole shrinks away
       instead of fading, so neither needs a material of its own. An impact
       is now five sparks, a puff and a hole with ZERO material allocations. */
    var puff = new THREE.Sprite(puffMat); puff.userData.sharedMat = true;
    puff.position.copy(point); puff.scale.set(0.3, 0.3, 1);
    add(puff, 0.5, function (e, t) { e.mesh.scale.setScalar(0.3 + t * 0.9); });
    var hole = new THREE.Sprite(holeMat); hole.userData.sharedMat = true;
    hole.position.copy(point);
    if (camera) hole.position.addScaledVector(_holeTmp.subVectors(camera.position, point).normalize(), 0.045);
    hole.scale.set(0.08, 0.08, 1);
    add(hole, 4.5, function (e, t) { if (t > 0.6) { var k = 0.08 * (1 - (t - 0.6) / 0.4); e.mesh.scale.set(k, k, 1); } });
  }

  function bloodPuff(point) {
    var wait = etaFor(point);                                           /* v2.22: when the round gets there */
    if (wait > 0.03) { var p0 = point.clone(); after(wait, function () { bloodNow(p0); }); return; }
    bloodNow(point);
  }
  function bloodNow(point) {
    var mist = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x7a1810, transparent: true, opacity: 0.5, depthWrite: false }));
    mist.position.copy(point); mist.scale.set(0.35, 0.35, 1);
    add(mist, 0.4, function (e, t) { e.mesh.scale.setScalar(0.35 + t * 0.8); e.mesh.material.opacity = 0.5 * (1 - t); });
    for (var i = 0; i < 8; i++) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), bloodMat);
      m.position.copy(point);
      var v = new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2.5, (Math.random() - 0.5) * 3);
      (function (vv) {
        add(m, 0.35, function (e, t, dt) { vv.y -= 10 * dt; e.mesh.position.addScaledVector(vv, dt); });
      })(v);
    }
  }

  /* ===== v2.16 - A MUZZLE FLASH, NOT THREE ORANGE BARS =====
     The flash was three untextured sprites — which draw as plain orange
     RECTANGLES — crossed over a white square, each up to 0.9 m long and a
     metre from the eye. That is the "weird" in "gunshot ka animation ...
     abhi weird rehta h." It is now a painted burst: a white-hot core, a soft
     orange bloom and six uneven tongues, drawn once into a 128 px texture and
     added to the frame (additive blending, so it brightens what is behind it
     instead of covering it). Each shot turns it to a new angle and size and
     it is gone in 55 ms; the smoke that follows is a soft puff, not a square.
     The local flash is sized for something an arm's length away. */
  var flashTex = null, puffTex = null;
  function flashArt() {
    if (flashTex || typeof document === 'undefined') return;
    try {
      var cv = document.createElement('canvas'); cv.width = cv.height = 128;
      var g = cv.getContext('2d'), i;
      g.translate(64, 64);
      for (i = 0; i < 6; i++) {                                  // the tongues
        var a = i * 1.047 + (i % 2 ? 0.22 : -0.1), len = i % 3 === 0 ? 60 : i % 2 ? 44 : 34, w = i % 3 === 0 ? 9 : 6;
        var gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, 'rgba(255,236,190,0.95)'); gr.addColorStop(0.45, 'rgba(255,158,52,0.7)'); gr.addColorStop(1, 'rgba(255,90,10,0)');
        g.save(); g.rotate(a); g.fillStyle = gr; g.beginPath(); g.moveTo(0, -w); g.quadraticCurveTo(len * 0.5, -w * 0.55, len, 0); g.quadraticCurveTo(len * 0.5, w * 0.55, 0, w); g.fill(); g.restore();
      }
      var bloom = g.createRadialGradient(0, 0, 2, 0, 0, 46); bloom.addColorStop(0, 'rgba(255,255,244,1)'); bloom.addColorStop(0.22, 'rgba(255,224,150,0.9)'); bloom.addColorStop(0.55, 'rgba(255,140,40,0.35)'); bloom.addColorStop(1, 'rgba(255,90,10,0)');
      g.fillStyle = bloom; g.beginPath(); g.arc(0, 0, 46, 0, 6.283); g.fill();
      flashTex = new THREE.CanvasTexture(cv);
      var pv = document.createElement('canvas'); pv.width = pv.height = 64;
      var p = pv.getContext('2d'), soft = p.createRadialGradient(32, 32, 2, 32, 32, 30); soft.addColorStop(0, 'rgba(255,255,255,0.9)'); soft.addColorStop(0.5, 'rgba(255,255,255,0.4)'); soft.addColorStop(1, 'rgba(255,255,255,0)');
      p.fillStyle = soft; p.fillRect(0, 0, 64, 64);
      puffTex = new THREE.CanvasTexture(pv);
    } catch (err) { flashTex = puffTex = null; }
  }
  /* v2.22: `w` is the weapon's id — the flash is that gun's (KIND). `dir` (optional) is the way the barrel points. */
  function muzzle(worldPos, isLocal, w, dir) {
    flashArt();
    var K = gunKind(w), i;
    var size = (isLocal ? 0.30 : 0.62) * (0.85 + Math.random() * 0.4) * K.flash;
    var burst = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, rotation: Math.random() * 6.283 }));
    burst.position.copy(worldPos);
    burst.scale.set(size, size, 1);
    add(burst, 0.055 + 0.012 * K.flash, function (e, t) { e.mesh.material.opacity = 1 - t * t; e.mesh.scale.setScalar(size * (1 + t * 0.35)); });
    if (K.bloom && puffTex) {                                           // the big guns light the air round the muzzle
      var bl = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xffb060, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      bl.position.copy(worldPos); var bs = size * 2.3; bl.scale.set(bs, bs, 1);
      add(bl, 0.11, function (e, t) { e.mesh.material.opacity = 0.55 * (1 - t); e.mesh.scale.setScalar(bs * (1 + t * 0.6)); });
    }
    var fx = dir && isFinite(dir.x) ? dir.x : 0, fy = dir && isFinite(dir.y) ? dir.y : 0, fz = dir && isFinite(dir.z) ? dir.z : 0;
    for (i = 0; i < K.smoke; i++) (function (k) {
      var wisp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xa7adb3, transparent: true, opacity: 0.26, depthWrite: false }));
      wisp.position.copy(worldPos);
      var s0 = 0.12 + k * 0.05, vx = fx * (0.9 + k * 0.5) + (Math.random() - 0.5) * 0.3, vz = fz * (0.9 + k * 0.5) + (Math.random() - 0.5) * 0.3, vy = fy * 0.6 + 0.4 + Math.random() * 0.25;
      wisp.scale.set(s0, s0, 1);
      add(wisp, 0.45 + k * 0.22, function (e, t, dt) {
        e.mesh.position.x += vx * dt * (1 - t * 0.7); e.mesh.position.y += vy * dt; e.mesh.position.z += vz * dt * (1 - t * 0.7);
        e.mesh.scale.setScalar(s0 + t * (0.42 + k * 0.18));
        e.mesh.material.opacity = 0.26 * (1 - t);
      });
    })(i);
    for (i = 0; i < K.sparks; i++) {                                    // burning powder, out of the muzzle with the shot
      var sp = new THREE.Mesh(sparkGeo, sparkMat); sp.userData.sharedGeo = true; sp.userData.sharedMat = true;
      sp.position.copy(worldPos); sp.scale.setScalar(isLocal ? 0.45 : 0.8);
      (function (vv) { add(sp, 0.16 + Math.random() * 0.14, function (e, t, dt) { vv.y -= 6 * dt; e.mesh.position.addScaledVector(vv, dt); }); })(
        new THREE.Vector3(fx * (7 + Math.random() * 7) + (Math.random() - 0.5) * 3.5, fy * 8 + (Math.random() - 0.3) * 3, fz * (7 + Math.random() * 7) + (Math.random() - 0.5) * 3.5));
    }
    if (isLocal && muzzleLight) {
      muzzleLight.position.copy(worldPos);
      muzzleLight.intensity = 2.6 * K.light;
      setTimeout(function () { muzzleLight.intensity = 0; }, 45);
      if (K.shake) shake(K.shake);
    }
  }

  // Brass shell ejection: small tumbling box thrown to the shooter's right.
  var brassMat = new THREE.MeshBasicMaterial({ color: 0xd8a740 });
  function shell(pos, right, floorY) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.055), brassMat);
    m.position.copy(pos);
    var v = new THREE.Vector3()
      .copy(right).multiplyScalar(1.3 + Math.random() * 0.9)
      .add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.6 + Math.random() * 0.8, (Math.random() - 0.5) * 0.4));
    var rs = new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14);
    var bounced = false;
    var fy = (typeof floorY === 'number') ? floorY : -999;
    add(m, 1.15, function (e, t, dt) {
      v.y -= 11 * dt;
      e.mesh.position.addScaledVector(v, dt);
      if (!bounced && e.mesh.position.y <= fy + 0.02 && v.y < 0) {
        bounced = true;
        e.mesh.position.y = fy + 0.02;
        v.y *= -0.32; v.x *= 0.55; v.z *= 0.55;
        rs.multiplyScalar(0.4);
        AudioSys.bounce(e.mesh.position);
      } else if (bounced && e.mesh.position.y <= fy + 0.012) {
        e.mesh.position.y = fy + 0.012; v.set(0, 0, 0); rs.set(0, 0, 0);
      }
      e.mesh.rotation.x += rs.x * dt; e.mesh.rotation.y += rs.y * dt; e.mesh.rotation.z += rs.z * dt;
    });
  }

  // Floating damage number at the hit point — orange for headshots, red on kill.
  var dmgTexCache = {}, dmgTexOrder = [];
  function dmgTexture(dmg, headshot, kill) {
    var key = dmg + (headshot ? "h" : "") + (kill ? "k" : "");
    if (dmgTexCache[key]) return dmgTexCache[key];
    var c = document.createElement("canvas"); c.width = 128; c.height = 64;
    var g = c.getContext("2d");
    g.font = "700 " + (headshot || kill ? 46 : 38) + "px Rajdhani, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.strokeStyle = "rgba(0,0,0,0.85)"; g.lineWidth = 6;
    g.strokeText(String(dmg), 64, 32);
    g.fillStyle = kill ? "#ff4a3a" : headshot ? "#ffb340" : "#f2f5f8";
    g.fillText(String(dmg), 64, 32);
    var tx = new THREE.CanvasTexture(c);
    dmgTexCache[key] = tx; dmgTexOrder.push(key);
    if (dmgTexOrder.length > 48) { var ev = dmgTexOrder.shift(); dmgTexCache[ev].dispose(); delete dmgTexCache[ev]; }
    return tx;
  }
  function damageNumber(pos, dmg, headshot, kill) {
    var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dmgTexture(dmg, headshot, kill), depthTest: false, transparent: true }));
    s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.25, (Math.random() - 0.5) * 0.3));
    s.scale.set(0.9, 0.45, 1);
    add(s, 0.75, function (e, t, dt) {
      e.mesh.position.y += dt * (1.4 - t);
      e.mesh.material.opacity = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    });
  }

  // Pickup burst — expanding ring + rising sparks in the item's color.
  function pickupBurst(pos, colorHex) {
    var ringM = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    ringM.position.copy(pos);
    add(ringM, 0.45, function (e, t) {
      e.mesh.scale.set(1 + t * 3.2, 1, 1 + t * 3.2);
      e.mesh.material.opacity = 0.85 * (1 - t);
    });
    for (var i = 0; i < 6; i++) {
      var sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05),
        new THREE.MeshBasicMaterial({ color: colorHex }));
      sp.position.copy(pos);
      var v = new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.6 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6);
      (function (vv) {
        add(sp, 0.5, function (e, t, dt) { vv.y -= 5 * dt; e.mesh.position.addScaledVector(vv, dt); });
      })(v);
    }
  }

  // Quick soft white fade (respawn feedback) — visual only, no flash audio.
  function softFlash(v) { flashLevel = Math.max(flashLevel, Math.min(0.4, v)); }

  /* ===== v2.18 - THE BLAST =====
     Rahul: "add animations for bombs blasting which should show a blast with
     yellow tint and fire and it should looks real" — with a picture: a
     white-yellow heart, orange fire rolling over itself with dark creases, a
     stem, a cap, and fire running out along the ground.

     What was here: one translucent orange ball that grew and faded in a third
     of a second, and ten grey squares. (A mine's did not even have the ball:
     it was called with no radius, and a ball scaled by NaN is not drawn.)

     Now a blast is built the way the picture is:
       flash    one frame of white-yellow, and a warm light on everything near
       fire     billows thrown outward that slow, rise and cool — white-yellow,
                yellow, orange, deep red — drawn ADDITIVE, so where they pile
                up the heart burns white
       smoke    dark brown-black billows that come out of the fire as it cools
                and keep rising after it is gone; in front of the fire they
                are the dark creases
       ground   a pale ring racing out, fire rolling along the ground behind
                it, and a scorch left where it stood
       embers   sparks thrown high, falling under gravity
       a stem and a cap — the mushroom — for anything the size of a frag, a
       bomb or a vehicle; a flashbang's pop gets none of that.
     The billows are not round blobs: three lumpy shapes are painted once on a
     canvas (soft discs piled inside a disc, creases cut back out), and every
     sprite takes one at its own angle and turns slowly.

     Cost, since a firefight is where this runs: a frag is 58 sprites, most of
     them gone inside a second and a half, counted down by the quality tier
     (40% on POTATO); a flashbang's pop is 10. The
     light is ONE pooled lamp, switched on and off — the old code added and
     removed a light per blast, which makes three.js rebuild every lit shader
     twice per explosion. */
  var blastTex = null, blastLight = null, blastLightT = 0, blastLightI = 0, ringGeo = null, flatGeo = null, glowEl = null, glowAmt = 0;
  function blastRng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /* A billow, painted once. Its ALPHA is the lumpy outline (soft discs piled inside a disc); when `shaded`
     its COLOUR is the relief — lit lumps, dark creases — which the sprite's own colour multiplies, so an
     orange billow has dark red folds in it and a smoke billow has depth. */
  function puffTexture(seed, lumps, creases, shaded) {
    var S = 160, h = S / 2, r = blastRng(seed), i, a, d, x, y, rad, gr;
    var A = document.createElement('canvas'); A.width = A.height = S;
    var ga = A.getContext('2d');
    ga.clearRect(0, 0, S, S);
    ga.globalCompositeOperation = 'lighter';
    for (i = 0; i < lumps; i++) {
      a = r() * 6.2832; d = Math.sqrt(r()) * h * 0.58; x = h + Math.cos(a) * d; y = h + Math.sin(a) * d; rad = h * (0.2 + r() * 0.34);
      gr = ga.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.34)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      ga.fillStyle = gr; ga.beginPath(); ga.arc(x, y, rad, 0, 6.2832); ga.fill();
    }
    ga.globalCompositeOperation = 'destination-in';
    gr = ga.createRadialGradient(h, h, h * 0.42, h, h, h * 0.98);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ga.fillStyle = gr; ga.fillRect(0, 0, S, S);
    ga.globalCompositeOperation = 'source-over';
    if (!shaded) return new THREE.CanvasTexture(A);
    var c = document.createElement('canvas'); c.width = c.height = S;
    var g = c.getContext('2d');
    g.fillStyle = 'rgb(118,118,118)'; g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'lighter';
    for (i = 0; i < lumps * 1.5; i++) {
      a = r() * 6.2832; d = Math.sqrt(r()) * h * 0.82; x = h + Math.cos(a) * d; y = h + Math.sin(a) * d; rad = h * (0.09 + r() * 0.2);
      gr = g.createRadialGradient(x - rad * 0.2, y - rad * 0.25, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.2832); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    for (i = 0; i < creases; i++) {
      a = r() * 6.2832; d = Math.sqrt(r()) * h * 0.85; x = h + Math.cos(a) * d; y = h + Math.sin(a) * d; rad = h * (0.09 + r() * 0.2);
      gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(0,0,0,0.44)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.2832); g.fill();
    }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(A, 0, 0);
    g.globalCompositeOperation = 'source-over';
    return new THREE.CanvasTexture(c);
  }
  function blastAssets() {
    if (blastTex) return blastTex;
    blastTex = {
      fire: [puffTexture(11, 30, 15, true), puffTexture(29, 28, 18, true), puffTexture(47, 34, 13, true)],
      smoke: [puffTexture(63, 34, 14, true), puffTexture(81, 30, 17, true), puffTexture(97, 38, 12, true)],
      glow: [puffTexture(113, 24, 0, false), puffTexture(131, 20, 0, false)],
      soft: puffTexture(5, 40, 0, false)
    };
    ringGeo = new THREE.RingGeometry(0.88, 1.0, 44); ringGeo.rotateX(-Math.PI / 2);
    flatGeo = new THREE.PlaneGeometry(2, 2); flatGeo.rotateX(-Math.PI / 2);
    return blastTex;
  }
  /* colour and opacity along a life: stops of [t, r, g, b, opacity] */
  /* BODY is the fire you see the shape of: opaque, orange, creased, going dark red and then to smoke.
     GLOW is drawn additive over its heart: yellow that stacks up to white where the billows pile. */
  var RAMP_BODY  = [[0, 1, 0.92, 0.50, 0], [0.05, 1, 0.86, 0.36, 0.97], [0.28, 1, 0.62, 0.14, 0.97], [0.56, 0.92, 0.33, 0.06, 0.92], [0.80, 0.40, 0.16, 0.07, 0.7], [1, 0.12, 0.10, 0.10, 0]];
  var RAMP_GLOW  = [[0, 1, 0.90, 0.50, 0], [0.05, 1, 0.84, 0.36, 0.62], [0.35, 1, 0.60, 0.12, 0.50], [0.7, 0.9, 0.30, 0.04, 0.22], [1, 0.4, 0.08, 0.02, 0]];
  var RAMP_SMOKE = [[0, 0.46, 0.27, 0.10, 0], [0.10, 0.36, 0.23, 0.12, 0.72], [0.40, 0.17, 0.14, 0.13, 0.64], [1, 0.10, 0.10, 0.11, 0]];
  var RAMP_SURGE = [[0, 1, 0.92, 0.55, 0], [0.08, 1, 0.80, 0.30, 0.9], [0.5, 1, 0.48, 0.10, 0.6], [1, 0.40, 0.10, 0.03, 0]];
  var RAMP_DUST  = [[0, 0.50, 0.42, 0.32, 0], [0.15, 0.44, 0.38, 0.30, 0.42], [1, 0.30, 0.28, 0.26, 0]];
  function applyRamp(R, t, m) {
    var i = 1; while (i < R.length - 1 && R[i][0] < t) i++;
    var A = R[i - 1], B = R[i], k = (t - A[0]) / ((B[0] - A[0]) || 1); if (k < 0) k = 0; else if (k > 1) k = 1;
    m.color.setRGB(A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k, A[3] + (B[3] - A[3]) * k);
    m.opacity = A[4] + (B[4] - A[4]) * k;
  }
  /* one billow: thrown with v, slowed by drag, lifted, grown from s0 to s1, coloured along a ramp;
     `out`/`flare` is a sideways push that starts late — the cap rolling over */
  function billow(o) {
    var m = new THREE.SpriteMaterial({ map: o.tex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, rotation: Math.random() * 6.2832 });
    var s = new THREE.Sprite(m); s.position.copy(o.p); s.scale.setScalar(o.s0);
    var v = o.v, age = 0, delay = o.delay || 0, spin = (Math.random() - 0.5) * (o.spin === undefined ? 0.8 : o.spin), floorY = o.floor;
    s.visible = delay <= 0;
    add(s, o.ttl + delay, function (e, tt, dt) {
      age += dt; var a = age - delay; if (a < 0) return;
      if (!s.visible) s.visible = true;
      var t = a / o.ttl; if (t > 1) t = 1;
      var k = Math.exp(-o.drag * dt); v.x *= k; v.z *= k; v.y = v.y * k + o.lift * dt;
      if (o.out && t > 0.3) { v.x += o.out.x * o.flare * dt; v.z += o.out.z * o.flare * dt; }
      s.position.addScaledVector(v, dt);
      if (floorY !== undefined && s.position.y < floorY) { s.position.y = floorY; if (v.y < 0) v.y = 0; }
      s.scale.setScalar(o.s0 + (o.s1 - o.s0) * (1 - (1 - t) * (1 - t)));
      applyRamp(o.ramp, t, m);
      m.rotation += spin * dt;
    });
  }
  function blastQuality() {
    var t = (typeof Quality !== 'undefined' && Quality.getTier) ? Quality.getTier() : 'high';
    return t === 'potato' ? 0.4 : t === 'low' ? 0.6 : t === 'medium' ? 0.8 : 1;
  }
  var _bDown = null, _bFrom = null;
  function groundBelow(pos) {
    if (typeof World !== 'undefined' && World.rayHit) {
      if (!_bDown) { _bDown = new THREE.Vector3(0, -1, 0); _bFrom = new THREE.Vector3(); }
      _bFrom.set(pos.x, pos.y + 0.4, pos.z);
      var hit = World.rayHit(_bFrom, _bDown, 3.2);
      if (hit && hit.point) return hit.point.y;
    }
    return pos.y <= 2.6 ? 0 : null;                       // open ground, or an airburst: no ring, no scorch
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function explosion(pos, radius, bare) {                  // `bare` (v2.19): no scorch — a mine leaves a crack of its own, for good
    if (!scene || typeof document === 'undefined') return;
    var R = (typeof radius === 'number' && isFinite(radius) && radius > 0) ? radius : 5;      // a mine's blast is called without one
    var T = blastAssets(), q = blastQuality(), big = R >= 4.5, pop = R < 2.5;
    var n = function (c) { return Math.max(1, Math.round(c * q)); };
    var ground = groundBelow(pos), onGround = ground !== null, gy = onGround ? ground : pos.y;
    var c = new THREE.Vector3(pos.x, Math.max(pos.y, gy + (pop ? 0.2 : 0.6)), pos.z), i, a, e, sp, dir;
    var fr = pop ? R * 0.9 : R * 0.5;                                                         // the fireball's own radius
    var d = camera ? camera.position.distanceTo(pos) : 99;

    /* the flash */
    var fm = new THREE.SpriteMaterial({ map: T.soft, color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    var fs = new THREE.Sprite(fm); fs.position.copy(c); fs.scale.setScalar(fr * 1.4);
    add(fs, pop ? 0.16 : 0.22, function (en, t) { en.mesh.scale.setScalar(fr * (1.4 + t * 2.6)); en.mesh.material.opacity = 0.9 * (1 - t) * (1 - t); });

    /* the fire: thrown outward, slowing, rising, cooling — a body you can see the shape of, and a glow in its heart */
    for (i = 0; i < n(pop ? 4 : big ? 11 : 8); i++) {
      a = Math.random() * 6.2832; e = Math.random() * (onGround ? 0.95 : 2.6) - (onGround ? 0.05 : 1.3);
      dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      sp = fr * rnd(2.2, 4.4);
      billow({ tex: T.fire[i % 3], p: c.clone().addScaledVector(dir, fr * 0.12), v: dir.multiplyScalar(sp), drag: 4.2, lift: pop ? 0.6 : rnd(0.5, 1.6),
        s0: fr * 0.7, s1: fr * rnd(1.5, 2.1), ttl: pop ? rnd(0.28, 0.42) : rnd(0.85, 1.35) * (big ? 1.15 : 0.9), ramp: RAMP_BODY, floor: onGround ? gy + 0.15 : undefined });
    }
    for (i = 0; i < n(pop ? 2 : big ? 5 : 4); i++) {
      a = Math.random() * 6.2832; e = Math.random() * 1.2;
      dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      billow({ tex: T.glow[i % 2], additive: true, p: c.clone().addScaledVector(dir, fr * 0.08), v: dir.multiplyScalar(fr * rnd(1.0, 2.2)), drag: 4.2, lift: pop ? 0.6 : rnd(1.6, 2.8),
        s0: fr * 0.6, s1: fr * rnd(1.2, 1.6), ttl: pop ? rnd(0.2, 0.3) : rnd(0.6, 0.95), ramp: RAMP_GLOW, floor: onGround ? gy + 0.15 : undefined });
    }
    /* the smoke that comes out of it */
    for (i = 0; i < n(pop ? 3 : big ? 9 : 6); i++) {
      a = Math.random() * 6.2832; e = Math.random() * 1.3;
      dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      billow({ tex: T.smoke[i % 3], p: c.clone().addScaledVector(dir, fr * rnd(0.1, 0.5)), v: dir.multiplyScalar(fr * rnd(1.0, 2.6)), drag: 2.6, lift: rnd(1.6, 3.4) * (pop ? 0.5 : 1),
        s0: fr * 0.8, s1: fr * rnd(1.9, 2.7), ttl: pop ? rnd(0.7, 1.1) : rnd(2.3, 3.6), delay: pop ? 0.05 : rnd(0.25, 0.7), ramp: RAMP_SMOKE, floor: onGround ? gy + 0.2 : undefined });
    }
    /* the mushroom: a stem of fire and smoke, and a cap that rolls outward at the top */
    if (big) {
      var H = R * rnd(1.0, 1.2);                                                              // how high the cap stands
      for (i = 0; i < n(5); i++) {
        billow({ tex: T.fire[i % 3], p: c.clone().add(new THREE.Vector3(rnd(-0.3, 0.3) * fr, 0, rnd(-0.3, 0.3) * fr)), v: new THREE.Vector3(0, H * rnd(1.3, 2.9), 0), drag: 3.0, lift: 1.5,
          s0: fr * 0.7, s1: fr * rnd(1.0, 1.35), ttl: rnd(1.0, 1.5), delay: i * 0.04, ramp: RAMP_BODY });
        billow({ tex: T.smoke[i % 3], p: c.clone().add(new THREE.Vector3(rnd(-0.3, 0.3) * fr, 0, rnd(-0.3, 0.3) * fr)), v: new THREE.Vector3(0, H * rnd(1.0, 2.6), 0), drag: 3.0, lift: 1.8,
          s0: fr * 0.7, s1: fr * rnd(1.2, 1.6), ttl: rnd(2.6, 3.8), delay: 0.3 + i * 0.07, ramp: RAMP_SMOKE });
      }
      var nc = n(8);
      for (i = 0; i < nc; i++) {
        a = (i / nc) * 6.2832 + rnd(-0.3, 0.3);
        var out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), kind = i % 5;               // three of five are fire, one its glow, one smoke
        billow({ tex: kind === 4 ? T.smoke[i % 3] : kind === 3 ? T.glow[i % 2] : T.fire[i % 3], additive: kind === 3, p: c.clone().addScaledVector(out, fr * 0.2), v: new THREE.Vector3(out.x * fr * 0.5, H * 3.05, out.z * fr * 0.5), drag: 3.0, lift: 1.2,
          out: out, flare: fr * rnd(1.8, 2.8), s0: fr * 0.75, s1: fr * rnd(1.6, 2.2), ttl: kind === 4 ? rnd(2.8, 4.0) : kind === 3 ? rnd(0.9, 1.2) : rnd(1.5, 2.1), delay: kind === 4 ? 0.3 : 0.05,
          ramp: kind === 4 ? RAMP_SMOKE : kind === 3 ? RAMP_GLOW : RAMP_BODY });
      }
    }
    /* along the ground: the ring, the fire behind it, dust, and the scorch */
    if (onGround && !pop) {
      var rm = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      var ring = new THREE.Mesh(ringGeo, rm); ring.userData.sharedGeo = true; ring.position.set(pos.x, gy + 0.08, pos.z); ring.scale.setScalar(0.4);
      add(ring, 0.36, function (en, t) { var g2 = 1 - (1 - t) * (1 - t); en.mesh.scale.set(0.4 + g2 * R * 1.5, 1, 0.4 + g2 * R * 1.5); en.mesh.material.opacity = 0.5 * (1 - t) * (1 - t); });
      for (i = 0; i < n(big ? 7 : 5); i++) {
        a = (i / Math.max(1, n(big ? 7 : 5))) * 6.2832 + rnd(-0.35, 0.35);
        dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        billow({ tex: T.glow[i % 2], additive: true, p: new THREE.Vector3(pos.x, gy + fr * 0.22, pos.z), v: dir.clone().multiplyScalar(R * rnd(2.6, 3.8)), drag: 3.6, lift: 0.5,
          s0: fr * 0.4, s1: fr * rnd(0.8, 1.1), ttl: rnd(0.6, 1.0), ramp: RAMP_SURGE, floor: gy + fr * 0.2 });
        billow({ tex: T.smoke[(i + 1) % 3], p: new THREE.Vector3(pos.x, gy + fr * 0.2, pos.z), v: dir.multiplyScalar(R * rnd(2.9, 4.2)), drag: 3.2, lift: 0.7,
          s0: fr * 0.4, s1: fr * rnd(1.0, 1.4), ttl: rnd(1.5, 2.4), delay: 0.08, ramp: RAMP_DUST, floor: gy + fr * 0.25 });
      }
      if (!bare) {
        var sm = new THREE.MeshBasicMaterial({ map: T.smoke[0], color: 0x070605, transparent: true, opacity: 0.0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
        var scorch = new THREE.Mesh(flatGeo, sm); scorch.userData.sharedGeo = true; scorch.position.set(pos.x, gy + 0.03, pos.z); scorch.rotation.y = Math.random() * 6.2832; scorch.scale.set(fr * 1.25, 1, fr * 1.25);
        add(scorch, 16, function (en, t) { en.mesh.material.opacity = 0.78 * Math.min(1, t * 40) * (t > 0.7 ? (1 - t) / 0.3 : 1); });
      }
    }
    /* embers: one cloud of points, thrown and falling */
    if (!pop) {
      var ne = Math.max(6, Math.round((big ? 34 : 18) * q)), P = new Float32Array(ne * 3), V = [];
      for (i = 0; i < ne; i++) {
        a = Math.random() * 6.2832; e = rnd(0.25, 1.45); sp = rnd(5, 15) * Math.sqrt(Math.min(1.4, R / 7));
        P[i * 3] = c.x; P[i * 3 + 1] = c.y; P[i * 3 + 2] = c.z;
        V.push(Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp);
      }
      var eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(P, 3));
      var pm = new THREE.PointsMaterial({ map: T.soft, color: 0xffb648, size: 0.34, sizeAttenuation: true, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending });
      var pts = new THREE.Points(eg, pm); pts.frustumCulled = false;
      add(pts, 1.5, function (en, t, dt) {
        for (var k = 0; k < ne; k++) {
          V[k * 3 + 1] -= 9.8 * dt;
          P[k * 3] += V[k * 3] * dt; P[k * 3 + 1] += V[k * 3 + 1] * dt; P[k * 3 + 2] += V[k * 3 + 2] * dt;
          if (onGround && P[k * 3 + 1] < gy + 0.05) { P[k * 3 + 1] = gy + 0.05; V[k * 3] *= 0.5; V[k * 3 + 1] *= -0.25; V[k * 3 + 2] *= 0.5; }
        }
        eg.attributes.position.needsUpdate = true;
        pm.opacity = t < 0.5 ? 1 : (1 - t) * 2; pm.color.setRGB(1, 0.71 - t * 0.4, 0.28 - t * 0.22);
      });
    }
    /* the warm light on everything near, and on the lens */
    if (!blastLight) blastLight = new THREE.PointLight(0xffc452, 0, 30, 2);
    if (blastLight.parent !== scene) scene.add(blastLight);
    blastLight.position.set(c.x, c.y + (pop ? 0.3 : fr * 0.6), c.z); blastLight.distance = Math.max(8, R * 3.4);
    blastLightI = pop ? 2.2 : 3.4 + Math.min(2.2, R * 0.22); blastLightT = pop ? 0.2 : 0.55; blastLight.userData.t0 = blastLightT;
    blastLight.intensity = blastLightI;
    if (!pop) glowAmt = Math.max(glowAmt, Math.max(0, 1 - d / (R * 3.5 + 6)) * 0.55);
    shake(Math.max(0, 0.6 - d * 0.02));
  }
  /* the pooled light fades; the lens glow fades (called from update) */
  function updateBlast(dt) {
    if (blastLight && blastLightT > 0) {
      blastLightT -= dt;
      var k = Math.max(0, blastLightT / (blastLight.userData.t0 || 0.55));
      blastLight.intensity = blastLightI * k * k;
      blastLight.color.setRGB(1, 0.5 + 0.27 * k, 0.12 + 0.2 * k);                              // yellow going to orange as it dies
    }
    if (glowAmt > 0.004 || (glowEl && glowEl.style.opacity !== '0')) {
      if (!glowEl && typeof document !== 'undefined' && document.body && document.body.appendChild) {
        glowEl = document.createElement('div'); glowEl.id = 'blast-glow';
        glowEl.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:6;pointer-events:none;opacity:0;mix-blend-mode:screen;' +
          'background:radial-gradient(ellipse at center,rgba(255,214,120,.16) 0%,rgba(255,170,60,.42) 62%,rgba(255,120,30,.72) 100%)';
        document.body.appendChild(glowEl);
      }
      glowAmt = glowAmt > 0.004 ? glowAmt * Math.exp(-3.6 * dt) : 0;
      if (glowEl) glowEl.style.opacity = glowAmt > 0.004 ? glowAmt.toFixed(3) : '0';
    }
  }

  // Smoke grenade cloud — vision denial, ~12 s
  function smokeCloud(pos, dur) {
    for (var i = 0; i < 22; i++) {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xb9bec4, transparent: true, opacity: 0, depthWrite: false }));
      s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 3.4, 0.4 + Math.random() * 2.6, (Math.random() - 0.5) * 3.4));
      s.scale.setScalar(0.5);
      var drift = new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.06, (Math.random() - 0.5) * 0.25);
      (function (dr) {
        add(s, dur, function (e, t, dt) {
          e.mesh.position.addScaledVector(dr, dt);
          var grow = Math.min(1, t * 6);
          var fade = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
          e.mesh.scale.setScalar(0.5 + grow * 3.6);
          e.mesh.material.opacity = 0.86 * grow * fade;
        });
      })(drift);
    }
  }

  function shake(amt) { shakeAmt = Math.min(0.7, shakeAmt + amt); }
  function applyShake(cam) {
    if (shakeAmt <= 0.001) { shakeAmt = 0; return; }
    cam.position.x += (Math.random() - 0.5) * shakeAmt * 0.22;
    cam.position.y += (Math.random() - 0.5) * shakeAmt * 0.22;
    shakeAmt *= 0.86;
  }

  function update(dt) {
    fxClock += dt; if (later.length) runLater();   // v2.22: rounds arriving
    updateJets(dt);         // v2.22: the flamethrower
    updatePings();          // v9.11: team pings fade on the same clock
    updateFireZones(dt);    // v1.0b
    updateBlast(dt);        // v2.18: the blast's light and lens glow
    for (var i = live.length - 1; i >= 0; i--) {
      var e = live[i];
      e.life += dt;
      var t = e.life / e.ttl;
      if (t >= 1) {
        scene.remove(e.mesh);
        if (e.mesh.geometry && !e.mesh.userData.sharedGeo) e.mesh.geometry.dispose();
        /* v1.0z: never dispose a SHARED material — disposing sparkMat on every
           spark forced the shader program to be rebuilt on the next impact,
           dozens of times a second in a fight */
        if (e.mesh.material && e.mesh.material.dispose && !e.mesh.userData.sharedMat) e.mesh.material.dispose();
        /* v15.0: a GROUP effect (the helicopter) owns its children's buffers. */
        if (e.mesh.isGroup) e.mesh.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material && o.material.dispose) o.material.dispose();
        });
        live.splice(i, 1);
      } else if (e.update) e.update(e, t, dt);
    }
  }

  // ------- HUD feedback (DOM) -------
  var vignetteEl, flashEl, indEl, hitEl;
  function initDOM() {
    vignetteEl = document.getElementById('damage-vignette');
    flashEl = document.getElementById('flash-overlay');
    indEl = document.getElementById('dmg-indicator');
    hitEl = document.getElementById('hitmarker');
  }
  var vignetteT = null;
  /* ===== v10.10 NUKE STRIKE EFFECT =====

     Ten seconds of repeated explosions inside the target circle, plus a screen
     overlay and continuous shake. Driven by a single interval that is stored
     and cleared, NOT by scheduling 20 timeouts up front — a match can end, a
     player can disconnect, or a second nuke can land mid-strike, and 20 loose
     timeouts would keep firing into a torn-down scene. One handle, one clear.

     Purely cosmetic. The kills come from the server tick in
     server/lib/nuke.js, so a client that never renders this still dies in the
     circle, and a client that renders it does not get to decide who died. */
  function empBlast(d) {
    if (!d) return;
    var o = new THREE.Vector3(d.x || 0, (d.y || 1) - 0.6, d.z || 0);
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 40),
      new THREE.MeshBasicMaterial({ color: 0x51d0e8, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(o);
    add(ring, 1.1, function (e, t) {
      e.mesh.scale.setScalar(1 + t * 40);
      e.mesh.material.opacity = 0.85 * (1 - t);
    });
    var fl = new THREE.PointLight(0x51d0e8, 2.5, 18, 2);
    fl.position.copy(o).add(new THREE.Vector3(0, 1.2, 0)); scene.add(fl);
    add(fl, 0.5, function (e, t) { e.mesh.intensity = 2.5 * (1 - t); });
    (d.mines || []).forEach(function (m) {
      var p = new THREE.Vector3(m.x, m.y + 0.1, m.z);
      for (var i = 0; i < 6; i++) {
        var sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05),
          new THREE.MeshBasicMaterial({ color: i % 2 ? 0x51d0e8 : 0xffffff }));
        sp.position.copy(p);
        var vx = (Math.random() - 0.5) * 3, vy = 1.5 + Math.random() * 2.5, vz = (Math.random() - 0.5) * 3;
        (function (a, b, c) {
          add(sp, 0.6, function (e, t, dt) {
            e.mesh.position.x += a * dt; e.mesh.position.z += c * dt;
            e.mesh.position.y += (b - t * 8) * dt;
          });
        })(vx, vy, vz);
      }
    });
    var dd = camera ? camera.position.distanceTo(o) : 99;
    shake(Math.max(0, 0.25 - dd * 0.01));
  }

  /* ===== v2.3 - THE RECON FLARE: a streak up, then a bright burst that hangs ===== */
  var flareMat = new THREE.SpriteMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  function reconFlare(from, top, fuseSec) {
    var s = new THREE.Sprite(flareMat); s.userData.sharedMat = true; s.scale.set(0.5, 0.5, 1); s.position.copy(from);
    var y0 = from.y, dur = Math.max(0.5, fuseSec || 3);
    add(s, dur, function (e, t) { e.mesh.position.y = y0 + top * Math.min(1, t * 1.15); if (Math.random() < 0.5) { var p = new THREE.Sprite(puffMat); p.userData.sharedMat = true; p.scale.set(0.6, 0.6, 1); p.position.copy(e.mesh.position); add(p, 0.6, function (e2, t2) { e2.mesh.scale.setScalar(0.6 + t2 * 1.2); }); } });
  }
  function reconBurst(at) {
    var s = new THREE.Sprite(flareMat); s.userData.sharedMat = true; s.position.copy(at); s.scale.set(2, 2, 1);
    add(s, 6, function (e, t) { var k = t < 0.1 ? 2 + t * 60 : 8 - t * 5; e.mesh.scale.set(k, k, 1); });
    for (var i = 0; i < 10; i++) { var p = new THREE.Sprite(puffMat); p.userData.sharedMat = true; p.position.copy(at); var a = i / 10 * Math.PI * 2; p.scale.set(1, 1, 1); (function (pp, ang) { add(pp, 2.5, function (e, t) { e.mesh.position.set(at.x + Math.cos(ang) * t * 9, at.y - t * 4, at.z + Math.sin(ang) * t * 9); e.mesh.scale.setScalar(1 + t * 2); }); })(p, a); }
  }
  /* ===== v2.19 - FIRE =====
     Rahul: "The blast animation is top notch, make similar ones for mines
     blast and mortal fire as well ... the fire should be real."

     What was here: a molotov's fire was twelve plain orange squares bobbing
     on the spot and four grey ones; a flamethrower's fire zone was a flat
     orange disc with forty-four upright orange rectangles around its rim.

     Now a fire is built from the same painted billows as the blast, and it
     BURNS rather than plays once:
       flames   tongues that start wide and bright at the ground, rise, narrow
                and cool — white-yellow, yellow, orange, red — over and over
                for as long as it burns, thickest in the middle
       glow     additive heat at the base, so the heart of it is white-yellow
       smoke    dark billows that leave the top and lean with the wind, and
                go on rising for a few seconds after the last flame
       embers   sparks carried up on the heat
       ground   the floor under it lit orange, a faint line at the edge of the
                ground that will burn you, and one warm flickering lamp
       an opening SPLASH for a bottle: fire thrown out along the ground from
       where it broke.
     It comes up over a third of a second and dies down over the last second
     and a bit; the black patch it leaves is the server's (Marks).

     Cost. A fire owns a FIXED set of sprites and re-uses them — a tongue that
     has burnt out is the next tongue — so a burning fire allocates nothing.
     A molotov is about 52 sprites, a 20 m fire zone 184, counted down by the
     quality tier (40% on POTATO). The lamp is ONE, pooled, and stands at
     whichever fire is nearest the camera. */
  var RAMP_FLAME  = [[0, 1, 0.95, 0.66, 0], [0.10, 1, 0.86, 0.38, 0.96], [0.42, 1, 0.58, 0.13, 0.92], [0.78, 0.80, 0.24, 0.05, 0.6], [1, 0.28, 0.08, 0.04, 0]];
  var RAMP_FGLOW  = [[0, 1, 0.88, 0.5, 0], [0.12, 1, 0.80, 0.32, 0.6], [0.55, 1, 0.52, 0.10, 0.4], [1, 0.7, 0.16, 0.02, 0]];
  var RAMP_FSMOKE = [[0, 0.34, 0.20, 0.10, 0], [0.14, 0.20, 0.15, 0.12, 0.58], [0.55, 0.11, 0.10, 0.10, 0.46], [1, 0.07, 0.07, 0.08, 0]];
  var RAMP_DIRT   = [[0, 0.30, 0.24, 0.17, 0], [0.06, 0.34, 0.27, 0.19, 0.95], [0.5, 0.33, 0.28, 0.21, 0.8], [1, 0.36, 0.32, 0.27, 0]];
  var fires = [], fireZones = {}, fireLight = null, fireSeq = 0;
  /* v2.20: a VEHICLE on fire. The fire is the shape of the thing that is burning: flames out of the
     windows and round the sides of the hull (they are drawn just outside it, or the body would hide
     them), flames along the roof, and black smoke off the top — the tell that the next blast sends it up.
     Local frame: the group is turned with the vehicle, x across it, z along it. */
  function hullSpawn(F, P, H) {
    var z = F.size, x, zz, y, sc;
    P.age = 0; P.on = true; P.s.visible = true;
    if (P.kind === 2) {
      var cs = Math.cos(F.grp.rotation.y), sn = Math.sin(F.grp.rotation.y), wx = 0.6 + rnd(-0.3, 0.3), wz = 0.3 + rnd(-0.3, 0.3);
      P.s.position.set(rnd(-H.hw, H.hw) * 0.8, H.top + z * rnd(0.5, 1.5), rnd(-H.hl, H.hl) * 0.85);
      P.vx = wx * cs - wz * sn; P.vz = wx * sn + wz * cs; P.vy = rnd(2.0, 3.4) * (0.7 + z * 0.3);      // the same wind as every other smoke on the map
      P.ttl = rnd(2.8, 4.4); P.s0 = z * rnd(1.1, 1.5); P.s1 = z * rnd(3.0, 4.2); P.asp = 1; P.m.rotation = Math.random() * 6.2832; P.spin = rnd(-0.5, 0.5);
      return;
    }
    if (Math.random() < 0.6) {                                                    // out of the windows, round the sides
      var e = 0.24, u = Math.random() * 4 * (H.hw + H.hl);
      if (u < 2 * H.hl) { x = H.hw + e; zz = u - H.hl; }
      else if (u < 4 * H.hl) { x = -(H.hw + e); zz = u - 3 * H.hl; }
      else if (u < 4 * H.hl + 2 * H.hw) { zz = H.hl + e; x = u - 4 * H.hl - H.hw; }
      else { zz = -(H.hl + e); x = u - 4 * H.hl - 3 * H.hw; }
      y = H.top * rnd(0.28, 0.66); sc = rnd(0.72, 1.05);
    } else { x = rnd(-H.hw, H.hw) * 0.8; zz = rnd(-H.hl, H.hl) * 0.9; y = H.top * rnd(0.86, 1.0); sc = rnd(0.9, 1.3); }   // along the roof
    if (P.kind === 0) {
      P.s.position.set(x, y + z * sc * 0.35, zz);
      P.vx = rnd(-0.25, 0.25); P.vz = rnd(-0.25, 0.25); P.vy = z * sc * rnd(1.3, 2.4);
      P.ttl = rnd(0.5, 0.95); P.s0 = z * sc * rnd(1.2, 1.6); P.s1 = z * sc * rnd(0.45, 0.7); P.asp = rnd(1.3, 1.75);
      P.m.rotation = rnd(-0.3, 0.3); P.spin = rnd(-0.5, 0.5);
    } else {
      P.s.position.set(x, y + z * sc * 0.2, zz);
      P.vx = rnd(-0.2, 0.2); P.vz = rnd(-0.2, 0.2); P.vy = z * sc * rnd(0.5, 1.1);
      P.ttl = rnd(0.4, 0.8); P.s0 = z * sc * rnd(1.5, 2.1); P.s1 = z * sc * rnd(0.8, 1.2); P.asp = rnd(0.7, 1.05);
      P.m.rotation = rnd(-0.5, 0.5); P.spin = rnd(-0.8, 0.8);
    }
  }
  function fireSpawn(F, P) {
    if (F.hull) return hullSpawn(F, P, F.hull);
    var R = F.R, z = F.size, a = Math.random() * 6.2832, rr, sc;
    P.age = 0; P.on = true; P.s.visible = true;
    if (P.kind === 2) {                                                         // smoke: leaves the top, leans with the wind
      rr = R * 0.72 * Math.sqrt(Math.random());
      P.s.position.set(Math.cos(a) * rr, z * rnd(1.0, 1.9), Math.sin(a) * rr);
      P.vx = 0.55 + rnd(-0.3, 0.3); P.vz = 0.28 + rnd(-0.3, 0.3); P.vy = rnd(1.5, 2.9) * (0.7 + z * 0.3);
      P.ttl = rnd(2.2, 3.8); P.s0 = z * rnd(0.9, 1.3); P.s1 = z * rnd(2.4, 3.4); P.asp = 1; P.m.rotation = a; P.spin = rnd(-0.5, 0.5);
      return;
    }
    rr = R * 0.9 * Math.pow(Math.random(), R > 8 ? 0.5 : 0.85);                 // a small fire is thickest in the middle
    sc = (1.3 - 0.55 * (rr / R)) * rnd(0.85, 1.15);
    if (P.kind === 0) {                                                         // a tongue of flame: wide at the foot, narrowing as it climbs
      P.s.position.set(Math.cos(a) * rr, z * sc * 0.5, Math.sin(a) * rr);
      P.vx = rnd(-0.3, 0.3); P.vz = rnd(-0.3, 0.3); P.vy = z * sc * rnd(1.3, 2.4);
      P.ttl = rnd(0.5, 0.95); P.s0 = z * sc * rnd(1.25, 1.65); P.s1 = z * sc * rnd(0.45, 0.7); P.asp = rnd(1.3, 1.75);
      P.m.rotation = rnd(-0.3, 0.3); P.spin = rnd(-0.5, 0.5);
    } else {                                                                    // the bed of it: low, wide, white-yellow
      P.s.position.set(Math.cos(a) * rr * 0.8, z * sc * 0.32, Math.sin(a) * rr * 0.8);
      P.vx = rnd(-0.2, 0.2); P.vz = rnd(-0.2, 0.2); P.vy = z * sc * rnd(0.5, 1.1);
      P.ttl = rnd(0.4, 0.8); P.s0 = z * sc * rnd(1.6, 2.2); P.s1 = z * sc * rnd(0.8, 1.2); P.asp = rnd(0.7, 1.05);
      P.m.rotation = rnd(-0.5, 0.5); P.spin = rnd(-0.8, 0.8);
    }
  }
  /* a fire `radius` metres across the ground at `pos`, burning for `sec`. Returns its handle (fireStop puts it out early).
     opt (v2.20, a vehicle on fire): `bare` leaves out the lit ground and the edge line, which mark ground that will
     burn YOU — a burning car's does not. `hull` { hw, hl, top, ry } makes it the fire OF a vehicle that size standing
     at `pos` (its base, exactly: no ray is cast — it would land on the vehicle's own roof); `k` thins it out (what is
     left burning on a wreck). `lift` raises an ordinary fire. */
  function fire(pos, radius, sec, opt) {
    if (!scene || typeof document === 'undefined') return null;
    opt = opt || {};
    var H = opt.hull || null;
    var T = blastAssets(), q = blastQuality() * (opt.k || 1), R = H ? Math.max(H.hw, H.hl) : Math.max(0.8, radius || 3), area = H ? (2 * H.hw + 0.6) * 2 * H.hl : R * R, i, k;
    var gy = H ? pos.y : groundBelow(pos); if (gy === null) gy = pos.y;
    gy += opt.lift || 0;
    var F = { id: ++fireSeq, R: R, size: H ? Math.max(1, Math.min(1.75, 0.8 + H.top * 0.27)) : Math.max(0.8, Math.min(3.4, 0.75 + R * 0.15)), age: 0, dur: Math.max(0.4, sec || 5), k: 0,
      parts: [], grp: new THREE.Group(), glow: null, ring: null, pts: null, eP: null, eV: null, eA: null, ne: 0, hull: H, lod: 0, d: 0 };
    F.grp.position.set(pos.x, gy, pos.z);
    if (H) F.grp.rotation.y = H.ry || 0;
    var counts = H ? [Math.max(6, Math.round(Math.min(34, 8 + area * 0.8) * q)), Math.max(3, Math.round(Math.min(12, 4 + area * 0.26) * q)), Math.max(3, Math.round(Math.min(13, 5 + area * 0.26) * q))]
      : [Math.max(5, Math.round(Math.min(110, 9 + area * 1.0) * q)), Math.max(3, Math.round(Math.min(34, 4 + area * 0.36) * q)), Math.max(2, Math.round(Math.min(40, 4 + area * 0.3) * q))];
    for (k = 0; k < 3; k++) for (i = 0; i < counts[k]; i++) {
      var m = new THREE.SpriteMaterial({ map: k === 0 ? (i % 2 ? T.glow[(i >> 1) % 2] : T.fire[(i >> 1) % 3]) : k === 1 ? T.glow[i % 2] : T.smoke[i % 3], color: 0xffffff,   /* half the tongues are clean flame, half have the blast's dark folds in them */ transparent: true, opacity: 0, depthWrite: false,
        blending: k === 1 ? THREE.AdditiveBlending : THREE.NormalBlending });
      var sp = new THREE.Sprite(m); sp.visible = false; F.grp.add(sp);
      /* `wait`: they do not all start on the same frame, or the fire would pulse */
      F.parts.push({ s: sp, m: m, kind: k, slot: i / counts[k], ramp: k === 0 ? RAMP_FLAME : k === 1 ? RAMP_FGLOW : RAMP_FSMOKE, on: false, age: 0, ttl: 1, wait: Math.random() * (k === 2 ? 1.2 : 0.5),
        vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, asp: 1, spin: 0 });
    }
    var gm = new THREE.MeshBasicMaterial({ map: T.soft, color: 0xff6a1c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    F.glow = new THREE.Mesh(flatGeo, gm); F.glow.position.y = 0.05; F.glow.scale.set(R * 1.3, 1, R * 1.3); F.grp.add(F.glow);
    if (opt.bare) F.glow.visible = false;
    if (R >= 2.5 && !opt.bare) {
      var rm = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      F.ring = new THREE.Mesh(ringGeo, rm); F.ring.position.y = 0.07; F.ring.scale.set(R, 1, R); F.grp.add(F.ring);
    }
    F.ne = Math.max(4, Math.round(Math.min(48, 6 + R * 2.6) * q));
    F.eP = new Float32Array(F.ne * 3); F.eV = new Float32Array(F.ne * 3); F.eA = new Float32Array(F.ne * 2);
    for (i = 0; i < F.ne; i++) { F.eP[i * 3 + 1] = -50; F.eA[i * 2] = 1; F.eA[i * 2 + 1] = Math.random() * 0.9; }
    var eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.BufferAttribute(F.eP, 3));
    F.pts = new THREE.Points(eg, new THREE.PointsMaterial({ map: T.soft, color: 0xffa23c, size: 0.2, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
    F.pts.frustumCulled = false; F.grp.add(F.pts);
    scene.add(F.grp);
    fires.push(F);
    return F;
  }
  function fireStop(F) { if (F && F.dur > F.age + 0.7) F.dur = F.age + 0.7; }
  function fireFree(F) {
    if (F.grp.parent) F.grp.parent.remove(F.grp);
    for (var i = 0; i < F.parts.length; i++) F.parts[i].m.dispose();
    F.glow.material.dispose(); if (F.ring) F.ring.material.dispose();
    F.pts.geometry.dispose(); F.pts.material.dispose();
  }
  /* v2.20: vehicles burn until something blows them up, so there can be many of them alight at once. One
     budget, like the wreck smoke: the six nearest burn in full, the next eight with every other sprite, and
     anything past that — or past 160 m — is remembered and not drawn until you come nearer. */
  var fireScan = 0;
  function updateFires(dt) {
    if (!fires.length) { if (fireLight && fireLight.intensity !== 0) fireLight.intensity = 0; return; }
    var now = performance.now() * 0.001, near = null, nd = 1e9, i, j;
    fireScan -= dt;
    if (fireScan <= 0 && camera) {
      fireScan = 0.5;
      var hs = [];
      for (i = 0; i < fires.length; i++) if (fires[i].hull) { var hx = fires[i].grp.position.x - camera.position.x, hz = fires[i].grp.position.z - camera.position.z; fires[i].d = hx * hx + hz * hz; hs.push(fires[i]); }
      if (hs.length > 1) hs.sort(function (a, b) { return a.d - b.d; });
      for (i = 0; i < hs.length; i++) hs[i].lod = hs[i].d > 160 * 160 || i >= 14 ? 2 : i >= 6 ? 1 : 0;
    }
    for (i = fires.length - 1; i >= 0; i--) {
      var F = fires[i]; F.age += dt;
      var left = F.dur - F.age, burning = left > 0, alive = 0;
      var k = Math.min(1, F.age / 0.35) * (left < 1.3 ? Math.max(0, left / 1.3) : 1);
      F.k = k;
      if (F.follow) { var fp = F.follow(); if (fp) F.grp.position.set(fp.x, fp.y, fp.z); }   /* v2.22: a body on fire carries it */
      if (F.hull) {
        F.grp.visible = F.lod !== 2;
        if (F.lod === 2) { if (!burning && left < -1.8) { fireFree(F); fires.splice(i, 1); } continue; }
      }
      for (j = 0; j < F.parts.length; j++) {
        var P = F.parts[j];
        if (F.lod === 1 && (j & 1)) { if (P.on) { P.on = false; P.s.visible = false; } continue; }
        if (P.wait > 0) { P.wait -= dt; if (burning) alive++; continue; }
        P.age += dt;
        if (!P.on || P.age >= P.ttl) {
          if (burning && P.slot < k + 0.02) fireSpawn(F, P);
          else { if (P.on) { P.on = false; P.s.visible = false; } continue; }
        }
        alive++;
        var t = P.age / P.ttl, sz = P.s0 + (P.s1 - P.s0) * (P.kind === 2 ? 1 - (1 - t) * (1 - t) : t);
        P.s.position.x += P.vx * dt; P.s.position.y += P.vy * dt; P.s.position.z += P.vz * dt;
        P.s.scale.set(sz, sz * P.asp, 1);
        applyRamp(P.ramp, t, P.m);
        P.m.rotation += P.spin * dt;
      }
      F.glow.material.opacity = 0.3 * k * (0.8 + 0.2 * Math.sin(now * 11 + F.id * 1.7));
      if (F.ring) F.ring.material.opacity = 0.34 * k;
      /* embers: carried up, wandering, re-lit at the ground while it burns */
      for (j = 0; j < F.ne; j++) {
        var o = j * 3; F.eA[j * 2 + 1] += dt;
        if (F.eA[j * 2 + 1] >= F.eA[j * 2]) {
          if (!burning || Math.random() > k) { F.eP[o + 1] = -50; continue; }
          if (F.hull) { F.eP[o] = rnd(-F.hull.hw, F.hull.hw); F.eP[o + 1] = F.hull.top * rnd(0.4, 1.1); F.eP[o + 2] = rnd(-F.hull.hl, F.hull.hl); }
          else { var ea = Math.random() * 6.2832, er = F.R * 0.85 * Math.sqrt(Math.random());
            F.eP[o] = Math.cos(ea) * er; F.eP[o + 1] = 0.3 + Math.random() * F.size; F.eP[o + 2] = Math.sin(ea) * er; }
          F.eV[o] = rnd(-0.7, 0.9); F.eV[o + 1] = rnd(2.2, 5.2); F.eV[o + 2] = rnd(-0.7, 0.9);
          F.eA[j * 2] = rnd(0.8, 1.7); F.eA[j * 2 + 1] = 0;
        }
        F.eV[o] += rnd(-2.2, 2.2) * dt; F.eV[o + 2] += rnd(-2.2, 2.2) * dt;
        F.eP[o] += F.eV[o] * dt; F.eP[o + 1] += F.eV[o + 1] * dt; F.eP[o + 2] += F.eV[o + 2] * dt;
      }
      F.pts.geometry.attributes.position.needsUpdate = true;
      if (!burning && alive === 0 && left < -1.8) { fireFree(F); fires.splice(i, 1); continue; }
      if (camera && k > 0.02) { var d = camera.position.distanceTo(F.grp.position) - F.R; if (d < nd) { nd = d; near = F; } }
    }
    /* the one lamp stands at the nearest fire */
    if (near && nd < 70) {
      if (!fireLight) fireLight = new THREE.PointLight(0xff8a30, 0, 20, 2);
      if (fireLight.parent !== scene) scene.add(fireLight);
      fireLight.position.set(near.grp.position.x, near.grp.position.y + 1.2 + near.size * 0.6, near.grp.position.z);
      fireLight.distance = Math.max(9, Math.min(34, near.R * 2.6));
      fireLight.intensity = (1.5 + Math.min(1.1, near.R * 0.06)) * near.k * (0.8 + 0.14 * Math.sin(now * 13.1) + 0.06 * Math.sin(now * 31.7));
    } else if (fireLight) fireLight.intensity = 0;
  }
  /* a bottle breaking: fire thrown out along the ground from the point, a flash, and up */
  function fireSplash(pos, radius) {
    if (!scene || typeof document === 'undefined') return;
    var T = blastAssets(), q = blastQuality(), R = Math.max(1.5, radius || 4.6), gy = groundBelow(pos); if (gy === null) gy = pos.y;
    var c = new THREE.Vector3(pos.x, gy + 0.35, pos.z), n = Math.max(3, Math.round(8 * q)), i, a, dir;
    var fm = new THREE.SpriteMaterial({ map: T.soft, color: 0xffc468, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
    var fs = new THREE.Sprite(fm); fs.position.copy(c); fs.scale.setScalar(R * 0.5);
    add(fs, 0.2, function (en, t) { en.mesh.scale.setScalar(R * (0.5 + t * 1.1)); en.mesh.material.opacity = 0.85 * (1 - t) * (1 - t); });
    for (i = 0; i < n; i++) {
      a = (i / n) * 6.2832 + rnd(-0.3, 0.3); dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      billow({ tex: T.glow[i % 2], additive: true, p: c.clone(), v: new THREE.Vector3(dir.x * R * rnd(2.4, 3.6), rnd(0.4, 1.4), dir.z * R * rnd(2.4, 3.6)), drag: 4.0, lift: 0.8,
        s0: R * 0.16, s1: R * rnd(0.34, 0.5), ttl: rnd(0.45, 0.75), ramp: RAMP_SURGE, floor: gy + 0.2 });
      if (i % 2 === 0) billow({ tex: T.fire[i % 3], p: c.clone(), v: new THREE.Vector3(dir.x * R * 1.1, rnd(2.6, 5.2), dir.z * R * 1.1), drag: 3.2, lift: 1.0,
        s0: R * 0.2, s1: R * rnd(0.4, 0.58), ttl: rnd(0.5, 0.8), ramp: RAMP_BODY, floor: gy + 0.2 });
    }
    if (!blastLight) blastLight = new THREE.PointLight(0xffc452, 0, 30, 2);
    if (blastLight.parent !== scene) scene.add(blastLight);
    if (blastLightT <= 0.05) { blastLight.position.set(c.x, c.y + 0.8, c.z); blastLight.distance = Math.max(8, R * 3); blastLightI = 2.6; blastLightT = 0.3; blastLight.userData.t0 = 0.3; blastLight.intensity = blastLightI; }
  }
  /* The old name, kept for its callers. Anything smaller than a campfire is the lick of flame where a
     flamethrower's stream lands, drawn many times a second: two billows, not a fire. */
  function groundFire(pos, radius, sec) {
    if (!scene || typeof document === 'undefined') return null;
    if (!(radius >= 1.2)) {
      var T = blastAssets(), z = Math.max(0.5, (radius || 0.7) * 1.1), c = new THREE.Vector3(pos.x, pos.y + 0.15, pos.z);
      billow({ tex: T.fire[(Math.random() * 3) | 0], p: c, v: new THREE.Vector3(rnd(-0.4, 0.4), rnd(1.2, 2.4), rnd(-0.4, 0.4)), drag: 1.5, lift: 1.2, s0: z, s1: z * 0.5, ttl: Math.max(0.25, sec || 0.35), ramp: RAMP_FLAME });
      billow({ tex: T.glow[(Math.random() * 2) | 0], additive: true, p: c.clone(), v: new THREE.Vector3(0, 0.8, 0), drag: 1.5, lift: 0.6, s0: z * 1.2, s1: z * 0.6, ttl: Math.max(0.2, (sec || 0.35) * 0.8), ramp: RAMP_FGLOW });
      return null;
    }
    return fire(pos, radius, sec);
  }
  /* ===== v2.19 - A MINE =====
     Rahul: "Mine should be a huge blast where the land should show a crack."
     The blast is the v2.18 one at its largest — fireball, stem and cap — and
     because this one comes OUT OF THE GROUND it brings the ground with it: a
     column of earth thrown straight up that falls back, clods you can watch
     land, and dust rolling out low in every direction. The crack it leaves is
     the server's (Marks): it is still there at the end of the match. */
  var clodGeo = null, clodMat = null;
  function mineBlast(pos) {
    if (!scene || typeof document === 'undefined') return;
    var R = 11;
    explosion(pos, R, true);
    var T = blastAssets(), q = blastQuality(), gy = groundBelow(pos); if (gy === null) gy = pos.y;
    var c = new THREE.Vector3(pos.x, gy + 0.3, pos.z), i, a, dir, n;
    /* the earth: up, and back down */
    n = Math.max(4, Math.round(11 * q));
    for (i = 0; i < n; i++) {
      a = Math.random() * 6.2832;
      billow({ tex: T.smoke[i % 3], p: c.clone().add(new THREE.Vector3(Math.cos(a) * rnd(0, 0.8), 0, Math.sin(a) * rnd(0, 0.8))), v: new THREE.Vector3(Math.cos(a) * rnd(0.5, 3.5), rnd(13, 26), Math.sin(a) * rnd(0.5, 3.5)), drag: 1.5, lift: -9.5,
        s0: rnd(0.8, 1.3), s1: rnd(2.6, 4.2), ttl: rnd(1.7, 2.6), delay: i * 0.012, ramp: RAMP_DIRT, floor: gy + 0.3, spin: 1.6 });
    }
    /* dust, low and wide */
    n = Math.max(5, Math.round(12 * q));
    for (i = 0; i < n; i++) {
      a = (i / n) * 6.2832 + rnd(-0.25, 0.25); dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      billow({ tex: T.smoke[(i + 1) % 3], p: new THREE.Vector3(pos.x, gy + 0.6, pos.z), v: dir.multiplyScalar(rnd(15, 25)), drag: 2.4, lift: 0.5,
        s0: 1.2, s1: rnd(3.6, 5.2), ttl: rnd(2.4, 3.6), delay: 0.05, ramp: RAMP_DUST, floor: gy + 0.7 });
    }
    /* clods: thrown, turning, landing */
    if (!clodGeo) { clodGeo = new THREE.BoxGeometry(0.3, 0.2, 0.26); clodMat = new THREE.MeshLambertMaterial({ color: 0x3d342a }); }
    n = Math.max(5, Math.round(16 * q));
    for (i = 0; i < n; i++) (function () {
      var mc = new THREE.Mesh(clodGeo, clodMat); mc.userData.sharedGeo = true; mc.userData.sharedMat = true;
      var a2 = Math.random() * 6.2832, sp = rnd(2.5, 9), v = new THREE.Vector3(Math.cos(a2) * sp, rnd(8, 17), Math.sin(a2) * sp), sx = rnd(0.5, 1.5), rx = rnd(-9, 9), rz = rnd(-9, 9), down = false;
      mc.position.copy(c); mc.scale.setScalar(sx);
      add(mc, rnd(3.2, 4.4), function (en, t, dt) {
        if (down) { if (t > 0.85) en.mesh.scale.setScalar(sx * Math.max(0.01, (1 - t) / 0.15)); return; }
        v.y -= 16 * dt; en.mesh.position.addScaledVector(v, dt); en.mesh.rotation.x += rx * dt; en.mesh.rotation.z += rz * dt;
        if (en.mesh.position.y < gy + 0.08 * sx && v.y < 0) { en.mesh.position.y = gy + 0.08 * sx; down = true; }
      });
    })();
    /* a second, slower ring: the ground wave */
    var rm = new THREE.MeshBasicMaterial({ color: 0xcdb48a, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    var ring = new THREE.Mesh(ringGeo, rm); ring.userData.sharedGeo = true; ring.position.set(pos.x, gy + 0.1, pos.z); ring.scale.setScalar(0.6);
    add(ring, 0.7, function (en, t) { var g2 = 1 - (1 - t) * (1 - t); en.mesh.scale.set(0.6 + g2 * R * 2.1, 1, 0.6 + g2 * R * 2.1); en.mesh.material.opacity = 0.4 * (1 - t); });
    var d = camera ? camera.position.distanceTo(pos) : 99;
    shake(Math.max(0, 0.7 - d * 0.014));
  }
  /* ===== v2.20 - A VEHICLE GOING UP (Bot Ops) =====
     Rahul: "phir woh bhi blast hona chahiye ... uske 50m mei koi player raha
     toh dead." Something that kills to fifty metres has to LOOK like it does:
     the largest fireball the game draws, a pressure ring that races out to
     the full lethal radius (so the reach is something you saw, not something
     you were told), burning metal thrown high, and fire left on the spot.
     A bus stand can send ten of these up inside two seconds, so when blasts
     come in a burst each later one is drawn with fewer billows (blastBusy). */
  var blastTimes = [];
  function blastBusy() {
    var t = performance.now(), n = 0, i;
    for (i = blastTimes.length - 1; i >= 0; i--) { if (t - blastTimes[i] > 1600) blastTimes.splice(i, 1); else n++; }
    blastTimes.push(t);
    return n >= 6 ? 0.35 : n >= 3 ? 0.55 : n >= 1 ? 0.8 : 1;
  }
  var shardGeo = null, shardMat = null;
  function vehicleBlast(pos, lethal, big) {
    if (!scene || typeof document === 'undefined') return;
    var busy = blastBusy(), R = 15, T = blastAssets(), gy = groundBelow(pos); if (gy === null) gy = Math.max(0, pos.y - 1);
    var keep = blastQuality; if (busy < 1) blastQuality = function () { return keep() * busy; };
    try { explosion(pos, R); } finally { blastQuality = keep; }
    var q = keep() * busy, i, c = new THREE.Vector3(pos.x, gy + 0.6, pos.z), L = Math.max(8, lethal || 10);   /* v2.25: the ring is as wide as the rule (10 m now; it was held to at least 20) */
    /* the pressure ring, all the way out to where it stops killing */
    var rm = new THREE.MeshBasicMaterial({ color: 0xffe2b0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    var ring = new THREE.Mesh(ringGeo, rm); ring.userData.sharedGeo = true; ring.position.set(pos.x, gy + 0.12, pos.z); ring.scale.setScalar(1);
    add(ring, 0.55, function (en, t) { var g2 = 1 - (1 - t) * (1 - t); en.mesh.scale.set(1 + g2 * L, 1, 1 + g2 * L); en.mesh.material.opacity = 0.55 * (1 - t); });
    var dm = new THREE.MeshBasicMaterial({ color: 0xcdb48a, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    var ring2 = new THREE.Mesh(ringGeo, dm); ring2.userData.sharedGeo = true; ring2.position.set(pos.x, gy + 0.1, pos.z);
    /* a bus or a truck goes up twice: the tank, a beat after the first */
    var again = big && busy >= 0.8, a2x = rnd(-2.6, 2.6), a2z = rnd(-2.6, 2.6);
    add(ring2, 1.1, function (en, t) { var g3 = 1 - (1 - t) * (1 - t); en.mesh.scale.set(1 + g3 * L * 0.7, 1, 1 + g3 * L * 0.7); en.mesh.material.opacity = 0.32 * (1 - t);
      if (again && t > 0.24) { again = false; explosion(new THREE.Vector3(pos.x + a2x, pos.y + 0.8, pos.z + a2z), 9, true); shake(0.25); } });
    /* the pressure wave you can SEE: dust torn off the ground, racing out low in every direction */
    var w = Math.max(5, Math.round(18 * q));
    for (i = 0; i < w; i++) {
      var wa = (i / w) * 6.2832 + rnd(-0.18, 0.18), ws = rnd(46, 66);
      billow({ tex: T.smoke[i % 3], p: new THREE.Vector3(pos.x + Math.cos(wa) * 2.5, gy + 0.9, pos.z + Math.sin(wa) * 2.5), v: new THREE.Vector3(Math.cos(wa) * ws, rnd(0.2, 1.6), Math.sin(wa) * ws), drag: 1.7, lift: 0.5,
        s0: 2.2, s1: rnd(6, 8.5), ttl: rnd(1.5, 2.3), delay: 0.03, ramp: RAMP_DUST, floor: gy + 0.9 });
    }
    /* burning metal: panels thrown, turning, trailing nothing, landing */
    if (!shardGeo) { shardGeo = new THREE.BoxGeometry(0.7, 0.05, 0.45); shardMat = new THREE.MeshLambertMaterial({ color: 0x1d1b1a }); }
    var n = Math.max(4, Math.round(14 * q));
    for (i = 0; i < n; i++) (function () {
      var mc = new THREE.Mesh(shardGeo, shardMat); mc.userData.sharedGeo = true; mc.userData.sharedMat = true;
      var a2 = Math.random() * 6.2832, sp = rnd(4, 15), v = new THREE.Vector3(Math.cos(a2) * sp, rnd(9, 22), Math.sin(a2) * sp), sx = rnd(0.6, 1.7), rx = rnd(-11, 11), rz = rnd(-11, 11), down = false;
      mc.position.copy(c); mc.scale.setScalar(sx);
      add(mc, rnd(3.6, 5), function (en, t, dt) {
        if (down) { if (t > 0.88) en.mesh.scale.setScalar(sx * Math.max(0.01, (1 - t) / 0.12)); return; }
        v.y -= 16 * dt; en.mesh.position.addScaledVector(v, dt); en.mesh.rotation.x += rx * dt; en.mesh.rotation.z += rz * dt;
        if (en.mesh.position.y < gy + 0.05 && v.y < 0) { en.mesh.position.y = gy + 0.05; en.mesh.rotation.x = 0; en.mesh.rotation.z = 0; down = true; }
      });
    })();
    /* fuel thrown out along the ground, burning */
    var m = Math.max(3, Math.round(9 * q));
    for (i = 0; i < m; i++) {
      var a = (i / m) * 6.2832 + rnd(-0.3, 0.3);
      billow({ tex: T.fire[i % 3], p: c.clone(), v: new THREE.Vector3(Math.cos(a) * rnd(14, 26), rnd(2, 7), Math.sin(a) * rnd(14, 26)), drag: 2.6, lift: 1.2,
        s0: 1.6, s1: rnd(3.4, 5), ttl: rnd(0.9, 1.5), ramp: RAMP_BODY, floor: gy + 0.5 });
    }
    var d = camera ? camera.position.distanceTo(pos) : 99;
    shake(Math.max(0, 0.9 - d * 0.011));
    if (d < L) glowAmt = Math.max(glowAmt, 0.7 * (1 - d / L) + 0.15);
  }
  /* ===== v2.20 - SMOKE THAT DOES NOT STOP =====
     Rahul: "dhuaa nikalte rehna chahiye pure match mei." A wreck smokes until
     the match is over. There can be a hundred and seventy wrecks; there is one
     budget: the ten nearest the camera each own seven billows and re-use them,
     the rest are remembered and cost nothing until you walk toward them. */
  var smokers = [], smokeScan = 0, RAMP_WRECK = [[0, 0.16, 0.13, 0.11, 0], [0.12, 0.10, 0.09, 0.09, 0.62], [0.55, 0.13, 0.12, 0.12, 0.44], [1, 0.2, 0.2, 0.21, 0]];
  function smoker(pos, size) {
    var S = { x: pos.x, y: pos.y, z: pos.z, size: size || 1.2, parts: null, d: 1e9 };
    smokers.push(S);
    smokeScan = 0;
    return S;
  }
  function smokerWake(S) {
    var T = blastAssets(); S.parts = [];
    for (var i = 0; i < 7; i++) {
      var m = new THREE.SpriteMaterial({ map: T.smoke[i % 3], color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, rotation: Math.random() * 6.2832 });
      var sp = new THREE.Sprite(m); sp.visible = false; scene.add(sp);
      S.parts.push({ s: sp, m: m, age: -i * 1.0, ttl: 6.6 + Math.random() * 0.8, vx: 0, vz: 0, vy: 0, spin: rnd(-0.3, 0.3) });
    }
  }
  function smokerSleep(S) { if (!S.parts) return; for (var i = 0; i < S.parts.length; i++) { if (S.parts[i].s.parent) S.parts[i].s.parent.remove(S.parts[i].s); S.parts[i].m.dispose(); } S.parts = null; }
  /* the world was rebuilt under a match in progress (the black-screen rescue): the fires and smoke that belong to
     vehicles go, and Vehicles puts back the ones the match still has */
  function hullFxReset() { for (var i = fires.length - 1; i >= 0; i--) if (fires[i].hull) { fireFree(fires[i]); fires.splice(i, 1); } smokersReset(); }
  function smokersReset() { for (var i = 0; i < smokers.length; i++) smokerSleep(smokers[i]); smokers.length = 0; }
  function updateSmokers(dt) {
    if (!smokers.length || !camera || !scene) return;
    var i, j;
    smokeScan -= dt;
    if (smokeScan <= 0) {
      smokeScan = 0.6;
      for (i = 0; i < smokers.length; i++) { var dx = smokers[i].x - camera.position.x, dz = smokers[i].z - camera.position.z; smokers[i].d = dx * dx + dz * dz; }
      var order = smokers.slice().sort(function (a, b) { return a.d - b.d; });
      for (i = 0; i < order.length; i++) {
        var want = i < 10 && order[i].d < 170 * 170;
        if (want && !order[i].parts) smokerWake(order[i]); else if (!want && order[i].parts) smokerSleep(order[i]);
      }
    }
    for (i = 0; i < smokers.length; i++) {
      var S = smokers[i]; if (!S.parts) continue;
      for (j = 0; j < S.parts.length; j++) {
        var P = S.parts[j]; P.age += dt;
        if (P.age < 0) continue;
        if (P.age >= P.ttl || !P.s.visible) {
          if (P.age >= P.ttl) P.age = 0;
          P.s.visible = true; P.s.position.set(S.x + rnd(-0.4, 0.4) * S.size, S.y, S.z + rnd(-0.4, 0.4) * S.size);
          P.vx = 0.6 + rnd(-0.25, 0.25); P.vz = 0.3 + rnd(-0.25, 0.25); P.vy = rnd(2.0, 2.9);
        }
        var t = P.age / P.ttl;
        P.s.position.x += P.vx * dt; P.s.position.y += P.vy * dt; P.s.position.z += P.vz * dt;
        P.s.scale.setScalar(S.size * (1.4 + t * 4.4));
        applyRamp(RAMP_WRECK, t, P.m);
        P.m.rotation += P.spin * dt;
      }
    }
  }
  /* ===== FIRE ZONES ===== ground the SERVER has set on fire: a flamethrower's kill (20 m, v1.0b) or a
     molotov (v2.19: its fire is the server's too). One handle per zone so fireZoneEnd can put it out. */
  /* ===== v2.22 - THE FLAMETHROWER =====
     Rahul: "Ek flamethrower gun ... jo basically flame throw kare ... ekdum solid gun animation hona chahiye ...
     yeh gun use karne ka ekdum fun hona chahiye, ekdum solid animation and motion graphics hona chahiye."
     Until now the flamethrower drew two tracers and a puff. Now it throws FIRE:
       a JET     a stream of burning fuel from the nozzle to as far as it reaches (30 m, or the first wall): white-
                 hot and pencil-thin where it leaves, yellow, then rolling orange as it slows and spreads, dark
                 red where it dies, black smoke off the far end. Each lick keeps the path it was thrown on, so
                 sweep the gun and the stream bends behind it like a hose's.
       it LANDS  where it meets a wall or the ground it splashes and climbs, and leaves something burning
       LIGHT     the street is lit by it
       a BODY    in it burns (aflame): flames that go where they go, for everybody to see
     One pooled set of sprites per jet (the player's, and one for anybody else firing one); nothing is made per
     frame. What it hits and what that costs them is the weapon's and the server's — this is the picture. */
  var jets = {}, jetLight = null, jetFires = [], jetBeamGeo = null, jetBeamTex = null;
  /* (drawn additive and piled deep, so each lick is well under full strength: the stream is orange with a white heart, not a white bar) */
  var RAMP_JET = [[0, 1.0, 0.86, 0.5, 0], [0.05, 1.0, 0.78, 0.36, 0.56], [0.24, 1.0, 0.56, 0.14, 0.64], [0.55, 1.0, 0.36, 0.06, 0.66], [0.82, 0.72, 0.16, 0.03, 0.45], [1, 0.3, 0.07, 0.02, 0]];
  var RAMP_JSMOKE = [[0, 0.1, 0.09, 0.08, 0], [0.5, 0.12, 0.1, 0.09, 0], [0.68, 0.14, 0.12, 0.11, 0.5], [1, 0.2, 0.19, 0.18, 0]];
  function jetMake(key, local) {
    var T = blastAssets(), q = blastQuality(), nF = Math.max(30, Math.round((local ? 104 : 84) * q)), nS = Math.max(4, Math.round((local ? 16 : 12) * q)), J, i;
    J = { key: key, local: !!local, parts: [], o: new THREE.Vector3(), d: new THREE.Vector3(0, 0, -1), reach: 30, stop: 30, until: 0, acc: 0, rate: nF / 0.8, idle: 0, next: 0, fireAt: 0, alive: 0, beam: null, flare: null };
    /* the core of it: a tongue of fire from the nozzle, two planes crossed along the jet (what holds the stream
       together between the licks), and the glare at the nozzle itself */
    if (!jetBeamGeo) {
      jetBeamGeo = new THREE.BufferGeometry();
      var bp = [], bu = [], bi = [], pl;
      for (pl = 0; pl < 2; pl++) {
        var ax = pl === 0 ? 1 : 0, ay = pl === 0 ? 0 : 1, b0 = bp.length / 3;
        bp.push(-0.07 * ax, -0.07 * ay, 0, 0.07 * ax, 0.07 * ay, 0, 0.5 * ax, 0.5 * ay, -1, -0.5 * ax, -0.5 * ay, -1);
        bu.push(0, 0, 0, 1, 1, 1, 1, 0); bi.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      }
      jetBeamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bp), 3));
      jetBeamGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bu), 2));
      jetBeamGeo.setIndex(bi);
      var bc = document.createElement('canvas'); bc.width = 256; bc.height = 64;
      var bg = bc.getContext('2d'), gr = bg.createLinearGradient(0, 0, 256, 0);
      gr.addColorStop(0, 'rgba(255,244,200,0.92)'); gr.addColorStop(0.15, 'rgba(255,205,95,0.85)'); gr.addColorStop(0.5, 'rgba(255,130,28,0.6)'); gr.addColorStop(0.82, 'rgba(255,75,8,0.25)'); gr.addColorStop(1, 'rgba(255,50,0,0)');
      bg.fillStyle = gr; bg.fillRect(0, 0, 256, 64);
      var br = blastRng(7);
      bg.globalCompositeOperation = 'lighter';
      for (i = 0; i < 26; i++) { bg.fillStyle = 'rgba(255,240,170,' + (0.05 + br() * 0.12) + ')'; bg.fillRect(br() * 200, 20 + br() * 24, 30 + br() * 90, 1 + br() * 3); }
      bg.globalCompositeOperation = 'destination-in';
      var gv = bg.createLinearGradient(0, 0, 0, 64); gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(0.25, 'rgba(0,0,0,0.45)'); gv.addColorStop(0.5, 'rgba(0,0,0,1)'); gv.addColorStop(0.75, 'rgba(0,0,0,0.45)'); gv.addColorStop(1, 'rgba(0,0,0,0)');
      bg.fillStyle = gv; bg.fillRect(0, 0, 256, 64);
      jetBeamTex = new THREE.CanvasTexture(bc);
    }
    J.beam = new THREE.Mesh(jetBeamGeo, new THREE.MeshBasicMaterial({ map: jetBeamTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    J.beam.visible = false; J.beam.renderOrder = 3; J.beam.frustumCulled = false; scene.add(J.beam);
    J.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow[0], color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    J.flare.visible = false; J.flare.renderOrder = 5; scene.add(J.flare);
    for (i = 0; i < nF + nS; i++) {
      var smoke = i >= nF, m = new THREE.SpriteMaterial({ map: smoke ? T.smoke[i % 3] : (i % 4 === 0 ? T.glow[i % 2] : T.fire[i % 3]), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
        blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending, rotation: Math.random() * 6.2832 });
      var sp = new THREE.Sprite(m); sp.visible = false; sp.renderOrder = smoke ? 2 : 4; scene.add(sp);
      J.parts.push({ s: sp, m: m, smoke: smoke, on: false, age: 0, ttl: 1, ox: 0, oy: 0, oz: 0, dx: 0, dy: 0, dz: 0, lx: 0, ly: 0, lz: 0, L: 30, wall: false, s0: 0.2, s1: 2, spin: 0, rise: 0 });
    }
    return J;
  }
  function jetFree(J) {
    for (var i = 0; i < J.parts.length; i++) { scene.remove(J.parts[i].s); J.parts[i].m.dispose(); }
    if (J.beam) { scene.remove(J.beam); J.beam.material.dispose(); }
    if (J.flare) { scene.remove(J.flare); J.flare.material.dispose(); }
  }
  /* Keep `key`'s jet burning from `origin` along `dir` for the next moment. `stop` is how far it gets (a wall), `reach` how far it could. */
  function flameJet(key, origin, dir, reach, stop, local) {
    if (!scene || typeof document === 'undefined' || !origin || !dir) return;
    var J = jets[key] || (jets[key] = jetMake(key, local));
    J.o.copy(origin); J.d.copy(dir).normalize(); J.reach = reach || 30; J.stop = Math.min(J.reach, stop > 0 ? stop : J.reach);
    J.until = fxClock + (local ? 0.13 : 0.2); J.idle = 0;
  }
  var _jp = new THREE.Vector3(), _ja = new THREE.Vector3(), _jb = new THREE.Vector3();
  function jetSpawn(J, P) {
    var wall = J.stop < J.reach - 0.5, L = wall ? J.stop * (0.94 + Math.random() * 0.08) : J.reach * (0.8 + Math.random() * 0.22), k = L / 30;
    /* two directions square to the jet, to scatter across it */
    _ja.set(-J.d.z, 0, J.d.x); if (_ja.lengthSq() < 1e-4) _ja.set(1, 0, 0); _ja.normalize(); _jb.crossVectors(J.d, _ja).normalize();
    var a = Math.random() * 6.2832, r = Math.sqrt(Math.random()) * 0.075 * (P.smoke ? 1.5 : 1);                  // ~4 degrees of spread
    P.on = true; P.age = 0; P.s.visible = true; P.wall = wall; P.L = L;
    P.ox = J.o.x; P.oy = J.o.y; P.oz = J.o.z; P.dx = J.d.x; P.dy = J.d.y; P.dz = J.d.z;
    P.lx = (_ja.x * Math.cos(a) + _jb.x * Math.sin(a)) * r; P.ly = (_ja.y * Math.cos(a) + _jb.y * Math.sin(a)) * r; P.lz = (_ja.z * Math.cos(a) + _jb.z * Math.sin(a)) * r;
    if (P.smoke) { P.ttl = (0.9 + 1.0 * k) * (0.9 + Math.random() * 0.3); P.s0 = 0.5; P.s1 = (2.4 + Math.random() * 1.4) * (0.5 + k * 0.6); P.rise = 2.2 + Math.random() * 1.4; }
    else { P.ttl = (0.34 + 0.66 * k) * (0.88 + Math.random() * 0.27); P.s0 = 0.2 + Math.random() * 0.1; P.s1 = (1.7 + Math.random() * 1.4) * (0.35 + k * 0.75); P.rise = 0.5 + Math.random() * 1.1; }
    P.spin = (Math.random() - 0.5) * 3;
  }
  function updateJets(dt) {
    var key, J, P, i, any = false, nearest = null, nd = 1e9;
    for (key in jets) {
      J = jets[key]; any = true;
      var on = fxClock < J.until;
      if (on) {
        J.acc += J.rate * dt;
        var n = Math.min(26, J.acc | 0); J.acc -= n;
        for (i = 0; i < J.parts.length && n > 0; i++) {
          P = J.parts[(J.next + i) % J.parts.length];
          /* each lick is thrown at its own moment inside this frame: on a slow frame they are strung along the jet, not bunched */
          if (!P.on && (!P.smoke || Math.random() < 0.5)) { jetSpawn(J, P); P.age = -Math.random() * dt; n--; }
        }
        J.next = (J.next + 7) % J.parts.length;
        if (camera) { var cd = camera.position.distanceToSquared(J.o); if (cd < nd) { nd = cd; nearest = J; } }
        /* where it lands, something is left burning (a few at a time, for the whole game) */
        if (J.stop < J.reach - 0.5 && fxClock >= J.fireAt) {
          J.fireAt = fxClock + 0.28;
          for (i = jetFires.length - 1; i >= 0; i--) if (fires.indexOf(jetFires[i]) < 0) jetFires.splice(i, 1);
          if (jetFires.length < 6) { _jp.copy(J.o).addScaledVector(J.d, Math.max(0.5, J.stop - 0.35)); var jf = fire(_jp, 1.2 + Math.random() * 0.6, 2.4 + Math.random() * 1.4, { bare: true }); if (jf) jetFires.push(jf); }
        }
      } else J.idle += dt;
      J.alive = 0;
      /* looking up the barrel: a hundred licks of fire end-on add up to a white screen. Whoever the jet is ON sees it
         thinner — they are burning, and can still see who is doing it */
      var eyeK = 1;
      if (!J.local && camera) {
        var ex = camera.position.x - J.o.x, ey = camera.position.y - J.o.y, ez = camera.position.z - J.o.z, et = ex * J.d.x + ey * J.d.y + ez * J.d.z;
        if (et > 0 && et < J.reach + 2) { var ep = Math.sqrt(Math.max(0, ex * ex + ey * ey + ez * ez - et * et)); if (ep < (0.4 + et * 0.16) * 1.6) eyeK = 0.36; }
      }
      for (i = 0; i < J.parts.length; i++) {
        P = J.parts[i]; if (!P.on) continue;
        P.age += dt;
        var u = P.age / P.ttl;
        if (u >= 1) { P.on = false; P.s.visible = false; continue; }
        J.alive++;
        if (u < 0) u = 0;
        /* out fast, slowing: 1 - (1 - u)^1.5.  At a wall the last of it spreads over the wall and climbs. */
        var e = 1 - Math.pow(1 - u, 1.5), sdist = P.L * e, sp = sdist * (P.wall && u > 0.7 ? 1 + (u - 0.7) * 5 : 1);
        var lift = P.rise * u * u * (P.wall ? 1.6 : 1) * (P.L / 30 + 0.25);
        P.s.position.set(P.ox + P.dx * sdist + P.lx * sp, P.oy + P.dy * sdist + P.ly * sp + lift, P.oz + P.dz * sdist + P.lz * sp);
        var sz = P.s0 + (P.s1 - P.s0) * Math.pow(u, 0.7);
        P.s.scale.set(sz, sz, 1);
        P.m.rotation += P.spin * dt;
        applyRamp(P.smoke ? RAMP_JSMOKE : RAMP_JET, u, P.m);
        /* somebody else's fire in my face: I am burning, not blind — what is within arm's reach of the eye thins out */
        if (!J.local && camera) { var nc = camera.position.distanceToSquared(P.s.position); if (nc < 12.25) P.m.opacity *= Math.max(0.1, nc / 12.25); if (eyeK < 1) P.m.opacity *= eyeK; }
      }
      /* the tongue and the glare */
      if (J.beam) {
        var want = on ? 0.72 : 0, bo = (J.bo || 0) + (want - (J.bo || 0)) * Math.min(1, dt * 16), bk = 1;
        J.bo = bo; J.beam.visible = bo > 0.02; J.flare.visible = bo > 0.02;
        if (bo > 0.02) {
          var bl = Math.min(J.stop, J.reach * 0.6) * (0.9 + Math.random() * 0.16), bw = (0.8 + bl * 0.075) * (0.85 + Math.random() * 0.3);
          if (!J.local && camera) {                                   // the tongue of a jet pointed at me is not a wall of white
            var ct = Math.max(0, Math.min(bl, (camera.position.x - J.o.x) * J.d.x + (camera.position.y - J.o.y) * J.d.y + (camera.position.z - J.o.z) * J.d.z));
            _jp.copy(J.o).addScaledVector(J.d, ct); bk = Math.max(0.12, Math.min(1, camera.position.distanceTo(_jp) / 2.6));
          }
          J.beam.material.opacity = bo * bk;
          J.beam.position.copy(J.o); _jp.copy(J.o).add(J.d); J.beam.lookAt(_jp); J.beam.rotateY(Math.PI); J.beam.rotateZ(Math.random() * 6.2832);
          J.beam.scale.set(bw, bw, bl);
          J.flare.position.copy(J.o).addScaledVector(J.d, 0.18); var fs = (J.local ? 0.34 : 0.7) * (0.8 + Math.random() * 0.45); J.flare.scale.set(fs, fs, 1); J.flare.material.opacity = bo * 0.95 * bk;
        }
      }
      if (!on && J.alive === 0 && J.idle > 2.5) { jetFree(J); delete jets[key]; }
    }
    if (!any && !jetLight) return;
    if (nearest && scene) {
      if (!jetLight) { jetLight = new THREE.PointLight(0xff8a2a, 0, 30, 1.6); scene.add(jetLight); }
      var ld = Math.min(6, nearest.stop * 0.5);
      jetLight.position.set(nearest.o.x + nearest.d.x * ld, nearest.o.y + nearest.d.y * ld + 0.4, nearest.o.z + nearest.d.z * ld);
      jetLight.intensity = 1.5 + Math.random() * 0.9;
      if (nearest.local) glowAmt = Math.max(glowAmt, 0.1);
    } else if (jetLight && jetLight.intensity !== 0) jetLight.intensity = 0;
  }
  function jetsReset() { for (var k in jets) { jetFree(jets[k]); delete jets[k]; } jetFires.length = 0; if (jetLight) jetLight.intensity = 0; aflameBy = {}; }
  /* somebody is burning: flames that follow `where()` (their feet) for `sec` */
  var aflameBy = {};
  function aflame(where, sec, key, mine) {
    if (typeof where !== 'function') return null;
    var p = where(); if (!p) return null;
    var s = Math.max(0.4, sec || 1.4), old = key ? aflameBy[key] : null;
    /* still burning from the last shot: the same flames burn on (a second of the stream is not three fires on one body) */
    if (old && fires.indexOf(old) >= 0 && old.age < old.dur - 0.1) { old.dur = Math.max(old.dur, old.age + s); old.follow = where; return old; }
    /* my own body: the flames lick up from below the eye (I can still see who is doing it) */
    var F = fire(new THREE.Vector3(p.x, p.y, p.z), 0.6, s, { bare: true, k: mine ? 0.32 : 0.55, hull: { hw: 0.26, hl: 0.26, top: mine ? 0.85 : 1.75, ry: 0 } });
    if (F) { F.follow = where; if (key) aflameBy[key] = F; }
    return F;
  }

  /* ===== v2.21 - A BUILDING COMES DOWN (Bot Ops, Urban Small) =====
     Rahul: "Buildings and all bhi 3-5 blast lene ke baad gir jana chahiye pura animation ke saath pura blast aur
     debrey pura map mei aa jana chahuye." And: "animation solid hona chahiye."
     World.collapse has already taken the building out of the map and put its mound in; `info` is what it was.
     What is drawn, in the order you see it:
       0.0 s   charges go off round its base, one after another — fireballs, the ground lit, the camera thrown
       0.2 s   it DROPS: its own walls, floors and roof (the biggest of its real pieces, in their own materials)
               fall together into the ground, leaning as they go, the way a demolished building sits down
               into itself
       0.3 s   dust: rolled out along the ground from its walls in waves, and a column up the middle
       0.2 s   pieces thrown clear on real arcs, across the street and onto the roofs around — they land, and
               they STAY for the rest of the match
       0.5 s   the mound comes up out of the dust as the pieces go into it
       2.6 s   it settles: a last roll of dust, fires on the rubble, smoke that does not stop
     Nothing here decides anything: who died is the server's. */
  var RAMP_FALL = [[0, 0.56, 0.51, 0.45, 0], [0.08, 0.52, 0.47, 0.41, 0.8], [0.55, 0.44, 0.41, 0.37, 0.55], [1, 0.38, 0.36, 0.33, 0]];
  var bitGeo = null;
  function structHit(pos, n, of) {
    if (!scene || typeof document === 'undefined' || !pos) return;
    var T = blastAssets(), q = blastQuality(), c = new THREE.Vector3(pos[0], Math.max(0.6, pos[1]), pos[2]), i, k = Math.max(0.5, (n || 1) / (of || 3));
    for (i = 0; i < Math.max(3, Math.round(8 * q)); i++) {
      var a = Math.random() * 6.2832;
      billow({ tex: T.smoke[i % 3], p: c.clone().add(new THREE.Vector3(rnd(-1.5, 1.5), rnd(0, 3) * k, rnd(-1.5, 1.5))), v: new THREE.Vector3(Math.cos(a) * rnd(1, 4), rnd(0.5, 3), Math.sin(a) * rnd(1, 4)), drag: 1.6, lift: 0.4,
        s0: 1.2, s1: rnd(3, 5) * (0.7 + k * 0.5), ttl: rnd(1.8, 3), delay: i * 0.03, ramp: RAMP_FALL });
    }
    if (!bitGeo) bitGeo = new THREE.BoxGeometry(0.34, 0.2, 0.28);
    var mat = (typeof World !== 'undefined' && World.rubbleMaterials) ? World.rubbleMaterials().plain : null; if (!mat) return;
    for (i = 0; i < Math.max(4, Math.round(12 * q * k)); i++) (function () {
      var mc = new THREE.Mesh(bitGeo, mat); mc.userData.sharedGeo = true; mc.userData.sharedMat = true;
      var a2 = Math.random() * 6.2832, v = new THREE.Vector3(Math.cos(a2) * rnd(0.5, 4), rnd(1, 6), Math.sin(a2) * rnd(0.5, 4)), sx = rnd(0.5, 1.6), rx = rnd(-8, 8), rz = rnd(-8, 8), down = false;
      mc.position.set(c.x + rnd(-1.2, 1.2), c.y + rnd(0.5, 4) * k, c.z + rnd(-1.2, 1.2)); mc.scale.setScalar(sx);
      add(mc, rnd(2.4, 3.4), function (en, t, dt) {
        if (down) { if (t > 0.85) en.mesh.scale.setScalar(sx * Math.max(0.01, (1 - t) / 0.15)); return; }
        v.y -= 15 * dt; en.mesh.position.addScaledVector(v, dt); en.mesh.rotation.x += rx * dt; en.mesh.rotation.z += rz * dt;
        if (en.mesh.position.y < 0.08 && v.y < 0) { en.mesh.position.y = 0.08; down = true; }
      });
    })();
    var d = camera ? camera.position.distanceTo(c) : 99;
    shake(Math.max(0, 0.22 - d * 0.004));
  }
  /* ===== v2.25 - NOTHING IS LEFT HANGING (the other half; the first is World.debrisFor) =====
     A piece of masonry that has landed lies on SOMETHING. When a building comes down, every landed piece over its
     footprint (and two metres round it) is asked what is under it now, and let down onto that. It does not matter
     what it had been lying on — the building's roof, a wall or a canopy that went with it, a vehicle it buried. */
  var _rsFrom = null, _rsDown = null, _rsM = null, _rsQ = null, _rsE = null, _rsS = null, _rsP = null;
  function resettle(box) {
    if (typeof World === 'undefined' || !World._decos || !World.rayHit || !box) return 0;
    if (!_rsFrom) { _rsFrom = new THREE.Vector3(); _rsDown = new THREE.Vector3(0, -1, 0); _rsM = new THREE.Matrix4(); _rsQ = new THREE.Quaternion(); _rsE = new THREE.Euler(); _rsS = new THREE.Vector3(); _rsP = new THREE.Vector3(); }
    var D = World._decos(), n = 0;
    for (var i = 0; i < D.length; i++) {
      var o = D[i], R = o && o.userData ? o.userData.rest : null, ch = false;
      if (!R || !o.isInstancedMesh) continue;
      for (var k = 0; k < R.length; k++) {
        var F = R[k];
        if (!F.done || F.x1 < box[0] - 2 || F.x1 > box[3] + 2 || F.z1 < box[2] - 2 || F.z1 > box[5] + 2) continue;
        _rsFrom.set(F.x1, F.y1 + 0.05, F.z1);
        var h = World.rayHit(_rsFrom, _rsDown, 90), y = (h && h.point ? h.point.y : 0) + F.s * 0.22;
        if (y >= F.y1 - 0.2) continue;
        F.y1 = y; n++; ch = true;
        _rsM.compose(_rsP.set(F.x1, F.y1, F.z1), _rsQ.setFromEuler(_rsE.set(0, F.ry, 0)), _rsS.set(F.s, F.s, F.s)); o.setMatrixAt(k, _rsM);
      }
      if (ch) o.instanceMatrix.needsUpdate = true;
    }
    return n;
  }
  function collapse(info) {
    if (!scene || typeof document === 'undefined' || !info) return;
    var T = blastAssets(), q = blastQuality(), b = info.box, w = b[3] - b[0], dp = b[5] - b[2], top = Math.max(3, info.top), i;
    var cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, big = Math.max(w, dp), dcam = camera ? Math.hypot(camera.position.x - cx, camera.position.z - cz) : 99;
    var near = function (x) { return Math.max(0, x * (1 - Math.max(0, dcam - big / 2) / 150)); };
    /* a point on its base, the k-th of n round the walls */
    var rim = function (k, n, out) {
      var per = 2 * (w + dp), u = ((k + 0.5) / n) * per, x, z;
      if (u < w) { x = b[0] + u; z = b[2] - out; } else if (u < w + dp) { x = b[3] + out; z = b[2] + (u - w); }
      else if (u < 2 * w + dp) { x = b[3] - (u - w - dp); z = b[5] + out; } else { x = b[0] - out; z = b[5] - (u - 2 * w - dp); }
      return new THREE.Vector3(x, 0, z);
    };
    /* ---- the mound comes up as the building goes into it ---- */
    var mound = info.mound; if (mound) mound.scale.y = 0.03;
    /* ---- its own pieces, falling ---- */
    /* (all of them that are worth drawing: a wall with windows in it is many boxes, and a building drawn from only
       its largest is floors with no walls) */
    var P = info.pieces || [], nP = Math.min(P.length, Math.max(24, Math.round(170 * q))), fall = [];
    for (i = 0; i < nP; i++) {
      var pc = P[i]; if (pc.w * pc.h * pc.d < 0.05) break;
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(pc.w, pc.h, pc.d), pc.mat); mesh.userData.sharedMat = true;
      mesh.position.set(pc.x, pc.y, pc.z); mesh.castShadow = true;
      var ox = pc.x - cx, oz = pc.z - cz, ol = Math.hypot(ox, oz) || 1;
      fall.push({ m: mesh, y0: pc.y, h: pc.h, t0: 0.2 + rnd(0, 0.16) + (pc.y / top) * 0.1, vy: 0, dx: ox / ol * rnd(0, 1.1), dz: oz / ol * rnd(0, 1.1),
        rx: rnd(-0.14, 0.14) * (pc.h > pc.w && pc.h > pc.d ? 1.6 : 0.7), rz: rnd(-0.14, 0.14) * (pc.h > pc.w && pc.h > pc.d ? 1.6 : 0.7), gone: false });
      scene.add(mesh);
    }
    /* ---- the pieces thrown clear: one instanced mesh, kept ---- */
    var nD = Math.max(14, Math.round(Math.min(90, 26 + info.area * 0.16) * q)), D = (typeof World !== 'undefined' && World.debrisFor) ? World.debrisFor(info.id, nD) : [], deb = null, fly = [];
    if (D.length && typeof THREE.InstancedMesh === 'function' && World.rubbleMaterials) {
      deb = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.55, 0.8), World.rubbleMaterials().plain, D.length);
      deb.castShadow = true; deb.receiveShadow = true; deb.frustumCulled = false;
      var col = new THREE.Color();
      for (i = 0; i < D.length; i++) {
        var e = D[i], sx0 = cx + rnd(-w, w) * 0.35, sz0 = cz + rnd(-dp, dp) * 0.35, sy0 = rnd(0.3, 0.9) * top, tf = 0.9 + Math.hypot(e[0] - sx0, e[2] - sz0) * 0.034 + rnd(0, 0.3), g = 15;
        fly.push({ x0: sx0, y0: sy0, z0: sz0, x1: e[0], y1: e[1] + e[3] * 0.22, z1: e[2], tf: tf, vy: (e[1] + e[3] * 0.22 - sy0 + 0.5 * g * tf * tf) / tf, g: g, s: e[3], ry: e[4], sp: rnd(-7, 7), sp2: rnd(-7, 7), t0: 0.12 + rnd(0, 0.35), done: false });
        var kk = rnd(0.62, 1); deb.setColorAt(i, col.setRGB(kk, kk * 0.98, kk * 0.94));
      }
      World.addDeco(deb);
      deb.userData.rest = fly;        /* v2.25: where each piece lies, so it can be let down when what it lies on goes (resettle) */
    }
    var mtx = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler(), v3 = new THREE.Vector3(), sc3 = new THREE.Vector3();
    var place = function (i, F, a) {                                              // a: seconds since it was thrown
      var u = Math.min(1, a / F.tf), tt = u * F.tf, landed = u >= 1;
      v3.set(F.x0 + (F.x1 - F.x0) * u, landed ? F.y1 : F.y0 + F.vy * tt - 0.5 * F.g * tt * tt, F.z0 + (F.z1 - F.z0) * u);
      eu.set(landed ? 0 : F.sp * tt, F.ry + (landed ? 0 : F.sp2 * tt * 0.5), landed ? 0 : F.sp2 * tt);
      mtx.compose(v3, qt.setFromEuler(eu), sc3.set(F.s, F.s, F.s)); deb.setMatrixAt(i, mtx);
    };
    if (deb) { for (i = 0; i < fly.length; i++) { mtx.makeScale(0, 0, 0); deb.setMatrixAt(i, mtx); } deb.instanceMatrix.needsUpdate = true; }
    /* ---- dust ---- */
    var wave = function (delay, n, speed, size, out) {
      for (var k = 0; k < n; k++) {
        var p = rim(k + Math.random() * 0.6, n, out), dir = new THREE.Vector3(p.x - cx, 0, p.z - cz).normalize();
        billow({ tex: T.smoke[k % 3], p: new THREE.Vector3(p.x, rnd(0.8, 2.2), p.z), v: new THREE.Vector3(dir.x * speed * rnd(0.7, 1.2), rnd(0.2, 1.6), dir.z * speed * rnd(0.7, 1.2)), drag: 0.9, lift: 0.35,
          s0: size * 0.45, s1: size * rnd(0.9, 1.25), ttl: rnd(4.6, 7), delay: delay + rnd(0, 0.18), ramp: RAMP_FALL, floor: 1.0 });
      }
    };
    var sz = Math.max(6, Math.min(13, 4 + big * 0.28)), nW = Math.max(5, Math.round(Math.min(16, 6 + (w + dp) * 0.22) * q));
    wave(0.28, nW, 9, sz, 0); wave(0.7, nW, 12, sz * 1.1, 1); wave(1.2, nW, 9, sz * 1.2, 2); wave(2.5, Math.max(4, Math.round(nW * 0.7)), 5, sz * 1.25, 1);
    /* the column: it goes up about as high as the building stood */
    var rise = Math.max(5, Math.min(16, top * 1.1));
    for (i = 0; i < Math.max(5, Math.round(16 * q)); i++) {
      billow({ tex: T.smoke[i % 3], p: new THREE.Vector3(cx + rnd(-w, w) * 0.32, rnd(1, top * 0.6), cz + rnd(-dp, dp) * 0.32), v: new THREE.Vector3(rnd(-1.2, 1.8), rise * rnd(0.55, 1.05), rnd(-1.2, 1.5)), drag: 0.75, lift: 0.5,
        s0: sz * 0.55, s1: sz * rnd(1.1, 1.6), ttl: rnd(5.5, 8.5), delay: 0.3 + i * 0.1, ramp: RAMP_FALL, floor: 1.2 });
    }
    /* ---- the director: one clock, the things that happen on it ---- */
    var nCh = Math.max(3, Math.min(6, info.need + 1)), fired = 0, settled = false, landed = false, crump = false, rumble = 0, DUR = 7.5, settles = 0;
    var clock = new THREE.Object3D();
    add(clock, DUR, function (en, t, dt) {
      var s = t * DUR, k, F;
      while (fired < nCh && s >= fired * 0.085) {
        var cp = rim(fired * 1.7, nCh, 0.6); cp.y = 1.1;
        explosion(cp, fired === 0 ? 11 : 8.5, true);
        if (fired % 2 === 0 && typeof AudioSys !== 'undefined' && AudioSys.explosion) AudioSys.explosion(cp, true);
        fired++;
      }
      if (s < 2.4) { rumble -= dt; if (rumble <= 0) { rumble = 0.09; shake(near(0.16)); } }
      /* the floors meeting the ground: one more, in the middle of it */
      if (!crump && s >= 0.95) { crump = true; explosion(new THREE.Vector3(cx, Math.min(4, top * 0.3), cz), Math.max(9, Math.min(14, big * 0.5)), true); shake(near(0.4)); if (typeof AudioSys !== 'undefined' && AudioSys.explosion) AudioSys.explosion(new THREE.Vector3(cx, 2, cz), true); }
      for (k = 0; k < fall.length; k++) {
        F = fall[k]; if (F.gone || s < F.t0) continue;
        F.vy += 11.5 * dt; F.m.position.y -= F.vy * dt; F.m.position.x += F.dx * dt; F.m.position.z += F.dz * dt;
        F.m.rotation.x += F.rx * dt * (1 + F.vy * 0.25); F.m.rotation.z += F.rz * dt * (1 + F.vy * 0.25);
        if (F.m.position.y + F.h / 2 < -0.3 || s > 3.6) { F.gone = true; scene.remove(F.m); F.m.geometry.dispose(); }
      }
      if (mound) mound.scale.y = s < 0.5 ? 0.03 : s >= 2.4 ? 1 : 0.03 + 0.97 * Math.pow((s - 0.5) / 1.9, 1.4);
      if (deb && !landed) {
        /* (past 5 s whatever is still in the air is put down: nothing is left hanging if a frame was long) */
        var moving = false, late = s >= 5;
        for (k = 0; k < fly.length; k++) { F = fly[k]; if (F.done || (s < F.t0 && !late)) continue; var a = late ? 1e3 : s - F.t0; place(k, F, a); if (a >= F.tf) F.done = true; moving = true; }
        if (moving) deb.instanceMatrix.needsUpdate = true;
        if (late) landed = true;
      }
      /* v2.25: what was lying on this building, or on anything that went with it, comes down with it — once inside the
         dust, and once more when everything of its own has landed */
      if (settles === 0 && s >= 1.1) { settles = 1; resettle(info.box); }
      if (settles === 1 && s >= 5.2) { settles = 2; resettle(info.box); }
      if (!settled && s >= 2.6) {
        settled = true; shake(near(0.3));
        if (mound) mound.scale.y = 1;
        var nf = Math.max(1, Math.min(3, Math.round(info.area / 160)));
        for (k = 0; k < nf; k++) fire(new THREE.Vector3(cx + rnd(-w, w) * 0.3, (info.moundTop || 1) * 0.6, cz + rnd(-dp, dp) * 0.3), rnd(1.8, 2.8), rnd(16, 28), { bare: true });
      }
    });
    shake(near(0.75));
    if (dcam < 120) glowAmt = Math.max(glowAmt, 0.35 * (1 - dcam / 120) + 0.1);
  }
  function fireZone(d) {
    if (!d || !d.p || fireZones[d.id]) return;
    var c = new THREE.Vector3(d.p[0], d.p[1], d.p[2]);
    var F = fire(c, d.r || 20, d.dur || 10);
    if (!F) return;
    fireZones[d.id] = F;
    if (d.k !== 'molotov') { var dd = camera ? camera.position.distanceTo(c) : 99; shake(Math.max(0, 0.3 - dd * 0.01)); }
  }
  function fireZoneEnd(id) {
    var F = fireZones[id];
    if (!F) return;
    fireStop(F);
    delete fireZones[id];
  }
  /* a new match: every fire is out, at once */
  function fireZonesReset() {
    for (var i = 0; i < fires.length; i++) fireFree(fires[i]);
    fires.length = 0; fireZones = {};
    smokersReset(); blastTimes.length = 0;   /* v2.20: and every wreck stops smoking */
    jetsReset(); later.length = 0;           /* v2.22: no flame, and no round still in the air, crosses into the next match */
    if (fireLight) fireLight.intensity = 0;
  }
  function updateFireZones(dt) { updateFires(dt); updateSmokers(dt); }

  /* v1.0j: the zone's red edge — a persistent vignette while outside. */
  var zoneEdgeEl = null;
  var zoneEdgeLast = -1;
  function zoneEdge(strength) {
    if (!zoneEdgeEl) zoneEdgeEl = document.getElementById('zone-edge');
    if (!zoneEdgeEl) return;
    var v = Math.round(Math.max(0, Math.min(1, strength)) * 20) / 20;   /* v1.0u: write the style only when it changes */
    if (v === zoneEdgeLast) return;
    zoneEdgeLast = v;
    zoneEdgeEl.style.opacity = String(v);
  }
  function damageFlash(strength) {
    if (!vignetteEl) return;
    vignetteEl.style.opacity = Math.min(1, 0.35 + strength);
    clearTimeout(vignetteT);
    vignetteT = setTimeout(function () { vignetteEl.style.opacity = 0; }, 350);
  }
  /* ===== v11.0 - EVERY HIT GETS ITS OWN BEARING =====
     One element, rotated and re-faded per hit, meant a second attacker ERASED
     the first: under crossfire the arrow thrashed between bearings and told
     you nothing — the exact "players need to clearly understand where shots
     are coming from" complaint. Each hit now spawns its own arc, several live
     at once, CSS animates the fade, and the node removes itself. Capped and
     pooled-by-removal so crossfire cannot grow the DOM. Signature unchanged:
     every caller keeps passing the same relative angle it always did. */
  function damageDirection(angle) {
    if (!indEl) return;
    while (indEl.children.length >= 6) indEl.removeChild(indEl.firstChild);
    var arc = document.createElement('i');
    arc.className = 'dmg-arc';
    arc.style.transform = 'rotate(' + angle + 'rad)';
    indEl.appendChild(arc);
    setTimeout(function () { if (arc.parentNode) arc.parentNode.removeChild(arc); }, 950);
  }
  var hmT = null;
  function hitmarker(kill) {
    if (!hitEl) return;
    hitEl.classList.toggle('kill', !!kill);
    hitEl.classList.add('show');
    clearTimeout(hmT);
    hmT = setTimeout(function () { hitEl.classList.remove('show'); }, kill ? 240 : 110);
    AudioSys.hitmark(kill);
  }
  var flashLevel = 0;
  function flashbang(intensity) {
    flashLevel = Math.max(flashLevel, intensity);
    AudioSys.flashRing(intensity);
  }
  function updateFlash(dt) {
    if (!flashEl) return;
    if (flashLevel > 0.003) {
      flashEl.style.opacity = Math.min(1, flashLevel);
      flashLevel *= Math.pow(0.5, dt * 1.6);
    } else if (flashLevel !== 0) {
      flashLevel = 0; flashEl.style.opacity = 0;
    }
  }

  /* ===== v9.11 TEAM PING =====
     A world-anchored marker with a label, visible THROUGH geometry
     (depthTest false) because the whole value of "enemy that way" is that the
     wall is between you and it. It fades on its own — a ping is a call-out, not
     a permanent objective, and a screen accumulating them is a screen nobody
     reads.
     Kept in FX rather than in the HUD because it lives in the world: it has a
     position, it gets closer as you approach, and it disappears behind you. */
  var PING_STYLE = {
    enemy:   { c: 0xff4a3c, t: 'ENEMY' },
    here:    { c: 0xffd166, t: 'HERE' },
    going:   { c: 0x6fd3ff, t: 'ON MY WAY' },
    need:    { c: 0x9be36f, t: 'NEED AMMO' },
    careful: { c: 0xffa64a, t: 'CAREFUL' },
    loot:    { c: 0xc79bff, t: 'LOOT' }
  };
  var pings = [];
  function teamPing(d) {
    if (!d || !scene) return;
    var st = PING_STYLE[d.k] || PING_STYLE.here;
    var g = new THREE.Group();
    var mat = new THREE.MeshBasicMaterial({ color: st.c, depthTest: false, transparent: true });
    var pin = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 6), mat);
    pin.rotation.x = Math.PI; pin.position.y = 1.1;
    g.add(pin);
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 20), mat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
    g.add(ring);
    g.position.set(d.x, d.y, d.z);
    g.renderOrder = 999;
    scene.add(g);
    pings.push({ g: g, mat: mat, born: performance.now(), label: st.t, name: d.name || '' });
    if (typeof AudioSys !== 'undefined' && AudioSys.pickup) AudioSys.pickup();
    if (typeof UI !== 'undefined' && UI.toast) UI.toast((d.name || 'Squad') + ': ' + st.t);
  }
  function updatePings() {
    var t = performance.now();
    for (var i = pings.length - 1; i >= 0; i--) {
      var p = pings[i], age = (t - p.born) / 7000;
      if (age >= 1) { scene.remove(p.g); pings.splice(i, 1); continue; }
      p.mat.opacity = Math.max(0, 1 - age);
      p.g.rotation.y += 0.02;
      p.g.position.y += Math.sin(t / 300) * 0.0015;
    }
  }

  return {
    teamPing: teamPing, updatePings: updatePings,
    init: init, initDOM: initDOM, update: update,
    tracer: tracer, streak: streak, impact: impact, bloodPuff: bloodPuff, muzzle: muzzle, shell: shell,
    damageNumber: damageNumber, pickupBurst: pickupBurst, softFlash: softFlash, groundFire: groundFire,
    fire: fire, fireStop: fireStop, fireSplash: fireSplash, mineBlast: mineBlast, _fires: function () { return fires; },   /* v2.19 */
    vehicleBlast: vehicleBlast, smoker: smoker, hullFxReset: hullFxReset, _smokers: function () { return smokers; },   /* v2.20 */
    collapse: collapse, structHit: structHit,   /* v2.21: a building comes down */
resettle: resettle, flameJet: flameJet, aflame: aflame, jetsReset: jetsReset, gunKind: gunKind, _jets: function () { return jets; }, _later: function () { return later; },   /* v2.22 */
    explosion: explosion, smokeCloud: smokeCloud, reconFlare: reconFlare, reconBurst: reconBurst,   /* v2.3 */
    shake: shake, applyShake: applyShake,
    damageFlash: damageFlash, damageDirection: damageDirection,
    hitmarker: hitmarker, flashbang: flashbang, updateFlash: updateFlash,
    empBlast: empBlast,   /* v15.0 */
    fireZone: fireZone, fireZoneEnd: fireZoneEnd, fireZonesReset: fireZonesReset,   /* v1.0b */
    zoneEdge: zoneEdge   /* v1.0j */
  };
})();
