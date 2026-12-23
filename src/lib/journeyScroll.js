// Where the page's scroll puts the home journey, and how far a scroll gesture
// may carry it. The journey is one timeline on one playhead:
//
//   start ---------- intro ---------- landing ~~ the page (Services, ...)
//     0 ............... flash.covered | length
//
// At `landing` the flash covers the screen and Services stands exactly in
// place beneath it: the timeline then runs on by itself to its end while the
// page waits, so the white clears straight onto the section. Below that the
// page scrolls freely.
//
// (Pure arithmetic, no DOM: checked in Node by journeyScroll.test.mjs.)

const AT = 0.5; // px: counts as standing on a boundary

/**
 * @param {{ length: number, lag: number, flash: { covered: number } }} options
 *   timeline units; lag = how far the scroll may lead the playhead
 */
export function createJourneyScroll({ length, lag, flash }) {
  const marks = { start: 0, landing: 1, near: 1 }; // px
  const share = (x, a, b) => Math.min(1, Math.max(0, (x - a) / Math.max(1, b - a)));

  /** The scroll position (px) that shows timeline position u. */
  const yAt = (u) => marks.start + share(u, 0, flash.covered) * (marks.landing - marks.start);

  return {
    marks,
    yAt,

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

    /**
     * How many px further a wheel gesture may move the scroll's target.
     * @param {number} from    the scroll's present target
     * @param {number} actual  the visible scroll position
     * @param {number} dir     1 down, -1 up
     * @param {number} current the playhead
     * @param {number} stop    where the gesture has to stop (lib/scrollGate.js)
     */
    room(from, actual, dir, current, stop) {
      const { start, landing, near } = marks;
      if (dir > 0) {
        if (from < landing - AT) return yAt(Math.min(current + lag, stop)) - from;
        // held under the flash until it has cleared
        return from < landing + AT && current < length - 0.01 ? 0 : Infinity;
      }
      // back up to Services first; the intro only runs back from there
      if (from > landing + AT) return from - landing;
      if (from > landing - AT && actual > landing + near) return 0;
      if (from < start - 1) return Infinity;
      return from - yAt(Math.max(current - lag, stop, 0));
    },
  };
}
