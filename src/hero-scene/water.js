// The pond: one flat plane shaped by the baked depth map. Its surface never
// rests: slow swells, fine ripples, ruffled patches where the wind's gusts
// cross it (the same gust field that bends the grass), the occasional small
// disturbance - an insect, a falling seed - and rings spreading under the
// particle formation.
//
// Optics, as water has them:
//   - Fresnel: looking down you see into it, toward the far shore it mirrors
//   - the bed shows through and is absorbed with the length of the light's
//     path in the water: clear at the edge, slate blue, then deep indigo
//   - reflections stretch and soften toward the viewer with the surface's
//     slope (a few samples along the reflected column), and ripples too fine
//     for a pixel flatten out with distance instead of turning into noise
//   - the low sun breaks into a glitter path
//
// Reflections: on capable devices a planar reflection rendered at reduced
// resolution (sky, terrain, rocks, shrubs, the formation and a thinned share
// of the shore's grass). Skipped entirely on frames where the pond is off
// screen. Elsewhere the sky is reflected analytically in the shader, plus a
// fake reflection of the formation's glow.

import * as THREE from "three";
import { LIGHTING_GLSL, NOISE_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL, SKY_GLSL, WIND_GLSL } from "./glsl.js";
import { DEPTH_RANGE, WATER_RECT } from "./landscape.js";
import { PALETTE, SCENE_LAYERS } from "./config.js";
import { VORTEX_CENTER, WATER_LEVEL } from "./field.js";

