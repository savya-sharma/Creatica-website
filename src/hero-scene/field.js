// The Blooming Dimension's ground, as a pure height function.
//
// The terrain is analytic - heightAt(x, z) is the only source of truth -
// so every placement (grass, flowers, rocks, lilies), the water's depth map
// and the camera's ground clearance read the exact same surface without any
// raycasting against meshes (which is why no BVH is needed: there is
// nothing to raycast). Pure JS, so field.test.mjs can check it in Node.
//
// World units are metres, y up. The pond sits at the centre, slightly back
// from the origin; the particle formation floats above it.

import { createRandom, createSimplex2D, fbm, ridged, smoothstep, lerp } from "./noise.js";
import { runSteps } from "./steps.js";

export const WATER_LEVEL = 0;
// the pond's basin: an ellipse the shoreline wobbles around (pondDistance)
export const POND = { x: 0, z: -1, rx: 19.2, rz: 13.1 };
export const VORTEX_CENTER = { x: 0, y: 5.4, z: -2 };

// the extent of the detailed (near) terrain and of the vegetation on it
export const NEAR_SIZE = 144;
// the far terrain reaches the mountain ring
export const FAR_RADIUS = 860;

// rock archetypes (rocks.js builds one geometry family per variant)
export const ROCK_VARIANTS = 7;

const nBase = createSimplex2D(11);
const nShore = createSimplex2D(29);
const nRange = createSimplex2D(47);
const nPatch = createSimplex2D(83);

const ISLANDS = [
  { x: -8.6, z: 1.8, r: 2.4, h: 0.78 },
  { x: 9.8, z: 2.6, r: 1.7, h: 0.62 },
  { x: 6.2, z: -7.2, r: 1.3, h: 0.5 },
  { x: -4.2, z: -8.1, r: 1.1, h: 0.46 },
];

const gauss = (dx, dz, sigma) => Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma));

/**
 * Normalised distance from the pond's centre to its irregular shoreline:
 * < 1 inside the pond, 1 on the (pre-blend) shore, > 1 on land.
 */
export function pondDistance(x, z) {
  const dx = (x - POND.x) / POND.rx;
  const dz = (z - POND.z) / POND.rz;
  const r = Math.hypot(dx, dz);
  const theta = Math.atan2(dz, dx);
  const wobble =
    1 +
    0.16 * Math.sin(2 * theta + 0.7) +
    0.1 * Math.sin(3 * theta + 2.1) +
    0.06 * Math.sin(5 * theta + 4.0) +
    0.12 * nShore(x * 0.12, z * 0.12) +
    // small coves and points, fixed in the world rather than scaled with the
    // basin, so the wider shore has its own contour instead of a magnified one
    0.045 * nShore(x * 0.34 + 17, z * 0.34 - 9);
  return r / wobble;
}

/**
 * The mountains ringing the valley: wooded foothills, then three ranges one
 * behind the other, each taller and farther than the last, so the air
 * between them can set them apart. Warped ridged noise carves crests, spurs
 * and gullies into every one. They stand lower where the sun sets behind the
 * formation: the valley opens there, and the ranges frame it.
 */
function crest(noise, x, z) {
  // each octave's fold is rounded where it would come to a needle, and the
  // finer ones ride mostly on the flanks: worn mountains, not spikes
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  for (let o = 0; o < 4; o++) {
    const v = noise(x * freq, z * freq);
    const fold = 1 - Math.sqrt(v * v + 0.012);
    sum += fold * fold * amp * weight;
    weight = 0.35 + 0.65 * Math.min(1, fold);
    amp *= 0.4;
    freq *= 2.2;
  }
  return sum;
}

function mountains(x, z, r) {
  if (r < 78) return 0;
  const wx = x + 24 * nRange(x * 0.009 + 3, z * 0.009);
  const wz = z + 24 * nRange(x * 0.009, z * 0.009 - 7);
  const bearing = x / r - 0.07;
  const open = z < 0 ? 1 - 0.62 * Math.exp((-bearing * bearing) / 0.045) : 1;

  const foot = smoothstep(78, 135, r) * (2.5 + 13 * Math.pow(0.5 + 0.5 * fbm(nRange, wx * 0.013, wz * 0.013, 3), 1.5));
  const crest1 = crest(nRange, wx * 0.0105 + 5, wz * 0.0105);
  const mass1 = 0.5 + 0.5 * fbm(nRange, x * 0.0065 + 11, z * 0.0065, 2);
  const range1 = smoothstep(125, 225, r) * (4 + 46 * Math.pow(mass1, 1.3) * (0.3 + 0.85 * crest1)) * open;
  if (r < 270) return foot + range1;
  const crest2 = crest(nPatch, wx * 0.0056 - 4, wz * 0.0056);
  const mass2 = 0.5 + 0.5 * fbm(nPatch, x * 0.0036, z * 0.0036 + 9, 2);
  const range2 = smoothstep(270, 440, r) * (14 + 92 * Math.pow(mass2, 1.2) * (0.3 + 0.85 * crest2)) * (0.25 + 0.75 * open);
  if (r < 500) return foot + range1 + range2;
  const crest3 = crest(nBase, wx * 0.0036 + 8, wz * 0.0036);
  const mass3 = 0.5 + 0.5 * fbm(nBase, x * 0.0022 + 2, z * 0.0022, 2);
  const range3 = smoothstep(500, 740, r) * (26 + 165 * Math.pow(mass3, 1.2) * (0.3 + 0.85 * crest3)) * (0.35 + 0.65 * open);
  return foot + range1 + range2 + range3;
}

