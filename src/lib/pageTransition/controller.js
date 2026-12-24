import * as THREE from "three";
import gsap from "gsap";
import { vertexShader, fragmentShader } from "@/lib/introLoader/shader";
import { whenIdle } from "@/lib/whenIdle";
import { compileQuietly } from "@/lib/gpuCompile";
import { renderPixelRatio, FrameWatch } from "@/lib/renderQuality";

// Draws the page transition: one fixed full-screen canvas, hidden (and not
// rendering) while idle.
//
//   cover(from)  the surface spreads from a point until the screen is covered
//   reveal()     it opens from where the cover started, back out past the borders
//   setCovered() jump straight to full cover (browser back/forward; the
//                reveal then opens from the centre)
//   interrupt()  stop the running phase where it is (its promise resolves)
//
// cover() called mid-reveal closes the opening back up from where it is
// instead of jumping, so rapid navigation never flickers.
//
// onProgress(value) hears how far the running phase has come, every frame: 0..1
// covered, or while `revealing` 0..1 open.
//
// The surface is flat once it covers, so the wait for the new page is still and
// the reveal starts from the same picture. Resolution is adaptive
// (lib/renderQuality.js) and only ever changes between transitions. A lost
// WebGL context (iOS memory pressure) degrades to plain navigation: every
// phase completes at once, with nothing drawn, until the context returns.
export class SurfaceTransition {
  constructor(config) {
    this.config = config;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "page-transition";
    this.canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, premultipliedAlpha: true, antialias: false });
    // soft organic shapes need no high-DPI detail (renderQuality caps it)
    this.ratio = renderPixelRatio();
    this.renderer.setPixelRatio(this.ratio);
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();

    const color = (hex) => new THREE.Color(hex).convertLinearToSRGB();
    this.uniforms = {
      uSize: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uGather: { value: 1 },
      uOpen: { value: 0 },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uFill: { value: 1 }, // 1 covering, 0 opening
      uColor: { value: color(config.color) },
      // the loader's atmosphere, fading from the surface colour at its heart
      // to deepColor at the edges, mistColor drifting through it (black, the
      // default, for neither) - uAtmos 0 would draw the flat surface instead
      uDeep: { value: color(config.deepColor || "#000000") },
      uMist: { value: color(config.mistColor || "#000000") },
      uDeepStart: { value: config.deepStart || 0 },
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

    this.tween = null;
    this.resolveTween = null;
    this.clock = 0;
    this.lastFrame = 0;
    this.watch = new FrameWatch();
    this.lost = false;
    this.onLost = (event) => {
      event.preventDefault(); // allows the browser to restore it
      this.lost = true;
      this.interrupt();
      this.show(false);
    };
    this.onRestored = () => {
      this.lost = false;
    };
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
    // resize events arrive many times a frame while dragging: one resize
    // (and at most one render) per frame
    this.resizeFrame = 0;
    this.onResize = () => {
      if (!this.resizeFrame) this.resizeFrame = requestAnimationFrame(() => this.resize());
    };
    window.addEventListener("resize", this.onResize);
    this.resize();
    this.show(false);
    // compile the shader while the browser is idle, so the first transition
    // doesn't stall on its first frame (off the main thread where the browser
    // can: a blocking compile would itself be a long task)
    this.cancelWarm = whenIdle(() => {
      if (!this.disposed) compileQuietly(this.renderer, this.scene, this.camera).catch(() => {});
    });
  }

  resize() {
    this.resizeFrame = 0;
    const w = window.innerWidth;
    const h = window.innerHeight;
    // a new resolution only between transitions, never mid-way
    if (!this.visible) this.ratio = renderPixelRatio();
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(this.uniforms.uSize.value);
    // a running tween renders on its own next frame
    if (this.visible && !this.tween) this.render();
  }

  // where the surface spreads from: a point in the window, or its middle.
  // Remembered, so the reveal opens from the same place.
  setCenter(from) {
    this.origin = from || null;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const unit = Math.min(w, h);
    if (from) this.uniforms.uCenter.value.set((from.x * 2 - w) / unit, (h - from.y * 2) / unit);
    else this.uniforms.uCenter.value.set(0, 0);
  }

  // the cover's colours - an active festival's theme or the defaults
  // (PageTransition.jsx re-applies them whenever the festival changes)
  setColors({ color, deepColor, deepStart, mistColor, lightColor, hotColor }) {
    const u = this.uniforms;
    const srgb = (hex) => new THREE.Color(hex).convertLinearToSRGB();
    u.uColor.value.copy(srgb(color));
    u.uDeep.value.copy(srgb(deepColor || "#000000"));
    u.uMist.value.copy(srgb(mistColor || "#000000"));
    u.uDeepStart.value = deepStart || 0;
    u.uLight.value.copy(srgb(lightColor));
    u.uHot.value.copy(srgb(hotColor));
    if (this.visible && !this.tween) this.render();
  }

  show(visible) {
    this.visible = visible;
    this.canvas.style.display = visible ? "block" : "none";
  }

  // while covering the page blocks clicks; during a reveal it lets them
  // through, so a new navigation can start straight away
  setBlocking(blocking) {
    this.canvas.style.pointerEvents = blocking ? "auto" : "none";
  }

  render() {
    if (this.lost) return;
    const now = performance.now();
    if (this.lastFrame) {
      const dt = now - this.lastFrame;
      this.clock += Math.min(dt, 100);
      // a device that can't keep up renders lower from the next transition
      if (this.watch.sample(now)) this.needsRatio = true;
    }
    this.lastFrame = now;
    const u = this.uniforms;
    u.uTime.value = this.clock / 1000;
    // opening: flat at first, folding as it gives way
    u.uGather.value = u.uFill.value === 1 ? 1 : Math.min(1, u.uOpen.value * 10);
    this.renderer.render(this.scene, this.camera);
  }

  // tweens uOpen, rendering each frame; resolves when done or interrupted.
  // The tween is advanced by frame time capped at ~1/30s, not by the wall
  // clock: when the incoming page blocks the main thread (building its WebGL
  // scenes), the animation slows for that moment instead of jumping - a
  // reveal never completes inside a single stalled frame.
  animate(to, duration, ease) {
    this.interrupt();
    // the clock resumes from here, not from the end of the last phase
    this.lastFrame = 0;
    this.watch.reset();
    if (this.lost) {
      this.uniforms.uOpen.value = to;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.resolveTween = resolve;
      const finish = () => {
        gsap.ticker.remove(this.step);
        this.step = null;
        this.tween = null;
        this.resolveTween = null;
        resolve();
      };
      this.tween = gsap.to(this.uniforms.uOpen, {
        value: to,
        duration,
        ease,
        paused: true,
        onUpdate: () => {
          this.onProgress?.(this.uniforms.uOpen.value);
          this.render();
        },
        onComplete: finish,
      });
      let elapsed = 0;
      this.step = (time, deltaMs) => {
        elapsed += Math.min(deltaMs, 34) / 1000;
        // not capped at `duration`: GSAP rounds its own, and a hair short of that
        // the tween would never complete
        this.tween?.time(elapsed);
      };
      gsap.ticker.add(this.step);
    });
  }

  interrupt() {
    if (!this.tween) return;
    if (this.step) gsap.ticker.remove(this.step);
    this.step = null;
    this.tween.kill();
    this.tween = null;
    const resolve = this.resolveTween;
    this.resolveTween = null;
    resolve?.();
  }

  get revealing() {
    return this.visible && this.uniforms.uFill.value === 0;
  }

  get covered() {
    const u = this.uniforms;
    return (this.visible || this.lost) && u.uFill.value === 1 && u.uOpen.value >= 1;
  }

  // (duration: seconds, the config's coverDuration unless given)
  async cover(from, coverDuration = this.config.coverDuration) {
    const u = this.uniforms;
    const { coverEase } = this.config;
    if (!this.visible && this.needsRatio) {
      this.needsRatio = false;
      this.resize(); // picks up the lower resolution while nothing is shown
    }
    this.show(!this.lost);
    this.setBlocking(true);
    if (this.covered) return;
    if (u.uFill.value === 0 && u.uOpen.value > 0) {
      // mid-reveal: close the opening back up from where it is
      const left = u.uOpen.value;
      await this.animate(0, coverDuration * left, "power2.inOut");
      if (u.uOpen.value > 0) return; // interrupted
      u.uFill.value = 1;
      u.uOpen.value = 1;
      this.render();
      return;
    }
    if (u.uFill.value === 0 || u.uOpen.value === 0) {
      u.uFill.value = 1;
      u.uOpen.value = 0;
      this.setCenter(from);
    }
    await this.animate(1, coverDuration * (1 - u.uOpen.value), coverEase);
  }

  setCovered() {
    this.interrupt();
    const u = this.uniforms;
    this.setCenter(null);
    u.uFill.value = 1;
    u.uOpen.value = 1;
    this.show(!this.lost);
    this.setBlocking(true);
    this.render();
  }

  async reveal(revealDuration = this.config.revealDuration) {
    const u = this.uniforms;
    const { revealEase } = this.config;
    this.setBlocking(false);
    u.uFill.value = 0;
    u.uOpen.value = 0;
    // opens where the cover began (the link or menu item clicked), not the middle
    this.setCenter(this.origin);
    await this.animate(1, revealDuration, revealEase);
    if (u.uFill.value === 0 && u.uOpen.value >= 1) {
      this.show(false);
      u.uFill.value = 1;
      u.uOpen.value = 0;
    }
  }

  dispose() {
    this.disposed = true;
    this.interrupt();
    this.cancelWarm();
    cancelAnimationFrame(this.resizeFrame);
    window.removeEventListener("resize", this.onResize);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
