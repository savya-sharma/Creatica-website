// The entry loader's shader: the loader's own surface, and the way it gives
// way. In units of half the screen's shorter side, from the exact centre:
//
//   at rest      a dark, quiet atmosphere in the scene's violets: a deep
//                gradient, a slow energy field of warped noise, a soft glow
//                behind the button at the centre, motes drifting at three
//                depths, and a fine grain (atmosphere(), below)
//   uGather      the surface starts to move at its centre: it swells and folds
//                like a liquid skin, drawn only by the light on its slopes
//   uOpen        it tears open there, and the tear spreads outward past the
//                corners. The edge is bent by noise at three scales, so it runs
//                ahead in places and lags in others; the surface just outside it
//                is still folding, and the edge itself is soft with light.
//                Inside there is nothing: the page itself
//
// uFill 1 runs it the other way round: the surface inside the edge, spreading
// from uCenter over the page. The page transition (lib/pageTransition) draws
// it that way with uAtmos 0: one flat colour, lit by the folds as it moves.
//
// The canvas is premultiplied: light without alpha is added to the page.

export const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const fragmentShader = /* glsl */ `
  precision highp float;
  uniform vec2 uSize;       // drawn pixels
  uniform float uTime;
  uniform float uGather;    // 0 flat .. 1 folding at the centre
  uniform float uOpen;      // 0 closed .. 1 open past the corners
  uniform vec2 uCenter;     // where it starts, from the middle of the screen
  uniform float uFill;      // 1: the surface spreads, instead of the opening
  uniform vec3 uColor;      // the atmosphere's heart (round the centre)
  uniform vec3 uDeep;       // ... and its far edges
  uniform float uDeepStart; // how far out uDeep begins (0: the loader's own falloff)
  uniform vec3 uMist;       // the energy field's tint
  uniform float uAtmos;     // 1: the loader's atmosphere; 0: flat uColor (page transition)
  uniform vec3 uLight;
  uniform vec3 uHot;
  uniform float uRoughness;
  uniform float uFolds;
  uniform float uBorder;
  uniform float uGlow;

  // 2D simplex noise (Ashima Arts / Stefan Gustavson, MIT), -1..1
  vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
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
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  // the loader's surface: slow, dark and quiet, there to hold the button up
  vec3 atmosphere(vec2 p, float t) {
    if (uAtmos < 0.5) return uColor;
    float r = length(p);
    vec3 col = mix(uColor, uDeep, smoothstep(0.1 + uDeepStart, 1.9 + uDeepStart * 0.5, r));
    // the energy field: noise warped by slower noise, drifting
    vec2 q = p * 0.6;
    vec2 warp = vec2(snoise(q + vec2(t * 0.05, -t * 0.04)), snoise(q + vec2(5.2, 1.3) - t * 0.045));
    float field = snoise(q * 1.3 + warp * 0.9 + vec2(-t * 0.03, t * 0.02)) * 0.5 + 0.5;
    col += uMist * smoothstep(0.35, 0.95, field) * 0.11 * (1.0 - 0.6 * smoothstep(0.4, 2.0, r));
    // a soft glow behind the button
    col += uLight * 0.15 * exp(-r * r * 2.4);
    // motes at three depths: the nearer, the larger, brighter and quicker
    for (int i = 0; i < 3; i++) {
      float d = float(i);
      float scale = 7.0 + d * 6.0;
      vec2 g = p * scale + vec2(t * 0.012, t * 0.035) * (1.6 - d * 0.4) * scale + d * 17.0;
      vec2 cell = floor(g);
      float h = hash(cell + d * 31.0);
      if (h > 0.86) {
        vec2 at = vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5;
        float size = 0.05 + 0.04 * hash(cell + 1.9);
        float glint = 0.55 + 0.45 * sin(t * (0.6 + h) * 1.5 + h * 40.0);
        col += uHot * smoothstep(size, 0.0, length(fract(g) - 0.5 - at * 0.6)) * glint * (0.32 - d * 0.08);
      }
    }
    // a fine grain, so it never looks digitally flat
    col += (hash(gl_FragCoord.xy + fract(t * 7.0) * 113.0) - 0.5) * 0.022;
    return col;
  }

  void main() {
    float unit = min(uSize.x, uSize.y);
    vec2 p = (gl_FragCoord.xy * 2.0 - uSize) / unit - uCenter;
    if (uGather <= 0.0) {
      gl_FragColor = vec4(atmosphere(p, uTime), 1.0);
      return;
    }
    float corner = length(uSize / unit + abs(uCenter));
    float settle = 1.0 - uFill * smoothstep(0.75, 1.0, uOpen);

    // the whole picture is bent before anything is measured in it (all but the
    // very centre, where it begins)
    vec2 flow = vec2(uTime * 0.12, -uTime * 0.09);
    float swell = snoise(p * 0.8 + flow);
    float cross = snoise(p * 0.8 + vec2(7.3, 2.1) - flow);
    float grown = smoothstep(0.0, 0.9, uOpen * corner);
    vec2 bent = p + vec2(swell, cross) * uRoughness * (0.12 + 0.55 * grown) * smoothstep(0.0, 0.7, length(p));
    float away = length(bent);
    float fold = snoise(bent * 1.9 - flow * 1.7);
    float torn = snoise(bent * 5.5 + flow * 3.0 + fold * 0.5);

    // from the tear's edge: outside it, the surface; below 0, open
    float rough = uRoughness * (0.25 + 0.75 * grown);
    float reach = uOpen * (corner + uRoughness * 1.35 + uGlow * 2.0) - rough * 0.5 * (1.0 - smoothstep(0.0, 0.12, uOpen));
    float edge = away - reach + rough * (fold * 0.5 + torn * 0.13);
    if (uFill > 0.5) edge = -edge;
    if (edge < -uGlow * 5.0) {
      gl_FragColor = vec4(0.0);
      return;
    }
    float outside = max(edge, 0.0);
    float inside = max(-edge, 0.0);
    float shown = smoothstep(-0.008, 0.008, edge) * mix(1.0, smoothstep(0.0, 0.02, uOpen), uFill);

    // the surface's height: folds that die away from the edge, and a lip
    // rolled up along it; its slopes, by the neighbouring pixels
    float near = exp(-outside / (0.32 + 0.35 * grown)) * uGather * settle;
    float height = near * uFolds * (fold * 0.55 + swell * 0.7 + torn * 0.1
      + 0.45 * sin(outside * 11.0 - uTime * 2.4 + swell * 3.0));
    height += uFolds * 0.9 * uGather * settle * exp(-outside * outside / (uBorder * uBorder * 6.0));
    vec2 slope = vec2(dFdx(height), dFdy(height)) * unit * 0.5;
    vec3 normal = normalize(vec3(-slope, 1.0));
    vec3 sun = normalize(vec3(-0.45, 0.65, 0.75));
    float lit = dot(normal, sun) - sun.z; // 0 where it lies flat

    vec3 col = atmosphere(p, uTime) * (1.0 + lit * 0.75);
    if (uAtmos > 0.5) {
      col = mix(col, uLight * 0.45 + col * 0.35, clamp(-lit * 0.5, 0.0, 0.16)); // (the shaded sides, tinted - faintly: on the dark surface the folds are felt more than seen)
      col += (uHot - col) * clamp(lit * 0.3, 0.0, 0.3);
    } else {
      col = mix(col, uLight * 0.75 + col * 0.35, clamp(-lit * 0.8, 0.0, 0.45)); // (the shaded sides, tinted)
      col += (uHot - col) * clamp(lit * 0.6, 0.0, 0.8);
    }

    // the edge: soft light, white at the tear and tinted away from it, uneven
    // along it, falling a little way onto the page as well
    float open = smoothstep(0.0, 0.02, uOpen) * settle;
    float along = 0.8 + 0.2 * fold;
    float heart = exp(-edge * edge / (uBorder * uBorder)) * along * open;
    float ahead = exp(-outside / uGlow) * along * open;
    col = mix(col, uLight, clamp(ahead * 0.8, 0.0, 1.0)); // (tinted, or white would not show on the light surface)
    col = mix(col, uHot, clamp(heart * 1.6 + ahead * ahead * 0.35, 0.0, 1.0));
    col += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * uGather;
    vec3 spill = (uHot * heart * 1.3 + uHot * exp(-inside / (uBorder * 2.2)) * 0.45 + uLight * exp(-inside / (uGlow * 0.9)) * 0.85 * along) * open;
    gl_FragColor = vec4(mix(spill, col, shown), max(shown, clamp(heart, 0.0, 1.0) * 0.8));
  }
`;
