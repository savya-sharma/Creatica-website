import * as THREE from "three";
import { orbVertexShader } from "./shaders/orbVertex";
import { orbFragmentShader } from "./shaders/orbFragment";
import { POLAR_ANGLES, POLAR_PIVOT, POLAR_ROWS } from "./orbPolar";

// The chatbot orb's WebGL scene, framework-free: ChatbotOrb.jsx only mounts
// it into a host element and disposes it. Everything per frame happens here
// (uniforms and transforms), never through React state.
//
// The orb's design is sampled from the reference image (orbPolar.js); its
// colours are re-mapped onto the site's theme (ORB_CONFIG.THEME) as the
// texture is built. The movement turns the whole design slowly about the
// sphere's centre, and drifts the wedges' pivot a little.

export const ORB_CONFIG = {
  // world units from the canvas centre to its edge, with the orb's radius 1
  // (keep in step with --chatbot-orb-canvas in chatbot-orb.css: canvas =
  // orb x 1.6); the margin leaves room for the float and the click swell
  VIEW_HALF: 1.6,
  SEGMENTS: [96, 64],
  MAX_PIXEL_RATIO: 2,

  // motion - all slow; reduced motion keeps only a slower turn
  TURN_SPEED: 0.22, // rad/s: a full sweep about every 28 s
  TURN_EBB: 0.35, // rad: the pace ebbs and flows around that
  PIVOT_DRIFT: 0.06, // unit-disc distance the pivot wanders
  SPEED: 1,
  SPEED_REDUCED: 0.35,
  DEFORM: 0.01,
  FLOAT_AMPLITUDE: 0.045, // world units

  // the reference's colours -> the site's theme. Each sampled colour keeps
  // its brightness (so every wedge, blend and the bloom stay where they
  // were) and takes its colour from these ramps, darkest to brightest:
  // from the theme's deep teal ink (#072f33) through slate and sage-aqua up
  // to a mint-white bloom. The bluer a sample was, the more it leans to
  // the slate ramp. The dark-to-bright span is what keeps the orb standing
  // out on both the light surface (#cecfc9) and the slate sections
  // (#586a6b) instead of melting into either.
  THEME: {
    BRIGHTNESS: [67, 255], // the table's own darkest / brightest luma
    // > 1 weights the orb towards the teal end: only the core of the bloom
    // stays mint-white, so even on the light surface its edge holds
    CURVE: 2.2,
    TEAL: ["#072f33", "#1d5452", "#3f8a80", "#8fd3bf", "#f1fbf6"],
    SLATE: ["#0a2a33", "#2a4f5a", "#4f7f86", "#9cc7c6", "#f1fbf6"],
    SLATE_LEAN: 0.45, // at most, for the bluest samples
    RIM: "#1d5452", // round the very edge (shaders/orbFragment.js)
    RIM_STRENGTH: 0.7,
  },
};

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// a sampled sRGB colour -> its theme colour (see ORB_CONFIG.THEME)
function themeColor(r, g, b) {
  const T = ORB_CONFIG.THEME;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const t = Math.min(1, Math.max(0, (luma - T.BRIGHTNESS[0]) / (T.BRIGHTNESS[1] - T.BRIGHTNESS[0]))) ** T.CURVE;
  const lean = Math.min(1, Math.max(0, (b - r) / 108)) * T.SLATE_LEAN;
  const at = (ramp) => {
    const x = t * (ramp.length - 1);
    const i = Math.min(ramp.length - 2, Math.floor(x));
    const f = x - i;
    const a = hexRgb(ramp[i]);
    const c = hexRgb(ramp[i + 1]);
    return a.map((v, k) => v + (c[k] - v) * f);
  };
  const teal = at(T.TEAL);
  const slate = at(T.SLATE);
  return teal.map((v, k) => Math.round(v + (slate[k] - v) * lean));
}

