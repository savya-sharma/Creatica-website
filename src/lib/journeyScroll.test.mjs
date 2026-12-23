// The scroll <-> timeline mapping of the home journey (journeyScroll.js), with
// the hero's own numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createJourneyScroll } from "./journeyScroll.js";
import { FLASH, HERO_PLAYHEAD, TIMELINE_LENGTH } from "../hero-scene/config.js";

const px = 54; // a unit, on a 900px screen
const make = () => {
  const journey = createJourneyScroll({ length: TIMELINE_LENGTH, lag: HERO_PLAYHEAD.maxLag, flash: FLASH });
  journey.measure({ start: 0, landing: FLASH.covered * px, near: 54 });
  return journey;
};

test("the journey runs at one pace, and position <-> scroll agree", () => {
  const j = make();
  for (const u of [0, 20, 100, 128]) {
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
  assert.equal(j.room(landing + 300, landing + 300, 1, TIMELINE_LENGTH, 0), Infinity);
});

test("the page waits under the flash until it has cleared", () => {
  const j = make();
  const { landing } = j.marks;
  assert.equal(j.room(landing, landing, 1, 125, 1000), 0);
  assert.equal(j.room(landing, landing, 1, TIMELINE_LENGTH, 1000), Infinity);
});

test("a gesture never leaps over the boundary, in either direction", () => {
  const j = make();
  const { landing } = j.marks;
  assert.equal(landing - 100 + j.room(landing - 100, landing - 100, 1, 126, 1000), landing);
  assert.equal(landing + 500 - j.room(landing + 500, landing + 500, -1, TIMELINE_LENGTH, 0), landing);
  // the intro only runs back once the page has actually arrived there
  assert.equal(j.room(landing, landing + 200, -1, TIMELINE_LENGTH, 101), 0);
  assert.ok(j.room(landing, landing + 10, -1, TIMELINE_LENGTH, 101) > 0);
  assert.equal(j.unitsAt(landing - 300, landing + 200), TIMELINE_LENGTH);
});

test("stops hold along the way", () => {
  const j = make();
  const y = j.yAt(60);
  assert.ok(Math.abs(y + j.room(y, y, 1, 60, 65) - j.yAt(65)) < 1e-6);
  assert.ok(Math.abs(y - j.room(y, y, -1, 60, 55) - j.yAt(55)) < 1e-6);
});
