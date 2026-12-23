import * as THREE from "three";
import { fluidSphereVertexShader, fluidSphereFragmentShader } from "./shaders/fluidSphere";

// A liquid-glass sphere for the open chat layer (ChatPanel.jsx), framework
// free: one SphereGeometry, one ShaderMaterial (shaders/fluidSphere.js),
// an orthographic camera and its own render loop on Three's
// setAnimationLoop. Built and warmed when the panel mounts (idle time, before
// the chat is opened); it only draws while running (setRunning).
//
// The look is the cyan reference's: a dark see-through body with bright
// folds flowing round its rim. Its colours lean towards the site's theme -
// the deep teal ink (#072f33), sage (#99a395) and slate (#586a6b) - while
// the brightest creases stay luminous, so the sphere still stands well
// clear of the dark layer behind it rather than melting into it.

// the sheets' luminance ramp, from the dark body up to the brightest
// crease (sRGB, used as-is), the body, the glass rim
const RAMP = ["#0b2327", "#1b4644", "#2a6d66", "#3f958a", "#66c6b4", "#b2f1df"];
const BODY = "#09252a";
const RIM = "#6e8f88";

const REVEAL_ALL = 1e6; // a reveal disc this large hides nothing

export const FLUID_SPHERE_PRESETS = {
  MAIN: {
    SEED: 0,
    SCALE: 0.42,
    WARP: 0.55,
    CREST: 4,
    FILL: 0.14,
    BACK: 0.4,
    GAIN: 1.02,
    LINES: 0.12,
    GLASS: 0.9,
    SPEC: 0.08,
    SPEC_COLOR: "#d5efe6",
    BODY_ALPHA: 0.55,
    DEFORM: 0.008,
    // flow: slow turns about two axes (rad/s) and the pointer's pull
    SPIN: [0.035, 0.055],
    TILT: 0.3,
    FLOAT: 0.035, // radii
    FLOAT_RATE: 0.55,
    PARALLAX: 0.03, // radii the sphere leans towards the pointer
  },
};

export const FLUID_SPHERE_CONFIG = {
  // world units from the canvas centre to its edge (sphere radius 1): room
  // for the float and the pointer lean (keep in step with chat-panel.css)
  VIEW_HALF: 1.12,
  SEGMENTS: [96, 64],
  MAX_PIXEL_RATIO: 1.5,
  SPEED: 1,
  SPEED_REDUCED: 0.3,
  POINTER_EASE: 2.5, // 1/s: how quickly the lean follows the pointer
};

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * @param {HTMLElement} host  a square box; the canvas fills it
 * @param {{ preset?: keyof FLUID_SPHERE_PRESETS, reducedMotion?: boolean }} options
 * Returns { warm(), setRunning(on), setReveal(shape), setPointer(x, y),
 * dispose() } or null when
 * WebGL is unavailable. It starts stopped. warm() compiles the shader (in the
 * background where the browser can) and draws once, so that the first
 * visible frame never stalls; it resolves when that is done. setReveal shows
 * only the part inside the opening layer's soft disc (null: all of it).
 * setPointer takes the pointer in -1..1 across the viewport (y up).
 */
