// GLSL shared by every material in the hero scene: noise, the meadow's
// lighting model, the wind and the atmosphere (aerial perspective that
// dissolves into the sky's own horizon colour, ground mist). Every material
// receives the same uniform objects (see createSharedUniforms), so updating
// one updates all.

import { POND } from "./field.js";

const glslFloat = (v) => v.toFixed(3);

export const NOISE_GLSL = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
    i.y + vec4(0.0, i1.y, i2.y, 1.0)) +
    i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

// uniforms declared by every lit / fogged material
export const SHARED_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uSunColor;
uniform vec3 uAmbSky;
uniform vec3 uAmbGround;
uniform float uFogDensity;
uniform vec3 uAerial;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyMid;
uniform vec3 uMistColor;
uniform float uMist;
uniform vec2 uWindDir;
uniform float uWind;
uniform float uGust;
uniform float uLightVar;
uniform float uCloudShadow;
uniform sampler2D tNoise;
uniform sampler2D tGround;
uniform vec4 uGroundRect;
uniform vec3 uFormation;
uniform vec3 uFormationLight;
`;

// The wind: one field shared by the grass, flowers, airborne particles and
// the pond, so everything answers the same gusts. Three layers:
//   gust fronts - large soft blobs (a tiling noise texture) travelling
//                 downwind at ~5 m/s, stronger while the weather is gusty
//   rolling waves - two long swells at different speeds and angles
//   flutter     - fast, per-plant, scaled by the local gust
// tNoise is sampled with explicit coordinates, so it also works in vertex
// shaders (base level).
export const WIND_GLSL = /* glsl */ `
float gustAt(vec2 p, float t) {
  vec2 w = uWindDir;
  vec2 q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  float g = texture2D(tNoise, vec2(q.x - t * 5.2, q.y * 0.55) / 64.0).r;
  float g2 = texture2D(tNoise, vec2(q.x - t * 3.1, q.y) / 23.0 + 0.5).g;
  g = smoothstep(0.46, 0.82, g * 0.8 + g2 * 0.2);
  return g * (0.25 + 0.95 * uGust);
}

// bends a plant vertex (world space) about its root; y01 = height along the
// plant in [0, 1], height = its length in metres, stiffness >= 1 resists.
// Displacement grows with y01^2 and the tip drops as it leans, so blades
// bend and recover rather than shear or rotate.
vec3 applyWind(vec3 world, vec3 root, float y01, float height, float stiffness, float phase, out float gust) {
  float t = uTime;
  float g = gustAt(root.xz, t);
  float along = dot(root.xz, uWindDir);
  float wave = sin(along * 0.42 - t * 1.9) * 0.5 + 0.5;
  float wave2 = sin(dot(root.xz, vec2(0.62, 0.78)) * 0.93 - t * 3.2 + phase) * 0.5 + 0.5;
  // neighbouring clusters lean a little differently
  float turn = (texture2D(tNoise, root.xz / 29.0 + 0.37).g - 0.5) * 1.1;
  float c = cos(turn), s = sin(turn);
  vec2 dir = vec2(c * uWindDir.x - s * uWindDir.y, s * uWindDir.x + c * uWindDir.y);
  float flutter = sin(t * (4.6 + phase * 2.3) + phase * 6.2831) * (0.035 + 0.16 * g);
  float bend = uWind * ((0.1 + 0.2 * wave * wave + 0.08 * wave2 + 0.85 * g) / stiffness + flutter);
  bend = clamp(bend, -0.35, 1.25);
  float lean = bend * y01;
  world.xz += dir * (bend * y01 * y01 * height);
  world.y -= (1.0 - cos(lean)) * height * y01 * 0.85;
  gust = g + wave * 0.25;
  return world;
}

// The grass's wind: how far (radians at the tip) and which way a clump
// rooted at p leans now. delay (s) and response (x) vary per clump, so
// neighbours never move together. A gust is felt late and briefly overshoots
// on the way back, so the clump eases back to rest like a spring rather than
// snapping.
vec2 windBend(vec2 p, float delay, float response, out float gust) {
  float t = uTime - delay;
  float g = gustAt(p, t);
  float gLate = gustAt(p, t - 0.8);
  float spring = max(g + 0.4 * (g - gLate), 0.0);
  float along = dot(p, uWindDir);
  float wave = sin(along * 0.42 - t * 1.9) * 0.5 + 0.5;
  float wave2 = sin(dot(p, vec2(0.62, 0.78)) * 0.93 - t * 3.2 + delay * 4.0) * 0.5 + 0.5;
  float turn = (texture2D(tNoise, p / 29.0 + 0.37).g - 0.5) * 1.0;
  float c = cos(turn), s = sin(turn);
  vec2 dir = vec2(c * uWindDir.x - s * uWindDir.y, s * uWindDir.x + c * uWindDir.y);
  gust = g + wave * 0.25;
  return dir * uWind * response * (0.07 + 0.17 * wave * wave + 0.06 * wave2 + 0.8 * spring);
}