// the sampled table -> an RGBA texture, angle across, S down
function polarTexture() {
  const rows = POLAR_ROWS.length;
  const data = new Uint8Array(POLAR_ANGLES * rows * 4);
  POLAR_ROWS.forEach((row, j) => {
    for (let i = 0; i < POLAR_ANGLES; i++) {
      const o = (j * POLAR_ANGLES + i) * 4;
      const [r, g, b] = themeColor(
        parseInt(row.slice(i * 6, i * 6 + 2), 16),
        parseInt(row.slice(i * 6 + 2, i * 6 + 4), 16),
        parseInt(row.slice(i * 6 + 4, i * 6 + 6), 16),
      );
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  });
  const texture = new THREE.DataTexture(data, POLAR_ANGLES, rows, THREE.RGBAFormat);
  // bytes in, same bytes out: no colour-space conversion either way
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping; // the angle wraps around
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds the orb inside `host` (which sizes it via CSS) and starts it.
 * Returns { setHidden, dispose } or null when WebGL is unavailable.
 */
export function createOrbScene(host, { reducedMotion = false, onFirstFrame } = {}) {
  const cfg = ORB_CONFIG;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "low-power", // a small widget: never wake a discrete GPU for it
    });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = "chatbot-orb__canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const h = cfg.VIEW_HALF;
  const camera = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 10);
  camera.position.z = 5;

  const polar = polarTexture();
  const pivot = new THREE.Vector2(POLAR_PIVOT[0], POLAR_PIVOT[1]);
  const geometry = new THREE.SphereGeometry(1, cfg.SEGMENTS[0], cfg.SEGMENTS[1]);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeform: { value: reducedMotion ? 0 : cfg.DEFORM },
      uPolar: { value: polar },
      uPivot: { value: pivot.clone() },
      uTurn: { value: 0 },
      uRim: { value: new THREE.Vector3(...hexRgb(cfg.THEME.RIM).map((v) => v / 255)) },
      uRimStrength: { value: cfg.THEME.RIM_STRENGTH },
    },
    vertexShader: orbVertexShader,
    fragmentShader: orbFragmentShader,
  });
  const orb = new THREE.Mesh(geometry, material);
  scene.add(orb);

  // -- sizing: the host's CSS box decides, the device decides the density ----
  let width = 0;
  let height = 0;
  const resize = () => {
    const w = Math.round(host.clientWidth);
    const hh = Math.round(host.clientHeight);
    if (!w || !hh || (w === width && hh === height)) return;
    width = w;
    height = hh;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cfg.MAX_PIXEL_RATIO));
    renderer.setSize(w, hh, false);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  // a DPR change (window dragged to another screen, browser zoom) does not
  // resize the CSS box, so watch for it separately
  let dprQuery = null;
  const onDprChange = () => {
    width = 0; // force the next resize to apply
    resize();
    watchDpr();
  };
  const watchDpr = () => {
    dprQuery?.removeEventListener("change", onDprChange);
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprQuery.addEventListener("change", onDprChange);
  };
  watchDpr();

  // -- the loop: Three's setAnimationLoop (requestAnimationFrame) -----------
  const speed = reducedMotion ? cfg.SPEED_REDUCED : cfg.SPEED;
  const u = material.uniforms;
  let start = -1;
  let last = 0;
  let motionTime = 0;
  let firstFrame = true;

  const frame = (now) => {
    if (start < 0) start = now;
    // clamp the step so a backgrounded tab resumes smoothly instead of jumping
    const dt = Math.min((now - (last || now)) / 1000, 0.1);
    last = now;
    motionTime += dt * speed;
    const m = motionTime;
    const t = (now - start) / 1000;

    u.uTime.value = m;
    // the design turns, its pace ebbing and flowing; starts at the
    // reference's own arrangement
    u.uTurn.value = m * cfg.TURN_SPEED + cfg.TURN_EBB * Math.sin(m * 0.13);
    // and their meeting point wanders a little (from where the reference
    // has it: both terms start at 0)
    u.uPivot.value.set(
      pivot.x + cfg.PIVOT_DRIFT * Math.sin(m * 0.31),
      pivot.y + cfg.PIVOT_DRIFT * Math.sin(m * 0.23),
    );

    if (!reducedMotion) {
      // two incommensurate sines: a float that never visibly repeats
      orb.position.y = cfg.FLOAT_AMPLITUDE * (Math.sin(t * 0.72) * 0.75 + Math.sin(t * 0.31 + 1.3) * 0.25);
    }

    renderer.render(scene, camera);
    if (firstFrame) {
      firstFrame = false;
      onFirstFrame?.();
    }
  };

  let running = false;
  let lost = false;
  let hidden = false;
  const play = () => {
    if (running || lost || hidden) return;
    running = true;
    last = 0;
    renderer.setAnimationLoop(frame);
  };
  const pause = () => {
    running = false;
    renderer.setAnimationLoop(null);
  };

  // -- context loss: stop drawing; Three rebuilds its GL state on restore ---
  const onLost = (e) => {
    e.preventDefault();
    lost = true;
    pause();
  };
  const onRestored = () => {
    lost = false;
    play();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  play();

  return {
    /** Covered by the chat layer: stop drawing until it is uncovered. */
    setHidden(value) {
      hidden = value;
      if (hidden) pause();
      else play();
    },
    dispose() {
      pause();
      resizeObserver.disconnect();
      dprQuery?.removeEventListener("change", onDprChange);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      geometry.dispose();
      material.dispose();
      polar.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
