import * as THREE from 'three';

// ---- Command mode: typed or spoken orders drive an autopilot for the player ----
// Waypoint graph over the hand-built level. Edges are straight lines that are clear of walls.
export const NODES = {
  street_start: [-34, 0], street_west: [-24, 0], street_mid: [-10, 0], street_east: [10, 0], street_far: [30, 0],
  alley_mouth: [-14, -7.5], alley: [-14, -18], alley_end: [-14, -28],
  door_out: [19.5, -7], door: [19.5, -10.5], lobby: [20, -15],
  hall_start: [20, -24], hall_mid: [20, -35], hall_end: [20, -47], flat_door: [18.6, -36], flat: [12, -36],
};
const EDGES = [
  ['street_start', 'street_west'], ['street_west', 'street_mid'], ['street_mid', 'street_east'], ['street_east', 'street_far'],
  ['street_mid', 'alley_mouth'], ['alley_mouth', 'alley'], ['alley', 'alley_end'],
  ['street_east', 'door_out'], ['door_out', 'door'], ['door', 'lobby'], ['lobby', 'hall_start'], ['hall_start', 'hall_mid'],
  ['hall_mid', 'hall_end'], ['hall_mid', 'flat_door'], ['flat_door', 'flat'],
];
const ADJ = {};
for (const [a, b] of EDGES) { (ADJ[a] ||= []).push(b); (ADJ[b] ||= []).push(a); }

export const PLACES = [
  [/roof|exit|way out|end of (the )?(hall|level)|top/, 'roof', 'the roof door'],
  [/alley end|bench|dead end|dumpster|back of the alley/, 'alley_end', 'the end of the alley'],
  [/alley/, 'alley', 'the alley'],
  [/lobby|reception|foyer|inside|tenement|building|hotel/, 'lobby', 'the lobby'],
  [/door|entrance|doorway/, 'door', 'the tenement door'],
  [/flat|apartment|room|bedroom/, 'flat', 'the side flat'],
  [/hall|corridor|stairs|upstairs/, 'hall_mid', 'the hallway'],
  [/east|far end|other end/, 'street_far', 'the east end of the street'],
  [/diner|middle|centre|center/, 'street_mid', 'the middle of the street'],
  [/start|spawn|beginning|west|back where/, 'street_start', 'the start of the street'],
  [/street|road|outside|out front/, 'street_east', 'the street'],
];

const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function route(level, from, to) {
  const names = Object.keys(NODES);
  const clear = (p, q, h = 0.6) => level.hasLOS({ x: p.x, y: h, z: p.z }, { x: q[0], y: h, z: q[1] });
  const direct = level.hasLOS({ x: from.x, y: 0.6, z: from.z }, { x: to.x, y: 0.6, z: to.z });
  if (direct) return [new THREE.Vector3(to.x, 0, to.z)];
  // end node: nearest node the target can see
  let b = null, bd = 1e9;
  for (const n of names) {
    const d = D([to.x, to.z], NODES[n]) + (clear(to, NODES[n]) ? 0 : 60);
    if (d < bd) { bd = d; b = n; }
  }
  // Dijkstra outward from the end node: dist to b and the next hop toward it
  const dist = { [b]: 0 }, next = {}, todo = new Set(names);
  while (todo.size) {
    let u = null;
    for (const n of todo) if (dist[n] !== undefined && (u === null || dist[n] < dist[u])) u = n;
    if (u === null) break;
    todo.delete(u);
    for (const v of ADJ[u] || []) {
      const nd = dist[u] + D(NODES[u], NODES[v]);
      if (dist[v] === undefined || nd < dist[v]) { dist[v] = nd; next[v] = u; }
    }
  }
  // start node: minimises (walk to it) + (graph distance on), so we never backtrack
  let a = null, ad = 1e9;
  for (const n of names) {
    if (dist[n] === undefined) continue;
    const d = D([from.x, from.z], NODES[n]) + dist[n] + (clear(from, NODES[n]) ? 0 : 60);
    if (d < ad) { ad = d; a = n; }
  }
  const pts = [];
  for (let n = a; n; n = next[n]) pts.push(new THREE.Vector3(NODES[n][0], 0, NODES[n][1]));
  pts.push(new THREE.Vector3(to.x, 0, to.z));
  return pts;
}

