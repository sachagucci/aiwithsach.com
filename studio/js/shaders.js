// All the GLSL in one place. Every surface shows light that was path-traced beforehand, one texture per light,
// and the page decides how strong each light is: day, evening, the aurora disc, Sach's key light, the guest's key light.

const LIGHT = /* glsl */`
uniform sampler2D tDay, tEve, tVoice; uniform float sDay, sEve; uniform vec3 sVoice;
uniform float gDay, gEve, gDisc, gHost, gGuest; uniform vec3 cDisc, cHost, cGuest; uniform float show, voice;
const vec3 WB = vec3(.955, 1., 1.115);                       // daylight balanced towards the brand's neutral white
vec3 baked(vec2 uv) {
  vec3 d = texture2D(tDay, uv).rgb, e = texture2D(tEve, uv).rgb, v = texture2D(tVoice, uv).rgb; v *= v * sVoice;
  return d * d * sDay * WB * mix(gDay, .44, show) + e * e * sEve * gEve + (v.r * gHost * cHost + v.g * gGuest * cGuest) * voice + v.b * gDisc * cDisc;
}`;

const ENV = /* glsl */`
uniform samplerCube tEnv; uniform float envOn;
const vec3 ROOM_LO = vec3(-6., 0., -5.), ROOM_HI = vec3(6., 3.9, 5.), PROBE = vec3(0., 1.6, .4);
vec3 reflectRoom(vec3 p, vec3 r, float rough) {                 // the reflection probe, corrected for where the surface is in the room
  vec3 a = (ROOM_HI - p) / r, b = (ROOM_LO - p) / r, m = max(a, b); float t = max(min(min(m.x, m.y), m.z), 0.);
  return textureLod(tEnv, p + r * t - PROBE, sqrt(rough) * 6.5).rgb * envOn;
}
vec3 fresnel(vec3 f0, float nv, float rough) { return f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.); }`;

const END = /* glsl */`
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 220.;`;

