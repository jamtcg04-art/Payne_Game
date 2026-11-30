import { Game } from './game.js';
import { loadSettings } from './settings.js';
import { parseLocal, ACTION_DOC, NODES } from './commands.js';

const settings = loadSettings();
const canvas = document.getElementById('game');
const game = new Game(canvas, settings);
window.__game = game; // handy for debugging and the smoke test

const $ = (id) => document.getElementById(id);
const status = $('loadStatus');
const startBtn = $('startBtn');
const input = $('cmdInput');

function bindMenu() {
  document.querySelectorAll('[name=look]').forEach((r) => {
    r.checked = r.value === settings.look;
    r.addEventListener('change', () => { settings.set('look', r.value); game.applyLook(); });
  });
  const vol = $('vol');
  vol.value = settings.volume;
  vol.addEventListener('input', () => { settings.set('volume', +vol.value); game.audio.setVolume(+vol.value); });
  const sens = $('sens');
  sens.value = settings.sens;
  sens.addEventListener('input', () => settings.set('sens', +sens.value));
  startBtn.addEventListener('click', () => game.start(false));
}

// ---------------- command mode ----------------
let sample = null;
let dictation = null;
let busy = false;

function log(text, cls = '') {
  const log = $('cmdLog');
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  log.appendChild(d);
  while (log.children.length > 5) log.removeChild(log.firstChild);
  setTimeout(() => d.remove(), 9500);
}

const ALLOWED = new Set(['goto', 'move', 'attack', 'cover', 'heal', 'slowmo', 'dive', 'reload', 'weapon', 'pickup', 'explore', 'wait', 'stop', 'look', 'holdfire', 'firewill']);
function sanitize(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list.slice(0, 12)) {
    if (!a || !ALLOWED.has(a.a)) continue;
    if (a.a === 'goto') {
      if (a.node && !(a.node in NODES) && a.node !== 'roof') continue;
      if (!a.node && !(Number.isFinite(a.x) && Number.isFinite(a.z))) continue;
      a.label = a.node ? a.node.replace('_', ' ') : 'that spot';
    }
    if (a.a === 'weapon' && !['pistol', 'mp', 'shotgun'].includes(a.id)) continue;
    out.push(a);
  }
  return out;
}

function prompt(text) {
  return `You are the command interpreter for a third-person noir shooter. The player typed or spoke an order. Turn it into a short list of actions the character will carry out automatically (it paths around walls, auto-aims and fires at will). Be generous in interpretation: "progress the level" means reach the roof door, fighting what is in the way; "explore wherever" means explore or go somewhere new; "kill everyone" means one attack action per living enemy (or a single attack with target "any" repeated). Order matters, actions run in sequence. If the order is impossible or not about the game, return an empty actions list and say why.
Reply with ONLY a JSON object: {"say":"<at most 14 words, in character, describing what you will do>","actions":[...]}

${ACTION_DOC}

Game state: ${JSON.stringify(game.describeState())}
Player order: ${JSON.stringify(text)}`;
}

async function submit(raw) {
  const text = (raw || '').trim();
  if (!text || busy) { updateFreeze(); return; }
  busy = true;
  log(`> ${text}`, 'me');
  game.setFrozen(true);
  let { actions, unknown } = parseLocal(text);
  let say = null;
  if ((!actions.length || unknown > 0) && sample) {
    log('Thinking…', 'sys');
    try {
      const r = await sample.json(prompt(text), { modelTier: 'quick', cache: false });
      const list = sanitize(r.actions);
      if (list.length || !actions.length) { actions = list; say = r.say; }
    } catch (e) {
      if (!actions.length) say = 'Interpreter unavailable. Try simpler words, like "attack" or "take cover".';
    }
  }
  if (actions.length) {
    game.ap.set(actions);
    log(say || `Roger. ${actions.map((a) => game.ap.describe(a)).join(', then ')}.`, 'sys');
  } else {
    log(say || 'Order not understood. Try: attack, take cover, heal, slow motion, go to the lobby, explore.', 'sys');
  }
  input.value = '';
  busy = false;
  input.blur();
  game.setFrozen(false);
}

function updateFreeze() {
  const typing = document.activeElement === input;
  game.setFrozen(typing || listening || busy);
}

let listening = false;
function bindCommands() {
  $('cmdForm').addEventListener('submit', (e) => { e.preventDefault(); submit(input.value); });
  input.addEventListener('focus', () => { if (game.state === 'playing') { document.exitPointerLock?.(); updateFreeze(); } });
  input.addEventListener('blur', () => setTimeout(updateFreeze, 150));
  document.querySelectorAll('#chips button').forEach((b) => b.addEventListener('click', () => {
    if (game.state !== 'playing') return;
    const { actions } = parseLocal(b.dataset.cmd);
    log(`> ${b.dataset.cmd}`, 'me');
    game.ap.set(actions);
  }));
  // voice: Claude's dictation capability first, then the browser's Web Speech API
  const mic = $('mic');
  let base = '';
  if (dictation) {
    mic.hidden = false;
    dictation.onPartial(({ text }) => { input.value = `${base} ${text}`.trim(); });
    dictation.onFinal(({ text }) => { base = `${base} ${text}`.trim(); input.value = base; });
    dictation.onState(({ state }) => {
      listening = state === 'listening' || state === 'starting';
      mic.classList.toggle('on', listening);
      if (state === 'idle') { if (input.value.trim()) submit(input.value); else updateFreeze(); }
    });
    mic.addEventListener('click', () => {
      if (listening) { dictation.stop().catch(() => {}); return; }
      base = '';
      input.value = '';
      listening = true;
      updateFreeze();
      dictation.start().catch(() => { listening = false; log('Voice input is not available here. Type your order instead.', 'sys'); updateFreeze(); });
    });
  } else {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      mic.hidden = false;
      const rec = new SR();
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (e) => { input.value = Array.from(e.results).map((r) => r[0].transcript).join(' '); };
      rec.onend = () => { listening = false; mic.classList.remove('on'); if (input.value.trim()) submit(input.value); else updateFreeze(); };
      rec.onerror = () => { listening = false; mic.classList.remove('on'); log('Voice input failed. Type your order instead.', 'sys'); updateFreeze(); };
      mic.addEventListener('click', () => {
        if (listening) { rec.stop(); return; }
        input.value = '';
        listening = true;
        mic.classList.add('on');
        updateFreeze();
        try { rec.start(); } catch { listening = false; mic.classList.remove('on'); updateFreeze(); }
      });
    }
  }
}

async function loadCapabilities() {
  try {
    const c = window.claude;
    if (c?.use) {
      [sample, dictation] = await Promise.all([c.use('sample').catch(() => null), c.use('dictation').catch(() => null)]);
    }
  } catch { /* running outside Claude: local parser only */ }
}

game.init().then(async () => {
  status.textContent = '';
  startBtn.disabled = false;
  bindMenu();
  await loadCapabilities();
  bindCommands();
  const q = new URLSearchParams(location.search);
  if (q.has('auto')) game.start(true);
  let last = performance.now();
  const loop = (now) => {
    game.frame((now - last) / 1000);
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}).catch((e) => {
  status.textContent = `Failed to start: ${e.message}`;
  console.error(e);
});
