// Spatial sound on the 7.1.4 bus from Atmos Bridge (github.com/adgsenpai/dolby-linux-bridge).
// Sound objects are panned to twelve virtual speakers as the listener turns. As in the bridge's
// surround mode, the eight side, rear and height channels pass through measured ear filters
// (MIT KEMAR), front and centre stay direct, and low frequencies are filtered into both sides.
import * as T from 'three';
import { height } from './world.js';

const rad = Math.PI / 180;
export class Sound {
  constructor() { this.objects = []; this.level = .9; this.night = 0; this.mode = 'headphones'; this.steps = 0; }
  async start(places) {
    if (this.ctx) return this.ctx.resume(); const x = this.ctx = new AudioContext({ latencyHint: 'interactive' }); x.resume();
    const [meta, raw] = await Promise.all([fetch('audio/ears.json').then(r => r.json()), fetch('audio/ears.bin').then(r => r.arrayBuffer())]); this.meta = meta; const ears = new Float32Array(raw);
    this.names = Object.keys(meta.bus); this.speakers = this.names.map((n) => { const [a, e] = meta.bus[n]; return new T.Vector3(Math.cos(e * rad) * Math.cos(a * rad), Math.cos(e * rad) * Math.sin(a * rad), Math.sin(e * rad)); });
    this.master = x.createGain(); this.master.gain.value = 0; const limit = x.createDynamicsCompressor(); limit.threshold.value = -9; limit.ratio.value = 8; limit.attack.value = .004; limit.release.value = .2;
    this.bus = this.names.map(() => { const g = x.createGain(); g.channelCount = 1; g.channelCountMode = 'explicit'; return g; }); this.wide = x.destination.maxChannelCount >= 12; this.mix = x.createGain();
    // Headphones
    const join = x.createChannelMerger(2); join.connect(this.mix);
    this.names.forEach((n, i) => {
      const b = this.bus[i]; if (n === 'FL') b.connect(join, 0, 0); else if (n === 'FR') b.connect(join, 0, 1); else if (n === 'FC') { const g = x.createGain(); g.gain.value = .7071; b.connect(g); g.connect(join, 0, 0); g.connect(join, 0, 1); }
      else if (n === 'LFE') { const f = x.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 120; const g = x.createGain(); g.gain.value = .7071; b.connect(f).connect(g); g.connect(join, 0, 0); g.connect(join, 0, 1); }
      else { const k = meta.channels.indexOf(n), ir = x.createBuffer(2, meta.taps, meta.rate); ir.copyToChannel(ears.slice(k * 2 * meta.taps, (k * 2 + 1) * meta.taps), 0); ir.copyToChannel(ears.slice((k * 2 + 1) * meta.taps, (k * 2 + 2) * meta.taps), 1); const c = new ConvolverNode(x, { buffer: ir, disableNormalization: true }); b.connect(c).connect(this.mix); }
    });
    this.mix.connect(this.master).connect(limit).connect(x.destination);
    if (this.wide) { this.discrete = x.createGain(); this.discrete.channelCount = 12; this.discrete.channelCountMode = 'explicit'; this.discrete.channelInterpretation = 'discrete'; const m = x.createChannelMerger(12); this.bus.forEach((b, i) => b.connect(m, 0, i)); m.connect(this.discrete); }
    this.master.gain.linearRampToValueAtTime(this.level, x.currentTime + 2.5);
    this.noise = this.makeNoise(7);
    // Wind: four decorrelated layers around the listener, two overhead, plus leaves close to the ground.
    this.wind = [['FL', 0], ['FR', 1], ['BL', 2], ['BR', 3], ['TFL', 4], ['TBR', 5]].map(([n, i]) => this.bed(this.names.indexOf(n), 'bandpass', 170 + 55 * i, .55, i * 1.1)); this.rustle = [['SL', 0], ['SR', 1], ['FC', 2]].map(([n, i]) => this.bed(this.names.indexOf(n), 'highpass', 2600 + 400 * i, .3, 2.2 + i)); this.rumble = this.bed(3, 'lowpass', 70, .7, 3.3);
    const load = async (n) => x.decodeAudioData(await (await fetch(`audio/${n}.m4a`)).arrayBuffer()); const [dove, bees, lark, cricket] = await Promise.all(['dove', 'bees', 'lark', 'cricket'].map(load)); this.clips = { dove, bees, lark, cricket };
    for (let i = 0; i < 3; i++) { const o = this.object(new T.Vector3(), 1.1, 10); this.loop(bees, o.input, i * 7.3, .94 + i * .07); o.gain0 = .5; o.kind = 'bee'; o.seed = i * 2.1; }
    places.slice(0, 5).forEach((p, i) => { const o = this.object(p.clone(), 9, 170); o.kind = 'dove'; o.next = 3 + i * 6.7; o.rate = .96 + i * .02; });
    const l = this.object(new T.Vector3(), 14, 260); l.kind = 'lark'; l.next = 1.5; for (let i = 0; i < 4; i++) { const o = this.object(new T.Vector3(), 3, 40); this.loop(cricket, o.input, i * 2.3, .95 + i * .035); o.kind = 'cricket'; o.seed = i; o.gain0 = 0; }
  }
  makeNoise(sec) { const x = this.ctx, b = x.createBuffer(1, x.sampleRate * sec, x.sampleRate), d = b.getChannelData(0); let p0 = 0, p1 = 0, p2 = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; p0 = .99765 * p0 + w * .099046; p1 = .963 * p1 + w * .2965164; p2 = .57 * p2 + w * 1.0526913; d[i] = (p0 + p1 + p2 + w * .1848) * .16; } const f = 2400; for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * Math.sqrt(t) + d[d.length - f + i] * Math.sqrt(1 - t); } return b; }
  loop(buffer, to, at, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; if (buffer === this.noise) s.loopEnd = buffer.duration - .05; s.connect(to); s.start(0, at % buffer.duration); return s; }
  bed(channel, type, freq, q, at) { const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; this.loop(this.noise, f, at); f.connect(g).connect(this.bus[channel]); return { f, g, freq }; }
  object(pos, ref, max) { const x = this.ctx, input = x.createGain(), air = x.createBiquadFilter(), pans = this.bus.map((b) => { const g = x.createGain(); g.gain.value = 0; air.connect(g).connect(b); return g; }); air.type = 'lowpass'; input.connect(air); const o = { pos, ref, max, input, air, pans, gain0: 1, kind: '' }; this.objects.push(o); return o; }
  pan(o, head) {
    const d = o.pos.clone().sub(head.pos), r = d.length(), t = this.ctx.currentTime; d.divideScalar(r || 1); const v = new T.Vector3(d.dot(head.front), -d.dot(head.right), d.dot(head.up)); const close = Math.min(1, r / 1.2); let sum = 0; const g = this.speakers.map((s, i) => { if (i === 3) return 0; const k = Math.pow(Math.max(0, .5 + .5 * v.dot(s)), 9) * close + .12 * (1 - close); sum += k * k; return k; });
    const a = o.gain0 * o.ref / Math.max(o.ref, r) * Math.max(0, 1 - r / o.max) / Math.sqrt(sum || 1); g.forEach((k, i) => o.pans[i].gain.setTargetAtTime(k * a, t, .04)); o.air.frequency.setTargetAtTime(Math.max(900, 19000 * Math.exp(-r / 95)), t, .1);
  }
  update(time, dt, camera, gust, night) {
    const x = this.ctx; if (!x || !this.clips) return; const t = x.currentTime, m = camera.matrixWorld, head = { pos: camera.position, right: new T.Vector3().setFromMatrixColumn(m, 0), up: new T.Vector3().setFromMatrixColumn(m, 1), front: new T.Vector3().setFromMatrixColumn(m, 2).negate() }; const day = 1 - night;
    this.wind.forEach((w, i) => { const g = gust * (.75 + .25 * Math.sin(time * .43 + i * 1.9)); w.g.gain.setTargetAtTime(.05 + .34 * g * g + .1 * g, t, .25); w.f.frequency.setTargetAtTime(w.freq * (.8 + 1.5 * g), t, .3); }); this.rustle.forEach((w, i) => w.g.gain.setTargetAtTime(.012 + .085 * gust * gust * (.7 + .3 * Math.sin(time * 1.7 + i * 2)), t, .12)); this.rumble.g.gain.setTargetAtTime(.35 * gust * gust, t, .3);
    for (const o of this.objects) {
      if (o.kind === 'bee') { const s = time * .5 + o.seed * 9, c = Math.floor(time / 11 + o.seed) * 1.7 + o.seed; const cx = head.pos.x + Math.sin(c * 5.1) * 2.4, cz = head.pos.z + Math.cos(c * 3.7) * 2.4; const tx = cx + Math.sin(s * 1.9) * .9 + Math.sin(s * 5.3) * .25, tz = cz + Math.cos(s * 1.6) * .9; o.pos.lerp(new T.Vector3(tx, height(tx, tz) + .35 + .2 * Math.sin(s * 2.7), tz), Math.min(1, dt * 1.6)); o.gain0 = .42 * day * (.6 + .4 * Math.sin(s * .7)); }
      if (o.kind === 'lark') { const a = time * .07; o.pos.set(head.pos.x * .7 + Math.sin(a) * 26, head.pos.y + 19 + 5 * Math.sin(time * .19), head.pos.z * .7 + Math.cos(a * 1.3) * 26); }
      if (o.kind === 'cricket') { const a = o.seed * 1.57 + .6, d = 6 + o.seed * 3; o.pos.set(Math.round(head.pos.x / 12) * 12 + Math.sin(a) * d, height(head.pos.x, head.pos.z) + .1, Math.round(head.pos.z / 12) * 12 + Math.cos(a) * d); o.gain0 = .5 * night; }
      if (o.next !== undefined && time > (o.due ??= time + o.next)) { const lark = o.kind === 'lark'; const s = x.createBufferSource(), g = x.createGain(); s.buffer = lark ? this.clips.lark : this.clips.dove; g.gain.value = (lark ? .5 : .85) * day; s.playbackRate.value = lark ? 1 : o.rate; s.connect(g).connect(o.input); const n = lark ? 1 : 2 + (Math.random() * 4 | 0); if (day > .3) { if (lark) s.start(0, Math.random() * 25, 13); else { s.start(); for (let i = 1; i < n; i++) { const q = x.createBufferSource(); q.buffer = s.buffer; q.playbackRate.value = o.rate; q.connect(g); q.start(t + i * (s.buffer.duration + .04) / o.rate); } } } o.due = time + (lark ? 24 + Math.random() * 14 : 16 + Math.random() * 26); }
      this.pan(o, head);
    }
  }
  step({ side, speed, rock, path }, camera) {
    const x = this.ctx; if (!x || !this.noise) return; const t = x.currentTime, hard = rock ? 1 : 0, vol = Math.min(1, .3 + speed * .12); const env = x.createGain(); env.gain.value = 1; const left = this.bus[0], right = this.bus[1], pl = x.createGain(), pr = x.createGain(); pl.gain.value = side < 0 ? .8 : .45; pr.gain.value = side < 0 ? .45 : .8; env.connect(pl).connect(left); env.connect(pr).connect(right);
    // Heel, then toe: a burst of small grains; sand is duller than stone.
    const grains = hard ? 5 : 16 + (path > .4 ? 8 : 0); for (let i = 0; i < grains; i++) { const toe = i > grains * .45, at = t + (toe ? .085 : 0) + Math.random() * (hard ? .02 : .075), s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain(); s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = (hard ? 1300 : path > .4 ? 2500 : 1700) * (.5 + Math.random() * 1.4); f.Q.value = 1.1 + Math.random() * 2; const v = vol * (.09 + Math.random() * .15) * (hard ? 1.2 : 1), d = .008 + Math.random() * .03; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + .002); g.gain.exponentialRampToValueAtTime(.0004, at + d + .01); s.connect(f).connect(g).connect(env); s.start(at, Math.random() * 6, d + .03); }
    const o = x.createOscillator(), g = x.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(42, t + .09); g.gain.setValueAtTime(vol * .28, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(g).connect(this.bus[3]); o.start(t); o.stop(t + .14);
  }
  output(mode) {
    const x = this.ctx; if (!x) return; this.mode = mode; const live = mode === 'speakers' && this.wide; try { this.master.disconnect(); this.discrete?.disconnect(); if (live) { x.destination.channelCount = 12; x.destination.channelInterpretation = 'discrete'; this.discrete.gain.value = this.level; this.discrete.connect(x.destination); } else { x.destination.channelCount = 2; const l = x.createDynamicsCompressor(); l.threshold.value = -9; l.ratio.value = 8; this.master.connect(l).connect(x.destination); } } catch (e) { console.warn('Audio output', e); }
  }
  volume(v) { this.level = v; if (this.ctx) { this.master.gain.cancelScheduledValues(0); this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .1); if (this.discrete) this.discrete.gain.value = v; } }
}
