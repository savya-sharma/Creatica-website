// Shrubs growing in and out of the meadow grass.
//
// Every shrub is real branching wood with leaves on it, not a shape with
// foliage painted on. A handful of shrub forms (FORMS: spreading mound,
// dense cushion, rounded, lopsided, open twiggy, upright vase) are each grown
// once on the CPU: woody stems leave a small root crown, fan out and arch at
// their own angles, fork into side branches and those into short twigs; the
// leaves sit along the outer branches and cluster at the twig ends, so the
// crown is a loose, uneven shell with gaps, the wood showing in them, and a
// silhouette broken by single sprays. Each shrub in the layout takes a form
// its size allows and is scaled, turned and mirrored to its own footprint,
// so neighbours never repeat.
//
// Leaves are photographed: a CC0 atlas of eight real shrub leaves (Poly
// Haven, see public/hero-scene/bush/README.md) with their cut-out, normal
// map and veins, recoloured to the shrub's palette by their own luminance.
// Each leaf picks one of the eight, its own size, droop and twist, and a
// few are dry and earthy. Lighting: wrapped key + sky like the grass, a soft
// whole-crown normal blended with each leaf's own, self-shading by depth in
// the crown, light through thin leaves against the sun, a faint waxy sheen.
// The wood is tapered tubes with photographed bark.
//
// Blending with the meadow:
//   - stems are rooted just below the soil and the crown's base follows the
//     slope it grows on; the lowest leaves and wood take the undergrowth's
//     colour and shade
//   - the grass keeps clear only of the shrub's inner half and grows up
//     around its edge (vegetation.js)
//   - every shrub is a soft caster in the baked ground light (lightBake.js)
//   - shrubs grow at chosen sites (BUSH_SITES), each a main shrub with
//     smaller ones around it
//
// Wind: the grass's own field (glsl.js windBend). The shrub as a whole only
// leans a little from its root; every side branch swings on its own phase,
// every twig faster, every leaf flutters about its stalk - all livelier in a
// gust, and weighted by distance along the wood so nothing parts at a fork.
//
// Cost: one draw call per form for the wood and one for the leaves. Leaves
// are in random order, so far shrubs draw an even share of them (a little
// larger); far away the twigs, then the side branches, are dropped.

import * as THREE from "three";
import { NEAR_SIZE, POND, WATER_LEVEL, pondDistance } from "./field.js";
import { createRandom, smoothstep } from "./noise.js";
import { LIGHTING_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL, WIND_GLSL } from "./glsl.js";
import { PALETTE, SCENE_LAYERS } from "./config.js";
import { loadPhotoTexture } from "./photoTexture.js";

const fract = (x) => x - Math.floor(x);

// ---------------------------------------------------------------------------
// layout

/**
 * Where the shrubs grow: chosen sites, each where a shrub would naturally
 * take hold and where it frames a view, never on the shore, the camera's
 * corridor or the formation's reflection. x, z: the main bush (m); r: its
 * radius; kind: 0 low and spreading, 1 medium, 2 slightly taller; around:
 * how many smaller shrubs gather near it.
 */
export const BUSH_SITES = [
  // sheltered at the feet of the foreground boulders (lower left of the
  // opening view, and again on the return)
  { x: -14.4, z: 14.0, r: 1.4, kind: 1, around: 3 },
  { x: -8.4, z: 20.2, r: 1.15, kind: 1, around: 2 },
  { x: -8.3, z: 12.7, r: 0.85, kind: 0, around: 2 },
  { x: -12.0, z: 11.0, r: 1.0, kind: 1, around: 2 },
  // the near meadow right of the corridor, balancing the boulders
  { x: 9.4, z: 17.0, r: 1.25, kind: 1, around: 3 },
  { x: 12.0, z: 21.5, r: 1.1, kind: 0, around: 2 },
  // up the left hillside that frames the opening and forward views
  { x: -18.5, z: 7.5, r: 1.4, kind: 2, around: 3 },
  { x: -23.5, z: 2.5, r: 1.45, kind: 1, around: 3 },
  { x: -26.4, z: -5.5, r: 1.3, kind: 1, around: 2 },
  { x: -27.0, z: 10.5, r: 1.45, kind: 1, around: 3 },
  { x: -16.5, z: 13.5, r: 1.15, kind: 0, around: 2 },
  { x: -30.5, z: -2.0, r: 1.6, kind: 1, around: 2 },
  // the far shore behind the formation: low, so its reflection stays clear
  { x: -9.4, z: -18.8, r: 1.5, kind: 0, around: 3 },
  { x: 6.8, z: -13.8, r: 1.5, kind: 1, around: 3 },
  { x: -19.1, z: -13.0, r: 1.5, kind: 1, around: 3 },
  // mid-ground either side of the opening view, where it frames the pond
  { x: -17.5, z: -6.5, r: 1.35, kind: 1, around: 3 },
  { x: 12.5, z: -16.5, r: 1.45, kind: 1, around: 3 },
  // around the tor's base, where soil gathers between the stones
  { x: 15.4, z: -13.2, r: 1.4, kind: 1, around: 2 },
  { x: 19.8, z: -19.2, r: 1.3, kind: 1, around: 2 },
  { x: 23.8, z: -17.0, r: 1.45, kind: 1, around: 3 },
  { x: 31.5, z: -9.6, r: 1.3, kind: 1, around: 2 },
  // the rising ground north of the pond, the backdrop of the side and
  // elevated views
  { x: -10.5, z: -20.5, r: 1.4, kind: 2, around: 3 },
  { x: 2.0, z: -22.5, r: 1.45, kind: 1, around: 3 },
  { x: 12.0, z: -21.5, r: 1.6, kind: 1, around: 2 },
  { x: -20.5, z: -15.5, r: 1.45, kind: 1, around: 3 },
  // the east meadow beyond the side view
  { x: 25.5, z: 7.5, r: 1.3, kind: 1, around: 3 },
  { x: 26.5, z: -2.0, r: 1.45, kind: 1, around: 2 },
  { x: 19.5, z: 14.0, r: 1.15, kind: 0, around: 2 },
  // a few far stands, so the outer meadow and slopes read as one landscape
  { x: -36.0, z: -20.0, r: 1.75, kind: 1, around: 3 },
  { x: 30.0, z: -26.0, r: 1.4, kind: 2, around: 2 },
  { x: -40.0, z: 8.0, r: 1.75, kind: 1, around: 3 },
  { x: 38.0, z: 6.0, r: 1.6, kind: 1, around: 2 },
  { x: -28.0, z: -30.0, r: 1.75, kind: 1, around: 2 },
  { x: 16.0, z: -36.0, r: 1.75, kind: 1, around: 3 },
  { x: -44.0, z: 26.0, r: 1.6, kind: 1, around: 2 },
  { x: 44.0, z: 24.0, r: 1.6, kind: 1, around: 2 },
];

