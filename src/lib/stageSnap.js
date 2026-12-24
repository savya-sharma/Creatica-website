// One gesture, one stage: how the home journey answers wheel, touchpad, touch
// and keys. The journey rests only at its stops (the three thoughts, then
// Services once the flash has cleared onto it). An intentional gesture takes
// it to the next stop in its direction, and the playhead carries it there at
// its own pace; nothing else moves it.
//
//   - a gesture counts once it has moved `threshold` px: smaller input (a
//     touchpad brushed, a finger resting) moves nothing
//   - a gesture moves the journey once: the rest of it (a flick's momentum, a
//     finger still dragging) is spent where it took the journey
//   - while the journey is still on its way, a new gesture the same way waits
//     (it may not skip the stop); if it is still going on once the journey
//     arrives, it goes on from there. One the other way turns back at once
//
// What counts as one gesture: a touch, from finger down to finger up; for the
// wheel, a stream of events without a pause (GAP; momentum that has done its
// part and is still fading carries on across a short lull), unless a fresh
// flick lands on top of a fading one (SPIKE), as in lib/scrollGate.js. Times
// are the events' own (event.timeStamp), not when a busy page got to them.
//
// (No imports: checked in Node by stageSnap.test.mjs.)

const GAP = 120; // ms without wheel input: the next event starts a new gesture
const SETTLE_IN = 180; // ms a wheel gesture may still be building up
const SPIKE = 2; // x the fading momentum (+ SPIKE_MIN px): a new flick on top of it
const SPIKE_MIN = 10;
const LULL = 400; // ms: a spent gesture's momentum, still fading after a pause this short, is still that gesture
const CARRY = 400; // ms: slow wheel notches (each its own gesture) still add up towards the threshold
const ARRIVED = 1.5; // units from its stop: the journey counts as there

/** @param {number[]} stops  timeline units where the journey may rest, ascending */
export function createStageSnap(stops) {
  let gesture = null; // { dir, touch, start, last, level, total, spent }
  let touchDown = false;

  const moving = (current, target) => (Math.abs(target - current) > ARRIVED ? Math.sign(target - current) : 0);
  /** The next stop beyond `position` in direction dir, or null past the ends. */
  const next = (position, dir) =>
    (dir > 0 ? stops.find((s) => s > position + ARRIVED + 0.25) : stops.findLast((s) => s < position - ARRIVED - 0.25)) ??
    null;

  return {
    stops,
    next,
    get gesture() {
      return gesture;
    },

    /** A finger went down: its moves are one new gesture. */
    begin() {
      touchDown = true;
    },

    /** Every wheel or touch move (px, + down), whatever becomes of it. */
    feed(now, delta, touch = false) {
      const size = Math.abs(delta);
      if (!size) return;
      const dir = Math.sign(delta);
      const g = gesture;
      const fresh =
        !g ||
        g.touch !== touch ||
        (touch
          ? touchDown
          : dir !== g.dir ||
            (now - g.last > GAP && !(g.spent && now - g.last < LULL && size <= g.level * 1.5 + 2)) ||
            (now - g.start > SETTLE_IN && size > g.level * SPIKE + SPIKE_MIN));
      if (touch) touchDown = false;
      if (fresh) {
        // (a slow wheel's notches, each its own gesture, add up while none has moved anything)
        const carried = !touch && g && !g.touch && !g.spent && g.dir === dir ? g.total * Math.exp(-(now - g.last) / CARRY) : 0;
        gesture = { dir, touch, start: now, last: now, level: size, total: carried + size, spent: false };
        return;
      }
      if (dir !== g.dir) {
        // a finger turning back: counted afresh the other way
        g.dir = dir;
        g.total = 0;
      }
      g.level += (size - g.level) * (1 - Math.exp(-(now - g.last) / 60));
      g.total += size;
      g.last = now;
    },

    /** The gesture under way has done its part (it took the journey somewhere). */
    spend() {
      if (gesture) gesture.spent = true;
    },

    /**
     * Where the gesture under way takes the journey now: a stop (units), or
     * null for nowhere. `current` = the playhead, `target` = where it is going.
     */
    decide(threshold, current, target) {
      const g = gesture;
      if (!g || g.spent || g.total < threshold) return null;
      // still on its way there: wait (no stop may be skipped)
      if (moving(current, target) === g.dir) return null;
      const to = next(current, g.dir);
      // (past either end, it stays unspent: at Services it may go on into the page)
      if (to !== null) g.spent = true;
      return to;
    },

    /** A key press: the next stop that way, or null (on its way there already, or past the ends). */
    press(dir, current, target) {
      return moving(current, target) === dir ? null : next(current, dir);
    },
  };
}
