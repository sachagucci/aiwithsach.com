// Moving through the room: drag to look, WASD or a tap on the floor to walk, and smooth flights to objects and seats.
import * as THREE from 'three';
const EYE = 1.6, V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = k => k * k * k * (k * (k * 6 - 15) + 10);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const aim = (from, to) => { const d = to.clone().sub(from); return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) }; };

export class Player {
  constructor(world, el, on) {
    this.world = world; this.cam = world.camera; this.el = el; this.on = on; this.pos = V(0, EYE, 4.1); this.yaw = 0; this.pitch = -.02; this.fov = 50; this.mode = 'still'; this.keys = new Set(); this.vel = V(0, 0, 0); this.orbit = V(0, 0, 0); this.blocks = []; this.bob = 0; this.down = null; this.enabled = false;
    el.addEventListener('pointerdown', e => this.press(e)); addEventListener('pointermove', e => this.move(e)); addEventListener('pointerup', e => this.release(e)); addEventListener('pointercancel', () => { this.down = null; });
    el.addEventListener('pointerleave', () => on.hover(null)); el.addEventListener('wheel', e => { e.preventDefault(); if (this.enabled && this.mode === 'walk') this.vel.add(this.forward().multiplyScalar(clamp(-e.deltaY, -60, 60) * .022)); }, { passive: false });
    const KEY = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr' };
    addEventListener('keydown', e => { const k = KEY[e.code]; if (!k || !this.enabled || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.closest?.('dialog')) return; if (this.on.stride(k)) { this.keys.add(k); this.goal = null; e.preventDefault(); } });
    addEventListener('keyup', e => this.keys.delete(KEY[e.code])); addEventListener('blur', () => this.keys.clear());
  }

  setBlocks(eps) {                                                      // round and square things you can't walk through (three.js x, z)
    this.blocks = [{ x: 0, z: -2.62, r: 1.98 }, { x: 0, z: -.62, r: .52 }, { x0: 2.5, x1: 4.6, z0: 3.75, z1: 5 }, { x0: -4.9, x1: -2.2, z0: 4.0, z1: 5 }, { x0: -6, x1: -5.05, z0: -5, z1: 5 }];
    for (const e of eps) { const low = e.at[1] - e.size[1] / 2, r = Math.max(e.size[0], e.size[2]) / 2; if (low < .25) this.blocks.push({ x: e.at[0], z: e.at[2], r: Math.min(r, .8) + .26 }); else if (e.n === 7 || e.n === 12) this.blocks.push({ x: e.at[0], z: e.at[2], r: .52 }); }
  }
  free(p) { p.x = clamp(p.x, -5.05, 5.55); p.z = clamp(p.z, -4.5, 4.55); for (const b of this.blocks) { if (b.r) { const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || .001; if (d < b.r) { p.x = b.x + dx / d * b.r; p.z = b.z + dz / d * b.r; } } else if (p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1) { const o = [[p.x - b.x0, 'x', b.x0], [b.x1 - p.x, 'x', b.x1], [p.z - b.z0, 'z', b.z0], [b.z1 - p.z, 'z', b.z1]].filter(q => Math.abs(q[2]) < 5).sort((a, c) => a[0] - c[0])[0]; p[o[1]] = o[2]; } } return p; }

  forward() { return V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  ray(x, y) { const r = new THREE.Raycaster(); this.cam.updateMatrixWorld(); r.setFromCamera(new THREE.Vector2(x / this.world.w * 2 - 1, 1 - y / this.world.h * 2), this.cam); return r.ray; }
  floorAt(x, y) { const r = this.ray(x, y); if (r.direction.y > -.06) return null; const p = r.origin.clone().addScaledVector(r.direction, -r.origin.y / r.direction.y); return Math.abs(p.x) < 5.9 && Math.abs(p.z) < 4.9 ? p : null; }

  press(e) { if (e.button) return; this.down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId, t: performance.now(), far: 0 }; this.touch = e.pointerType !== 'mouse'; }
  move(e) {
    const d = this.down; if (!d) { if (e.target === this.el && e.pointerType === 'mouse') this.on.hover(e.clientX, e.clientY); return; } if (e.pointerId !== d.id) return; const dx = e.clientX - d.lx, dy = e.clientY - d.ly; d.lx = e.clientX; d.ly = e.clientY; d.far = Math.max(d.far, Math.hypot(e.clientX - d.x, e.clientY - d.y)); if (d.far < 5 || !this.enabled) return;
    const k = this.fov / this.world.h * Math.PI / 180 * (this.touch ? 1.5 : 1.15); if (this.mode === 'walk') { this.yaw += dx * k; this.pitch = clamp(this.pitch + dy * k, -1.1, 1.05); this.on.looked(); } else if (this.mode === 'focus') { this.orbit.x = clamp(this.orbit.x - dx * .005, -.75, .75); this.orbit.y = clamp(this.orbit.y + dy * .004, -.3, .55); } else if (this.mode === 'seat') { this.orbit.x = clamp(this.orbit.x + dx * k, -1.5, 1.5); this.orbit.y = clamp(this.orbit.y + dy * k, -.6, .6); }
  }
  release(e) { const d = this.down; this.down = null; if (d && e.pointerId === d.id && d.far < 7 && performance.now() - d.t < 600 && this.enabled) this.on.tap(e.clientX, e.clientY, this.touch); }