/** The land's height, without the pond (what the far terrain is built from). */
export function landHeight(x, z) {
  const r = Math.hypot(x - POND.x, z - POND.z);
  // gentle meadow undulation, never dipping to the water line
  const base = 0.72 + 0.62 * fbm(nBase, x * 0.035, z * 0.035, 4) + 0.18 * nBase(x * 0.2 + 40, z * 0.2);
  // the land rolls up behind the pond and to the sides, stays low in front
  // (where the camera travels)
  const back = smoothstep(-6, -55, z);
  const side = smoothstep(18, 55, Math.abs(x));
  const front = smoothstep(40, 72, z);
  const rolling = (back * 0.85 + side * 0.6 + front * 0.7) * (3.4 + 3.6 * fbm(nShore, x * 0.025 + 7, z * 0.025, 3));
  // the big hill on the left of the establishing view, and the rise the
  // right-hand rock tor stands on
  const leftHill = 11.5 * gauss(x + 29, z + 21, 14) * (0.8 + 0.34 * fbm(nPatch, x * 0.055, z * 0.055, 3)) * (1.1 - 0.24 * ridged(nShore, x * 0.05 + 3, z * 0.05, 3));
  const rightRise = 2.8 * gauss(x - 21, z + 11, 9);
  // folds and shallow gullies over the raised ground, none where it is level
  const folds = (back * 0.8 + side * 0.7 + front * 0.4) * 1.5 * (ridged(nPatch, x * 0.042 - 6, z * 0.042, 3) - 0.45);
  return base + rolling + leftHill + rightRise + folds + mountains(x, z, r);
}

/** Ground height at (x, z), including the pond basin and its islands. */
export function heightAt(x, z) {
  const d = pondDistance(x, z);
  const land = landHeight(x, z);
  const shore = smoothstep(0.78, 1.3, d);
  const bed = -0.12 - 1.4 * (1 - smoothstep(0, 0.92, d));
  let y = lerp(bed, land, shore);
  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const dist = Math.hypot(x - isl.x, z - isl.z);
    if (dist < isl.r) {
      const bump = isl.h * (1 - smoothstep(0, isl.r, dist)) - 0.32 + 0.08 * nBase(x * 0.9, z * 0.9);
      if (bump > y) y = bump;
    }
  }
  return y;
}

/** Surface normal by central differences. */
export function normalAt(x, z, eps = 0.25) {
  const hx = heightAt(x + eps, z) - heightAt(x - eps, z);
  const hz = heightAt(x, z + eps) - heightAt(x, z - eps);
  const nx = -hx;
  const ny = 2 * eps;
  const nz = -hz;
  const len = Math.hypot(nx, ny, nz);
  return [nx / len, ny / len, nz / len];
}

/**
 * heightAt and patchAt sampled once on a regular grid over a square of
 * `size` metres (segments + 1 vertices a side, row-major from -z): the near
 * terrain mesh is built from exactly these vertices, and the dense meadow
 * placement and the lighting bake read them bilinearly - the analytic field
 * is evaluated once per vertex instead of once per blade.
 */
export function createHeightGrid(size, segments) {
  return runSteps(createHeightGridSteps(size, segments));
}

/** createHeightGrid, pausing (yield) row by row: hero-scene/steps.js */
export function* createHeightGridSteps(size, segments) {
  const n = segments + 1;
  const step = size / segments;
  const half = size / 2;
  const heights = new Float32Array(n * n);
  const patches = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = -half + j * step;
    for (let i = 0; i < n; i++) {
      const x = -half + i * step;
      heights[j * n + i] = heightAt(x, z);
      patches[j * n + i] = patchAt(x, z);
    }
    yield;
  }
  const bilinear = (data, x, z) => {
    const fx = Math.min(segments - 1e-6, Math.max(0, (x + half) / step));
    const fz = Math.min(segments - 1e-6, Math.max(0, (z + half) / step));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = data[j * n + i];
    const b = data[j * n + i + 1];
    const c = data[(j + 1) * n + i];
    const d = data[(j + 1) * n + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  };
  return {
    size,
    segments,
    heights,
    patches,
    height: (x, z) => bilinear(heights, x, z),
    patch: (x, z) => bilinear(patches, x, z),
  };
}

