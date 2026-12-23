// The shapes the particle formation takes on its way through the services.
//
// The formation is one population of beads (particles.js). Its home is the
// ball, computed in the shader; every other shape is a list of places, one
// per bead, worked out here once: spread evenly over the shape's surface, and
// matched to the ball so that neighbours stay neighbours and no bead crosses
// the whole figure to reach its place. The GPU then only blends between two
// lists. Pure data (no three.js), so it can be checked in Node.
//
// To add a shape: add it to SHAPES, then name it in JOURNEY_FORMS (config.js).

import { CROWN } from "./crownShape.js";
import { runSteps } from "./steps.js";

const TAU = Math.PI * 2;

export const BALL_RADIUS = 3.15; // metres
export const BALL_LEAN = 0.3; // the ball's axis, leaning (radians)

// Each shape: `point(a, b, i, n, out)` turns two even numbers in 0..1 (and the
// bead's index of n) into a place on its surface:
//   out.p     the place        out.n  the way the surface faces there
//   out.axis  the point inside that deeper beads sink toward
//   out.edge  1 on a crease, 0 away from it (a bead right on a crease faces
//             outward between its two sides, so the line is lit as one)
// Their surfaces are about as large as the ball's (125 m2), so the beads lie
// equally close on all of them.
// `turn` spins the shape about its own upright axis; then its top leans by
// `tilt` toward a viewer standing at `azimuth` (0 = in front of the pond), the
// side its service is seen from.
const CUBE = 2.28; // the box: half a side
const DIAMOND = 4.25; // centre to corner
const ICOSA = icosahedron(3.8); // its side

const creaseAt = (distance, width) => Math.max(0, 1 - distance / width);

/** An icosahedron's faces, as triples of corners, by the length of its side. */
function icosahedron(side) {
  const golden = (1 + Math.sqrt(5)) / 2;
  const corners = [];
  for (const x of [-1, 1]) for (const y of [-golden, golden]) corners.push([x, y, 0], [0, x, y], [y, 0, x]);
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 2.1;
  const faces = [];
  corners.forEach((p, i) =>
    corners.forEach((q, j) =>
      corners.forEach((r, k) => {
        if (i < j && j < k && near(p, q) && near(q, r) && near(p, r)) faces.push([p, q, r].map((c) => c.map((x) => (x * side) / 2)));
      }),
    ),
  );
  return { side, faces };
}

// three straight runs joined by two half circles, swaying a little in depth
function winding(t) {
  const [run, bend] = [3.1, 1.28];
  const arc = Math.PI * bend;
  const total = 3 * run + 2 * arc;
  let at = t * total;
  const z = 0.55 * Math.sin(t * TAU);
  for (const way of [1, -1, 1]) {
    const x = (at === t * total ? -2 : way < 0 ? 0 : 2) * bend;
    if (at <= run || (way > 0 && x > 0)) return [x, way * (at - run / 2), z];
    at -= run;
    if (at <= arc) {
      const a = at / bend;
      return [x + bend - bend * Math.cos(a), way * (run / 2 + bend * Math.sin(a)), z];
    }
    at -= arc;
  }
  return null;
}

/**
 * A round tube along a curve(t), t in 0..1, as a shape's `point`: even by area
 * (the outside of a bend is longer than its inside), an open one closed by half
 * a ball at either end.
 */
