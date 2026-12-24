// The scroll <-> timeline mapping of the home journey (journeyScroll.js), with
// the hero's own numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createJourneyScroll } from "./journeyScroll.js";
import { FLASH, JOURNEY_STOPS, TIMELINE_LENGTH } from "../hero-scene/config.js";

const px = 34; // a unit, on a 680px screen
const make = () => {
  const journey = createJourneyScroll({ length: TIMELINE_LENGTH, flash: FLASH });
  journey.measure({ start: 0, landing: FLASH.covered * px, near: 40 });
  return journey;
};

test("the journey runs at one pace, and position <-> scroll agree", () => {
  const j = make();
  for (const u of [0, 20, 60, 78]) {
    const y = j.yAt(u);
    assert.ok(Math.abs(j.unitsAt(y, y) - u) < 1e-6, `unit ${u}`);
  }
  assert.ok(Math.abs(j.yAt(50) - j.yAt(49) - px) < 1e-6);
});

test("the flash clears by itself once the page stands on Services, which then scrolls freely", () => {
  const j = make();
  const { landing } = j.marks;
  assert.equal(j.unitsAt(landing, landing), TIMELINE_LENGTH);
  assert.equal(j.unitsAt(landing + 3000, landing + 3000), TIMELINE_LENGTH);
});

test("the intro only runs back once the page has actually come up to Services", () => {
  const j = make();
  const { landing } = j.marks;
  assert.equal(j.unitsAt(landing - 300, landing + 200), TIMELINE_LENGTH);
  assert.ok(j.unitsAt(landing - 300, landing) < FLASH.covered);
});

test("every stop has its own place on the page; Services' is the landing", () => {
  const j = make();
  const ys = JOURNEY_STOPS.map((s) => j.yAt(s.at));
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1]);
  assert.equal(ys.at(-1), j.marks.landing);
  for (const { at } of JOURNEY_STOPS) assert.ok(Math.abs(j.unitsAt(j.yAt(at), j.yAt(at)) - at) < 1e-6, `stop ${at}`);
});