const WATER_VERT = /* glsl */ `
uniform mat4 uTextureMatrix;
varying vec3 vWorld;
varying vec4 vReflCoord;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vReflCoord = uTextureMatrix * world;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const WATER_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
uniform sampler2D tReflect;
uniform sampler2D tDepth;
uniform vec4 uRect;
uniform vec2 uDepthRange;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uHasReflection;
uniform vec3 uVortex;
uniform float uGlow;
varying vec3 vWorld;
varying vec4 vReflCoord;
${NOISE_GLSL}
${LIGHTING_GLSL}
${SKY_GLSL}
${WIND_GLSL}

const float DROP_SLOTS = 5.0;

// height-field gradient of the surface at p; ruffle = how wind-roughened
vec2 waveGradient(vec2 p, float t, float fine, out float ruffle) {
  vec2 g = vec2(0.0);
  vec2 d1 = normalize(vec2(0.8, 0.35));
  vec2 d2 = normalize(vec2(-0.3, 0.9));
  vec2 d3 = normalize(vec2(0.55, -0.7));
  g += d1 * cos(dot(p, d1) * 1.6 + t * 0.9) * 0.012 * 1.6;
  g += d2 * cos(dot(p, d2) * 2.7 + t * 1.3) * 0.007 * 2.7;
  g += d3 * cos(dot(p, d3) * 4.3 - t * 1.7) * 0.004 * 4.3;
  // fine, wind-ruffled detail
  // cat's paws: where a gust crosses, the surface roughens and drifts downwind
  ruffle = smoothstep(0.05, 0.6, gustAt(p, t)) * uWind;
  vec2 q = p * 1.9 - uWindDir * t * (0.25 + 0.5 * ruffle);
  float e = 0.08;
  float n0 = snoise(q);
  g += vec2(snoise(q + vec2(e, 0.0)) - n0, snoise(q + vec2(0.0, e)) - n0) / e * (0.008 + 0.022 * ruffle) * fine;
  vec2 q2 = p * 5.3 - uWindDir * t * 0.9;
  float m0 = snoise(q2);
  g += vec2(snoise(q2 + vec2(e, 0.0)) - m0, snoise(q2 + vec2(0.0, e)) - m0) / e * (0.002 + 0.008 * ruffle) * fine * fine;
  // occasional small disturbances: each slot wakes at a random spot of the
  // pond, rings out for a few seconds, then waits
  for (float k = 0.0; k < DROP_SLOTS; k++) {
    float period = 7.0 + k * 2.3;
    float cycle = t / period + k * 0.37;
    float id = floor(cycle);
    float life = fract(cycle) * period; // seconds since this slot woke
    vec2 r = vec2(hash12(vec2(id, k * 7.1)), hash12(vec2(k * 3.3, id + 1.7)));
    vec2 c = vec2(0.0, -1.0) + (r - 0.5) * vec2(19.0, 12.0);
    vec2 dv = p - c;
    float d = length(dv) + 1e-3;
    float front = life * 0.9;
    float env = exp(-abs(d - front) * 9.0) * exp(-life * 0.9) * step(life, 4.0);
    g += (dv / d) * cos((d - front) * 26.0) * env * 0.05;
  }
  // slow rings spreading under the formation, three staggered pulses
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    vec2 c = uVortex.xz + vec2(sin(fk * 2.1) * 1.4, cos(fk * 1.7) * 1.1);
    vec2 dv = p - c;
    float d = length(dv) + 1e-3;
    float life = fract(t * 0.11 + fk * 0.333);
    float front = life * 14.0;
    float env = exp(-abs(d - front) * 1.4) * (1.0 - life) * exp(-d * 0.08);
    g += (dv / d) * cos(d * 7.0 - t * 2.6) * env * 0.022;
  }
  return g;
}

void main() {
  vec2 uv = (vWorld.xz - uRect.xy) / (uRect.zw - uRect.xy);
  float depth = texture2D(tDepth, uv).r * uDepthRange.y + uDepthRange.x;
  if (depth < -0.05) discard;

  vec3 toEye = cameraPosition - vWorld;
  float eyeDist = length(toEye);
  vec3 v = toEye / eyeDist;
  // ripples finer than a pixel average out: how much of the fine detail
  // this distance and angle can still resolve
  float fine = 1.0 - smoothstep(14.0, 46.0, eyeDist / sqrt(max(v.y, 0.03) * 3.0));
  float ruffle;
  vec2 g = waveGradient(vWorld.xz, uTime, max(fine, 0.12), ruffle);
  // the shallows lie still
  g *= mix(0.35, 1.0, smoothstep(0.0, 0.45, depth));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float ndv = max(dot(n, v), 0.0);
  // Schlick's fresnel, lifted a little for the dreamlike mirror the scene
  // wants; ruffled patches mirror less and show more of the water's body
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 4.2);
  float reflectivity = clamp(0.1 + fresnel * 1.05, 0.0, 0.96) * (1.0 - 0.2 * ruffle);

  vec3 r = reflect(-v, n);
  vec3 refl;
  if (uHasReflection > 0.5) {
    vec2 uvR = vReflCoord.xy / vReflCoord.w;
    // a tilt of the surface moves the image far more along the line of
    // sight than across it: the long vertical streaks of real water
    vec2 toward = normalize(toEye.xz);
    float along = dot(n.xz, toward);
    float side = dot(n.xz, vec2(-toward.y, toward.x));
    vec2 shift = vec2(side * 0.22, along * 0.75) / max(1.0, eyeDist * 0.045);
    // roughness: the unresolved ripples smear the image down its column
    float smear = (0.004 + 0.02 * ruffle + 0.012 * (1.0 - fine)) * (0.6 + 0.4 * n.y);
    vec3 sum = vec3(0.0);
    for (int k = 0; k < 6; k++) {
      sum += min(texture2D(tReflect, uvR + shift + vec2(0.0, smear * (float(k) - 2.5) * 0.7)).rgb, vec3(4.0));
    }
    refl = sum / 6.0;
  } else {
    refl = skyColor(r, false);
    // the formation's glow, mirrored in the pond: the reflected ray runs
    // from the surface up toward the formation itself
    float align = max(dot(r, normalize(uVortex - vWorld)), 0.0);
    refl = mix(uAerial * uAerial * 0.5, refl, smoothstep(0.1, 0.27, r.y)); // the far bank
    refl += vec3(0.75, 0.35, 1.0) * pow(align, 60.0) * (0.6 + uGlow);
  }

  // into the water: light scattered back by it, over a bed that fades with
  // the slanted path through it
  float path = max(depth, 0.0) / max(refract(-v, n, 0.75).y * -1.0, 0.35);
  float murk = 1.0 - exp(-path * 2.6);
  vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 1.5, path));
  body *= uAmbSky * 0.5 + uKeyColor * 0.55 * cloudShade(vWorld) * uLightVar;
  // the formation lights the water beneath it from above
  body += (uShallow * 0.6 + 0.05) * formationLight(vWorld, vec3(0.0, 1.0, 0.0)) * (0.6 + 0.4 * murk);

  // composited over the bed the terrain already drew
  float alpha = reflectivity + (1.0 - reflectivity) * murk;
  vec3 col = (refl * reflectivity + body * (1.0 - reflectivity) * murk) / max(alpha, 1e-3);
  // the sun's glitter path: facets that happen to face it, resolved into
  // sparks up close and a soft streak far off
  vec3 h = normalize(uSunDir + v);
  float facet = max(dot(n, h), 0.0);
  float glint = pow(facet, mix(500.0, 900.0, fine)) * (1.0 + 2.5 * ruffle) + pow(facet, 70.0) * 0.12;
  col += uSunColor * glint * 1.6;
  col = applyAtmosphere(col, vWorld, 1.0);

  // a thin bright meniscus where water meets earth
  float edge = smoothstep(-0.02, 0.03, depth);
  col += uSkyMid * 0.22 * (1.0 - smoothstep(0.01, 0.07, depth)) * edge;
  gl_FragColor = vec4(col, alpha * edge);
  ${OUTPUT_GLSL}
}
`;

