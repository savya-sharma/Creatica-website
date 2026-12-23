import * as THREE from "three";
import gsap from "gsap";
import { vertexShader, fragmentShader } from "./shader";
import { renderPixelRatio } from "@/lib/renderQuality";
import { gpuSettledNow, gpuSettling } from "./gpuSettled";

// The entry loader's shader: one full-screen canvas inside the overlay, under the
// button. At rest its slow atmosphere, then from gather() on the surface folding
// at its centre. setOpen() is the opening onto the page, which the loader drives
// together with the hero behind it. dispose() stops it all.
//
// Drawn in a worker (revealWorker.js) where the browser can draw WebGL in one:
// its context, compile and frames then never wait on the main thread, nor make
// it wait - the page under the loader is at its busiest while it shows, and the
// GPU with it. Elsewhere (or if the worker cannot draw) it falls back to
// MainThreadReveal below, which draws the same on the GSAP ticker.
//
// The flow clock only advances by real frame time, capped, so a hidden tab or a
// stall never makes the pattern jump. A lost WebGL context (iOS under memory
// pressure) just stops drawing: IntroLoader then fades the overlay instead.
export class IntroReveal {
  constructor(container, config) {
    this.container = container;
    this.config = config;
    this.values = { uGather: 0, uOpen: 0 };
    this.disposed = false;
    this.inner = null; // the main-thread fallback, once in use
    this.failed = false; // no WebGL at all
    this.ready = new Promise((resolve) => (this.resolveReady = resolve));

    const canvas = document.createElement("canvas");
    let offscreen = null;
    if (typeof Worker === "function" && typeof canvas.transferControlToOffscreen === "function") {
      canvas.className = "intro-canvas";
      container.appendChild(canvas);
      try {
        offscreen = canvas.transferControlToOffscreen();
        this.worker = new Worker(new URL("./revealWorker.js", import.meta.url), { type: "module" });
      } catch {
        this.worker = null;
      }
    }
    this.canvas = canvas;
    if (!this.worker) {
      this.fallBack();
      return;
    }

    // the page's own contexts wait for this one (gpuSettled.js)
    gpuSettling();
    this.worker.onmessage = ({ data }) => {
      if (this.disposed) return;
      if (data.type === "context") gpuSettledNow();
      else if (data.type === "ready") this.resolveReady();
      else if (data.type === "fail") this.fallBack();
      else if (data.type === "lost") {
        this.lostHere = true;
        this.onContextLost?.();
      }
    };
    this.worker.onerror = () => this.fallBack();

    const color = (hex) => new THREE.Color(hex).convertLinearToSRGB().toArray();
    this.worker.postMessage(
      {
        type: "init",
        canvas: offscreen,
        flowSpeed: config.flowSpeed,
        size: this.size(),
        uniforms: {
          ...this.values,
          uCenter: [0, 0],
          uFill: 0,
          uAtmos: 1,
          uColor: color(config.color),
          uDeep: color(config.deepColor),
          uMist: color(config.mistColor),
          uLight: color(config.lightColor),
          uHot: color(config.hotColor),
          uRoughness: config.roughness,
          uFolds: config.folds,
          uBorder: config.borderWidth,
          uGlow: config.borderGlow,
        },
      },
      [offscreen],
    );
    // resize events (address bar, rotation): the worker applies the last one
    // on its next frame
    this.onResize = () => this.worker?.postMessage({ type: "size", size: this.size() });
    window.addEventListener("resize", this.onResize);
  }

  size() {
    return { width: window.innerWidth, height: window.innerHeight, ratio: renderPixelRatio() };
  }

  get lost() {
    return this.failed || this.lostHere || Boolean(this.inner?.lost);
  }

  send(values) {
    Object.assign(this.values, values);
    if (this.inner) {
      if ("uOpen" in values) this.inner.setOpen(values.uOpen);
      if ("uGather" in values) this.inner.uniforms.uGather.value = values.uGather;
    } else this.worker?.postMessage({ type: "set", values });
  }

