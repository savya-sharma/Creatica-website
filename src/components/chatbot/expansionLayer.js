import * as THREE from "three";
import gsap from "gsap";
import { renderPixelRatio } from "@/lib/renderQuality";
import { expansionVertexShader, expansionFragmentShader } from "./shaders/expansion";

// The chat layer's environment: a dark, softly lit space that opens out of
// the chatbot orb when it is clicked and stays behind the chat panel while
// it is open. Framework-free: ChatbotOrb.jsx creates it once, in idle time,
// and warm()s it (context, shaders, first draw), so a click only has to
// play it: open(), later close(), as often as needed; dispose() at the end.
//
// A GSAP timeline shapes the expansion (progress 0 -> 1, or back to 0 on
// close); the render loop (Three's setAnimationLoop) steps it and shades it
// in the same frame, by at most MAX_STEP, so a stalled frame pauses the
// expansion for a moment instead of skipping part of it. The loop runs only
// while the layer is up, since the atmosphere drifts as long as it is open.
// The whole layer is soft gradients, so it renders at a reduced resolution
// and the browser scales it up.

export const EXPANSION_CONFIG = {
  // the atmosphere: dark, in the site's deep teal ink (#072f33) and
  // slate, with a sage-tinted mist and the light behind the sphere (both
  // added on top) - darker than the page, so the sphere stays the focus
  COLORS: {
    topLeft: "#0a2428",
    topRight: "#0f2227",
    bottomLeft: "#06282d",
    bottomRight: "#0b1d21",
    mist: "#1a3532",
    glow: "#123a38",
  },
  // share of the screen's (capped) pixel ratio to shade at
  RESOLUTION: 0.6,
  DURATION: 1.6, // s
  EASE: "sine.inOut", // moves from the first frame, settles softly
  // radius at progress 0, as a share of the orb's on-screen radius: the
  // mist starts inside the orb and grows out of it
  START_RADIUS: 0.6,
  // the fade's width as a share of the radius, plus a floor (CSS px) so the
  // very first frames are already soft
  FEATHER: 0.42,
  FEATHER_MIN: 28,
  WOBBLE: 0.05, // edge breathing, as a share of the radius
  // closing: the same mist drawn back into the orb, a little quicker
  CLOSE_DURATION: 1.25, // s
  CLOSE_EASE: "sine.inOut",
  REDUCED_FADE: 0.45, // s: reduced motion fades the cover in / out instead
  SPEED_REDUCED: 0.3, // reduced motion: the atmosphere drifts slower still
  POINTER_EASE: 1.5, // 1/s
  FOCUS_EASE: 1.2, // 1/s: how gently the light behind the sphere comes up
  MAX_STEP: 0.05, // s: the most one frame may advance the expansion
};

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * @param {() => {x: number, y: number, r: number}} getOrigin  the orb's
 *   centre and radius in CSS px (viewport coordinates), read live so a
 *   resize mid-expansion stays anchored to the orb
 * @param {{
 *   getFocus?: () => ({x: number, y: number, r: number} | null),
 *   onReveal?: (shape: {x: number, y: number, radius: number, feather: number} | null, opacity: number) => void,
 * }} options
 *   getFocus: the main sphere's centre and radius (CSS px), or null while
 *   there is none; the light behind it follows it
 *   onReveal: called every frame with the layer's current disc (CSS px:
 *   centre, outer radius, feather) - or null once it covers the screen -
 *   and the layer's opacity, so content on the layer can be revealed with it
 * Returns null when WebGL is unavailable.
 */
