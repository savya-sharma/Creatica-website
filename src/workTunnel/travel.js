// The gallery's travel position: input moves a target, the position follows
// it on a critically damped spring.
//
// The spring is solved exactly for each frame's time step (not integrated in
// small steps), so uneven frame timing - 60, 90, 120 Hz, dropped frames -
// never makes it lurch or bounce. Arriving from rest it never overshoots.
//
// `maxLead` caps how far the target may run ahead of the position in the
// direction of travel: hard, fast scrolling is bounded to a steady pace
// instead of racing, and input beyond it is dropped, not saved up. Turning
// back is never limited, so the gallery answers a change of direction at once.
//
// `min` (optional) is where travel starts and the furthest back it goes:
// the target is held to it, and so is the position. Forwards it has no end.

export function createTravel({ omega = 4.2, maxLead = 14, min = -Infinity } = {}) {
  const start = Number.isFinite(min) ? min : 0;
  const state = {
    position: start,
    velocity: 0,
    target: start,
    omega,
    maxLead,
  };

  return {
    get position() {
      return state.position;
    },
    get velocity() {
      return state.velocity;
    },
    get target() {
      return state.target;
    },
    /** how far the target is ahead (+) or behind (-) */
    get lead() {
      return state.target - state.position;
    },
    /** true once settled on the target */
    get resting() {
      return Math.abs(state.target - state.position) < 1e-3 && Math.abs(state.velocity) < 1e-3;
    },

    setOmega(value) {
      state.omega = value;
    },

    /** moves the target by `delta`, within the lead cap; returns what was applied */
    nudge(delta) {
      if (!delta || !Number.isFinite(delta)) return 0;
      const lead = state.target - state.position;
      let applied = delta;
      if (Math.sign(delta) === Math.sign(lead) || lead === 0) {
        const room = state.maxLead - Math.abs(lead);
        if (room <= 0) return 0;
        if (Math.abs(applied) > room) applied = Math.sign(applied) * room;
      }
      const next = Math.max(min, state.target + applied);
      applied = next - state.target;
      state.target = next;
      return applied;
    },

    /** puts position and target at `value`, at rest */
    jump(value) {
      state.position = Math.max(min, value);
      state.target = state.position;
      state.velocity = 0;
    },

    /** advances `dt` seconds */
    step(dt) {
      if (!(dt > 0)) return state.position;
      const w = state.omega;
      const e0 = state.position - state.target;
      const v0 = state.velocity;
      const decay = Math.exp(-w * dt);
      const c = v0 + w * e0;
      state.position = state.target + (e0 + c * dt) * decay;
      state.velocity = (v0 - w * c * dt) * decay;
      if (state.position < min) {
        // never past the start (only reachable when turning back hard)
        state.position = min;
        state.velocity = Math.max(0, state.velocity);
      }
      if (Math.abs(state.position - state.target) < 1e-5 && Math.abs(state.velocity) < 1e-5) {
        state.position = state.target;
        state.velocity = 0;
      }
      return state.position;
    },
  };
}
