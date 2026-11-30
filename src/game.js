import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Level } from './level.js';
import { Character, Ragdoll, loadCharacterAsset } from './character.js';
import { Post, Rain, Effects } from './fx.js';
import { AudioFX } from './audio.js';
import { WEAPONS } from './weapons.js';
import { Autopilot } from './commands.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerpAngle = (a, b, t) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
};

const ENEMY_SPAWNS = [
  { type: 'thug', x: -17.5, z: -5.2 },
  { type: 'thug', x: -4.5, z: 5.2 },
  { type: 'thug', x: 16, z: -17 },
  { type: 'thug', x: 25.5, z: -13 },
  { type: 'thug', x: 12.5, z: -36 },
  { type: 'gunman', x: 20, z: -47 },
];
const TYPES = {
  thug: { hp: 60, speed: 3.4, range: 9, rof: 1.1, burst: 1, dmg: 8, tint: 0x6e5c48 },
  gunman: { hp: 90, speed: 2.2, range: 12, rof: 1.7, burst: 4, dmg: 5, tint: 0x2c3540 },
};

export class Game {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.state = 'loading'; // loading | title | playing | paused | dead | won
    this.ts = 1; // world time scale (Hush Time)
    this.time = 0;
    this.stats = { shots: 0, hits: 0, kills: 0, t: 0 };
    this.yaw = Math.PI / 2;
    this.pitch = -0.08;
    this.shoulder = 1;
    this.kick = 0;
    this.shake = 0;
    this.hitStop = 0;
    this.hurt = 0;
    this.hintT = 0;
    this.fired = new Set();
    this.heartT = 0;
    this.frozen = false;
    this.lastLook = 0;
  }

  async init() {
    await RAPIER.init();
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.7;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b10);
    this.scene.fog = new THREE.FogExp2(0x0a1016, 0.026);
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 120);
    this.scene.add(new THREE.HemisphereLight(0x4a6c8c, 0x101018, 1.6));
    const moon = new THREE.DirectionalLight(0x6f8fb8, 0.5);
    moon.position.set(-20, 40, 10);
    this.scene.add(moon);

    this.level = new Level(this.scene, RAPIER, this.world);
    this.fx = new Effects(this.scene);
    this.rain = new Rain(this.scene);
    this.post = new Post(this.renderer, this.scene, this.camera);
    this.audio = new AudioFX();
    this.audio.volume = this.settings.volume;
    this.fill = new THREE.PointLight(0x9fbfe0, 6, 9, 2);
    this.scene.add(this.fill);
    this.flash = new THREE.PointLight(0xffd9a0, 0, 14, 2);
    this.scene.add(this.flash);
    this.flashT = 0;

    this.asset = await loadCharacterAsset(window.__UAL_URL ?? `${import.meta.env.BASE_URL}assets/ual/UAL1_Standard.glb`);
    this.spawnAll();
    this.ap = new Autopilot(this);
    this.applyLook();
    this.bindInput();
    window.addEventListener('resize', () => this.applyLook());
    this.state = 'title';
  }

  // ---------- setup ----------
  spawnAll() {
    this.player = {
      pos: new THREE.Vector3(-35, 0, 2),
      vel: new THREE.Vector3(),
      face: Math.PI / 2,
      hp: 100,
      dead: false,
      steadies: 1,
      gauge: 60,
      hushOn: false,
      hushT: 0,
      diveT: 0,
      diveDir: new THREE.Vector3(),
      fireT: 0,
      reloadT: 0,
      aimT: 0,
      cur: 'pistol',
      inv: {
        pistol: { have: true, mag: 12, reserve: 48 },
        mp: { have: false, mag: 0, reserve: 0 },
        shotgun: { have: false, mag: 0, reserve: 0 },
      },
    };
    this.pchar = new Character(this.asset, { tint: 0x3d434a });
    this.scene.add(this.pchar.root);
    this.attachGun(this.pchar);
    this.enemies = ENEMY_SPAWNS.map((s) => this.makeEnemy(s));
    this.corpses = [];
    this.lastShotPos = null;
  }

  attachGun(ch) {
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.22), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, metalness: 0.7 }));
    gun.position.set(0, 0.06, 0.1);
    const hand = ch.bones.hand_r;
    if (hand) hand.add(gun);
    ch.gun = gun;
  }

  makeEnemy(s) {
    const T = TYPES[s.type];
    const ch = new Character(this.asset, { tint: T.tint });
    this.scene.add(ch.root);
    this.attachGun(ch);
    const e = {
      type: s.type, T, ch, hp: T.hp, pos: new THREE.Vector3(s.x, 0, s.z), face: Math.random() * 6.28,
      state: 'idle', fireT: 1 + Math.random(), burstLeft: 0, stagger: 0, ragdoll: null, vel: new THREE.Vector3(),
      alertDelay: 0,
    };
    ch.root.position.copy(e.pos);
    ch.play('Pistol_Idle_Loop');
    return e;
  }

  applyLook() {
    const psx = this.settings.look === 'psx';
    const aspect = window.innerWidth / window.innerHeight;
    const h = psx ? 360 : Math.round(window.innerHeight * Math.min(window.devicePixelRatio || 1, 1.5) * this.settings.scale);
    const w = Math.round(h * aspect);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.canvas.style.imageRendering = psx ? 'pixelated' : 'auto';
    this.post.noir.uniforms.psx.value = psx ? 1 : 0;
  }

  bindInput() {
    const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    const down = (e) => {
      if (e.repeat || typing(e)) return;
      this.keys.add(e.code);
      if (this.state !== 'playing') {
        if (e.code === 'Enter' && (this.state === 'dead' || this.state === 'won')) location.reload();
        return;
      }
      const p = this.player;
      switch (e.code) {
        case 'KeyR': this.startReload(); break;
        case 'Digit1': this.swap('pistol'); break;
        case 'Digit2': this.swap('mp'); break;
        case 'Digit3': this.swap('shotgun'); break;
        case 'Space': this.dive(); break;
        case 'ShiftLeft': case 'ShiftRight': if (p.gauge > 5) p.hushOn = !p.hushOn; break;
        case 'KeyH': this.useSteady(); break;
        case 'KeyX': this.shoulder *= -1; break;
        case 'KeyL': this.settings.set('look', this.settings.look === 'psx' ? 'modern' : 'psx'); this.applyLook(); this.syncMenu(); break;
        case 'F3': $('debug').classList.toggle('on'); break;
      }
    };
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (e.code === 'Enter' && this.state === 'playing') { $('cmdInput').focus(); e.preventDefault(); return; }
      if (['Space', 'ShiftLeft', 'Tab', 'F3'].includes(e.code)) e.preventDefault();
      down(e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    // touch: drag on the canvas to look around
    let tp = null;
    this.canvas.addEventListener('touchstart', (e) => { tp = e.touches[0]; }, { passive: true });
    this.canvas.addEventListener('touchmove', (e) => {
      if (!tp || this.state !== 'playing' || this.frozen) return;
      const t = e.touches[0];
      this.yaw -= (t.clientX - tp.clientX) * 0.006 * this.settings.sens;
      this.pitch = clamp(this.pitch - (t.clientY - tp.clientY) * 0.005 * this.settings.sens, -1.1, 1.1);
      tp = t;
      this.lastLook = performance.now();
    }, { passive: true });
    this.canvas.addEventListener('click', () => {
      if (this.state === 'playing' && !this.noLock && document.pointerLockElement !== this.canvas && !this.frozen) this.canvas.requestPointerLock?.();
    });
    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || (document.pointerLockElement !== this.canvas && !this.noLock)) return;
      this.lastLook = performance.now();
      this.yaw -= e.movementX * 0.0022 * this.settings.sens;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022 * this.settings.sens, -1.1, 1.1);
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.canvas && this.state === 'playing' && !this.noLock && !this.frozen) this.pause();
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.left = this.mouse.right = false; });
  }

  // Compact world snapshot for the command interpreter.
  describeState() {
    const p = this.player;
    const r = (n) => Math.round(n * 10) / 10;
    return {
      you: { x: r(p.pos.x), z: r(p.pos.z), hp: Math.round(p.hp), steadies: p.steadies, weapon: p.cur, mag: this.inv.mag, reserve: this.inv.reserve, hushGauge: Math.round(p.gauge), slowmo: p.hushOn, inCover: this.ap.inCover, fireAtWill: this.ap.fireAtWill },
      enemies: this.enemies.map((e, i) => ({ i, type: e.type, x: r(e.pos.x), z: r(e.pos.z), dist: r(e.pos.distanceTo(p.pos)), alive: e.hp > 0, alerted: e.state !== 'idle' })),
      pickupsLeft: this.level.pickups.filter((k) => !k.taken).map((k) => ({ kind: k.kind, id: k.id, x: k.x, z: k.z })),
      objective: 'reach the roof door at the end of the tenement hallway',
    };
  }

  // ---------- flow ----------
  start(noLock = false) {
    noLock = noLock || (window.matchMedia?.('(pointer: coarse)').matches ?? false);
    this.noLock = noLock;
    this.audio.init();
    this.audio.setVolume(this.settings.volume);
    if (!noLock) {
      // Pointer lock can be refused (embedded frames, some browsers): fall back to free mouse look.
      document.addEventListener('pointerlockerror', () => { this.noLock = true; }, { once: true });
      try { this.canvas.requestPointerLock?.()?.catch?.(() => { this.noLock = true; }); } catch { this.noLock = true; }
    }
    this.state = 'playing';
    $('menu').classList.remove('on');
    $('hud').classList.add('on');
    this.say('Type or speak orders below: "attack the nearest thug", "take cover", "go to the lobby".', 7);
    this.objective('Get to the roof.');
  }

  pause() {
    this.state = 'paused';
    this.mouse.left = this.mouse.right = false;
    $('menu').classList.add('on');
    $('menuTitle').textContent = 'PAUSED';
    $('startBtn').textContent = 'Resume';
  }

  syncMenu() {
    document.querySelectorAll('[name=look]').forEach((r) => (r.checked = r.value === this.settings.look));
  }

  say(text, secs = 4) {
    $('hint').textContent = text;
    $('hint').classList.add('on');
    this.hintT = secs;
  }

  objective(text) {
    $('objective').textContent = text;
  }

  // ---------- player actions ----------
  get weapon() { return WEAPONS[this.player.cur]; }
  get inv() { return this.player.inv[this.player.cur]; }

  swap(id) {
    const p = this.player;
    if (!p.inv[id].have || p.cur === id || p.dead) return;
    p.cur = id;
    p.reloadT = 0;
    p.fireT = 0.25;
    this.audio.click();
  }

  startReload() {
    const p = this.player;
    const w = this.weapon;
    const inv = this.inv;
    if (p.reloadT > 0 || inv.mag >= w.mag || inv.reserve <= 0 || p.dead) return;
    p.reloadT = w.reload;
    this.audio.reload();
    this.pchar.once('Pistol_Reload', { dur: w.reload });
  }

  dive() {
    const p = this.player;
    if (p.diveT > 0 || p.dead) return;
    const m = this.moveInput();
    const f = this.forward();
    if (m.lengthSq() > 0) p.diveDir.copy(m).normalize();
    else p.diveDir.set(f.x, 0, f.z).normalize();
    p.diveT = 0.8;
    p.hushT = 2.6;
    p.face = Math.atan2(p.diveDir.x, p.diveDir.z);
    this.pchar.lock = 0;
    this.pchar.once('Roll', { dur: 0.8 });
    this.say('THROW — Hush Time engaged. Shoot while airborne.', 3);
  }

  setHush(on) {
    const p = this.player;
    p.hushOn = on && p.gauge > 5;
  }

  // Freeze the whole simulation (typing, listening, waiting for Claude).
  setFrozen(f) {
    if (this.frozen === f) return;
    this.frozen = f;
    this.mouse.left = this.mouse.right = false;
    const c = this.audio.ctx;
    if (c) (f ? c.suspend() : c.resume()).catch?.(() => {});
    $('frozen').classList.toggle('on', f);
  }

  useSteady() {
    const p = this.player;
    if (p.steadies > 0 && p.hp < 100 && !p.dead) {
      p.steadies--;
      p.hp = Math.min(100, p.hp + 50);
      this.audio.pickup();
    }
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
  }

  right() {
    return new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  moveInput() {
    const k = this.keys;
    const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const r = this.right();
    const v = new THREE.Vector3();
    if (k.has('KeyW')) v.add(f);
    if (k.has('KeyS')) v.sub(f);
    if (k.has('KeyD')) v.add(r);
    if (k.has('KeyA')) v.sub(r);
    return v.lengthSq() > 0 ? v.normalize() : v;
  }

  headPos() {
    const p = this.player.pos;
    return new THREE.Vector3(p.x, 1.45, p.z).addScaledVector(this.right(), 0.5 * this.shoulder);
  }

  // Closest enemy hit along a ray: { t, enemy, head } or null
  rayEnemies(o, d, max) {
    let best = null;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      // head sphere
      const c = new THREE.Vector3(e.pos.x, 1.62, e.pos.z);
      const oc = o.clone().sub(c);
      const b = oc.dot(d);
      const cc = oc.lengthSq() - 0.17 * 0.17;
      const disc = b * b - cc;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < max && (!best || t < best.t)) best = { t, enemy: e, head: true };
      }
      // body cylinder
      const dx = d.x, dz = d.z;
      const a = dx * dx + dz * dz;
      if (a > 1e-8) {
        const ox = o.x - e.pos.x, oz = o.z - e.pos.z;
        const bb = ox * dx + oz * dz;
        const c2 = ox * ox + oz * oz - 0.33 * 0.33;
        const dd = bb * bb - a * c2;
        if (dd >= 0) {
          const t = (-bb - Math.sqrt(dd)) / a;
          const y = o.y + d.y * t;
          if (t > 0 && t < max && y > 0.05 && y < 1.5 && (!best || t < best.t)) best = { t, enemy: e, head: false };
        }
      }
    }
    return best;
  }

  fire() {
    const p = this.player;
    const w = this.weapon;
    const inv = this.inv;
    if (p.fireT > 0 || p.reloadT > 0 || p.dead) return;
    if (inv.mag <= 0) {
      this.audio.click();
      p.fireT = 0.3;
      if (inv.reserve > 0) this.startReload();
      return;
    }
    inv.mag--;
    p.fireT = w.rof;
    this.stats.shots++;
    const origin = this.headPos();
    const moving = p.vel.lengthSq() > 1;
    const spread = w.spread + (moving ? w.moveSpread : 0) + (p.diveT > 0 ? 0.02 : 0);
    const muzzle = new THREE.Vector3(p.pos.x, 1.28, p.pos.z).addScaledVector(new THREE.Vector3(Math.sin(p.face), 0, Math.cos(p.face)), 0.6);
    let anyHit = false;
    let killed = false;
    for (let i = 0; i < w.pellets; i++) {
      const d = this.forward();
      d.x += (Math.random() - 0.5) * spread * 2;
      d.y += (Math.random() - 0.5) * spread * 2;
      d.z += (Math.random() - 0.5) * spread * 2;
      d.normalize();
      const wh = this.level.raycast(origin, d, 90);
      const maxT = wh ? wh.t : 90;
      const eh = this.rayEnemies(origin, d, maxT);
      const t = eh ? eh.t : maxT;
      const hit = origin.clone().addScaledVector(d, t);
      this.fx.tracer(muzzle, hit);
      if (eh) {
        anyHit = true;
        const dmg = w.dmg * (eh.head ? 3 : 1);
        if (this.damageEnemy(eh.enemy, dmg, d, eh.head, w.impulse)) killed = true;
        this.fx.burst(hit, 0x8a0f0f, 8, 3, 0.5);
      } else if (wh) {
        this.fx.burst(hit, 0xffd9a0, 5, 3, 0.3);
        this.fx.decal(hit, new THREE.Vector3(...wh.n));
      }
    }
    if (anyHit) this.stats.hits++;
    this.audio.shot(w.sound);
    this.flash.position.copy(muzzle);
    this.flash.intensity = 45;
    this.flashT = 0.05;
    this.kick += w.kick;
    this.pitch = clamp(this.pitch + w.recoil * (0.6 + Math.random() * 0.8), -1.1, 1.1);
    this.yaw += (Math.random() - 0.5) * w.recoil * 0.5;
    this.shake = Math.max(this.shake, w.shake);
    p.aimT = 0.5;
    if (this.player.cur === 'pistol' && p.diveT <= 0 && p.vel.lengthSq() < 1) this.pchar.once('Pistol_Shoot', { dur: 0.18 });
    this.lastShotPos = p.pos.clone();
    for (const e of this.enemies) {
      if (e.hp > 0 && e.state === 'idle' && e.pos.distanceTo(p.pos) < 26) this.alert(e, 0.2 + Math.random() * 0.4);
    }
    if (killed) { this.hitStop = 0.04; }
    $('hitmarker').classList.toggle('on', anyHit);
    if (anyHit) setTimeout(() => $('hitmarker').classList.remove('on'), 90);
    if (inv.mag === 0 && inv.reserve > 0) this.startReload();
  }

  alert(e, delay = 0.3) {
    if (e.state === 'idle') { e.state = 'combat'; e.alertDelay = delay; }
  }

  damageEnemy(e, dmg, dir, head, impulse) {
    e.hp -= dmg;
    this.audio.hit(true);
    this.alert(e, 0);
    if (e.hp > 0) {
      e.stagger = 0.5;
      e.ch.lock = 0;
      e.ch.once(head ? 'Hit_Head' : 'Hit_Chest', { dur: 0.5 });
      return false;
    }
    this.kill(e, dir, impulse, head);
    return true;
  }

  kill(e, dir, impulse, head) {
    this.stats.kills++;
    this.player.gauge = Math.min(100, this.player.gauge + 22);
    e.state = 'dead';
    e.ch.root.position.copy(e.pos);
    e.ch.root.rotation.y = e.face;
    e.ch.model.updateMatrixWorld(true);
    const v = e.vel.clone().multiplyScalar(0.5);
    e.ragdoll = new Ragdoll(this.R, this.world, e.ch, v);
    const part = head ? e.ragdoll.byName.Head : e.ragdoll.byName.spine_02;
    e.ragdoll.impulse(part ? (head ? 'Head' : 'spine_02') : 'pelvis', dir, impulse * 1.6);
    e.ragdoll.impulse('pelvis', dir, impulse * 0.8);
    this.corpses.push(e);
    if (this.corpses.length > 8) {
      const old = this.corpses.shift();
      old.ragdoll?.dispose();
      this.scene.remove(old.ch.root);
      old.ragdoll = null;
    }
    this.fx.burst(new THREE.Vector3(e.pos.x, 1.3, e.pos.z), 0x6a0a0a, 16, 4, 0.8);
    if (this.enemies.every((x) => x.hp <= 0)) this.objective('Clear. Get to the roof door.');
  }

  hurtPlayer(dmg) {
    const p = this.player;
    if (p.dead) return;
    p.hp -= dmg;
    this.hurt = 1;
    this.shake = Math.max(this.shake, 0.12);
    this.audio.hit(true);
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      this.state = 'dead';
      this.mouse.left = this.mouse.right = false;
      this.pchar.root.position.copy(p.pos);
      this.pchar.root.rotation.y = p.face;
      this.pchar.model.updateMatrixWorld(true);
      const d = new THREE.Vector3(Math.sin(p.face), 0.2, Math.cos(p.face)).multiplyScalar(-1);
      this.pragdoll = new Ragdoll(this.R, this.world, this.pchar, p.vel.clone());
      this.pragdoll.impulse('spine_02', d, 5);
      document.exitPointerLock?.();
      $('end').innerHTML = '<h1>YOU DIED</h1><p><button onclick="location.reload()" style="pointer-events:auto">Try again</button></p>';
      $('end').classList.add('on');
    }
  }

  // ---------- per-frame ----------
  frame(dtReal) {
    dtReal = Math.min(dtReal, 0.05);
    const live = this.state === 'playing' || this.state === 'dead' || this.state === 'won';
    if (live && !this.frozen) this.step(dtReal);
    else if (this.state === 'title' || this.state === 'paused') this.menuCam(dtReal);
    this.post.render(dtReal);
  }

  menuCam(dt) {
    this.time += dt;
    const t = this.time * 0.1;
    this.camera.position.set(-30 + Math.sin(t) * 4, 2.2, 3.5);
    this.camera.lookAt(-18, 1.6, -2);
    this.level.update(dt, this.time);
    this.rain.update(dt, this.camera.position, 0);
    this.post.noir.uniforms.hush.value = 0;
    this.pchar.root.visible = false;
  }

  step(dtReal) {
    const p = this.player;
    this.pchar.root.visible = true;
    // Hush Time
    const wantSlow = (p.hushOn || p.hushT > 0 || p.dead) && !(p.dead && this.ts < 0.5);
    const target = p.dead ? 0.35 : wantSlow ? 0.25 : 1;
    this.ts += (target - this.ts) * Math.min(1, dtReal * 9);
    if (p.hushOn) {
      p.gauge -= 12 * dtReal;
      if (p.gauge <= 0) { p.gauge = 0; p.hushOn = false; }
    }
    p.hushT = Math.max(0, p.hushT - dtReal);
    let dtWorld = dtReal * this.ts;
    if (this.hitStop > 0) { this.hitStop -= dtReal; dtWorld *= 0.05; }
    const dtP = dtReal * clamp(this.ts * 2.2, 0, 1); // player runs faster than the world during Hush Time
    const hush = clamp((1 - this.ts) / 0.75, 0, 1);
    this.post.noir.uniforms.hush.value = hush;
    this.audio.setHush(hush);
    if (hush > 0.4) {
      this.heartT -= dtReal;
      if (this.heartT <= 0) { this.audio.heartbeat(); this.heartT = 0.85; }
    }
    this.time += dtWorld;
    if (this.state === 'playing') this.stats.t += dtReal;

    if (!p.dead) this.updatePlayer(dtP, dtWorld);
    else if (this.pragdoll) this.pragdoll.update();
    for (const e of this.enemies) this.updateEnemy(e, dtWorld);

    this.world.timestep = Math.max(dtWorld, 1 / 240);
    this.world.step();
    this.level.update(dtWorld, this.time);
    this.fx.update(dtReal);
    this.updateCamera(dtReal);
    const inside = this.level.isInside(this.camera.position.x, this.camera.position.z) ? 1 : 0;
    this.indoors = (this.indoors ?? 0) + (inside - (this.indoors ?? 0)) * Math.min(1, dtReal * 4);
    this.audio.setIndoors?.(this.indoors);
    this.rain.update(dtWorld, this.camera.position, this.indoors);
    this.flashT -= dtReal;
    if (this.flashT <= 0) this.flash.intensity = 0;
    this.hurt = Math.max(0, this.hurt - dtReal * 2.5);
    this.post.noir.uniforms.hurt.value = this.hurt;
    this.fill.position.set(this.player.pos.x - Math.sin(this.yaw) * 1.5, 2.6, this.player.pos.z - Math.cos(this.yaw) * 1.5);
    this.pickups();
    this.beats();
    this.updateHud(dtReal);
  }

  updatePlayer(dt, dtWorld) {
    const p = this.player;
    const w = this.weapon;
    const inv = this.inv;
    const ap = this.ap.control(dt);
    let apFire = false;
    if (ap.aim) {
      const h = this.headPos();
      const dx = ap.aim.x - h.x, dz = ap.aim.z - h.z, dy = ap.aim.y - h.y;
      const ty = Math.atan2(dx, dz);
      const tpitch = Math.atan2(dy, Math.hypot(dx, dz));
      this.yaw = lerpAngle(this.yaw, ty, Math.min(1, dt * 10));
      this.pitch += (tpitch - this.pitch) * Math.min(1, dt * 10);
      const err = Math.abs(((ty - this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI);
      apFire = ap.fire && err < 0.08;
    } else if (ap.move && performance.now() - this.lastLook > 2000) {
      this.yaw = lerpAngle(this.yaw, Math.atan2(ap.move.x, ap.move.z), Math.min(1, dt * 2.5));
    }
    const wantFire = this.mouse.left || apFire;
    const aiming = this.mouse.right || p.aimT > 0 || !!ap.aim;
    p.crouch = ap.crouch;
    p.aimT = Math.max(0, p.aimT - dt);
    p.fireT = Math.max(0, p.fireT - dt);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        const need = w.mag - inv.mag;
        const take = Math.min(need, inv.reserve);
        inv.mag += take;
        inv.reserve -= take;
      }
    }
    const lk = this.keys;
    if (lk.has('ArrowLeft')) this.yaw += 2.2 * dt;
    if (lk.has('ArrowRight')) this.yaw -= 2.2 * dt;
    if (lk.has('ArrowUp')) this.pitch = clamp(this.pitch + 1.4 * dt, -1.1, 1.1);
    if (lk.has('ArrowDown')) this.pitch = clamp(this.pitch - 1.4 * dt, -1.1, 1.1);
    const m = ap.move ? ap.move.clone() : this.moveInput();
    if (p.diveT > 0) {
      p.diveT -= dt;
      const k = clamp(p.diveT / 0.8, 0, 1);
      p.vel.copy(p.diveDir).multiplyScalar(2 + 7 * k);
    } else {
      const speed = this.mouse.right ? 2.4 : p.reloadT > 0 ? 3.2 : ap.aim && ap.move ? 3.2 : 4.4;
      const tv = m.clone().multiplyScalar(speed);
      p.vel.lerp(tv, Math.min(1, dt * 11));
    }
    p.pos.addScaledVector(p.vel, dt);
    this.level.resolveCircle(p.pos, 0.35);
    // facing
    const moving = p.vel.lengthSq() > 0.4;
    if (p.diveT > 0) { /* keep dive facing */ }
    else if (aiming || wantFire) p.face = lerpAngle(p.face, this.yaw, Math.min(1, dt * 16));
    else if (moving) p.face = lerpAngle(p.face, Math.atan2(p.vel.x, p.vel.z), Math.min(1, dt * 12));
    // animation
    if (p.diveT <= 0) {
      if (p.reloadT > 0) { /* once() handles it */ }
      else if (p.crouch && !moving) this.pchar.play('Crouch_Idle_Loop');
      else if (moving && (aiming || wantFire)) this.pchar.play('Walk_Loop', { speed: 1.1 });
      else if (moving) this.pchar.play('Jog_Fwd_Loop', { speed: clamp(p.vel.length() / 4.4, 0.6, 1.1) });
      else if (aiming || wantFire) this.pchar.play('Pistol_Aim_Neutral');
      else this.pchar.play('Pistol_Idle_Loop');
    }
    this.pchar.update(dtWorld > 0 ? dt : dt);
    this.pchar.root.position.copy(p.pos);
    this.pchar.root.rotation.y = p.face;
    if (this.pchar.gun) this.pchar.gun.visible = true;
    if (wantFire && (w.auto || apFire || !this.firedThisClick)) {
      this.fire();
      if (!w.auto) this.firedThisClick = true;
    }
    if (!wantFire) this.firedThisClick = false;
  }

  updateEnemy(e, dt) {
    if (e.state === 'dead') { e.ragdoll?.update(); return; }
    const p = this.player;
    const to = p.pos.clone().sub(e.pos);
    to.y = 0;
    const dist = to.length();
    e.stagger = Math.max(0, e.stagger - dt);
    const eye = new THREE.Vector3(e.pos.x, 1.5, e.pos.z);
    const target = new THREE.Vector3(p.pos.x, 1.2, p.pos.z);
    const los = !p.dead && dist < 40 && this.level.hasLOS(eye, target);
    if (e.state === 'idle') {
      const facing = new THREE.Vector3(Math.sin(e.face), 0, Math.cos(e.face));
      const cos = dist > 0 ? facing.dot(to) / dist : 1;
      if (los && dist < 24 && (cos > 0.2 || dist < 6)) this.alert(e, 0.35);
      e.ch.play('Pistol_Idle_Loop');
    } else {
      e.alertDelay -= dt;
      const T = e.T;
      let moving = false;
      if (!p.dead) e.face = lerpAngle(e.face, Math.atan2(to.x, to.z), Math.min(1, dt * 7));
      e.vel.set(0, 0, 0);
      if (e.alertDelay <= 0 && e.stagger <= 0 && !p.dead) {
        if (dist > T.range || !los) {
          const dir = to.clone().normalize();
          e.vel.copy(dir).multiplyScalar(T.speed);
          moving = true;
        } else if (dist < 3.5) {
          e.vel.copy(to).normalize().multiplyScalar(-1.2);
        }
        e.pos.addScaledVector(e.vel, dt);
        this.level.resolveCircle(e.pos, 0.35);
        e.fireT -= dt;
        if (los && e.fireT <= 0) {
          if (e.burstLeft <= 0) e.burstLeft = T.burst;
          this.enemyShoot(e, eye, target, dist);
          e.burstLeft--;
          e.fireT = e.burstLeft > 0 ? 0.13 : T.rof * (0.8 + Math.random() * 0.5);
        }
      }
      if (e.stagger <= 0) {
        if (moving) e.ch.play(e.type === 'thug' ? 'Jog_Fwd_Loop' : 'Walk_Loop');
        else e.ch.play('Pistol_Aim_Neutral');
      }
    }
    e.ch.update(dt);
    e.ch.root.position.copy(e.pos);
    e.ch.root.rotation.y = e.face;
  }

  enemyShoot(e, eye, target, dist) {
    const p = this.player;
    const chance = clamp(0.62 - dist * 0.017, 0.12, 0.5) * (p.diveT > 0 ? 0.45 : 1) * (p.crouch ? 0.6 : 1);
    const hit = Math.random() < chance;
    const aim = target.clone();
    if (!hit) aim.add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 3));
    const muzzle = new THREE.Vector3(e.pos.x, 1.28, e.pos.z).addScaledVector(new THREE.Vector3(Math.sin(e.face), 0, Math.cos(e.face)), 0.55);
    this.fx.tracer(muzzle, aim);
    this.audio.shot('enemy', clamp(1 - dist / 40, 0.2, 0.8));
    e.ch.once('Pistol_Shoot', { dur: 0.15 });
    if (hit) this.hurtPlayer(e.T.dmg);
    else this.fx.burst(aim, 0xffd9a0, 4, 2, 0.25);
    this.flash.position.copy(muzzle);
    this.flash.intensity = 25;
    this.flashT = 0.04;
  }

  updateCamera(dt) {
    const p = this.player;
    const aiming = this.mouse.right;
    const wantFov = aiming ? 48 : 62;
    this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, dt * 10);
    this.camera.updateProjectionMatrix();
    this.kick = Math.max(0, this.kick - dt * 6);
    this.shake = Math.max(0, this.shake - dt * 0.6);
    const f = this.forward();
    const target = this.headPos();
    if (p.dead) target.set(p.pos.x, 1.2, p.pos.z);
    const want = (aiming ? 2.6 : 3.6) + this.kick * 0.08;
    const back = f.clone().multiplyScalar(-1);
    const hit = this.level.raycast(target, back, want + 0.3);
    const dist = hit ? Math.max(0.4, hit.t - 0.3) : want;
    this.camera.position.copy(target).addScaledVector(back, dist);
    this.camera.position.y = Math.max(0.3, this.camera.position.y);
    this.camera.lookAt(target.x + f.x * 20, target.y + f.y * 20, target.z + f.z * 20);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    $('xhair').classList.toggle('aim', aiming);
  }

  pickups() {
    const p = this.player;
    if (p.dead) return;
    for (const k of this.level.pickups) {
      if (k.taken) continue;
      if (Math.hypot(k.x - p.pos.x, k.z - p.pos.z) > 1.1) continue;
      k.taken = true;
      k.mesh.visible = false;
      this.audio.pickup();
      if (k.kind === 'weapon') {
        const inv = p.inv[k.id];
        inv.have = true;
        inv.mag = WEAPONS[k.id].mag;
        inv.reserve = Math.min(WEAPONS[k.id].reserveMax, WEAPONS[k.id].mag * 3);
        this.say(`${WEAPONS[k.id].name} — press ${k.id === 'mp' ? '2' : '3'} to equip`, 4);
      } else if (k.kind === 'steady') {
        p.steadies++;
        this.say('Steadies (painkillers) — press H to use', 3);
      } else {
        for (const id of Object.keys(p.inv)) {
          const inv = p.inv[id];
          if (inv.have) inv.reserve = Math.min(WEAPONS[id].reserveMax, inv.reserve + WEAPONS[id].mag * 2);
        }
        this.say('Ammo', 1.5);
      }
    }
  }

  beats() {
    const p = this.player.pos;
    const once = (id, cond, fn) => { if (!this.fired.has(id) && cond) { this.fired.add(id); fn(); } };
    once('street', p.x > -27, () => this.say('Two shooters behind the cars. Aim with RMB, fire with LMB.', 5));
    once('alley', p.x > -14 && p.x < -10 && p.z > -9, () => this.say('There is something in the alley.', 3));
    once('door', p.x > 8 && p.z > -9, () => this.say('The tenement door. SPACE to Throw (dive) through it.', 5));
    once('hall', p.z < -23, () => this.say('Hush Time: SHIFT toggles slow motion. Kills refill the gauge.', 5));
    once('win', Math.hypot(p.x - this.level.roofDoor.x, p.z - this.level.roofDoor.z) < 1.8 && this.state === 'playing', () => this.win());
  }

  win() {
    this.state = 'won';
    document.exitPointerLock?.();
    const s = this.stats;
    const acc = s.shots ? Math.round((s.hits / s.shots) * 100) : 0;
    const t = `${Math.floor(s.t / 60)}:${String(Math.floor(s.t % 60)).padStart(2, '0')}`;
    $('end').innerHTML = `<h1>SLICE COMPLETE</h1><p>Time ${t} · Kills ${s.kills}/${this.enemies.length} · Accuracy ${acc}%</p><p><button onclick="location.reload()" style="pointer-events:auto">Play again</button></p>`;
    $('end').classList.add('on');
  }

  updateHud(dt) {
    const p = this.player;
    this.hintT -= dt;
    if (this.hintT <= 0) $('hint').classList.remove('on');
    $('hpFill').style.width = `${p.hp}%`;
    const inv = this.inv;
    $('wname').textContent = this.weapon.name;
    $('ammo').textContent = p.reloadT > 0 ? 'RELOADING' : `${inv.mag} / ${inv.reserve}`;
    $('steadies').textContent = `STEADIES ${p.steadies}`;
    $('hushFill').style.height = `${p.gauge}%`;
    $('hushRing').classList.toggle('active', this.ts < 0.6);
    if ($('debug').classList.contains('on')) {
      $('debug').textContent = `fps ${Math.round(1 / Math.max(dt, 0.001))}  ts ${this.ts.toFixed(2)}  enemies ${this.enemies.filter((e) => e.hp > 0).length}  look ${this.settings.look}`;
    }
  }
}
