// Every knob for the Work page's tunnel gallery (TunnelGallery.js).
//
// Units are world units. The tunnel is a square of `size` x `size` (per
// screen, PROFILES), turning left on a short, broad curve. The walls are
// plain; the projects hang on them (placement.js), each in its own soft glow
// of light. Lengths along the tunnel must divide `period` exactly - the
// segments, the projects' wrap - so every pattern repeats on it, which
// is what lets the travel position wrap unseen (TunnelGallery.js).

export const TUNNEL = {
  segmentLength: 4, // one recycled segment (= one arc piece of the path)
  rowsPerSegment: 4, // geometry steps along a segment
  period: 64, // every pattern along the tunnel repeats on this
  straight: 0, // no straight entrance: the left turn is there from the start...
  ramp: 0, // ...at full curve at once (path.js can ease it in over this)
  behind: 6, // tunnel kept behind the camera
};

// The site's own colours (globals.css): the dark green --color-text #072f33
// on the ceiling and floor, the light greys of the surfaces on the walls.
export const PALETTE = {
  deck: "#072f33", // ceiling and floor: the brand's dark green, exactly
  wall: "#e7e8e3", // the walls: light, so the work on them leads
  haze: "#e1e2dd", // the far distance, and the stage behind the canvas (CSS)
  glow: "#fdfaf1", // the light around each work: a warm, diffused white
  paper: "#fbfaf6", // the card each work's name is set on
};

export const LOOK = {
  occlusion: 0.22, // contact shadow where the faces meet
  wallShade: 0.82, // the walls away from the works: a quiet grey...
  glow: 0.92, // ...and lit around each work, softly, to a warm white
  glowSpread: 0.75, // how far the glow reaches past the image (of its half width)
  glowLift: 0.18, // the glow sits a little higher than the image (light from above)
  glowFloor: 0.1, // the glow's pool on the floor in front of each work
  grain: 0.045, // tonal variation across the dark green
  atmosphere: 0.012, // slow organic light drift
  fog: 0.3, // the most the distance hazes over (the turn hides the far tunnel)
};

// Camera and composition per screen. Picked by width (profileFor); the field
// of view follows from a target horizontal view, held to a vertical range, so
// portrait phones see enough wall without a fisheye.
//   size      the tunnel's square cross-section
//   radius    the left turn's radius: short, so the far wall comes round
//             into view
//   square    a wall square's side; `pitch` from one square to the next along
//             the tunnel (must divide TUNNEL.period; equal to `square`: the
//             squares share their edges, as do the two rows, `rowGap` 0).
//             Two squares fill the wall's height: `square` is size / 2, so
//             the rows run from the ceiling line down to the floor line
//   texture   longest side of a project image on the GPU (px)
export const PROFILES = {
  desktop: {
    size: 4,
    radius: 16,
    square: 2,
    pitch: 2,
    rowGap: 0,
    hfov: 84,
    vfov: [48, 64],
    eye: -0.25, // camera height from the centre (a touch below: standing in it)
    lookAhead: 8, // where along the path the camera looks
    viewDistance: 26, // how far the tunnel is drawn (the turn hides the rest)
    maxRatio: 2, // pixel ratio cap
    roll: 0, // lean into the turn: radians per unit curvature (none: on this short turn any lean tilts the whole view)
    lane: 0.12, // the walk runs this much of `size` off the middle, towards the right (outer) wall
    texture: 768,
  },
  tablet: {
    size: 4,
    radius: 15,
    square: 2,
    pitch: 2,
    rowGap: 0,
    hfov: 80,
    vfov: [52, 78],
    eye: -0.25,
    lookAhead: 7,
    viewDistance: 24,
    maxRatio: 2,
    roll: 0,
    lane: 0.12,
    texture: 768,
  },
  mobile: {
    size: 3.2,
    radius: 12,
    square: 1.6,
    pitch: 1.6,
    rowGap: 0,
    hfov: 64,
    vfov: [60, 92],
    eye: -0.2,
    lookAhead: 6,
    viewDistance: 21,
    maxRatio: 1.75,
    roll: 0,
    lane: 0.12,
    texture: 640, // (a 512 one looked soft on a phone's sharp screen)
    // an open project, on a phone: framed by a narrower view than the
    // walk's 92 degrees (whose width made the work small, under half the
    // screen), as wide as the screen allows, the neighbours let go of
    // (merged over FOCUS)
    focus: { fov: 62, frameWidth: 0.86, frameHeight: 0.7, widen: 0 },
    // its name: a taller strip than PLACEMENT.label's, set larger, on a
    // finer canvas (px wide) - read under a screen-wide image, and no wider
    // than a packaging image (PLACEMENT.fill), so it stays on screen with it
    label: { width: 0.74, height: 0.12, gap: 0.04 },
    nameCanvas: 1536,
    // and its image sharpened while it is open: a copy as fine as it is
    // drawn on screen, up to this longest side (px), the walk's own back on Exit
    sharp: 1280,
  },
};

