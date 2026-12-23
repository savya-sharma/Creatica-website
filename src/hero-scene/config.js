// Art direction, quality tiers and the scroll choreography of the hero's
// Blooming Dimension scene. Data only (no three.js), so the camera
// choreography can be checked in Node (field.test.mjs).

// Three.js layers: logical separation, used for selective rendering. The
// main camera sees every layer; the pond's reflection camera sees only
// REFLECT (sky, terrain, rocks, the particle formation - never the grass,
// which is the expensive part and barely shows in a low reflection).
export const SCENE_LAYERS = {
  DEFAULT: 0,
  REFLECT: 1,
  EFFECTS: 2,
  FOREGROUND: 3,
};

// Device tiers. "high" is the full scene; "low" is the same art direction
// with fewer instances, a coarser terrain and a sky-only (shader) pond
// reflection instead of the reflection pass.
export const QUALITY = {
  high: {
    name: "high",
    maxPixelRatio: 1.5,
    minPixelRatio: 0.8, // adaptive resolution never drops below this (MSAA keeps edges clean)
    terrainSegments: 288,
    farSpokes: 640, // the mountain ring's polar grid (landscape.js)
    farRings: 210,
    reliefOctaves: 3,
    msaa: 4, // samples in the HDR target (post.js)
    bloomMips: 6,
    shafts: true, // sun shafts
    reflectGrass: 0.28, // share of the shore's clumps drawn in the pond's reflection
    chunkSize: 12,
    clumpBlades: 9, // blades per grass clump (one instance)
    grassPerSqm: 22, // clumps per m² near the pond; thins with distance from it
    bladeWidth: 1, // without MSAA, hair-thin blades shimmer: the low tier widens them
    grassCap: 270000,
    bushSatellites: 1, // smaller shrubs around each site's main bush (x the site's count)
    bushLeaves: 3400, // leaves per grown shrub form (thinned with distance)
    bushLeafKeep: 0.3, // the share of them the farthest shrubs keep
    lilyCount: 90,
    vortexCount: 72000,
    crownCount: 45000, // more beads for the crown alone, whose parts are finer
    ambientCount: 2600,
    foregroundCount: 110,
    groundBake: 384, // texels a side of the baked ground light
    mistLayers: 2,
    reflection: true,
    reflectionScale: 0.5,
    groundCover: 1, // how closely the clumps shade the soil under them
    lodNear: 55, // grass at full density out to here (m)
    lodFar: 100,
    skyOctaves: 5,
  },
  low: {
    name: "low",
    maxPixelRatio: 1.25,
    minPixelRatio: 0.6,
    terrainSegments: 160,
    farSpokes: 280,
    farRings: 90,
    reliefOctaves: 2,
    msaa: 0,
    bloomMips: 4,
    shafts: false,
    reflectGrass: 0,
    chunkSize: 16,
    clumpBlades: 6,
    grassPerSqm: 12,
    bladeWidth: 1.7,
    grassCap: 90000,
    bushSatellites: 0.6,
    bushLeaves: 1500,
    bushLeafKeep: 0.35,
    lilyCount: 40,
    vortexCount: 22000,
    crownCount: 16000,
    ambientCount: 1000,
    foregroundCount: 45,
    groundBake: 192,
    mistLayers: 1,
    reflection: false,
    reflectionScale: 0,
    groundCover: 0.35,
    lodNear: 20,
    lodFar: 58,
    skyOctaves: 3,
  },
};

