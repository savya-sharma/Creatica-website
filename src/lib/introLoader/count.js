import { finishingTimes, waitingSpeed, waitingTimes } from "./countCurve";

// The loader's count. Loading and building the 3D page keep the main thread busy for
// seconds on end, and anything counted there stands still, then leaps. So the numbers
// are a strip, one under the other behind a window one line high, and the strip is
// moved by a transform animation of the browser's own: it runs on the compositor,
// and goes on while the page is busy.
//
// It cannot follow the loading that way; it runs ahead at its own easing pace, never
// past `countTop`, and once the page is ready runs on to 100.
export class IntroCount {
  /** startedAt: when the count began (document timeline, ms), to carry on from there */
  constructor(strip, { countTop, countPace, countFinishMs }, startedAt = null) {
    this.strip = strip;
    this.top = countTop;
    this.pace = countPace;
    this.finishMs = countFinishMs;
    this.run(0, waitingTimes(countTop, countPace), startedAt);
  }

  run(from, times, startedAt = null) {
    const last = times.at(-1);
    const lines = this.strip.children.length;
    const y = (n) => `translateY(${(-100 * n) / lines}%)`;
    const old = this.animation;
    this.from = from;
    this.times = times;
    this.animation = this.strip.animate(
      // each number stands until the next one's time
      times.map((time, i) => ({ transform: y(from + i), offset: last ? time / last : 1, easing: "steps(1, end)" })),
      { duration: Math.max(last, 1), fill: "both" },
    );
    if (startedAt !== null) this.animation.startTime = startedAt;
    old?.cancel();
  }

  /** the number shown, with its fraction */
  get value() {
    const { times } = this;
    const time = Number(this.animation.currentTime ?? 0);
    const next = times.findIndex((t) => t > time);
    if (next < 0) return this.from + times.length - 1;
    if (next === 0) return this.from;
    return this.from + next - 1 + (time - times[next - 1]) / (times[next] - times[next - 1]);
  }

  /** the page is ready: on to 100 */
  finish() {
    const from = Math.floor(this.value);
    const [shortest, longest] = this.finishMs;
    const duration = Math.max(shortest, Math.min(longest, (100 - from) * 24));
    this.run(from, finishingTimes(from, waitingSpeed(from, this.top, this.pace), duration));
  }

  dispose() {
    this.animation.cancel();
  }
}
