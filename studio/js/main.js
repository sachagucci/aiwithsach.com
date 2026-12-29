// The visit: arrive, wander, pick something up, sit in on the conversation, get up again.
import { World, clamp, STAGE, DISC } from './world.js';
import { Player } from './player.js';
import { Talk } from './talk.js';
import { Progress } from './loader.js';
import * as THREE from 'three';

const $ = id => document.getElementById(id), V = (x, y, z) => new THREE.Vector3(x, y, z), B = document.body;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, mins = s => `${Math.round(s / 60)} minutes`;
const store = { get() { try { return JSON.parse(localStorage.getItem('studio-heard') || '[]'); } catch { return []; } }, set(v) { try { localStorage.setItem('studio-heard', JSON.stringify(v)); } catch {} } };
const page = e => `../episodes/${e.slug}/`;                              // the episode's own page on aiwithsach.com
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = () => innerWidth <= 760;
const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600, small = coarse && Math.min(screen.width, screen.height) < 800;
const tier = small ? { dpr: 1.6, mirror: false, sharp: false, probe: 96, dust: 70 } : { dpr: coarse ? 1.5 : 1.75, mirror: true, sharp: true, probe: 128, dust: 170 };

let world, player, talk, eps, by, themes, heard = new Set(store.get()), state = 'intro', current = null, evening = false, hovered = null, theme = null, view = 'seat', hintT = 0;

boot().catch(fail);

