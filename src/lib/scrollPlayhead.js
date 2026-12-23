// A virtual animation playhead for scroll-driven sequences.
//
// The scroll sets where a sequence should be (targetProgress); the playhead
// decides how fast the rendered sequence gets there (currentProgress). Raw
// scroll speed never reaches the animation directly: however hard a visitor
// flicks a touchpad, the playhead moves through every stage of the sequence
// at a pace each stage allows, in order, easing into motion and out of it.
//
// The motion is a critically damped spring (no overshoot, velocity never
// jumps) with four constraints layered on it:
//   - acceleration and braking limits (maxAccel, maxDecel), so starts,
//     stops and direction changes are always gradual;
//   - a jerk limit (maxJerk): the acceleration itself builds up and dies
//     away gradually, so the pace eases in and out of every change (an
//     S-curve) instead of switching to full acceleration at once;
//   - a speed limit that depends on where the playhead is (speedLimit):
//     slower through the stages that need reading time (a heading forming
//     or dissolving), faster through camera moves between them. The limit is
//     turned into a braking envelope ahead of time, so the playhead slows
//     down *before* it enters a slow stage, never with a jolt at its edge.
//     The envelope (and the arrival limit below) plan with a share of the
//     braking (PLAN), leaving the jerk-limited braking room to follow them;
//   - an arrival limit: never faster than it could still stop at the
//     target, so it never overshoots and never needs to come back.
// Integration runs in fixed sub-steps, so 30, 60, 120 and 144 Hz displays
// produce the same motion.
//
// State (all public, read-only outside): rawScroll, targetProgress,
// currentProgress, scrollVelocity (how fast the target is moving),
// renderVelocity (how fast the playhead is moving), both in units/s.

const SUBSTEP = 1 / 240; // s
const TABLE_STEP = 0.05; // units between samples of the speed envelope
const PLAN = 0.7; // share of maxDecel (and maxJerk) the limits plan with
const SETTLE = 3; // units from the target where the jerk limit relaxes ...
const SETTLE_SPEED = 3; // ... when slower than this (units/s)

/**
 * @param {object} options
 * @param {number} options.length       the sequence runs 0 .. length (units)
 * @param {number} options.smoothTime   s: the spring's settle time (lag behind a steady scroll ~ speed x smoothTime)
 * @param {number} options.maxAccel     units/s^2 when speeding up
 * @param {number} options.maxDecel     units/s^2 when slowing down or turning
 * @param {number} [options.maxJerk]    units/s^3: how fast the acceleration may change
 * @param {number} [options.rounding]   units: the speed limit's corners are rounded over this
 * @param {(position: number) => number} options.speedLimit  units/s allowed at a position
 */
