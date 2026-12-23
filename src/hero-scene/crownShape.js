// The crown the particle formation opens with: the one in the Creatica logo
// (public/logo/CROWN.svg), as a closed 3D figure. Its proportions are measured
// from the drawing, in shares of the band's radius: a band of pearls, a pleated
// wall that hangs in scallops, an orchid with a tall spire in front
// (and a lower one behind), a leaf and an outward scroll at either side, a bud between them.
//
// Nothing here is drawn: these surfaces only say where the beads go
// (formations.js). Each part is a sweep - an elliptical section carried along
// a spine - laid out flat (x along the band, y up, z outward) and then wrapped
// round the crown. Beads are dealt to the parts by area, so they lie equally
// close everywhere. Pure data, checked in Node.

const TAU = Math.PI * 2;
const SIZE = 1.1; // the whole figure, against the metres below
const RADIUS = 2.62; // of the band, metres
const LIFT = -2.3; // the crown's foot below the middle of the formation
const BAND = 0.84; // the band's height
const FRONT = 0;
const SIDE = Math.PI / 2;
const BACK = Math.PI;

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

// the crown opens upward
const radiusAt = (y) => RADIUS + 0.03 * y + 0.035 * y * y;

/** Wraps a flat place (x along the band, y up, z outward) round the crown at `angle`. */
function wrap(p, angle, out) {
  const r = radiusAt(p[1]) + p[2];
  const a = angle + p[0] / RADIUS;
  out[0] = r * Math.sin(a) * SIZE;
  out[1] = (p[1] + LIFT) * SIZE;
  out[2] = r * Math.cos(a) * SIZE;
}

/*
 * One part. spine(u) -> [x, y, z]; width(u), thick(u): half the section's axes;
 * plane: the way its flat side faces ("z" outward, "x" along the band, "y" up);
 * cup: how far its rims bend toward that side; arc: the share of the section
 * that exists; line: width of the light outline drawn along its rims (metres);
 * mark(u, v): more light lines, 0..1; density: beads against the other parts.
 */
function sweep({ angle = 0, spine, width, thick, plane = "z", cup = 0, arc = [0, 1], line = 0, mark, density = () => 1, grid = [22, 14] }) {
  const [nu, nv] = grid;
  const row = nv + 1;
  const size = (nu + 1) * row;
  const p = new Float32Array(size * 3);
  const axis = new Float32Array(size * 3);
  const n = new Float32Array(size * 3);
  const edge = new Float32Array(size);
  const face = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[plane];
  const flat = [0, 0, 0];
  const placed = [0, 0, 0];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const c = spine(u);
    const [before, after] = [spine(Math.max(0, u - 1e-3)), spine(Math.min(1, u + 1e-3))];
    const t = [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
    const s = [t[1] * face[2] - t[2] * face[1], t[2] * face[0] - t[0] * face[2], t[0] * face[1] - t[1] * face[0]];
    const l = Math.hypot(...s) || 1;
    const [w, h] = [width(u), thick(u)];
    for (let j = 0; j <= nv; j++) {
      const v = mix(arc[0], arc[1], j / nv);
      const [x, y] = [Math.cos(v * TAU), Math.sin(v * TAU)];
      const at = i * row + j;
      const bend = cup * w * x * x;
      for (let k = 0; k < 3; k++) flat[k] = c[k] + (s[k] / l) * w * x + face[k] * (h * y + bend);
      wrap(flat, angle, placed);
      p.set(placed, at * 3);
      // (deeper beads sink to the section's own middle line)
      const inner = x * Math.max(0, 1 - h / Math.max(w, h));
      for (let k = 0; k < 3; k++) flat[k] = c[k] + (s[k] / l) * w * inner + face[k] * bend;
      wrap(flat, angle, placed);
      axis.set(placed, at * 3);
      const rim = line ? Math.max(0, 1 - (w * (1 - Math.abs(x))) / line) : 0;
      // (never quite 1: the shader reads a full crease back as none on some sides)
      edge[at] = Math.min(14 / 15, Math.max(rim, mark ? mark(u, v) : 0));
    }
  }
  // the way the surface faces, and each cell's area
  const cumulative = new Float64Array(nu * nv);
  const ends = new Float64Array(nu);
  let area = 0;
  const d = (a, b, k) => p[a * 3 + k] - p[b * 3 + k];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const at = i * row + j;
      const [i0, i1] = [Math.max(0, i - 1) * row + j, Math.min(nu, i + 1) * row + j];
      // (a full section closes on itself)
      const whole = arc[1] - arc[0] === 1;
      const [j0, j1] = [i * row + (j ? j - 1 : whole ? nv - 1 : 0), i * row + (j < nv ? j + 1 : whole ? 1 : nv)];
      const a = [d(i1, i0, 0), d(i1, i0, 1), d(i1, i0, 2)];
      const b = [d(j1, j0, 0), d(j1, j0, 1), d(j1, j0, 2)];
      const g = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const out = [p[at * 3] - axis[at * 3], p[at * 3 + 1] - axis[at * 3 + 1], p[at * 3 + 2] - axis[at * 3 + 2]];
      let l = Math.hypot(...g);
      const away = l > 1e-7 ? g : Math.hypot(...out) > 1e-6 ? out : a; // (a tip has no side)
      l = Math.hypot(...away) || 1;
      const sign = away === a ? (i ? 1 : -1) : away[0] * out[0] + away[1] * out[1] + away[2] * out[2] < 0 ? -1 : 1;
      for (let k = 0; k < 3; k++) n[at * 3 + k] = (sign * away[k]) / l;
      if (i < nu && j < nv) {
        const [r, q] = [at + row, at + 1];
        const e = [d(r, at, 0), d(r, at, 1), d(r, at, 2)];
        const f = [d(q, at, 0), d(q, at, 1), d(q, at, 2)];
        const e2 = [d(r + 1, q, 0), d(r + 1, q, 1), d(r + 1, q, 2)];
        const m = e.map((x, k) => (x + e2[k]) / 2);
        area += Math.hypot(m[1] * f[2] - m[2] * f[1], m[2] * f[0] - m[0] * f[2], m[0] * f[1] - m[1] * f[0]) * density((i + 0.5) / nu, mix(arc[0], arc[1], (j + 0.5) / nv));
        cumulative[i * nv + j] = area;
      }
    }
    if (i < nu) ends[i] = area;
  }
  return { nu, nv, p, axis, n, edge, cumulative, ends, area };
}

