// Persisted settings. localStorage can be unavailable (private mode), so every access is guarded.
const KEY = 'static-hours-settings-v1';
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const defaults = { look: coarse ? 'psx' : 'modern', volume: 0.7, sens: 1, scale: coarse ? 0.65 : 1 };

export function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
  const s = { ...defaults, ...saved };
  const q = new URLSearchParams(location.search);
  if (q.get('look')) s.look = q.get('look');
  s.set = (k, v) => {
    s[k] = v;
    try {
      const { set, ...rest } = s;
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch { /* ignore */ }
  };
  return s;
}
