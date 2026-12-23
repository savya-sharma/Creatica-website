// The living particle formation over the pond, and the scene's two other
// particle populations. Every position is computed on the GPU from static
// per-particle attributes and a time uniform - nothing is updated per
// particle on the CPU, ever.
//
// The formation is a sculpture made only of beads: a box when the page opens, then a
// shape for every service (formations.js). They are dealt out on a ball, the one
// shape computed here. Every bead is an opaque little sphere, lit on its own and as
// part of the ball, and written to the depth buffer - so nearer beads hide
// farther ones, nothing shines through, and overlapping beads never add up
// to a bright spot. Its families:
//   shell  - the surface: an even spiral lattice (no gaps, no poles),
//            slightly shuffled so it never reads as a grid
//   under  - a second, darker shell that closes the gaps between them
//   core   - the inside, seen when the approach opens the ball
// On the way through the services the ball's beads (shell, under and core)
// become other shapes: the same beads, moving from their place on one shape to
// their place on the next. The places are worked out once (formations.js) and
// kept in a texture; a frame only sets which two shapes, and how far between.
// Every shape lives on layered noise (BEAD_DRIFT): the whole gives way slowly,
// eddies run through it, each bead wanders on its own and a few float out past
// the edge. The outline is never quite still or sharp, and always recognisable. Slow pulses of light climb it.
//
// A white light lives inside every shape, and some inner beads bloom (innerLight.js).
//
// On the approach (uApproach) the last shape, a ring facing the camera, loosens a
// little around it as it flies through the opening.

import * as THREE from "three";
import { OUTPUT_GLSL, SHARED_UNIFORMS_GLSL, WIND_GLSL } from "./glsl.js";
import { BEAD_DRIFT, LAST_FORM, JOURNEY_FORMS, PALETTE, SCENE_LAYERS } from "./config.js";
import { crownArea } from "./crownShape.js";
import { BALL_LEAN, BALL_RADIUS, shapeTargetsSteps } from "./formations.js";
import { createRandom } from "./noise.js";
import { VORTEX_CENTER } from "./field.js";
import { FORCES_GLSL, createParticleForces } from "./particleForces.js";
import { choice, createInnerLight } from "./innerLight.js";

const FORM_TEXTURE_WIDTH = 256;
// the beads, as shares of the tier's vortexCount: the surface (those of its fringe on
// top of the 0.6 that close it), under it, inside
const SURFACE = 0.6 / (1 - BEAD_DRIFT.fringe.share);
const BEADS = SURFACE + 0.3;

const POINT_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  // a bright centre with a soft falloff; out-of-focus points (vSoft) are
  // flatter discs, like bokeh
  float a = mix(pow(1.0 - d, 1.7), smoothstep(1.0, 0.55, d) * 0.75, vSoft);
  gl_FragColor = vec4(vColor, a * vAlpha);
  ${OUTPUT_GLSL}
}
`;

// a bead: an opaque sphere drawn on a point, lit from the scene's key light and
// rimmed by the low sun. Its edge is resolved by the target's multisampling
// (alpha to coverage), so it stays crisp without any blending
const BEAD_FRAG = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormalView;
varying vec3 vLight;
varying float vCover;
varying float vPixels;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  // the bead's own surface, facing partly the way the ball does there
  vec3 bead = vec3(q.x, -q.y, sqrt(1.0 - d));
  float detail = smoothstep(1.5, 5.0, vPixels); // too small to show a shape: flat
  vec3 n = normalize(mix(vNormalView, bead, mix(0.25, 0.6, detail)));
  float lit = max(dot(n, vLight) * 0.7 + 0.3, 0.0);
  float shade = mix(1.0, 0.3 + 0.95 * lit * lit, 0.92);
  // beads darken toward their outline: each stays distinct from its neighbours
  shade *= mix(1.0, 1.12 - 0.55 * d * d, detail);
  float glint = pow(max(dot(normalize(vLight + vec3(0.0, 0.0, 1.0)), bead), 0.0), 40.0) * detail;
  vec3 col = vColor * shade + vec3(0.9, 0.82, 1.0) * glint * 0.4 * (0.3 + lit);
  float edge = 1.0 - smoothstep(1.0 - 2.5 / max(vPixels, 2.5), 1.0, d);
  gl_FragColor = vec4(col, max(edge, 0.25) * vCover);
  ${OUTPUT_GLSL}
}
`;