// the first entry in list[from..to] that is above x
function above(list, x, from, to) {
  while (from < to) {
    const mid = (from + to) >> 1;
    if (list[mid] > x) to = mid;
    else from = mid + 1;
  }
  return from;
}

/** A place on a part for two even numbers in 0..1, evenly by area. */
function placeOn(part, a, b, out) {
  const { nu, nv, p, axis, n, edge, cumulative, ends, area } = part;
  const wantedU = a * area;
  const i = above(ends, wantedU, 0, nu - 1);
  const start = i ? ends[i - 1] : 0;
  const fu = Math.min(1, (wantedU - start) / (ends[i] - start || 1));
  const wantedV = start + b * (ends[i] - start);
  const cell = above(cumulative, wantedV, i * nv, i * nv + nv - 1);
  const low = cell ? cumulative[cell - 1] : 0;
  const fv = Math.min(1, Math.max(0, (wantedV - low) / (cumulative[cell] - low || 1)));
  const at = i * (nv + 1) + (cell - i * nv);
  const [w00, w10, w01, w11] = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
  const up = at + nv + 1;
  const between = (list, stride, k) =>
    list[at * stride + k] * w00 + list[up * stride + k] * w10 + list[(at + 1) * stride + k] * w01 + list[(up + 1) * stride + k] * w11;
  for (let k = 0; k < 3; k++) {
    out.p[k] = between(p, 3, k);
    out.axis[k] = between(axis, 3, k);
    out.n[k] = between(n, 3, k);
  }
  if (Math.hypot(...out.n) < 1e-3) for (let k = 0; k < 3; k++) out.n[k] = n[at * 3 + k];
  out.edge = between(edge, 1, 0);
}

// -- the parts -----------------------------------------------------------------

const constant = (x) => () => x;
const bezier = (a, b, c, d) => (t) => {
  const s = 1 - t;
  return a.map((x, k) => s * s * s * x + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]);
};