export function createFluidSphere(host, { preset = "MAIN", reducedMotion = false } = {}) {
  const cfg = FLUID_SPHERE_CONFIG;
  const P = FLUID_SPHERE_PRESETS[preset];

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: true });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = "chat-panel__sphere-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);

  const h = cfg.VIEW_HALF;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 10);
  camera.position.z = 5;

  const uniforms = {
    uTime: { value: 0 },
    uSeed: { value: P.SEED },
    uSpin: { value: new THREE.Matrix3() },
    uPx: { value: 0.005 },
    uScale: { value: P.SCALE },
    uWarp: { value: P.WARP },
    uCrest: { value: P.CREST },
    uFill: { value: P.FILL },
    uBack: { value: P.BACK },
    uGain: { value: P.GAIN },
    uLines: { value: P.LINES },
    uGlass: { value: P.GLASS },
    uSpec: { value: P.SPEC },
    uBodyAlpha: { value: P.BODY_ALPHA },
    uDeform: { value: reducedMotion ? 0 : P.DEFORM },
    uRamp: { value: RAMP.map(rgb) },
    uBody: { value: rgb(BODY) },
    uRim: { value: rgb(RIM) },
    uSpecColor: { value: rgb(P.SPEC_COLOR) },
    uReveal: { value: new THREE.Vector4(0, 0, REVEAL_ALL, 1) },
  };
  const geometry = new THREE.SphereGeometry(1, cfg.SEGMENTS[0], cfg.SEGMENTS[1]);
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: fluidSphereVertexShader,
    fragmentShader: fluidSphereFragmentShader,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
  const sphere = new THREE.Mesh(geometry, material);
  scene.add(sphere);

  let width = 0;
  const resize = () => {
    const w = Math.round(host.clientWidth);
    if (!w || w === width) return;
    width = w;
    const ratio = Math.min(window.devicePixelRatio || 1, cfg.MAX_PIXEL_RATIO);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, w, false);
    uniforms.uPx.value = (h * 2) / (w * ratio);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  // the pointer, as given and as eased
  const target = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };
  const euler = new THREE.Euler();
  const spin = new THREE.Matrix4();

  const speed = reducedMotion ? cfg.SPEED_REDUCED : cfg.SPEED;
  let last = 0;
  let t = 0;
  const frame = (now) => {
    const dt = Math.min((now - (last || now)) / 1000, 0.1);
    last = now;
    t += dt * speed;
    uniforms.uTime.value = t;

    const k = reducedMotion ? 0 : 1 - Math.exp(-dt * cfg.POINTER_EASE);
    lean.x += (target.x - lean.x) * k;
    lean.y += (target.y - lean.y) * k;

    // the flow turns slowly and tilts a little towards the pointer
    euler.set(t * P.SPIN[0] - lean.y * P.TILT, t * P.SPIN[1] + lean.x * P.TILT, 0);
    uniforms.uSpin.value.setFromMatrix4(spin.makeRotationFromEuler(euler));

    if (!reducedMotion) {
      // two incommensurate sines: a float that never visibly repeats
      const f = P.FLOAT_RATE;
      sphere.position.y = P.FLOAT * (Math.sin(t * f + P.SEED) * 0.75 + Math.sin(t * f * 0.43 + 1.3) * 0.25);
      sphere.position.x = lean.x * P.PARALLAX;
      sphere.position.y += lean.y * P.PARALLAX;
    }
    renderer.render(scene, camera);
  };

  let lost = false;
  let running = false;
  let disposed = false;
  let warming = null;
  const play = () => {
    if (lost || !running) return;
    last = 0;
    renderer.setAnimationLoop(frame);
  };
  const onLost = (e) => {
    e.preventDefault();
    lost = true;
    renderer.setAnimationLoop(null);
  };
  const onRestored = () => {
    lost = false;
    play();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  return {
    warm() {
      warming ??= renderer.compileAsync(scene, camera).then(() => {
        if (disposed || running) return;
        resize();
        frame(performance.now());
      });
      return warming;
    },
    setRunning(on) {
      if (on === running) return;
      running = on;
      if (on) play();
      else renderer.setAnimationLoop(null);
    },
    setReveal(shape) {
      const reveal = uniforms.uReveal.value;
      if (!shape) {
        reveal.set(0, 0, REVEAL_ALL, 1);
        return;
      }
      const box = canvas.getBoundingClientRect();
      if (!box.width) return;
      const px = canvas.width / box.width; // CSS px -> device px, y up
      reveal.set((shape.x - box.left) * px, (box.bottom - shape.y) * px, shape.radius * px, 1 / (shape.feather * px));
    },
    setPointer(x, y) {
      target.x = x;
      target.y = y;
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
