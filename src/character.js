import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export async function loadCharacterAsset(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf;
}

// Skinned Quaternius mannequin (CC0) with a tiny animation controller.
export class Character {
  constructor(asset, { tint = 0xffffff, scale = 1 } = {}) {
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(asset.scene);
    this.model.scale.multiplyScalar(scale);
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of asset.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.cur = null;
    this.lock = 0;
    this.model.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;
        o.material = o.material.clone();
        o.material.color.set(tint);
        o.material.roughness = 0.8;
        o.material.metalness = 0;
      }
    });
    this.bones = {};
    this.model.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
  }

  play(name, { fade = 0.18, speed = 1 } = {}) {
    if (this.cur === name || this.lock > 0) return;
    const a = this.actions[name];
    if (!a) return;
    a.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveTimeScale(speed).fadeIn(fade).play();
    if (this.curAction) this.curAction.fadeOut(fade);
    this.curAction = a;
    this.cur = name;
  }

  // One-shot that blocks locomotion changes for `dur` seconds (default: clip length).
  once(name, { fade = 0.08, dur, speed = 1 } = {}) {
    const a = this.actions[name];
    if (!a) return;
    const d = (dur ?? a.getClip().duration / speed);
    a.reset().setLoop(THREE.LoopOnce, 1).setEffectiveTimeScale(speed * (dur ? a.getClip().duration / dur : 1)).fadeIn(fade).play();
    a.clampWhenFinished = true;
    if (this.curAction && this.curAction !== a) this.curAction.fadeOut(fade);
    this.curAction = a;
    this.cur = name;
    this.lock = d;
  }

  update(dt) {
    if (this.lock > 0) {
      this.lock -= dt;
      if (this.lock <= 0) this.cur = null;
    }
    this.mixer.update(dt);
  }
}

// ---- Ragdoll ----
// One Rapier body per major bone, joined by spherical joints. After death the bodies drive the
// skinned mesh's bone rotations. Ragdoll parts only collide with the world (not each other).
const PARTS = [
  // [bone, parent part, end bone, radius]
  ['pelvis', null, 'spine_01', 0.14],
  ['spine_02', 'pelvis', 'neck_01', 0.15],
  ['Head', 'spine_02', null, 0.1],
  ['upperarm_l', 'spine_02', 'lowerarm_l', 0.06],
  ['lowerarm_l', 'upperarm_l', 'hand_l', 0.05],
  ['upperarm_r', 'spine_02', 'lowerarm_r', 0.06],
  ['lowerarm_r', 'upperarm_r', 'hand_r', 0.05],
  ['thigh_l', 'pelvis', 'calf_l', 0.085],
  ['calf_l', 'thigh_l', 'foot_l', 0.07],
  ['thigh_r', 'pelvis', 'calf_r', 0.085],
  ['calf_r', 'thigh_r', 'foot_r', 0.07],
];

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

export class Ragdoll {
  constructor(R, world, char, velocity) {
    this.R = R;
    this.world = world;
    this.char = char;
    this.parts = [];
    char.model.updateMatrixWorld(true);
    const byName = {};
    for (const [bone, parentName, endName, radius] of PARTS) {
      const b = char.bones[bone];
      if (!b) continue;
      const p = new THREE.Vector3();
      const q = new THREE.Quaternion();
      b.getWorldPosition(p);
      b.getWorldQuaternion(q);
      let end = new THREE.Vector3();
      if (endName && char.bones[endName]) char.bones[endName].getWorldPosition(end);
      else end.copy(p).add(new THREE.Vector3(0, 0.22, 0)); // head
      const axis = end.clone().sub(p);
      const len = Math.max(axis.length(), 0.12);
      axis.normalize();
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(p.x, p.y, p.z)
          .setLinvel(velocity.x, velocity.y, velocity.z)
          .setLinearDamping(0.4)
          .setAngularDamping(2.5),
      );
      const half = Math.max(len / 2 - radius, 0.01);
      const cq = new THREE.Quaternion().setFromUnitVectors(UP, axis);
      world.createCollider(
        R.ColliderDesc.capsule(half, radius)
          .setTranslation(axis.x * len / 2, axis.y * len / 2, axis.z * len / 2)
          .setRotation({ x: cq.x, y: cq.y, z: cq.z, w: cq.w })
          .setMass(bone === 'pelvis' || bone === 'spine_02' ? 8 : bone === 'Head' ? 4 : 2)
          .setFriction(0.9)
          .setRestitution(0.05)
          .setCollisionGroups(0x00020001),
        body,
      );
      const part = { bone: b, body, initQ: q, p, parentName };
      byName[bone] = part;
      this.parts.push(part);
      if (parentName && byName[parentName]) {
        const par = byName[parentName];
        const a1 = p.clone().sub(par.p);
        const j = world.createImpulseJoint(R.JointData.spherical({ x: a1.x, y: a1.y, z: a1.z }, { x: 0, y: 0, z: 0 }), par.body, body, true);
        j.setContactsEnabled(false);
      }
    }
    this.byName = byName;
    char.mixer.stopAllAction();
  }

  impulse(partName, dir, strength) {
    const p = this.byName[partName] || this.parts[1];
    if (!p) return;
    p.body.applyImpulse({ x: dir.x * strength, y: dir.y * strength, z: dir.z * strength }, true);
  }

  nearestPart(y) {
    let best = this.parts[0];
    let bd = 1e9;
    for (const p of this.parts) {
      const d = Math.abs(p.body.translation().y - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  update() {
    for (const part of this.parts) {
      const t = part.body.translation();
      const r = part.body.rotation();
      _q.set(r.x, r.y, r.z, r.w).multiply(part.initQ);
      const bone = part.bone;
      if (bone.name === 'pelvis') {
        _v.set(t.x, t.y, t.z);
        bone.parent.updateWorldMatrix(true, false);
        bone.position.copy(bone.parent.worldToLocal(_v));
      }
      bone.parent.updateWorldMatrix(true, false);
      bone.parent.getWorldQuaternion(_q2).invert();
      bone.quaternion.copy(_q2.multiply(_q));
      bone.updateMatrixWorld(true);
    }
  }

  dispose() {
    for (const p of this.parts) this.world.removeRigidBody(p.body);
    this.parts.length = 0;
  }
}
