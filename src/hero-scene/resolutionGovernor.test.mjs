import test from "node:test";
import assert from "node:assert/strict";
import { ResolutionGovernor } from "./resolutionGovernor.js";

// runs `seconds` of frames whose length is frameMs(ratio); returns the ratios used
function run(governor, clock, seconds, frameMs) {
  const seen = [governor.ratio];
  const end = clock.now + seconds * 1000;
  while (clock.now < end) {
    clock.now += frameMs(governor.ratio);
    if (governor.sample(clock.now)) seen.push(governor.ratio);
  }
  return seen;
}
const create = (intended = 1.5, floor = 0.8) => {
  const governor = new ResolutionGovernor();
  governor.setRange(intended, floor);
  return governor;
};

test("a capable device stays at the intended resolution", () => {
  assert.deepEqual(run(create(), { now: 1 }, 60, () => 7), [1.5]);
});

test("a slow start-up burst (the page mounting, shaders compiling) changes nothing", () => {
  const governor = create();
  const clock = { now: 1 };
  run(governor, clock, 2.8, () => 60);
  run(governor, clock, 10, () => 8);
  assert.equal(governor.ratio, 1.5);
});

test("a temporary slowdown is recovered from", () => {
  const governor = create();
  const clock = { now: 1 };
  run(governor, clock, 4, () => 8);
  run(governor, clock, 5, (ratio) => 40 * (ratio / 1.5) ** 2);
  assert.ok(governor.ratio < 1.5);
  run(governor, clock, 20, () => 8);
  assert.equal(governor.ratio, 1.5);
});

test("slowness that resolution cannot fix gives the full resolution back", () => {
  const governor = create();
  const seen = run(governor, { now: 1 }, 25, () => 33.3);
  assert.deepEqual(seen, [1.5, 1.5 * 0.8, 1.5]);
});

test("a device too slow for the full resolution settles instead of pumping", () => {
  const governor = create();
  const clock = { now: 1 };
  const seen = run(governor, clock, 240, (ratio) => Math.max(8, 32 * (ratio / 1.5) ** 2));
  assert.ok(seen.length <= 12, `${seen.length} changes in 4 minutes`);
  assert.ok(Math.min(...seen) >= 0.8);
});

test("never below the floor, and a 1x screen's floor is respected", () => {
  const governor = create(1, 0.8);
  const seen = run(governor, { now: 1 }, 30, (ratio) => 120 * ratio ** 2);
  assert.deepEqual(seen, [1, 0.8]);
});

test("a hidden tab is not a slow device", () => {
  const governor = create();
  const clock = { now: 1 };
  run(governor, clock, 5, () => 8);
  clock.now += 60000;
  assert.deepEqual(run(governor, clock, 2.5, () => 50), [1.5]);
});