// a petal or leaf from `base`, along `direction` (radians, in its plane), whose
// tip bends aside by `bend`
function petal({ angle, base, direction, length, half, bend = 0, lift = 0.12, plane = "z", thick = 0.085, cup = 0.18, line = 0.085, fullest = 0.55 }) {
  const [c, s] = [Math.cos(direction), Math.sin(direction)];
  const spine = (u) => {
    const [along, aside] = [length * u, bend * u * u];
    const [a, y] = [c * along - s * aside, s * along + c * aside];
    return plane === "z" ? [base[0] + a, base[1] + y, base[2] + lift * Math.sin(Math.PI * u)] : [base[0], base[1] + y, base[2] + a];
  };
  const power = Math.log(0.5) / Math.log(fullest); // where it is widest
  const outline = (u) => Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, power))), 0.82);
  return sweep({
    angle,
    spine,
    plane,
    width: (u) => half * outline(u) + 0.012,
    thick: (u) => thick * Math.pow(outline(u), 0.5) + 0.01,
    cup,
    line,
    // a vein down the middle
    mark: (u, v) => (Math.abs(Math.cos(v * TAU)) < 0.13 && u > 0.12 && u < 0.8 ? 0.55 : 0),
    grid: [20, 20],
  });
}

// an acanthus scroll: a stem that rises, then winds up on itself. `side` +1 or
// -1: the way it turns; `reach`: the radius of its curl
function scroll({ angle, from, rise, reach, side = 1, plane = "z", thick, turns = 1.35, out = 0 }) {
  const top = [rise[0], rise[1]];
  const points = [];
  const steps = 60;
  const stem = bezier([from[0], from[1]], [from[0], mix(from[1], top[1], 0.45)], [top[0] - side * reach * 0.95, mix(from[1], top[1], 0.62)], [top[0] - side * reach, top[1]]);
  for (let i = 0; i <= steps * 0.4; i++) points.push(stem(i / (steps * 0.4)));
  // the curl, tightening: over the top, outward, down and back in
  for (let i = 1; i <= steps * 0.6; i++) {
    const t = i / (steps * 0.6);
    const a = Math.PI - t * turns * TAU;
    const r = reach * mix(1, 0.3, Math.pow(t, 0.8));
    points.push([top[0] + side * Math.cos(a) * r, top[1] + Math.sin(a) * r]);
  }
  const spine = (u) => {
    const x = u * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(x));
    const [p, q] = [points[i], points[i + 1]];
    const [a, y] = [mix(p[0], q[0], x - i), mix(p[1], q[1], x - i)];
    return plane === "z" ? [a, y, out + 0.1 * Math.sin(Math.PI * u)] : [0, y, a];
  };
  const body = (u) => mix(0.6, 1, ease(Math.min(1, u * 2.5))) * mix(1, 0.42, ease(Math.max(0, u - 0.45) / 0.55));
  return sweep({
    angle,
    spine,
    plane,
    width: (u) => thick * body(u),
    thick: (u) => thick * 0.85 * body(u),
    line: thick * 0.22,
    grid: [56, 12],
  });
}

function ball({ angle, at, radius, height = radius, half = false, light = 0, mark, grid = [12, 14] }) {
  const round = (u) => Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2));
  return sweep({
    angle,
    // (evenly round: the poles are not pinched)
    spine: (u) => [at[0], at[1] - Math.cos(u * Math.PI) * height, at[2]],
    width: (u) => radius * round((1 - Math.cos(u * Math.PI)) / 2) + 0.004,
    thick: (u) => radius * round((1 - Math.cos(u * Math.PI)) / 2) + 0.004,
    arc: half ? [0, 0.5] : [0, 1],
    mark: mark ?? constant(light),
    grid,
  });
}

// how high the wall stands: scallops hanging between the eight ornaments
const SCALLOPS = 8;
function wallTop(angle) {
  const x = Math.abs((((angle / TAU) * SCALLOPS + 100) % 1) * 2 - 1); // 0 mid-scallop, 1 at an ornament
  return 1.3 + 0.62 * Math.pow(x, 2.4);
}

function ring({ y, out, width, thick, line = 0 }) {
  return sweep({
    spine: (u) => [u * TAU * RADIUS, y, out],
    width: constant(width),
    thick: constant(thick),
    line,
    grid: [96, 12],
  });
}