/**
 * Where the bushes grow. Deterministic. Each: ground position and height,
 * yaw, radii (rx, ry, rz in metres, an ellipsoid), how much of ry is sunk
 * below the ground, seed, palette tone and green undertone.
 * @param pathPoints - points along the camera path: bushes stay below it
 */
export function bushLayout(quality, grid, rocks, pathPoints) {
  const random = createRandom(613);
  const reach = NEAR_SIZE / 2 - 5;
  const bushes = [];
  const CELL = 4;
  const cells = new Map();
  const key = (i, j) => i * 4096 + j;

  const blocked = (x, z, r, y, top) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > reach) return true;
    if (y < WATER_LEVEL + 0.32) return true;
    // the shore stays open around the pond, and so does the camera's
    // corridor toward the formation
    // (a band of fixed width in metres, as laid out around the original 14 m
    // basin: pondDistance is relative, so the band is rescaled to the basin)
    if (pondDistance(x, z) < 1 + (0.2 + r * 0.08) * (14 / POND.rx)) return true;
    if (z > 3 && Math.abs(x) < 4) return true;
    for (let k = 0; k < pathPoints.length; k++) {
      const p = pathPoints[k];
      if (Math.hypot(p.x - x, p.z - z) < 3.5 + r && p.y - y - top < 1.2) return true;
    }
    // never inside a rock: nestled against its foot is fine
    for (let k = 0; k < rocks.length; k++) {
      const rock = rocks[k];
      const dx = x - rock.x;
      const dz = z - rock.z;
      const c = Math.cos(rock.yaw);
      const s = Math.sin(rock.yaw);
      const lx = (c * dx - s * dz) / (rock.sx * 0.9 + r * 0.55);
      const lz = (s * dx + c * dz) / (rock.sz * 0.9 + r * 0.55);
      if (lx * lx + lz * lz < 1) return true;
    }
    // neighbours may overlap a little, merging into one mass
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    for (let j = cj - 1; j <= cj + 1; j++) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (const b of cells.get(key(i, j)) ?? []) {
          if (Math.hypot(b.x - x, b.z - z) < (Math.max(b.rx, b.rz) + r) * 0.72) return true;
        }
      }
    }
    return false;
  };

  // kind: 0 low, spreading ground shrub; 1 medium bush; 2 slightly taller
  const add = (x, z, r, kind) => {
    const rx = r * (0.82 + random() * 0.36);
    const rz = r * (0.82 + random() * 0.36);
    const ry = r * (kind === 0 ? 0.45 + random() * 0.17 : kind === 1 ? 0.7 + random() * 0.25 : 1.15 + random() * 0.3);
    const y = grid.height(x, z);
    // sunk deeper on a slope, so the downhill side never lifts off the soil
    let low = y;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      low = Math.min(low, grid.height(x + Math.cos(a) * rx * 0.9, z + Math.sin(a) * rz * 0.9));
    }
    const sink = Math.min(0.6, 0.2 + random() * 0.1 + (y - low) / ry);
    const top = ry * (1 - sink) + 0.3;
    if (blocked(x, z, Math.max(rx, rz), y, top)) return null;
    const patch = grid.patch(x, z);
    const tone = Math.min(5, Math.floor((patch * 0.7 + random() * 0.6) * 6 * 0.85));
    const green = random() < 0.28 ? 0.14 + random() * 0.22 : random() * 0.07;
    const bush = { x, y, z, yaw: random() * Math.PI * 2, rx, ry, rz, sink, seed: random(), tone, green, kind };
    const cellKey = key(Math.floor(x / CELL), Math.floor(z / CELL));
    if (!cells.has(cellKey)) cells.set(cellKey, []);
    cells.get(cellKey).push(bush);
    bushes.push(bush);
    return bush;
  };

  // every site: its main bush where it was placed (nudged a little if a
  // rock or the camera's clearance is in the way), then smaller shrubs and
  // low ground shrubs gathered around it
  for (const site of BUSH_SITES) {
    let main = null;
    for (let k = 0; k < 10 && !main; k++) {
      const a = k * 2.4;
      const d = k === 0 ? 0 : 0.4 + k * 0.15;
      main = add(site.x + Math.cos(a) * d, site.z + Math.sin(a) * d, site.r, site.kind);
    }
    if (!main) continue;
    const satellites = Math.round(site.around * (quality.bushSatellites ?? 1));
    for (let k = 0; k < satellites; k++) {
      // spread toward the open meadow, away from the rock a site hugs
      const a = random() * Math.PI * 2;
      const d = site.r * (1 + random() * 1.1);
      const r = site.r * (0.3 + random() * 0.35);
      add(main.x + Math.cos(a) * d, main.z + Math.sin(a) * d, r, random() < 0.6 ? 0 : 1);
    }
  }
  return bushes;
}

/** The bushes as soft casters for the ground-light bake (lightBake.js). */
export const bushCasters = (bushes) =>
  bushes.map((b) => ({ x: b.x, z: b.z, sx: b.rx, sy: b.ry, sz: b.rz, sink: b.sink, yaw: b.yaw, shade: 0.55 }));

// ---------------------------------------------------------------------------
// growth

