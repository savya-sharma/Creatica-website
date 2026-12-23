// Every knob for the entry loader (components/IntroLoader.jsx): a dark, slowly
// moving atmosphere in the scene's violets, and one way in at its centre. The
// surface then folds there and tears open from it onto the page (a full-screen
// shader). Independent of the page transition (lib/pageTransition).
export const INTRO_CONFIG = {
  storageKey: "cc-intro-done", // sessionStorage: the intro has played this session
  // true: every full page load (reloads, direct links) asks and plays the whole
  // entrance. (Browsers want a click for sound on every load, too.) false:
  // later loads this session only get a quick opening, silent until asked.
  // Internal navigation never shows the intro either way.
  askEveryLoad: true,

  // -- the button and the count -------------------------------------------------
  wordsDelay: 0.15, // seconds before they appear
  countTop: 95, // the count waits short of this until the page is ready (count.js)
  countPace: 3800, // ms: the larger, the slower it gets there
  countFinishMs: [350, 1000], // then on to 100, in at least / at most this long

  // -- readiness (each signal resolves on its own deadline if it stalls) ---
  signalTimeoutMs: 6000,
  maxLoadMs: 12000, // the way in is never kept waiting past this, no matter what

  // -- the shader (lib/introLoader/shader.js) --------------------------------
  // the atmosphere: its heart and far edges (keep = .intro's CSS background), and
  // the tint of its slow energy field
  color: "#1b0f2c",
  deepColor: "#07040d",
  mistColor: "#7a4cc2",
  lightColor: "#b795f5", // the light at the edge, the glow behind the button, the folds' shade
  hotColor: "#fffdff", // its white heart
  flowSpeed: 0.05,
  emergeDuration: 1.4, // (a festival's own scene: seconds, plain colour -> its picture)

  // -- the opening -----------------------------------------------------------
  gatherDuration: 0.35, // seconds: the surface round the tear starts to fold
  revealDuration: 2.4, // seconds, from the click: from the centre out past the corners
  quickRevealDuration: 1.1,
  // under way at once, an even pace, and a soft landing for the scene behind
  revealEase: (t) => 0.55 * t + 0.45 * Math.sin((t * Math.PI) / 2),
  roughness: 0.55, // how far the tear strays from a circle
  folds: 0.075, // how deep the surface folds
  borderWidth: 0.055, // of the edge's white heart
  borderGlow: 0.26, // how far its light reaches

  // reduced motion: no shader, no scaling - a short fade
  reducedFadeMs: 400,
};
