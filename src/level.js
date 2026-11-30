import * as THREE from 'three';

// "Cinder Street, Block 1": grey-box street, alley, tenement lobby and hallway.
// x runs east, z runs south (street at z in [-6, 6]; the tenement is north, z < -9).
export class Level {
  constructor(scene, RAPIER, world) {
    this.scene = scene;
    this.R = RAPIER;
    this.world = world;
    this.boxes = [];
    this.flickers = [];
    this.pickups = [];
    this.mats = new Map();
    this.build();
  }

  mat(color, o = {}) {
    const key = `${color}|${o.rough ?? ''}|${o.emissive ?? ''}|${o.metal ?? ''}`;
    if (!this.mats.has(key)) {
      this.mats.set(
        key,
        new THREE.MeshStandardMaterial({
          color,
          roughness: o.rough ?? 0.85,
          metalness: o.metal ?? 0.05,
          emissive: o.emissive ?? 0x000000,
          emissiveIntensity: o.emissive ? 1.5 : 0,
        }),
      );
    }
    return this.mats.get(key);
  }

  // Box by corner coordinates. Collides unless collide:false.
  rect(x0, z0, x1, z1, h, o = {}) {
    const w = Math.abs(x1 - x0);
    const d = Math.abs(z1 - z0);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const y0 = o.y0 ?? 0;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(o.color ?? 0x20272d, o));
    mesh.position.set(cx, y0 + h / 2, cz);
    this.scene.add(mesh);
    if (o.collide !== false) {
      this.boxes.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, minY: y0, maxY: y0 + h });
      this.world.createCollider(this.R.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(cx, y0 + h / 2, cz));
    }
    return mesh;
  }

  lamp(x, z, color = 0xffc27a, intensity = 150) {
    this.rect(x - 0.08, z - 0.08, x + 0.08, z + 0.08, 5, { color: 0x111418, collide: false });
    this.rect(x - 0.3, z - 0.15, x + 0.3, z + 0.15, 0.15, { y0: 5, color: 0x111418, collide: false });
    const bulb = this.rect(x - 0.2, z - 0.1, x + 0.2, z + 0.1, 0.06, { y0: 4.93, color: 0xffe0b0, emissive: 0xffd9a0, collide: false });
    bulb.name = 'bulb';
    const l = new THREE.PointLight(color, intensity, 26, 2);
    l.position.set(x, 4.7, z);
    this.scene.add(l);
    return l;
  }

  car(x, z, color, along = true) {
    const [w, d] = along ? [4.4, 1.9] : [1.9, 4.4];
    this.rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 1.1, { color, rough: 0.35, metal: 0.4, y0: 0.25 });
    const [cw, cd] = along ? [2.3, 1.7] : [1.7, 2.3];
    this.rect(x - cw / 2, z - cd / 2, x + cw / 2, z + cd / 2, 0.55, { color: 0x0b0e12, rough: 0.1, metal: 0.6, y0: 1.35, collide: false });
  }

  neon(text, x, y, z, w, h, color, faceZ) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 128);
    g.font = 'bold 88px Georgia, serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 22; g.fillStyle = color;
    g.fillText(text, 256, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(x, y, z);
    if (faceZ < 0) m.rotation.y = Math.PI;
    this.scene.add(m);
    const l = new THREE.PointLight(color, 30, 16, 2);
    l.position.set(x, y, z + faceZ * 1.5);
    this.scene.add(l);
    this.flickers.push({ light: l, mesh: m, base: 30, t: Math.random() * 10 });
  }

  windows(x0, x1, zFace, dirZ, rows = 3) {
    for (let x = x0 + 1.5; x < x1 - 1; x += 3.2) {
      for (let r = 0; r < rows; r++) {
        const lit = Math.random() < 0.28;
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(1.3, 1.6),
          new THREE.MeshStandardMaterial({
            color: 0x06080a,
            emissive: lit ? 0xffb868 : 0x000000,
            emissiveIntensity: lit ? 0.9 : 0,
            roughness: 0.2,
          }),
        );
        m.position.set(x, 4 + r * 3, zFace + dirZ * 0.02);
        if (dirZ < 0) m.rotation.y = Math.PI;
        this.scene.add(m);
      }
    }
  }

  build() {
    const { scene, R, world } = this;
    // ground (visual, with puddles) + physics floor
    world.createCollider(R.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
    const road = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.22, metalness: 0.35 }));
    road.rotation.x = -Math.PI / 2;
    scene.add(road);
    for (let i = 0; i < 14; i++) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(0.8 + Math.random() * 1.6, 20), new THREE.MeshStandardMaterial({ color: 0x222f3a, roughness: 0.02, metalness: 0.6 }));
      p.rotation.x = -Math.PI / 2;
      p.position.set(-36 + Math.random() * 72, 0.012, -5 + Math.random() * 10);
      scene.add(p);
    }
    // lane markings
    for (let x = -40; x < 40; x += 6) this.rect(x, -0.08, x + 2.4, 0.08, 0.01, { color: 0x6a6757, collide: false, y0: 0.005, rough: 0.5 });
    // kerbs / sidewalks
    this.rect(-40, -9, 40, -6, 0.15, { color: 0x2a3036, collide: false });
    this.rect(-40, 6, 40, 9, 0.15, { color: 0x2a3036, collide: false });

    // south side: continuous blank-faced buildings
    this.rect(-45, 9, 45, 18, 14, { color: 0x1a1f25 });
    this.windows(-40, 40, 9, -1);
    this.neon('DINER', -2, 6, 8.9, 5, 1.3, '#ff3b4a', -1);
    this.neon('OPEN 24', -22, 3.2, 8.9, 3.2, 0.8, '#6fd8ff', -1);

    // north side: facade with alley (x -16..-12) and tenement door (x 18..21)
    const fz = -9;
    const F = 10;
    this.rect(-45, fz - 0.6, -16, fz, F, { color: 0x1d2329 });
    this.rect(-12, fz - 0.6, 18, fz, F, { color: 0x1d2329 });
    this.rect(21, fz - 0.6, 45, fz, F, { color: 0x20262c });
    this.rect(18, fz - 0.6, 21, fz, F - 3, { y0: 3, color: 0x1d2329 });
    this.windows(-40, -16, fz, 1);
    this.windows(-12, 18, fz, 1);
    this.windows(21, 40, fz, 1);
    this.neon('HOTEL CINDER', 19.5, 3.55, fz + 0.05, 3.2, 0.5, '#ffb040', 1);

    // alley B (dead end) with dumpster and bench
    this.rect(-17, -34, -16, fz, 10, { color: 0x181d22 });
    this.rect(-12, -34, -11, fz, 10, { color: 0x181d22 });
    this.rect(-17, -35, -11, -34, 10, { color: 0x181d22 });
    this.rect(-16, -33, -14, -30.5, 1.4, { color: 0x1c3a2c, rough: 0.5 }); // dumpster
    this.rect(-13.6, -22, -12, -20.4, 0.9, { color: 0x3a3228 }); // bench stand-in
    const al = new THREE.PointLight(0x7fb8ff, 22, 20, 2);
    al.position.set(-14, 4, -20);
    scene.add(al);
    this.flickers.push({ light: al, base: 22, t: 3 });

    // street dressing: cars (cover), barrels, hydrant
    this.car(-18, -2.8, 0x3b4a52);
    this.car(-5, 3.2, 0x5a3333);
    this.car(7, -3.4, 0x2f3b30, true);
    this.car(30, 2.5, 0x41414a);
    for (const [x, z] of [[10, 4.8], [10.9, 5.4], [11.6, 4.7]]) this.rect(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.9, { color: 0x4a2a1a, rough: 0.5, metal: 0.4 });
    this.rect(-30.2, -7.4, -29.8, -7.0, 0.8, { color: 0x6b1d1d, collide: false });
    // street lamps
    for (const x of [-30, -12, 4, 22]) this.lamp(x, -6.6);
    this.lamp(-20, 6.6, 0xffc27a, 110);

    // tenement lobby: x 12..28, z -22..-9. door gap in facade is x 18..21
    const T = 0.4;
    this.rect(11.6, -22, 12, -9.6, 3.6, { color: 0x2a2620 });
    this.rect(28, -22, 28.4, -9.6, 3.6, { color: 0x2a2620 });
    this.rect(11.6, -22.4, 18, -22, 3.6, { color: 0x2a2620 });
    this.rect(22, -22.4, 28.4, -22, 3.6, { color: 0x2a2620 });
    this.rect(11.6, -22, 28.4, -9.6, 0.4, { y0: 3.6, color: 0x15181b }); // ceiling
    this.rect(12, -22, 28, -9.6, 0.02, { color: 0x2c2822, collide: false, y0: 0.01, rough: 0.3 });
    // lobby cover: crates, reception desk
    this.rect(14, -16, 16, -14.6, 1.1, { color: 0x4a3b28 });
    this.rect(23.5, -17, 26.5, -15.6, 1.0, { color: 0x3a2f24 });
    this.rect(22, -12, 23, -11, 0.9, { color: 0x4a3b28 });
    const lobbyLight = new THREE.PointLight(0xffa860, 60, 18, 2);
    lobbyLight.position.set(20, 3.1, -15);
    scene.add(lobbyLight);
    this.flickers.push({ light: lobbyLight, base: 60, t: 7 });

    // hallway north from the lobby: x 18..22, z -22..-52
    this.rect(17.6, -52, 18, -22.4, 3.6, { color: 0x252a2b });
    this.rect(22, -52, 22.4, -22.4, 3.6, { color: 0x252a2b });
    this.rect(17.6, -52.4, 22.4, -52, 3.6, { color: 0x252a2b });
    this.rect(17.6, -52, 22.4, -22.4, 0.4, { y0: 3.6, color: 0x15181b });
    this.rect(18, -52, 22, -22.4, 0.02, { color: 0x1e2220, collide: false, y0: 0.01, rough: 0.3 });
    // side flat: x 8..17.6, z -42..-30, door gap z -38..-34 in the hallway's west wall
    this.rect(17.6, -42, 18, -38, 3.6, { color: 0x252a2b });
    this.rect(17.6, -34, 18, -30, 3.6, { color: 0x252a2b });
    this.rect(7.6, -42.4, 17.6, -42, 3.6, { color: 0x252a2b });
    this.rect(7.6, -30, 17.6, -29.6, 3.6, { color: 0x252a2b });
    this.rect(7.6, -42, 8, -30, 3.6, { color: 0x252a2b });
    this.rect(7.6, -42.4, 17.6, -29.6, 0.4, { y0: 3.6, color: 0x15181b });
    this.rect(9.5, -41, 11, -39.5, 1.0, { color: 0x3a3228 });
    const flatLight = new THREE.PointLight(0xffd29a, 20, 12, 2);
    flatLight.position.set(12, 3, -36);
    scene.add(flatLight);
    for (const [z, c] of [[-28, 0xcfe6ff], [-44, 0xcfe6ff]]) {
      const l = new THREE.PointLight(c, 20, 14, 2);
      l.position.set(20, 3.2, z);
      scene.add(l);
      this.flickers.push({ light: l, base: 20, t: z });
    }
    // roof door at the end of the hallway
    this.roofDoor = { x: 20, z: -50.2 };
    this.rect(19, -52, 21, -51.7, 2.5, { color: 0x1f6b52, emissive: 0x0d3a2b, collide: false });
    this.addLight(0x6bffc0, 16, 20, 3, -49.5);

    // pickups
    this.addPickup('weapon', 'mp', -14.8, -21.2);
    this.addPickup('weapon', 'shotgun', 24.5, -20.8);
    this.addPickup('steady', null, -13, -26);
    this.addPickup('steady', null, 20, -35);
    this.addPickup('ammo', null, -6, -7.6);
    this.addPickup('ammo', null, 14.5, -20);
    this.addPickup('ammo', null, 12.5, -33);
  }

  addLight(color, intensity, x, y, z) {
    const l = new THREE.PointLight(color, intensity, 12, 2);
    l.position.set(x, y, z);
    this.scene.add(l);
  }

  addPickup(kind, id, x, z) {
    const colors = { weapon: 0xffb040, steady: 0x59d6ff, ammo: 0x7aff7a };
    const size = kind === 'weapon' ? [0.5, 0.15, 0.2] : kind === 'steady' ? [0.14, 0.22, 0.14] : [0.3, 0.2, 0.2];
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshStandardMaterial({ color: colors[kind], emissive: colors[kind], emissiveIntensity: 1.2 }),
    );
    m.position.set(x, 0.75, z);
    this.scene.add(m);
    const l = new THREE.PointLight(colors[kind], 3, 4, 2);
    l.position.set(x, 1, z);
    this.scene.add(l);
    this.pickups.push({ kind, id, x, z, mesh: m, taken: false });
  }

  // ---- queries ----
  isInside(x, z) {
    return z < -9.3 && x > 7 && x < 29;
  }

  resolveCircle(p, r) {
    for (const b of this.boxes) {
      if (b.maxY < 0.3 || b.minY > 1.9) continue;
      const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
      let dx = p.x - cx;
      let dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r;
          p.z = cz + (dz / d) * r;
        } else {
          // centre inside the box: push out along the shallowest axis
          const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z;
          const m = Math.min(l, rr, t, bt);
          if (m === l) p.x = b.minX - r;
          else if (m === rr) p.x = b.maxX + r;
          else if (m === t) p.z = b.minZ - r;
          else p.z = b.maxZ + r;
        }
      }
    }
  }

  // Ray vs all boxes. Returns { t, n:[x,y,z] } or null.
  raycast(o, d, max = 100) {
    let best = max;
    let n = null;
    for (const b of this.boxes) {
      let tmin = 0;
      let tmax = best;
      let axis = -1;
      let sign = 0;
      const lo = [b.minX, b.minY, b.minZ];
      const hi = [b.maxX, b.maxY, b.maxZ];
      const oo = [o.x, o.y, o.z];
      const dd = [d.x, d.y, d.z];
      let ok = true;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(dd[i]) < 1e-9) {
          if (oo[i] < lo[i] || oo[i] > hi[i]) { ok = false; break; }
        } else {
          let t1 = (lo[i] - oo[i]) / dd[i];
          let t2 = (hi[i] - oo[i]) / dd[i];
          let s = -1;
          if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
          if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) { ok = false; break; }
        }
      }
      if (ok && axis >= 0 && tmin < best) {
        best = tmin;
        n = [0, 0, 0];
        n[axis] = sign;
      }
    }
    return n ? { t: best, n } : null;
  }

  hasLOS(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    const dir = { x: dx / len, y: dy / len, z: dz / len };
    return !this.raycast(a, dir, len - 0.05);
  }

  update(dt, time) {
    for (const f of this.flickers) {
      f.t += dt;
      const n = Math.sin(f.t * 23) * Math.sin(f.t * 7.3) + Math.sin(f.t * 61) * 0.3;
      const off = n > 1.0 && Math.sin(f.t * 1.7) > 0.6;
      f.light.intensity = f.base * (off ? 0.15 : 1);
      if (f.mesh) f.mesh.material.opacity = 1;
    }
    for (const p of this.pickups) {
      if (p.taken) continue;
      p.mesh.rotation.y = time * 1.5;
      p.mesh.position.y = 0.75 + Math.sin(time * 2 + p.x) * 0.06;
    }
  }
}