// bends a point at height fraction y01 of a blade of length h by the lean
// \`bend\` (radians at the tip): a constant-curvature arc, so the base stays
// planted, the tip travels furthest and the blade keeps its length (it dips
// as it leans instead of stretching)
vec3 bendArc(vec3 world, float y01, float h, vec2 bend) {
  float b = clamp(length(bend), 0.0, 1.4);
  if (b < 1e-4) return world;
  vec2 dir = bend / length(bend);
  float a = b * y01;
  world.xz += dir * (h * (1.0 - cos(a)) / b);
  world.y -= h * (y01 - sin(a) / b);
  return world;
}
`;

export const LIGHTING_GLSL = /* glsl */ `
// soft outdoor lighting: a hemispherical ambient (cool violet sky above, the
// meadow's plum bounce below) and a wrapped warm key whose visibility
// (keyVis: baked rock / hill shadow x moving cloud shade) only ever removes
// the warm key, so shadowed ground falls back to the cool sky light. The key
// carries most of the light: form comes from its falloff, not from the fill.
vec3 lightSurfaceShadowed(vec3 albedo, vec3 n, float wrap, float occlusion, float keyVis) {
  float key = max((dot(n, uKeyDir) + wrap) / (1.0 + wrap), 0.0);
  vec3 amb = mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5);
  // the low sun's glow fills the slopes that face it
  float sun = max(dot(n, uSunDir) + 0.25, 0.0);
  return albedo * (amb * 0.6 * occlusion + uKeyColor * key * 1.05 * keyVis * uLightVar + uSunColor * sun * 0.3 * occlusion);
}

// the formation is a light too: a violet-rose pool on whatever is near it
vec3 formationLight(vec3 wp, vec3 n) {
  vec3 d = uFormation - wp;
  float d2 = dot(d, d);
  float facing = max(dot(n, d) * inversesqrt(d2) * 0.6 + 0.4, 0.0);
  return uFormationLight * facing / (1.0 + d2 * 0.028);
}

vec3 lightSurface(vec3 albedo, vec3 n, float wrap, float occlusion) {
  return lightSurfaceShadowed(albedo, n, wrap, occlusion, 1.0);
}

// baked ground light at a point of the near meadow (lightBake.js):
// x = key-light visibility, y = low-sun visibility, z = ambient occlusion
vec3 groundLight(vec2 xz) {
  vec2 uv = (xz - uGroundRect.xy) * uGroundRect.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(1.0);
  return texture2D(tGround, uv).rgb;
}

// the light gathers over the basin and leaves the land nearest the opening
// view in quieter shade: a darker frame around a lit stage
float stageLight(vec3 wp) {
  return 1.0 - smoothstep(11.0, 21.0, wp.z);
}

// slow cloud shadows drifting downwind across the land
float cloudShade(vec3 wp) {
  vec2 p = (wp.xz - uWindDir * uTime * 1.7) / 150.0;
  float n = texture2D(tNoise, p).r * 0.62 + texture2D(tNoise, p * 2.3 + 0.31).g * 0.38;
  return (1.0 - smoothstep(0.44, 0.66, n) * 0.5 * uCloudShadow) * mix(0.5, 1.0, stageLight(wp));
}


