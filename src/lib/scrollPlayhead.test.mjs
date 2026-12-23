// The virtual scroll playhead (scrollPlayhead.js) with the hero's tuning
// (hero-scene/config.js), driven by simulated scroll input.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlayhead } from "./scrollPlayhead.js";
import { FLASH, HEADING_SCHEDULE, HERO_PLAYHEAD, TIMELINE_LENGTH, heroSpeedLimit } from "../hero-scene/config.js";

test("from Services, a scroll back up can always reach under the flash", () => {
  assert.ok(HERO_PLAYHEAD.maxLag > FLASH.fadeEnd - FLASH.covered);
});

const make = () =>
  createPlayhead({
    length: TIMELINE_LENGTH,
    smoothTime: HERO_PLAYHEAD.smoothTime,
    maxAccel: HERO_PLAYHEAD.maxAccel,
    maxDecel: HERO_PLAYHEAD.maxDecel,
    maxJerk: HERO_PLAYHEAD.maxJerk,
    rounding: HERO_PLAYHEAD.rounding,
    speedLimit: (x) => heroSpeedLimit(x),
  });

// runs `seconds` at `hz`, with target(t) as the scroll's target; returns
// samples { t, x, v }
function run(hz, seconds, target, playhead = make()) {
  const dt = 1 / hz;
  const out = [];
  for (let t = 0; t <= seconds; t += dt) {
    playhead.setInput(0, target(t));
    playhead.step(dt);
    out.push({ t: t + dt, x: playhead.state.currentProgress, v: playhead.state.renderVelocity });
  }
  return out;
}

const timeBetween = (samples, a, b) => {
  const s = samples.find((p) => p.x >= a);
  const e = samples.find((p) => p.x >= b);
  return e.t - s.t;
};

test("a huge jump of the target is crossed stage by stage, never at once", () => {
  const samples = run(60, 30, () => TIMELINE_LENGTH);
  for (const slot of HEADING_SCHEDULE) {
    // each heading forms and dissolves at no more than the text speed
    for (const [a, b] of [slot.in, slot.out].filter(Boolean)) {
      const least = ((b - a) / HERO_PLAYHEAD.speed.text) * 0.95;
      assert.ok(timeBetween(samples, a, b) >= least, `heading window ${a}-${b} too fast`);
    }
  }
  assert.equal(samples.at(-1).x, TIMELINE_LENGTH);
});

test("never faster than the stage allows, never jumps in velocity", () => {
  const hz = 144;
  const samples = run(hz, 30, () => TIMELINE_LENGTH);
  for (let i = 1; i < samples.length; i++) {
    const { x, v } = samples[i];
    assert.ok(Math.abs(v) <= heroSpeedLimit(x) + 0.05, `speed ${v} over limit at ${x}`);
    const dv = Math.abs(v - samples[i - 1].v);
    // (within the envelope's sampling: 15%)
    assert.ok(dv <= (HERO_PLAYHEAD.maxDecel / hz) * 1.15, `velocity step ${dv} at ${x}`);
  }
});

test("the same motion at 30, 60 and 144 Hz", () => {
  const target = (t) => (t < 1 ? 60 : 25); // a fast flick down, then back up
  const ref = run(240, 6, target);
  for (const hz of [30, 60, 144]) {
    const s = run(hz, 6, target);
    for (const p of s) {
      const r = ref[Math.min(ref.length - 1, Math.round(p.t * 240))];
      assert.ok(Math.abs(p.x - r.x) < 0.15, `${hz} Hz drifts at t=${p.t.toFixed(2)}: ${p.x} vs ${r.x}`);
    }
  }
});

test("no overshoot, and a reversal turns smoothly", () => {
  const samples = run(60, 10, (t) => (t < 2.5 ? 40 : 10));
  const peak = Math.max(...samples.map((p) => p.x));
  assert.ok(peak <= 40 + 1e-9);
  // ends exactly on the target
  assert.equal(samples.at(-1).x, 10);
  // the playhead only ever approaches the target from one side at a time
  const after = samples.filter((p) => p.t > 2.5);
  const turn = after.findIndex((p) => p.v < 0);
  assert.ok(turn >= 0);
  for (let i = turn + 1; i < after.length; i++) assert.ok(after[i].x <= after[i - 1].x + 1e-9);
});

test("a single wheel notch is answered promptly", () => {
  const p = make();
  p.jump(30);
  p.setInput(0, 31.5);
  let t = 0;
  while (p.state.currentProgress - 30 < 0.1) {
    p.step(1 / 60);
    t += 1 / 60;
  }
  assert.ok(t <= 0.2, `first visible motion after ${t} s`);
});

test("an ordinary mouse wheel is followed in full, and settles promptly", () => {
  // 10 units/s (0.8 screens/s at 8svh a unit) for 2.5 s: no input may be held back
  const p = make();
  const samples = run(60, 4.5, (t) => 2 + Math.min(2.5, t) * 10, p);
  const lead = Math.max(...samples.filter((s) => s.t < 2.5).map((s) => 2 + 10 * s.t - s.x));
  assert.ok(lead < HERO_PLAYHEAD.maxLag, `lead ${lead}`);
  const settled = samples.find((s) => s.x >= 27 - 0.5).t - 2.5; // 98% there
  // (a little longer than the page's own ~0.5 s: the journey glides after the scroll)
  assert.ok(settled < 0.85, `settles after ${settled} s`);
});