// sRGB hex; converted to linear working space when they become uniforms
export const PALETTE = {
  skyTop: "#4b4588",
  skyMid: "#8c76b4",
  skyHorizon: "#eba9a6",
  sun: "#ffc98e",
  cloud: "#7a66a8",
  cloudLit: "#ffc9cb",
  hazeCool: "#a99cd0", // the renderer's clear colour
  aerial: "#8f8ccb", // the air at middle distance: blue-violet
  mist: "#c9bfe2",
  ambientSky: "#a59ae0",
  ambientGround: "#5c3a6e",
  key: "#ffe9dc",
  // ornamental grass: deep violet at the crown, muted purple to lavender
  // blades, a green undertone low on some, the odd cool or straw-dry clump
  grassRoot: "#1a1029",
  grassGreen: "#4b5a42",
  // from cool to warm, picked by the meadow's own swathes: blue-violet,
  // violet, lavender, mauve, dusty rose, pale heather
  grassTips: ["#6d6aa8", "#74589c", "#9688c0", "#93709f", "#b07f97", "#b9a3bd"],
  grassDry: "#c9a676",
  grassCool: "#7f93cf", // the occasional cooler blade
  undergrowth: "#3a2850", // the ground glimpsed between the clumps
  // shrubs: natural white leaves (slightly warm or cool from plant to plant,
  // a few dry and earthy) on grey-brown wood, standing apart from the grass
  bushTones: ["#cfc8d2", "#c4bdcb", "#d6cfd6", "#bdb6c6", "#cac2cc", "#c6c1d0"],
  bushEarth: "#d58f45", // the dry leaves: warm amber
  bushBark: "#6e6660",
  // the alternative (debug panel): muted violet with earthy undertones
  bushVioletTones: ["#9a86b0", "#8a759f", "#a596b8", "#7c6a92", "#b0a2c0", "#93809f"],
  bushVioletEarth: "#8a7468",
  bushVioletBark: "#4e4048",
  terrainLow: "#574263", // the soil under the meadow: an earthy mauve
  terrainHigh: "#8f77ad", // the sward beyond the blades
  terrainRose: "#a8749a", // its warmer swathes
  terrainDry: "#a08872",
  mud: "#3b2c3f", // damp earth along the shore
  rock: "#b7aec6", // stone graded toward cool purple-grey
  rockWarm: "#b79f94", // ... or its earthy undertone
  rockShade: "#6e6284",
  lichen: "#e6dfe8",
  lichenWarm: "#c4915f",
  moss: "#7a7660",
  waterShallow: "#5b5a88", // light scattered back by the water: slate blue
  waterDeep: "#201736",
  // the formation: its beads, from shade to light; its light on the land
  ballDeep: "#5a0f9c",
  ballViolet: "#9430e6",
  ballOrchid: "#b85cf2",
  ballWhite: "#fff0fb",
  bloomLight: "#c06cff",
  ambientMotes: ["#fff1f8", "#f2d4ff", "#ffd8ea"],
  pollen: "#fff0d2",
};

// sun low on the horizon behind the formation, slightly right (view 01)
export const SUN_DIRECTION = [0.275, 0.16, -1.027]; // azimuth 15, elevation 8.6 degrees
// the soft key that models the meadow from the front-left
export const KEY_DIRECTION = [-0.45, 0.75, 0.55];

/*
 * The camera journey: one Catmull-Rom curve through these positions (and a
 * second one through the look-at targets), sampled by a single parameter
 * that the master timeline scrubs. Keyframes flagged `milestone` are where
 * the timeline eases in and out (the camera settles there and a heading
 * reads); the others only shape the curve between milestones.
 *
 * View 05 is the same keyframe as view 01: the curve passes through its
 * control points exactly, so the return lands on the true establishing
 * composition.
 */
const ESTABLISH = { pos: [0, 3.9, 23.5], look: [0, 3.8, -2] };

export const CAMERA_KEYS = [
  { id: "establish", milestone: true, ...ESTABLISH },
  { id: "forward-shape", pos: [3.2, 3.2, 18.5], look: [0.5, 4.1, -2.4] },
  { id: "forward", milestone: true, pos: [6.8, 2.6, 13], look: [1.2, 4.2, -3] },
  { id: "orbit-shape", pos: [13.8, 3.1, 8.5], look: [0.6, 4.6, -2.4] },
  { id: "side", milestone: true, pos: [17.2, 4.1, -3.6], look: [0, 5.0, -2] },
  { id: "rise-shape", pos: [11, 10.5, 15], look: [0, 3.2, -2] },
  { id: "elevated", milestone: true, pos: [-9, 17.5, 17], look: [0.5, 0.6, -2.5] },
  { id: "return-shape", milestone: true, pos: [-5.4, 8.2, 22.5], look: [0, 3.6, -2] },
  { id: "return", milestone: true, ...ESTABLISH },
  { id: "approach-shape", pos: [0, 4.8, 9.5], look: [0, 5.3, -2] },
  // through the ring's opening (it stands at z = -2) and out behind it
  { id: "beyond", milestone: true, pos: [0, 5.4, -6.5], look: [0, 5.4, -15] },
];

