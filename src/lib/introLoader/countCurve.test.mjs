import test from "node:test";
import assert from "node:assert/strict";
import { finishingTimes, waitingSpeed, waitingTimes } from "./countCurve.js";

const rises = (times) => times.every((t, i) => i === 0 || t > times[i - 1]);

test("waiting: every number in turn, slower and slower", () => {
  const times = waitingTimes(95, 2800);
  assert.equal(times.length, 96);
  assert.equal(Math.abs(times[0]), 0);
  assert.ok(rises(times) && times.every(Number.isFinite));
  assert.ok(times[90] - times[89] > times[10] - times[9]);
});

test("finishing: on to exactly 100 from wherever it is, never backwards", () => {
  for (const from of [0, 1, 37, 80, 95, 99]) {
    const times = finishingTimes(from, waitingSpeed(from, 95, 2800), 1000);
    assert.equal(times.length, 101 - from);
    assert.equal(times[0], 0);
    assert.equal(times.at(-1), 1000);
    assert.ok(rises(times), `from ${from}`);
  }
  assert.deepEqual(finishingTimes(100, 0, 1000), [0]);
});
