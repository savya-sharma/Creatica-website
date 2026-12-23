// One heading per scroll gesture (scrollGate.js), with the hero's headings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createScrollGate } from "./scrollGate.js";
import { JOURNEY_STOPS as HERO_STOPS, TIMELINE_LENGTH } from "../hero-scene/config.js";

const LAST = HERO_STOPS.length - 1;

// plays wheel input (delta per 1/60 s frame) at up to 22 units/s; a heading
// starts forming 5 units before it is reached and shows 0.65 s later. Returns the position after every frame.
function play(seconds, input, start = 0) {
  const gate = createScrollGate(HERO_STOPS, { length: TIMELINE_LENGTH });
  let x = start;
  let target = start;
  let reached = -1;
  let since = 0;
  const out = [];
  for (let f = 0; f < seconds * 60; f++) {
    const now = 1000 + (f * 1000) / 60;
    const i = HERO_STOPS.findIndex((s) => x >= s.from - 5 && x <= s.to + 5);
    if (i !== reached) since = now;
    reached = i;
    gate.track(now, x, (k) => k === 0 || now - since > 650);
    const delta = input(f / 60);
    if (delta) {
      gate.input(now, delta);
      const wanted = target + delta / 54; // 900px screen, 6svh a unit
      const limit = gate.limit(now, x);
      target = delta > 0 ? Math.max(target, Math.min(wanted, limit, x + 13)) : Math.min(target, Math.max(wanted, limit, x - 13));
    }
    x += Math.max(-22 / 60, Math.min(22 / 60, target - x));
    out.push(x);
  }
  return out;
}
const flick = (t, at, size = 150) => (t >= at && t < at + 1.4 ? size * Math.exp(-(t - at) / 0.4) : 0);

test("one flick, however hard, never passes the next heading", () => {
  for (const size of [60, 150, 600, 3000]) {
    const end = play(4, (t) => flick(t, 0, size)).at(-1);
    assert.ok(end <= HERO_STOPS[1].at + 1e-6, `size ${size} ended at ${end}`);
  }
  assert.equal(play(4, (t) => flick(t, 0, 600)).at(-1), HERO_STOPS[1].at);
});

test("each further flick goes on to exactly one more heading, both ways", () => {
  // (one every 3 s: the way through the flash is the longest)
  const each = HERO_STOPS.slice(1).map((_, i) => i + 1);
  const flicks = (sign) => (t) => sign * Math.max(...each.map((k) => flick(t, (k - 1) * 3, 600)));
  const down = play(LAST * 3, flicks(1));
  for (const k of each) assert.equal(down[k * 180 - 2], HERO_STOPS[k].at);
  const up = play(LAST * 3 + 1, (t) => flicks(-1)(t - 1), HERO_STOPS[LAST].at); // (once it is showing)
  for (const k of each) assert.equal(up[60 + k * 180 - 2], HERO_STOPS[LAST - k].at);
});

test("a new flick on top of the last one's fading momentum counts as new", () => {
  const end = play(4, (t) => Math.max(flick(t, 0, 600), flick(t, 1.9, 600))).at(-1);
  assert.equal(end, HERO_STOPS[2].at);
});

test("a gesture from further down the page rests at the last stop before going on", () => {
  const gate = createScrollGate(HERO_STOPS, { length: TIMELINE_LENGTH });
  const { at } = HERO_STOPS[LAST];
  const showing = () => true;
  gate.track(0, Infinity, showing);
  gate.input(10, -400);
  for (let t = 20; t < 600; t += 16) {
    gate.track(t, t < 200 ? Infinity : at, showing);
    gate.input(t, -400 * Math.exp(-t / 300));
    if (t >= 200) assert.equal(gate.limit(t, at), at, "the same gesture is held");
  }
  gate.input(1000, -200);
  assert.equal(gate.limit(1000, at), HERO_STOPS[LAST - 1].at, "the next one goes on");
});

test("a slow drag is never held", () => {
  const out = play(12, () => 3); // 3.3 units/s
  for (let i = 1; i < out.length; i++) assert.ok(out[i] - out[i - 1] > 0.05, `held at ${out[i]}`);
});

test("a steadily turned wheel pauses at a heading, then moves on by itself", () => {
  const out = play(24, () => 20);
  assert.equal(out.at(-1), TIMELINE_LENGTH);
});

test("a steady scroll that opens with one stronger event is not held for good", () => {
  const out = play(26, (t) => (t < 0.01 ? 60 : 20));
  assert.equal(out.at(-1), TIMELINE_LENGTH);
});

test("the end of the journey is one gesture from the last heading", () => {
  assert.equal(play(6, (t) => flick(t, 1, 3000), HERO_STOPS[LAST].at).at(-1), TIMELINE_LENGTH);
});
