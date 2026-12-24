// One gesture, one stage (stageSnap.js), with the hero's own stops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStageSnap } from "./stageSnap.js";
import { JOURNEY_STOPS } from "../hero-scene/config.js";

const STOPS = JOURNEY_STOPS.map((s) => s.at);
const [T1, T2, T3, SERVICES] = STOPS;
const WHEEL = 24;

// a touchpad flick: a quick build-up, then momentum fading over ~1.5 s
function flick(t0, dir = 1, peak = 60) {
  const events = [];
  for (let i = 0; i < 90; i++) {
    const size = i < 4 ? peak * ((i + 1) / 4) : peak * Math.exp(-(i - 4) / 18);
    if (size >= 0.5) events.push([t0 + i * 16, dir * size]);
  }
  return events;
}

test("the hero's stops: three thoughts, then Services once the flash has cleared", () => {
  assert.equal(STOPS.length, 4);
  assert.equal(T1, 0);
  assert.ok(T1 < T2 && T2 < T3 && T3 < SERVICES);
});

test("one flick moves the journey one stage, however long its momentum lasts", () => {
  const snap = createStageSnap(STOPS);
  let target = T1;
  let current = T1;
  const went = [];
  for (const [now, delta] of flick(0)) {
    snap.feed(now, delta);
    const to = snap.decide(WHEEL, current, target);
    if (to !== null) went.push((target = to));
    // the journey arrives long before the momentum has died away
    if (now > 400) current = target;
  }
  assert.deepEqual(went, [T2]);
});

test("small input moves nothing", () => {
  const snap = createStageSnap(STOPS);
  for (let i = 0; i < 6; i++) {
    snap.feed(i * 16, 3);
    assert.equal(snap.decide(WHEEL, T1, T1), null);
  }
});

test("the next gesture goes on to the next stop, never two at once", () => {
  const snap = createStageSnap(STOPS);
  let target = T1;
  let current = T1;
  const went = [];
  for (const t0 of [0, 3000, 6000, 9000]) {
    for (const [now, delta] of flick(t0)) {
      snap.feed(now, delta);
      const to = snap.decide(WHEEL, current, target);
      if (to !== null) went.push((target = to));
      if (now - t0 > 400) current = target;
    }
  }
  // the last flick, on Services, is left for the page (it is not spent)
  assert.deepEqual(went, [T2, T3, SERVICES]);
  assert.equal(snap.gesture.spent, false);
});

test("a new gesture the same way waits for the journey to arrive, and goes on if still going", () => {
  const snap = createStageSnap(STOPS);
  snap.feed(0, 100);
  assert.equal(snap.decide(WHEEL, T1, T1), T2);
  // a second flick while the playhead is still on its way
  snap.feed(500, 100);
  assert.equal(snap.decide(WHEEL, 10, T2), null);
  assert.equal(snap.gesture.spent, false);
  // ... still going on as it arrives: on to the next
  snap.feed(560, 40);
  assert.equal(snap.decide(WHEEL, T2 - 0.5, T2), T3);
});

test("a gesture the other way turns back at once, to the stop behind", () => {
  const snap = createStageSnap(STOPS);
  snap.feed(0, 100);
  assert.equal(snap.decide(WHEEL, T2, T2), T3);
  snap.feed(400, -80);
  assert.equal(snap.decide(WHEEL, 40, T3), T2);
});

test("a fresh flick on top of a fading one is a new gesture", () => {
  const snap = createStageSnap(STOPS);
  const events = flick(0).slice(0, 30);
  for (const [now, delta] of events) snap.feed(now, delta);
  assert.equal(snap.decide(WHEEL, T1, T1), T2);
  const [last] = events.at(-1);
  snap.feed(last + 16, 70);
  assert.equal(snap.gesture.spent, false);
  assert.equal(snap.decide(WHEEL, T2, T2), T3);
});

test("slow wheel notches add up to a step", () => {
  const snap = createStageSnap(STOPS);
  snap.feed(0, 16);
  assert.equal(snap.decide(WHEEL, T1, T1), null);
  snap.feed(200, 16); // its own gesture (after the gap), carrying the first's
  assert.equal(snap.decide(WHEEL, T1, T1), T2);
});

test("a touch moves the journey once, from finger down to finger up", () => {
  const snap = createStageSnap(STOPS);
  const threshold = 50;
  snap.begin();
  const went = [];
  let target = T1;
  for (let i = 0; i < 20; i++) {
    snap.feed(i * 16, 12, true);
    const to = snap.decide(threshold, target, target);
    if (to !== null) went.push((target = to));
  }
  assert.deepEqual(went, [T2]);
  // the next touch is a new gesture, however soon
  snap.begin();
  for (let i = 0; i < 6; i++) snap.feed(400 + i * 16, 12, true);
  assert.equal(snap.decide(threshold, T2, T2), T3);
});

test("past either end nothing moves, and the gesture is left unspent", () => {
  const snap = createStageSnap(STOPS);
  snap.feed(0, -100);
  assert.equal(snap.decide(WHEEL, T1, T1), null);
  assert.equal(snap.gesture.spent, false);
  assert.equal(snap.next(SERVICES, 1), null);
});

test("keys step one stop at a time", () => {
  const snap = createStageSnap(STOPS);
  assert.equal(snap.press(1, T1, T1), T2);
  assert.equal(snap.press(1, 10, T2), null); // on its way there already
  assert.equal(snap.press(-1, 10, T2), T1);
  assert.equal(snap.press(-1, SERVICES, SERVICES), T3);
});

test("momentum that has done its part stays spent across a short lull; a new swipe does not", () => {
  const snap = createStageSnap(STOPS);
  for (let i = 0; i < 10; i++) snap.feed(i * 16, 60 - i * 4);
  assert.equal(snap.decide(WHEEL, T1, T1), T2);
  // the tail, after a 250 ms pause, still fading
  snap.feed(144 + 250, 12);
  snap.feed(144 + 266, 10);
  assert.equal(snap.gesture.spent, true);
  assert.equal(snap.decide(WHEEL, T2, T2), null);
  // a real new swipe building up on top of it
  snap.feed(144 + 300, 40);
  assert.equal(snap.gesture.spent, false);
  assert.equal(snap.decide(WHEEL, T2, T2), T3);
});
