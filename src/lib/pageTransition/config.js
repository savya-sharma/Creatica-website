const smooth = (t) => t * t * (3 - 2 * t);

// Every knob for the page transition (controller.js, components/PageTransition.jsx):
// the entry loader's own surface (lib/introLoader/shader.js) spreads from the link
// that was clicked until it covers the page, then tears open from that same point onto
// the next one. Keep the look the same as INTRO_CONFIG's.
export const TRANSITION_CONFIG = {
  enabled: true,

  // light where it starts, deepening to dark green towards the screen's
  // edges, with a purple haze drifting through it
  color: "#e7e2ef", // the surface round where it starts: a lavender-tinted light
  deepColor: "#0c3a2f", // ... and far from it: dark green, near --color-text
  deepStart: 0.6, // how far out the green begins (in short-sides of the screen, roughly)
  mistColor: "#9a6ae6", // the haze drifting through it
  lightColor: "#b795f5", // the light at its edge, and in the folds' shade
  hotColor: "#fffdff", // its white heart
  roughness: 0.55, // how far the edge strays from a circle
  folds: 0.075, // how deep the surface folds
  borderWidth: 0.045, // of the edge's white heart
  borderGlow: 0.2, // how far its light reaches

  coverDuration: 0.6, // seconds, spreading over the old page
  revealDuration: 0.9, // seconds, opening onto the new page
  // ... and on the way Home, quicker: the cover then also waits for its 3D scene
  homeCoverDuration: 0.4,
  homeRevealDuration: 0.6,
  // answers the click at once, gathers pace, and eases into the full cover
  coverEase: (t) => 0.2 * t + 0.8 * smooth(t),
  // gives way gently, opens wide, and lands softly
  revealEase: (t) => {
    const u = 1 - (1 - t) ** 1.5;
    return 0.35 * u + 0.65 * smooth(u);
  },

  pageScale: 0.045, // how much closer the pages come (pageMotion.js)
  entranceAt: 0.2, // how far it has opened when the new page's own entrances start

  minCoverMs: 80, // the cover holds at least this long once complete
  settleMaxMs: 500, // longest wait for the new page's start-up work to settle before the reveal
  readyTimeoutMs: 2500, // longest wait for fonts, on-screen images and the home scene
  maxWaitMs: 8000, // a page that never arrives is revealed anyway after this
};