export const surfaceVert = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
attribute vec2 uv2; attribute vec4 spec; varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP;
void main() {
  vUv = uv; vTile = uv2; vSpec = spec;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vN = normalize(mat3(modelMatrix) * objectNormal); vec4 w = modelMatrix * vec4(transformed, 1.); vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const surfaceFrag = /* glsl */`
varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP; uniform float hover, time;
${LIGHT}${ENV}
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP); if (dot(n, v) < 0.) n = -n; float nv = dot(n, v); vec3 f0 = vSpec.rgb * vSpec.rgb; float rough = vSpec.a;
  vec3 c = baked(vUv), f = fresnel(f0, nv, rough);
  c += reflectRoom(vP, reflect(-v, n), rough) * f * (1. + show * .6);
  float rim = pow(1. - nv, 2.4), k = .5 + .5 * sin(vP.y * 5. + time * 1.4);
  c += mix(vec3(.31, .27, .9), vec3(.92, .35, .05), k) * rim * (hover * .55 + show * .5);
  gl_FragColor = vec4(c, 1.);
  ${END}
}`;

// The two sculptures: light stored on their surface points, no texture at all
export const figureVert = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
attribute vec4 spec; attribute vec3 alb, litDay, litEve, litVoice; uniform vec3 scale, cDisc, cHost, cGuest; uniform float gDay, gEve, gDisc, gHost, gGuest; varying vec4 vSpec; varying vec3 vL, vN, vP, vO;
void main() {
  vSpec = spec; vO = position; vec3 v = litVoice * litVoice * scale.z;
  vL = alb * alb * (litDay * litDay * scale.x * gDay * vec3(.955, 1., 1.115) + litEve * litEve * scale.y * gEve + (v.x * gHost * cHost + v.y * gGuest * cGuest) * 1.75 + v.z * gDisc * cDisc);
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vN = normalize(mat3(modelMatrix) * objectNormal); vec4 w = modelMatrix * vec4(transformed, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const figureFrag = /* glsl */`
varying vec4 vSpec; varying vec3 vL, vN, vP, vO; ${ENV}
float h(vec3 p) { return fract(sin(dot(p, vec3(41.3, 289.1, 97.7))) * 43758.5453); }
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP); if (dot(n, v) < 0.) n = -n; float nv = dot(n, v), rough = vSpec.a, near = clamp(1.5 - length(cameraPosition - vP) * .32, 0., 1.);
  float cloth = step(.8, rough) * near; vec3 c = vL * (1. + cloth * .5 * (h(floor(vO * 420.)) * .5 + h(floor(vO * 190.)) * .5 - .5)); vec3 f0 = vSpec.rgb * vSpec.rgb;
  c += reflectRoom(vP, reflect(-v, n), rough) * fresnel(f0, nv, rough) * mix(1., .35, step(.8, rough)); gl_FragColor = vec4(c, 1.);
  ${END}
}`;

export const floorFrag = /* glsl */`
varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP; uniform float time; uniform sampler2D tWood, tMirror; uniform mat4 mirrorVP; uniform float mirrorOn; uniform vec4 marker;
${LIGHT}${ENV}
void main() {
  vec3 wood = texture2D(tWood, vTile).rgb; wood *= wood; vec3 v = normalize(cameraPosition - vP), n = vec3(0., 1., 0.); float nv = max(v.y, .02), grain = dot(wood, vec3(.33));
  vec3 c = wood * baked(vUv), f = fresnel(vec3(.042), nv, .3), r;
  if (mirrorOn > .5) {
    vec4 q = mirrorVP * vec4(vP, 1.); vec2 s = q.xy / q.w * .5 + .5; s += (vec2(dFdx(grain), dFdy(grain))) * .05;
    r = textureLod(tMirror, s, 1.2).rgb * .30 + textureLod(tMirror, s, 2.6).rgb * .42 + textureLod(tMirror, s, 4.).rgb * .28;
  } else r = reflectRoom(vP, reflect(-v, n), .16);
  c += r * f * (.65 + grain * 1.6);
  float d = length(vP.xz - marker.xy), ring = smoothstep(.022, .0, abs(d - .17 * marker.z)) + .22 * smoothstep(.17 * marker.z, 0., d);
  c = mix(c, vec3(1.15), ring * marker.w * .8);
  gl_FragColor = vec4(c, 1.);
  ${END}
}`;

export const rugFrag = /* glsl */`
varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP; uniform vec3 color; uniform vec4 marker;
${LIGHT}
float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec2 p = vP.xz * 260.; float a = h(floor(p)), b = h(floor(p * .5)), near = clamp(1.6 - length(cameraPosition - vP) * .28, 0., 1.);
  vec3 c = color * baked(vUv) * (1. + (a * .5 + b * .5 - .5) * .26 * near);
  float d = length(vP.xz - marker.xy); c = mix(c, vec3(1.15), (smoothstep(.022, .0, abs(d - .17 * marker.z)) + .22 * smoothstep(.17 * marker.z, 0., d)) * marker.w * .8);
  gl_FragColor = vec4(c, 1.);
  ${END}
}`;

export const plantVert = /* glsl */`
attribute vec3 litDay, litEve, litVoice; varying vec2 vUv; varying vec3 vL, vN, vP; uniform float gDay, gEve, gDisc, gHost, gGuest, time; uniform vec3 cDisc, cHost, cGuest, scale; uniform float sway;
void main() {
  vUv = uv; vec3 v = litVoice * litVoice * scale.z;
  vL = litDay * litDay * scale.x * gDay * vec3(.955, 1., 1.115) + litEve * litEve * scale.y * gEve + v.x * gHost * cHost + v.y * gGuest * cGuest + v.z * gDisc * cDisc;
  vec4 w = modelMatrix * vec4(position, 1.); float k = sway * max(w.y - .5, 0.); w.x += sin(time * .7 + w.z * 3. + w.y * 2.) * .006 * k; w.z += cos(time * .55 + w.x * 3.) * .006 * k;
  vN = normalize(mat3(modelMatrix) * normal); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const plantFrag = /* glsl */`
uniform sampler2D map; varying vec2 vUv; varying vec3 vL, vN, vP; uniform float leaf; ${ENV}
void main() {
  vec4 t = texture2D(map, vUv); if (leaf > .5 && t.a < .45) discard; vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (!gl_FrontFacing) n = -n;
  vec3 c = t.rgb * t.rgb * vL + reflectRoom(vP, reflect(-v, n), .5) * fresnel(vec3(.04), max(dot(n, v), 0.), .5) * .6;
  gl_FragColor = vec4(c, 1.);
  ${END}
}`;

export const glassFrag = /* glsl */`
varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP; uniform float show; ${ENV}
void main() {
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (dot(n, v) < 0.) n = -n; float nv = max(dot(n, v), 0.), f = .05 + .95 * pow(1. - nv, 4.);
  vec3 r = reflectRoom(vP, reflect(-v, n), .02); gl_FragColor = vec4(r, clamp(f * .85, .03, .9));
  ${END}
}`;

export const glowFrag = /* glsl */`
varying vec2 vUv, vTile; varying vec4 vSpec; varying vec3 vN, vP; uniform vec3 color; uniform float power;
void main() { gl_FragColor = vec4(color * power, 1.);
  ${END}
}`;

export const quadVert = /* glsl */`varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

// A printed picture behind glass: poster, photograph, wordmark
export const pictureFrag = /* glsl */`
uniform sampler2D map; uniform float ready, gDay, gEve, gDisc, show, hover, isInk, lit; uniform vec3 cDisc, normal; varying vec2 vUv; varying vec3 vP; ${ENV}
void main() {
  vec4 t = texture2D(map, vUv); if (isInk > .5 && t.a < .02) discard; vec3 L = vec3(1., .985, .97) * lit * mix(gDay, .8, show) + vec3(1., .86, .7) * .55 * gEve + cDisc * .10 * gDisc;
  vec3 c = mix(vec3(.9), pow(t.rgb, vec3(2.2)), ready) * L; vec3 v = normalize(cameraPosition - vP); float nv = abs(dot(normal, v));
  if (isInk < .5) c += reflectRoom(vP, reflect(-v, normal), .05) * (.03 + .9 * pow(1. - nv, 5.)) * .8;
  gl_FragColor = vec4(c * (1. + hover * .12), isInk > .5 ? t.a * ready : 1.);
  ${END}
}`;

// The aurora disc. It is quiet and pastel by day; when someone speaks, colour gathers on their side.
export const discFrag = /* glsl */`
varying vec2 vUv; varying vec3 vP; uniform float time, dusk, host, guest, level, flash;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s; }
void main() {
  vec2 p = vUv * 2. - 1.; float r = length(p); if (r > 1.) discard; float t = time * .09;
  vec2 w = vec2(fbm(p * 1.1 + vec2(t, -t * .7)), fbm(p * 1.1 + vec2(4.2 - t * .6, t))); float f = fbm(p * vec2(.9, 1.5) + w * 1.9 + vec2(0., t * 1.3)), g = fbm(p * 1.4 - w * 1.3 + 9.);
  float talk = host + guest, lean = (guest - host) * .55; float k = clamp(.5 + p.x * .52 + (f - .5) * 1.25 + lean * .25, 0., 1.);
  vec3 ind = vec3(.078, .061, .78), mag = vec3(.527, .019, .68), ora = vec3(.823, .102, .004);
  vec3 vivid = k < .55 ? mix(ind, mag, smoothstep(0., .55, k)) : mix(mag, ora, smoothstep(.55, 1., k));
  vec3 lav = vec3(.584, .651, 1.), ros = vec3(.92, .63, .80), pea = vec3(.965, .76, .46), pastel = k < .5 ? mix(lav, ros, k * 2.) : mix(ros, pea, k * 2. - 1.);
  float veil = smoothstep(.25, .85, f + g * .35), side = exp(-pow((p.x - lean * .9) * 1.15, 2.) - pow(p.y * .75, 2.));
  vec3 day = mix(vec3(1.), pastel, .30 + .62 * veil);
  float glow = .14 + .28 * veil + talk * (.34 + level * 1.15) * side * (.40 + .8 * veil);
  vec3 night = vivid * glow * 1.75 + pastel * talk * level * side * .38 + pastel * .03;
  float ring = sin(r * 26. - time * 5.) * .5 + .5; night += vivid * ring * level * talk * .22 * (1. - r);
  vec3 c = mix(day * 1.02, night, dusk) + pastel * flash * exp(-pow((r - flash * 1.2) * 4., 2.));
  c *= mix(1., .55 + .45 * smoothstep(1., .8, r), dusk); float edge = smoothstep(1., .992, r);
  gl_FragColor = vec4(c, edge);
  ${END}
}`;

// Outside: a hazy skyline seen through the windows, drawn on a canvas (red = depth of haze, green = lit windows)
export const skyFrag = /* glsl */`
varying vec2 vUv; varying vec3 vP; uniform sampler2D map; uniform float dusk; uniform float time;
void main() {
  vec4 t = texture2D(map, vUv); float y = vUv.y;
  vec3 dayC = mix(vec3(1.30, 1.27, 1.24), vec3(.74, .90, 1.16) * 1.16, smoothstep(.26, .95, y)); vec3 eveC = mix(vec3(.30, .17, .24), vec3(.018, .022, .075), smoothstep(.26, .72, y)); eveC += vec3(.42, .15, .03) * exp(-pow((y - .29) * 9., 2.));
  vec3 dayB = mix(vec3(.60, .68, .80), dayC, .18 + t.r * .80) * (1. - t.g * .05), eveB = mix(vec3(.012, .013, .035), eveC, t.r * .6) + vec3(1.0, .66, .32) * t.g * .85;
  vec3 c = mix(mix(dayC, dayB, t.a), mix(eveC, eveB, t.a), dusk); gl_FragColor = vec4(c, 1.);
  ${END}
}`;

export const dotVert = /* glsl */`
attribute vec3 at; attribute vec4 state; varying vec2 vQ; varying vec4 vS; uniform float px, time; uniform vec2 view;
void main() { vQ = position.xy; vS = state; vec4 c = viewMatrix * vec4(at, 1.); c.z += .16; vec4 q = projectionMatrix * c; float s = px * (1. + state.y * .55) * (1. + .05 * sin(time * 2. + at.x * 3. + at.z * 5.)); q.xy += position.xy * s / view * 2. * q.w; gl_Position = q; }`;
export const dotFrag = /* glsl */`
varying vec2 vQ; varying vec4 vS;                                       // state: visible, hover, heard, -
void main() {
  float r = length(vQ), core = smoothstep(.36, .30, r), halo = smoothstep(1., .35, r) * .30, a = atan(vQ.y, vQ.x) / 6.2832 + .5;
  vec3 g = a < .5 ? mix(vec3(.31, .27, .90), vec3(.75, .15, .83), a * 2.) : mix(vec3(.75, .15, .83), vec3(.92, .35, .05), a * 2. - 1.);
  float ring = smoothstep(.07, .02, abs(r - .52)) * (.55 + .45 * vS.y); vec3 c = mix(vec3(1.), g, max(vS.z * step(r, .40), ring)); float al = max(max(core, ring), halo * (1. - .3 * vS.z)) * vS.x;
  if (al < .01) discard; gl_FragColor = vec4(c, al);
}`;

export const dustVert = /* glsl */`attribute float seed; uniform float time, px; varying float vA; void main() { vec3 p = position; float t = time * .05 + seed * 40.; p += vec3(sin(t * 1.3) * .35, mod(-t * .22 + seed * 3., 2.8) - 1.4, cos(t) * .35); vec4 w = viewMatrix * vec4(p, 1.); vA = (.35 + .65 * fract(seed * 91.7)) * smoothstep(0., .5, 3.1 - p.y); gl_Position = projectionMatrix * w; gl_PointSize = px * (1. + fract(seed * 13.)) / -w.z; }`;
export const dustFrag = /* glsl */`uniform float gDay; varying float vA; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(1., .96, .9, smoothstep(1., 0., r) * vA * .34 * gDay); }`;
