// First-person walking: capsule against the scanned rocks, ground from the height field.
import * as T from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { height, mask, SIZE } from './world.js';

export class Player {
  constructor(camera, canvas, rocks) {
    this.camera = camera; this.canvas = canvas; this.bvh = new MeshBVH(rocks); this.pos = new T.Vector3(0, 0, 0); this.vel = new T.Vector3(); this.yaw = 0; this.pitch = 0; this.eye = 1.66; this.keys = new Set(); this.stick = new T.Vector2(); this.phase = 0; this.ground = true; this.frozen = true; this.onStep = null; this.pad = document.getElementById('pad'); this.sm = { yaw: 0, pitch: 0 }; this.speed = 0;
    this.a = new T.Vector3(); this.b = new T.Vector3(); this.seg = new T.Line3(); this.box = new T.Box3();
    addEventListener('keydown', (e) => { if (e.target.closest?.('input,select')) return; this.keys.add(e.code); if (!this.frozen && ['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.stick.set(0, 0); this.t0 = this.t1 = null; this.pad.hidden = true; });
    document.addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas && !this.frozen) this.look(e.movementX, e.movementY, .0019); });
    let drag = null; canvas.addEventListener('pointerdown', (e) => { if (this.frozen) return; if (e.pointerType === 'touch') { const left = e.clientX < innerWidth * .4; (left ? (this.t0 ||= this.thumb(e.clientX, e.clientY, { id: e.pointerId, x: e.clientX, y: e.clientY })) : (this.t1 ||= { id: e.pointerId, x: e.clientX, y: e.clientY })); } else if (document.pointerLockElement !== canvas) { drag = { x: e.clientX, y: e.clientY }; canvas.requestPointerLock?.()?.catch?.(() => {}); } });
    addEventListener('pointermove', (e) => {
      if (drag && document.pointerLockElement !== canvas && e.pointerType !== 'touch') { this.look(e.clientX - drag.x, e.clientY - drag.y, .003); drag = { x: e.clientX, y: e.clientY }; }
      if (this.t0?.id === e.pointerId) { this.stick.set((e.clientX - this.t0.x) / 60, (e.clientY - this.t0.y) / 60); if (this.stick.length() > 1) this.stick.normalize(); this.pad.firstElementChild.style.transform = `translate(${this.stick.x * 38}px,${this.stick.y * 38}px)`; }
      if (this.t1?.id === e.pointerId) { this.look(e.clientX - this.t1.x, e.clientY - this.t1.y, .0045); this.t1.x = e.clientX; this.t1.y = e.clientY; }
    });
    const up = (e) => { drag = null; if (this.t0?.id === e.pointerId) { this.t0 = null; this.stick.set(0, 0); this.pad.hidden = true; } if (this.t1?.id === e.pointerId) this.t1 = null; }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  thumb(x, y, t) { this.pad.hidden = false; this.pad.style.left = x + 'px'; this.pad.style.top = y + 'px'; this.pad.firstElementChild.style.transform = ''; return t; }
  look(x, y, k) { this.yaw -= x * k; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - y * k)); }
  place(x, z, yaw, pitch = 0) { this.pos.set(x, height(x, z), z); this.yaw = this.sm.yaw = yaw; this.pitch = this.sm.pitch = pitch; this.vel.set(0, 0, 0); this.apply(0); }
  collide() {
    const r = .3, s = this.seg, tri = new T.Vector3(), cap = new T.Vector3(); s.start.set(this.pos.x, this.pos.y + r + .12, this.pos.z); s.end.set(this.pos.x, this.pos.y + 1.45, this.pos.z); this.box.makeEmpty().expandByPoint(s.start).expandByPoint(s.end).expandByScalar(r); const y0 = s.start.y; let touched = false;
    this.bvh.shapecast({ intersectsBounds: (b) => b.intersectsBox(this.box), intersectsTriangle: (t) => { const d = t.closestPointToSegment(s, tri, cap); if (d < r) { const push = cap.sub(tri).normalize().multiplyScalar(r - d); s.start.add(push); s.end.add(push); touched = true; } } });
    if (touched) { const dy = s.start.y - y0; this.pos.x = s.start.x; this.pos.z = s.start.z; if (dy > .001) { this.pos.y += dy; if (this.vel.y < 0) this.vel.y = 0; return true; } } return false;
  }
  update(dt) {
    const k = (a, b) => +this.keys.has(a) - +this.keys.has(b); let f = 0, s = 0; const run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.stick.length() > .95, low = this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.low;
    if (!this.frozen) { f = Math.max(-1, Math.min(1, k('KeyW', 'KeyS') + k('ArrowUp', 'ArrowDown') - this.stick.y)); s = Math.max(-1, Math.min(1, k('KeyD', 'KeyA') + k('ArrowRight', 'ArrowLeft') + this.stick.x)); }
    const len = Math.max(1, Math.hypot(f, s)), v = (low ? .8 : run ? 4.6 : 1.75), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), wx = (-sy * f + cy * s) / len * v, wz = (-cy * f - sy * s) / len * v, ease = 1 - Math.exp(-dt * (this.ground ? 9 : 1.6));
    this.vel.x += (wx - this.vel.x) * ease; this.vel.z += (wz - this.vel.z) * ease; if (!this.frozen && this.ground && (this.keys.has('Space') || this.hop)) { this.vel.y = 3.9; this.ground = false; } this.hop = false; this.vel.y -= 9.81 * dt;
    const n = Math.max(1, Math.ceil(dt * 60 / 1.5)), h = dt / n; let rock = false;
    for (let i = 0; i < n; i++) {
      const px = this.pos.x, pz = this.pos.z; this.pos.addScaledVector(this.vel, h); const lim = SIZE * .29; this.pos.x = Math.max(-lim, Math.min(lim, this.pos.x)); this.pos.z = Math.max(-lim, Math.min(lim, this.pos.z)); rock = this.collide() || rock;
      const g = height(this.pos.x, this.pos.z), was = height(px, pz); if (g - was > 1.25 * Math.hypot(this.pos.x - px, this.pos.z - pz) + .002 && this.pos.y < g) { this.pos.x = px; this.pos.z = pz; }
      const y = height(this.pos.x, this.pos.z); if (this.pos.y <= y || (this.ground && this.vel.y <= 0 && this.pos.y - y < .14 && !rock)) { this.pos.y = y; this.vel.y = 0; this.ground = true; } else this.ground = rock;
    }
    this.rock = rock; this.speed = Math.hypot(this.vel.x, this.vel.z); this.eye += ((low ? .42 : 1.66) - this.eye) * (1 - Math.exp(-dt * 7));
    if (this.ground && this.speed > .3) { const was = Math.floor(this.phase); this.phase += dt * (this.speed * .62 + .75); if (Math.floor(this.phase) !== was) this.onStep?.({ side: Math.floor(this.phase) % 2 ? 1 : -1, speed: this.speed, rock, path: mask(this.pos.x, this.pos.z, 0) }); }
    this.apply(dt);
  }
  apply(dt) {
    const t = dt ? 1 - Math.exp(-dt * 38) : 1; this.sm.yaw += (this.yaw - this.sm.yaw) * t; this.sm.pitch += (this.pitch - this.sm.pitch) * t; const w = Math.min(1, this.speed / 2) * (this.eye > 1 ? 1 : .3), p = this.phase * Math.PI;
    this.smoothY = this.smoothY === undefined || Math.abs(this.smoothY - this.pos.y) > 2 || !dt ? this.pos.y : this.smoothY + (this.pos.y - this.smoothY) * (1 - Math.exp(-dt * 16)); const c = this.camera;
    c.position.set(this.pos.x + Math.cos(this.yaw) * Math.sin(p) * .018 * w, this.smoothY + this.eye + Math.abs(Math.sin(p)) * .032 * w, this.pos.z - Math.sin(this.yaw) * Math.sin(p) * .018 * w); c.rotation.set(this.sm.pitch, this.sm.yaw, Math.sin(p) * .0016 * w, 'YXZ');
  }
}
