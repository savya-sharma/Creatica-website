// The one frame clock everything animated shares: Lenis, GSAP (and so every
// ScrollTrigger scrub), the hero's WebGL scene and its heading overlay.
//
// GSAP's own ticker times frames with Date.now(), whole milliseconds: at
// 120-144 Hz every frame's step is off by up to ±1 ms (~±14%), so smoothed
// scrolling and scrubbed animation advance unevenly even when the display
// presents frames perfectly evenly. SmoothScroll drives Lenis and GSAP's
// root timeline from the browser's own vsync-aligned frame timestamp
// instead, and publishes it here for the rest of the frame.

export const frameClock = {
  /** this frame's time, ms (same time base as performance.now()) */
  now: 0,
  /** gsap.ticker.frame when `now` was set */
  frame: -1,
};

/**
 * This frame's time in ms: the shared clock when SmoothScroll has set it
 * for `tickerFrame`, otherwise performance.now().
 */
export function frameNow(tickerFrame) {
  return frameClock.frame === tickerFrame ? frameClock.now : performance.now();
}
