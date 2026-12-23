// The hero scene's adaptive resolution. It belongs to one mounted scene and
// always starts at the intended resolution (level 0), so nothing measured
// elsewhere - the intro loader, a page transition, an earlier visit - can
// lower the quality the scene opens with. (No imports: checked in Node by
// resolutionGovernor.test.mjs.)
//
// Each level renders at STEP x the resolution of the one above it:
//   down - only after `confirm` slow windows in a row, past the warm-up
//   back - at once if a step did not make frames faster: then the resolution
//          was not what is slow (a busy CPU, a 30 Hz display, battery saver)
//          and lowering it only costs sharpness; no new try for a while
//   up   - after a long run of smooth windows. If the device then proves too
//          slow after all, the next try waits twice as long, so the
//          resolution never keeps switching back and forth

const STEP = 0.8; // ~36% fewer pixels

export class ResolutionGovernor {
  constructor({
    slowMs = 25, // a window slower than this is slow (under 40 fps)
    smoothMs = 21, // ... and at or under this smooth (50 fps and up)
    window = 30, // frames per measurement
    confirm = 3,
    recover = 8, // smooth windows before a step back up
    warmupMs = 3000, // after (re)starting: uploads, first-use compiles, the page's own start
    gain = 0.9, // a useful step brings frames to this share of their time, or less
    holdMs = 30000,
  } = {}) {
    Object.assign(this, { slowMs, smoothMs, size: window, confirm, recover, warmupMs, gain, holdMs });
    this.level = 0;
    this.maxLevel = 0;
    this.holdUntil = 0;
    this.restart();
  }

  /** Starts measuring afresh (scene started, tab shown, resized); keeps the level. */
  restart() {
    this.samples = [];
    this.last = 0;
    this.warmUntil = null;
    this.slow = 0;
    this.smooth = 0;
    this.trial = null; // the frame time before the step being judged
  }

  /** The levels available between the intended ratio and the tier's floor. */
  setRange(intended, floor) {
    this.intended = intended;
    this.floor = Math.min(floor, intended);
    this.maxLevel = Math.ceil(Math.log(this.floor / intended) / Math.log(STEP) - 1e-6);
    this.level = Math.min(this.level, this.maxLevel);
  }

  /** The pixel ratio to render at now. */
  get ratio() {
    return Math.max(this.floor, this.intended * STEP ** this.level);
  }

  /** One frame, at `now` ms. Returns true when the ratio changed. */
  sample(now) {
    const dt = this.last ? now - this.last : 0;
    if (dt > 1000) this.restart(); // a hidden tab or one long stall
    this.last = now;
    this.warmUntil ??= now + this.warmupMs;
    if (now < this.warmUntil || !dt || dt > 1000) return false;
    this.samples.push(dt);
    if (this.samples.length < this.size) return false;
    const median = this.samples.sort((a, b) => a - b)[this.size >> 1];
    this.samples = [];
    return this._judge(median, now);
  }

  _judge(median, now) {
    if (this.trial !== null) {
      const helped = median <= this.trial * this.gain;
      this.trial = null;
      if (!helped) {
        this.holdUntil = now + this.holdMs;
        this.holdMs *= 2;
        return this._move(-1);
      }
    }
    this.slow = median > this.slowMs ? this.slow + 1 : 0;
    this.smooth = median <= this.smoothMs ? this.smooth + 1 : 0;
    if (this.slow >= this.confirm && this.level < this.maxLevel && now >= this.holdUntil) {
      if (this.raised) this.recover *= 2;
      this.raised = false;
      this.trial = median;
      return this._move(1);
    }
    if (this.smooth >= this.recover && this.level > 0) {
      this.raised = true;
      return this._move(-1);
    }
    return false;
  }

  _move(by) {
    this.level += by;
    this.slow = 0;
    this.smooth = 0;
    return true;
  }
}