/** The curve parameter at which the camera path passes through key `id`. */
export function cameraKeyU(id, keys = CAMERA_KEYS) {
  const index = keys.findIndex((k) => k.id === id);
  if (index < 0) throw new Error(`unknown camera key: ${id}`);
  return index / (keys.length - 1);
}

/*
 * The master timeline, in timeline units out of TIMELINE_LENGTH. Camera
 * moves between milestones; holds let a heading read with the camera
 * settled. Headings: [in-start, in-end, out-start, out-end].
 */
export const TIMELINE_LENGTH = 139;

export const CAMERA_SEGMENTS = [
  // [from milestone id, to milestone id, start, end, ease]
  ["establish", "forward", 6, 21, "sine.inOut"],
  ["forward", "side", 27, 42, "sine.inOut"],
  ["side", "elevated", 48, 63, "sine.inOut"],
  ["elevated", "return-shape", 68, 81, "sine.inOut"],
  ["return-shape", "return", 86, 99, "sine.inOut"],
  ["return", "beyond", 107, 128.2, "power3.in"],
];

export const HEADING_SCHEDULE = [
  { in: null, out: [4, 9] }, // the opening, on screen from the start; then the services
  { in: [15, 20], out: [25, 29] },
  { in: [36, 41], out: [46, 50] },
  { in: [57, 62], out: [66, 70] },
  { in: [76, 81], out: [84, 88] },
  { in: [94, 99], out: [103, 107] },
];

/*
 * The formation's shapes along the journey (formations.js) and when each turns
 * into the next: as one service's words dissolve, until the next one's have
 * formed. The box is the opening's; the last
 * service's ring faces the camera, which flies through its opening: there is no
 * other shape after it. Each service has its own shape:
 *   Digital Marketing  icosahedron     Web Development  torus knot
 *   Video Creation     octahedron      Logo Design      tube
 *   Label Design       torus
 * ("crown" - the logo's, crownShape.js - can stand in for "box".)
 */
export const JOURNEY_FORMS = ["box", "icosahedron", "torusKnot", "octahedron", "tube", "torus"];
export const LAST_FORM = JOURNEY_FORMS.length - 1;
export const FORM_SCHEDULE = [
  [5, 19],
  [26, 40],
  [47, 61],
  [67, 80],
  [85, 98],
];
// its own pace: at most this many shapes a second, easing over smoothTime (s)
export const FORM_PACE = { pace: 0.9, smoothTime: 0.2 };

/*
 * The formation is never still. Four movements at once, none in step with another:
 *   body     the whole shape slowly giving way, as something soft adrift
 *   current  local eddies that carry neighbours along together
 *   fine     every bead's own small, irregular wandering
 *   inside   the beads beneath the surface streaming on a livelier current of
 *            their own, along the surface and inward, never out through it
 * All but `fine` are divergence-free (curl) noise: like water, they gather and thin
 * out nothing. `reach`: how far a bead may stray from its place, metres (it is a
 * limit: they never drift away); `scale`: features per metre; `pace`: how fast
 * they change; `own`: how differently each bead rides the noise.
 * stray: the few beads (`share`) that float out past the edge, up to `reach`.
 * fringe: the fine beads (`share` of the surface's) that lie scattered over the
 *         surface, many close to it and ever fewer up to `reach`, so that the
 *         shape's border is soft.
 */