/** Large-scale vegetation patchiness in [0, 1] (bush patches, dry clumps). */
export function patchAt(x, z) {
  return 0.5 + 0.5 * fbm(nPatch, x * 0.045 + 13, z * 0.045 - 5, 3);
}

/**
 * The rock layout: the foreground boulders at the shore, the tor on the
 * right, stones around and partly in the water, and outliers across the
 * meadow. Deterministic. Each: position, per-axis scale, yaw, geometry
 * variant, and how much of its height is sunk into the ground.
 */
export function rockLayout() {
  const random = createRandom(2024);
  const rocks = [];
  const add = (x, z, sx, sy, sz, sink = 0.35, variant = Math.floor(random() * ROCK_VARIANTS)) =>
    rocks.push({ x, z, sx, sy, sz, sink, variant, yaw: random() * Math.PI * 2, tilt: (random() - 0.5) * 0.25 });

  // foreground cluster on the near-left shore (bottom-left of view 01)
  add(-7.2, 15.8, 3.4, 1.7, 2.6, 0.32, 0);
  add(-4.6, 17.6, 2.2, 1.3, 2.0, 0.34, 1);
  add(-9.6, 13.6, 2.6, 1.2, 2.0, 0.36, 2);
  add(-5.4, 13.2, 1.3, 0.8, 1.2, 0.4, 3);
  add(-10.8, 17.9, 1.5, 0.9, 1.3, 0.4, 4);

  // the tor on the right: stacked, rounded granite masses
  add(21.5, -11.5, 5.8, 3.1, 4.4, 0.28, 0);
  add(25.8, -9.2, 4.2, 2.5, 3.6, 0.3, 1);
  add(19.2, -14.8, 3.6, 2.2, 3.0, 0.3, 2);
  add(22.6, -12.3, 3.0, 1.6, 2.6, -0.75, 3); // sits on top of the first
  add(28.6, -12.8, 2.6, 1.4, 2.2, 0.32, 4);
  add(17.0, -9.6, 1.6, 0.9, 1.4, 0.38, 1);

  // stones around the shoreline, some standing in the shallows
  for (let i = 0; i < 22; i++) {
    const a = random() * Math.PI * 2;
    const reach = 0.88 + random() * 0.32;
    const x = POND.x + Math.cos(a) * POND.rx * reach;
    const z = POND.z + Math.sin(a) * POND.rz * reach;
    // keep the camera's corridor in front of the vortex clear
    if (z > 4 && Math.abs(x) < 6) continue;
    const s = 0.35 + random() * 0.9;
    add(x, z, s * (1 + random() * 0.6), s * (0.5 + random() * 0.4), s * (1 + random() * 0.5), 0.42);
  }

  // outliers across the meadow and on the hills
  for (let i = 0; i < 34; i++) {
    const a = random() * Math.PI * 2;
    const r = 24 + random() * 46;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r - 4;
    if (z > 8 && Math.abs(x) < 12) continue; // the camera's approach corridor
    const s = 0.6 + Math.pow(random(), 2) * 3.8;
    add(x, z, s * (1 + random() * 0.5), s * (0.45 + random() * 0.35), s * (1 + random() * 0.5), 0.35);
  }

  // weathered-off debris: a few small stones at the foot of every large
  // rock, so each reads as a formation with a history rather than a prop
  const big = rocks.filter((rock) => Math.max(rock.sx, rock.sz) > 2 && rock.sink > 0);
  for (const rock of big) {
    const count = 2 + Math.floor(random() * 3);
    for (let i = 0; i < count; i++) {
      const a = random() * Math.PI * 2;
      const d = Math.max(rock.sx, rock.sz) * (0.92 + random() * 0.4);
      const x = rock.x + Math.cos(a) * d;
      const z = rock.z + Math.sin(a) * d;
      if (z > 4 && Math.abs(x) < 6) continue;
      if (pondDistance(x, z) < 0.86) continue;
      const s = 0.18 + random() * 0.38;
      add(x, z, s * (1 + random() * 0.7), s * (0.5 + random() * 0.4), s * (1 + random() * 0.5), 0.4, 5 + Math.floor(random() * 2));
    }
  }

  // a stone the widened pond would cover entirely is left out (filtered last,
  // so it does not shift the random sequence of the others): a few stand in
  // the shallows, none lies hidden under the water
  return rocks.filter((rock) => rock.sink < 0 || heightAt(rock.x, rock.z) + rock.sy * (1 - rock.sink) > WATER_LEVEL + 0.06);
}

/** Rough footprint radius of a rock in the xz plane. */
export const rockRadius = (rock) => Math.max(rock.sx, rock.sz) * 0.9;
