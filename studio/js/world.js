// The studio: geometry, baked light mixed live, the aurora disc, reflections, the view outside, and one group per episode object.
import * as THREE from 'three';
import * as S from './shaders.js';
import { loadRoom, geometry, texture, bytes } from './loader.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ease = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const DISC = V(0, 2, -4.94), RADIUS = 1.42, STAGE = V(0, 1.24, -3.45);
const BETWEEN = .46;                                                  // size (m) of an object floating between the two chairs

export class World {
  constructor(canvas, tier) {
    this.tier = tier; const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, tier.dpr)); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = .74; r.setClearColor(0xf5f5f7, 1); r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(50, 1, .05, 80); this.shift = V(0, 0, 0);
    // shared uniforms: changing one value here changes the light on every surface
    this.g = { gDay: { value: 1 }, gEve: { value: 0 }, gDisc: { value: .1 }, gHost: { value: 0 }, gGuest: { value: 0 }, cDisc: { value: new THREE.Color(.95, .80, 1) }, cHost: { value: new THREE.Color(.78, .76, 1.18) }, cGuest: { value: new THREE.Color(1.22, .80, .76) },
      time: { value: 0 }, tEnv: { value: null }, envOn: { value: 0 }, marker: { value: new THREE.Vector4(0, 0, 1, 0) } };
    this.light = { day: 1, eve: 0, disc: .1, dusk: 0, host: 0, guest: 0, level: 0 }; this.want = { ...this.light }; this.items = new Map(); this.figures = {}; this.sets = {};
  }

  uniforms(extra) { return { ...this.g, ...extra }; }
  shader(vertexShader, fragmentShader, uniforms, o = {}) { return new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms(uniforms), ...o }); }

  async load(progress, scales) {
    const blank = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255]), 1, 1); blank.needsUpdate = true;
    for (const g of ['shell', 'floor', 'furn', 'props']) { const s = scales[g]; this.sets[g] = { tDay: { value: blank }, tEve: { value: blank }, tVoice: { value: blank }, sDay: { value: s.day }, sEve: { value: s.eve }, sVoice: { value: V(...s.voice) }, voice: { value: { shell: .42, floor: .8, furn: 1.1, props: 1 }[g] } }; }
    const wood = { value: blank }, leaves = {}; const jobs = [loadRoom(progress)];
    for (const g in this.sets) for (const [k, l] of [['tDay', 'day'], ['tEve', 'eve'], ['tVoice', 'voice']]) jobs.push(texture(`room/${g}_${l}_s.webp`, { progress }).then(t => { this.sets[g][k].value = t; }));
    jobs.push(texture('room/wood.jpg', { progress, repeat: true, aniso: 8 }).then(t => { wood.value = t; }));
    for (const n of ['pachira_aquatica_01_bark', 'pachira_aquatica_01_leaves', 'potted_plant_02_pot', 'potted_plant_02_leaves']) { leaves[n] = { value: blank }; jobs.push(texture(`room/${n}.webp`, { progress }).then(t => { leaves[n].value = t; })); }
    const [{ meta, raw }] = await Promise.all(jobs); this.build(meta, raw, wood, leaves); return this;
  }

  item(ep) { if (!this.items.has(ep)) { const group = new THREE.Group(), body = new THREE.Group(); group.add(body); this.scene.add(group); this.items.set(ep, { ep, group, body, show: { value: 0 }, hover: { value: 0 }, wantHover: 0, k: 0, want: 0 }); } return this.items.get(ep); }

  build(meta, raw, wood, leaves) {
    this.mirror = this.tier.mirror ? new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) : null; this.mirrorVP = { value: new THREE.Matrix4() }; this.hideInMirror = []; this.hideInProbe = [];
    const zero = { value: 0 }, one = { value: 1 };
    for (const m of meta.meshes) {
      const it = m.ep ? this.item(m.ep) : null, own = { show: it ? it.show : zero, hover: it ? it.hover : zero }, host = it ? it.body : this.scene; let mesh;
      if (m.quad) { this.quad(m, host, own); continue; }
      const geo = geometry(raw, m);
      if (m.kind === 'figure') { const mat = this.shader(S.figureVert, S.figureFrag, { scale: { value: V(...m.scale) } }, { side: THREE.DoubleSide }); mesh = new THREE.SkinnedMesh(geo, mat); mesh.frustumCulled = false; const bones = meta.rigs[m.name].map(b => { const x = new THREE.Bone(); x.name = b.name; x.userData.at = V(...b.at); return x; }); meta.rigs[m.name].forEach((b, i) => { bones[i].position.copy(bones[i].userData.at); if (b.parent >= 0) { bones[i].position.sub(bones[b.parent].userData.at); bones[b.parent].add(bones[i]); } }); mesh.add(bones[0]); this.scene.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones)); this.figures[m.name] = Object.fromEntries(bones.map(b => [b.name, b])); this.hideInProbe.push(mesh); continue; }
      if (m.kind === 'bake') {
        const mat = this.shader(S.surfaceVert, S.surfaceFrag, { ...this.sets[m.tex], ...own }, { side: THREE.DoubleSide });
        mesh = new THREE.Mesh(geo, mat); if (m.name === 'shell') this.shell = mesh;
      } else if (m.kind === 'floor') { mesh = new THREE.Mesh(geo, this.shader(S.surfaceVert, S.floorFrag, { ...this.sets.floor, show: zero, tWood: wood, tMirror: { value: this.mirror?.texture ?? null }, mirrorVP: this.mirrorVP, mirrorOn: { value: this.mirror ? 1 : 0 } }, { side: THREE.FrontSide })); this.hideInMirror.push(mesh); }
      else if (m.kind === 'rug') { mesh = new THREE.Mesh(geo, this.shader(S.surfaceVert, S.rugFrag, { ...this.sets.floor, show: zero, color: { value: new THREE.Color(...m.color) } })); this.hideInMirror.push(mesh); }
      else if (m.kind === 'plant') { mesh = new THREE.Mesh(geo, this.shader(S.plantVert, S.plantFrag, { map: leaves[m.name], leaf: { value: m.leaf ? 1 : 0 }, sway: { value: m.leaf ? 1 : 0 }, scale: { value: V(...m.scale) } }, { side: m.leaf ? THREE.DoubleSide : THREE.FrontSide })); this.hideInProbe.push(mesh); }
      else if (m.kind === 'glass') { mesh = new THREE.Mesh(geo, this.shader(S.surfaceVert, S.glassFrag, own, { transparent: true, depthWrite: false })); mesh.renderOrder = 4; }
      else { const glow = { led: [1, .80, .55], flame: [1, .52, .16], bolt: [.40, .20, 1.25] }[m.kind] ?? [1, 1, 1]; mesh = new THREE.Mesh(geo, this.shader(S.surfaceVert, S.glowFrag, { color: { value: new THREE.Color(...glow) }, power: { value: 1 } })); mesh.userData.glow = m.kind; (this.glows ??= []).push(mesh); if (m.name === 'flame' || m.name === 'bolt') this.halo(host, geo, glow, m.name === 'flame' ? .34 : .5); }
      if (m.spin) { mesh.position.set(...m.at); mesh.userData.spin = m.spin; (this.spins ??= []).push(mesh); mesh.userData.ep = m.ep; }
      host.add(mesh);
    }
    this.disc(); this.outside(); this.dust(); this.probe();
  }

  quad(m, host, own) {
    if (m.kind === 'sky') return;
    const q = m.quad.map(p => V(...p)), order = { logo: [1, 0, 3, 2], screen: [2, 3, 0, 1] }[m.kind] ?? [0, 1, 2, 3], c = order.map(i => q[i]);
    const n = c[1].clone().sub(c[0]).cross(c[3].clone().sub(c[0])).normalize(), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(c.flatMap(p => p.clone().addScaledVector(n, .002).toArray()), 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    const ink = m.kind === 'logo', u = { map: { value: null }, ready: { value: 0 }, normal: { value: n }, isInk: { value: ink ? 1 : 0 }, lit: { value: m.quad[0][2] > 0 ? 1.06 : 1.0 }, ...own }, mesh = new THREE.Mesh(geo, this.shader(S.quadVert, S.pictureFrag, u, { transparent: ink, depthWrite: !ink })); host.add(mesh);
    if (m.kind === 'screen') { this.screen = { canvas: Object.assign(document.createElement('canvas'), { width: 512, height: 324 }), u }; u.map.value = new THREE.CanvasTexture(this.screen.canvas); u.map.value.flipY = false; u.ready.value = 1; u.lit.value = .9; return; }
    const url = ink ? 'img/logo-dark.png' : m.kind === 'photo' ? 'img/sacha.jpg' : `img/poster-${String(m.pic).padStart(2, '0')}.webp`; if (m.kind === 'photo') { this.photo = mesh; }
    (this.later ??= []).push(() => texture(url, { aniso: 8 }).then(t => { u.map.value = t; u.ready.value = 1; }).catch(() => {}));
  }

  halo(host, geo, c, size) {                                            // the soft light around the flame and the lightning
    this.haloMap ??= (() => { const k = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), x = k.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(255,255,255,${(1 - i / 8) ** 2.6})`); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(k); })();
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloMap, color: new THREE.Color(...c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .5 })); geo.computeBoundingBox(); geo.boundingBox.getCenter(s.position); s.scale.setScalar(size); s.renderOrder = 5; host.add(s); (this.halos ??= []).push(s);
  }

  disc() {
    this.d = { dusk: { value: 0 }, host: { value: 0 }, guest: { value: 0 }, level: { value: 0 }, flash: { value: 0 } }; const m = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 96), this.shader(S.quadVert, S.discFrag, this.d, { transparent: true })); m.position.copy(DISC); this.scene.add(m); this.discMesh = m;
    // thirty-one small lights around it, one per conversation heard
    const n = this.items.size || 31, lamps = this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(.018, 16, 12), new THREE.MeshBasicMaterial({ toneMapped: false }), n), M = new THREE.Matrix4(); this.lampList = [...this.items.keys()].sort((a, b) => a - b);
    this.lampList.forEach((ep, i) => { const a = Math.PI / 2 - (i + .5) / n * Math.PI * 2, r = RADIUS + .175; lamps.setMatrixAt(i, M.makeTranslation(DISC.x + Math.cos(a) * r, DISC.y + Math.sin(a) * r, -4.965)); lamps.setColorAt(i, new THREE.Color(.8, .8, .82)); }); this.scene.add(lamps);
  }

  setHeard(heard) {
    const A = new THREE.Color(0x4f46e5), B = new THREE.Color(0xc026d3), C = new THREE.Color(0xea580c), c = new THREE.Color();
    this.lampList.forEach((ep, i) => { const k = i / (this.lampList.length - 1); if (heard.has(ep)) { k < .55 ? c.lerpColors(A, B, k / .55) : c.lerpColors(B, C, (k - .55) / .45); c.lerp(new THREE.Color(1, 1, 1), .18).multiplyScalar(1.25); } else this.light.dusk > .5 ? c.setRGB(.055, .045, .07) : c.setScalar(.66); this.lamps.setColorAt(i, c); }); this.lamps.instanceColor.needsUpdate = true; this.heardSet = heard;
  }

  outside() {
    const c = Object.assign(document.createElement('canvas'), { width: 2048, height: 512 }), x = c.getContext('2d'), W = 2048, H = 512, rnd = (s => () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0, (s >>> 0) / 4294967296))(7);
    const layer = (haze, base, f) => { x.fillStyle = `rgb(${haze * 255 | 0},0,0)`; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= W; i += 4) x.lineTo(i, H - base - f(i)); x.lineTo(W, H); x.fill(); };
    layer(.80, 96, i => 92 * Math.exp(-(((i - 1240) / 330) ** 2)) + 60 * Math.exp(-(((i - 780) / 300) ** 2)) + 5 * Math.sin(i / 37));             // Mount Royal
    x.fillStyle = 'rgb(180,0,0)'; x.fillRect(1236, H - 224, 3, 36); x.fillRect(1228, H - 214, 19, 3);                                                // and its cross
    for (const [haze, lo, hi, n, w] of [[.74, 50, 150, 130, 17], [.52, 34, 142, 120, 22], [.26, 10, 84, 110, 30]]) for (let i = 0; i < n; i++) {
      const X = rnd() * W, B = w * (.6 + rnd() * .9), T = 90 + lo + (hi - lo) * rnd() ** 2.2 * (1 - .35 * Math.abs(X / W - .45)); x.fillStyle = `rgb(${haze * 255 | 0},0,0)`; x.fillRect(X, H - T, B, T); if (rnd() < .25) x.fillRect(X + B * .3, H - T - 12, B * .4, 12);
      for (let a = X + 3; a < X + B - 3; a += 5) for (let b = H - T + 5; b < H - 80; b += 7) if (rnd() < .24) { x.fillStyle = `rgb(${haze * 255 | 0},${120 + rnd() * 135 | 0},0)`; x.fillRect(a, b, 2, 3); }
    }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; const m = new THREE.Mesh(new THREE.PlaneGeometry(110, 34), this.shader(S.quadVert, S.skyFrag, { map: { value: t }, dusk: this.d.dusk })); m.rotation.y = Math.PI / 2; m.position.set(-38, 7.5, 0); this.scene.add(m);
  }

  dust() {
    const n = this.tier.dust, p = new Float32Array(n * 3), s = new Float32Array(n); for (let i = 0; i < n; i++) { const k = Math.random(); p.set([-5.9 + k * 4.6, 2.3 - k * 1.3 + (Math.random() - .5) * 1.2, (Math.random() - .5) * 7 - k * 1.2], i * 3); s[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(s, 1)); this.dustU = { px: { value: 14 } }; const m = new THREE.Points(g, this.shader(S.dustVert, S.dustFrag, this.dustU, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.frustumCulled = false; this.scene.add(m); this.hideInProbe.push(m); this.dustMesh = m;
  }

  probe() {
    this.envRT = new THREE.WebGLCubeRenderTarget(this.tier.probe, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cube = new THREE.CubeCamera(.1, 60, this.envRT); this.cube.position.set(0, 1.6, .4); this.scene.add(this.cube); this.cube.updateMatrixWorld(true); this.envKey = '';
  }
  updateProbe(force) {                                                 // redraw the reflections only when the light has really changed
    const L = this.light, key = [L.day, L.eve, L.dusk, L.disc].map(x => Math.round(x * 12)).join() + (L.host > L.guest ? 'h' : 'g') + Math.round((L.host + L.guest) * 3); if (!force && (key === this.envKey || this.frame % 5)) return; this.envKey = key;
    for (const m of this.hideInProbe) m.visible = false; const e = this.g.envOn.value; this.g.envOn.value = 0; this.g.tEnv.value = null; const f = this.floorMesh ??= this.hideInMirror[0], on = f.material.uniforms.mirrorOn, was = on.value; on.value = 0; this.cube.update(this.renderer, this.scene); on.value = was; this.g.tEnv.value = this.envRT.texture; this.g.envOn.value = 1; for (const m of this.hideInProbe) m.visible = true;
  }

  place(eps) {                                                          // where each object lives, and its size when it floats
    this.home = new Map(); for (const e of eps) { const it = this.items.get(e.n); if (!it) continue; const at = V(...e.at); it.at = at; it.size = V(...e.size); it.view = V(...e.view); it.body.position.copy(at).negate(); it.group.position.copy(at); it.scale = BETWEEN / Math.max(...e.size); it.turn = Math.atan2(e.view[0], e.view[2]); }
    this.hands(eps.find(e => e.n === 4));
  }
  hands(e) {
    const it = this.items.get(4); if (!it) return; const mat = new THREE.MeshBasicMaterial({ color: 0x1d1d1f }), red = new THREE.MeshBasicMaterial({ color: 0xc026d3 }), pivot = new THREE.Group(); pivot.position.set(e.at[0] + e.size[0] / 2 - .012, e.at[1], e.at[2]); pivot.rotation.y = Math.PI / 2; it.body.add(pivot);
    const R = e.size[1] / 2; this.clock = [[R * .50, .013, mat], [R * .74, .009, mat], [R * .80, .003, red]].map(([l, w, m], i) => { const g = new THREE.BoxGeometry(w, l, .003); g.translate(0, l / 2 - R * .06, i * .004); const h = new THREE.Mesh(g, m); pivot.add(h); return h; });
  }

  dots(eps) {
    const base = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); const at = new Float32Array(eps.length * 3); this.dotState = new THREE.InstancedBufferAttribute(new Float32Array(eps.length * 4), 4);
    this.dotAt = eps.map((e, i) => { const p = V(...e.at).addScaledVector(V(...e.view), Math.min(Math.max(e.size[0], e.size[2]) / 2, .3) + .05); if ([6, 9, 14, 16, 22].includes(e.n)) p.y -= e.size[1] / 2 + .1; else if (e.size[1] < 1) p.y += e.size[1] / 2 + .07; else p.y += Math.min(e.size[1] * .1, .2); p.toArray(at, i * 3); return p; });
    g.setAttribute('at', new THREE.InstancedBufferAttribute(at, 3)); g.setAttribute('state', this.dotState); this.dotU = { px: { value: 15 }, view: { value: new THREE.Vector2(1, 1) } }; const m = new THREE.Mesh(g, this.shader(S.dotVert, S.dotFrag, this.dotU, { transparent: true, depthWrite: false })); m.frustumCulled = false; m.renderOrder = 9; this.scene.add(m); this.dotMesh = m; this.hideInProbe.push(m); this.hideInMirror.push(m);
  }

  resize(w, h) { this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.dustU && (this.dustU.px.value = h * .012 * this.renderer.getPixelRatio()); this.mirror?.setSize(Math.round(w * .5), Math.round(h * .5)); this.dotU?.view.value.set(w, h); }

  step(dt, now) {
    const L = this.light, W = this.want, g = this.g, k = 1.7; for (const n of ['day', 'eve', 'disc', 'dusk']) L[n] = ease(L[n], W[n], k, dt); for (const n of ['host', 'guest']) L[n] = ease(L[n], W[n], 6, dt); L.level = ease(L.level, W.level, 14, dt);
    g.gDay.value = L.day; g.gEve.value = L.eve; g.gDisc.value = L.disc + L.level * .05 * (L.host + L.guest); g.gHost.value = L.host * (.30 + L.level * .30); g.gGuest.value = L.guest * (.30 + L.level * .30); g.time.value = now;
    const talk = L.host + L.guest, c = g.cDisc.value; c.setRGB(.95, .80, 1); if (talk > .01) c.lerp(new THREE.Color(L.host / talk * .55 + L.guest / talk * 1.25, L.host / talk * .42 + L.guest / talk * .55, L.host / talk * 1.4 + L.guest / talk * .72), Math.min(talk, 1) * .8);
    Object.assign(this.d.dusk, { value: L.dusk }); this.d.host.value = L.host; this.d.guest.value = L.guest; this.d.level.value = L.level; this.d.flash.value = Math.max(0, this.d.flash.value - dt * .8);
    for (const it of this.items.values()) this.moveItem(it, dt, now);
    for (const m of this.spins ?? []) { const it = this.items.get(m.userData.ep), v = m.userData.ep === 3 ? -3.4 : .22; m.rotation[m.userData.spin] += dt * v * (this.still ? 0 : it.hover.value > .1 || it.k > .1 ? 1.6 : 1); }
    for (const m of this.glows ?? []) { const u = m.material.uniforms, f = this.still ? 1 : m.userData.glow === 'flame' ? .86 + .14 * Math.sin(now * 11) * Math.sin(now * 7.3 + 1) : m.userData.glow === 'bolt' ? (Math.sin(now * 23) * Math.sin(now * 3.1) > -.55 ? 1 : .25) : 1; u.power.value = m.userData.glow === 'led' ? .7 + L.eve * .5 : f * 1.25; }
    for (const h of this.halos ?? []) h.material.opacity = (.22 + .5 * L.dusk) * (this.still ? 1 : .9 + .1 * Math.sin(now * 9) * Math.sin(now * 5.3));
    if (this.clock && now - (this.tick ?? 0) > .2) { this.tick = now; const d = new Date(), s = d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60, h = d.getHours() % 12 + m / 60; [h / 12, m / 60, s / 60].forEach((f, i) => this.clock[i].rotation.z = -f * Math.PI * 2); }
    if (Math.abs(L.dusk - (this.lampDusk ?? -1)) > .3 && this.heardSet) { this.lampDusk = L.dusk; this.setHeard(this.heardSet); }
  }

  moveItem(it, dt, now) {                                               // k: 0 at home, 1 floating between the two chairs
    it.hover.value = ease(it.hover.value, it.wantHover, 9, dt); if (it.k === it.want && !it.k && it.hover.value < .002) { if (it.moved) { it.group.position.copy(it.at); it.group.rotation.set(0, 0, 0); it.group.scale.setScalar(1); it.show.value = 0; it.moved = false; } return; }
    it.moved = true; it.k = it.k < it.want ? Math.min(it.want, it.k + dt / 2.4) : Math.max(it.want, it.k - dt / 1.6); const k = it.k * it.k * (3 - 2 * it.k), p = it.group.position; p.lerpVectors(it.at, STAGE, k); p.y += Math.sin(k * Math.PI) * .5 + (this.still ? 0 : Math.sin(now * .9) * .018 * k) + it.hover.value * .012 * (1 - k);
    const s = THREE.MathUtils.lerp(1, it.scale, k); it.group.scale.setScalar(s); it.group.rotation.y = -it.turn * k + (this.still ? .3 : Math.sin(now * .32) * .55) * k; it.show.value = k;
  }

  drawScreen(bars, label) {
    const c = this.screen?.canvas; if (!c) return; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 512, 0); g.addColorStop(0, '#4f46e5'); g.addColorStop(.55, '#c026d3'); g.addColorStop(1, '#ea580c'); x.fillStyle = '#17171b'; x.fillRect(0, 0, 512, 324); x.fillStyle = g; for (let i = 0; i < 48; i++) { const h = 6 + (bars ? bars[i % bars.length] / 255 : .12 + .1 * Math.sin(i * .7)) * 180; x.fillRect(22 + i * 10, 170 - h / 2, 5, h); } x.fillStyle = '#f5f5f7'; x.font = '500 20px Inter, sans-serif'; x.fillText(label, 22, 300); this.screen.u.map.value.needsUpdate = true;
  }

  render() {
    this.frame = (this.frame ?? 0) + 1; const r = this.renderer, c = this.camera; r.info.reset(); c.updateProjectionMatrix(); c.projectionMatrix.elements[8] = this.shift.x; c.projectionMatrix.elements[9] = this.shift.y; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.updateMatrixWorld(true);
    this.updateProbe();
    if (this.mirror) {                                                  // the floor's reflection: the same room seen from below
      const m = this.mc ??= new THREE.PerspectiveCamera(), d = c.getWorldDirection(V(0, 0, 0)); m.position.set(c.position.x, -c.position.y, c.position.z); m.up.set(0, 1, 0); m.lookAt(m.position.x + d.x, m.position.y - d.y, m.position.z + d.z); m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrix.elements[9] = -this.shift.y; m.projectionMatrixInverse.copy(m.projectionMatrix).invert(); m.updateMatrixWorld(true); m.matrixWorldInverse.copy(m.matrixWorld).invert(); this.mirrorVP.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse);
      for (const o of this.hideInMirror) o.visible = false; r.setRenderTarget(this.mirror); r.clear(); r.render(this.scene, m); r.setRenderTarget(null); for (const o of this.hideInMirror) o.visible = true;
    }
    r.render(this.scene, c);
  }

  hang() { const l = this.later ?? []; this.later = []; return this.hung ??= Promise.all(l.map(f => f())); }          // posters and photograph, right after the room appears
  async sharpen() {                                                      // once inside: swap in the full-size light textures, one after another
    await this.hang(); if (!this.tier.sharp) return;
    for (const g of ['floor', 'shell', 'props', 'furn']) for (const [k, l] of [['tDay', 'day'], ['tEve', 'eve'], ['tVoice', 'voice']]) { try { const t = await texture(`room/${g}_${l}.webp`, { aniso: 8 }), old = this.sets[g][k].value; this.renderer.initTexture(t); this.sets[g][k].value = t; old.dispose(); await new Promise(r => setTimeout(r, 120)); } catch (e) { console.warn('kept the small texture', g, l, e.message); } }
  }
}
export { clamp, ease };
