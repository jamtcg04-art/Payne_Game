import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Noir grade, vignette, grain and optional PSX dither. Runs after OutputPass, in display space.
const NoirShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    hush: { value: 0 },
    psx: { value: 0 },
    hurt: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, hush, psx, hurt; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299,0.587,0.114));
      // 3-tone grade: teal shadows, amber highlights
      vec3 shadow = vec3(0.80, 1.00, 1.12);
      vec3 high = vec3(1.18, 1.02, 0.82);
      c *= mix(shadow, high, smoothstep(0.12, 0.65, l));
      // crush blacks, gentle contrast
      c = max(c - 0.015, 0.0);
      c = mix(c, c*c*(3.0-2.0*c), 0.45);
      // desaturate; hush pushes it further and shifts blue
      float d = 0.22 + hush*0.55;
      c = mix(c, vec3(l), d);
      c *= mix(vec3(1.0), vec3(0.85,0.95,1.15), hush);
      // hurt flash
      c = mix(c, c*vec3(1.3,0.5,0.5), hurt*0.6);
      // vignette
      vec2 q = vUv - 0.5;
      float v = smoothstep(0.85, 0.2, length(q*vec2(1.0,1.1)) * (1.0 + hush*0.5));
      c *= mix(0.25, 1.0, v);
      // grain, weighted toward mid tones
      float g = hash(vUv*vec2(1731.0,983.0) + time) - 0.5;
      c += g * (0.07 + hush*0.04) * (1.0 - abs(l-0.4));
      if (psx > 0.5) {
        // 4x4 bayer dither, 5-bit-ish colour
        vec2 px = floor(gl_FragCoord.xy);
        float b = mod(px.x,4.0)*0.25 + mod(px.y,4.0)*0.0625;
        c += (b-0.5) * (1.0/24.0);
        c = floor(c*24.0 + 0.5) / 24.0;
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new OutputPass());
    this.noir = new ShaderPass(NoirShader);
    this.composer.addPass(this.noir);
  }

  setSize(w, h) {
    this.composer.setSize(w, h);
  }

  render(dt) {
    this.noir.uniforms.time.value = (this.noir.uniforms.time.value + dt * 60) % 1000;
    this.composer.render();
  }
}

export class Rain {
  constructor(scene, count = 1800) {
    this.count = count;
    this.size = new THREE.Vector3(36, 22, 36);
    const pos = new Float32Array(count * 6);
    this.heads = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.heads[i * 3] = Math.random() * this.size.x;
      this.heads[i * 3 + 1] = Math.random() * this.size.y;
      this.heads[i * 3 + 2] = Math.random() * this.size.z;
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mesh = new THREE.LineSegments(
      this.geo,
      new THREE.LineBasicMaterial({ color: 0x9fb4c8, transparent: true, opacity: 0.35, fog: true }),
    );
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(dt, center, indoors) {
    this.mesh.visible = indoors < 0.99;
    this.mesh.material.opacity = 0.35 * (1 - indoors);
    const p = this.geo.attributes.position.array;
    const s = this.size;
    for (let i = 0; i < this.count; i++) {
      let y = this.heads[i * 3 + 1] - 24 * dt;
      if (y < 0) y += s.y;
      this.heads[i * 3 + 1] = y;
      const x = ((this.heads[i * 3] - center.x + s.x / 2) % s.x + s.x) % s.x + center.x - s.x / 2;
      const z = ((this.heads[i * 3 + 2] - center.z + s.z / 2) % s.z + s.z) % s.z + center.z - s.z / 2;
      p[i * 6] = x;
      p[i * 6 + 1] = y;
      p[i * 6 + 2] = z;
      p[i * 6 + 3] = x - 0.02;
      p[i * 6 + 4] = y + 0.55;
      p[i * 6 + 5] = z;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

// Pooled particle burst (sparks, blood puffs) and bullet tracers/decals.
export class Effects {
  constructor(scene) {
    this.scene = scene;
    const N = 400;
    this.N = N;
    this.pos = new Float32Array(N * 3);
    this.col = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, depthWrite: false }),
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < N; i++) this.pos[i * 3 + 1] = -100;

    this.tracers = [];
    const tmat = () => new THREE.LineBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0 });
    for (let i = 0; i < 24; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const line = new THREE.Line(geo, tmat());
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, t: 0 });
    }
    this.decals = [];
    this.decalIdx = 0;
    const dgeo = new THREE.PlaneGeometry(0.12, 0.12);
    const dmat = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(dgeo, dmat);
      m.visible = false;
      scene.add(m);
      this.decals.push(m);
    }
  }

  burst(p, color, count, speed, life = 0.5) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.next++ % this.N;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = (Math.random() - 0.5) * speed;
      this.vel[i * 3 + 1] = Math.random() * speed * 0.8;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * speed;
      this.col[i * 3] = c.r;
      this.col[i * 3 + 1] = c.g;
      this.col[i * 3 + 2] = c.b;
      this.life[i] = life * (0.5 + Math.random() * 0.5);
    }
  }

  tracer(a, b) {
    const tr = this.tracers.find((t) => t.t <= 0) || this.tracers[0];
    const arr = tr.line.geometry.attributes.position.array;
    arr[0] = a.x; arr[1] = a.y; arr[2] = a.z;
    arr[3] = b.x; arr[4] = b.y; arr[5] = b.z;
    tr.line.geometry.attributes.position.needsUpdate = true;
    tr.t = 0.07;
    tr.line.visible = true;
  }

  decal(p, n) {
    const m = this.decals[this.decalIdx++ % this.decals.length];
    m.position.set(p.x + n.x * 0.01, p.y + n.y * 0.01, p.z + n.z * 0.01);
    m.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    m.visible = true;
  }

  update(dt) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.pos[i * 3 + 1] = -100;
        continue;
      }
      this.vel[i * 3 + 1] -= 9 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    for (const t of this.tracers) {
      if (t.t > 0) {
        t.t -= dt;
        t.line.material.opacity = Math.max(0, t.t / 0.07);
        if (t.t <= 0) t.line.visible = false;
      }
    }
  }
}
