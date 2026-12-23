// The pace of the loader's count (count.js): when each number is reached.

/**
 * While the page loads: quick at first, then slower and slower toward `top`,
 * which it never quite passes. ms from the start for 0, 1, 2 ... top.
 */
export function waitingTimes(top, pace) {
  return Array.from({ length: top + 1 }, (_, n) => -pace * Math.log(1 - n / (top + 1)));
}

/** numbers per ms at `value` on that curve */
export const waitingSpeed = (value, top, pace) => (top + 1 - value) / pace;

/**
 * Once it has loaded: from the number shown on to 100, taking over at the speed the
 * count has and easing into the end. ms for each number from `from` to 100.
 */
export function finishingTimes(from, speed, duration) {
  const left = 100 - from;
  if (left <= 0) return [0];
  // a Hermite curve from slope a to slope b: never backwards while both are 0..3
  const a = Math.min(2.5, Math.max(0.4, (speed * duration) / left));
  const b = 0.5;
  const at = (t) => (a + b - 2) * t ** 3 + (3 - 2 * a - b) * t ** 2 + a * t;
  return Array.from({ length: left + 1 }, (_, i) => {
    let low = 0;
    let high = 1;
    for (let k = 0; k < 24; k++) {
      const middle = (low + high) / 2;
      if (at(middle) < i / left) low = middle;
      else high = middle;
    }
    return i === left ? duration : i === 0 ? 0 : high * duration;
  });
}
