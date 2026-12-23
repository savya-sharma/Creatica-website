// One stop per scroll: keeps a single wheel or touchpad gesture from carrying
// a scroll-driven sequence past more than one of its stops (the hero's
// headings). It never changes the pace; it only says how far the gesture
// under way may go.
//
//   - a gesture may travel to the next stop, and no further: the rest of a
//     flick's momentum is spent there
//   - the next gesture, once the stop is showing, travels on
//   - input that simply keeps coming at an even strength (a wheel turned
//     steadily, a slow drag) is not momentum: it moves on by itself once the
//     stop has been readable for `dwell`. A slow scroll has given it that
//     time before it even reaches the stop, so it is never held at all
//
// (No imports: checked in Node by scrollGate.test.mjs.)

const GAP = 120; // ms without input: the next event starts a new gesture
const SETTLE_IN = 180; // ms a gesture may still be building up
const SPIKE = 2; // x the fading momentum (+ SPIKE_MIN px): a new flick on top of it
const SPIKE_MIN = 10;
const STEADY = 0.6; // share of the gesture's peak that still counts as active input
const FORGET = 2000; // ms: the peak fades this slowly, so one strong event at the start of a
// steady scroll doesn't hold it for good (momentum dies away much faster)

/**
 * @param {{ from: number, to: number, at: number }[]} stops  in order: where
 *   each is fully formed (from..to) and where a gesture comes to rest (at)
 * @param {{ length: number, dwell?: number }} options  dwell in ms
 */
export function createScrollGate(stops, { length, dwell = 500 }) {
  let gesture = null; // { dir, start, last, level, peak, home, freed }
  let here = -1; // the stop the sequence is at (within from..to), or -1
  let readableSince = null; // ms, while `here` shows

  const stopAt = (x) => stops.findIndex((s) => x >= s.from - 0.01 && x <= s.to + 0.01);
  const next = (x, dir) => {
    if (dir > 0) return stops.find((s) => s.at > x + 0.01)?.at ?? length;
    return stops.findLast((s) => s.at < x - 0.01)?.at ?? 0;
  };

  return {
    /** Every frame: where the sequence is, and whether stop i is showing. */
    track(now, position, isShowing) {
      const i = stopAt(position);
      if (i !== here) readableSince = null;
      here = i;
      if (i >= 0 && isShowing(i)) readableSince ??= now;
    },

    /** Every wheel event (even ones that end up dropped), before limit(). */
    input(now, delta) {
      const size = Math.abs(delta);
      if (!size) return;
      const dir = Math.sign(delta);
      const g = gesture;
      const fresh =
        !g || dir !== g.dir || now - g.last > GAP || (now - g.start > SETTLE_IN && size > g.level * SPIKE + SPIKE_MIN);
      if (fresh) {
        gesture = { dir, start: now, last: now, level: size, peak: size, home: here, freed: -1 };
        return;
      }
      g.level += (size - g.level) * (1 - Math.exp(-(now - g.last) / 60));
      g.peak = Math.max(g.level, g.peak + (g.level - g.peak) * (1 - Math.exp(-(now - g.last) / FORGET)));
      g.last = now;
    },

    /** How far the gesture under way may carry the sequence from `position`. */
    limit(now, position) {
      const g = gesture;
      if (!g) return position;
      if (here < 0 || stopAt(position) !== here) return next(position, g.dir);
      if (g.freed !== here) {
        const started = g.home === here;
        const steady = g.level >= g.peak * STEADY && now - readableSince >= dwell;
        if (readableSince === null || !(started || steady)) {
          const { at } = stops[here];
          return g.dir > 0 ? Math.max(position, at) : Math.min(position, at);
        }
        g.freed = here;
      }
      // on to the stop after this one
      const { from, to } = stops[here];
      return next(g.dir > 0 ? to : from, g.dir);
    },
  };
}
