// Reads room.json + geometry.json (see build/export.py) and the baked light textures.
import * as THREE from 'three';

export class Progress {                                                // bytes received over bytes expected
  constructor(on) { this.on = on; this.got = 0; this.all = 1; }
  expect(n) { this.all = n; }
  add(n) { this.got += n; this.on(Math.min(this.got / this.all, 1)); }
}

export async function bytes(url, progress) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  if (!r.body || !progress) { const b = new Uint8Array(await r.arrayBuffer()); progress?.add(b.length); return b; }
  const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; progress.add(value.length); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

async function decode(file) {                                          // base64 -> gzip -> bytes
  const parts = JSON.parse(new TextDecoder().decode(file)).data.map(t => { const b = atob(t), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; });
  return new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

function unpack(raw, [at, n, c], signed) {                             // byte planes -> zigzag -> running sum
  const N = n * c, lo = raw.subarray(at, at + N), hi = raw.subarray(at + N, at + 2 * N), out = signed ? new Int16Array(N) : new Uint16Array(N);
  for (let k = 0; k < c; k++) { let v = 0; for (let i = 0, s = k * n; i < n; i++, s++) { const z = lo[s] | (hi[s] << 8); v = (v + ((z >>> 1) ^ -(z & 1))) & 65535; out[i * c + k] = v; } }
  return out;
}
function unpackIndex(raw, [at, n], verts) {
  const out = verts > 65535 ? new Uint32Array(n) : new Uint16Array(n); let v = 0;
  for (let i = 0; i < n; i++) { const z = raw[at + i] | (raw[at + n + i] << 8) | (raw[at + 2 * n + i] << 16); v += (z >>> 1) ^ -(z & 1); out[i] = v; }
  return out;
}

export function geometry(raw, m) {
  const g = new THREE.BufferGeometry(), A = m.a, n = A.pos[1], q = unpack(raw, A.pos), P = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) P[i] = m.lo[i % 3] + q[i] / 65535 * m.ex[i % 3];
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const N = unpack(raw, A.nor, true); for (let i = 0; i < N.length; i++) N[i] = Math.max(-32767, Math.min(32767, N[i] * 64)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
  const uv = (key, r) => { const u = unpack(raw, A[key]), f = new Float32Array(n * 2); for (let i = 0; i < n; i++) { f[2 * i] = r[0] + u[2 * i] / 65535 * r[2]; f[2 * i + 1] = 1 - (r[1] + u[2 * i + 1] / 65535 * r[3]); } return new THREE.BufferAttribute(f, 2); };
  if (A.uv) g.setAttribute('uv', uv('uv', m.uvr));
  if (A.uv2) g.setAttribute('uv2', uv('uv2', m.tile));
  const u8 = k => Uint8Array.from(unpack(raw, A[k]));
  if (A.spec) g.setAttribute('spec', new THREE.BufferAttribute(u8('spec'), 4, true));
  if (A.alb) g.setAttribute('alb', new THREE.BufferAttribute(u8('alb'), 3, true));
  if (A.bi) { g.setAttribute('skinIndex', new THREE.BufferAttribute(u8('bi'), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(u8('bw'), 4, true)); }
  if (A.lit) { const b = new THREE.InterleavedBuffer(u8('lit'), 9); ['litDay', 'litEve', 'litVoice'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 3, i * 3, true))); }
  g.setIndex(new THREE.BufferAttribute(unpackIndex(raw, m.idx, n), 1)); return g;
}

export async function loadRoom(progress) {
  const [meta, file] = await Promise.all([fetch('room/room.json').then(r => r.json()), bytes('room/geometry.json', progress)]);
  const raw = await decode(file); if (raw.length !== meta.bytes) throw new Error('geometry.json does not match room.json'); return { meta, raw };
}

const PLAIN = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
export async function texture(url, { progress, repeat, aniso = 4 } = {}) {
  const blob = new Blob([await bytes(url, progress)], { type: url.endsWith('png') ? 'image/png' : url.endsWith('jpg') ? 'image/jpeg' : 'image/webp' });
  const bmp = await createImageBitmap(blob, PLAIN).catch(() => createImageBitmap(blob));
  const t = new THREE.Texture(bmp); t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
