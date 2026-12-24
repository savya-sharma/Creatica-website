// The meadow: dense ornamental grass growing in fountain-shaped clumps, low
// shrubs and bushes growing in and out of it (bushes.js), and the white
// star lilies floating on the pond.
//
// Grass: every instance is one clump - many long, narrow, tapered blades
// rising from a tight crown and arching outward, the outer blades leaning
// further and drooping more. Clumps differ in size, height, openness and
// how many blades they carry; each blade has its own length, arc, tone and
// translucency. Per instance only 32 bytes (root + yaw, height, blade width,
// tone, seed) in an InstancedBufferGeometry per chunk; the clump geometry
// is shared.
//
// The grass's wind is computed per vertex on the GPU (glsl.js windBend /
// bendArc): each clump feels it with its own delay and strength, eases back
// after a gust, and bends as an arc from its planted base; every blade adds
// its own flutter on top.
//
// Spatial partitioning: the meadow is a grid of square chunks, each its own
// mesh with a bounding sphere, so three's frustum culling drops whole chunks
// off screen. updateLod() then, per visible chunk, by distance:
//   - lowers the instance count (instances are generated in random order,
//     so any prefix is an even random subset: thinning never clumps or pops)
//   - draws only the first few blades of every clump (the index buffer is
//     ordered blade by blade, the tallest first, so this is a draw range)
// and the vertex shader widens far blades, so the thinned meadow keeps its
// cover. Placement reads the shared height grid (the near
// terrain's own vertices), never the analytic field per blade.

import * as THREE from "three";
import { NEAR_SIZE, POND, WATER_LEVEL } from "./field.js";
import { createRandom, createSimplex2D } from "./noise.js";
import { LIGHTING_GLSL, NOISE_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL, WIND_GLSL } from "./glsl.js";
import { PALETTE, SCENE_LAYERS } from "./config.js";
import { createBushes } from "./bushes.js";

const MEADOW_REACH = NEAR_SIZE / 2 - 2;
// a blade: four rows of two vertices and a pointed tip = 9 vertices, 7 tris
const BLADE_ROWS = [
  [0, 0.5],
  [0.3, 0.46],
  [0.58, 0.36],
  [0.82, 0.2],
];
const BLADE_INDICES = 21;
const FAR_BLADES = 3; // blades a distant clump keeps

// ---------------------------------------------------------------------------
// geometry

/**
 * A fountain-shaped clump of `blades` blades. Blade 0 is the tallest and most
 * upright; later blades lean further out and droop more. Attributes:
 *   position - blade-local: x in widths, y = height along the blade (0..1),
 *              z = outward arc, in blade lengths
 *   aBlade   - yaw (outward), lean, seed, index / blades
 *   aMisc    - root offset x, z (metres), -, length factor
 */
