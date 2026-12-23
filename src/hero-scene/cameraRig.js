// The camera journey as two Catmull-Rom curves - positions and look-at
// targets - sampled by one parameter u in [0, 1]. The master timeline
// scrubs u between milestone values (see config.js), so the camera always
// travels along the same smooth path, forward or in reverse.
//
// The curves use the centripetal parameterisation (no overshoot or loops
// between closely spaced keys) and pass exactly through every key at
// u = index / (keys - 1), so the return to "return" lands precisely on the
// establishing composition. The camera keeps world-up: no roll, ever.
//
// Even speed: a curve's own parameter runs at a different rate on each
// segment (by segment length), so between two milestones the camera would
// speed up or slow down abruptly as it passed an intermediate shape key, and
// its view would swing faster or slower - a visible hitch mid-move. Between
// milestones, u is mapped to distance along each curve instead, so the eye
// and its target each travel at an even rate (the timeline's eases alone
// shape the motion, settling at every milestone). Milestones themselves are
// sampled exactly.

import * as THREE from "three";
import { CAMERA_KEYS, cameraKeyU } from "./config.js";

const ARC_DIVISIONS = 4000;

export function createCameraRig(keys = CAMERA_KEYS) {
  const toVec = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const positions = new THREE.CatmullRomCurve3(keys.map((k) => toVec(k.pos)), false, "centripetal");
  const targets = new THREE.CatmullRomCurve3(keys.map((k) => toVec(k.look)), false, "centripetal");
  const keyU = (id) => cameraKeyU(id, keys);

  // the milestones' curve parameters (the ends always count as milestones)
  const stops = keys
    .map((k, i) => (k.milestone || i === 0 || i === keys.length - 1 ? i / (keys.length - 1) : null))
    .filter((u) => u !== null);

  // distance along a curve at parameter t, from its arc-length table
  const arc = (curve) => {
    curve.arcLengthDivisions = ARC_DIVISIONS;
    const lengths = curve.getLengths(ARC_DIVISIONS);
    const at = (t) => {
      const x = Math.min(1, Math.max(0, t)) * ARC_DIVISIONS;
      const i = Math.min(ARC_DIVISIONS - 1, Math.floor(x));
      return lengths[i] + (lengths[i + 1] - lengths[i]) * (x - i);
    };
    return { curve, at, total: lengths[ARC_DIVISIONS], stopLengths: stops.map(at) };
  };
  const curves = [arc(positions), arc(targets)];

  // u (between milestones a and b) -> the curve parameter at the same share
  // of the distance from a to b
  function evenT(c, u, span) {
    const [k, f] = span;
    const s = c.stopLengths[k] + (c.stopLengths[k + 1] - c.stopLengths[k]) * f;
    return c.total > 0 ? c.curve.getUtoTmapping(0, s) : u;
  }

  function sample(u, outPosition, outTarget) {
    const t = Math.min(1, Math.max(0, u));
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1]) k++;
    const f = (t - stops[k]) / (stops[k + 1] - stops[k]);
    // exactly on a milestone: its own key, untouched by any table
    if (f <= 0 || f >= 1) {
      const exact = f <= 0 ? stops[k] : stops[k + 1];
      positions.getPoint(exact, outPosition);
      targets.getPoint(exact, outTarget);
      return;
    }
    positions.getPoint(evenT(curves[0], t, [k, f]), outPosition);
    targets.getPoint(evenT(curves[1], t, [k, f]), outTarget);
  }

  /** Evenly spaced points along the path (for placing foreground particles). */
  function samples(count) {
    return Array.from({ length: count }, (_, i) => positions.getPoint(i / (count - 1)));
  }

  return { keyU, sample, samples, positions, targets };
}