// the sky just above the horizon in direction v (sky gradient + the low
// sun's glow, no clouds or disc): what the farthest land dissolves into
vec3 horizonColor(vec3 v) {
  float h = clamp(v.y, 0.0, 0.12);
  float toward = max(dot(normalize(v.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.0);
  vec3 col = mix(mix(uAerial, uSkyHorizon, 0.25 + 0.75 * toward * toward), uSkyMid, smoothstep(0.0, 0.2, h));
  float sunDot = max(dot(v, uSunDir), 0.0);
  col += uSunColor * (pow(sunDot, 10.0) * 0.26 + 0.12 * pow(toward, 6.0) * exp(-h * 9.0));
  return col;
}

// \`h(y) = exp(-falloff * y)\` integrated from the camera along d, divided by
// the length: the mean density of an exponential height layer on the ray
float heightLayer(float falloff, vec3 d) {
  float a = falloff * d.y;
  float mean = abs(a) > 1e-4 ? (1.0 - exp(-a)) / a : 1.0;
  return exp(-falloff * max(cameraPosition.y, 0.0)) * mean;
}

// aerial perspective. Haze is an exponential height layer (valleys hazier
// than peaks), integrated along the view ray and clear for the first metres,
// so nearby surfaces keep their own colour and contrast. Blue is scattered
// out first: the middle distance turns blue-violet (uAerial), loses
// saturation before it loses shape, and the farthest land dissolves into the
// sky's own horizon colour in that direction. A denser, low valley haze lies
// between the ranges, so each crest stands clear of the one behind it. A
// thin ground mist drifts over the meadow, pooled around the pond.
vec3 applyAtmosphere(vec3 col, vec3 worldPos, float scale) {
  vec3 d = worldPos - cameraPosition;
  float dist = length(d);
  vec3 v = d / max(dist, 1e-4);

  float far = max(dist - 14.0, 0.0);
  float tau = far * uFogDensity * scale * heightLayer(0.006, d)
            + max(dist - 70.0, 0.0) * uFogDensity * 1.1 * scale * heightLayer(0.05, d);
  vec3 T = exp(-tau * vec3(0.86, 0.97, 1.14));
  float haze = 1.0 - dot(T, vec3(1.0 / 3.0));
  vec3 air = mix(uAerial, horizonColor(v), smoothstep(0.35, 1.0, haze));
  // forward scattering: the air itself glows toward the low sun
  air += uSunColor * pow(max(dot(v, uSunDir), 0.0), 8.0) * 0.14;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(luma), min(haze * 0.6, 0.5));
  col = col * T + air * (1.0 - T);

  // ground mist: drifting with the wind, pooled around the pond
  vec2 drift = (worldPos.xz - uWindDir * uTime * 0.55) / 34.0;
  float wisps = texture2D(tNoise, drift).g * 0.7 + texture2D(tNoise, drift * 2.7 + 0.21).r * 0.3;
  float pond = length((worldPos.xz - vec2(${glslFloat(POND.x)}, ${glslFloat(POND.z)})) / vec2(${glslFloat(POND.rx)}, ${glslFloat(POND.rz)}));
  float pool = 0.6 + 0.9 * exp(-max(pond - 0.7, 0.0) * 1.6);
  float mistTau = uMist * clamp(dist - 9.0, 0.0, 60.0) * heightLayer(0.85, d) * pool * smoothstep(0.35, 0.8, wisps);
  float mist = 1.0 - exp(-mistTau);
  // seen edge-on it gathers, looking down it all but vanishes
  mist *= 0.7 * (1.0 - smoothstep(0.1, 0.45, -v.y));
  return mix(col, uMistColor * (0.75 + 0.1 * uLightVar), mist);
}
`;

// ends every fragment shader: tone mapping + sRGB output where the
// renderer applies them (never into the reflection target, which stays
// linear and is tone mapped once, by the water)
export const OUTPUT_GLSL = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

// the sky, as a function of view direction: shared by the sky dome and by
// the water's reflection fallback (devices without the reflection pass)
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSkyTop;
uniform vec3 uCloud;
uniform vec3 uCloudLit;

float skyFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < SKY_OCTAVES; i++) {
    s += a * snoise(p);
    p = p * 2.07 + vec2(13.1, 7.7);
    a *= 0.5;
  }
  return s;
}

vec3 skyColor(vec3 dir, bool withClouds) {
  float h = dir.y;
  float toward = max(dot(normalize(dir.xz + vec2(1e-5)), normalize(uSunDir.xz)), 0.0);
  // the horizon is warm only on the sun's side and cool lavender opposite
  vec3 low = mix(uAerial, uSkyHorizon, 0.25 + 0.75 * toward * toward);
  vec3 col = mix(low, uSkyMid, smoothstep(0.0, 0.2, h));
  col = mix(col, uSkyTop, smoothstep(0.1, 0.55, h));
  // below the horizon (only ever seen past the farthest ridge) this stays
  // the horizon colour, which the atmosphere also fades distant land into

  float sunDot = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(sunDot, 10.0) * 0.26 + pow(sunDot, 80.0) * 0.5 + pow(sunDot, 1400.0) * 5.0);
  // a warm band along the horizon on the sun's side
  col += uSunColor * 0.12 * pow(toward, 6.0) * exp(-abs(h) * 9.0);

  if (withClouds && h > 0.0) {
    // a deck of thin cloud, seen in perspective: long streaks near the
    // horizon opening into torn sheets overhead, drifting slowly
    vec2 uv = dir.xz / (h + 0.13);
    uv = vec2(uv.x * 0.42 + uTime * 0.005, uv.y * 0.95);
    vec2 warp = vec2(snoise(uv * 0.5 + 7.0), snoise(uv * 0.5 - 3.0)) * 0.35;
    float n = skyFbm(uv * 0.62 + warp);
    float n2 = skyFbm(uv * 1.9 + warp * 2.0 + 4.0);
    float body = n + 0.32 * n2;
    float cover = smoothstep(0.0, 0.62, body) * smoothstep(0.02, 0.13, h) * (1.0 - smoothstep(0.5, 0.9, h) * 0.5);
    // lit from below by the low sun: thin edges bright, thick hearts violet
    float edge = 1.0 - smoothstep(0.05, 0.6, body);
    float lit = 0.12 + 0.75 * pow(sunDot, 3.0) + 0.45 * edge * pow(sunDot, 1.5) + 0.12 * n2;
    vec3 cloud = mix(uCloud, uCloudLit, clamp(lit, 0.0, 1.0));
    cloud += uSunColor * edge * pow(sunDot, 14.0) * 0.5;
    col = mix(col, cloud, cover * 0.8);
  }
  return col;
}
`;