// The shrub forms, each grown once (CPU, deterministic) as real branching
// wood and instanced many times. Reading the reference shrubs: a few woody
// stems leave the soil close together, fan outward at their own angles
// (arching over in the spreading forms), fork into side branches and then
// into short leafy twigs; the leaves sit along the outer twigs and cluster
// at their ends, so the crown is a loose shell with gaps, the wood visible
// in them, and a silhouette broken by single sprays.
//   kinds   - which layout kinds (0 low, 1 medium, 2 taller) may use it
//   stems   - woody stems from the root crown
//   spread  - stem angles from vertical (degrees)
//   length  - stem length (the form is rescaled to its height afterwards)
//   arch    - how far stems droop outward as they grow
//   branches, twigs - side branches per stem, twigs per branch
//   spacing - distance between leaf nodes along a twig (sparser = airier)
//   leaf    - leaf size factor
//   lean    - the whole shrub reaching to one side (toward light, off a rock)
const FORMS = [
  { name: "spreading mound", kinds: [0], stems: [9, 12], spread: [48, 78], length: 0.95, arch: 0.6, branches: [3, 5], twigs: [3, 5], spacing: 0.022, leaf: 1, lean: 0.1 },
  { name: "dense cushion", kinds: [0, 1], stems: [12, 16], spread: [12, 68], length: 0.72, arch: 0.3, branches: [3, 4], twigs: [4, 5], spacing: 0.02, leaf: 0.88, lean: 0.05 },
  { name: "rounded", kinds: [1], stems: [7, 9], spread: [8, 55], length: 0.95, arch: 0.32, branches: [4, 5], twigs: [3, 5], spacing: 0.022, leaf: 1, lean: 0.08 },
  { name: "lopsided", kinds: [1, 2], stems: [6, 8], spread: [10, 58], length: 1.0, arch: 0.38, branches: [3, 5], twigs: [3, 5], spacing: 0.024, leaf: 1.05, lean: 0.42 },
  { name: "open twiggy", kinds: [1, 2], stems: [5, 7], spread: [6, 48], length: 1.05, arch: 0.22, branches: [4, 6], twigs: [3, 4], spacing: 0.027, leaf: 0.95, lean: 0.12 },
  { name: "upright vase", kinds: [2], stems: [4, 6], spread: [4, 30], length: 1.15, arch: 0.16, branches: [4, 6], twigs: [3, 4], spacing: 0.026, leaf: 1.05, lean: 0.06 },
];

const SEGMENTS = [6, 4, 3]; // per stem, branch, twig
const SIDES = [5, 4, 3];
const DEG = Math.PI / 180;
const GOLDEN = 137.5 * DEG;

const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
/** a unit vector perpendicular to `axis`, turned `angle` about it */
const around = (axis, angle) => {
  const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(axis, ref));
  const w = cross(axis, u);
  return add(u.map((c) => c * Math.cos(angle)), w, Math.sin(angle));
};
/** `axis` tilted by `angle` toward `side` */
const tilt = (axis, side, angle) => norm(add(axis.map((c) => c * Math.cos(angle)), side, Math.sin(angle)));

/**
 * Grows one shrub of a form. Returns its wood (polylines with radius and
 * wind weights) and leaves, rescaled so the crown is 1 high with its root at
 * the origin, plus the crown's half width and depth.
 *   path - distance from the root along the wood (the main sway's weight)
 *   f1   - distance along a side branch from where it leaves its stem
 *   f2   - distance along a twig from where it leaves its branch
 *   p1, p2 - the side branch's and twig's own wind phases
 */