export class Autopilot {
  constructor(game) {
    this.g = game;
    this.queue = [];
    this.cur = null;
    this.path = [];
    this.fireAtWill = true;
    this.inCover = false;
    this.stuckT = 0;
    this.lastPos = new THREE.Vector3();
    this.explored = new Set();
    this.waitT = 0;
  }

  get busy() { return !!this.cur || this.queue.length > 0; }

  set(actions) {
    this.queue = actions.slice(0, 12);
    this.cur = null;
    this.path = [];
    this.inCover = false;
  }

  describe(a) {
    switch (a.a) {
      case 'goto': return `go to ${a.label || 'target'}`;
      case 'move': return `move ${a.dir}`;
      case 'attack': return `attack ${a.target || 'nearest'}`;
      default: return a.a;
    }
  }

  // Returns { move, aim, fire, crouch } for this frame.
  control(dt) {
    const g = this.g;
    const p = g.player;
    const out = { move: null, aim: null, fire: false, crouch: false };
    if (p.dead) return out;
    if (!this.cur && this.queue.length) this.begin(this.queue.shift());
    if (this.cur) this.run(dt, out);
    // Return fire / fire at will while nothing else claims the gun
    if (this.fireAtWill && !out.aim) {
      const t = this.visibleEnemy(18);
      if (t) { out.aim = this.headOf(t); out.fire = true; }
    }
    if (this.inCover && !out.move) out.crouch = true;
    return out;
  }

  headOf(e) { return new THREE.Vector3(e.pos.x, 1.55, e.pos.z); }

  visibleEnemy(maxD) {
    const g = this.g;
    const eye = g.headPos();
    let best = null, bd = maxD;
    for (const e of g.enemies) {
      if (e.hp <= 0 || e.state === 'idle') continue;
      const d = e.pos.distanceTo(g.player.pos);
      if (d < bd && g.level.hasLOS(eye, this.headOf(e))) { bd = d; best = e; }
    }
    return best;
  }

  begin(a) {
    const g = this.g;
    this.cur = { ...a, t: 0 };
    this.path = [];
    this.stuckT = 0;
    this.lastPos.copy(g.player.pos);
    switch (a.a) {
      case 'heal': g.say(g.player.steadies > 0 ? 'Taking Steadies.' : 'No Steadies left.', 2); g.useSteady(); this.cur = null; break;
      case 'slowmo': g.setHush(a.on !== false); this.cur = null; break;
      case 'dive': g.dive(); this.cur = null; break;
      case 'reload': g.startReload(); this.cur = null; break;
      case 'weapon': g.swap(a.id); this.cur = null; break;
      case 'holdfire': this.fireAtWill = false; this.cur = null; break;
      case 'firewill': this.fireAtWill = true; this.cur = null; break;
      case 'stop': this.queue = []; this.cur = null; break;
      case 'wait': this.waitT = Math.min(20, a.secs || 3); break;
      case 'look': {
        g.yaw += (a.deg ?? 90) * Math.PI / 180;
        this.cur = null;
        break;
      }
      case 'goto': {
        let target = a.node ? NODES[a.node] : null;
        if (a.node === 'roof') target = [g.level.roofDoor.x, g.level.roofDoor.z + 1.2];
        if (a.node === 'roof') a.label = 'the roof door';
        const to = target ? { x: target[0], z: target[1] } : { x: a.x, z: a.z };
        this.path = route(g.level, g.player.pos, to);
        this.inCover = false;
        break;
      }
      case 'move': {
        const f = new THREE.Vector3(Math.sin(g.yaw), 0, Math.cos(g.yaw));
        const r = g.right();
        const dirs = { forward: f, back: f.clone().multiplyScalar(-1), left: r.clone().multiplyScalar(-1), right: r, north: new THREE.Vector3(0, 0, -1), south: new THREE.Vector3(0, 0, 1), east: new THREE.Vector3(1, 0, 0), west: new THREE.Vector3(-1, 0, 0) };
        const d = (dirs[a.dir] || f).clone().multiplyScalar(a.dist || 6);
        const to = g.player.pos.clone().add(d);
        this.path = [to];
        this.inCover = false;
        break;
      }
      case 'cover': {
        const c = this.findCover();
        if (!c) { g.say('No cover nearby.', 2); this.cur = null; break; }
        this.path = route(g.level, g.player.pos, c);
        this.cur.cover = true;
        break;
      }
      case 'pickup': {
        const k = this.findPickup(a.kind);
        if (!k) { g.say('Nothing to grab nearby.', 2); this.cur = null; break; }
        this.path = route(g.level, g.player.pos, { x: k.x, z: k.z });
        break;
      }
      case 'explore': {
        const names = Object.keys(NODES).filter((n) => !this.explored.has(n));
        if (!names.length) { this.explored.clear(); names.push(...Object.keys(NODES)); }
        const p = g.player.pos;
        names.sort((x, y) => D([p.x, p.z], NODES[x]) - D([p.x, p.z], NODES[y]));
        const n = names[0];
        this.explored.add(n);
        this.path = route(g.level, p, { x: NODES[n][0], z: NODES[n][1] });
        this.cur.left = a.count ?? 4;
        g.say(`Exploring toward ${n.replace('_', ' ')}.`, 2);
        break;
      }
      case 'attack': this.inCover = false; break;
      default: this.cur = null;
    }
  }