export function createWater(quality, shared, sky, depthTexture) {
  const width = WATER_RECT.x1 - WATER_RECT.x0;
  const depthSpan = WATER_RECT.z1 - WATER_RECT.z0;
  const geometry = new THREE.PlaneGeometry(width, depthSpan, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const textureMatrix = new THREE.Matrix4();
  const renderTarget = quality.reflection
    ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true })
    : null;

  const glow = { value: 0 };
  const material = new THREE.ShaderMaterial({
    name: "hero-water",
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms: {
      ...shared,
      ...sky,
      tReflect: { value: renderTarget ? renderTarget.texture : null },
      tDepth: { value: depthTexture },
      uTextureMatrix: { value: textureMatrix },
      uRect: { value: new THREE.Vector4(WATER_RECT.x0, WATER_RECT.z0, WATER_RECT.x1, WATER_RECT.z1) },
      uDepthRange: { value: new THREE.Vector2(DEPTH_RANGE.min, DEPTH_RANGE.max - DEPTH_RANGE.min) },
      uShallow: { value: new THREE.Color(PALETTE.waterShallow) },
      uDeep: { value: new THREE.Color(PALETTE.waterDeep) },
      uHasReflection: { value: renderTarget ? 1 : 0 },
      uVortex: { value: new THREE.Vector3(VORTEX_CENTER.x, VORTEX_CENTER.y, VORTEX_CENTER.z) },
      uGlow: glow,
    },
    defines: { SKY_OCTAVES: 2 },
    transparent: true,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "pond";
  mesh.position.set((WATER_RECT.x0 + WATER_RECT.x1) / 2, WATER_LEVEL, (WATER_RECT.z0 + WATER_RECT.z1) / 2);
  mesh.renderOrder = 1;
  mesh.updateMatrixWorld();
  geometry.computeBoundingBox();
  const worldBox = geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  worldBox.min.y -= 0.1;
  worldBox.max.y += 0.1;

  // -- planar reflection (adapted from three's Reflector, with the oblique
  // near plane clipping everything below the water) -------------------------
  const reflectionCamera = new THREE.PerspectiveCamera();
  reflectionCamera.layers.set(SCENE_LAYERS.REFLECT);
  const plane = new THREE.Plane();
  const normal = new THREE.Vector3(0, 1, 0);
  const planePoint = new THREE.Vector3(0, WATER_LEVEL, 0);
  const cameraWorld = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const target = new THREE.Vector3();
  const view = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const clipPlane = new THREE.Vector4();
  const q = new THREE.Vector4();
  const frustum = new THREE.Frustum();
  const projScreen = new THREE.Matrix4();
  const clipBias = 0.003;

  function setSize(drawWidth, drawHeight) {
    if (!renderTarget) return;
    renderTarget.setSize(
      Math.max(1, Math.round(drawWidth * quality.reflectionScale)),
      Math.max(1, Math.round(drawHeight * quality.reflectionScale)),
    );
  }

  /** Renders the reflection for `camera`; call before the main render. */
  function updateReflection(renderer, scene, camera, { before, after } = {}) {
    if (!renderTarget) return;
    projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreen);
    if (!frustum.intersectsBox(worldBox)) return;

    cameraWorld.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(planePoint, cameraWorld);
    if (view.dot(normal) > 0) return; // camera under the water: nothing to see
    view.reflect(normal).negate().add(planePoint);

    rotation.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rotation).add(cameraWorld);
    target.subVectors(planePoint, lookAt).reflect(normal).negate().add(planePoint);

    reflectionCamera.position.copy(view);
    reflectionCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    reflectionCamera.lookAt(target);
    reflectionCamera.far = camera.far;
    reflectionCamera.updateMatrixWorld();
    reflectionCamera.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(reflectionCamera.projectionMatrix);
    textureMatrix.multiply(reflectionCamera.matrixWorldInverse);

    plane.setFromNormalAndCoplanarPoint(normal, planePoint);
    plane.applyMatrix4(reflectionCamera.matrixWorldInverse);
    clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = reflectionCamera.projectionMatrix.elements;
    q.x = (Math.sign(clipPlane.x) + p[8]) / p[0];
    q.y = (Math.sign(clipPlane.y) + p[9]) / p[5];
    q.z = -1;
    q.w = (1 + p[10]) / p[14];
    clipPlane.multiplyScalar(2 / clipPlane.dot(q));
    p[2] = clipPlane.x;
    p[6] = clipPlane.y;
    p[10] = clipPlane.z + 1 - clipBias;
    p[14] = clipPlane.w;
    reflectionCamera.projectionMatrixInverse.copy(reflectionCamera.projectionMatrix).invert();

    mesh.visible = false;
    before?.(reflectionCamera);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(renderTarget);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, reflectionCamera);
    renderer.setRenderTarget(previous);
    after?.();
    mesh.visible = true;
  }

  function dispose() {
    geometry.dispose();
    material.dispose();
    renderTarget?.dispose();
  }

  return { mesh, setSize, updateReflection, glow, dispose };
}