  walkTo(p) { this.goal = this.free(V(p.x, EYE, p.z)); this.stuck = 0; return this.goal; }

  // Fly to a pose {pos, look, fov, shift:[x,y]}; `mode` is what dragging does on arrival
  fly(pose, mode, still) {
    const a = { pos: this.pos.clone(), yaw: this.yaw + (this.mode === 'seat' ? this.orbit.x : 0), pitch: this.pitch + (this.mode === 'seat' ? this.orbit.y : 0), fov: this.fov, sx: this.world.shift.x, sy: this.world.shift.y }, t = aim(pose.pos, pose.look), far = a.pos.distanceTo(pose.pos), turn = Math.abs(wrap(t.yaw - a.yaw)); if (this.mode === 'focus') { a.pos.copy(this.cam.position); const e = new THREE.Euler().setFromQuaternion(this.cam.quaternion, 'YXZ'); a.yaw = e.y; a.pitch = e.x; }
    this.orbit.set(0, 0, 0); this.goal = null; this.keys.clear(); this.vel.set(0, 0, 0); this.pose = pose; this.mode = 'fly'; this.after = mode; this.flight?.done?.(false);
    return new Promise(done => { this.flight = { a, t, pose, k: 0, d: still ? .001 : clamp(.75 + far * .2 + turn * .28, .9, 2.6), done, dyaw: wrap(t.yaw - a.yaw) }; });
  }
  stand(still) {                                                        // back on your feet, close to where the camera is
    const at = V(this.cam.position.x, EYE, this.cam.position.z); if (Math.abs(at.x) < 1.1 && at.z > -1.2 && at.z < 1) at.z = 1; const p = this.free(at), f = this.cam.getWorldDirection(V(0, 0, 0)), l = p.clone().add(V(f.x, clamp(f.y, -.15, .1), f.z).multiplyScalar(3)); return this.fly({ pos: p, look: l, fov: this.wide ?? 50, shift: [0, 0] }, 'walk', still);
  }

  step(dt, still) {
    const c = this.cam, s = this.world.shift;
    if (this.mode === 'fly') {
      const f = this.flight; f.k = Math.min(1, f.k + dt / f.d); const k = smooth(f.k), a = f.a; this.pos.lerpVectors(a.pos, f.pose.pos, k); this.yaw = a.yaw + f.dyaw * k; this.pitch = a.pitch + (f.t.pitch - a.pitch) * k; this.fov = a.fov + (f.pose.fov - a.fov) * k; s.x = a.sx + (f.pose.shift[0] - a.sx) * k; s.y = a.sy + (f.pose.shift[1] - a.sy) * k; c.position.copy(this.pos); c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      if (f.k >= 1) { this.mode = this.after; this.flight = null; f.done(true); }
    } else if (this.mode === 'walk') {
      const K = this.keys, w = V(0, 0, 0), f = this.forward(), r = V(-f.z, 0, f.x); if (K.has('f')) w.add(f); if (K.has('b')) w.sub(f); if (K.has('r')) w.add(r); if (K.has('l')) w.sub(r); if (K.has('tl')) this.yaw += dt * 1.7; if (K.has('tr')) this.yaw -= dt * 1.7;
      if (this.goal) { const d = this.goal.clone().sub(this.pos); d.y = 0; const l = d.length(); if (l < .06) this.goal = null; else w.copy(d.divideScalar(l)).multiplyScalar(Math.min(1, l * 2.2 + .12)); }
      if (w.length() > 1) w.normalize(); this.vel.lerp(w.multiplyScalar(2.35), 1 - Math.exp(-dt * 7)); const was = this.pos.clone(); this.pos.addScaledVector(this.vel, dt); this.pos.y = EYE; this.free(this.pos); const went = this.pos.distanceTo(was);
      if (this.goal && went < dt * .25 && (this.stuck += dt) > .5) this.goal = null; this.bob += went; if (Math.floor(this.bob / .74) !== this.stepN) { this.stepN = Math.floor(this.bob / .74); if (went > dt * .4) this.on.footstep(); }
      this.fov += ((this.wide ?? 50) - this.fov) * Math.min(1, dt * 4); s.multiplyScalar(Math.exp(-dt * 5)); c.position.copy(this.pos); if (!still) c.position.y += Math.sin(this.bob / .74 * Math.PI * 2) * .011; c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    } else if (this.mode === 'focus') {
      const p = this.pose, off = p.pos.clone().sub(p.look), sp = new THREE.Spherical().setFromVector3(off); sp.theta += this.orbit.x; sp.phi = clamp(sp.phi - this.orbit.y, .2, 1.75); const q = p.look.clone().add(V(0, 0, 0).setFromSpherical(sp)); q.x = clamp(q.x, -5.75, 5.9); q.z = clamp(q.z, -4.8, 4.85); c.position.copy(q); c.lookAt(p.look);
    } else if (this.mode === 'seat') { const d = this.drift ?? 0; this.sway = (this.sway ?? 0) + (d - (this.sway ?? 0)) * Math.min(1, dt * 1.3); c.position.copy(this.pos); c.rotation.set(this.pitch + this.orbit.y, this.yaw + this.orbit.x + (Math.abs(this.orbit.x) < .3 ? this.sway : 0), 0, 'YXZ'); }
    c.fov = this.fov;
  }
}
