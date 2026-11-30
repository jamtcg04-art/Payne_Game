import { Game } from './game.js';
import { loadSettings } from './settings.js';

const settings = loadSettings();
const canvas = document.getElementById('game');
const game = new Game(canvas, settings);
window.__game = game; // handy for debugging and the smoke test

const status = document.getElementById('loadStatus');
const startBtn = document.getElementById('startBtn');

function bindMenu() {
  document.querySelectorAll('[name=look]').forEach((r) => {
    r.checked = r.value === settings.look;
    r.addEventListener('change', () => {
      settings.set('look', r.value);
      game.applyLook();
    });
  });
  const vol = document.getElementById('vol');
  vol.value = settings.volume;
  vol.addEventListener('input', () => { settings.set('volume', +vol.value); game.audio.setVolume(+vol.value); });
  const sens = document.getElementById('sens');
  sens.value = settings.sens;
  sens.addEventListener('input', () => settings.set('sens', +sens.value));
  startBtn.addEventListener('click', () => game.start(false));
}

game.init().then(() => {
  status.textContent = '';
  startBtn.disabled = false;
  bindMenu();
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