export const BEAD_DRIFT = {
  body: { reach: 0.28, scale: 0.2, pace: 0.075 },
  current: { reach: 0.15, scale: 0.62, pace: 0.13 },
  fine: 0.03,
  inside: { reach: 0.4, scale: 0.85, pace: 0.24 },
  own: 0.22,
  stray: { share: 0.07, reach: 0.6 },
  fringe: { share: 0.18, reach: 0.75 },
};

/*
 * The light inside the shapes (innerLight.js): a soft white glow, and some of the
 * beads beneath the surface shining so brightly that they bloom.
 */
export const INNER_LIGHT = {
  enabled: true,
  glow: 0.7, // the white glow within
  bloom: 14, // how brightly the chosen beads shine
  halo: 1.5, // ... the light around each of them
  haloSize: 0.42, // ... and how far it reaches, metres
  share: 0.022, // how many of the beads inside are chosen, 0..1
  open: 0.3, // how far the surface parts over them, 0..1
  hole: 0.4, // the white light in the ring's opening, before the flash grows from it
};

/*
 * The cursor stirring the formation (particleForces.js). It answers to the
 * cursor's speed; at rest it moves nothing, and the shape is whole.
 */
export const PARTICLE_FORCES = {
  enabled: true,
  // the four that matter most, each on its own:
  reach: 2.2, // the farthest a bead may stray from its place, metres
  radius: 1.85, // how near the cursor's line a bead feels it, metres
  flow: 27, // how hard it is pushed: the medium's speed at full strength, m/s
  homing: 3.3, // the way back, 1/s: home in about 5 / homing seconds
  widen: 0.45, // how much wider the radius grows at full speed (1: twice)
  quick: 13, // the cursor speed that already gives most of the effect, m/s
  coupling: 15, // how readily beads are taken up by the flow, 1/s
  // 1: neighbours move as one, the shape gives way like something soft;
  // 0: every bead goes its own way, scattering
  smooth: 0.85,
  // what the flow is made of
  outward: 0.95, // away from the cursor
  depth: 0.55, // toward the viewer and away
  eddies: 0.5, // along in the cursor's path and back round its sides
  turbulence: 0.5,
  bending: 3, // how much eddies curve a bead's path afterwards, 1/s
  loose: 0.06, // the share of beads held more loosely ...
  looseHoming: 2.8, // ... and their way back
};

// where each heading stands fully formed, and where a scroll gesture comes to
// rest on it (one heading per gesture: lib/scrollGate.js)
export const HEADING_STOPS = HEADING_SCHEDULE.map(({ in: forms, out }) => {
  const from = forms ? forms[1] : 0;
  return { from, to: out[0], at: forms ? (from + out[0]) / 2 : 0 };
});

// The headings' own pace (vaporText.js: the liquid reveal), s: revealing and
// taking away follow the scroll, but never faster than this, however quickly
// the camera arrives.
export const HEADING_REVEAL = { form: 1.3, dissolve: 0.8 };
// how strongly the liquid bends the letters on their way in and out (1 = as designed)
export const HEADING_DISTORTION = 1;

export const APPROACH = { start: 116, end: 127 }; // the ring loosens, its glow grows
// the flash that gives way to the Services section. From `covered` on it clears
// by itself, the page waiting beneath it (lib/journeyScroll.js) ...
// `paper`: the colour it fills the screen with - Services' own (globals.css:
// --color-surface), so there the section is simply uncovered
export const FLASH = { start: 123.2, covered: 128.2, fadeEnd: 139, paper: "#cecfc9" };
// everywhere a scroll gesture comes to rest, in order: the headings (by their
// index), then Services, once the flash has cleared onto it
const SERVICES_STOP = { from: FLASH.fadeEnd, to: FLASH.fadeEnd, at: FLASH.fadeEnd };
export const JOURNEY_STOPS = [...HEADING_STOPS.map((stop, heading) => ({ ...stop, heading })), SERVICES_STOP];