function tubeAlong({ radius, closed, curve }) {
  const STEPS = 720;
  let table = null;
  const build = () => {
    const at = Array.from({ length: STEPS + 1 }, (_, i) => curve(i / STEPS));
    const wrap = (i) => (closed ? (i + STEPS) % STEPS : Math.min(STEPS, Math.max(0, i)));
    const way = at.map((_, i) => normalize(at[wrap(i + 1)].map((x, k) => x - at[wrap(i - 1)][k])));
    const length = new Float64Array(STEPS + 1);
    const across = [normalize(cross(way[0], Math.abs(way[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))];
    const bend = [];
    for (let i = 0; i <= STEPS; i++) {
      if (i) {
        length[i] = length[i - 1] + Math.hypot(...at[i].map((x, k) => x - at[i - 1][k]));
        // carried along without twisting
        const last = across[i - 1];
        const lean = last[0] * way[i][0] + last[1] * way[i][1] + last[2] * way[i][2];
        across.push(normalize(last.map((x, k) => x - lean * way[i][k])));
      }
      const [before, after] = [wrap(i - 1), wrap(i + 1)];
      const step = Math.hypot(...at[after].map((x, k) => x - at[before][k]));
      bend.push(way[after].map((x, k) => (x - way[before][k]) / step));
    }
    return { at, way, across, up: way.map((w, i) => cross(w, across[i])), bend, length, total: length[STEPS] };
  };
  return (a, b, i, n, out) => {
    table ??= build();
    const { at, way, across, up, bend, length, total } = table;
    const cap = closed ? 0 : radius / (total + 2 * radius); // each end's share of the area
    const share = (i + 0.5) / n;
    out.edge = 0;
    if (share < cap || share > 1 - cap) {
      const end = share < cap ? 0 : STEPS;
      const h = a; // (equal heights of a ball have equal areas)
      const ring = Math.sqrt(1 - h * h);
      const [c, s] = [Math.cos(b * TAU) * ring, Math.sin(b * TAU) * ring];
      for (let k = 0; k < 3; k++) {
        out.n[k] = across[end][k] * c + up[end][k] * s + way[end][k] * h * (end ? 1 : -1);
        out.axis[k] = at[end][k];
        out.p[k] = out.axis[k] + out.n[k] * radius;
      }
      return;
    }
    const wanted = a * total;
    let lo = 0;
    let hi = STEPS;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (length[mid] <= wanted) lo = mid;
      else hi = mid;
    }
    const f = (wanted - length[lo]) / (length[hi] - length[lo]);
    const mixed = (list, k) => list[lo][k] + (list[hi][k] - list[lo][k]) * f;
    let [x, y] = [0, 0];
    for (let k = 0; k < 3; k++) {
      x += mixed(bend, k) * mixed(across, k) * radius;
      y += mixed(bend, k) * mixed(up, k) * radius;
    }
    let v = b * TAU;
    for (let k = 0; k < 6; k++) v -= (v - x * Math.sin(v) - y * (1 - Math.cos(v)) - b * TAU) / Math.max(0.15, 1 - x * Math.cos(v) - y * Math.sin(v));
    const [c, s] = [Math.cos(v), Math.sin(v)];
    for (let k = 0; k < 3; k++) {
      out.n[k] = mixed(across, k) * c + mixed(up, k) * s;
      out.axis[k] = mixed(at, k);
    }
    const l = Math.hypot(...out.n);
    for (let k = 0; k < 3; k++) {
      out.n[k] /= l;
      out.p[k] = out.axis[k] + out.n[k] * radius;
    }
  };
}

export const SHAPES = {
  // the logo's crown (not in the journey at present: config.js, JOURNEY_FORMS)
  crown: CROWN,

  // the default (BoxGeometry)
  box: {
    turn: 0.62,
    tilt: 0.34,
    azimuth: 0,
    point(a, b, i, n, out) {
      const face = Math.floor((i * 6) / n);
      let u = (a * 2 - 1) * CUBE;
      let v = (b * 2 - 1) * CUBE;
      // beads next to an edge line up on it, so it draws a clean line
      const snap = (x) => (CUBE - Math.abs(x) < 0.045 ? Math.sign(x) * CUBE : x);
      u = snap(u);
      v = snap(v);
      const k = face >> 1;
      const side = face & 1 ? 1 : -1;
      out.p[k] = side * CUBE;
      out.p[(k + 1) % 3] = u;
      out.p[(k + 2) % 3] = v;
      out.n.fill(0);
      out.n[k] = side;
      if (Math.abs(u) === CUBE) out.n[(k + 1) % 3] = Math.sign(u);
      if (Math.abs(v) === CUBE) out.n[(k + 2) % 3] = Math.sign(v);
      out.axis.fill(0);
      out.edge = creaseAt(CUBE - Math.max(Math.abs(u), Math.abs(v)), 0.14);
    },
  },

  // twenty even triangles (IcosahedronGeometry)
  icosahedron: {
    turn: 0.3,
    tilt: 0.2,
    azimuth: 0.42,
    point(a, b, i, n, out) {
      const [p, q, r] = ICOSA.faces[Math.floor((i * 20) / n)];
      if (a + b > 1) [a, b] = [1 - a, 1 - b];
      let c = [a, b, 1 - a - b]; // shares of the face's three corners
      const height = ICOSA.side * Math.sqrt(0.75);
      const least = c.indexOf(Math.min(...c));
      const crease = c[least] * height < 0.045;
      if (crease) {
        const rest = 1 - c[least];
        c = c.map((x, k) => (k === least ? 0 : x / rest));
      }
      for (let k = 0; k < 3; k++) {
        out.p[k] = p[k] * c[0] + q[k] * c[1] + r[k] * c[2];
        // on a crease, straight out between its two sides
        out.n[k] = crease ? out.p[k] : p[k] + q[k] + r[k];
      }
      out.axis.fill(0);
      out.edge = creaseAt(Math.min(...c) * height, 0.14);
    },
  },

  // the (2, 3) knot (TorusKnotGeometry's own curve)
  torusKnot: {
    turn: 0.25,
    tilt: 0.12,
    azimuth: 1.66,
    point: tubeAlong({
      radius: 0.6,
      closed: true,
      curve: (t) => {
        const u = t * 2 * TAU;
        const reach = 1.17 * (2 + Math.cos(1.5 * u));
        return [reach * Math.cos(u), reach * Math.sin(u), 1.17 * 1.35 * Math.sin(1.5 * u)];
      },
    }),
  },

  // a round tube winding up, down and up again (TubeGeometry), its ends closed
  tube: {
    turn: 0.2,
    tilt: 0.1,
    azimuth: -0.22,
    point: tubeAlong({
      radius: 0.86,
      closed: false,
      curve: winding,
    }),
  },

  // a ring (TorusGeometry), facing the camera, which flies through its opening
  torus: {
    turn: 0,
    tilt: 0,
    azimuth: 0,
    point: tubeAlong({ radius: 1.12, closed: true, curve: (t) => [2.75 * Math.cos(t * TAU), 2.75 * Math.sin(t * TAU), 0] }),
  },

  // (OctahedronGeometry; seen from above)
  octahedron: {
    turn: 0.42,
    tilt: -0.24,
    azimuth: -0.44,
    point(a, b, i, n, out) {
      const face = Math.floor((i * 8) / n);
      if (a + b > 1) [a, b] = [1 - a, 1 - b];
      let c = [a, b, 1 - a - b]; // shares of the face's three corners
      // (a corner share x its height above the opposite edge = metres from it)
      const metres = DIAMOND * Math.sqrt(1.5);
      const least = c.indexOf(Math.min(...c));
      if (c[least] * metres < 0.045) {
        const rest = 1 - c[least];
        c = c.map((x, k) => (k === least ? 0 : x / rest));
      }
      for (let k = 0; k < 3; k++) {
        const side = (face >> k) & 1 ? 1 : -1;
        out.p[k] = side * c[k] * DIAMOND;
        out.n[k] = c[k] ? side : 0;
      }
      out.axis.fill(0);
      out.edge = creaseAt(Math.min(...c) * metres, 0.14);
    },
  },
};

function normalize(v) {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Presents a shape to the viewer: spun by its turn, leant toward them, then cocked by its roll. */
function posed({ turn, tilt, azimuth, roll = 0 }) {
  const yaw = (a) => [Math.cos(a), Math.sin(a)];
  const [ct, st] = yaw(turn);
  const [cx, sx] = yaw(tilt);
  const [ca, sa] = yaw(azimuth);
  const [cr, sr] = yaw(roll);
  return (v) => {
    const x0 = ct * v[0] + st * v[2];
    const z0 = -st * v[0] + ct * v[2];
    const y0 = cx * v[1] - sx * z0;
    const z = sx * v[1] + cx * z0;
    const x = cr * x0 - sr * y0;
    const y = sr * x0 + cr * y0;
    v[0] = ca * x + sa * z;
    v[1] = y;
    v[2] = -sa * x + ca * z;
  };
}

// a unit normal and a crease, in one float (10 + 10 + 4 bits: exact)
export function packSurface(n, edge) {
  const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]);
  let x = n[0] / l;
  let y = n[1] / l;
  if (n[2] < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)];
  const bits = (v) => Math.round((v * 0.5 + 0.5) * 1023);
  return (bits(x) * 1024 + bits(y)) * 16 + Math.round(edge * 15);
}