  // the worker cannot draw here: the same on the main thread, from where it was
  fallBack() {
    if (this.inner || this.failed || this.disposed) return;
    this.stopWorker();
    this.canvas.remove();
    try {
      this.inner = new MainThreadReveal(this.container, this.config);
      this.inner.onContextLost = () => this.onContextLost?.();
      this.send({ ...this.values });
      this.inner.ready.then(this.resolveReady);
    } catch {
      // no WebGL: the overlay fades instead
      this.failed = true;
      this.onContextLost?.();
      this.resolveReady();
    }
  }

  stopWorker() {
    if (!this.worker) return;
    gpuSettledNow(); // (nothing is to wait for it any more)
    window.removeEventListener("resize", this.onResize);
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate(); // (its context goes with it)
    this.worker = null;
  }

  /** the surface starts to fold at its centre; a tween */
  gather(duration) {
    const state = { value: this.values.uGather };
    return gsap.to(state, {
      value: 1,
      duration,
      ease: "sine.in",
      onUpdate: () => this.send({ uGather: state.value }),
    });
  }

  /** 0 closed .. 1 open past the corners */
  setOpen(value) {
    this.send({ uOpen: value });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopWorker();
    this.canvas.remove();
    this.inner?.dispose();
  }
}

// The same shader drawn by three.js on the main thread, on the GSAP ticker (the
// one loop the site already runs).
class MainThreadReveal {
  constructor(container, config) {
    this.config = config;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "intro-canvas";
    container.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, premultipliedAlpha: true, antialias: false });
    this.renderer.setPixelRatio(renderPixelRatio());
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    const color = (hex) => new THREE.Color(hex).convertLinearToSRGB();
    this.uniforms = {
      uSize: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uGather: { value: 0 },
      uOpen: { value: 0 },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uFill: { value: 0 },
      uColor: { value: color(config.color) },
      uDeep: { value: color(config.deepColor) },
      uMist: { value: color(config.mistColor) },
      uAtmos: { value: 1 },
      uLight: { value: color(config.lightColor) },
      uHot: { value: color(config.hotColor) },
      uRoughness: { value: config.roughness },
      uFolds: { value: config.folds },
      uBorder: { value: config.borderWidth },
      uGlow: { value: config.borderGlow },
    };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthTest: false }),
    );
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);

    // resize events (address bar, rotation) are applied once, on the next frame
    this.needsResize = true;
    this.onResize = () => (this.needsResize = true);
    window.addEventListener("resize", this.onResize);
    this.resize();
    this.lost = false;
    this.onLost = (event) => {
      event.preventDefault();
      this.lost = true;
      this.onContextLost?.();
    };
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    // fully procedural: nothing to load, only the shader to compile - off the
    // main thread where the browser can (KHR_parallel_shader_compile), so the
    // page keeps answering; until then the overlay's own colour shows, as it
    // did while a blocking compile ran
    this.compiled = false;
    this.ready = this.renderer
      .compileAsync(this.scene, this.camera)
      .catch(() => {}) // (the first render compiles it anyway)
      .then(() => {
        this.compiled = true;
      });

    this.clock = 0;
    this.lastTick = 0;
    this.tick = () => this.render();
    gsap.ticker.add(this.tick);
  }

  resize() {
    this.needsResize = false;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = renderPixelRatio();
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(this.uniforms.uSize.value);
  }

  render() {
    if (this.lost || this.disposed || !this.compiled) return;
    const now = performance.now();
    // the flow clock: real frame time, capped
    if (this.lastTick) this.clock += Math.min(now - this.lastTick, 100);
    this.lastTick = now;
    if (this.needsResize) this.resize();
    this.uniforms.uTime.value = (this.clock / 1000) * (this.config.flowSpeed / 0.05);
    this.renderer.render(this.scene, this.camera);
  }

  /** 0 closed .. 1 open past the corners */
  setOpen(value) {
    this.uniforms.uOpen.value = value;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    gsap.ticker.remove(this.tick);
    window.removeEventListener("resize", this.onResize);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
