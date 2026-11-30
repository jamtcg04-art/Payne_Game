// Procedural placeholder audio (WebAudio). No audio files needed; swap for real SFX later.
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.volume = 0.7;
    this.hush = 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.lowpass = c.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 20000;
    this.master.connect(this.lowpass).connect(c.destination);
    // shared noise buffer
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startRain();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  startRain() {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 0.4;
    this.rainGain = c.createGain();
    this.rainGain.gain.value = 0.1;
    src.connect(bp).connect(this.rainGain).connect(this.master);
    src.start();
  }

  setIndoors(f) {
    if (this.rainGain) this.rainGain.gain.value = 0.1 - 0.075 * f;
  }

  setHush(h) {
    this.hush = h;
    if (!this.ctx) return;
    this.lowpass.frequency.value = 20000 - h * 18200;
  }

  burst({ dur = 0.15, freq = 1800, q = 0.7, gain = 0.5, thump = 0, type = 'lowpass', pitch = 1 }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = pitch * (1 - this.hush * 0.5);
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.1), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random(), dur + 0.05);
    if (thump) {
      const o = c.createOscillator();
      const og = c.createGain();
      o.frequency.setValueAtTime(thump, t);
      o.frequency.exponentialRampToValueAtTime(30, t + dur * 1.2);
      og.gain.setValueAtTime(gain * 0.9, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.2);
      o.connect(og).connect(this.master);
      o.start(t);
      o.stop(t + dur * 1.3);
    }
  }

  shot(kind, vol = 1) {
    if (kind === 'pistol') this.burst({ dur: 0.22, freq: 3200, gain: 0.6 * vol, thump: 160 });
    else if (kind === 'mp') this.burst({ dur: 0.13, freq: 3800, gain: 0.45 * vol, thump: 190, pitch: 1.3 });
    else if (kind === 'shotgun') this.burst({ dur: 0.45, freq: 2400, gain: 0.9 * vol, thump: 110, pitch: 0.7 });
    else this.burst({ dur: 0.18, freq: 2800, gain: 0.3 * vol, thump: 140 });
  }

  click() {
    this.burst({ dur: 0.04, freq: 5000, gain: 0.25, type: 'highpass' });
  }

  reload() {
    this.click();
    setTimeout(() => this.click(), 380);
    setTimeout(() => this.burst({ dur: 0.07, freq: 2500, gain: 0.3, type: 'highpass' }), 900);
  }

  hit(flesh) {
    this.burst({ dur: 0.1, freq: flesh ? 500 : 4000, gain: flesh ? 0.5 : 0.25, thump: flesh ? 90 : 0, type: flesh ? 'lowpass' : 'highpass' });
  }

  pickup() {
    this.burst({ dur: 0.12, freq: 6000, gain: 0.2, type: 'highpass' });
  }

  heartbeat() {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    [0, 0.18].forEach((o, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.frequency.setValueAtTime(70 - i * 15, t + o);
      g.gain.setValueAtTime(0.5, t + o);
      g.gain.exponentialRampToValueAtTime(0.001, t + o + 0.16);
      osc.connect(g).connect(this.master);
      osc.start(t + o);
      osc.stop(t + o + 0.2);
    });
  }
}
