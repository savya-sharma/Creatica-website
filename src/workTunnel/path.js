// The tunnel's centreline: straight from the entrance, then one broad, smooth
// turn to the LEFT that never reverses.
//
// The path is a chain of short circular arcs, one per `piece` of length along
// the tunnel, each with a constant curvature:
//   - before `straight`: none (dead straight, also behind the entrance)
//   - over the next `ramp`: easing in (smoothstep), so the bend arrives gently
//   - after that: 1 / radius, for ever - a circle, the same turn throughout
// Heading is continuous everywhere; only the rate of turning steps a little
// between pieces, and the ramp keeps those steps small.
//
// Because the turn ends as a perfect circle, any two stretches of it look
// exactly alike (one is the other turned about the circle's centre). That is
// what lets the gallery wrap its travel position without a visible jump
// (TunnelGallery.js) - and keeps every number small however far one travels.
//
// The shader (shaders.js) bends the tunnel with the same arc formula, from a
// pose per segment given by poseAt(); keep the two in step.
//
// Plain numbers and arrays only, no three.js, so it runs in node tests.
//
// Frame: travel starts along -Z. Heading `h` turns to the left as it grows:
//   forward(h) = (-sin h, 0, -cos h),   right(h) = (cos h, 0, -sin h)

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** sin(x) / x, safe at 0 */
const sinc = (x) => (Math.abs(x) < 1e-4 ? 1 - (x * x) / 6 : Math.sin(x) / x);

export function createPath({ radius, straight, ramp, piece }) {
  const bend = 1 / radius;
  // pieces are whole: the turn starts and settles on piece boundaries
  const first = Math.round(straight / piece); // the first piece that may bend
  const last = first + Math.round(ramp / piece); // from here on: the full turn
  const circleFrom = last * piece;

  /** curvature of piece i (constant along it) */
  const pieceCurvature = (i) => {
    if (i < first) return 0;
    if (i >= last) return bend;
    return bend * smooth((i - first + 0.5) / (last - first));
  };

  // the pose (x, z, heading) at the start of every piece up to the circle
  const poses = [[0, 0, 0]];
  for (let i = 0; i < last; i++) poses.push(advance(poses[i], pieceCurvature(i), piece));
  const circleStart = poses[last];

  /** (x, z, heading) after `t` along an arc of curvature `k` from `pose` */
  function advance([x, z, h], k, t, out = [0, 0, 0]) {
    const half = (k * t) / 2;
    const chord = t * sinc(half);
    const mid = h + half;
    out[0] = x - Math.sin(mid) * chord;
    out[1] = z - Math.cos(mid) * chord;
    out[2] = h + k * t;
    return out;
  }

  /** the piece's start pose and curvature: { start, x, z, heading, curvature } */
  function pieceAt(i) {
    if (i < 0) {
      // behind the entrance: straight on backwards
      return { start: i * piece, x: 0, z: -i * piece, heading: 0, curvature: 0 };
    }
    if (i <= last) {
      const [x, z, heading] = poses[i];
      return { start: i * piece, x, z, heading, curvature: pieceCurvature(i) };
    }
    const [x, z, heading] = advance(circleStart, bend, (i - last) * piece);
    return { start: i * piece, x, z, heading, curvature: bend };
  }

  /** (x, z, heading, curvature) at distance s along the tunnel */
  function poseAt(s, out = [0, 0, 0, 0]) {
    const i = Math.floor(s / piece);
    const p = pieceAt(i);
    advance([p.x, p.z, p.heading], p.curvature, s - p.start, out);
    out[3] = p.curvature;
    return out;
  }

  const pose = [0, 0, 0, 0];

  return {
    radius,
    piece,
    bend,
    circleFrom, // from here on the path is a circle
    pieceAt,
    poseAt,

    centre(s, out = [0, 0, 0]) {
      poseAt(s, pose);
      out[0] = pose[0];
      out[1] = 0;
      out[2] = pose[1];
      return out;
    },

    /** unit direction of travel */
    tangent(s, out = [0, 0, 0]) {
      const h = poseAt(s, pose)[2];
      out[0] = -Math.sin(h);
      out[1] = 0;
      out[2] = -Math.cos(h);
      return out;
    },

    /** unit vector to the traveller's right, level (the path never banks) */
    right(s, out = [0, 0, 0]) {
      const h = poseAt(s, pose)[2];
      out[0] = Math.cos(h);
      out[1] = 0;
      out[2] = -Math.sin(h);
      return out;
    },

    heading(s) {
      return poseAt(s, pose)[2];
    },

    /** signed curvature (1 / radius): positive while bending to the left */
    curvature(s) {
      return pieceCurvature(Math.floor(s / piece));
    },
  };
}
