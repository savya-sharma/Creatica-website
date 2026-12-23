import * as THREE from "three";
import gsap from "gsap";
import { vertexShader, fragmentShader } from "./shader";
import { renderPixelRatio } from "@/lib/renderQuality";

// The entry loader's shader: one full-screen canvas inside the overlay, under the
// button. Drawn on the GSAP ticker (the one loop the site already runs): at rest
// its slow atmosphere, then from gather() on the surface folding at its centre. setOpen() is the opening
// onto the page, which the loader drives together with the hero behind it.
// dispose() stops it all.
//
// The flow clock only advances by real frame time, capped, so a hidden tab or a
// stall never makes the pattern jump. A lost WebGL context (iOS under memory
// pressure) just stops drawing: IntroLoader then fades the overlay instead.
export class IntroReveal {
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
    this.renderer.compile(this.scene, this.camera);
    this.ready = Promise.resolve(); // fully procedural: nothing to load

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
    if (this.lost || this.disposed) return;
    const now = performance.now();
    // the flow clock: real frame time, capped
    if (this.lastTick) this.clock += Math.min(now - this.lastTick, 100);
    this.lastTick = now;
    if (this.needsResize) this.resize();
    this.uniforms.uTime.value = (this.clock / 1000) * (this.config.flowSpeed / 0.05);
    this.renderer.render(this.scene, this.camera);
  }

  /** the surface starts to fold at its centre; a tween */
  gather(duration) {
    return gsap.to(this.uniforms.uGather, { value: 1, duration, ease: "sine.in" });
  }

  /** 0 closed .. 1 open past the corners */
  setOpen(value) {
    this.uniforms.uOpen.value = value;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    gsap.ticker.remove(this.tick);
    gsap.killTweensOf(this.uniforms.uGather);
    window.removeEventListener("resize", this.onResize);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
