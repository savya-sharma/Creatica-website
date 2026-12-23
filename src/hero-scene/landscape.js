// Terrain (near detailed mesh + a far polar ring with the mountain ranges), the
// sky dome and the pond's depth map - all built from the analytic field.

import * as THREE from "three";
import { FAR_RADIUS, NEAR_SIZE, POND, WATER_LEVEL, heightAt, landHeight, patchAt } from "./field.js";
import { LIGHTING_GLSL, NOISE_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL, SKY_GLSL } from "./glsl.js";
import { PALETTE, SCENE_LAYERS } from "./config.js";

const color = (hex) => new THREE.Color(hex);

const TERRAIN_VERT = /* glsl */ `
attribute float aPatch;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vPatch;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vPatch = aPatch;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const TERRAIN_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uRose;
uniform vec3 uDry;
uniform vec3 uRock;
uniform vec3 uRockShade;
uniform vec3 uMud;
uniform vec3 uUnder;
uniform float uFogScale;
uniform float uGroundCover;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vPatch;
${NOISE_GLSL}
${LIGHTING_GLSL}

#ifdef FAR_TERRAIN
// the ranges' relief below the mesh's own detail: weathered rock, in 3D so
// it never smears down a face
float relief(vec3 p) {
  float s = 0.0, a = 0.55, f = 1.0;
  for (int i = 0; i < RELIEF_OCTAVES; i++) {
    s += a * snoise(p * f);
    a *= 0.55;
    f *= 2.17;
  }
  return s * 0.5 + 0.5;
}
#endif

void main() {
  vec3 n = normalize(vNormal);
  vec2 p = vWorld.xz;
  float dist = distance(vWorld, cameraPosition);

#ifdef FAR_TERRAIN
  // relief sized to the range it is on, so it reads at any distance
  float cell = mix(0.06, 0.017, smoothstep(120.0, 600.0, dist));
  vec3 q = vWorld * vec3(cell, cell * 1.6, cell);
  float r0 = relief(q);
  float e = 0.12;
  vec3 dr = vec3(relief(q + vec3(e, 0.0, 0.0)), relief(q + vec3(0.0, e, 0.0)), relief(q + vec3(0.0, 0.0, e))) - r0;
  float steep = smoothstep(0.05, 0.4, 1.0 - n.y);
  dr = dr / e;
  dr -= n * dot(dr, n);
  n = normalize(n - dr * mix(0.1, 0.42, steep));
  float slope = 1.0 - n.y;
  float broad = snoise(p * 0.016) * 0.5 + 0.5;
  // meadow and heath on the gentle ground, rock on faces and crests
  vec3 col = mix(uLow, uHigh, smoothstep(0.2, 0.85, broad * 0.6 + r0 * 0.4));
  col = mix(col, uRose, smoothstep(0.55, 0.8, vPatch) * 0.4);
  float rocky = clamp(smoothstep(0.16, 0.42, slope) + smoothstep(22.0, 80.0, vWorld.y) * 0.7, 0.0, 1.0);
  col = mix(col, mix(uRockShade, uRock, 0.2 + 0.45 * smoothstep(0.2, 0.85, r0)), rocky * 0.9);
  // gullies hold shade, crests catch the light
  float occlusion = mix(0.78, 1.05, smoothstep(0.25, 0.7, r0));
  // the ranges stand against the light: the key only models them
  float keyVis = cloudShade(vWorld) * 0.42;
  vec3 lit = lightSurfaceShadowed(col, n, 0.12, occlusion, keyVis);
#else
  float slope = 1.0 - n.y;
  // fine detail fades with distance (to its mean), as it would through air
  float detail = 1.0 - smoothstep(18.0, 80.0, dist);
  float broad = snoise(p * 0.11) * 0.5 + 0.5;
  // (3D noise: it lies evenly on a steep bank, where a plan view would smear)
  float fine = mix(0.5, snoise(vWorld * 1.7) * 0.5 + 0.5, detail);
  float grit = mix(0.5, snoise(vWorld * 9.0) * 0.5 + 0.5, detail * detail);
  // earth: broad tonal drift, clods and grit
  vec3 soil = mix(uMud, uLow, smoothstep(0.1, 0.9, broad * 0.4 + fine * 0.4 + grit * 0.2));
  soil = mix(soil, uDry, smoothstep(0.62, 0.84, vPatch) * 0.35);

  // the sward: the grass's own colours, so between and beyond the blades
  // the ground reads as deep grass: tussocks, and finer blades within them
  float tuft = snoise(vWorld * 4.3) * 0.5 + 0.5;
  float grain = mix(0.45, tuft * 0.55 + grit * 0.45, detail);
  vec3 sward = mix(uUnder * 0.8, uHigh, smoothstep(0.2, 1.0, grain * 0.75 + broad * 0.2) * 0.62);
  sward = mix(sward, uRose, smoothstep(0.52, 0.8, vPatch) * 0.35);
  float grassy = smoothstep(0.1, 0.34, vWorld.y + (fine - 0.5) * 0.16) * (1.0 - smoothstep(0.5, 0.72, slope));
  vec3 col = mix(soil, sward, grassy);
  // where it is too steep to root: weathered rock
  col = mix(col, mix(uRockShade, uRock, fine * 0.6 + grit * 0.4) * 0.8, smoothstep(0.5, 0.72, slope) * 0.8);
  // relief of clods and tussocks
  float e = 0.14;
  float h0 = snoise(p * 2.3);
  vec2 dh = vec2(snoise((p + vec2(e, 0.0)) * 2.3), snoise((p + vec2(0.0, e)) * 2.3)) - h0;
  n = normalize(n - vec3(dh.x, 0.0, dh.y) / e * 0.085 * detail * (1.0 - slope));

  // damp earth darkens to wet mud at the waterline and under it
  float wet = 1.0 - smoothstep(0.03, 0.3, vWorld.y + (fine - 0.5) * 0.12);
  col *= mix(1.0, 0.5, wet);
  vec3 gl = groundLight(p);
  // under the clumps little light arrives; past the last of them the sward
  // itself is the surface
  float planted = grassy * (1.0 - smoothstep(52.0, 70.0, max(abs(p.x), abs(p.y))));
  float occlusion = gl.z * mix(1.0, 1.0 - 0.58 * uGroundCover, planted);
  float keyVis = gl.x * cloudShade(vWorld) * mix(1.0, 1.0 - 0.6 * uGroundCover, planted);
  vec3 lit = lightSurfaceShadowed(col, n, 0.35, occlusion, keyVis);
  // the wet band's sheen
  vec3 v = normalize(cameraPosition - vWorld);
  float sheen = pow(1.0 - max(dot(n, v), 0.0), 4.0) * wet * step(0.0, vWorld.y);
  lit += mix(uSkyMid, uSunColor, pow(max(dot(-v, uSunDir), 0.0), 6.0)) * sheen * 0.35 * mix(0.4, 1.0, grit);
#endif
  lit += col * formationLight(vWorld, n);
  lit = applyAtmosphere(lit, vWorld, uFogScale);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

/** The near terrain: exactly the shared height grid's vertices. */
function nearGeometry(segments, grid) {
  const geometry = new THREE.PlaneGeometry(NEAR_SIZE, NEAR_SIZE, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  geometry.deleteAttribute("uv");
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, grid.heights[i]);
  geometry.setAttribute("aPatch", new THREE.BufferAttribute(grid.patches, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The far terrain: a polar grid whose rings widen with distance, so a facet
 * covers about the same angle on screen whether it is on the foothills or on
 * the last range - crisp crests everywhere for a fraction of a square
 * grid's vertices.
 */
function* farGeometry(spokes, rings) {
  const inner = NEAR_SIZE / 2 - 14;
  const half = NEAR_SIZE / 2;
  const positions = new Float32Array(spokes * (rings + 1) * 3);
  const patches = new Float32Array(spokes * (rings + 1));
  const indices = new Uint32Array(spokes * rings * 6);
  let v = 0;
  let n = 0;
  for (let j = 0; j <= rings; j++) {
    const r = inner * Math.pow(FAR_RADIUS / inner, j / rings);
    for (let i = 0; i < spokes; i++, v++) {
      const a = (i / spokes) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // under the near terrain the far mesh drops away, so the two never
      // z-fight; at the near mesh's edge they meet at the same height
      const edge = Math.max(Math.abs(x), Math.abs(z));
      const inside = 1 - Math.min(1, Math.max(0, (edge - (half - 6)) / 6));
      positions[v * 3] = x;
      positions[v * 3 + 1] = landHeight(x, z) - 3 * inside;
      positions[v * 3 + 2] = z;
      patches[v] = patchAt(x, z);
      if (j === rings) continue;
      const right = j * spokes + ((i + 1) % spokes);
      indices.set([v, right, v + spokes, v + spokes, right, right + spokes], n);
      n += 6;
    }
    yield;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aPatch", new THREE.BufferAttribute(patches, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** @param grid - createHeightGrid(NEAR_SIZE, quality.terrainSegments) */
export function* createTerrain(quality, shared, grid) {
  const uniforms = {
    ...shared,
    uLow: { value: color(PALETTE.terrainLow) },
    uHigh: { value: color(PALETTE.terrainHigh) },
    uRose: { value: color(PALETTE.terrainRose) },
    uDry: { value: color(PALETTE.terrainDry) },
    uRock: { value: color(PALETTE.rock) },
    uRockShade: { value: color(PALETTE.rockShade) },
    uMud: { value: color(PALETTE.mud) },
    uGroundCover: { value: quality.groundCover },
    uUnder: { value: color(PALETTE.undergrowth) },
  };
  const nearMaterial = new THREE.ShaderMaterial({
    name: "hero-terrain-near",
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: { ...uniforms, uFogScale: { value: 1 } },
  });
  // the same shader with the ranges' rock relief instead of the ground's
  const farMaterial = new THREE.ShaderMaterial({
    name: "hero-terrain-far",
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms: { ...uniforms, uFogScale: { value: 1 } },
    defines: { FAR_TERRAIN: 1, RELIEF_OCTAVES: quality.reliefOctaves },
  });

  const near = new THREE.Mesh(nearGeometry(quality.terrainSegments, grid), nearMaterial);
  near.name = "terrain-near";
  yield;
  const far = new THREE.Mesh(yield* farGeometry(quality.farSpokes, quality.farRings), farMaterial);
  far.name = "terrain-far";
  for (const mesh of [near, far]) {
    mesh.layers.enable(SCENE_LAYERS.REFLECT);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
  }
  return { near, far, materials: [nearMaterial, farMaterial] };
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // direction only: the dome follows whichever camera draws it (the main
  // one or the reflection's), pinned to the far plane
  vec4 view = viewMatrix * vec4(position, 0.0);
  gl_Position = projectionMatrix * vec4(view.xyz, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}
`;