  findCover() {
    const g = this.g;
    const p = g.player.pos;
    let threat = null, td = 1e9;
    for (const e of g.enemies) {
      if (e.hp <= 0) continue;
      const d = e.pos.distanceTo(p);
      if (d < td) { td = d; threat = e; }
    }
    let best = null, bs = 1e9;
    for (const b of g.level.boxes) {
      const h = b.maxY - b.minY;
      if (b.minY > 0.5 || h < 0.8 || h > 2) continue;
      if (b.maxX - b.minX > 7 || b.maxZ - b.minZ > 7) continue;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      const away = threat ? new THREE.Vector3(cx - threat.pos.x, 0, cz - threat.pos.z) : new THREE.Vector3(cx - p.x, 0, cz - p.z);
      if (away.lengthSq() < 1e-4) continue;
      away.normalize();
      const half = Math.abs(away.x) * (b.maxX - b.minX) / 2 + Math.abs(away.z) * (b.maxZ - b.minZ) / 2;
      const spot = { x: cx + away.x * (half + 0.7), z: cz + away.z * (half + 0.7) };
      const d = Math.hypot(spot.x - p.x, spot.z - p.z);
      const exposed = threat && g.level.hasLOS({ x: threat.pos.x, y: 1.2, z: threat.pos.z }, { x: spot.x, y: 1.2, z: spot.z }) ? 25 : 0;
      const score = d + exposed;
      if (d < 40 && score < bs) { bs = score; best = spot; }
    }
    return best;
  }