function buildBand() {
  const parts = [ring({ y: 0.12, out: 0.09, width: 0.13, thick: 0.15 }), ring({ y: BAND - 0.1, out: 0.09, width: 0.11, thick: 0.15 })];
  // the channel the pearls sit in
  parts.push(ring({ y: BAND / 2, out: -0.02, width: BAND / 2 - 0.1, thick: 0.07 }));
  const pearls = 36;
  for (let i = 0; i < pearls; i++) {
    parts.push(ball({ angle: (i / pearls) * TAU, at: [0, BAND / 2 + 0.01, 0.05], radius: 0.185, half: true, light: 0.95, grid: [8, 8] }));
  }
  return parts;
}

function buildWall() {
  const top = (u) => wallTop(u * TAU);
  const parts = [
    sweep({
      spine: (u) => [u * TAU * RADIUS, (BAND - 0.05 + top(u)) / 2, 0.015 * Math.sin(u * TAU * 80)],
      width: (u) => (top(u) - BAND + 0.05) / 2,
      thick: constant(0.085),
      // pleats, as the drawing hatches it
      mark: (u, v) => (v < 0.5 ? 0.26 * Math.max(0, Math.sin(u * TAU * 80)) : 0),
      density: (u, v) => (v > 0.5 ? 0.8 : 1), // (its inside is in shade)
      grid: [480, 16],
    }),
  ];
  // the swags along its scallops, fullest where they hang lowest
  for (let i = 0; i < SCALLOPS; i++) {
    const angle = ((i + 0.5) / SCALLOPS) * TAU;
    const span = (TAU * RADIUS) / SCALLOPS;
    parts.push(
      sweep({
        angle,
        spine: (u) => [(u - 0.5) * span * 0.97, wallTop(angle + ((u - 0.5) * span * 0.97) / RADIUS) - 0.02, 0.07],
        width: (u) => 0.055 + 0.13 * Math.sin(Math.PI * u) ** 1.3,
        thick: (u) => 0.055 + 0.075 * Math.sin(Math.PI * u),
        line: 0.05,
        grid: [30, 12],
      }),
    );
  }
  // a small leaf on the wall below every ornament
  for (let i = 0; i < SCALLOPS; i++) {
    const angle = (i / SCALLOPS) * TAU;
    for (const [direction, length] of [[Math.PI / 2, 0.5], [Math.PI * 0.27, 0.38], [Math.PI * 0.73, 0.38]]) {
      parts.push(petal({ angle, base: [0, 0.98, 0.1], direction, length, half: 0.095, thick: 0.05, cup: 0, lift: 0.03, line: 0.05 }));
    }
  }
  return parts;
}

// the five petals an orchid shows round its lip; the sixth place is the spire's
function orchid(angle, size, y) {
  const parts = [];
  for (const side of [1, -1]) {
    const at = (degrees) => (side > 0 ? degrees : 180 - degrees) * (Math.PI / 180);
    parts.push(
      petal({ angle, base: [side * 0.1 * size, y + 0.08, 0.12], direction: at(27), length: 1.42 * size, half: 0.36 * size, bend: side * 0.26, lift: 0.2 }),
      petal({ angle, base: [side * 0.1 * size, y - 0.05, 0.19], direction: at(-17), length: 1.2 * size, half: 0.32 * size, bend: side * 0.1, lift: 0.22 }),
      petal({ angle, base: [side * 0.06 * size, y - 0.1, 0.14], direction: at(-62), length: 0.86 * size, half: 0.25 * size, bend: side * 0.08, lift: 0.14 }),
    );
  }
  parts.push(ball({ angle, at: [0, y, 0.3], radius: 0.23 * size, height: 0.3 * size, mark: (u, v) => (Math.abs(Math.cos(v * TAU)) > 0.86 || u < 0.12 || u > 0.88 ? 1 : 0) }));
  return parts;
}

function leaves(angle, y, size, spread, out = 0.05) {
  return spread.map(([degrees, length]) =>
    petal({ angle, base: [0, y, out], direction: (degrees * Math.PI) / 180, length: length * size, half: 0.13 * size, thick: 0.06, lift: 0.02, cup: 0.05, line: 0.055, fullest: 0.62 }),
  );
}

