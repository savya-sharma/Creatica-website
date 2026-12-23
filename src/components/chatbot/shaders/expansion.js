import { simplexNoise3D } from "./noise";

// The chat layer's environment, which opens out of the orb when it is
// clicked: one full-screen triangle, shaded as a soft disc centred on the
// orb that grows until it covers the screen, then stays as the backdrop
// behind the chat panel.
//
// Shape: everything is in device pixels (gl_FragCoord), so the disc is
// round on any aspect ratio. Its edge is a wide smoothstep feather that
// grows with the radius, and a low-frequency noise around the
// circumference keeps that edge slowly breathing. Radius, feather and
// wobble are set from JS (expansionLayer.js), which sizes the end radius
// so even the furthest corner is fully covered.
//
// Fill: a dark atmosphere sampled from the cyan sphere reference's own
// background (cooler and bluer low-left, a touch warmer top-right), with
// slow, faint cyan formations drifting through it, and a soft cyan light
// behind the main sphere, so the sphere sits in light rather than on a
// flat colour. Every light stays well below the spheres' own brightness.
export const expansionVertexShader = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const expansionFragmentShader = /* glsl */ `
uniform vec2 uResolution; // device px
uniform vec2 uCenter;     // device px, origin bottom-left
uniform float uRadius;    // device px: where alpha reaches 0
uniform float uFeather;   // device px: width of the fade inside the radius
uniform float uWobble;    // device px: how far the edge breathes
uniform float uTime;
uniform vec2 uPointer;    // -1..1, eased
uniform vec4 uFocus;      // the main sphere: centre (device px), radius, strength

uniform vec3 uTopLeft;
uniform vec3 uTopRight;
uniform vec3 uBottomLeft;
uniform vec3 uBottomRight;
uniform vec3 uMist;       // the formations' tint
uniform vec3 uGlow;       // the light behind the sphere

${simplexNoise3D}

void main() {
  vec2 frag = gl_FragCoord.xy;

  // -- shape ------------------------------------------------------------
  vec2 v = frag - uCenter;
  float d = length(v);
  vec2 dir = d > 0.0 ? v / d : vec2(0.0);
  // two soft lobes travelling round the edge, at different speeds
  float n = snoise(vec3(dir * 1.3, uTime * 0.35)) * 0.8
          + snoise(vec3(dir * 2.0 + 3.1, -uTime * 0.25)) * 0.2;
  float edge = d + n * uWobble;
  float alpha = 1.0 - smoothstep(uRadius - uFeather, uRadius, edge);
  if (alpha <= 0.0) discard;

  // -- fill -------------------------------------------------------------
  vec2 uv = frag / uResolution;
  vec3 color = mix(mix(uBottomLeft, uBottomRight, uv.x), mix(uTopLeft, uTopRight, uv.x), uv.y);

  // formations: low-frequency, domain-warped, drifting very slowly, and
  // shifting a touch against the pointer (they read as far away)
  vec2 a = (frag - 0.5 * uResolution) / uResolution.y - uPointer * 0.025;
  float t = uTime;
  float w = snoise(vec3(a * 0.9, t * 0.025));
  float m = snoise(vec3(a * 1.25 + w * 0.55, t * 0.035 + 4.0)) * 0.5 + 0.5;
  float formations = smoothstep(0.42, 1.0, m);
  color += uMist * formations * 0.55;

  // the light behind the main sphere: strongest just round its edge,
  // fading out over about one radius; it breathes with the formations
  if (uFocus.w > 0.0) {
    float fd = length(frag - uFocus.xy) / max(uFocus.z, 1.0);
    float glow = exp(-max(fd - 0.8, 0.0) * 2.4) * (0.88 + 0.12 * w);
    color += uGlow * glow * uFocus.w;
  }

  // ±0.5/255 dither: dark, slow gradients band without it
  float dither = fract(sin(dot(frag, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color += dither / 255.0;

  gl_FragColor = vec4(color * alpha, alpha);
}
`;
