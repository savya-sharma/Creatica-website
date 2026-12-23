import { simplexNoise3D } from "./noise";

// The liquid-glass sphere on the open chat layer (fluidSphere.js draws
// it, on the right). Its look is set by uniforms, so a preset in
// fluidSphere.js can tune it without touching the shader.
//
// The look, from the cyan reference: a dark, see-through body (the
// reference's interior is the background's own tone), and in it thin
// luminous sheets that fold and flow - brightest along the crease of each
// fold, softly fading away from it, and seen mostly towards the rim, where
// a sheet is seen edge-on. A cool glass rim (Fresnel) closes the silhouette,
// and a faint fine-line texture runs through the bright parts.
//
// The camera is orthographic, so the view-space normal's xy is the
// fragment's position on the unit disc: the sheets are evaluated at that
// point on the front of the sphere and (dimmer) on the back, which is what
// makes the body read as a volume rather than a painted ball.

export const fluidSphereVertexShader = /* glsl */ `
uniform float uTime;
uniform float uDeform;
uniform float uSeed;

varying vec3 vNormal;

${simplexNoise3D}

void main() {
  vec3 n = normalize(position);
  // a slow, low-frequency swell: the silhouette stays a sphere, just alive
  float d = snoise(n * 1.4 + vec3(uSeed, 0.0, uTime * 0.12)) * uDeform;
  vec3 p = position * (1.0 + d);
  vNormal = normalize(normalMatrix * n);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const fluidSphereFragmentShader = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform mat3 uSpin;        // the flow's slow turn, plus the pointer's tilt
uniform float uPx;         // one device pixel, in sphere radii

uniform float uScale;      // size of the formations
uniform float uWarp;       // how far the flow folds on itself
uniform float uCrest;      // sharpness of each fold's bright crease
uniform float uFill;       // how much of the flow reaches the centre (0..1)
uniform float uBack;       // the far side's share, seen through the body
uniform float uGain;       // overall brightness of the sheets
uniform float uLines;      // fine-line texture strength
uniform float uGlass;      // Fresnel rim strength
uniform float uSpec;       // soft reflection strength
uniform vec4 uReveal;      // the opening layer's disc, device px: centre, radius, 1 / feather
uniform float uBodyAlpha;  // how much the dark body hides what is behind

uniform vec3 uRamp[6];     // dark teal -> luminous cyan, sampled
uniform vec3 uBody;
uniform vec3 uRim;
uniform vec3 uSpecColor;

varying vec3 vNormal;

${simplexNoise3D}

vec3 ramp(float e) {
  float x = clamp(e, 0.0, 1.0) * 5.0;
  vec3 c = mix(uRamp[0], uRamp[1], clamp(x, 0.0, 1.0));
  c = mix(c, uRamp[2], clamp(x - 1.0, 0.0, 1.0));
  c = mix(c, uRamp[3], clamp(x - 2.0, 0.0, 1.0));
  c = mix(c, uRamp[4], clamp(x - 3.0, 0.0, 1.0));
  c = mix(c, uRamp[5], clamp(x - 4.0, 0.0, 1.0));
  return c;
}

// the flow at a point of the sphere: domain-warped noise, whose zero
// crossings are the folds. detail 1 adds the warp's third axis and a second
// octave; the far side uses the cheaper form.
float flow(vec3 p, float t, float detail) {
  vec3 q = p * uScale;
  vec3 w = vec3(
    snoise(q + vec3(uSeed, 0.0, t * 0.07)),
    snoise(q + vec3(0.0, uSeed + 5.2, -t * 0.06)),
    detail > 0.5 ? snoise(q + vec3(3.1, uSeed, t * 0.05)) : 0.0
  );
  q += w * uWarp;
  float n = snoise(q + vec3(0.0, 0.0, t * 0.05));
  if (detail > 0.5) n = n * 0.88 + snoise(q * 1.9 - vec3(t * 0.04)) * 0.12;
  return n;
}

// a sheet seen from the side: a bright crease where the flow crosses zero,
// a soft glow fading from it on the positive side, nothing on the other -
// the asymmetry is what reads as a fold rather than a stripe
float sheet(float n) {
  float crease = pow(max(1.0 - abs(n) * 1.6, 0.0), uCrest);
  float glow = smoothstep(-0.03, 0.1, n) * (1.0 - smoothstep(0.1, 0.75, n));
  return crease * 0.7 + glow * 0.6;
}

void main() {
  vec3 N = normalize(vNormal);
  vec2 p = N.xy;
  float r2 = dot(p, p);
  float r = sqrt(r2);
  float z = sqrt(max(1.0 - r2, 0.0));
  float t = uTime;

  // the flow is fixed to the sphere and the sphere turns slowly
  vec3 front = uSpin * vec3(p, z);
  vec3 back = uSpin * vec3(p, -z);

  // sheets are seen edge-on towards the rim: much brighter there, and only
  // as much in the middle as the preset fills it; the last sliver of the
  // edge eases off again, leaving the glass rim itself to close the shape
  float edgeOn = mix(uFill, 1.0, smoothstep(0.35, 0.85, r)) * (1.0 - 0.5 * smoothstep(0.9, 1.0, r));
  float fn = flow(front, t, 1.0);
  float bn = flow(back, t + 17.0, 0.0);
  float e = sheet(fn) * edgeOn + sheet(bn) * uBack * (0.4 + 0.6 * r);
  e *= uGain;

  // fine lines through the bright parts: tight rings round an off-centre
  // point, about 3 device pixels apart at any size, so they read as a
  // delicate grain that shears into a moire across the curve
  float freq = 6.2832 / (3.0 * uPx);
  float lines = 0.5 + 0.5 * sin(length(front.xy - vec2(0.35, 0.2)) * freq + fn * 3.0);
  e *= 1.0 - uLines * lines * smoothstep(0.08, 0.5, e);

  // the body: dark and partly see-through; the sheets glow on top of it
  float lit = clamp(e * 1.35, 0.0, 1.0);
  vec3 sheetColor = ramp(e);
  float alpha = mix(uBodyAlpha, 1.0, lit);
  vec3 color = mix(uBody * uBodyAlpha, sheetColor, lit);

  // glass: a cool Fresnel rim, and a soft reflection high on the left
  float fres = pow(1.0 - z, 3.0);
  color += uRim * fres * uGlass;
  alpha = max(alpha, clamp(fres * uGlass * 1.4, 0.0, 1.0));
  vec3 L = normalize(vec3(-0.45, 0.6, 0.66));
  float spec = pow(max(dot(N, L), 0.0), 28.0) * uSpec;
  color += uSpecColor * spec;
  alpha = clamp(max(alpha, spec), 0.0, 1.0);

  // ±0.5/255 dither: the dark body is all slow gradients
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color += dither / 255.0;

  // while the layer opens or closes, the sphere fades out softly towards the
  // edge of its disc (premultiplied, so the whole output scales)
  float reveal = clamp((uReveal.z - distance(gl_FragCoord.xy, uReveal.xy)) * uReveal.w, 0.0, 1.0);
  gl_FragColor = vec4(color, alpha) * reveal;
}
`;