function* growShrub(form, seed, leafBudget) {
  const random = createRandom(seed);
  const range = ([a, b]) => a + random() * (b - a);
  const count = ([a, b]) => Math.floor(a + random() * (b - a + 1));
  const wood = [];
  const leaves = [];
  const leanAngle = random() * Math.PI * 2;
  const lean = [Math.cos(leanAngle) * form.lean, 0, Math.sin(leanAngle) * form.lean];

  const leafAt = (p, axis, angle, phyllo, size, wind) => {
    // a leaf on its stalk: out from the twig, its blade facing the sky,
    // drooping a little and turned on its own
    let dir = tilt(axis, around(axis, phyllo), angle);
    dir = norm(add(dir, [0, -0.16 - random() * 0.14, 0]));
    let card = add([0, 1, 0], dir, -dir[1]);
    card = Math.hypot(...card) < 1e-3 ? around(dir, 0) : norm(card);
    const twist = (random() - 0.5) * 1.2;
    card = norm(add(card.map((c) => c * Math.cos(twist)), cross(dir, card), Math.sin(twist)));
    leaves.push({ p, dir, card, size: size * form.leaf * (0.75 + random() * 0.5), cell: Math.floor(random() * 8), dry: random() < 0.07 ? 0.5 + random() * 0.5 : random() * 0.12, ...wind });
  };

  // grows one piece of wood and, recursively, what grows on it
  const grow = (level, start, dir, length, radius, wind) => {
    const segs = SEGMENTS[level];
    const step = length / segs;
    const points = [];
    let p = start;
    let d = dir;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const along = t * length;
      points.push({
        p,
        r: radius * (1 - 0.72 * t),
        path: wind.path + along,
        f1: level === 1 ? along : wind.f1,
        f2: level === 2 ? along : 0,
        d,
      });
      if (i === segs) break;
      // wander, reach for light, and (stems) arch over as they lengthen
      const jitter = [random() - 0.5, (random() - 0.5) * 0.5, random() - 0.5];
      d = add(d, jitter, level === 0 ? 0.22 : 0.34);
      d = add(d, [0, 1, 0], level === 0 ? 0.05 : 0.1);
      if (level === 0) d = add(d, [d[0], -0.4, d[2]], form.arch * 0.22 * t);
      d = add(d, lean, 0.12);
      d = norm(d);
      if (d[1] < -0.35) d = norm([d[0], -0.35, d[2]]);
      p = add(p, d, step);
      if (i > 0 || level > 0) p = [p[0], Math.max(p[1], 0.03), p[2]];
    }
    wood.push({ level, points, p1: wind.p1, p2: wind.p2 });

    // side branches (stems) and twigs (branches), alternate around the axis
    if (level < 2) {
      const n = count(level === 0 ? form.branches : form.twigs);
      let phyllo = random() * Math.PI * 2;
      for (let k = 0; k < n; k++) {
        const t = (level === 0 ? 0.3 : 0.22) + (level === 0 ? 0.62 : 0.72) * ((k + random() * 0.8) / n);
        const at = points[Math.min(segs - 1, Math.floor(t * segs))];
        phyllo += GOLDEN + (random() - 0.5) * 0.6;
        // turned outward, away from the crown's centre, and up a little
        let side = around(at.d, phyllo);
        side = norm(add(side, [at.p[0], 0.25, at.p[2]], 0.6));
        const angle = (level === 0 ? 30 + random() * 28 : 34 + random() * 30) * DEG;
        const childLength = length * (level === 0 ? 0.42 + random() * 0.24 : 0.36 + random() * 0.24) * (1 - 0.4 * t);
        grow(level + 1, at.p, tilt(at.d, side, angle), childLength, at.r * 0.72, {
          path: at.path,
          f1: level === 0 ? 0 : at.f1,
          p1: level === 0 ? random() : wind.p1,
          p2: level === 1 ? random() : 0,
        });
      }
    }

    // leaves: along the twigs and the outer side branches, a few on the
    // upper stems, and a cluster at every twig's end
    const from = [0.62, 0.35, 0.08][level];
    let phyllo = random() * Math.PI * 2;
    for (let s = from * length; s < length; s += form.spacing * (0.7 + random() * 0.6) * (level === 0 ? 2.5 : 1)) {
      const t = s / length;
      const i = Math.min(segs - 1, Math.floor(t * segs));
      const a = points[i];
      const b = points[i + 1];
      const f = t * segs - i;
      const p = add(a.p, add(b.p, a.p, -1), f);
      phyllo += GOLDEN;
      const pairs = random() < 0.3 ? 2 : 1;
      for (let k = 0; k < pairs; k++) {
        leafAt(p, a.d, (40 + random() * 35) * DEG, phyllo + k * Math.PI, 1, {
          path: a.path + (b.path - a.path) * f,
          f1: level === 1 ? s : a.f1,
          f2: level === 2 ? s : 0,
          p1: wind.p1,
          p2: wind.p2,
        });
      }
    }
    if (level === 2 || (level === 1 && random() < 0.5)) {
      const tip = points[segs];
      const n = 3 + Math.floor(random() * 3);
      for (let k = 0; k < n; k++) {
        leafAt(tip.p, tip.d, (12 + random() * 35) * DEG, k * GOLDEN + random(), 0.85, { path: tip.path, f1: tip.f1, f2: tip.f2, p1: wind.p1, p2: wind.p2 });
      }
    }
  };

  const stems = count(form.stems);
  for (let k = 0; k < stems; k++) {
    // stems leave a small root crown, fanning around it
    const azimuth = (k / stems) * Math.PI * 2 + (random() - 0.5) * 0.9;
    const out = [Math.cos(azimuth), 0, Math.sin(azimuth)];
    const r0 = random() * 0.07;
    const start = [out[0] * r0, -0.06, out[2] * r0];
    const dir = tilt([0, 1, 0], out, range(form.spread) * DEG);
    grow(0, start, dir, form.length * (0.7 + random() * 0.45), 0.018 + random() * 0.008, { path: 0, f1: 0, p1: 0, p2: 0 });
    yield;
  }

  // rescale: crown 1 high, root at the origin
  let top = 0;
  for (const w of wood) for (const pt of w.points) top = Math.max(top, pt.p[1]);
  for (const l of leaves) top = Math.max(top, l.p[1]);
  const k = 1 / top;
  let halfX = 0;
  let halfZ = 0;
  for (const w of wood) {
    for (const pt of w.points) {
      pt.p = pt.p.map((c) => c * k);
      pt.r *= k;
      pt.path *= k;
      pt.f1 *= k;
      pt.f2 *= k;
    }
  }
  for (const l of leaves) {
    l.p = l.p.map((c) => c * k);
    l.path *= k;
    l.f1 *= k;
    l.f2 *= k;
    halfX = Math.max(halfX, Math.abs(l.p[0]));
    halfZ = Math.max(halfZ, Math.abs(l.p[2]));
  }

  yield;
  // self-shading: how deep in the crown each leaf / piece of wood sits,
  // against the outermost leaf in its direction from the crown's heart
  const A = 14;
  const E = 7;
  const shell = new Float32Array(A * E);
  const cy = 0.4;
  const polar = (p) => {
    const x = p[0] / halfX;
    const y = p[1] - cy;
    const z = p[2] / halfZ;
    const r = Math.hypot(x, y, z) || 1e-4;
    const ia = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * A) % A;
    const ie = Math.min(E - 1, Math.floor(((Math.asin(y / r) + Math.PI / 2) / Math.PI) * E));
    return [ie * A + ia, r];
  };
  for (const l of leaves) {
    const [bin, r] = polar(l.p);
    shell[bin] = Math.max(shell[bin], r);
  }
  const depth = (p) => {
    const [bin, r] = polar(p);
    const outer = smoothstep(0.3, 1, r / Math.max(shell[bin], 0.2));
    return (0.2 + 0.92 * outer ** 1.25) * (0.72 + 0.28 * smoothstep(0, 0.35, p[1]));
  };
  for (const l of leaves) l.ao = depth(l.p);
  for (const w of wood) for (const pt of w.points) pt.ao = depth(pt.p) * 0.85;

  yield;
  // random order, so any prefix is an even thinning (LOD)
  for (let i = leaves.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [leaves[i], leaves[j]] = [leaves[j], leaves[i]];
  }
  leaves.length = Math.min(leaves.length, leafBudget);
  return { wood, leaves, halfX, halfZ };
}

// ---------------------------------------------------------------------------
// geometry

/**
 * The wood as tapered tubes with bark UVs, stems first, then side branches,
 * then twigs (so a draw range can drop the finer levels far away).
 *   aWind  - path, f1, f2, occlusion
 *   aWind2 - branch phase, twig phase, level, -
 */