test("a slow scroll is followed closely, not held back", () => {
  // 3 units/s: an unhurried wheel or touchpad
  const samples = run(60, 10, (t) => Math.min(30, t * 3));
  const lag = Math.max(...samples.filter((p) => p.t > 1 && p.t < 9).map((p) => 3 * p.t - p.x));
  assert.ok(lag < 1.6, `lag ${lag}`);
});

test("continuous fast scrolling does not slow down or build up lag over time", () => {
  // the target bounded to maxLag ahead (as the hero's input hold does)
  const p = make();
  let target = 0;
  const dt = 1 / 60;
  const leads = [];
  for (let t = 0; t < 12; t += dt) {
    target = Math.min(TIMELINE_LENGTH, Math.min(target + 40 * dt, p.state.currentProgress + HERO_PLAYHEAD.maxLag));
    p.setInput(0, target);
    p.step(dt);
    leads.push(target - p.state.currentProgress);
  }
  assert.ok(Math.max(...leads) <= HERO_PLAYHEAD.maxLag + 1e-9);
});

// consecutive touchpad flicks (a burst decaying to nothing, a short gap,
// again), with the target held within maxLag of the playhead as the hero's
// input hold does; returns per-frame samples to the end of the journey
function gestures(hz) {
  const p = make();
  const dt = 1 / hz;
  let target = 0;
  const out = [];
  for (let t = 0; t < 40 && p.state.currentProgress < TIMELINE_LENGTH; t += dt) {
    const phase = t % 1; // a 0.86 s flick, then 0.14 s apart
    const push = phase < 0.86 ? 100 * Math.exp(-phase / 0.2) : 0; // units/s of input (~20 units a flick: 1.2 screens, as measured in the browser)
    target = Math.min(TIMELINE_LENGTH, target + push * dt, p.state.currentProgress + HERO_PLAYHEAD.maxLag);
    p.setInput(0, target);
    p.step(dt);
    out.push({ t: t + dt, x: p.state.currentProgress, v: p.state.renderVelocity });
  }
  return out;
}

test("consecutive fast gestures: one even pace from the first scroll to the end hold", () => {
  const samples = gestures(60);
  assert.equal(samples.at(-1).x, TIMELINE_LENGTH);
  // once under way, and until the final arrival, the pace never surges or
  // sags: it stays within the stages' own narrow band
  // (the flash has its own, slower pace)
  const cruise = samples.filter((p) => p.x > 3 && p.x < FLASH.start - 6);
  const speeds = cruise.map((p) => p.v);
  const { text, camera } = HERO_PLAYHEAD.speed;
  assert.ok(Math.max(...speeds) <= camera + 0.05, `surge to ${Math.max(...speeds)}`);
  assert.ok(Math.min(...speeds) >= text * 0.9, `sag to ${Math.min(...speeds)}`);
});

test("the flash takes its time, both ways", () => {
  const down = run(60, 30, () => TIMELINE_LENGTH);
  assert.ok(timeBetween(down, FLASH.start, FLASH.covered) > 0.9, "opening");
  assert.ok(timeBetween(down, FLASH.covered, FLASH.fadeEnd - 0.5) > 1.2, "clearing");
  const p = make();
  p.jump(TIMELINE_LENGTH);
  const up = run(60, 10, () => FLASH.start - 23, p);
  const at = (x) => up.find((s) => s.x <= x).t;
  assert.ok(at(FLASH.covered) > 1.2 && at(FLASH.start) - at(FLASH.covered) > 0.9);
});

test("the pace changes gradually: acceleration builds and fades (jerk-limited)", () => {
  const hz = 120;
  const samples = gestures(hz);
  let worst = 0;
  for (let i = 2; i < samples.length; i++) {
    // (once under way: slow nudges near rest are answered at once by design)
    if (Math.abs(samples[i - 2].v) < 3) continue;
    const a1 = (samples[i].v - samples[i - 1].v) * hz;
    const a0 = (samples[i - 1].v - samples[i - 2].v) * hz;
    worst = Math.max(worst, Math.abs(a1 - a0) * hz);
  }
  // within the jerk limit (with room for frame sampling)
  assert.ok(worst <= HERO_PLAYHEAD.maxJerk * 1.5, `jerk ${worst}`);
  const maxA = Math.max(...samples.slice(1).map((p, i) => Math.abs(p.v - samples[i].v) * hz));
  assert.ok(maxA <= HERO_PLAYHEAD.maxDecel + 0.5, `acceleration ${maxA}`);
});

test("arriving at a target never bounces back, whatever the frame timing", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const p = make();
  for (const hz of [60, 90, 120]) {
    for (let k = 0; k < 200; k++) {
      const from = random() * (TIMELINE_LENGTH - 29);
      const to = Math.max(0, from + (random() * 2 - 1) * 20);
      const dir = Math.sign(to - from);
      p.jump(from);
      p.setInput(0, to);
      let x = from;
      for (let i = 0; i < 4 * hz; i++) {
        // (a display's frames are never exactly 1/60 s apart)
        const next = p.step(1 / hz + (random() - 0.5) * 0.0002);
        assert.ok((next - x) * dir > -1e-6, `${hz} Hz, ${from} to ${to}: back from ${x} to ${next}`);
        x = next;
      }
      assert.ok(Math.abs(x - to) < 0.01, "arrived");
    }
  }
});