async function boot() {
  const [data, clips, scales, sizes] = await Promise.all(['episodes.json', 'clips.json', 'room/scales.json', 'room/sizes.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); })));
  eps = data.episodes; themes = data.themes; by = new Map(eps.map(e => [e.n, e])); heard = new Set([...heard].filter(n => by.has(n))); lists();
  if (!document.createElement('canvas').getContext('webgl2')) return flat('This browser can’t draw the 3D room, so here is everything in it as a list.');
  const bar = $('load'), label = $('enter').querySelector('span'), p = new Progress(k => { bar.style.width = k * 100 + '%'; label.textContent = k < .995 ? `Opening the studio ${Math.round(k * 100)}%` : 'Turning on the lights'; }); p.expect(sizes.first);
  B.classList.add('cold'); world = new World($('c'), tier); await world.load(p, scales); world.place(eps); world.dots(eps); world.setHeard(heard);
  player = new Player(world, $('c'), { tap, hover, stride, looked: () => tick('look'), footstep: () => { const q = player.pos; talk.footstep(Math.hypot(q.x, q.z + 1.7) < 2.75); tick('walk'); } }); player.setBlocks(eps); talk = new Talk(world, clips); wireTalk();
  size(); addEventListener('resize', size); world.drawScreen(null, 'AI with Sach'); light(true); world.render(); loop.last = performance.now(); requestAnimationFrame(loop);
  await new Promise(r => setTimeout(r, 120)); B.classList.remove('cold'); label.textContent = 'Step inside'; $('enter').disabled = false; world.hang();
  $('enter').onclick = enter; count(); addEventListener('hashchange', () => { if (state !== 'intro') route(); }); document.addEventListener('visibilitychange', () => { loop.last = performance.now(); if (document.hidden && talk.playing) { talk.pause(); paused(true); } }); window.studio = { world, player, talk, pick, sit, go: n => pick(by.get(n)), get state() { return state; } };
}

function size() {
  const w = innerWidth, h = innerHeight; world.resize(w, h); player.wide = w / h < .8 ? 66 : w / h < 1.2 ? 58 : 52; if (state === 'intro') { player.fov = player.wide; }
  if (state === 'focus' && current) player.fly(pose(current), 'focus', true); if (state === 'talk' && view !== 'walk') player.fly(seat(view), 'seat', true); talk && (talk.line = -1);
}

function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min((now - loop.last) / 1000, .06); loop.last = now; if (document.hidden) return; const calm = still(), t = now / 1000; world.still = calm;
  if (state === 'intro' && !calm) { player.pos.set(Math.sin(t * .11) * .35 - .1, 1.6, 4.1 + Math.cos(t * .13) * .12); }
  if (state === 'intro') { const c = world.camera; c.position.copy(player.pos); c.fov = player.fov; const wide = !narrow(); world.shift.set(wide ? -.36 : 0, wide ? 0 : -.34, 0); c.lookAt(0, 1.5, -3); } else player.step(dt, calm);
  talk.step(dt, t, calm); const W = world.want; if (state === 'talk') { W.host = talk.env.s; W.guest = talk.env.g; } else W.host = W.guest = 0; W.level = talk.level; player.drift = state === 'talk' && view === 'seat' ? (talk.env.s - talk.env.g) * (narrow() ? .36 : .06) : 0;
  world.step(dt, t); dots(dt); world.render(); if (state === 'talk') seekbar(); if (tier.sharp || !small) pace(dt); if (talk.playing && (loop.n = (loop.n ?? 0) + 1) % 4 === 0) world.drawScreen([...talk.bins.subarray(2, 50)], by.get(talk.ep)?.guest ?? '');
}
function pace(dt) { const p = pace; p.sum = (p.sum ?? 0) + dt; p.n = (p.n ?? 0) + 1; if (p.sum < 2.5) return; const ms = p.sum / p.n * 1000; p.sum = p.n = 0; if (document.visibilityState !== 'visible' || state === 'intro') return; const r = world.renderer, now = r.getPixelRatio(); if (ms > 26 && now > .8) { r.setPixelRatio(Math.max(.8, now * .82)); world.resize(innerWidth, innerHeight); } }

// ---------- light: day, evening, and the dimmed room of a conversation
function light(now) { const talkOn = state === 'talk', e = evening || talkOn; Object.assign(world.want, talkOn ? { day: 0, eve: .30, disc: .07, dusk: 1 } : evening ? { day: 0, eve: 1.2, disc: .16, dusk: .85 } : { day: 1, eve: 0, disc: .07, dusk: 0 }); if (now) Object.assign(world.light, world.want); B.classList.toggle('eve', e); }

// ---------- arriving
function enter() {
  talk.wake(); talk.chime(0); B.classList.remove('intro'); state = 'walk'; const c = world.camera; player.pos.copy(c.position); player.mode = 'still';
  player.fly({ pos: V(0, 1.6, 2.65), look: V(0, 1.42, -3), fov: player.wide, shift: [0, 0] }, 'walk', still()).then(() => { player.enabled = true; if (!route()) hint(coarse ? 'Drag to look around. Tap the floor to walk, tap an object to pick it up.' : 'Drag to look around. Click the floor or use WASD to walk. Click an object to pick it up.', 9); });
  world.sharpen(); $('c').focus({ preventScroll: true });
}
function route() { const m = /^#episode-(\d+)$/.exec(location.hash), e = m && by.get(+m[1]); if (e && e !== current) { pick(e); return true; } return !!e; }
function hash(e) { try { history.replaceState(null, '', e ? `#episode-${e.n}` : location.pathname + location.search); } catch {} }
function hint(text, s = 5) { const h = $('hint'); h.textContent = text; h.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove('on'), s * 1000); }
const did = new Set(); function tick(what) { did.add(what); if (did.has('look') && did.has('walk')) $('hint').classList.remove('on'); }

// ---------- finding things: by ray through each object's box, or the nearest dot for fingers
function find(x, y, touch) {
  const r = player.ray(x, y), box = new THREE.Box3(), hit = V(0, 0, 0); let best = null, bd = 1e9; for (const e of eps) { const it = world.items.get(e.n), s = it.size.clone().addScalar(.05); for (const k of ['x', 'y', 'z']) s[k] = Math.max(s[k], .14); box.setFromCenterAndSize(it.at, s); if (r.intersectBox(box, hit)) { const d = hit.distanceTo(r.origin); if (d < bd) { bd = d; best = e; } } }
  let nd = touch ? 34 : 20; world.dotAt.forEach((p, i) => { if (world.dotState.array[i * 4] < .3) return; const q = p.clone().project(world.camera); if (q.z > 1) return; const d = Math.hypot((q.x + 1) / 2 * world.w - x, (1 - q.y) / 2 * world.h - y); if (d < nd) { nd = d; best = eps[i]; } }); return best;
}
const people = [{ x: -1.23, who: 'host' }, { x: 1.33, who: 'guest' }], inBox = (r, c, s) => r.intersectBox(new THREE.Box3().setFromCenterAndSize(c, s), V(0, 0, 0));
function thing(x, y) { const r = player.ray(x, y); if (inBox(r, V(0, .22, -.62), V(.8, .5, .8))) return 'pouf'; if (world.photo && r.origin.z < 4.9 && inBox(r, V(-4.55, 1.95, 4.98), V(.62, 1.2, .12))) return 'photo'; for (const p of people) if (inBox(r, V(p.x, .85, -2.78), V(.95, 1.3, .95))) return p.who; if (inBox(r, DISC, V(2.8, 2.8, .1))) return 'disc'; return null; }

function hover(x, y) {
  if (x == null || state !== 'walk' || player.mode !== 'walk') { over(null); return; } const e = find(x, y), t = e ? null : thing(x, y); $('c').classList.toggle('point', !!(e || (t && t !== 'disc'))); over(e, x, y, t);
  const f = !e && !t && player.floorAt(x, y), m = world.g.marker.value; if (f) m.set(f.x, f.z, 1, 1); else m.w = 0;
}
const NAMES = { pouf: ['Your seat', 'Sit down for a moment'], photo: ['Sacha', 'The host. About the podcast'], host: ['Sach', 'Your host'], guest: ['Your guest', 'Pick an object to decide who it is'] };
function over(e, x, y, t) {
  if (e !== hovered) { if (hovered) world.items.get(hovered.n).wantHover = 0; hovered = e; if (e) world.items.get(e.n).wantHover = 1; }
  const tip = $('tip'), text = e ? [e.object, e.guest] : t && NAMES[t]; if (!text) { tip.classList.remove('on'); return; } tip.children[0].textContent = text[0]; tip.children[1].textContent = text[1]; tip.classList.add('on'); const w = tip.offsetWidth; tip.style.transform = `translate(${clamp(x - w / 2, 10, innerWidth - w - 10)}px,${Math.max(10, y - tip.offsetHeight - 24)}px)`;
}
function dots(dt) { const a = world.dotState.array; eps.forEach((e, i) => { const on = state === 'walk' && player.mode !== 'still' ? (theme && e.theme !== theme ? .0 : 1) : 0; const far = world.camera.position.distanceTo(world.dotAt[i]), want = on * clamp(1.25 - far / 16, .35, 1); a[i * 4] += (want - a[i * 4]) * Math.min(1, dt * 5); a[i * 4 + 1] += ((hovered === e ? 1 : 0) - a[i * 4 + 1]) * Math.min(1, dt * 10); a[i * 4 + 2] = heard.has(e.n) ? 1 : 0; }); world.dotState.needsUpdate = true; world.dotU.px.value = narrow() ? 13 : 15; }

function tap(x, y, touch) {
  if (state === 'focus') { const f = find(x, y); if (!f) back(); else if (f !== current) pick(f); return; } if (state === 'talk') { if (view === 'walk') { const p = player.floorAt(x, y); if (p) player.walkTo(p); } return; } if (state !== 'walk') return;
  const e = find(x, y, touch); if (e) return pick(e); const t = thing(x, y); if (t === 'photo') return open('about'); if (t === 'pouf') { tick('walk'); player.fly(seat('seat'), 'walk', still()); return hint('Good spot. Now pick an object to hear someone.'); } if (t === 'host' || t === 'guest') return hint(t === 'host' ? 'Sach is ready. Pick any object to start a conversation.' : 'Pick any object, and that guest sits here.'); if (t === 'disc') { world.d.flash.value = 1; talk.chime(3); return; }
  const p = player.floorAt(x, y); if (p) { const g = player.walkTo(p); world.g.marker.value.set(g.x, g.z, 1, touch ? 1 : 0); if (touch) setTimeout(() => { world.g.marker.value.w = 0; }, 500); }
}
function stride(k) { if (state === 'walk') return player.mode === 'walk'; if (state === 'talk' && k !== 'tl' && k !== 'tr') { if (view !== 'walk') sitAt('walk'); return true; } return state === 'talk' && view === 'walk'; }

// ---------- one object, up close
function pose(e) {
  const at = V(...e.at), v = V(...e.view).normalize(), f = 38, tan = Math.tan(f * Math.PI / 360), wide = !narrow(), aw = wide ? Math.max(.3, 1 - 500 / innerWidth) : .86, ah = wide ? .72 : .33, side = Math.abs(v.x) > .5 ? e.size[2] : e.size[0], d = clamp(Math.max(e.size[1] / (2 * tan * ah), Math.max(side, .16) / (2 * tan * ah * .5 + 2 * tan * world.w / world.h * aw * .5)) * 1.12, .62, 5.2);
  if (v.y < .05 && e.size[1] < .5) v.y = .22; const pos = at.clone().addScaledVector(v.normalize(), d + Math.min(Math.abs(v.x) > .5 ? e.size[0] : e.size[2], .5) / 2); pos.x = clamp(pos.x, -5.6, 5.7); pos.z = clamp(pos.z, -4.7, 4.75); pos.y = clamp(pos.y, .35, 2.6);
  const cardH = narrow() ? Math.min(.62, ($('card').offsetHeight || innerHeight * .55) / innerHeight) : 0; return { pos, look: at, fov: f, shift: wide ? [Math.min(.5, 460 / innerWidth), 0] : [0, -cardH] };
}
function pick(e) {
  if (state === 'intro') return; if (state === 'talk') endTalk(); over(null); world.g.marker.value.w = 0; current = e; state = 'focus'; B.dataset.state = state; light(); for (const it of world.items.values()) { it.want = 0; it.wantHover = 0; } world.items.get(e.n).wantHover = .55; talk.wake(); talk.chime(eps.indexOf(e)); talk.load(e.n).catch(() => {}); hash(e); $('hint').classList.remove('on');
  card(e); player.fly(pose(e), 'focus', still());
}
function card(e, after) {
  const c = $('cardin'), go = el('button', { className: 'go', onclick: () => sit(e) }, after ? 'Hear it again' : `Sit in for ${Math.round(e.len)} seconds`), i = eps.indexOf(e), left = eps.length - heard.size;
  if (after) c.replaceChildren(el('h2', { textContent: left ? 'That was a small part of it.' : 'All thirty-one lights are on.' }), el('p', { className: 'why', textContent: left ? `The full conversation with ${e.guest} is ${mins(e.full)} long.` : `You’ve sat in on every conversation in the room. The full one with ${e.guest} is ${mins(e.full)} long.` }, ' ', el('a', { href: page(e), target: '_blank', rel: 'noopener', textContent: 'Summary and quotes' })), el('p', { className: 'meta', textContent: left ? `${heard.size} of ${eps.length} lights around the circle are on.` : 'Thank you for listening this long.' }), el('div', { className: 'row' }, el('a', { className: 'go', href: e.yt, target: '_blank', rel: 'noopener', textContent: 'Keep listening on YouTube' })), el('div', { className: 'step' }, el('button', { className: 'quiet', onclick: () => sit(e), textContent: 'Hear it again' }), el('button', { className: 'quiet', onclick: surprise, textContent: 'Another object' }), el('button', { className: 'quiet', onclick: back, textContent: 'Walk around' })));
  else c.replaceChildren(...[el('h2', { textContent: e.object }), el('p', { className: 'why', textContent: e.why }), el('div', { className: 'by' }, el('b', { textContent: e.guest }), el('span', { textContent: e.role })), e.same ? null : el('p', { className: 'hook', lang: 'en', textContent: e.hook }), el('p', { className: 'meta', textContent: `${themes[e.theme]}, ${e.date}${e.lang === 'fr' ? '. In French, with English translation' : ''}` }), el('div', { className: 'row' }, go), el('div', { className: 'step' }, el('a', { className: 'quiet', href: page(e), target: '_blank', rel: 'noopener', textContent: 'Full episode' }), el('button', { className: 'quiet', onclick: () => pick(eps[(i + eps.length - 1) % eps.length]), textContent: 'Previous' }), el('button', { className: 'quiet', onclick: () => pick(eps[(i + 1) % eps.length]), textContent: 'Next' }))].filter(Boolean));
  const w = $('card'); w.hidden = false; w.scrollTop = 0; w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; $('back').setAttribute('aria-label', after ? 'Close' : 'Put it back');
}
function back() { if (state === 'talk') endTalk(); $('card').hidden = true; state = 'walk'; B.dataset.state = state; current = null; for (const it of world.items.values()) { it.want = 0; it.wantHover = 0; } hash(null); light(); player.stand(still()); $('c').focus({ preventScroll: true }); }
function surprise() { const pool = eps.filter(e => e !== current && !heard.has(e.n)), from = pool.length ? pool : eps.filter(e => e !== current); pick(from[Math.floor(Math.random() * from.length)]); }

// ---------- the conversation
function seat(v) {
  const n = world.w / world.h < .8; if (v === 'host') return { pos: V(-.86, 1.38, -2.42), look: V(1.33, 1.16, -2.84), fov: n ? 62 : 46, shift: [0, 0] }; if (v === 'guest') return { pos: V(.94, 1.36, -2.42), look: V(-1.24, 1.18, -2.78), fov: n ? 62 : 46, shift: [0, 0] };
  return n ? { pos: V(0, 1.38, .35), look: V(0, 1.12, -3.2), fov: 62, shift: [0, -.1] } : { pos: V(0, 1.34, -.12), look: V(0, 1.27, -3.6), fov: clamp(46 * 1.6 / (world.w / world.h), 40, 60), shift: [0, -.10] };
}
async function sit(e) {
  current = e; $('card').hidden = true; talk.wake(); state = 'talk'; B.dataset.state = state; view = 'seat'; views(); for (const it of world.items.values()) it.want = 0; const it = world.items.get(e.n); it.wantHover = 0; it.want = 1; light(); world.d.flash.value = .9; hash(e); $('cap').textContent = ''; $('tr').textContent = ''; $('who').className = 's'; $('who').children[1].textContent = 'Sach'; $('who').children[2].textContent = `and ${e.guest}`; $('cap').lang = e.lang; $('talk').hidden = false; paused(false);
  const f = player.fly(seat('seat'), 'seat', still()); let ok; try { ok = await talk.open(e.n); } catch (err) { console.warn(err); hint('The recording didn’t load. Check your connection and try again.'); back(); return; } if (!ok) return; await Promise.race([f, new Promise(r => setTimeout(r, 2300))]); if (state === 'talk' && current === e && talk.ep === e.n) talk.play(0);
}
function endTalk() { talk.stop(); $('talk').hidden = true; for (const it of world.items.values()) it.want = 0; }
function views() { for (const b of $('views').children) b.setAttribute('aria-pressed', b.dataset.v === view); }
function sitAt(v) { view = v; views(); if (v === 'walk') { player.stand(still()); hint(coarse ? 'Tap the floor to walk. The voices stay where they are.' : 'Walk with WASD. The voices stay where they are.', 4); } else player.fly(seat(v), 'seat', still()); }
function paused(p) { $('pp').classList.toggle('paused', p); $('pp').setAttribute('aria-label', p ? 'Play' : 'Pause'); }
function toggle() { if (state !== 'talk' || !talk.buffer) return; if (talk.playing) talk.pause(); else talk.play(); paused(!talk.playing); }
function seekbar() { const d = talk.buffer?.duration || current?.len || 1, s = $('seek'), k = talk.time / d; if (document.activeElement !== s || !seekbar.drag) s.value = k * 1000; s.style.setProperty('--p', k * 100 + '%'); const c = mmss(Math.max(0, d - talk.time)); if ($('clock').textContent !== c) { $('clock').textContent = c; s.setAttribute('aria-valuetext', `${mmss(talk.time)} of ${mmss(d)}`); } }
function wireTalk() {
  talk.online = l => { const e = by.get(talk.ep); if (!e) return; const s = l.who === 's'; $('who').className = l.who; $('who').children[1].textContent = s ? 'Sach' : e.guest; $('who').children[2].textContent = s ? 'Host' : e.role; $('cap').replaceChildren(el('span', {}, ...l.words.flatMap(w => [el('s', { textContent: w[0] }), ' ']))); if (e.en) { let k = e.cuts.findIndex(c => l.from < c); $('tr').textContent = e.en[k < 0 ? e.en.length - 1 : k]; } else $('tr').textContent = ''; };
  talk.onword = n => { [...$('cap').querySelectorAll('s')].forEach((s, i) => s.classList.toggle('on', i < n)); };
  talk.onend = n => { if (state !== 'talk') return; const e = by.get(n), more = !heard.has(n); heard.add(n); store.set([...heard]); world.setHeard(heard); world.d.flash.value = 1.2; if (more) talk.chime(heard.size); count(); lists.mark?.(); $('talk').hidden = true; state = 'after'; B.dataset.state = state; card(e, true); player.fly({ ...seat('seat'), shift: narrow() ? [0, -.5] : [Math.min(.4, 380 / innerWidth), -.05] }, 'seat', still()); };
}

// ---------- header, lists, dialogs
function count() { const b = $('count'), n = heard.size; b.querySelector('span').innerHTML = `${n}<span class="w"> of ${eps.length} heard</span>`; b.querySelector('.p').style.strokeDasharray = `${n / eps.length * 31} 31`; b.setAttribute('aria-label', `${n} of ${eps.length} conversations heard. Open the list`); }
function open(id) { const d = $(id); if (!d.open) d.showModal(); }
function lists() {
  const T = $('themes'), O = $('eps'); const draw = () => { T.replaceChildren(...[[null, 'All'], ...Object.entries(themes)].map(([k, t]) => { const b = el('button', { textContent: t, onclick: () => { theme = k; draw(); } }); b.setAttribute('aria-pressed', theme === k); return b; })); O.replaceChildren(...eps.filter(e => !theme || e.theme === theme).map(e => el('li', {}, el('button', { className: heard.has(e.n) ? 'h' : '', onclick: () => { $('list').close(); pick(e); } }, el('b', { textContent: e.object }), el('i', { title: heard.has(e.n) ? 'Heard' : '' }), el('span', { textContent: `${e.guest}, ${e.role}` }), el('span', { textContent: e.hook }))))); }; draw(); lists.mark = draw;
}
for (const d of document.querySelectorAll('dialog')) { d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); }); }
$('all').onclick = $('count').onclick = () => open('list'); $('info').onclick = () => open('about'); $('back').onclick = back; $('leave').onclick = back; $('pp').onclick = toggle; for (const b of $('views').children) b.onclick = () => sitAt(b.dataset.v);
$('dusk').onclick = () => { evening = !evening; $('dusk').setAttribute('aria-pressed', evening); light(); talk?.chime(evening ? 0 : 3); }; $('snd').onclick = () => { const m = !talk.muted; talk.mute(m); $('snd').setAttribute('aria-pressed', m); };
$('seek').oninput = e => { seekbar.drag = true; if (!talk.buffer) return; const t = e.target.value / 1000 * talk.buffer.duration; if (talk.playing) talk.play(t); else talk.at = t; }; $('seek').onchange = () => { seekbar.drag = false; }; $('reset').onclick = () => { heard.clear(); store.set([]); world?.setHeard(heard); count(); lists.mark(); $('about').close(); };
addEventListener('keydown', e => { if (e.target.closest?.('dialog') || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey) return; if (e.key === 'Escape' && (state === 'focus' || state === 'talk' || state === 'after')) back(); else if (state === 'talk' && e.code === 'Space' && !/BUTTON|INPUT/.test(e.target.tagName)) { e.preventDefault(); toggle(); } else if (e.key === 'm' && talk) $('snd').click(); else if (state === 'focus' && e.key === 'ArrowRight') pick(eps[(eps.indexOf(current) + 1) % eps.length]); else if (state === 'focus' && e.key === 'ArrowLeft') pick(eps[(eps.indexOf(current) + eps.length - 1) % eps.length]); });

// ---------- no 3D: the same thirty-one conversations as a plain page
function flat(why) { const f = $('flat'); B.classList.remove('intro', 'cold'); document.querySelectorAll('#bar,#intro,#c,#veil').forEach(x => { x.hidden = true; }); f.hidden = false; f.replaceChildren(el('h1', { textContent: 'The Honest Studio' }), el('p', { textContent: why }), ...eps.map(e => { const a = el('audio', { controls: true, preload: 'none', src: `audio/${String(e.n).padStart(2, '0')}.mp3` }); return el('article', {}, el('h2', { textContent: e.object }), el('p', { textContent: `${e.guest}, ${e.role}` }), el('p', { textContent: e.hook }), a, el('p', {}, el('a', { href: page(e), textContent: 'Full episode' }))); })); }
function fail(err) { console.error(err); if (eps) flat('The 3D room didn’t load this time, so here is everything in it as a list. Reloading may bring the room back.'); else { const s = $('enter').querySelector('span'); s.textContent = 'The studio didn’t load. Reload the page to try again.'; } }
