// Real recordings, placed in the room: the voice comes from whoever is speaking, the captions follow word by word, and the two figures react.
import * as THREE from 'three';
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);

export class Talk {
  constructor(world, clips) { this.world = world; this.clips = clips; this.cache = new Map(); this.at = 0; this.muted = false; this.env = { s: 0, g: 0 }; this.level = 0;
    for (const [n, side] of [['host', 1], ['guest', -1]]) { const f = world.figures[n]; if (!f) continue; const fwd = V(side * .83, 0, .56).normalize(); f.fwd = fwd; f.right = V(0, 0, 0).crossVectors(fwd, UP).normalize(); f.rest = Object.fromEntries(Object.entries(f).filter(([, b]) => b.isBone).map(([k, b]) => [k, b.position.clone()])); } }

  wake() {                                                              // must be called from a click
    if (this.ctx) { this.ctx.resume?.(); return; } try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.ctx = new C(); this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 1; const lim = c.createDynamicsCompressor(); lim.threshold.value = -8; lim.ratio.value = 6; this.out.connect(lim).connect(c.destination);
    const n = c.sampleRate * .9 | 0, ir = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { const t = i / n; y += (Math.random() * 2 - 1 - y) * (.55 - .4 * t); d[i] = y * (1 - t) ** 5; } }
    this.room = c.createConvolver(); this.room.buffer = ir; const wet = c.createGain(); wet.gain.value = .16; this.room.connect(wet).connect(this.out);
    this.pan = c.createPanner(); this.pan.panningModel = 'HRTF'; this.pan.distanceModel = 'inverse'; this.pan.refDistance = 2.4; this.pan.rolloffFactor = .8; this.voice = c.createGain(); this.voice.gain.value = 1.15; this.ear = c.createAnalyser(); this.ear.fftSize = 512; this.ear.smoothingTimeConstant = .55; this.bins = new Uint8Array(this.ear.frequencyBinCount); this.voice.connect(this.ear); this.voice.connect(this.pan).connect(this.out); this.voice.connect(this.room);
    c.resume?.();
  }
  mute(m) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, .05); }

  chime(i = 0) { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime; [523.25, 587.33, 659.25, 783.99, 880][i % 5] && [1, 1.5].forEach((m, k) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = [523.25, 587.33, 659.25, 783.99, 880][i % 5] * m; g.gain.setValueAtTime(0, t + k * .07); g.gain.linearRampToValueAtTime(.045 / (k + 1), t + k * .07 + .012); g.gain.exponentialRampToValueAtTime(.0004, t + k * .07 + 1.3); o.connect(g); g.connect(this.out); g.connect(this.room); o.start(t + k * .07); o.stop(t + k * .07 + 1.4); }); }
  footstep(soft) { const c = this.ctx; if (!c || this.muted) return; const t = c.currentTime, n = c.sampleRate * .09 | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 7); const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.value = (soft ? 260 : 620) + Math.random() * 160; g.gain.value = soft ? .05 : .075; s.connect(f).connect(g); g.connect(this.out); g.connect(this.room); s.start(t); }

  async load(ep) {
    if (this.cache.has(ep)) return this.cache.get(ep); const job = (async () => { const r = await fetch(`audio/${String(ep).padStart(2, '0')}.mp3`); if (!r.ok) throw new Error('audio ' + r.status); return r.arrayBuffer(); })(); this.cache.set(ep, job); job.catch(() => this.cache.delete(ep)); return job;
  }
  async open(ep) {
    this.stop(); this.ep = ep; const mine = this.token = {}, raw = await this.load(ep); this.buffer = null; if (!this.ctx) throw new Error('no audio'); const b = await this.ctx.decodeAudioData(raw.slice(0)); if (mine !== this.token) return false; this.buffer = b; this.words = this.clips[ep].words; this.lines = phrases(this.words); this.at = 0; this.who = this.words[0][3]; this.line = -1; return true;
  }
  play(from = this.at) { if (!this.buffer) return; this.src?.stop(); const s = this.src = this.ctx.createBufferSource(); s.buffer = this.buffer; s.connect(this.voice); this.at = Math.max(0, Math.min(from, this.buffer.duration - .05)); this.t0 = this.ctx.currentTime + .03 - this.at; s.start(this.t0 + this.at, this.at); this.playing = true; }
  pause() { if (!this.playing) return; this.at = this.time; this.playing = false; this.src?.stop(); this.src = null; }
  stop() { this.token = null; this.playing = false; try { this.src?.stop(); } catch {} this.src = null; this.at = 0; this.ep = null; this.buffer = null; this.words = null; }
  get time() { return this.playing ? Math.max(0, this.ctx.currentTime - this.t0) : this.at; }

  step(dt, now, still) {
    let voice = null, lv = 0;
    if (this.words) {
      const t = this.time; if (this.playing && t >= this.buffer.duration) { this.playing = false; this.at = 0; const e = this.ep; this.src = null; this.onend?.(e); }
      let i = this.lines.findIndex((l, k) => t < (this.lines[k + 1]?.t0 ?? 1e9) - .06); if (i !== this.line) { this.line = i; this.online?.(this.lines[i], i); } const l = this.lines[i]; let w = 0; while (w < l.words.length && l.words[w][1] <= t + .04) w++; if (w !== this.word || this.said !== i) { this.word = w; this.said = i; this.onword?.(w); }
      this.who = l.who; if (this.playing) { voice = l.who; this.ear.getByteFrequencyData(this.bins); let s = 0; for (let k = 2; k < 40; k++) s += this.bins[k]; lv = Math.min(1, Math.max(0, s / 38 / 255 - .16) * 2.1); }
    }
    this.level += (lv - this.level) * (1 - Math.exp(-dt * (lv > this.level ? 22 : 7))); for (const k of ['s', 'g']) this.env[k] += ((voice === k ? 1 : 0) - this.env[k]) * (1 - Math.exp(-dt * 3.2));
    if (this.ctx) { const L = this.ctx.listener, c = this.world.camera, p = c.position, f = c.getWorldDirection(V(0, 0, 0)), T = this.ctx.currentTime, set = (a, v) => a.setTargetAtTime(v, T, .05); if (L.positionX) { set(L.positionX, p.x); set(L.positionY, p.y); set(L.positionZ, p.z); set(L.forwardX, f.x); set(L.forwardY, f.y); set(L.forwardZ, f.z); } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, 0, 1, 0); } const q = this.who === 'g' ? [1.33, 1.25, -2.83] : [-1.23, 1.3, -2.77]; if (this.pan.positionX) { set(this.pan.positionX, q[0]); set(this.pan.positionY, q[1]); set(this.pan.positionZ, q[2]); } else this.pan.setPosition(...q); }
    this.body('host', this.env.s, this.env.g, this.who === 's' ? this.level : 0, dt, now, still, 0); this.body('guest', this.env.g, this.env.s, this.who === 'g' ? this.level : 0, dt, now, still, 40);
  }

  body(name, speak, listen, level, dt, now, still, seed) {             // small, calm movements: breathing, nods, open hands
    const b = this.world.figures[name]; if (!b?.fwd) return; const t = now + seed, side = name === 'host' ? 1 : -1, q = (bone, nod, turn, tilt) => { if (!b[bone]) return; const Q = b[bone].quaternion; Q.setFromAxisAngle(b.right, -nod); Q.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, turn)); Q.premultiply(new THREE.Quaternion().setFromAxisAngle(b.fwd, tilt)); };
    if (still) { if (!b.set) { b.set = true; } return; } const n = (f, p) => Math.sin(t * f + p) * .6 + Math.sin(t * f * 1.73 + p * 2.1) * .4; b.beat = (b.beat ?? 0) + (level - (b.beat ?? 0)) * (1 - Math.exp(-dt * 9)); const e = b.beat * speak, breath = Math.sin(t * 1.45);
    if (listen > .4 && !(b.nodAt > now)) { b.nodAt = now + 2.2 + Math.random() * 3.5; b.nod0 = now; } const u = (now - (b.nod0 ?? -9)) / .95, nod = u < 1 && listen > .3 ? Math.sin(u * Math.PI * 2) ** 2 * .085 * (1 - u * .4) : 0;
    q('chest', .012 * breath + .035 * listen + .02 * n(.31, 0) * speak, .03 * n(.23, 1) + side * .02 * speak, .012 * n(.27, 2)); q('neck', nod * .4 + .03 * e, .05 * n(.21, 3) * (.4 + speak), 0); q('head', nod + .10 * e * n(1.9, 1) + .02 * n(.4, 5), side * -.05 * speak + .10 * n(.33, 4) * speak + .03 * n(.17, 6), .05 * n(.29, 7) + .05 * listen * side);
    const lift = speak * (.10 + .55 * b.beat); q('armL', -.05 * lift * n(.9, 2), .03 * n(.5, 3) * speak, 0); q('armR', -.05 * lift * n(.8, 5), .03 * n(.45, 1) * speak, 0); q('foreL', -.26 * lift * (.6 + .5 * n(1.15, 0)), .16 * n(.8, 4) * lift, 0); q('foreR', -.24 * lift * (.6 + .5 * n(1.02, 9)), .16 * n(.72, 8) * lift, 0); q('handL', -.20 * lift * n(1.5, 6), .1 * n(1.1, 1) * speak * .5, 0); q('handR', -.20 * lift * n(1.37, 2), .1 * n(.95, 3) * speak * .5, 0);
  }
}

// Split a transcript into caption lines: a new line at each change of speaker, at sentence ends, and before a line gets too long
export function phrases(words) {
  const out = []; let cur = null; words.forEach((w, i) => { const len = cur ? cur.words.reduce((a, x) => a + x[0].length + 1, 0) : 0, prev = words[i - 1]; const end = prev && /[.?!…]$/.test(prev[0]) && len > 26, comma = prev && /[,;:]$/.test(prev[0]) && len > 48, gap = prev && w[1] - prev[2] > .9 && len > 20; if (!cur || cur.who !== w[3] || end || comma || gap || len + w[0].length > 78) { cur = { who: w[3], t0: w[1], from: i, words: [] }; out.push(cur); } cur.words.push(w); }); return out;
}