function woodGeometry(wood) {
  const positions = [];
  const normals = [];
  const tangents = [];
  const uvs = [];
  const wind = [];
  const wind2 = [];
  const indices = [];
  const levelEnds = [0, 0, 0];
  for (let level = 0; level < 3; level++) {
    for (const w of wood) {
      if (w.level !== level) continue;
      const sides = SIDES[level];
      const base = positions.length / 3;
      const pts = w.points;
      let n = null;
      for (let i = 0; i < pts.length; i++) {
        const t = norm(add(pts[Math.min(pts.length - 1, i + 1)].p, pts[Math.max(0, i - 1)].p, -1));
        // a frame carried along the branch, so the bark never twists
        n = n ? norm(add(n, t, -dot(n, t))) : around(t, 0);
        const b = cross(t, n);
        for (let j = 0; j <= sides; j++) {
          const a = (j / sides) * Math.PI * 2;
          const dir = add(n.map((c) => c * Math.cos(a)), b, Math.sin(a));
          positions.push(...add(pts[i].p, dir, pts[i].r));
          normals.push(...dir);
          tangents.push(...t);
          uvs.push(j / sides, (pts[i].path - pts[0].path) * 3.2);
          wind.push(pts[i].path, pts[i].f1, pts[i].f2, pts[i].ao);
          wind2.push(w.p1, w.p2, level, 0);
        }
      }
      for (let i = 0; i < pts.length - 1; i++) {
        for (let j = 0; j < sides; j++) {
          const a = base + i * (sides + 1) + j;
          const c = a + sides + 1;
          indices.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
    }
    levelEnds[level] = indices.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aTangent", new THREE.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aWind", new THREE.Float32BufferAttribute(wind, 4));
  geometry.setAttribute("aWind2", new THREE.Float32BufferAttribute(wind2, 4));
  geometry.setIndex(indices);
  return { geometry, levelEnds };
}

/**
 * The leaves: one quad each, its stalk at the anchor, cut out of the leaf
 * atlas (4 x 2 photographed leaves, stalk at the bottom of each cell).
 *   position - the anchor on its twig (all four corners)
 *   aOffset  - the corner from the anchor, in leaf lengths
 *   aDir, aCard - the leaf's axis and its blade's normal
 *   aWind    - path, f1, f2, occlusion
 *   aWind2   - branch phase, twig phase, order (LOD), dryness
 */
function leafGeometry(leaves) {
  const positions = [];
  const offsets = [];
  const dirs = [];
  const cards = [];
  const uvs = [];
  const wind = [];
  const wind2 = [];
  const indices = [];
  leaves.forEach((l, i) => {
    const side = cross(l.dir, l.card);
    const u0 = (l.cell % 4) / 4;
    const v0 = l.cell < 4 ? 0.5 : 0;
    const base = i * 4;
    for (const [s, t] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) {
      positions.push(...l.p);
      offsets.push(...add(side.map((c) => c * s * 0.25 * l.size), l.dir, t * l.size));
      dirs.push(...l.dir);
      cards.push(...l.card);
      uvs.push(u0 + (s * 0.5 + 0.5) * 0.25, v0 + t * 0.5);
      wind.push(l.path, l.f1, l.f2, l.ao);
      wind2.push(l.p1, l.p2, i / leaves.length, l.dry);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aOffset", new THREE.Float32BufferAttribute(offsets, 3));
  geometry.setAttribute("aDir", new THREE.Float32BufferAttribute(dirs, 3));
  geometry.setAttribute("aCard", new THREE.Float32BufferAttribute(cards, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aWind", new THREE.Float32BufferAttribute(wind, 4));
  geometry.setAttribute("aWind2", new THREE.Float32BufferAttribute(wind2, 4));
  geometry.setIndex(indices);
  return geometry;
}

// ---------------------------------------------------------------------------
// shaders

// shared by the wood and the leaves: placing a shrub, its wind, its light
const BUSH_COMMON = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
${WIND_GLSL}
${LIGHTING_GLSL}
attribute vec4 aRoot;   // per shrub: root x, y, z, yaw
attribute vec4 aScale;  // per shrub: width, height, depth scale (m), seed
attribute vec4 aBush;   // per shrub: tone, mirror (+-1), ground slope x, z
attribute vec4 aWind;   // path from the root, along its branch, along its twig, occlusion
attribute vec4 aWind2;  // branch phase, twig phase, level / order, dryness
uniform vec2 uLod;
uniform vec3 uUnder;
uniform float uSway;
varying vec3 vWorld;
varying vec3 vLight;    // key visibility, sun visibility, base (0 at the soil .. 1)

vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

// a point of the grown form (crown 1 high) in the world
vec3 bushPoint(vec3 local) {
  local.x *= aBush.y;
  vec3 w = aRoot.xyz + rotY(local * aScale.xyz, aRoot.w);
  // the base follows the slope it grows on, the crown stays upright
  w.y += dot(aBush.zw, w.xz - aRoot.xz) * (1.0 - smoothstep(0.0, 0.6, local.y));
  return w;
}
vec3 bushDir(vec3 d) { d.x *= aBush.y; return rotY(d, aRoot.w); }

// the grass's wind, felt by wood: the shrub as a whole only leans a little
// from its root (stiff stems), each side branch swings on its own, each twig
// faster again, all livelier in a gust. Weighted by distance along the wood,
// so nothing ever comes apart at a fork.
vec3 bushWind(out float gust) {
  float seed = aScale.w;
  float h = aScale.y;
  vec2 bend = windBend(aRoot.xz, fract(seed * 3.7) * 1.4, 0.45 + 0.3 * fract(seed * 7.9), gust);
  float path = aWind.x;
  vec3 off = vec3(bend.x, 0.0, bend.y) * path * path * h * 0.2;
  off.y -= dot(off.xz, off.xz) / max(h, 0.2) * 0.6;
  float t = uTime;
  float stir = uWind * uSway * (0.28 + 1.15 * gust);
  vec2 across = vec2(-uWindDir.y, uWindDir.x);
  float p1 = aWind2.x;
  float p2 = aWind2.y;
  vec2 s1 = uWindDir * (0.4 + sin(t * (1.5 + p1 * 1.1) + p1 * 31.0)) + across * 0.6 * sin(t * (1.15 + p1 * 0.9) + p1 * 17.0);
  off += vec3(s1.x, 0.4 * sin(t * (1.8 + p1) + p1 * 11.0), s1.y) * aWind.y * h * 0.14 * stir;
  vec2 s2 = uWindDir * (0.3 + sin(t * (3.2 + p2 * 2.1) + p2 * 29.0)) + across * 0.8 * sin(t * (2.6 + p2 * 1.7) + p2 * 13.0);
  off += vec3(s2.x, 0.5 * sin(t * (3.7 + p2 * 1.4) + p2 * 7.0), s2.y) * aWind.z * h * 0.3 * stir;
  return off;
}

float bushFar() { return smoothstep(uLod.x, uLod.y, distance(aRoot.xyz, cameraPosition)); }

// the bake just outside the shrub toward the key light (so it is never
// shaded by its own entry there), and the drifting cloud shade
void bushLight(float base) {
  vec2 toKey = normalize(uKeyDir.xz + vec2(1e-4));
  vec3 g = groundLight(aRoot.xz + toKey * max(aScale.x, aScale.z) * 1.1);
  vLight = vec3(g.x * cloudShade(aRoot.xyz), g.y, base);
}
`;

const LEAF_VERT = /* glsl */ `
${BUSH_COMMON}
attribute vec3 aOffset;
attribute vec3 aDir;
attribute vec3 aCard;
uniform vec3 uTones[6];
uniform float uLeafSize;
uniform float uLodKeep;
varying vec2 vUv;
varying vec3 vCard;
varying vec3 vDir;
varying vec3 vRadial;
varying vec3 vTone;
varying vec2 vInfo; // occlusion, dryness

void main() {
  float far = bushFar();
  // far shrubs keep a share of their leaves (their order is random, so the
  // rest thin evenly), each a little larger to keep the crown's cover
  float keep = mix(1.0, uLodKeep, far);
  if (aWind2.z > keep) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float gust;
  vec3 anchor = bushPoint(position) + bushWind(gust);
  vec3 dir = bushDir(aDir);
  vec3 card = bushDir(aCard);
  float seed = fract(aWind2.z * 97.31 + aScale.w * 13.7);
  // each leaf flutters about its stalk at its own rate, more in a gust
  float along = dot(aOffset, aDir);
  float flutter = sin(uTime * (4.2 + seed * 5.0) + seed * 60.0) * (0.05 + 0.4 * gust) * uWind * uSway;
  float size = uLeafSize * pow(aScale.x * aScale.y * aScale.z, 0.12) * inversesqrt(keep);
  vec3 world = anchor + (bushDir(aOffset) + card * along * flutter) * size;

  vec3 heart = aRoot.xyz + vec3(0.0, aScale.y * 0.35, 0.0);
  vRadial = normalize((anchor - heart) / vec3(aScale.x, aScale.y * 1.3, aScale.z));
  vCard = card;
  vDir = dir;
  vUv = uv;
  int idx = int(aBush.x);
  vTone = uTones[idx] * (0.97 + 0.12 * fract(seed * 7.13));
  vInfo = vec2(aWind.w, aWind2.w);
  bushLight(smoothstep(0.0, 0.3, position.y));
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const LEAF_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
${LIGHTING_GLSL}
uniform sampler2D tLeaf;
uniform sampler2D tLeafNormal;
uniform float uLeafTexSize;
uniform vec3 uEarth;
uniform vec3 uUnder;
uniform float uLeafNormal;
varying vec3 vWorld;
varying vec3 vLight;
varying vec2 vUv;
varying vec3 vCard;
varying vec3 vDir;
varying vec3 vRadial;
varying vec3 vTone;
varying vec2 vInfo;

void main() {
  vec4 tex = texture2D(tLeaf, vUv);
  // mip levels average the cut-out away: lift the alpha by the level, so
  // distant leaves keep their size instead of thinning to nothing
  vec2 px = vUv * uLeafTexSize;
  float lod = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
  if (tex.a * (1.0 + 0.3 * lod) < 0.5) discard;

  // the photographed leaf's own veins, edges and blemishes, in the shrub's
  // colour; a few leaves dry and earthy
  float luma = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
  float detail = clamp(luma / 0.2, 0.4, 1.7);
  vec3 base = mix(vTone, uEarth, vInfo.y);
  vec3 col = base * mix(1.0, detail, 0.5);
  // the lowest leaves take the undergrowth's shade
  float low = 1.0 - vLight.z;
  col = mix(col, uUnder, low * 0.18);
  float occ = vInfo.x * mix(1.0, 0.75, low);

  vec3 N = normalize(vCard) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 B = normalize(vDir);
  vec3 T = normalize(cross(B, N));
  vec3 nm = texture2D(tLeafNormal, vUv).xyz * 2.0 - 1.0;
  nm.xy *= uLeafNormal;
  vec3 nLeaf = normalize(T * nm.x + B * nm.y + N * max(nm.z, 0.15));
  // the crown reads as one soft mass, each leaf still its own facet
  vec3 n = normalize(mix(nLeaf, vRadial, 0.55));
  vec3 lit = lightSurfaceShadowed(col, n, 0.55, occ, vLight.x);

  vec3 v = normalize(vWorld - cameraPosition);
  // light through thin leaves: the low sun behind them, and the key behind
  // the blade's far side
  float through = pow(max(dot(v, uSunDir), 0.0), 3.0) * 0.5 * vLight.y + max(dot(-N, uKeyDir), 0.0) * 0.18 * vLight.x;
  lit += uSunColor * col * through * (0.35 + 0.65 * occ) * uLightVar;
  lit += col * formationLight(vWorld, n) * occ;
  // a faint waxy sheen, never a plastic one
  vec3 h = normalize(uKeyDir - v);
  lit += uKeyColor * pow(max(dot(nLeaf, h), 0.0), 20.0) * 0.05 * occ * vLight.x * uLightVar;
  lit = applyAtmosphere(lit, vWorld, 1.0);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

const WOOD_VERT = /* glsl */ `
${BUSH_COMMON}
attribute vec3 aTangent;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vTangent;
varying float vOcc;

void main() {
  float far = bushFar();
  // far away the twigs, then the side branches, are lost in the leaves
  float level = aWind2.z;
  if ((level > 1.5 && far > 0.4) || (level > 0.5 && far > 0.8)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float gust;
  vec3 world = bushPoint(position) + bushWind(gust);
  vNormal = normalize(bushDir(normal / aScale.xyz));
  vTangent = normalize(bushDir(aTangent * aScale.xyz));
  vUv = uv;
  vOcc = aWind.w;
  bushLight(smoothstep(0.0, 0.3, position.y));
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const WOOD_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
${LIGHTING_GLSL}
uniform sampler2D tBark;
uniform sampler2D tBarkNormal;
uniform vec3 uBark;
uniform vec3 uUnder;
varying vec3 vWorld;
varying vec3 vLight;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vTangent;
varying float vOcc;

void main() {
  vec3 tex = texture2D(tBark, vUv).rgb;
  float luma = dot(tex, vec3(0.2126, 0.7152, 0.0722));
  vec3 col = uBark * clamp(luma / 0.075, 0.5, 1.6);
  float low = 1.0 - vLight.z;
  col = mix(col, uUnder * 0.6, low * 0.35);
  vec3 N = normalize(vNormal);
  vec3 B = normalize(vTangent - N * dot(vTangent, N));
  vec3 T = cross(B, N);
  vec3 nm = texture2D(tBarkNormal, vUv).xyz * 2.0 - 1.0;
  vec3 n = normalize(T * nm.x + B * nm.y + N * max(nm.z, 0.2));
  vec3 lit = lightSurfaceShadowed(col, n, 0.35, vOcc * mix(1.0, 0.7, low), vLight.x);
  lit = applyAtmosphere(lit, vWorld, 1.0);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

// ---------------------------------------------------------------------------
// textures

const TEXTURE_BASE = "/hero-scene/bush/";

function placeholderTexture(r, g, b, a) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Loads the leaf atlas and bark (1k / 512 by tier) into the uniforms. Until
 * they arrive the leaves are invisible (a clear placeholder), the wood plain.
 * Resolves either way.
 */
function loadTextures(quality, uniforms, anisotropy, owned) {
  const loader = new THREE.TextureLoader();
  const small = quality.name !== "high";
  const maps = [
    ["tLeaf", `leaf_albedo${small ? "_512" : ""}.webp`, true, false], // (WebP copy of the PNG: scripts/optimize-scene-textures.mjs)
    ["tLeafNormal", `leaf_normal${small ? "_512" : ""}.jpg`, false, false],
    ["tBark", "bark_albedo.jpg", true, true],
    ["tBarkNormal", "bark_normal.jpg", false, true],
  ];
  // (the leaf atlas has alpha: three's own loader; the opaque maps decoded
  // off the main thread, photoTexture.js)
  const load = (file) => (file.endsWith(".jpg") ? loadPhotoTexture(`${TEXTURE_BASE}${file}`) : loader.loadAsync(`${TEXTURE_BASE}${file}`));
  return Promise.all(
    maps.map(([uniform, file, color, repeat]) =>
      load(file)
        // a dropped request must not leave this visit with the placeholder
        .catch(() => load(file))
        .then((texture) => {
          texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
          owned.push(texture);
          uniforms[uniform].value = texture;
        })
        .catch(() => {}),
    ),
  );
}

// ---------------------------------------------------------------------------
// meshes

/** The shrubs' palettes: natural white (default) or the meadow's violet. */
export const BUSH_PALETTES = {
  white: { tones: PALETTE.bushTones, earth: PALETTE.bushEarth, bark: PALETTE.bushBark },
  violet: { tones: PALETTE.bushVioletTones, earth: PALETTE.bushVioletEarth, bark: PALETTE.bushVioletBark },
};

/**
 * @param bushes - bushLayout()
 * @param grid - the height grid (for the ground's slope under each shrub)
 * @returns {{ group, meshes, updateLod, geometries, materials, ready, dispose, setPalette }}
 */
export function* createBushes(quality, shared, bushes, grid, anisotropy = 4) {
  const placeholders = [placeholderTexture(255, 255, 255, 0), placeholderTexture(128, 128, 255, 255), placeholderTexture(90, 82, 78, 255)];
  const [clear, flatNormal, plain] = placeholders;
  const palette = BUSH_PALETTES.white;
  const common = {
    ...shared,
    uLod: { value: new THREE.Vector2(quality.lodNear * 0.8, quality.lodFar * 0.9) },
    uUnder: { value: new THREE.Color(PALETTE.undergrowth) },
    uSway: { value: 1 },
  };
  const leafUniforms = {
    ...common,
    tLeaf: { value: clear },
    tLeafNormal: { value: flatNormal },
    uLeafTexSize: { value: quality.name === "high" ? 1024 : 512 },
    uTones: { value: palette.tones.map((hex) => new THREE.Color(hex)) },
    uEarth: { value: new THREE.Color(palette.earth) },
    uLeafSize: { value: 0.165 * Math.sqrt(quality.bladeWidth ?? 1) },
    uLeafNormal: { value: 1 },
    uLodKeep: { value: quality.bushLeafKeep ?? 0.3 },
  };
  const woodUniforms = {
    ...common,
    tBark: { value: plain },
    tBarkNormal: { value: flatNormal },
    uBark: { value: new THREE.Color(palette.bark) },
  };
  const leafMaterial = new THREE.ShaderMaterial({
    name: "hero-bush-leaves",
    vertexShader: LEAF_VERT,
    fragmentShader: LEAF_FRAG,
    uniforms: leafUniforms,
    side: THREE.DoubleSide,
  });
  const woodMaterial = new THREE.ShaderMaterial({
    name: "hero-bush-wood",
    vertexShader: WOOD_VERT,
    fragmentShader: WOOD_FRAG,
    uniforms: woodUniforms,
  });
  const textures = [];
  const ready = loadTextures(quality, { ...leafUniforms, ...woodUniforms }, anisotropy, textures);

  // every form grown once; each shrub takes a form its kind allows
  const forms = [];
  for (let i = 0; i < FORMS.length; i++) {
    const form = FORMS[i];
    forms.push({ form, ...(yield* growShrub(form, 811 + i * 97, quality.bushLeaves ?? 2400)), list: [] });
  }
  for (const b of bushes) {
    const options = forms.filter((f) => f.form.kinds.includes(b.kind ?? 1));
    options[Math.floor(fract(b.seed * 7.31) * options.length)].list.push(b);
  }

  const group = new THREE.Group();
  group.name = "bushes";
  const meshes = [];
  const geometries = [];
  const parts = [];
  for (const f of forms) {
    if (!f.list.length) continue;
    yield;
    const roots = new Float32Array(f.list.length * 4);
    const scales = new Float32Array(f.list.length * 4);
    const params = new Float32Array(f.list.length * 4);
    const centre = new THREE.Vector3();
    f.list.forEach((b, i) => {
      // the crown's height above the soil, its spread to the layout's radii
      const height = b.ry * (1 - Math.min(b.sink, 0.3)) * 1.5;
      const d = 0.8;
      const gx = (grid.height(b.x + d, b.z) - grid.height(b.x - d, b.z)) / (2 * d);
      const gz = (grid.height(b.x, b.z + d) - grid.height(b.x, b.z - d)) / (2 * d);
      roots.set([b.x, b.y - height * 0.04, b.z, b.yaw], i * 4);
      scales.set([(b.rx * 1.12) / f.halfX, height, (b.rz * 1.12) / f.halfZ, b.seed], i * 4);
      params.set([b.tone, fract(b.seed * 5.77) < 0.5 ? -1 : 1, gx, gz], i * 4);
      centre.add(new THREE.Vector3(b.x, b.y, b.z));
    });
    centre.divideScalar(f.list.length);
    let radius = 0;
    for (const b of f.list) radius = Math.max(radius, Math.hypot(b.x - centre.x, b.y - centre.y, b.z - centre.z) + Math.max(b.rx, b.ry, b.rz) * 1.6 + 0.6);
    const instanced = (source, name, material) => {
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(source.index);
      for (const key of Object.keys(source.attributes)) geometry.setAttribute(key, source.attributes[key]);
      geometry.setAttribute("aRoot", new THREE.InstancedBufferAttribute(roots, 4));
      geometry.setAttribute("aScale", new THREE.InstancedBufferAttribute(scales, 4));
      geometry.setAttribute("aBush", new THREE.InstancedBufferAttribute(params, 4));
      geometry.instanceCount = f.list.length;
      geometry.boundingSphere = new THREE.Sphere(centre.clone(), radius);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `bushes-${name}`;
      mesh.matrixAutoUpdate = false;
      if (quality.reflection) mesh.layers.enable(SCENE_LAYERS.REFLECT);
      group.add(mesh);
      meshes.push(mesh);
      return mesh;
    };
    const wood = woodGeometry(f.wood);
    const leaf = leafGeometry(f.leaves);
    geometries.push(wood.geometry, leaf);
    const slug = f.form.name.replace(/\s+/g, "-");
    parts.push({
      list: f.list,
      wood: instanced(wood.geometry, `${slug}-wood`, woodMaterial),
      leaves: instanced(leaf, `${slug}-leaves`, leafMaterial),
      levelEnds: wood.levelEnds,
      leafIndices: leaf.index.count,
    });
  }

  /** Per form, as much detail as its nearest shrub needs (the shaders thin per shrub). */
  function updateLod(cameraPosition) {
    // (the tier's LOD distances can be tuned live in the debug panel)
    leafUniforms.uLod.value.set(quality.lodNear * 0.8, quality.lodFar * 0.9);
    const [near, far] = leafUniforms.uLod.value.toArray();
    const keepFar = leafUniforms.uLodKeep.value;
    for (const part of parts) {
      let nearest = Infinity;
      for (const b of part.list) nearest = Math.min(nearest, Math.hypot(b.x - cameraPosition.x, b.y - cameraPosition.y, b.z - cameraPosition.z));
      const t = smoothstep(near, far, nearest);
      const leaves = Math.ceil((part.leafIndices / 6) * (1 - (1 - keepFar) * t)) * 6;
      part.leaves.geometry.setDrawRange(0, Math.min(part.leafIndices, leaves));
      part.wood.geometry.setDrawRange(0, part.levelEnds[t > 0.8 ? 0 : t > 0.4 ? 1 : 2]);
    }
  }

  /** Draws only a share of the leaves until called with 1 (the pond's mirror). */
  function thin(share) {
    for (const part of parts) {
      const { geometry } = part.leaves;
      if (share < 1) part.full = geometry.drawRange.count;
      const count = Number.isFinite(part.full) ? part.full : part.leafIndices;
      geometry.setDrawRange(0, share < 1 ? Math.ceil((count * share) / 6) * 6 : count);
    }
  }

  /** Switches the shrubs' colours (debug panel): "white" or "violet". */
  function setPalette(name) {
    const p = BUSH_PALETTES[name] ?? BUSH_PALETTES.white;
    leafUniforms.uTones.value.forEach((c, i) => c.set(p.tones[i % p.tones.length]));
    leafUniforms.uEarth.value.set(p.earth);
    woodUniforms.uBark.value.set(p.bark);
  }

  const dispose = () => {
    textures.forEach((t) => t.dispose());
    placeholders.forEach((t) => t.dispose());
  };

  return { group, meshes, updateLod, thin, geometries, materials: [leafMaterial, woodMaterial], ready, dispose, setPalette, forms: forms.map((f) => ({ name: f.form.name, shrubs: f.list.length, leaves: f.leaves.length })) };
}
