// Where the page's scroll puts the home journey. The journey is one timeline
// on one playhead:
//
//   start ---------- intro ---------- landing ~~ the page (Services, ...)
//     0 ............... flash.covered | length
//
// At `landing` the flash covers the screen and Services stands exactly in
// place beneath it: the timeline then runs on by itself to its end while the
// page waits, so the white clears straight onto the section. Below that the
// page scrolls freely. Gestures move the scroll along it one stage at a time
// (lib/stageSnap.js, wired up in components/Hero.jsx).
//
// (Pure arithmetic, no DOM: checked in Node by journeyScroll.test.mjs.)

const AT = 0.5; // px: counts as standing on a boundary

/** @param {{ length: number, flash: { covered: number } }} options  timeline units */
export function createJourneyScroll({ length, flash }) {
  const marks = { start: 0, landing: 1, near: 1 }; // px
  const share = (x, a, b) => Math.min(1, Math.max(0, (x - a) / Math.max(1, b - a)));

  return {
    marks,

    /** The scroll position (px) that shows timeline position u (from the flash's cover on: landing). */
    yAt: (u) => marks.start + share(u, 0, flash.covered) * (marks.landing - marks.start),

    /** Measured from the page (px); `near` = close enough to a boundary to act on it. */
    measure(next) {
      Object.assign(marks, next);
    },

    /** The timeline position asked for: `target` = where the scroll is heading, `actual` = where it is. */
    unitsAt(target, actual) {
      const { start, landing, near } = marks;
      if (actual > landing + near || target >= landing - AT) return length;
      return share(target, start, landing) * flash.covered;
    },
  };
}