export function createPlayhead({ length, smoothTime, maxAccel, maxDecel, maxJerk = Infinity, rounding = 0, speedLimit }) {
  // -- the braking envelope: the fastest speed at each position from which
  // the playhead can still slow (at maxDecel) to every limit ahead of it,
  // one table per direction of travel
  const count = Math.ceil(length / TABLE_STEP) + 1;
  const limit = new Float32Array(count);
  for (let i = 0; i < count; i++) limit[i] = speedLimit(Math.min(length, i * TABLE_STEP));
  // round the limit's corners (where one stage's limit takes over from
  // another), so following it never needs a sudden change of acceleration:
  // a minimum filter, then two box blurs of half its width - smooth, and
  // never above the original limit anywhere
  if (rounding > 0) {
    const r = Math.max(1, Math.round(rounding / TABLE_STEP));
    const half = Math.max(1, Math.round(r / 2));
    const pass = (src, w, pick) => {
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let acc = pick === "min" ? Infinity : 0;
        let n = 0;
        for (let k = Math.max(0, i - w); k <= Math.min(count - 1, i + w); k++) {
          if (pick === "min") acc = Math.min(acc, src[k]);
          else acc += src[k];
          n++;
        }
        out[i] = pick === "min" ? acc : acc / n;
      }
      return out;
    };
    limit.set(pass(pass(pass(limit, r, "min"), half, "mean"), half, "mean"));
  }
  const forward = new Float32Array(count);
  const backward = new Float32Array(count);
  const planDecel = maxDecel * PLAN;
  const brake = 2 * planDecel * TABLE_STEP;
  forward[count - 1] = limit[count - 1];
  for (let i = count - 2; i >= 0; i--) forward[i] = Math.min(limit[i], Math.sqrt(forward[i + 1] ** 2 + brake));
  backward[0] = limit[0];
  for (let i = 1; i < count; i++) backward[i] = Math.min(limit[i], Math.sqrt(backward[i - 1] ** 2 + brake));
  const envelope = (table, x) => {
    const f = Math.min(count - 1, Math.max(0, x / TABLE_STEP));
    const i = Math.min(count - 2, Math.floor(f));
    return table[i] + (table[i + 1] - table[i]) * (f - i);
  };

  const clampUnits = (v) => Math.min(length, Math.max(0, v));
  const state = {
    rawScroll: 0,
    targetProgress: 0,
    currentProgress: 0,
    scrollVelocity: 0,
    renderVelocity: 0,
  };
  let lastTarget = 0;
  let omega = 2 / smoothTime;
  let speedScale = 1; // > 1 while catching up (see setCatchUp)
  let acc = 0; // the current acceleration, units/s^2

  function substep(h) {
    const x = state.currentProgress;
    let v = state.renderVelocity;
    const d = state.targetProgress - x;

    // the spring's pull, limited: gentler when speeding up than braking
    let a = omega * omega * d - 2 * omega * v;
    const braking = v !== 0 && Math.sign(a) !== Math.sign(v);
    const cap = braking ? maxDecel * speedScale : maxAccel * speedScale;
    a = Math.max(-cap, Math.min(cap, a));
    // ease into the stage's speed limit rather than hitting it: along the
    // direction of travel, the acceleration may be at most what lets it
    // fade to nothing (within the jerk limit) just as the speed reaches the
    // limit - and, where the limit falls ahead (a slower stage), it follows
    // the limit's own slope down
    if (v !== 0 && Number.isFinite(maxJerk)) {
      const dir = Math.sign(v);
      const table = dir > 0 ? forward : backward;
      let capHere = envelope(table, x) * speedScale;
      let slope = ((envelope(table, x + dir * TABLE_STEP) - envelope(table, x - dir * TABLE_STEP)) / (2 * TABLE_STEP)) * speedScale;
      // the arrival limit, when it is the lower one: the fastest speed from
      // which the playhead can still stop at the target braking at the
      // planned rate, counting the distance it covers while that braking
      // builds up (tau = b / J): v = b (-tau/2 + sqrt(tau^2/4 + 2 d / b)).
      // It falls as the target nears: dv/dx = -1 / sqrt(tau^2/4 + 2 d / b)
      if (Math.sign(d) === dir) {
        const b = planDecel * speedScale;
        const tau = b / (PLAN * maxJerk * speedScale * speedScale);
        const root = Math.sqrt((tau * tau) / 4 + (2 * Math.abs(d)) / b);
        const arriveHere = b * (root - tau / 2);
        if (arriveHere < capHere) {
          capHere = arriveHere;
          slope = -1 / root;
        }
      }
      const room = capHere - Math.abs(v);
      // (planned with PLAN of the jerk limit, so following it has headroom)
      const taper = Math.sign(room) * Math.sqrt(2 * PLAN * maxJerk * speedScale * speedScale * Math.abs(room));
      const along = Math.min(dir * a, slope * Math.abs(v) + taper);
      a = dir * Math.max(along, -maxDecel * speedScale);
    }
    // the acceleration moves toward that gradually (the jerk limit). Close
    // to the target *and* slow (within SETTLE units, under SETTLE_SPEED) the
    // limit relaxes, up to 10x: small nudges then answer at once, and the
    // final settle cannot ring (bob past and back) from a lagging
    // acceleration. Arriving at speed keeps the full limit, so the last
    // braking of a long run still eases in.
    const near = Math.min(1, Math.max(0, (SETTLE - Math.abs(d)) / (SETTLE * 0.8)));
    const slow = Math.min(1, Math.max(0, 1 - Math.abs(v) / (SETTLE_SPEED * speedScale)));
    const settle = near * slow;
    const jerk = maxJerk * speedScale * speedScale * (1 + 9 * settle) * h;
    acc += Math.max(-jerk, Math.min(jerk, a - acc));
    const before = v;
    v += acc * h;

    // the stage's speed limit (with its braking envelope), read where this
    // sub-step will end, so the speed already fits the stage it moves into ...
    const ahead = x + v * h;
    const stage = (v >= 0 ? envelope(forward, ahead) : envelope(backward, ahead)) * speedScale;
    // ... and never faster than it could still stop at the target (at full
    // braking: a safety net under the gentler, planned arrival above)
    const towards = Math.sign(v) === Math.sign(d);
    const arrive = towards ? Math.sqrt(2 * maxDecel * speedScale * Math.abs(d)) : Infinity;
    const top = Math.min(stage, arrive);
    if (Math.abs(v) > top) {
      v = Math.sign(v) * top;
      // what the limit actually did, within what the playhead can do: carried
      // into the next sub-step, more than that would throw it backwards
      const most = maxDecel * speedScale;
      acc = Math.max(-most, Math.min(most, (v - before) / h));
    }

    let next = x + v * h;
    // never past the target: arrive and rest there
    if ((d > 0 && next > state.targetProgress) || (d < 0 && next < state.targetProgress)) {
      next = state.targetProgress;
      v = 0;
      acc = 0;
    }
    state.currentProgress = clampUnits(next);
    state.renderVelocity = v;
  }

  return {
    state,

    /** The scroll's input: the raw scroll value and the progress it maps to. */
    setInput(rawScroll, targetProgress) {
      state.rawScroll = rawScroll;
      state.targetProgress = clampUnits(targetProgress);
    },

    /**
     * While true, the playhead hurries (speed, acceleration and settle all
     * faster by `factor`): for when the page is already leaving the
     * sequence and it must not trail behind.
     */
    setCatchUp(active, factor = 4) {
      speedScale = active ? factor : 1;
      omega = (2 / smoothTime) * (active ? factor : 1);
    },

    /** Advance by dt seconds; returns the current progress. */
    step(dt) {
      if (!(dt > 0)) return state.currentProgress;
      // how fast the target is moving (smoothed over ~0.1 s), for anything
      // that wants to read the input's intensity
      const raw = (state.targetProgress - lastTarget) / dt;
      lastTarget = state.targetProgress;
      state.scrollVelocity += (raw - state.scrollVelocity) * (1 - Math.exp(-dt / 0.1));

      if (state.currentProgress === state.targetProgress && state.renderVelocity === 0) return state.currentProgress;
      // equal sub-steps: a sliver left over at the end of a frame would make
      // the brake (a change of speed over h) read as an enormous one
      const steps = Math.max(1, Math.ceil(dt / SUBSTEP - 0.01));
      for (let i = 0; i < steps; i++) substep(dt / steps);
      // settled: rest exactly on the target
      if (Math.abs(state.targetProgress - state.currentProgress) < 1e-4 && Math.abs(state.renderVelocity) < 1e-3) {
        state.currentProgress = state.targetProgress;
        state.renderVelocity = 0;
        acc = 0;
      }
      return state.currentProgress;
    },

    /** Jump straight to a position (a seek, not a journey). */
    jump(value) {
      state.currentProgress = clampUnits(value);
      state.targetProgress = state.currentProgress;
      state.renderVelocity = 0;
      state.scrollVelocity = 0;
      acc = 0;
      lastTarget = state.currentProgress;
    },

    /** The speed limit the playhead obeys at a position (for tests and tuning). */
    limitAt: (x) => envelope(forward, x),
  };
}