const SKY_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
varying vec3 vDir;
${NOISE_GLSL}
${LIGHTING_GLSL}
${SKY_GLSL}
void main() {
  vec3 dir = normalize(vDir);
  gl_FragColor = vec4(skyColor(dir, true), 1.0);
  ${OUTPUT_GLSL}
}
`;

export function skyUniforms() {
  return {
    uSkyTop: { value: color(PALETTE.skyTop) },
    uSkyMid: { value: color(PALETTE.skyMid) },
    uSkyHorizon: { value: color(PALETTE.skyHorizon) },
    uCloud: { value: color(PALETTE.cloud) },
    uCloudLit: { value: color(PALETTE.cloudLit) },
  };
}

export function createSky(quality, shared, sky) {
  const material = new THREE.ShaderMaterial({
    name: "hero-sky",
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: { ...shared, ...sky },
    defines: { SKY_OCTAVES: quality.skyOctaves },
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material);
  mesh.name = "sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.layers.enable(SCENE_LAYERS.REFLECT);
  return mesh;
}

// the water plane's extent: the pond plus room for its wobbling shore
export const WATER_RECT = {
  x0: POND.x - POND.rx * 1.45,
  x1: POND.x + POND.rx * 1.45,
  z0: POND.z - POND.rz * 1.45,
  z1: POND.z + POND.rz * 1.45,
};

export const DEPTH_RANGE = { min: -0.5, max: 2 };

/**
 * Water depth over the water plane, baked once from the field: the water
 * shader reads it for shallow/deep colour and a soft shoreline.
 */
export function* createDepthTexture(resolution = 256) {
  // resolution is given for a 14 m-wide basin: a wider one gets more texels,
  // so the soft shoreline keeps the same sharpness
  const w = Math.round(resolution * (POND.rx / 14));
  const h = Math.round(w * ((WATER_RECT.z1 - WATER_RECT.z0) / (WATER_RECT.x1 - WATER_RECT.x0)));
  const data = new Uint8Array(w * h);
  const span = DEPTH_RANGE.max - DEPTH_RANGE.min;
  for (let j = 0; j < h; j++) {
    // row 0 is texture v = 0, which the water maps to WATER_RECT.z0
    const z = WATER_RECT.z0 + ((j + 0.5) / h) * (WATER_RECT.z1 - WATER_RECT.z0);
    for (let i = 0; i < w; i++) {
      const x = WATER_RECT.x0 + ((i + 0.5) / w) * (WATER_RECT.x1 - WATER_RECT.x0);
      const depth = WATER_LEVEL - heightAt(x, z);
      data[j * w + i] = Math.round(Math.min(1, Math.max(0, (depth - DEPTH_RANGE.min) / span)) * 255);
    }
    yield;
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}