// How the journey follows the scroll (components/Hero.jsx). The page's
// scroll position sets a target; one virtual playhead (lib/scrollPlayhead.js)
// carries the whole timeline toward it - camera, headings, approach and
// flash alike, so they never drift apart. In timeline units (the journey is
// TIMELINE_LENGTH long) and seconds:
//
// Tuned to answer like the rest of the page, where Lenis alone smooths the
// scroll: the same input should carry the journey about as many screens, as
// promptly, as it carries a regular section. One unit is 6svh of scroll
// (hero.css: --hero-unit), so 10 units/s = 0.6 screens/s; an
// ordinary mouse wheel asks for ~13 units/s and repeated hard touchpad flicks
// for ~20 on average; the limits below only hold back what exceeds that.
//   smoothTime - the spring's settle time: a steady, slow scroll is trailed
//                by about speed x smoothTime, easing out of rest and into it
//                (Lenis's own trail on regular sections is ~0.18 s)
//   maxAccel / maxDecel - units/s^2: starts, stops and turns are gradual
//   maxJerk    - units/s^3: the acceleration itself builds and fades
//                gradually, so every change of pace eases in and out
//   speed      - units/s the playhead may move, by stage:
//                  text   - while a heading forms or dissolves (the words
//                           themselves keep their own pace: HEADING_REVEAL)
//                  read   - while a heading stands fully formed
//                  camera - between headings (the camera moves alone)
//                  approach - from the last heading on, toward the ring
//                  opens  - while the flash grows to cover the screen
//                  clears - while it fades from Services (and the same two,
//                           the other way round, going back up)
//                Kept close together on purpose: under sustained fast input
//                the journey then runs at one nearly even, cinematic pace
//                from the first scroll to the end hold - the camera's own
//                eases shape the motion, as designed - instead of surging
//                between headings and braking into each. Slow scrolling
//                stays under every limit and is followed directly.
//   maxLag     - units the wheel's target may run ahead of (or behind) the
//                playhead: enough to carry the pace from one touchpad flick
//                to the next (less, and it sags between them). Input beyond
//                it is not saved up, so a burst never leaves a backlog that
//                plays out after the visitor stops: when they stop, the
//                journey settles within maxLag.
//   catchUp    - speed factor once the stage is already scrolling away
//                (touch, keyboard or scrollbar can outrun the hold at the
//                end): the playhead finishes the flash instead of trailing
export const HERO_PLAYHEAD = {
  smoothTime: 0.22,
  maxAccel: 60,
  maxDecel: 90,
  maxJerk: 600,
  speed: { text: 18, read: 21, camera: 24, approach: 17, opens: 4.5, clears: 7 },
  // the limit eases between stages over this many units, not in a step,
  // and its remaining corners are rounded over `rounding` units
  blend: 2.5,
  rounding: 2,
  maxLag: 13,
  catchUp: 2,
};

/** The playhead's speed limit (units/s) at timeline position x. */
export function heroSpeedLimit(x, schedule = HEADING_SCHEDULE, cfg = HERO_PLAYHEAD) {
  const { text, read, camera, approach, opens, clears } = cfg.speed;
  const near = (a, b) => {
    // 1 inside [a, b], easing to 0 over `blend` units either side
    const k = cfg.blend;
    const t = Math.min(1, Math.max(0, Math.min(x - (a - k), b + k - x) / k));
    return t * t * (3 - 2 * t);
  };
  // (a little slower on the approach, and the flash takes its time)
  const t = Math.min(1, Math.max(0, (x - (APPROACH.start - 8)) / 12));
  let limit = camera + (approach - camera) * t * t * (3 - 2 * t);
  for (const [a, b, speed] of [[FLASH.start, FLASH.covered, opens], [FLASH.covered, FLASH.fadeEnd, clears]]) {
    limit = Math.min(limit, camera + (speed - camera) * near(a, b));
  }
  for (const slot of schedule) {
    const windows = [];
    if (slot.in) windows.push([slot.in, text]);
    windows.push([slot.out, text]);
    // the formed heading's reading time, between its windows
    windows.push([[slot.in ? slot.in[1] : 0, slot.out[0]], read]);
    for (const [[a, b], speed] of windows) {
      const w = near(a, b);
      limit = Math.min(limit, camera + (speed - camera) * w);
    }
  }
  return limit;
}