function createClumpGeometry(blades, seed) {
  const random = createRandom(seed);
  const positions = [];
  const blade = [];
  const misc = [];
  const indices = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let b = 0; b < blades; b++) {
    const order = b / Math.max(1, blades - 1); // 0 = centre, 1 = outermost
    // irregular placement around a tight crown
    const a = b * golden + (random() - 0.5) * 1.1;
    const r = 0.008 + order * 0.045 * (0.6 + random() * 0.8);
    const ox = Math.cos(a) * r;
    const oz = Math.sin(a) * r;
    // facing outward: the shader's rotation takes blade +z to (sin yaw, cos yaw)
    const yaw = Math.PI / 2 - a + (random() - 0.5) * 0.7;
    const lean = 0.08 + Math.pow(order, 0.8) * 0.95 + (random() - 0.5) * 0.18;
    const arc = 0.1 + order * 0.48 + random() * 0.12; // outer blades droop
    const length = (1.08 - order * 0.34) * (0.85 + random() * 0.3);
    const bladeSeed = random();
    const base = positions.length / 3;
    const push = (x, y, z) => {
      positions.push(x, y, z);
      blade.push(yaw, lean, bladeSeed, order);
      misc.push(ox, oz, 0, length);
    };
    for (const [y, half] of BLADE_ROWS) {
      const z = arc * y * y;
      push(-half, y, z);
      push(half, y, z);
    }
    push(0, 1, arc);
    for (let row = 0; row < BLADE_ROWS.length - 1; row++) {
      const i = base + row * 2;
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
    const last = base + (BLADE_ROWS.length - 1) * 2;
    indices.push(last, last + 1, last + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aBlade", new THREE.Float32BufferAttribute(blade, 4));
  geometry.setAttribute("aMisc", new THREE.Float32BufferAttribute(misc, 4));
  geometry.setIndex(indices);
  return geometry;
}

/** A flat star lily lying on the water, with a raised centre. */
function createLilyGeometry() {
  const petals = 9;
  const positions = [0, 0.05, 0];
  const shade = [1];
  for (let i = 0; i < petals * 2; i++) {
    const a = (i / (petals * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 1 : 0.34;
    positions.push(Math.cos(a) * r, i % 2 === 0 ? 0.12 : 0.02, Math.sin(a) * r);
    shade.push(i % 2 === 0 ? 0.85 : 0.7);
  }
  const indices = [];
  for (let i = 1; i <= petals * 2; i++) {
    indices.push(0, i, (i % (petals * 2)) + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aShade", new THREE.Float32BufferAttribute(shade, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

// ---------------------------------------------------------------------------
// shaders

const GRASS_VERT = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
${WIND_GLSL}
${LIGHTING_GLSL}
attribute vec4 aBlade;  // yaw, lean, seed, order (0 centre .. 1 outermost)
attribute vec4 aMisc;   // offset x, offset z, -, length factor
attribute vec4 aRoot;   // per clump: x, y, z, yaw
attribute vec4 aParams; // per clump: height, blade width, tone (+10 = dry), seed
uniform vec3 uTips[6];
uniform vec3 uDry;
uniform vec3 uCool;
uniform vec2 uLod;
uniform vec3 uDetail; // far clumps' outer blades fade out: from, to (m), first fading order
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTip;
varying vec3 vLight; // key visibility x cloud, sun visibility, occlusion
varying float vY;
varying float vGust;
varying float vGreen;
varying float vTrans;
varying float vX;
varying float vSeed;

vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }

void main() {
  float y01 = position.y;
  float rand = aParams.w;
  float bseed = fract(aBlade.z + rand * 7.31);
  float order = aBlade.w;
  // per clump: how open the fountain is, how full, how it answers the wind
  float openness = 0.75 + 0.55 * fract(rand * 13.17);
  float fullness = 0.62 + 0.38 * fract(rand * 5.71);
  float delay = fract(rand * 3.93) * 1.6;
  float response = 0.75 + 0.5 * fract(rand * 9.37);

  vec3 root = aRoot.xyz;
  float dist = distance(root, cameraPosition);
  float far = smoothstep(uLod.x, uLod.y, dist);
  // sparser clumps drop their outer blades (collapsed, never drawn)
  float keep = step(order, fullness + 0.001);
  // toward the distance where a chunk drops to its few central blades, the
  // outer ones sink away gradually first, so the switch is never seen
  keep *= 1.0 - step(uDetail.z, order) * smoothstep(uDetail.x, uDetail.y, dist);
  float h = aParams.x * aMisc.w * (0.86 + 0.28 * bseed) * keep * (1.0 - 0.15 * far);
  float w = aParams.y * (1.0 + 2.4 * far);

  // the blade, in its own frame: tapered, arched outward
  vec3 b = vec3(position.x * w, y01 * h, position.z * h);
  float lean = aBlade.y * openness;
  b.yz = vec2(b.y * cos(lean) - b.z * sin(lean), b.y * sin(lean) + b.z * cos(lean));
  b.xz = rot(b.xz, aBlade.x);
  b.xz = rot(b.xz, aRoot.w);
  vec2 offset = rot(aMisc.xy, aRoot.w);
  vec3 bladeRoot = root + vec3(offset.x, 0.0, offset.y);
  vec3 world = bladeRoot + b;

  // the clump's lean in the wind (taller clumps catch more of it)...
  float gust;
  vec2 bend = windBend(root.xz, delay, response * mix(0.8, 1.2, smoothstep(0.35, 1.1, aParams.x)), gust);
  // ...and each blade's own flutter: along and across the wind, at its own
  // rate, livelier in a gust, so neighbouring blades never move together
  vec2 across = vec2(-uWindDir.y, uWindDir.x);
  float t = uTime;
  float flutter = sin(t * (2.6 + bseed * 2.2) + bseed * 6.2831) * (0.05 + 0.16 * gust)
                + sin(t * (6.1 + bseed * 3.0) + bseed * 17.0) * 0.025;
  bend += uWindDir * flutter * uWind + across * sin(t * (1.7 + bseed) + bseed * 11.0) * (0.03 + 0.08 * gust) * uWind;
  // outer, drooping blades are more pliant than the upright centre
  bend *= 0.85 + 0.35 * order;
  world = bendArc(world, y01, h, bend);

  vWorld = world;
  // a rounded cross-section: the normal turns toward each edge
  vec3 face = vec3(0.0, 0.0, 1.0);
  face.yz = vec2(-sin(lean), cos(lean));
  vec3 side = vec3(1.0, 0.0, 0.0);
  float edge = sign(position.x) * step(1e-4, abs(position.x));
  vec3 n = normalize(face + side * edge * 0.55);
  n.xz = rot(rot(n.xz, aBlade.x), aRoot.w);
  // lit partly as the meadow's surface, so the field reads as a whole
  // (more so with distance, where single blades are no longer seen)
  vNormal = normalize(mix(n, vec3(0.0, 1.0, 0.0), mix(0.3, 0.6, smoothstep(12.0, 50.0, dist))));

  // tone: the clump's palette pick, varied per blade, the odd cooler blade,
  // dry straw-coloured clumps
  int idx = int(mod(aParams.z, 10.0));
  vec3 tip = uTips[idx] * (0.62 + 0.62 * bseed) * (0.82 + 0.32 * fract(rand * 17.3));
  tip = mix(tip, uCool, step(0.88, fract(bseed * 13.7 + rand)) * 0.55);
  float dry = step(9.5, aParams.z);
  tip = mix(tip, uDry * (0.88 + 0.24 * bseed), dry * (0.6 + 0.4 * fract(bseed * 3.3)));
  vTip = tip;
  vX = edge;
  vSeed = bseed;
  vY = y01;
  vGust = gust;
  vGreen = fract(bseed * 5.13) * (1.0 - dry);
  // some blades are thinner and let more light through
  vTrans = 0.35 + 0.65 * step(0.5, fract(bseed * 7.1));
  vec3 g = groundLight(root.xz);
  vLight = vec3(g.x * cloudShade(root), g.y, g.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const GRASS_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
uniform vec3 uRoot;
uniform vec3 uGreen;
uniform vec3 uDry;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTip;
varying vec3 vLight;
varying float vY;
varying float vGust;
varying float vGreen;
varying float vTrans;
varying float vX;
varying float vSeed;
${LIGHTING_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = normalize(mix(-n, vec3(0.0, 1.0, 0.0), 0.5));
  // near-black violet at the crown, a muted green undertone low on some
  // blades, the clump's own colour above, weathered straw at some tips
  vec3 root = mix(uRoot, uGreen, vGreen * 0.6);
  vec3 col = mix(root, vTip, smoothstep(0.0, 0.72, vY));
  col = mix(col, uDry, smoothstep(0.7, 1.0, vY) * step(0.7, vSeed) * 0.5);
  // the folded midrib: one half of the blade a shade deeper than the other
  col *= 1.0 + 0.16 * vX * smoothstep(1.0, 0.4, vY);
  col *= 1.0 + vGust * 0.14 * vY;
  // dense clumps shade their own lower blades; the ground's occlusion
  float occlusion = mix(0.12, 1.05, smoothstep(0.0, 0.8, vY)) * mix(vLight.z, 1.0, vY * 0.4);
  float keyIn = mix(0.25, 1.0, smoothstep(0.05, 0.65, vY)) * vLight.x;
  vec3 lit = lightSurfaceShadowed(col, n, 0.4, occlusion, keyIn);
  vec3 v = normalize(vWorld - cameraPosition);
  // a satin sheen along the blade's face where it catches the key
  vec3 h = normalize(uKeyDir - v);
  lit += uKeyColor * pow(max(dot(n, h), 0.0), 22.0) * 0.1 * keyIn * smoothstep(0.3, 0.8, vY) * uLightVar;
  // thin blades glow when the low sun is behind them, tips most
  float back = pow(max(dot(v, uSunDir), 0.0), 4.0);
  lit += uSunColor * (vTip * 0.85 + 0.12) * back * 1.15 * vTrans * smoothstep(0.25, 1.0, vY) * vLight.y * uLightVar;
  lit += col * formationLight(vWorld, vec3(0.0, 1.0, 0.0)) * smoothstep(0.0, 0.7, vY);
  lit *= mix(0.4, 1.0, stageLight(vWorld));
  lit = applyAtmosphere(lit, vWorld, 1.0);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

const LILY_VERT = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
attribute float aShade;
varying vec3 vWorld;
varying vec3 vColor;
varying float vShade;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  // bobbing on the ripples, rocked a little more when a gust crosses
  world.y += sin(uTime * 0.9 + root.x * 1.3 + root.z * 0.7) * 0.012;
  world.xz += uWindDir * sin(uTime * 0.6 + root.x) * 0.02;
  vWorld = world.xyz;
  vColor = instanceColor;
  vShade = aShade;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const LILY_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
varying vec3 vWorld;
varying vec3 vColor;
varying float vShade;
${LIGHTING_GLSL}
void main() {
  vec3 col = vColor * mix(0.92, 1.05, vShade);
  vec3 lit = lightSurface(col, vec3(0.0, 1.0, 0.0), 1.0, 1.0) * 1.08;
  lit = applyAtmosphere(lit, vWorld, 1.0);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

// ---------------------------------------------------------------------------
// placement

/** Rocks bucketed into the chunk grid, so placement only checks nearby ones. */
function createRockGrid(rocks, chunkSize, cellsPerSide, origin) {
  const buckets = Array.from({ length: cellsPerSide * cellsPerSide }, () => []);
  for (const rock of rocks) {
    const r = Math.max(rock.sx, rock.sz) * 1.5;
    const i0 = Math.max(0, Math.floor((rock.x - r - origin) / chunkSize));
    const i1 = Math.min(cellsPerSide - 1, Math.floor((rock.x + r - origin) / chunkSize));
    const j0 = Math.max(0, Math.floor((rock.z - r - origin) / chunkSize));
    const j1 = Math.min(cellsPerSide - 1, Math.floor((rock.z + r - origin) / chunkSize));
    const c = Math.cos(rock.yaw);
    const s = Math.sin(rock.yaw);
    const entry = { x: rock.x, z: rock.z, c, s, ax: rock.sx * 0.73, az: rock.sz * 0.73 };
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * cellsPerSide + i].push(entry);
  }
  return buckets;
}

/**
 * The smallest normalised distance to a rock's footprint ellipse: < 1 is
 * under the rock; just above 1 is its foot, where taller clumps gather.
 */
function rockFoot(bucket, x, z) {
  let best = Infinity;
  for (let k = 0; k < bucket.length; k++) {
    const r = bucket[k];
    const dx = x - r.x;
    const dz = z - r.z;
    const lx = (r.c * dx - r.s * dz) / r.ax;
    const lz = (r.s * dx + r.c * dz) / r.az;
    const d = lx * lx + lz * lz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// clumps per square metre, relative to the tier's density: full around the
// pond, thinning toward the meadow's edge (where the haze takes over)
function densityFalloff(x, z) {
  const r = Math.hypot(x - POND.x, z - POND.z);
  return 1 - 0.68 * Math.min(1, Math.max(0, (r - 24) / 36));
}

// the ground's true area under a chunk relative to its plan: hillsides carry
// as many clumps per square metre of slope as level ground does
function slopeArea(grid, x0, z0, size) {
  const steps = 6;
  const d = size / steps;
  let sum = 0;
  for (let j = 0; j < steps; j++) {
    for (let i = 0; i < steps; i++) {
      const x = x0 + i * d;
      const z = z0 + j * d;
      const h = grid.height(x, z);
      sum += Math.hypot(1, (grid.height(x + d, z) - h) / d, (grid.height(x, z + d) - h) / d);
    }
  }
  return Math.min(2.4, Math.pow(sum / (steps * steps), 2.8));
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * @param grid - createHeightGrid() of the near terrain
 * @param rocks - rockLayout()
 * @param pathPoints - points along the camera path: tall grass stays clear
 * @param bushes - bushLayout(): grass clears only their inner half and
 *   grows up around their edges
 * @param anisotropy - texture filtering for the shrubs' leaf and bark maps
 */
export function* createVegetation(quality, shared, rocks, grid, pathPoints, bushes = [], anisotropy = 4) {
  const random = createRandom(77);
  const nCluster = createSimplex2D(141);
  const nTall = createSimplex2D(173);
  const nTone = createSimplex2D(209);
  const chunkSize = quality.chunkSize;
  const cellsPerSide = Math.ceil((MEADOW_REACH * 2) / chunkSize);
  const origin = -(cellsPerSide * chunkSize) / 2;
  const rockGrid = createRockGrid(rocks, chunkSize, cellsPerSide, origin);
  // bushes: the grass keeps clear of only their inner half, and grows
  // shorter toward them, so clumps skirt and overlap their lower edge
  // without hiding them (a tier with sparser shrubs, whose foliage hides
  // less of the soil, clears less: config.js bushClearance)
  const clear = quality.bushClearance ?? 0.65;
  const bushFootprints = bushes.map((b) => ({ x: b.x, z: b.z, yaw: b.yaw, sx: b.rx * clear, sz: b.rz * clear }));
  const bushGrid = createRockGrid(bushFootprints, chunkSize, cellsPerSide, origin);

  const clumpBlades = quality.clumpBlades;
  const clumpGeometry = createClumpGeometry(clumpBlades, 9);
  const lilyGeometry = createLilyGeometry();

  const grassMaterial = new THREE.ShaderMaterial({
    name: "hero-grass",
    vertexShader: GRASS_VERT,
    fragmentShader: GRASS_FRAG,
    uniforms: {
      ...shared,
      uRoot: { value: new THREE.Color(PALETTE.grassRoot) },
      uGreen: { value: new THREE.Color(PALETTE.grassGreen) },
      uTips: { value: PALETTE.grassTips.map((hex) => new THREE.Color(hex)) },
      uDry: { value: new THREE.Color(PALETTE.grassDry) },
      uCool: { value: new THREE.Color(PALETTE.grassCool) },
      uLod: { value: new THREE.Vector2(quality.lodNear, quality.lodFar) },
      uDetail: { value: new THREE.Vector3(1e4, 1e4 + 1, 2) },
    },
    side: THREE.DoubleSide,
  });
  const lilyMaterial = new THREE.ShaderMaterial({
    name: "hero-lily",
    vertexShader: LILY_VERT,
    fragmentShader: LILY_FRAG,
    uniforms: { ...shared },
    side: THREE.DoubleSide,
  });

  const group = new THREE.Group();
  group.name = "vegetation";
  const chunks = [];
  const chunkGeometries = [];

  // the camera path's points, bucketed like the rocks
  const pathBuckets = Array.from({ length: cellsPerSide * cellsPerSide }, () => []);
  for (const point of pathPoints) {
    const i0 = Math.max(0, Math.floor((point.x - 4 - origin) / chunkSize));
    const i1 = Math.min(cellsPerSide - 1, Math.floor((point.x + 4 - origin) / chunkSize));
    const j0 = Math.max(0, Math.floor((point.z - 4 - origin) / chunkSize));
    const j1 = Math.min(cellsPerSide - 1, Math.floor((point.z + 4 - origin) / chunkSize));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) pathBuckets[j * cellsPerSide + i].push(point);
  }
  // the tallest a clump at (x, z) on ground y may grow under the camera path
  const headroom = (bucket, x, y, z) => {
    let max = Infinity;
    for (let k = 0; k < bucket.length; k++) {
      const p = bucket[k];
      if (Math.hypot(p.x - x, p.z - z) < 3.2) max = Math.min(max, p.y - y - 0.95);
    }
    return max;
  };

  let grassBudget = quality.grassCap;
  const half = MEADOW_REACH;
  // from the pond outward: should the budget ever run out, it is the
  // farthest ground that goes without
  const cells = Array.from({ length: cellsPerSide * cellsPerSide }, (_, cell) => {
    const i = cell % cellsPerSide;
    const j = Math.floor(cell / cellsPerSide);
    return { cell, i, j, r: Math.hypot(origin + (i + 0.5) * chunkSize - POND.x, origin + (j + 0.5) * chunkSize - POND.z) };
  }).sort((a, b) => a.r - b.r);
  yield;
  for (const { cell, i, j } of cells) {
    yield;
    const x0 = origin + i * chunkSize;
    const z0 = origin + j * chunkSize;
    const cx = x0 + chunkSize / 2;
    const cz = z0 + chunkSize / 2;
    const bucket = rockGrid[cell];
    const pathBucket = pathBuckets[cell];

    const target = Math.min(grassBudget, Math.round(chunkSize * chunkSize * quality.grassPerSqm * densityFalloff(cx, cz) * slopeArea(grid, x0, z0, chunkSize)));
    const roots = new Float32Array(target * 4);
    const params = new Float32Array(target * 4);
    let count = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let attempt = 0; attempt < target * 1.9 && count < target; attempt++) {
      const x = x0 + random() * chunkSize;
      const z = z0 + random() * chunkSize;
      if (Math.max(Math.abs(x), Math.abs(z)) > half) continue;
      const y = grid.height(x, z);
      // sedge stands right at the waterline, a little of it in the shallows
      if (y < WATER_LEVEL - 0.05) continue;
      if (y < 0.1 && random() > 0.25 + (y + 0.05) * 5) continue;
      // clustered growth with natural gaps
      const cluster = nCluster(x * 0.21, z * 0.21) * 0.7 + nCluster(x * 0.6 + 9, z * 0.6) * 0.3;
      if (random() > (cluster < -0.5 ? 0.14 : 0.42 + 0.58 * Math.min(1, (cluster + 0.5) / 0.75))) continue;
      const foot = rockFoot(bucket, x, z);
      if (foot < 1) continue;
      const shrub = rockFoot(bushGrid[cell], x, z);
      if (shrub < 1) continue;

      const patch = grid.patch(x, z);
      const dry = patch > 0.64 && random() < (patch - 0.64) * 2.4;
      const shore = Math.min(1, Math.max(0, (y + 0.05) / 0.45));
      // clump sizes: mostly medium, some small, a few large fountains
      const size = random();
      let height = (size < 0.25 ? 0.32 + random() * 0.18 : size < 0.9 ? 0.48 + random() * 0.3 : 0.8 + random() * 0.3);
      height *= (dry ? 0.85 : 1) * (0.68 + 0.32 * shore);
      // taller grass in some swathes, and around the rocks' feet
      const tall = Math.max(0, nTall(x * 0.06, z * 0.06) - 0.3) * 0.75;
      height *= 1 + tall + (foot < 1.45 ? 0.35 * (1.45 - foot) / 0.45 : 0);
      // short skirts of grass around the bushes
      height *= 0.45 + 0.55 * Math.min(1, Math.max(0, (shrub - 1) / 1.3));
      height = Math.min(height, Math.max(0.22, headroom(pathBucket, x, y, z)));
      const width = (0.014 + random() * 0.01) * (quality.bladeWidth ?? 1);

      // swathes of colour drift across the meadow, cool to warm, each clump
      // straying a little from its neighbours
      const swathe = 0.5 + 0.36 * nTone(x * 0.045, z * 0.045) + 0.2 * nTone(x * 0.15 + 5, z * 0.15);
      const tone = Math.min(5, Math.max(0, Math.floor((swathe + (random() - 0.5) * 0.42) * 6)));
      roots[count * 4] = x;
      roots[count * 4 + 1] = y - 0.03;
      roots[count * 4 + 2] = z;
      roots[count * 4 + 3] = random() * Math.PI * 2;
      params[count * 4] = height;
      params[count * 4 + 1] = width;
      params[count * 4 + 2] = tone + (dry ? 10 : 0);
      params[count * 4 + 3] = random();
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y + height * 1.3);
      count++;
    }
    grassBudget -= count;

    let grass = null;
    if (count > 0) {
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(clumpGeometry.index);
      for (const name of ["position", "aBlade", "aMisc"]) geometry.setAttribute(name, clumpGeometry.attributes[name]);
      geometry.setAttribute("aRoot", new THREE.InstancedBufferAttribute(roots.subarray(0, count * 4), 4));
      geometry.setAttribute("aParams", new THREE.InstancedBufferAttribute(params.subarray(0, count * 4), 4));
      geometry.instanceCount = count;
      const cy = (minY + maxY) / 2;
      geometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(cx, cy, cz),
        Math.hypot(chunkSize * 0.72, (maxY - minY) / 2) + 1.4, // + wind sway
      );
      chunkGeometries.push(geometry);
      grass = new THREE.Mesh(geometry, grassMaterial);
      grass.name = `grass-${i}-${j}`;
      grass.matrixAutoUpdate = false;
      // the clumps round the pond are mirrored in it
      if (quality.reflectGrass > 0 && Math.hypot(cx - POND.x, cz - POND.z) < 44) grass.layers.enable(SCENE_LAYERS.REFLECT);
      group.add(grass);
    }

    if (grass) {
      chunks.push({ center: new THREE.Vector3(cx, grid.height(cx, cz), cz), grass, grassCapacity: count });
    }
  }

  yield;
  const lilies = createLilies(quality, lilyGeometry, lilyMaterial, random, grid);
  group.add(lilies);
  yield;
  const shrubs = yield* createBushes(quality, shared, bushes, grid, anisotropy);
  yield;
  group.add(shrubs.group);

  const lastCamera = new THREE.Vector3(Infinity, 0, 0);
  const fullClump = clumpBlades * BLADE_INDICES;
  const farClump = Math.min(FAR_BLADES, clumpBlades) * BLADE_INDICES;
  let lastFill = null;
  /**
   * Distance-based visibility, density and clump detail for every chunk.
   * @param fill - a fixed view's own density reach ({ near, far } in metres,
   *   config.js CONTACT_VIEW_CLOSE.grass), or null for the tier's: the
   *   clumps a chunk draws by distance. Its blade detail stays the tier's.
   */
  function updateLod(cameraPosition, force = false, fill = null) {
    // nothing to re-evaluate unless the camera actually moved
    if (!force && fill === lastFill && lastCamera.distanceToSquared(cameraPosition) < 0.25) return;
    lastCamera.copy(cameraPosition);
    lastFill = fill;
    shrubs.updateLod(cameraPosition);
    const { lodNear, lodFar } = quality;
    const fillNear = Math.max(lodNear, fill?.near ?? 0);
    const fillFar = Math.max(fillNear + 1, lodFar, fill?.far ?? 0);
    const detailSwitch = lodNear + (lodFar - lodNear) * 0.3;
    // every clump of a chunk past the switch is already down to its central
    // blades: the fade ends a chunk's half-diagonal before it
    const fadeEnd = Math.max(1, detailSwitch - chunkSize * 0.75);
    grassMaterial.uniforms.uDetail.value.set(Math.max(0, fadeEnd - 10), fadeEnd, (Math.min(FAR_BLADES, clumpBlades) - 0.5) / Math.max(1, clumpBlades - 1));
    grassMaterial.uniforms.uLod.value.set(lodNear, lodFar);
    for (let k = 0; k < chunks.length; k++) {
      const chunk = chunks[k];
      const dist = chunk.center.distanceTo(cameraPosition);
      const visible = dist < fillFar + chunkSize;
      const t = Math.min(1, Math.max(0, (dist - fillNear) / (fillFar - fillNear)));
      // full density close by, falling off quickly, ~10% at the far limit
      const density = 0.1 + 0.9 * Math.pow(1 - t, 1.6);
      if (chunk.grass) {
        chunk.grass.visible = visible;
        const geometry = chunk.grass.geometry;
        geometry.instanceCount = Math.max(1, Math.round(chunk.grassCapacity * density));
        geometry.setDrawRange(0, dist > detailSwitch ? farClump : fullClump);
      }
    }
  }

  // the pond's reflection draws a thinned share of the shore's clumps, each
  // down to its few central blades: enough to texture the mirrored bank
  const mirrored = chunks.filter((c) => c.grass.layers.isEnabled(SCENE_LAYERS.REFLECT));
  const reflection = {
    before() {
      for (const { grass } of mirrored) {
        const { geometry } = grass;
        geometry.userData.main = [geometry.instanceCount, geometry.drawRange.count];
        geometry.instanceCount = Math.max(1, Math.round(geometry.instanceCount * quality.reflectGrass));
        geometry.setDrawRange(0, farClump);
      }
      shrubs.thin(quality.reflectGrass);
    },
    after() {
      shrubs.thin(1);
      for (const { grass } of mirrored) {
        const [count, range] = grass.geometry.userData.main;
        grass.geometry.instanceCount = count;
        grass.geometry.setDrawRange(0, range);
      }
    },
  };

  return {
    group,
    chunks,
    lilies,
    reflection,
    bushes: shrubs.meshes,
    shrubs,
    updateLod,
    bladesPerClump: clumpBlades,
    // the shrubs' leaf and bark maps (the first frame waits for them a while)
    ready: shrubs.ready,
    dispose: shrubs.dispose,
    geometries: [clumpGeometry, lilyGeometry, ...chunkGeometries, ...shrubs.geometries],
    materials: [grassMaterial, ...shrubs.materials, lilyMaterial],
  };
}

function createLilies(quality, geometry, material, random, grid) {
  const spots = [];
  const clusters = Math.max(6, Math.round(quality.lilyCount / 11));
  for (let c = 0; c < clusters * 6 && spots.length < quality.lilyCount; c++) {
    const a = random() * Math.PI * 2;
    const r = 0.25 + random() * 0.7;
    const cx = POND.x + Math.cos(a) * POND.rx * r;
    const cz = POND.z + Math.sin(a) * POND.rz * r;
    // the water under the formation stays clear for its reflection
    if (Math.hypot(cx, cz + 2) < 4.2) continue;
    const n = 4 + Math.floor(random() * 12);
    for (let k = 0; k < n && spots.length < quality.lilyCount; k++) {
      const x = cx + (random() - 0.5) * 4.2;
      const z = cz + (random() - 0.5) * 3.2;
      if (WATER_LEVEL - grid.height(x, z) < 0.14) continue;
      if (Math.hypot(x, z + 2) < 3.6) continue;
      spots.push([x, z]);
    }
  }
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, spots.length));
  mesh.name = "lilies";
  const white = new THREE.Color("#fdf7fb");
  const blush = new THREE.Color("#f6dcef");
  spots.forEach(([x, z], k) => {
    const s = 0.08 + random() * 0.12;
    _q.setFromEuler(_e.set((random() - 0.5) * 0.12, random() * Math.PI, (random() - 0.5) * 0.12));
    _p.set(x, WATER_LEVEL + 0.01, z);
    _s.set(s, s, s);
    _m.compose(_p, _q, _s);
    mesh.setMatrixAt(k, _m);
    mesh.setColorAt(k, _c.copy(white).lerp(blush, random() * 0.6));
  });
  // the shader reads instanceColor, so it must exist even with no lilies
  if (!spots.length) mesh.setColorAt(0, white);
  mesh.count = spots.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