export function createExpansionLayer(getOrigin, { getFocus = () => null, onReveal = () => {} } = {}) {
  const cfg = EXPANSION_CONFIG;
  const C = cfg.COLORS;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, premultipliedAlpha: true });
  } catch {
    return null;
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = "chatbot-expansion";
  canvas.setAttribute("aria-hidden", "true");
  // hidden until opened (hidden, it takes no pointer events either)
  canvas.style.visibility = "hidden";
  canvas.style.opacity = "0";

  const uniforms = {
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCenter: { value: new THREE.Vector2() },
    uRadius: { value: 0 },
    uFeather: { value: 1 },
    uWobble: { value: 0 },
    uTime: { value: 0 },
    uPointer: { value: new THREE.Vector2() },
    uFocus: { value: new THREE.Vector4() },
    uTopLeft: { value: rgb(C.topLeft) },
    uTopRight: { value: rgb(C.topRight) },
    uBottomLeft: { value: rgb(C.bottomLeft) },
    uBottomRight: { value: rgb(C.bottomRight) },
    uMist: { value: rgb(C.mist) },
    uGlow: { value: rgb(C.glow) },
  };
  // one triangle that covers the whole clip space
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: expansionVertexShader,
    fragmentShader: expansionFragmentShader,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();

  let ratio = 1;
  let sized = "";
  const resize = () => {
    ratio = Math.min(renderPixelRatio(), 1) * cfg.RESOLUTION;
    // unchanged since last time: keep the drawing buffer
    const size = `${window.innerWidth}x${window.innerHeight}@${ratio}`;
    if (size === sized) return;
    sized = size;
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    uniforms.uResolution.value.set(window.innerWidth * ratio, window.innerHeight * ratio);
  };

  // progress -> shape uniforms, all in device px
  let progress = 0;
  let covered = false;
  const applyShape = () => {
    const { x, y, r } = getOrigin();
    const w = window.innerWidth;
    const h = window.innerHeight;
    uniforms.uCenter.value.set(x * ratio, (h - y) * ratio);
    const style = canvas.style.opacity;
    const opacity = style === "" ? 1 : parseFloat(style);
    if (covered) {
      onReveal(null, opacity);
      // past every corner by a wide margin: alpha is 1 everywhere
      uniforms.uRadius.value = 1e6;
      uniforms.uFeather.value = 1;
      uniforms.uWobble.value = 0;
      return;
    }
    // the furthest corner from the orb (the orb sits bottom-right, so in
    // practice the top-left, but measured rather than assumed)
    const far = Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
    // end radius: even where the edge breathes inward the furthest corner
    // is inside the solid part - R - F - W >= far, with F = FEATHER*R +
    // FEATHER_MIN and W = WOBBLE*R
    const end = (far + cfg.FEATHER_MIN) / (1 - cfg.FEATHER - cfg.WOBBLE) + 2;
    const start = r * cfg.START_RADIUS;
    const radius = start + (end - start) * progress;
    // content on the layer is revealed by the disc's solid part, so it
    // never shows beyond the mist (the edge's breathing included)
    const feather = radius * cfg.FEATHER + cfg.FEATHER_MIN;
    onReveal({ x, y, radius: radius - radius * cfg.WOBBLE, feather }, opacity);
    uniforms.uRadius.value = radius * ratio;
    uniforms.uFeather.value = (radius * cfg.FEATHER + cfg.FEATHER_MIN) * ratio;
    uniforms.uWobble.value = radius * cfg.WOBBLE * ratio;
  };

  // the pointer, as given and as eased; the light behind the sphere
  const pointer = { x: 0, y: 0 };
  const eased = { x: 0, y: 0 };
  let focusStrength = 0;
  const onPointerMove = (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = 1 - (e.clientY / window.innerHeight) * 2;
  };

  let tween = null;
  let shown = false;
  let warming = null;
  let disposed = false;
  let reduced = false;
  let time = 0;
  let last = 0;
  const step = (dt) => {
    time += dt * (reduced ? cfg.SPEED_REDUCED : 1);
    uniforms.uTime.value = time;
    const kp = reduced ? 0 : 1 - Math.exp(-dt * cfg.POINTER_EASE);
    eased.x += (pointer.x - eased.x) * kp;
    eased.y += (pointer.y - eased.y) * kp;
    uniforms.uPointer.value.set(eased.x, eased.y);

    const focus = getFocus();
    const kf = 1 - Math.exp(-dt * cfg.FOCUS_EASE);
    focusStrength += ((focus ? 1 : 0) - focusStrength) * kf;
    if (focus) {
      const h = window.innerHeight;
      uniforms.uFocus.value.set(focus.x * ratio, (h - focus.y) * ratio, focus.r * ratio, focusStrength);
    } else {
      uniforms.uFocus.value.w = focusStrength;
    }
  };

  const render = () => {
    applyShape();
    renderer.render(scene, camera);
  };

  const frame = (now) => {
    const dt = Math.min((now - (last || now)) / 1000, 0.1);
    last = now;
    step(dt);
    if (tween?.paused()) tween.time(tween.time() + Math.min(dt, cfg.MAX_STEP));
    render();
  };

  let lost = false;
  let looping = false;
  const startLoop = () => {
    if (looping || lost) return;
    looping = true;
    last = 0;
    renderer.setAnimationLoop(frame);
  };
  const stopLoop = () => {
    looping = false;
    renderer.setAnimationLoop(null);
  };
  const onLost = (e) => {
    e.preventDefault();
    lost = true;
    stopLoop();
    // nothing steps the expansion now: let it finish on GSAP's own clock
    tween?.play();
  };
  const onRestored = () => {
    lost = false;
    if (shown) startLoop();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  const onResize = () => {
    resize();
    render();
  };

  // up on screen, or put away (kept ready, drawing nothing)
  const show = () => {
    if (shown) return;
    shown = true;
    if (!canvas.isConnected) document.body.appendChild(canvas);
    resize();
    canvas.style.visibility = "visible";
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    startLoop();
  };
  const hide = () => {
    if (!shown) return;
    shown = false;
    stopLoop();
    canvas.style.visibility = "hidden";
    canvas.style.opacity = "0";
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointerMove);
    progress = 0;
    covered = false;
    focusStrength = 0; // the light comes up afresh next time
  };

  // one timeline per direction: the radius on the shared progress, plus a
  // short opacity ramp at the orb end - at progress 0 the mist is a soft
  // glow on the orb, so it fades in there and fades out there, never pops.
  // The timeline is paused: the render loop steps it (frame, above).
  const play = (to, { duration, ease }) => new Promise((resolve) => {
    tween?.kill();
    covered = false;
    const state = { p: progress };
    const fade = Math.min(0.3, duration * 0.25);
    tween = gsap.timeline({ paused: true, onComplete: resolve });
    tween.to(
      state,
      {
        p: to,
        duration,
        ease,
        onUpdate: () => {
          progress = state.p;
        },
        onComplete: () => {
          progress = to;
          covered = to === 1;
        },
      },
      0,
    );
    if (to === 1) tween.fromTo(canvas, { opacity: 0 }, { opacity: 1, duration: fade, ease: "power1.out" }, 0);
    else tween.to(canvas, { opacity: 0, duration: fade, ease: "power1.in" }, duration - fade);
    render(); // the first frame goes up at once, not a tick later
    if (lost) tween.play();
  });

  return {
    canvas,
    /**
     * Everything the first open would otherwise stall on: compiles the
     * shader (in the background where the browser can) and draws once, out
     * of sight. Resolves when open() can start without a hitch.
     */
    warm() {
      warming ??= renderer.compileAsync(scene, camera).then(() => {
        if (disposed || shown) return;
        resize();
        renderer.render(scene, camera);
      });
      return warming;
    },
    /**
     * Plays the expansion; resolves once the screen is fully covered.
     * Reduced motion: no sweep across the screen, the cover fades in.
     */
    open({ reducedMotion = false } = {}) {
      reduced = reducedMotion;
      show();
      if (reducedMotion) {
        tween?.kill();
        progress = 1;
        covered = true;
        render();
        tween = gsap.fromTo(canvas, { opacity: 0 }, { opacity: 1, duration: cfg.REDUCED_FADE, ease: "power1.out" });
        return tween.then();
      }
      return play(1, { duration: cfg.DURATION, ease: cfg.EASE });
    },
    /**
     * The expansion in reverse, back into the orb; resolves once the layer
     * has gone (it is then put away, ready for the next open). Reduced
     * motion: the cover fades out.
     */
    close({ reducedMotion = false } = {}) {
      if (reducedMotion) {
        tween?.kill();
        tween = gsap.to(canvas, { opacity: 0, duration: cfg.REDUCED_FADE, ease: "power1.in" });
        return tween.then(hide);
      }
      return play(0, { duration: cfg.CLOSE_DURATION, ease: cfg.CLOSE_EASE }).then(hide);
    },
    dispose() {
      disposed = true;
      tween?.kill();
      hide();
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