/**
 * Pairs two sets of n points so that beads keep their neighbours: both sets are
 * halved along the same axis again and again, and the halves paired. Returns
 * the index in `to` for each point of `from` (both flat xyz).
 */
export function matchPoints(from, to, n) {
  return runSteps(matchPointsSteps(from, to, n));
}

/** matchPoints, pausing (yield) every so many points sorted: hero-scene/steps.js */
function* matchPointsSteps(from, to, n) {
  const a = Uint32Array.from({ length: n }, (_, i) => i);
  const b = a.slice();
  const result = new Uint32Array(n);
  const stack = [0, n];
  let work = 0;
  while (stack.length) {
    if (work > 16384) {
      work = 0;
      yield;
    }
    const hi = stack.pop();
    const lo = stack.pop();
    if (hi - lo === 1) {
      result[a[lo]] = b[lo];
      continue;
    }
    // the axis along which this group reaches furthest
    let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = lo; i < hi; i++) {
      const at = a[i] * 3;
      const x = from[at];
      const y = from[at + 1];
      const z = from[at + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    let axis = 0;
    let widest = x1 - x0;
    if (y1 - y0 > widest) [axis, widest] = [1, y1 - y0];
    if (z1 - z0 > widest) axis = 2;
    const mid = (lo + hi) >> 1;
    select(a, from, axis, lo, hi - 1, mid);
    select(b, to, axis, lo, hi - 1, mid);
    stack.push(lo, mid, mid, hi);
    work += hi - lo;
  }
  return result;
}

// partly sorts ids[lo..hi] so that the k smallest come first (quickselect)
function select(ids, points, axis, lo, hi, k) {
  while (lo < hi) {
    const pivot = points[ids[(lo + hi) >> 1] * 3 + axis];
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (points[ids[i] * 3 + axis] < pivot) i++;
      while (points[ids[j] * 3 + axis] > pivot) j--;
      if (i <= j) {
        const swap = ids[i];
        ids[i++] = ids[j];
        ids[j--] = swap;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return;
  }
}

/**
 * Every bead's place in a shape. `beads`: the ball's beads, as unit directions
 * (flat xyz) and layers (share of the radius); `groups`: the counts of the
 * families they come in (surface, under it, inside), each spread evenly on its
 * own. Returns { data: xyz + packed surface per bead }. A shape
 * marked `surfaceOnly` spreads them all as one family, on its surface.
 */
export function shapeTargets(name, beads, groups) {
  return runSteps(shapeTargetsSteps(name, beads, groups));
}

/** shapeTargets, pausing (yield) as it goes: hero-scene/steps.js */
export function* shapeTargetsSteps(name, beads, groups) {
  const shape = SHAPES[name];
  const pose = posed(shape);
  const total = groups.reduce((s, c) => s + c, 0);
  if (shape.surfaceOnly) groups = [total];
  const data = new Float32Array(total * 4);
  const out = { p: [0, 0, 0], n: [0, 0, 0], axis: [0, 0, 0], edge: 0 };
  const [cl, sl] = [Math.cos(BALL_LEAN), Math.sin(BALL_LEAN)];
  // (a low-discrepancy sequence: even like the ball's spiral, never a grid)
  const [stepA, stepB] = [0.7548776662466927, 0.5698402909980532];
  let start = 0;
  for (const count of groups) {
    const surface = new Float32Array(count * 3); // for the pairing
    const from = new Float32Array(count * 3);
    const places = new Float32Array(count * 7); // axis, normal, crease
    for (let i = 0; i < count; i++) {
      shape.point((0.5 + i * stepA) % 1, (0.5 + i * stepB) % 1, i, count, out);
      pose(out.p);
      pose(out.n);
      pose(out.axis);
      for (let k = 0; k < 3; k++) {
        surface[i * 3 + k] = out.p[k];
        places[i * 7 + k] = out.axis[k];
      }
      const l = Math.hypot(out.n[0], out.n[1], out.n[2]);
      for (let k = 0; k < 3; k++) places[i * 7 + 3 + k] = out.n[k] / l;
      places[i * 7 + 6] = out.edge;
      const x = beads.directions[(start + i) * 3] * BALL_RADIUS;
      const y = beads.directions[(start + i) * 3 + 1] * BALL_RADIUS;
      const z = beads.directions[(start + i) * 3 + 2] * BALL_RADIUS;
      from[i * 3] = x;
      from[i * 3 + 1] = cl * y - sl * z;
      from[i * 3 + 2] = sl * y + cl * z;
      if ((i & 255) === 255) yield;
    }
    yield;
    const pair = yield* matchPointsSteps(from, surface, count);
    yield;
    const normal = [0, 0, 0];
    for (let i = 0; i < count; i++) {
      const s = pair[i] * 3;
      const [px, py, pz] = [surface[s], surface[s + 1], surface[s + 2]];
      const c = pair[i] * 7;
      const [ax, ay, az] = [places[c], places[c + 1], places[c + 2]];
      const [nx, ny, nz] = [places[c + 3], places[c + 4], places[c + 5]];
      normal[0] = nx;
      normal[1] = ny;
      normal[2] = nz;
      const layer = shape.surfaceOnly ? 1 : beads.layers[start + i];
      // as deep under this surface as under the ball's; the inside in proportion
      const room = (px - ax) * nx + (py - ay) * ny + (pz - az) * nz;
      const k = layer > 0.93 ? Math.max(0, 1 - ((1 - layer) * BALL_RADIUS) / room) : layer;
      const at = (start + i) * 4;
      data[at] = ax + (px - ax) * k;
      data[at + 1] = ay + (py - ay) * k;
      data[at + 2] = az + (pz - az) * k;
      data[at + 3] = packSurface(normal, places[c + 6]);
      if ((i & 511) === 511) yield;
    }
    start += count;
  }
  return { data };
}

/**
 * The formation's own pace. The scroll says which shape it should be (0 the
 * first of the journey, 1 the next, fractions in between); this follows it,
 * easing in and out, but never faster than a shape can be read as it turns
 * into the next. However fast the scroll, it passes through every shape on the
 * way and never jumps; more than a shape behind, it hurries, and `urgency`
 * (0..1: the camera closing in) hurries it further, so the ball is whole again
 * when the camera reaches it.
 */
export function createFormFollower({ pace, smoothTime }) {
  let value = 0;
  let speed = 0;
  return {
    get value() {
      return value;
    },
    jump(to) {
      value = to;
      speed = 0;
    },
    step(target, dt, urgency = 0) {
      if (dt <= 0) return value;
      const away = target - value;
      if (Math.abs(away) < 1e-4 && Math.abs(speed) < 1e-3) {
        value = target;
        speed = 0;
        return value;
      }
      const limit = pace * Math.max(1, Math.abs(away) * 1.4 - 0.4) * (1 + 1.5 * urgency);
      const wanted = Math.min(limit, Math.max(-limit, away / smoothTime));
      speed += (wanted - speed) * (1 - Math.exp((-dt * 4) / smoothTime));
      const next = value + speed * dt;
      // never past the target
      value = (target - next) * away <= 0 ? target : next;
      if (value === target) speed = 0;
      return value;
    },
  };
}