// in front: the orchid, its spire between two scrolls, and the jewel
function buildSpire(angle) {
  const y = 2.28;
  const parts = orchid(angle, 1, y);
  parts.push(petal({ angle, base: [0, y + 0.1, 0.06], direction: Math.PI / 2, length: 2.06, half: 0.27, thick: 0.11, lift: 0.08, line: 0.075, fullest: 0.36 }));
  for (const side of [1, -1]) {
    parts.push(scroll({ angle, from: [side * 0.2, y + 0.2], rise: [side * 0.64, y + 1.02], reach: 0.27, side, thick: 0.135, out: 0.05 }));
  }
  parts.push(...leaves(angle, 4.02, 1, [[90, 0.5], [42, 0.48], [138, 0.48], [8, 0.34], [172, 0.34]]));
  const top = 4.7;
  parts.push(ball({ angle, at: [0, top, 0.05], radius: 0.15, light: 1 }));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    parts.push(ball({ angle, at: [Math.cos(a) * 0.235, top + Math.sin(a) * 0.235, 0.05], radius: 0.085, light: 0.55, grid: [6, 8] }));
  }
  return parts;
}

// at either side: a tall leaf and a great scroll leaning out, over an orchid
function buildScroll(angle) {
  const y = 2.1;
  return [
    ...orchid(angle, 0.86, y),
    petal({ angle, base: [0, y - 0.1, 0.06], direction: Math.PI / 2 - 0.02, length: 1.95, half: 0.33, bend: 0.12, plane: "x", thick: 0.1, cup: 0, line: 0.085, fullest: 0.45 }),
    petal({ angle, base: [0, y + 0.1, 0.0], direction: Math.PI / 2, length: 1.6, half: 0.27, thick: 0.09, lift: 0.05, fullest: 0.45 }),
    scroll({ angle, from: [0.12, y - 0.35], rise: [0.86, y + 0.84], reach: 0.4, plane: "x", thick: 0.185, turns: 1.4 }),
    scroll({ angle, from: [0.02, y - 0.75], rise: [0.3, y - 0.22], reach: 0.17, plane: "x", thick: 0.1, turns: 1.2 }),
  ];
}

// behind: an orchid alone, low enough to leave the one spire its outline
function buildBack(angle) {
  return [...orchid(angle, 0.86, 2.0), ...leaves(angle, 2.1, 1, [[90, 1], [58, 0.8], [122, 0.8]])];
}

// between them: a bud in its cup, drawn round its outline, with a tuft of leaves
function buildBud(angle) {
  const y = 2.36;
  const outline = (u, v) => (Math.abs(Math.cos(v * TAU)) > 0.82 || u < 0.1 || u > 0.9 ? 0.9 : 0);
  const parts = [ball({ angle, at: [0, y, 0.06], radius: 0.34, height: 0.54, mark: outline, grid: [20, 40] })];
  parts.push(...leaves(angle, y + 0.45, 1, [[90, 0.62], [58, 0.55], [122, 0.55], [26, 0.42], [154, 0.42]]));
  for (const side of [1, -1]) {
    parts.push(scroll({ angle, from: [side * 0.04, y - 0.62], rise: [side * 0.47, y - 0.42], reach: 0.13, side, thick: 0.075, turns: 1.1, out: 0.08 }));
  }
  return parts;
}

let crown = null;
function build() {
  const parts = [...buildBand(), ...buildWall(), ...buildSpire(FRONT), ...buildBack(BACK)];
  for (const side of [SIDE, -SIDE]) parts.push(...buildScroll(side));
  for (const quarter of [1, 3, 5, 7]) parts.push(...buildBud((quarter * Math.PI) / 4));
  const ends = new Float64Array(parts.length);
  let area = 0;
  parts.forEach((part, i) => {
    area += part.area;
    ends[i] = area;
  });
  return { parts, ends, area };
}

/** The crown as one of the formation's shapes (formations.js: SHAPES). */
export const CROWN = {
  turn: 0,
  tilt: 0.1,
  // cocked, as in the logo
  roll: 0.15,
  azimuth: 0,
  // every bead lies on its surface: its parts are too fine for beads beneath
  surfaceOnly: true,
  point(a, b, i, n, out) {
    crown ??= build();
    const part = above(crown.ends, ((i + 0.5) / n) * crown.area, 0, crown.parts.length - 1);
    placeOn(crown.parts[part], a, b, out);
  },
};
export const crownArea = () => (crown ??= build()).area;