export function profileFor(width) {
  if (width < 700) return PROFILES.mobile;
  if (width < 1100) return PROFILES.tablet;
  return PROFILES.desktop;
}

/**
 * How much of the inner wall is in view at once, from the middle of the
 * tunnel (world units): from beside the camera up to where the sight line
 * grazes it, round the turn.
 */
export function innerSight(profile) {
  const inner = profile.radius - profile.size / 2;
  return inner * Math.acos(inner / profile.radius);
}

/** The wall squares' two rows: their centres' height above and below the middle. */
export function rowOffset(profile) {
  return (profile.square + profile.rowGap) / 2;
}

/** Vertical field of view (degrees) for a profile at this aspect ratio. */
export function verticalFov(profile, aspect) {
  const h = (profile.hfov * Math.PI) / 180;
  const v = (2 * Math.atan(Math.tan(h / 2) / aspect) * 180) / Math.PI;
  return Math.min(profile.vfov[1], Math.max(profile.vfov[0], v));
}

// Travel: input moves a target, the camera follows it on a critically damped
// spring (travel.js). It starts at the entrance and cannot back out of it.
export const TRAVEL = {
  wheel: 0.012, // units per wheel pixel (a notch of ~100 px: 1.2 units)
  maxWheelEvent: 150, // px: one wheel event moves the target at most this far
  touch: 0.028, // units per px dragged
  mouse: 0.02, // units per px the mouse drags (up or left goes forward)
  fling: 0.35, // seconds of release speed carried on after a swipe
  key: 2, // arrow keys
  page: 8, // Page Up / Down, Space
  maxLead: 14, // the target never runs further ahead than this (bounds speed)
  omega: 4.2, // follow stiffness (1/s); higher follows more tightly
  reducedOmega: 9, // with reduced motion: settles quickly, little glide
  start: 0, // the entrance
};

// Project placement (placement.js): an exhibition - works along the outer
// wall, an image width plus a gap apart (the gap set by how many projects
// there are, placement.js gapFor), and one large work at a time on the inner
// wall.
export const PLACEMENT = {
  first: 2, // squares from the entrance to the first project
  // squares between neighbouring images on the outer wall: `spread` / the
  // number of projects - fewer projects, more room; more, closer - held
  // between `min` and `max`: each work given room, like an exhibition
  gap: { spread: 4.8, min: 0.7, max: 1.2 },
  feature: 1.5, // the inner wall's works: larger, one in view at a time
  fill: 0.72, // packaging: how much of its square an image takes - room around each one
  wide: 1.2, // websites: their width, in squares (wider than packaging, to be read)
  screen: 2.15, // websites: one frame shape for all (width / height), so the rows line up
  label: { width: 1, height: 0.075, gap: 0.035 }, // the name under each image, in squares
  quad: [1.3, 1], // the quad an image, its name and its shadow are drawn on, in squares
  inset: 0.03, // off the wall, into the tunnel (clears the outer wall's curve under a wide image)
  fadeIn: 0.6, // seconds for a loaded image to appear
};

// Selecting a project: the camera comes to face it, framed with room around
// it, and goes back to where it was on Exit.
export const FOCUS = {
  frameWidth: 0.62, // of the screen's width the project may take...
  frameHeight: 0.66, // ...and of its height
  peek: 0.18, // squares of each neighbour kept in view beside it...
  widen: 1.25, // ...the view widening at most this much (its tangent) where the tunnel is too narrow to stand back
  nearest: 0.8, // world units: never closer to the wall than this...
  clearance: 0.4, // ...nor closer than this to the opposite wall
  duration: 1.2, // seconds, plus up to `farther` more for a project further away
  farther: 0.7,
  tap: { distance: 10, time: 450 }, // px and ms: a touch or click, not a drag
  reach: 8.5, // world units (desktop; in proportion on smaller tunnels): only works this close show the capsule (any can be clicked)
  dim: 0.65, // while one is open, how far the others fade (they stay faintly in view)
  look: { yaw: 5, pitch: 3, ease: 3.5 }, // the camera turns towards the mouse: at most this many degrees, easing in at this rate a second
};