// the light round one of the beads that bloom: hot in the middle, violet further out
const HALO_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float near = exp(-d * d * 60.0);
  float far = exp(-d * d * 5.0) * (1.0 - d * d);
  gl_FragColor = vec4((vec3(1.0, 0.86, 1.0) * near + vec3(0.62, 0.32, 1.0) * far * 0.32) * vColor, 1.0);
  ${OUTPUT_GLSL}
}
`;

// divergence-free noise: the cross product of two simplex noises' gradients.
// Nothing gathers or thins out in such a flow, so the surface stays closed.
const CURL_GLSL = /* glsl */ `
vec4 wrap289(vec4 x) { return x - floor(x / 289.0) * 289.0; }
vec4 shuffle(vec4 x) { return wrap289((x * 34.0 + 1.0) * x); }
vec3 noiseSlope(vec3 v) {
  vec3 i = floor(v + dot(v, vec3(1.0 / 3.0)));
  vec3 x0 = v - i + dot(i, vec3(1.0 / 6.0));
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + 1.0 / 6.0;
  vec3 x2 = x0 - i2 + 1.0 / 3.0;
  vec3 x3 = x0 - 0.5;
  i -= floor(i / 289.0) * 289.0;
  vec4 h = shuffle(shuffle(shuffle(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  // a direction for each corner, evenly round the sphere
  vec4 up = 1.0 - 2.0 * fract(h * 0.0243902439);
  vec4 round = h * 2.39996323;
  vec4 flatness = sqrt(max(1.0 - up * up, 0.0));
  vec4 gx = cos(round) * flatness;
  vec4 gy = sin(round) * flatness;
  vec3 g0 = vec3(gx.x, gy.x, up.x), g1 = vec3(gx.y, gy.y, up.y), g2 = vec3(gx.z, gy.z, up.z), g3 = vec3(gx.w, gy.w, up.w);
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  vec4 m2 = m * m;
  vec4 m4 = m2 * m2;
  vec4 along = -8.0 * m2 * m * vec4(dot(g0, x0), dot(g1, x1), dot(g2, x2), dot(g3, x3));
  return 24.0 * (m4.x * g0 + m4.y * g1 + m4.z * g2 + m4.w * g3 + along.x * x0 + along.y * x1 + along.z * x2 + along.w * x3);
}
// a flow of length 0..1, whatever the noise does
vec3 curl(vec3 p, float t) {
  vec3 flow = cross(noiseSlope(p + vec3(0.0, t, 0.0)), noiseSlope(p.yzx + vec3(31.4, -t * 0.8, 17.2)));
  return flow / (0.8 + length(flow));
}
`;

const VORTEX_VERT = /* glsl */ `
uniform float uTime;
uniform float uApproach;
uniform float uPixelScale;
uniform float uMaxSize;
uniform float uIntensity;
uniform float uSize;
uniform vec3 uCenter;
uniform highp sampler2D tForms; // every bead's place in every shape but the ball
uniform int uFormRows;          // the texture's rows per shape
uniform ivec2 uForms;           // the shapes it is between (-1: the ball)
uniform float uMorph;           // how far, 0..1
uniform float uCrown;           // how much of it is the crown
uniform float uFacing;          // how much of it is the ring the camera flies through
uniform vec3 uBody;             // the drift: reach, scale, pace (config.js)
uniform vec3 uCurrent;
uniform vec3 uFine;             // each bead's own, the strays' reach, their share
uniform vec2 uFringe;           // the beads scattered over the surface: share, reach
uniform vec3 uInside;           // the current beneath the surface
uniform float uOwn;
uniform float uCrownBead;       // the size of its beads, metres
uniform vec3 uKeyDir;
uniform vec3 uSunDir;
uniform vec3 uDeep;
uniform vec3 uViolet;
uniform vec3 uOrchid;
uniform vec3 uWhite;
attribute vec4 aSeed;
attribute vec2 aShape; // share of the ball's radius, 1 if only the crown has it
attribute float aSize;
varying vec3 vColor;
varying vec3 vNormalView;
varying vec3 vLight;
varying float vCover;
varying float vPixels;

const float PI = 3.14159265;
const float RADIUS = ${BALL_RADIUS.toFixed(2)};

uniform float uInner; // the light inside (innerLight.js)
uniform float uHole;
uniform float uBloom;
uniform vec2 uHalo;
uniform float uChosen;
uniform float uOpen;

vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }

// a bead's place in a shape, the way the surface faces there, and its crease
void placeIn(int form, vec3 ballP, vec3 ballN, out vec3 p, out vec3 n, out float edge) {
  p = ballP;
  n = ballN;
  edge = 0.0;
  if (form < 0) return;
  vec4 t = texelFetch(tForms, ivec2(gl_VertexID % ${FORM_TEXTURE_WIDTH}, form * uFormRows + gl_VertexID / ${FORM_TEXTURE_WIDTH}), 0);
  p = t.xyz;
  int code = int(t.w + 0.5);
  edge = float(code & 15) / 15.0;
  vec2 o = vec2(float(code >> 14), float((code >> 4) & 1023)) / 1023.0 * 2.0 - 1.0;
  n = vec3(o, 1.0 - abs(o.x) - abs(o.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  n = normalize(n);
}

${CURL_GLSL}
${FORCES_GLSL}

// how far the drift carries a bead from its place
vec3 drift(vec3 p, vec3 n, vec4 s, float stray, float deep, float time) {
  vec3 aside = (s.xyz - 0.5) * uOwn;
  vec3 d = curl(p * uBody.y + aside * 0.4, time * uBody.z) * uBody.x;
  vec3 eddy = curl(p * uCurrent.y + aside + 9.0, time * uCurrent.z + s.w * uOwn);
  d += eddy * uCurrent.x * (0.55 + 0.9 * s.x);
  if (deep > 0.0) {
    vec3 stream = curl(p * uInside.y + aside * 0.8 + 21.0, time * uInside.z);
    stream -= n * max(dot(stream, n), 0.0) * 0.85; // (it stays inside)
    d += stream * uInside.x * deep;
  }
  // its own wandering: paces and phases no two beads share, each bent by another
  vec3 pace = 0.35 + 0.95 * s.yzw;
  vec3 phase = s.wxy * 6.2832;
  d += sin(time * pace + phase + 1.6 * sin(time * pace.zxy * 0.43 + phase.yzx)) * uFine.x * (0.4 + 1.2 * s.z);
  // a few float out past the edge, and in again
  float out1 = 0.5 + 0.5 * sin(time * (0.1 + 0.16 * s.y) + phase.x);
  return d + (n * out1 + eddy * 0.6) * stray * uFine.y * (0.3 + 0.7 * s.x);
}

void main() {
  vec4 s = aSeed;
  float time = uTime;
  vec3 p;
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 col;
  float gain = 1.0;
  float scale = 1.0;
  // the whole formation turning a little, never in a steady beat (the crown
  // stands, and the ring faces the camera about to fly through it)
  float yaw = (0.13 * sin(time * 0.21) + 0.08 * sin(time * 0.127 + 1.3)) * (1.0 - uCrown) * (1.0 - uFacing);
  float opacity = 1.0;
  float stray = 0.0; // one of the few that float out past the edge
  // how far the cursor has carried it off (particleForces.js)
  vec3 carried = forceOffset();
  float adrift = smoothstep(0.25, 2.2, length(carried));
  float solid = (uForms.x < 0 ? 0.0 : 1.0 - uMorph) + (uForms.y < 0 ? 0.0 : uMorph);

  // the ball: position is a direction on the unit sphere
  float layer = aShape.x;
  vec3 dir = position;
  // latitudes turn against one another a little (this keeps them evenly
  // filled), about an axis that slowly leans; to and fro, so that each bead
  // stays near the place the other shapes were matched to
  dir = rotY(dir, 0.42 * sin(time * 0.17 + 1.6 * sin(dir.y * 3.0)));
  dir = rotX(dir, ${BALL_LEAN.toFixed(2)} + 0.08 * sin(time * 0.13));
  // swells travelling over the surface, and the breathing of the whole
  float swell = sin(dir.x * 3.1 + time * 0.42) * sin(dir.y * 2.7 - time * 0.33) + 0.6 * sin(dir.z * 4.3 + dir.y * 2.0 + time * 0.27);
  float breathe = 0.014 * sin(time * 0.38);
  float hover = 0.008 * sin(time * (0.6 + 0.9 * s.x) + s.y * 6.2832);
  float alive = 0.014 * swell + breathe + hover;
  float edge = 0.0;
  // (every bead of the crown lies on its surface)
  float shade = mix(mix(0.3, 1.0, smoothstep(0.9, 1.0, layer)), 1.0, uCrown);

  vec3 p0, p1, n0, n1;
  float edge0, edge1;
  placeIn(uForms.x, dir * RADIUS * layer, dir, p0, n0, edge0);
  placeIn(uForms.y, dir * RADIUS * layer, dir, p1, n1, edge1);
  // each bead leaves in its own time (a wave from the top, a little
  // scattered) and eases out of one shape and into the next
  float late = 0.65 * (0.5 - 0.5 * dir.y) + 0.35 * s.x;
  float e = clamp(uMorph * 1.5 - 0.5 * late, 0.0, 1.0);
  e = e * e * e * (e * (e * 6.0 - 15.0) + 10.0);
  float loose = 4.0 * e * (1.0 - e); // 0 in place, 1 half way
  // the way there bends round the figure instead of cutting through it, and
  // drifts on a slow current: a flow, not straight lines
  vec3 straight = mix(p0, p1, e);
  vec3 round = normalize(mix(normalize(p0), normalize(p1), e) + 1e-4) * mix(length(p0), length(p1), e);
  p = mix(straight, round, 0.55 * loose);
  n = normalize(mix(n0, n1, e) + dir * 0.02);
  p = rotY(p, loose * (0.3 + 0.16 * sin(p.y * 1.3 + time * 0.5)));
  p += loose * (0.2 + 0.34 * s.y) * vec3(
    sin(p.y * 1.7 + time * 0.8 + s.x),
    sin(p.z * 1.5 - time * 0.7 + s.z) * 0.8,
    sin(p.x * 1.6 + time * 0.6 + s.w));
  p += dir * loose * 0.3 * (s.z - 0.2);
  // the shapes breathe as the ball does; flat faces keep nearly still
  p += (n * alive * mix(1.0, 0.3, solid) + p / RADIUS * breathe * 0.5 * solid) * RADIUS * mix(1.0, layer, 1.0 - solid) * (1.0 - uCrown);
  // every shape drifts (the crown, whose parts are fine, less)
  stray = smoothstep(1.0 - uFine.z, 1.0 - uFine.z * 0.6, fract(s.w * 17.3 + s.y * 5.1)) * smoothstep(0.96, 0.98, layer);
  float deep = (1.0 - smoothstep(0.93, 0.98, layer)) * (1.0 - uCrown);
  p += drift(p, n, s, stray, deep, time) * mix(1.0, 0.4, uCrown) * (1.0 - 0.35 * uFacing);
  // some lie scattered over the surface, ever fewer the farther out: a soft border
  float fringe = step(fract(s.y * 13.7 + s.z * 31.3), uFringe.x) * smoothstep(0.96, 0.98, layer) * (1.0 - uCrown);
  float rise = fract(s.x * 19.1 + s.w * 5.3);
  rise = fringe * (0.06 + 0.94 * rise * rise * rise) * (0.85 + 0.15 * sin(time * (0.3 + 0.4 * s.z) + s.x * 6.2832));
  p += (n + (s.zwx - 0.5) * 0.9) * rise * uFringe.y;
  // ... and they are all alike and fine there; those it alone has shrink away
  scale = mix(1.0 - aShape.y, uCrownBead * (0.9 + 0.25 * s.x) / (aSize * uSize), uCrown);
  edge = mix(edge0, edge1, e);
  // the light within: deep beads catch most of it, and it moves like cloud
  float cloud = 0.5 + 0.5 * sin(p.x * 1.1 + 1.4 * sin(p.y * 0.9 + time * 0.23) + time * 0.31) * sin(p.z * 1.2 - p.y * 0.8 - time * 0.27);
  float within = uInner * (0.35 + 0.65 * cloud);
  // some of the beads inside, and only those, shine brightly enough to bloom:
  // each swells and fades in its own time, more of them where the cloud is thick
  float chosen = deep * step(fract(s.x * 7.7 + s.w * 23.1), uChosen);
  float swellOwn = 0.5 + 0.5 * sin(time * (0.5 + 0.7 * s.y) + s.z * 6.2832);
  float blaze = chosen * (0.3 + 0.7 * cloud) * (0.25 + 0.75 * swellOwn * swellOwn);
  // from the ring's opening it falls on the walls that face it
  float walls = uHole * smoothstep(-0.1, 1.0, dot(n.xy, -p.xy) / max(length(p.xy), 0.1)) * smoothstep(4.2, 1.6, length(p.xy));
  // the beads over it draw together a little, and let it out
  scale *= 1.0 - min(0.6, (0.08 * within + uOpen * (0.4 + 0.6 * cloud)) * (1.0 - deep) * (1.0 - uCrown));
  // (they are no larger than the surface's own beads)
  scale *= mix(1.0, 0.068 / aSize, chosen);
  dir = p / RADIUS; // (colours follow the bead's place in the figure)
  p = rotY(p, yaw);
  n = rotY(n, yaw);

  // purple through violet to orchid in slow drifting swathes, a few white beads
  float swathe = 0.5 + 0.5 * sin(dir.y * 3.4 + dir.x * 2.1 + 1.7 * sin(dir.z * 2.3 + time * 0.09) - time * 0.12);
  float calm = 1.0 - 0.72 * uCrown; // (its beads differ less, so its fine parts read)
  float tone = clamp(swathe * mix(0.75, 0.5, uCrown) + (s.z - 0.5) * 0.7 * calm, 0.0, 1.0);
  col = tone < 0.5 ? mix(uDeep, uViolet, tone * 2.0) : mix(uViolet, uOrchid, tone * 2.0 - 1.0);
  col = mix(col, uWhite, step(mix(0.955, 0.985, uCrown), s.w) * (0.6 + 0.4 * s.x));
  gain = 1.0 + (s.y - 0.5) * 0.4 * calm;
  // pulses of light climb it
  float beat = sin((dir.y * 0.55 - time * 0.11 + 0.08 * sin(dir.x * 3.0 + time * 0.2)) * 2.0 * PI) * 0.5 + 0.5;
  gain *= 1.0 + 0.4 * pow(beat, 6.0);
  // deeper beads sit in the shade of those above
  // (one that is carried off comes into the light)
  gain *= mix(shade, 1.0, adrift);
  // creases are drawn in lighter, slightly fuller beads
  edge *= max(smoothstep(0.96, 0.98, layer), uCrown);
  col = mix(col, mix(uOrchid, uWhite, 0.45), edge * 0.75);
  gain *= 1.0 + 0.3 * edge;
  scale *= 1.0 + 0.18 * edge;
  // no two quite the same size, or quite as solid; both change, slowly
  float turn = time * (0.16 + 0.3 * s.z) + s.x * 6.2832;
  scale *= (0.9 + 0.22 * fract(s.y * 7.9) + 0.07 * sin(turn)) * (1.0 - 0.3 * stray) * (1.0 - fringe * (0.18 + 0.35 * rise));
  gain *= 1.0 + 0.09 * sin(turn * 0.8 + s.w * 6.2832);
  opacity = 1.0 - 0.32 * smoothstep(0.55, 1.0, fract(s.x * 11.3)) - 0.2 * stray;

  // the approach: the ball opens up around the incoming camera
  float disperse = uApproach * uApproach;
  p += normalize(p + (s.xyz - 0.5) * 0.8 + 1e-4) * disperse * mix(2.5 + 10.0 * s.w, 0.15 + 0.9 * s.w * s.w, uFacing);

  vec3 world = uCenter + p;
#ifdef FORCES_STEP
  stepForces(world, s);
  return;
#endif
  world += carried;
  // far from the others it is a small bright spark
  scale *= 1.0 - 0.35 * adrift;
  gain *= 1.0 + 0.7 * adrift;
  vec3 toEye = normalize(cameraPosition - world);
  // the ball as one body: bright where it faces the key light, falling into
  // shade across it, with a little skylight kept in the shadow
  float body = dot(n, uKeyDir) * 0.5 + 0.5;
  // (a flat face has no lit side of its own to show: its shade stays lighter)
  gain *= mix(0.42, 0.62, solid) + mix(0.68, 0.5, solid) * smoothstep(0.12, 0.95, body);
  col = mix(col * vec3(0.8, 0.72, 1.0), col, smoothstep(0.1, 0.7, body));
  // the low sun behind the ball catches its rim
  float rim = pow(1.0 - max(dot(n, toEye), 0.0), 3.0);
  gain *= 1.0 + rim * (0.3 + 1.6 * max(dot(n, uSunDir) + 0.2, 0.0));

  vec4 mv = viewMatrix * vec4(world, 1.0);
  float depth = -mv.z;
  // (beads about to touch the lens shrink away instead of filling the frame)
  float size = aSize * scale * uSize * uPixelScale / max(depth, 0.05) * smoothstep(0.3, 2.5, depth);
  float drawn = clamp(size, 1.5, uMaxSize);
  gl_PointSize = drawn;
  vCover = min(1.0, (size * size) / (drawn * drawn)) * opacity;
  vPixels = drawn;
  vColor = col * gain * uIntensity * (1.0 + uApproach * 0.8 * (1.0 - 0.7 * uFacing));
  vColor += vec3(1.0, 0.95, 1.0) * uIntensity * walls * 0.7;
  // (the light within shows most where one looks straight into the shape)
  float into = pow(max(dot(n, toEye), 0.0), 2.5);
  vColor += vec3(0.96, 0.88, 1.0) * uIntensity * (within * into * mix(0.42, 1.8, deep));
  vColor += vec3(1.0, 0.6, 1.0) * uIntensity * uBloom * blaze;
#ifdef HALO
  // only the halo: drawn just before the beads around it, so it lies over them
  float before = max(depth - 0.5, 0.05);
  mv.xyz *= before / max(depth, 0.05);
  gl_PointSize = min(2.0 * uHalo.y * uPixelScale / before, uMaxSize * 5.0);
  vColor = vec3(uHalo.x * uIntensity * blaze * smoothstep(1.5, 6.0, depth));
#endif
  vNormalView = (viewMatrix * vec4(n, 0.0)).xyz;
  vLight = (viewMatrix * vec4(uKeyDir, 0.0)).xyz;
  gl_Position = projectionMatrix * mv;
  // (the beads that only the crown has)
  if (scale <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

// airborne life over the meadow, three kinds with their own behaviour:
//   0 pollen - tiny, low, carried by the wind and lifted by its gusts
//   1 glow motes - larger, soft, rising slowly and wandering on their own
//   2 fluff - drifting seeds that ride the wind and tumble
// Everything wraps inside a box around the formation, so the population
// never blows away; the wind is the same field that bends the grass.
const AMBIENT_VERT = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
${WIND_GLSL}
uniform float uPixelScale;
uniform float uMaxSize;
uniform float uIntensity;
attribute vec4 aSeed;
attribute vec3 aColor;
attribute float aSize;
attribute float aKind;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
uniform vec3 uCentre; // the middle of the box, and how high its floor lies
const float BOX = 46.0;
void main() {
  vec2 CENTRE = uCentre.xz;
  vec4 s = aSeed;
  float t = uTime;
  float kind = aKind;
  float follow = kind < 0.5 ? 1.0 : (kind < 1.5 ? 0.12 : 0.7);
  float g = gustAt(position.xz, t);
  // carried downwind (the gust surges it ahead as a front passes), wrapped
  float travel = t * (0.3 + 0.55 * s.x) * follow * uWind + g * 2.2 * follow;
  vec2 xz = position.xz + uWindDir * travel;
  xz = CENTRE + mod(xz - CENTRE + BOX, 2.0 * BOX) - BOX;
  // its own wandering, stronger the less it follows the wind
  xz += vec2(sin(t * 0.17 * (0.6 + s.y) + s.z * 6.28), cos(t * 0.13 * (0.6 + s.w) + s.x * 6.28)) * mix(1.7, 0.35, follow);
  float y = position.y;
  float alpha = 1.0;
  if (kind < 0.5) {
    y += sin(t * 0.7 * (0.5 + s.w) + s.y * 6.28) * 0.22 + g * 0.9;
  } else if (kind < 1.5) {
    float rise = mod(position.y - 0.4 + t * 0.09 * (0.3 + s.x), 14.0);
    y = 0.4 + rise * 0.6;
    // they fade as they climb: the open sky stays clear
    alpha = smoothstep(0.0, 1.5, rise) * pow(1.0 - rise / 14.0, 1.5);
  } else {
    y += sin(t * 1.3 * (0.5 + s.x) + s.z * 6.28) * 0.3 + sin(t * 0.31 + s.y * 6.28) * 0.6 + g * 0.6;
  }
  vec3 p = vec3(xz.x, y + uCentre.y, xz.y);
  vec2 edge = abs(xz - CENTRE);
  alpha *= smoothstep(BOX, BOX - 5.0, max(edge.x, edge.y));

  vec4 mv = viewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  float size = aSize * uPixelScale / max(depth, 0.1);
  float twinkle = kind < 0.5 ? 0.7 + 0.3 * sin(t * 2.3 + s.w * 40.0) : 0.55 + 0.45 * sin(t * 1.3 + s.w * 30.0);
  alpha *= twinkle * smoothstep(0.5, 2.0, depth) * clamp(size, 0.0, 1.0);
  alpha *= kind < 0.5 ? 0.85 : (kind < 1.5 ? 1.0 : 0.6);
  gl_PointSize = clamp(size, 1.0, uMaxSize);
  vAlpha = alpha * uIntensity;
  vColor = aColor;
  vSoft = kind > 1.5 ? 0.7 : 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

const FOREGROUND_VERT = /* glsl */ `
uniform float uTime;
uniform float uPixelScale;
uniform float uMaxSize;
uniform float uIntensity;
uniform float uFocus;
attribute vec4 aSeed;
attribute vec3 aColor;
attribute float aSize;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  vec4 s = aSeed;
  vec3 p = position;
  p += vec3(
    sin(uTime * 0.21 + s.x * 6.28),
    sin(uTime * 0.17 + s.y * 6.28) * 0.6,
    cos(uTime * 0.19 + s.z * 6.28)
  ) * (0.6 + s.w);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float depth = -mv.z;
  // depth of field: points far from the focus (the formation) blur into
  // larger, dimmer discs
  float coc = clamp(abs(depth - uFocus) / max(uFocus, 1.0), 0.0, 1.0);
  float size = aSize * uPixelScale / max(depth, 0.1) * (1.0 + coc * 1.8);
  float alpha = mix(0.9, 0.22, coc) * smoothstep(0.15, 0.9, depth);
  alpha *= 0.7 + 0.3 * sin(uTime * 0.9 + s.w * 20.0);
  gl_PointSize = clamp(size, 1.0, uMaxSize * 1.6);
  vAlpha = alpha * uIntensity;
  vColor = aColor;
  vSoft = coc;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_VERT = /* glsl */ `
uniform vec3 uCenter;
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  vec4 mv = viewMatrix * vec4(uCenter, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}
`;

const GLOW_FRAG = /* glsl */ `
uniform float uStrength;
uniform float uWhiteness;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float core = exp(-d * d * 18.0);
  float halo = exp(-d * d * 4.5);
  vec3 col = mix(vec3(0.85, 0.3, 0.95), vec3(1.0, 0.8, 0.86), core);
  col = mix(col, mix(vec3(0.86, 0.78, 1.0), vec3(1.0), core), uWhiteness);
  float a = (core * 0.7 + halo * 0.3) * uStrength * smoothstep(1.0, 0.6, d);
  gl_FragColor = vec4(col, a);
  ${OUTPUT_GLSL}
}
`;

function pointsMaterial(name, vertexShader, uniforms) {
  return new THREE.ShaderMaterial({
    name,
    vertexShader,
    fragmentShader: POINT_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function pick(random, list, weights) {
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

// The places of the formation's beads in every shape of the journey but the
// ball, shape after shape. The same on every visit, so worked out once a page load.
let formCache = null;
function* formTargets(count, places, shape) {
  if (formCache?.count === count) return formCache;
  // their families are told apart by depth
  const layers = Array.from({ length: count }, (_, i) => shape[i * 2]);
  let common = layers.length; // the beads every shape has; the rest are the crown's
  while (shape[common * 2 - 1] === 1) common--;
  const beads = { directions: places, layers };
  const shell = layers.findIndex((l) => l < 0.97);
  const under = layers.findIndex((l) => l < 0.93) - shell;
  const groups = [shell, under, common - shell - under];
  const names = [...new Set(JOURNEY_FORMS)].filter((name) => name !== "sphere");
  const rows = Math.ceil(layers.length / FORM_TEXTURE_WIDTH);
  const block = rows * FORM_TEXTURE_WIDTH * 4;
  const data = new Float32Array(block * names.length);
  for (let i = 0; i < names.length; i++) {
    const crown = names[i] === "crown";
    const target = yield* shapeTargetsSteps(names[i], beads, crown ? [layers.length] : groups);
    data.set(target.data, block * i);
    // (elsewhere they hide in the place of another bead)
    if (!crown) data.set(target.data.subarray(0, (layers.length - common) * 4), block * i + common * 4);
  }
  formCache = {
    count,
    rows,
    data,
    slots: JOURNEY_FORMS.map((name) => names.indexOf(name)),
  };
  return formCache;
}

/** @param time - the formation's clock, a uniform */
export function* createParticles(quality, cameraSamples, shared, time) {
  const random = createRandom(9001);
  const color = (hex) => new THREE.Color(hex);
  const [lavender, magenta, pink, white] = ["#c9a8ff", "#ff4fb4", "#ffa6d6", "#ffffff"].map(color);

  const pixelScale = { value: 600 };
  const maxSize = { value: 48 };
  const approach = { value: 0 };
  const center = { value: new THREE.Vector3(VORTEX_CENTER.x, VORTEX_CENTER.y, VORTEX_CENTER.z) };

  // -- the formation ---------------------------------------------------------
  // (the crown, when the journey has it, needs more beads: its parts are finer)
  const extra = JOURNEY_FORMS.includes("crown") ? quality.crownCount : 0;
  const count = Math.round(quality.vortexCount * BEADS) + extra;
  const seed = new Float32Array(count * 4);
  const shape = new Float32Array(count * 2);
  const sizes = new Float32Array(count);
  const places = new Float32Array(count * 3);
  let index = 0;
  const add = (layer, size, x, y, z, crownOnly = 0) => {
    for (let k = 0; k < 4; k++) seed[index * 4 + k] = random();
    shape.set([layer, crownOnly], index * 2);
    places.set([x, y, z], index * 3);
    sizes[index++] = size;
  };
  // n directions spread evenly over the sphere (a golden-angle spiral), each
  // shuffled by a share of the lattice's spacing
  const sphere = (n, shuffle, each) => {
    const spacing = Math.sqrt((4 * Math.PI) / n);
    const nudge = () => (random() - 0.5) * shuffle * spacing;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * i + 1) / n;
      const r = Math.sqrt(1 - y * y);
      const a = i * Math.PI * (3 - Math.sqrt(5));
      const v = [Math.cos(a) * r + nudge(), y + nudge(), Math.sin(a) * r + nudge()];
      const l = Math.hypot(...v);
      each(v[0] / l, v[1] / l, v[2] / l);
    }
  };
  const share = (part) => Math.round(quality.vortexCount * part);
  sphere(share(SURFACE), 0.7, (x, y, z) => {
    // mostly fine beads, some fuller ones standing slightly proud
    const big = Math.pow(random(), 5);
    add(0.985 + random() * 0.015 + big * 0.012, 0.056 + random() * 0.02 + big * 0.05, x, y, z);
  });
  yield;
  sphere(share(0.2), 0.8, (x, y, z) => add(0.945 + random() * 0.02, 0.1 + random() * 0.03, x, y, z));
  sphere(share(0.1), 1, (x, y, z) => add(0.25 + 0.65 * Math.cbrt(random()), 0.05 + random() * 0.05, x, y, z));
  sphere(extra, 0.8, (x, y, z) => add(0.95, 0.06, x, y, z, 1));
  yield;
  const vortexGeometry = new THREE.BufferGeometry();
  vortexGeometry.setAttribute("position", new THREE.BufferAttribute(places, 3));
  vortexGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  vortexGeometry.setAttribute("aShape", new THREE.BufferAttribute(shape, 2));
  vortexGeometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  vortexGeometry.boundingSphere = new THREE.Sphere(center.value.clone(), 18);

  // the beads' places in the other shapes of the journey: a block of rows each
  yield;
  const forms = yield* formTargets(count, places, shape);
  const formTexture = new THREE.DataTexture(forms.data, FORM_TEXTURE_WIDTH, forms.data.length / 4 / FORM_TEXTURE_WIDTH, THREE.RGBAFormat, THREE.FloatType);
  formTexture.needsUpdate = true;
  const between = { value: new THREE.Vector2(-1, -1) };
  const morph = { value: 0 };
  const crown = { value: 0 };
  const facing = { value: 0 };
  const innerLight = createInnerLight(facing, quality.name !== "high");
  const ringSlot = forms.slots[LAST_FORM];
  const crownSlot = forms.slots[JOURNEY_FORMS.indexOf("crown")];
  // the journey's shapes by number: 0 the first, 1 the next, and in between;
  // returns the share of the ball in it (1: the ball itself)
  const setForm = (value) => {
    const last = JOURNEY_FORMS.length - 1;
    const at = Math.min(last, Math.max(0, value));
    const from = Math.min(last - 1, Math.floor(at));
    const t = at - from;
    between.value.set(forms.slots[from], forms.slots[from + 1]);
    morph.value = t;
    const k = t * t * (3 - 2 * t);
    crown.value = (forms.slots[from] === crownSlot ? 1 - k : 0) + (forms.slots[from + 1] === crownSlot ? k : 0);
    facing.value = (forms.slots[from] === ringSlot ? 1 - k : 0) + (forms.slots[from + 1] === ringSlot ? k : 0);
    return (forms.slots[from] === -1 ? 1 - k : 0) + (forms.slots[from + 1] === -1 ? k : 0);
  };
  setForm(0);

  // as fine as they can be while still closing its surface
  const crownBead = extra ? 1.22 * Math.sqrt(crownArea() / (share(BEADS) + extra)) : 0.05;
  const drift = ({ reach, scale, pace }) => ({ value: new THREE.Vector3(reach, scale, pace) });
  const vortexMaterial = new THREE.ShaderMaterial({
    name: "hero-vortex",
    vertexShader: VORTEX_VERT,
    fragmentShader: BEAD_FRAG,
    uniforms: {
      uTime: time,
      uApproach: approach,
      uPixelScale: pixelScale,
      uMaxSize: maxSize,
      uIntensity: { value: 1.0 },
      // fewer points on the low tier: each a little larger, the same cover
      uSize: { value: quality.name === "high" ? 1 : 1.8 },
      uCenter: center,
      tForms: { value: formTexture },
      uFormRows: { value: forms.rows },
      uForms: between,
      uMorph: morph,
      uCrown: crown,
      uFacing: facing,
      uBody: drift(BEAD_DRIFT.body),
      uCurrent: drift(BEAD_DRIFT.current),
      uFine: { value: new THREE.Vector3(BEAD_DRIFT.fine, BEAD_DRIFT.stray.reach, BEAD_DRIFT.stray.share) },
      uCrownBead: { value: crownBead },
      uFringe: { value: new THREE.Vector2(BEAD_DRIFT.fringe.share, BEAD_DRIFT.fringe.reach) },
      uInside: drift(BEAD_DRIFT.inside),
      uOwn: { value: BEAD_DRIFT.own },
      ...innerLight.uniforms,
      uForces: { value: 0 },
      tOffset: { value: null },
      uKeyDir: shared.uKeyDir,
      uSunDir: shared.uSunDir,
      uDeep: { value: color(PALETTE.ballDeep) },
      uViolet: { value: color(PALETTE.ballViolet) },
      uOrchid: { value: color(PALETTE.ballOrchid) },
      uWhite: { value: color(PALETTE.ballWhite) },
    },
    // opaque: depth decides what is seen, nothing blends
    alphaToCoverage: true,
  });
  const forces = createParticleForces({ geometry: vortexGeometry, vertexShader: VORTEX_VERT, uniforms: vortexMaterial.uniforms });
  const vortex = new THREE.Points(vortexGeometry, vortexMaterial);
  vortex.name = "vortex";
  vortex.renderOrder = 3;
  vortex.layers.set(SCENE_LAYERS.EFFECTS);
  vortex.layers.enable(SCENE_LAYERS.REFLECT);

  // -- the halos of the beads that bloom: only inner ones, the first choices first --
  const inside = [];
  for (let i = 0; i < count; i++) if (shape[i * 2] < 0.975 && shape[i * 2 + 1] === 0) inside.push(i);
  const order = new Map(inside.map((i) => [i, choice(seed[i * 4], seed[i * 4 + 3])]));
  inside.sort((a, b) => order.get(a) - order.get(b));
  const haloGeometry = new THREE.BufferGeometry();
  for (const name of Object.keys(vortexGeometry.attributes)) haloGeometry.setAttribute(name, vortexGeometry.attributes[name]);
  haloGeometry.setIndex(inside);
  haloGeometry.boundingSphere = vortexGeometry.boundingSphere;
  const haloMaterial = new THREE.ShaderMaterial({
    name: "hero-bead-halos",
    defines: { HALO: 1 },
    vertexShader: VORTEX_VERT,
    fragmentShader: HALO_FRAG,
    uniforms: vortexMaterial.uniforms, // (the very same: they never part from their beads)
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const halos = new THREE.Points(haloGeometry, haloMaterial);
  halos.name = "bead-halos";
  halos.renderOrder = 4;
  halos.layers.set(SCENE_LAYERS.EFFECTS);
  halos.onBeforeRender = () => haloGeometry.setDrawRange(0, Math.round(inside.length * innerLight.settings.share));

  // -- the central glow --------------------------------------------------------
  const glowStrength = { value: 0.1 };
  const glowSize = { value: 4.2 };
  const glowMaterial = new THREE.ShaderMaterial({
    name: "hero-vortex-glow",
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: { uCenter: center, uSize: glowSize, uStrength: glowStrength, uWhiteness: facing },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowGeometry = new THREE.PlaneGeometry(2, 2);
  const glow = new THREE.Mesh(glowGeometry, glowMaterial);
  glow.name = "vortex-glow";
  glow.frustumCulled = false;
  glow.renderOrder = 4;
  glow.layers.set(SCENE_LAYERS.EFFECTS);
  glow.layers.enable(SCENE_LAYERS.REFLECT);

  // -- airborne life: pollen, glow motes, drifting fluff -----------------------
  const ambientCount = quality.ambientCount;
  const aPos = new Float32Array(ambientCount * 3);
  const aSeed = new Float32Array(ambientCount * 4);
  const aCol = new Float32Array(ambientCount * 3);
  const aSize = new Float32Array(ambientCount);
  const aKind = new Float32Array(ambientCount);
  const moteColors = PALETTE.ambientMotes.map((hex) => new THREE.Color(hex));
  const pollenColor = new THREE.Color(PALETTE.pollen);
  for (let i = 0; i < ambientCount; i++) {
    const kindPick = random();
    const kind = kindPick < 0.55 ? 0 : kindPick < 0.85 ? 1 : 2;
    const a = random() * Math.PI * 2;
    const r = 2 + Math.pow(random(), 1.3) * 44;
    aPos[i * 3] = VORTEX_CENTER.x + Math.cos(a) * r;
    aPos[i * 3 + 1] = kind === 0 ? 0.3 + Math.pow(random(), 1.8) * 3 : kind === 1 ? 0.4 + random() * 14 : 0.6 + random() * 4;
    aPos[i * 3 + 2] = VORTEX_CENTER.z + Math.sin(a) * r * 0.9;
    for (let k = 0; k < 4; k++) aSeed[i * 4 + k] = random();
    const c = kind === 0 ? pollenColor : moteColors[Math.floor(random() * moteColors.length)];
    aCol.set([c.r, c.g, c.b], i * 3);
    aSize[i] = kind === 0 ? 0.016 + random() * 0.022 : kind === 1 ? 0.035 + random() * 0.06 : 0.05 + random() * 0.04;
    aKind[i] = kind;
  }
  const ambientGeometry = new THREE.BufferGeometry();
  ambientGeometry.setAttribute("position", new THREE.BufferAttribute(aPos, 3));
  ambientGeometry.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 4));
  ambientGeometry.setAttribute("aColor", new THREE.BufferAttribute(aCol, 3));
  ambientGeometry.setAttribute("aSize", new THREE.BufferAttribute(aSize, 1));
  ambientGeometry.setAttribute("aKind", new THREE.BufferAttribute(aKind, 1));
  ambientGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, -2), 72);
  const ambientCentre = { value: new THREE.Vector3(VORTEX_CENTER.x, 0, VORTEX_CENTER.z) };
  // the scene's clock (not the formation's quickening one) and its wind
  const ambientMaterial = pointsMaterial("hero-motes", AMBIENT_VERT, {
    ...shared,
    uPixelScale: pixelScale,
    uMaxSize: maxSize,
    uIntensity: { value: 0.55 },
    uCentre: ambientCentre,
  });
  const ambient = new THREE.Points(ambientGeometry, ambientMaterial);
  ambient.name = "ambient-motes";
  ambient.renderOrder = 2;
  ambient.layers.set(SCENE_LAYERS.EFFECTS);

  // -- foreground bokeh, placed along the camera's own path --------------------
  const fgCount = quality.foregroundCount;
  const fPos = new Float32Array(fgCount * 3);
  const fSeed = new Float32Array(fgCount * 4);
  const fCol = new Float32Array(fgCount * 3);
  const fSize = new Float32Array(fgCount);
  for (let i = 0; i < fgCount; i++) {
    const anchor = cameraSamples[Math.floor(random() * cameraSamples.length)];
    // around the path, rarely right on it - most pass by, a few brush the lens
    const theta = random() * Math.PI * 2;
    const dist = 1.2 + Math.pow(random(), 0.7) * 6;
    fPos[i * 3] = anchor.x + Math.cos(theta) * dist;
    fPos[i * 3 + 1] = Math.max(0.6, anchor.y + (random() - 0.4) * 3);
    fPos[i * 3 + 2] = anchor.z + Math.sin(theta) * dist;
    for (let k = 0; k < 4; k++) fSeed[i * 4 + k] = random();
    const c = pick(random, [pink, lavender, white, magenta], [3, 3, 2, 1]);
    fCol.set([c.r, c.g, c.b], i * 3);
    fSize[i] = 0.06 + random() * 0.12;
  }
  const fgGeometry = new THREE.BufferGeometry();
  fgGeometry.setAttribute("position", new THREE.BufferAttribute(fPos, 3));
  fgGeometry.setAttribute("aSeed", new THREE.BufferAttribute(fSeed, 4));
  fgGeometry.setAttribute("aColor", new THREE.BufferAttribute(fCol, 3));
  fgGeometry.setAttribute("aSize", new THREE.BufferAttribute(fSize, 1));
  fgGeometry.computeBoundingSphere();
  fgGeometry.boundingSphere.radius += 3;
  const focus = { value: 30 };
  const foregroundMaterial = pointsMaterial("hero-foreground", FOREGROUND_VERT, {
    uTime: time,
    uPixelScale: pixelScale,
    uMaxSize: maxSize,
    uIntensity: { value: 0.28 },
    uFocus: focus,
  });
  const foreground = new THREE.Points(fgGeometry, foregroundMaterial);
  foreground.name = "foreground-bokeh";
  foreground.renderOrder = 5;
  foreground.layers.set(SCENE_LAYERS.FOREGROUND);

  return {
    vortex,
    halos,
    glow,
    ambient,
    foreground,
    setForm,
    innerLight,
    forces,
    uniforms: { time, pixelScale, maxSize, approach, glowStrength, glowSize, focus },
    geometries: [vortexGeometry, haloGeometry, glowGeometry, ambientGeometry, fgGeometry],
    materials: [vortexMaterial, glowMaterial, ambientMaterial, foregroundMaterial, haloMaterial],
    textures: [formTexture],
  };
}
