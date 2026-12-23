// The formation's shapes (formations.js): real surfaces, evenly covered, and
// reached without jumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BALL_RADIUS, SHAPES, createFormFollower, matchPoints, shapeTargets } from "./formations.js";
import { VORTEX_CENTER } from "./field.js";
import { APPROACH, CAMERA_KEYS, LAST_FORM, FORM_PACE, FORM_SCHEDULE, HEADING_SCHEDULE, JOURNEY_FORMS } from "./config.js";

const N = 6000;
const directions = new Float32Array(N * 3);
for (let i = 0; i < N; i++) {
  const y = 1 - (2 * i + 1) / N;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  directions.set([Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)], i * 3);
}
const beads = { directions, layers: new Array(N).fill(1) };

test("every journey shape exists, the box opens the intro, a ring closes it", () => {
  for (const name of JOURNEY_FORMS) assert.ok(name === "sphere" || SHAPES[name], name);
  assert.deepEqual(JOURNEY_FORMS, ["box", "icosahedron", "torusKnot", "octahedron", "tube", "torus"]);
  assert.equal(FORM_SCHEDULE.length, LAST_FORM);
});

test("shapes change between headings, and the last one is the ring the camera flies through", () => {
  FORM_SCHEDULE.forEach(([start, end], i) => {
    assert.ok(start >= HEADING_SCHEDULE[i].out[0], "the last heading is leaving");
    const next = HEADING_SCHEDULE[i + 1];
    assert.ok(end <= next.in[1], "the shape is whole when its heading is");
    if (i) assert.ok(start >= FORM_SCHEDULE[i - 1][1]);
  });
  assert.ok(FORM_SCHEDULE.at(-1)[1] <= APPROACH.start);
});

for (const name of Object.keys(SHAPES)) {
  test(`${name}: evenly covered, the same every time, near the ball's size`, () => {
    const { data } = shapeTargets(name, beads, [N]);
    assert.deepEqual(data, shapeTargets(name, beads, [N]).data);
    const cells = new Map();
    let moved = 0;
    for (let i = 0; i < N; i++) {
      const p = data.subarray(i * 4, i * 4 + 3);
      assert.ok(p.every(Number.isFinite));
      const r = Math.hypot(...p);
      assert.ok(r < (name === "crown" ? 5.1 : 4.6), `${name} reaches ${r}`);
      moved += Math.hypot(...[0, 1, 2].map((k) => p[k] - directions[i * 3 + k] * BALL_RADIUS)) / N;
      const key = [...p].map((v) => Math.floor(v / 0.25)).join();
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(p);
    }
    // no holes or heaps: the nearest neighbour is about as far everywhere
    const gaps = [];
    for (let i = 0; i < N; i += 7) {
      const p = data.subarray(i * 4, i * 4 + 3);
      const c = [...p].map((v) => Math.floor(v / 0.25));
      let best = Infinity;
      for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) {
        for (const q of cells.get([c[0] + x, c[1] + y, c[2] + z].join()) ?? []) {
          const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          if (d > 1e-6 && d < best) best = d;
        }
      }
      gaps.push(best);
    }
    assert.ok(Math.max(...gaps) < 0.24, `${name}: a hole of ${Math.max(...gaps)}`);
    assert.ok(moved < (name === "crown" ? 2.8 : 2.4), `${name}: beads travel ${moved} m on average`);
  });
}

test("the camera flies through the ring's opening, not its beads", () => {
  const { data } = shapeTargets("torus", beads, [N]);
  for (let i = 0; i < N; i++) {
    const [x, y] = [data[i * 4], data[i * 4 + 1]];
    assert.ok(Math.hypot(x, y) > 1.6, "nothing in the opening");
  }
  const last = CAMERA_KEYS.at(-1);
  assert.deepEqual([last.pos[0], last.pos[1]], [VORTEX_CENTER.x, VORTEX_CENTER.y]);
  assert.ok(last.pos[2] < VORTEX_CENTER.z - 2, "and out behind it");
});

test("the crown keeps the logo's proportions", () => {
  // upright again: its own turn undone, so the band is level
  const { data } = shapeTargets("crown", beads, [N]);
  const [c, s] = [Math.cos(SHAPES.crown.roll), Math.sin(SHAPES.crown.roll)];
  let [left, right, low, high, tip] = [0, 0, Infinity, -Infinity, 0];
  let band = 0;
  for (let i = 0; i < N; i++) {
    const x = c * data[i * 4] + s * data[i * 4 + 1];
    const y = -s * data[i * 4] + c * data[i * 4 + 1];
    left = Math.min(left, x);
    right = Math.max(right, x);
    low = Math.min(low, y);
    if (y > high) [high, tip] = [y, x];
    if (y < -2.1) band = Math.max(band, Math.abs(x));
  }
  assert.ok(Math.abs(left + right) < 0.15, "symmetrical");
  assert.ok(Math.abs(tip) < 0.35, "its one peak is in the middle");
  assert.ok((right - left) / (2 * band) > 1.2, "it opens upward");
  const proportion = (right - left) / (high - low);
  assert.ok(proportion > 1.35 && proportion < 1.85, `width to height ${proportion}`);
});

test("pairing uses every place exactly once", () => {
  const to = directions.slice().reverse();
  assert.equal(new Set(matchPoints(directions, to, N)).size, N);
});

for (const hz of [30, 60, 144]) {
  test(`the shape follows the scroll without jumps at ${hz} Hz, both ways`, () => {
    const follower = createFormFollower(FORM_PACE);
    const run = (target, seconds) => {
      let steepest = 0;
      for (let t = 0; t < seconds; t += 1 / hz) {
        const before = follower.value;
        follower.step(target, 1 / hz);
        steepest = Math.max(steepest, Math.abs(follower.value - before) * hz);
        assert.ok((follower.value - before) * Math.sign(target - before) >= 0, "never backs off");
      }
      return steepest;
    };
    assert.ok(run(1, 2.4) <= FORM_PACE.pace + 1e-6, "one shape at its own pace");
    assert.equal(follower.value, 1);
    // flung to the end and back: hurried, but through every shape
    assert.ok(run(5, 7) <= FORM_PACE.pace * 5.2 + 1e-6);
    assert.equal(follower.value, 5);
    run(0, 8);
    assert.equal(follower.value, 0);
  });
}