  findPickup(kind) {
    const g = this.g;
    const p = g.player.pos;
    let best = null, bd = 1e9;
    for (const k of g.level.pickups) {
      if (k.taken) continue;
      if (kind && kind !== 'any' && k.kind !== kind && k.id !== kind) continue;
      const d = Math.hypot(k.x - p.x, k.z - p.z);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  follow(dt, out, arrive = 0.6) {
    const g = this.g;
    const p = g.player.pos;
    while (this.path.length && Math.hypot(this.path[0].x - p.x, this.path[0].z - p.z) < (this.path.length === 1 ? arrive : 0.9)) this.path.shift();
    if (!this.path.length) return true;
    const w = this.path[0];
    out.move = new THREE.Vector3(w.x - p.x, 0, w.z - p.z).normalize();
    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 1.2) {
      if (p.distanceTo(this.lastPos) < 0.4) {
        if (this.path.length > 1) this.path.shift(); else this.path.length = 0;
      }
      this.lastPos.copy(p);
      this.stuckT = 0;
    }
    return false;
  }

  run(dt, out) {
    const g = this.g;
    const a = this.cur;
    a.t += dt;
    switch (a.a) {
      case 'goto': case 'move': case 'pickup':
        if (this.follow(dt, out)) this.cur = null;
        break;
      case 'cover':
        if (this.follow(dt, out, 0.4)) { this.inCover = true; this.cur = null; }
        break;
      case 'wait':
        this.waitT -= dt;
        if (this.waitT <= 0) this.cur = null;
        break;
      case 'explore':
        if (this.follow(dt, out)) {
          a.left--;
          if (a.left > 0) this.begin({ ...a, left: a.left }); else this.cur = null;
        }
        break;
      case 'attack': this.runAttack(dt, out, a); break;
      default: this.cur = null;
    }
  }

  pickTargets(a) {
    const g = this.g;
    let list = g.enemies.filter((e) => e.hp > 0);
    if (a.target === 'thug' || a.target === 'gunman') list = list.filter((e) => e.type === a.target);
    return list;
  }

  runAttack(dt, out, a) {
    const g = this.g;
    const p = g.player.pos;
    const list = this.pickTargets(a);
    if (!list.length) { this.cur = null; g.say('Targets down.', 2); return; }
    list.sort((x, y) => x.pos.distanceTo(p) - y.pos.distanceTo(p));
    const t = list[0];
    const head = this.headOf(t);
    const d = t.pos.distanceTo(p);
    const los = g.level.hasLOS(g.headPos(), head);
    if (los && d < 17) {
      out.aim = head;
      out.fire = true;
      this.inCover = false;
      if (d < 4) out.move = new THREE.Vector3(p.x - t.pos.x, 0, p.z - t.pos.z).normalize().multiplyScalar(0.5);
    } else {
      if (!this.path.length || a.t % 1.5 < dt) this.path = route(g.level, p, { x: t.pos.x, z: t.pos.z });
      this.follow(dt, out, 2.5);
      if (los) { out.aim = head; out.fire = d < 24; }
    }
  }
}

// ---- Local command parser (works offline, no Claude needed) ----
export function placeOf(text) {
  for (const [re, node, label] of PLACES) if (re.test(text)) return { node, label };
  return null;
}

export function parseLocal(text) {
  const clauses = text.toLowerCase().replace(/[!?]/g, '.').split(/,|;|\.|\bthen\b|\band then\b|\bafter that\b|\band\b|&/).map((s) => s.trim()).filter(Boolean);
  const actions = [];
  let unknown = 0;
  let sawAttack = false;
  for (const c of clauses) {
    let m;
    if (/\b(stop|halt|freeze|hold (your )?position|stay|wait)\b/.test(c) && !/slow/.test(c)) {
      actions.push(/wait/.test(c) ? { a: 'wait', secs: 4 } : { a: 'stop' });
    } else if (/\b(hold fire|cease fire|don'?t shoot|stop shooting|no shooting|stealth)\b/.test(c)) actions.push({ a: 'holdfire' });
    else if (/\b(fire at will|open fire|free fire|weapons free)\b/.test(c)) actions.push({ a: 'firewill' });
    else if (/\b(heal|medic|steadies|steady|painkiller|pills|health|patch (me|yourself) up)\b/.test(c)) actions.push({ a: 'heal' });
    else if (/\b(slow|slo-?mo|hush|bullet time|focus|time)\b/.test(c)) actions.push({ a: 'slowmo', on: !/\b(off|end|stop|normal|resume|cancel)\b/.test(c) });
    else if (/\b(dive|throw|roll|leap|jump)\b/.test(c)) actions.push({ a: 'dive' });
    else if (/\breload\b/.test(c)) actions.push({ a: 'reload' });
    else if (/\b(cover|hide|duck|shelter|take cover|get down)\b/.test(c)) actions.push({ a: 'cover' });
    else if ((m = c.match(/\b(pistol|handgun|machine pistol|machine|smg|submachine|shotgun|pump|scattergun)\b/)) && !/\b(grab|pick|get|collect|find)\b/.test(c)) {
      const w = m[1];
      actions.push({ a: 'weapon', id: /shot|pump|scatter/.test(w) ? 'shotgun' : /machine|smg/.test(w) ? 'mp' : 'pistol' });
    } else if (/\b(attack|kill|shoot|fight|engage|eliminate|destroy|waste|gun down|take out|clear|murder|neutrali[sz]e|fire on|handle|deal with)\b/.test(c)) {
      const pl = placeOf(c);
      const all = /\b(all|everyone|everybody|them|enemies|thugs|goons|hostiles|room|area|clear|every)\b/.test(c);
      const target = /gunman|boss|shooter with the (smg|machine)/.test(c) ? 'gunman' : /thug|goon/.test(c) && !all ? 'thug' : 'any';
      if (pl && !/\bnearest|closest\b/.test(c) && all) actions.push({ a: 'goto', node: pl.node, label: pl.label });
      actions.push({ a: 'attack', target });
      sawAttack = true;
    } else if (/\b(explore|wander|scout|roam|look around|search|patrol|investigate)\b/.test(c)) actions.push({ a: 'explore' });
    else if (/\b(grab|pick up|pickup|get|collect|loot|take|find)\b/.test(c) && /\b(weapon|gun|ammo|ammunition|shotgun|machine|medkit|steadies|painkillers?|item|stuff|supplies|loot)\b/.test(c)) {
      actions.push({ a: 'pickup', kind: /ammo/.test(c) ? 'ammo' : /steady|steadies|painkiller|medkit/.test(c) ? 'steady' : /shotgun/.test(c) ? 'shotgun' : /machine/.test(c) ? 'mp' : /weapon|gun/.test(c) ? 'weapon' : 'any' });
    } else if (/\b(next level|progress|finish|complete|win|objective|continue|mission|beat the level|advance the level)\b/.test(c)) {
      actions.push({ a: 'goto', node: 'roof', label: 'the roof door' });
    } else if ((m = c.match(/\b(turn|look|face)\b.*\b(left|right|around|back|behind)\b/))) {
      actions.push({ a: 'look', deg: /around|back|behind/.test(c) ? 180 : /left/.test(c) ? 90 : -90 });
    } else if ((m = c.match(/\b(forward|ahead|straight|back|backward|backwards|retreat|left|right|north|south|east|west)\b/)) && /\b(go|move|walk|run|step|head|advance|retreat|sneak|forward|ahead|back|strafe|north|south|east|west)\b/.test(c) && !placeOf(c)) {
      const w = m[1];
      const dir = /ahead|straight|forward/.test(w) ? 'forward' : /back|retreat/.test(w) ? 'back' : w;
      actions.push({ a: 'move', dir, dist: /far|long|lot|much/.test(c) ? 14 : /bit|little|slightly|step|few/.test(c) ? 3 : 7 });
    } else {
      const pl = placeOf(c);
      if (pl && /\b(go|move|walk|run|head|enter|take me|check|sneak|advance|proceed|get to|reach|climb|escape|exit|to|towards?|into|inside|back)\b/.test(c)) actions.push({ a: 'goto', node: pl.node, label: pl.label });
      else if (pl && clauses.length === 1) actions.push({ a: 'goto', node: pl.node, label: pl.label });
      else unknown++;
    }
  }
  return { actions, unknown, sawAttack };
}

export const ACTION_DOC = `Action schema (JSON objects):
{"a":"goto","node":"<place>"}  places: street_start, street_west, street_mid, street_east, street_far, alley_mouth, alley, alley_end (bench with machine pistol), door_out, door (tenement door), lobby, hall_start, hall_mid, hall_end, flat_door, flat (side flat), roof (roof door = finish the level)
{"a":"goto","x":<number>,"z":<number>}  free coordinates (east = +x, north = -z)
{"a":"move","dir":"forward|back|left|right|north|south|east|west","dist":<meters>}
{"a":"attack","target":"any|thug|gunman"}  walks to the nearest living enemy and shoots until the target is dead; repeat for each enemy, or use once to clear everyone in order
{"a":"cover"}  move behind the best nearby cover from the nearest enemy
{"a":"heal"} use a Steadies painkiller
{"a":"slowmo","on":true|false}  Hush Time
{"a":"dive"}  Throw dive with slow motion
{"a":"reload"} {"a":"weapon","id":"pistol|mp|shotgun"} {"a":"pickup","kind":"any|weapon|ammo|steady|mp|shotgun"}
{"a":"explore","count":<places>} {"a":"wait","secs":<n>} {"a":"stop"} {"a":"look","deg":<degrees, + is left>} {"a":"holdfire"} {"a":"firewill"}`;
