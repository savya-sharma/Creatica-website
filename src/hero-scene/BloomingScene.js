// The Blooming Dimension: owns the renderer, builds the world, and draws it
// from the state the hero's master timeline writes (camera parameter u,
// approach, glow). Framework-free; Hero.jsx creates and disposes it.

import * as THREE from "three";
import gsap from "gsap";
import { cappedPixelRatio } from "@/lib/renderQuality";
import { frameNow } from "@/lib/frameClock";
import { introOpening } from "@/lib/preloader";
import { createFormFollower } from "./formations.js";
import { FORM_PACE, KEY_DIRECTION, PALETTE, SCENE_LAYERS, SUN_DIRECTION } from "./config.js";
import { NEAR_SIZE, VORTEX_CENTER, createHeightGrid, heightAt, rockLayout } from "./field.js";
import { createCameraRig } from "./cameraRig.js";
import { createDepthTexture, createSky, createTerrain, skyUniforms } from "./landscape.js";
import { bakeGroundLight, createNoiseTexture } from "./lightBake.js";
import { createMist } from "./mist.js";
import { createVegetation } from "./vegetation.js";
import { bushCasters, bushLayout } from "./bushes.js";
import { createRocks } from "./rocks.js";
import { createWater } from "./water.js";
import { createParticles } from "./particles.js";
import { createPost } from "./post.js";
import { ResolutionGovernor } from "./resolutionGovernor.js";
import { createQualityLog } from "./diagnostics.js";

const MIN_CLEARANCE = 1.05; // metres the camera keeps above the ground
const LANDSCAPE_FOV = 42; // vertical, degrees
const PORTRAIT_HFOV = 50; // horizontal field portrait screens try to keep
const MAX_FOV = 70;
const APPROACH_FOV_BOOST = 16; // the final rush widens the lens a little
const INTRO_ZOOM = 0.14; // how much larger it stands behind the entry loader, until that has opened
const TEXTURE_WAIT_MS = 5000; // the first frame waits this long at most for the rock maps
const WIND_DIRECTION = [0.87, -0.49];

const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Every material's shared uniforms (the sky's horizon colours included). */
function createSharedUniforms(sky, noiseTexture) {
  const c = (hex) => new THREE.Color(hex);
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(...SUN_DIRECTION).normalize() },
    uKeyDir: { value: new THREE.Vector3(...KEY_DIRECTION).normalize() },
    uKeyColor: { value: c(PALETTE.key) },
    uSunColor: { value: c(PALETTE.sun) },
    uAmbSky: { value: c(PALETTE.ambientSky) },
    uAmbGround: { value: c(PALETTE.ambientGround) },
    uFogDensity: { value: 0.0021 },
    uAerial: { value: c(PALETTE.aerial) },
    uSkyHorizon: sky.uSkyHorizon,
    uSkyMid: sky.uSkyMid,
    uMistColor: { value: c(PALETTE.mist) },
    uMist: { value: 0.008 },
    uWindDir: { value: new THREE.Vector2(...WIND_DIRECTION).normalize() },
    uWind: { value: 1 },
    uGust: { value: 0.5 },
    uLightVar: { value: 1 },
    uCloudShadow: { value: 1 },
    tNoise: { value: noiseTexture },
    tGround: { value: null },
    uGroundRect: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFormation: { value: new THREE.Vector3(VORTEX_CENTER.x, VORTEX_CENTER.y - 1, VORTEX_CENTER.z) },
    uFormationLight: { value: c(PALETTE.bloomLight) },
  };
}

export class BloomingScene {
  /**
   * @param {HTMLElement} container - the element the canvas fills
   * @param {object} quality - a QUALITY tier from config.js
   * @param {{ pointerParallax?: boolean, diagnostics?: boolean, onContextLost?: () => void }} options
   *   diagnostics: log the rendering configuration (diagnostics.js)
   *   onContextLost: the GPU context is gone; the owner replaces the scene
   */
  constructor(container, quality, { pointerParallax = false, diagnostics = false, onContextLost } = {}) {
    this.container = container;
    // a copy: the debug panel may tune it live without touching the tier
    this.quality = { ...quality };
    // live-tunable values (debugPanel.js); the defaults are the art direction
    this.tuning = {
      timeScale: 1,
      glowBase: 0.16,
      glowGain: 1.3,
      formationLight: 1.45,
      parallax: pointerParallax,
      reflection: true,
      adaptive: true,
      // the weather: how gusty the gusty spells get, and whether it changes
      gustiness: 1,
      weather: true,
    };
    // set by the debug panel's free camera (OrbitControls); null = the path
    this.debugControls = null;
    this.state = { u: 0, approach: 0, glow: 0, form: 0 };
    this.form = createFormFollower(FORM_PACE);
    this.running = false;
    this.prepared = false; // nothing is drawn before prepare() has compiled it
    this.disposed = false;
    this.elapsed = 0;
    this.warpedTime = 0;
    this.baseFov = LANDSCAPE_FOV;
    this.portraitDolly = 1;
    this.currentFov = 0;
    // adaptive resolution, this scene's own: every visit opens at the
    // intended resolution, whatever was measured before it
    this.governor = new ResolutionGovernor();
    this.pointer = { x: 0, y: 0, over: false, sx: 0, sy: 0 };
    this._pos = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._center = new THREE.Vector3(VORTEX_CENTER.x, VORTEX_CENTER.y, VORTEX_CENTER.z);

    const renderer = new THREE.WebGLRenderer({
      // the HDR target multisamples itself (post.js); the canvas only ever
      // receives the finished image
      antialias: false,
      powerPreference: "high-performance",
      stencil: false,
    });
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.info.autoReset = false; // a frame is several passes: counted together
    renderer.setClearColor(new THREE.Color(PALETTE.hazeCool));
    renderer.domElement.className = "hero-scene-canvas";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.post = createPost(renderer, quality);
    this._formationColor = new THREE.Color(PALETTE.bloomLight);

    this.onContextLost = onContextLost;
    this._onContextLost = (event) => {
      event.preventDefault();
      this.stop();
      this._report?.("context lost");
      this.onContextLost?.();
    };
    renderer.domElement.addEventListener("webglcontextlost", this._onContextLost);

    if (pointerParallax) {
      this._onPointerMove = (event) => {
        this.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
        this.pointer.over = true;
        this.pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      };
      this._onPointerLeave = () => {
        this.pointer.over = false;
      };
      window.addEventListener("pointermove", this._onPointerMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", this._onPointerLeave);
    }

    // a new device pixel ratio alone (another display) changes no CSS size;
    // not every browser's ResizeObserver can tell (Hero.jsx)
    this._onDprChange = () => {
      this._watchDpr();
      this.resize();
    };
    this._watchDpr();

    this._build();
    this.resize();
    this._tick = this._tick.bind(this);
    if (diagnostics) {
      this._report = createQualityLog(this);
      this._onVisibility = () => this._report(`tab ${document.visibilityState}`);
      document.addEventListener("visibilitychange", this._onVisibility);
      this._report("created");
    }
  }

  /**
   * A scene kept from an earlier visit, taken up by a new one: its canvas into
   * the new container, its context loss reported to the new owner. It is
   * already prepared; it draws again once started.
   */
  adopt(container, { onContextLost } = {}) {
    this.container = container;
    container.appendChild(this.renderer.domElement);
    this.onContextLost = onContextLost;
    this._sizeKey = null; // measured afresh in the new container
    this.resize();
    this.form.jump(this.state.form);
    this.renderFrame(0);
  }

  /** Set aside between visits: stopped, its canvas out of the page, nothing drawn. */
  park() {
    this.stop();
    this.onContextLost = null;
    this.renderer.domElement.remove();
  }

  get contextLost() {
    return this.renderer.getContext().isContextLost();
  }

  _watchDpr() {
    this._dprQuery?.removeEventListener("change", this._onDprChange);
    this._dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    this._dprQuery.addEventListener("change", this._onDprChange);
  }

  _build() {
    const { quality } = this;
    const sky = skyUniforms();
    const noiseTexture = createNoiseTexture(128);
    const shared = createSharedUniforms(sky, noiseTexture);
    this.shared = shared;

    const scene = new THREE.Scene();
    this.scene = scene;
    const camera = new THREE.PerspectiveCamera(LANDSCAPE_FOV, 1, 0.15, 1400);
    for (const layer of Object.values(SCENE_LAYERS)) camera.layers.enable(layer);
    this.camera = camera;
    this.rig = createCameraRig();

    // logical groups, so nothing ever has to search the scene graph
    this.groups = {
      environment: new THREE.Group(),
      vegetation: null,
      rocks: null,
      particles: new THREE.Group(),
    };
    this.groups.environment.name = "environment";
    this.groups.particles.name = "particles";

    // the field sampled once on the near terrain's vertices; everything that
    // sits on the ground reads it
    const grid = createHeightGrid(NEAR_SIZE, quality.terrainSegments);
    const half = NEAR_SIZE / 2;
    const groundAt = (x, z) => (Math.abs(x) < half && Math.abs(z) < half ? grid.height(x, z) : heightAt(x, z));
    const layout = rockLayout();
    const pathPoints = this.rig.samples(180);
    const bushes = bushLayout(quality, grid, layout, pathPoints);
    const bake = bakeGroundLight(grid, [...layout, ...bushCasters(bushes)], quality.groundBake);
    shared.tGround.value = bake.texture;
    shared.uGroundRect.value.copy(bake.rect);

    const terrain = createTerrain(quality, shared, grid);
    const skyMesh = createSky(quality, shared, sky);
    const depthTexture = createDepthTexture(quality.name === "high" ? 320 : 192);
    const water = createWater(quality, shared, sky, depthTexture);
    const mist = createMist(quality, shared);
    const rocks = createRocks(quality, shared, layout, this.renderer, groundAt);
    const anisotropy = Math.min(quality.name === "high" ? 8 : 4, this.renderer.capabilities.getMaxAnisotropy());
    const vegetation = createVegetation(quality, shared, layout, grid, pathPoints, bushes, anisotropy);
    const clock = { value: 0 }; // the formation's
    const particles = createParticles(quality, this.rig.samples(64), shared, clock);

    this.groups.environment.add(skyMesh, terrain.far, terrain.near, water.mesh, mist.group);
    this.groups.vegetation = vegetation.group;
    this.groups.rocks = rocks.group;
    this.groups.particles.add(particles.vortex, particles.halos, particles.glow, particles.ambient, particles.foreground);
    scene.add(this.groups.environment, this.groups.rocks, this.groups.vegetation, this.groups.particles);

    this.terrain = terrain;
    this.water = water;
    this.mist = mist;
    this.groundBake = bake;
    this.vegetation = vegetation;
    this.particles = particles;
    this.depthTexture = depthTexture;
    this.skyMesh = skyMesh;
    this.rocks = rocks;

    // every object by role, cached once (see the brief's collections)
    this.collections = {
      terrain: [terrain.near, terrain.far],
      grass: vegetation.chunks.map((c) => c.grass).filter(Boolean),
      bushes: vegetation.bushes,
      rocks: rocks.meshes,
      water: [water.mesh, vegetation.lilies],
      mist: mist.group.children,
      centralParticles: [particles.vortex, particles.halos, particles.glow],
      ambientParticles: [particles.ambient],
      foregroundParticles: [particles.foreground],
      // a cinematic scene: nothing is clickable, so nothing is raycast
      interactiveObjects: [],
    };

    this._disposables = [
      terrain.near.geometry,
      terrain.far.geometry,
      ...terrain.materials,
      skyMesh.geometry,
      skyMesh.material,
      depthTexture,
      noiseTexture,
      bake.texture,
      mist.geometry,
      ...mist.materials,
      ...vegetation.geometries,
      ...vegetation.materials,
      ...particles.geometries,
      ...particles.materials,
      ...particles.textures,
    ];
  }

  /** Compiles every program off the main thread where supported, then draws once. */
  async prepare() {
    this._applyCamera(0);
    // the rocks' and shrubs' photographed maps: the first frame should show
    // them, but a slow network never holds the hero back for long
    await Promise.race([
      Promise.all([this.rocks.ready, this.vegetation.ready]),
      new Promise((resolve) => setTimeout(resolve, TEXTURE_WAIT_MS)),
    ]);
    if (this.disposed) return;
    try {
      // compiled for the target they are drawn to: that decides whether a
      // program tone maps
      this.renderer.setRenderTarget(this.post.target);
      const materials = this.renderer.compileAsync(this.scene, this.camera);
      this.renderer.setRenderTarget(null);
      await Promise.all([materials, this.post.compile?.(), this.particles.forces.prepare(this.renderer, this.camera)]);
    } catch {
      // compileAsync is an optimisation only; the first render compiles anyway
    }
    if (this.disposed) return;
    this.prepared = true;
    this.form.jump(this.state.form); // (built mid-journey: already that shape)
    this.renderFrame(0);
    this._report?.("ready");
  }

  setState(next) {
    Object.assign(this.state, next);
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.governor.restart();
    this._lastNow = 0;
    // the same frame clock as Lenis and ScrollTrigger (SmoothScroll.jsx)
    gsap.ticker.add(this._tick);
  }

  stop() {
    this.running = false;
    gsap.ticker.remove(this._tick);
  }

  _tick(time, deltaTime, frame) {
    // the frame clock Lenis and GSAP advanced on this frame (lib/frameClock.js)
    const now = frameNow(frame);
    const dt = this._lastNow ? Math.min((now - this._lastNow) / 1000, 0.05) : 1 / 60;
    this._lastNow = now;
    this.renderFrame(dt);
    // (frames shared with the entry loader say nothing about this scene)
    if (introOpening.value < 1) this.governor.restart();
    else if (this.tuning.adaptive && this.governor.sample(now)) {
      this.resize();
      this._report?.(`resolution level ${this.governor.level}`);
    }
  }

  _applyCamera(dt) {
    const { camera, state, rig, pointer } = this;
    rig.sample(state.u, this._pos, this._target);

    // a gentle drift toward the pointer, fading out for the final approach
    // (exponential: the same feel at any frame rate)
    const settle = Math.exp(-dt * 2.5);
    pointer.sx = pointer.sx * settle + pointer.x * (1 - settle);
    pointer.sy = pointer.sy * settle + pointer.y * (1 - settle);
    const sway = 1 - state.approach;
    if (!this.tuning.parallax) {
      pointer.sx = 0;
      pointer.sy = 0;
    }
    // portrait screens: the same path, dollied in toward what it looks at,
    // so the formation keeps its presence in a narrow frame
    if (this.portraitDolly < 1) {
      const k = 1 - (1 - this.portraitDolly) * sway;
      this._pos.sub(this._target).multiplyScalar(k).add(this._target);
    }
    this._target.x += pointer.sx * 0.45 * sway;
    this._target.y -= pointer.sy * 0.25 * sway;
    this._pos.y += Math.sin(this.elapsed * 0.45) * 0.06 * sway;

    // the analytic ground keeps the lens out of the hills, whatever the path
    // (the journey itself keeps ~2 m clear; this guards portrait framing).
    // A smooth max, so the camera eases over a rise instead of kinking.
    const ground = heightAt(this._pos.x, this._pos.z) + MIN_CLEARANCE;
    const k = 0.6;
    const over = Math.max(k - Math.abs(this._pos.y - ground), 0) / k;
    this._pos.y = Math.max(this._pos.y, ground) + over * over * k * 0.25;

    camera.position.copy(this._pos);
    camera.lookAt(this._target);

    const fov = this.baseFov + APPROACH_FOV_BOOST * state.approach * state.approach;
    // enlarged about the exact centre of the picture (the camera itself never
    // moves for it), and exactly 1 once the loader is open
    const zoom = 1 + INTRO_ZOOM * (1 - introOpening.value);
    if (Math.abs(fov - this.currentFov) > 0.01 || zoom !== camera.zoom) {
      this.currentFov = fov;
      camera.fov = fov;
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      this._updatePixelScale();
    }
    camera.updateMatrixWorld();
  }

  _updatePixelScale() {
    const height = this.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
    this.particles.uniforms.pixelScale.value = (this.camera.zoom * height) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
  }

  /** Advances time by dt (seconds; 0 = a still frame) and draws. */
  renderFrame(dt) {
    if (this.disposed) return;
    const { state, particles, shared, tuning } = this;
    dt *= tuning.timeScale;
    this.elapsed += dt;
    // the formation quickens as the camera closes in
    this.warpedTime += dt * (1 + state.approach * 3.2);
    shared.uTime.value = this.elapsed;
    this._updateWeather();
    particles.uniforms.time.value = this.warpedTime + 40; // start mid-flow, never at a seam
    particles.uniforms.approach.value = state.approach;
    const ball = particles.setForm(this.form.step(state.form, dt, Math.min(1, state.approach * 4)));
    this.water.glow.value = state.glow;

    if (this.debugControls) {
      this.debugControls.update();
      this.camera.updateMatrixWorld();
    } else {
      this._applyCamera(dt);
    }
    particles.innerLight.step(dt, state.approach, state.glow);
    // (the resting glow lives inside a ball, and in the ring's opening, where the
    // flash grows out of it; the other shapes stay clear)
    particles.uniforms.glowStrength.value = tuning.glowBase * ball + particles.innerLight.uniforms.uHole.value * 0.55 + state.glow * tuning.glowGain;
    particles.uniforms.glowSize.value = 4.2 + state.glow * 9;
    particles.uniforms.focus.value = this.camera.position.distanceTo(this._center);
    this.vegetation.updateLod(this.camera.position);
    // the formation's light on the land pulses with its breathing and swells
    // on the approach
    shared.uFormationLight.value.copy(this._formationColor).multiplyScalar(tuning.formationLight * (1 + 0.12 * Math.sin(this.warpedTime * 0.38) + state.glow * 0.8));
    this.renderer.info.reset();
    // the cursor stirs the formation until the camera flies into it
    particles.forces.step(this.renderer, this.camera, this.pointer, Math.max(0, 1 - state.approach * 4), dt);
    if (tuning.reflection) this.water.updateReflection(this.renderer, this.scene, this.camera, this.vegetation.reflection);
    this._draw();
  }

  /** The scene into the HDR target, then through the image pipeline. */
  _draw() {
    const { renderer, post } = this;
    if (!post.supported) {
      renderer.render(this.scene, this.camera);
      return;
    }
    renderer.setRenderTarget(post.target);
    renderer.render(this.scene, this.camera);
    post.render(this.camera, this.shared.uSunDir.value);
  }

  /**
   * The weather, from layered slow sines (smooth, never repeating within a
   * visit): calm stretches broken by gusty spells that the grass, the motes
   * and the pond all answer, and a gentle breathing of the light as thin
   * cloud passes the sun.
   */
  _updateWeather() {
    if (!this.tuning.weather) return;
    const t = this.elapsed;
    const spell = 0.5 + 0.3 * Math.sin(t * 0.071) + 0.2 * Math.sin(t * 0.173 + 1.3) + 0.12 * Math.sin(t * 0.39 + 0.4);
    this.shared.uGust.value = smoothstep(0.32, 1.02, spell) * this.tuning.gustiness;
    this.shared.uLightVar.value = 1 + 0.035 * Math.sin(t * 0.05) + 0.02 * Math.sin(t * 0.13 + 2);
  }

  resize() {
    if (this.disposed) return;
    // no size while the page is being taken away: keep the last real one
    if (this._sizeKey && !(this.container.clientWidth && this.container.clientHeight)) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.governor.setRange(cappedPixelRatio(this.quality.maxPixelRatio, width, height), this.quality.minPixelRatio);
    const { ratio } = this.governor;
    // unchanged: keep every buffer (a ResizeObserver also reports its start)
    const viewport = `${width}x${height} @${window.devicePixelRatio}`;
    const key = `${viewport} ${ratio}`;
    if (key === this._sizeKey) return;
    const resized = this._viewport !== undefined && this._viewport !== viewport;
    this._sizeKey = key;
    this._viewport = viewport;
    if (resized) this.governor.restart(); // frames during a drag say nothing about the device
    this.renderer.setDrawingBufferSize(width, height, ratio);
    const aspect = width / height;
    this.camera.aspect = aspect;
    // portrait screens keep a usable horizontal field instead of a sliver
    const portraitFov = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(PORTRAIT_HFOV) / 2) / aspect),
    );
    this.baseFov = aspect >= 1 ? LANDSCAPE_FOV : Math.min(MAX_FOV, Math.max(LANDSCAPE_FOV, portraitFov));
    this.portraitDolly = aspect >= 1 ? 1 : Math.max(0.68, 0.68 + 0.32 * (aspect - 0.45) / 0.55);
    this.currentFov = 0; // force the projection update
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.water.setSize(size.x, size.y);
    this.post.setSize(size.x, size.y);
    this.particles.uniforms.maxSize.value = 56 * ratio;
    this._applyCamera(0);
    this._updatePixelScale();
    // resizing clears the canvas: draw again before the browser shows it
    if (this.prepared) this.renderFrame(0);
    if (resized) this._report?.("resized");
  }

  dispose() {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this._report?.("disposed");
    if (this._onVisibility) document.removeEventListener("visibilitychange", this._onVisibility);
    this._dprQuery.removeEventListener("change", this._onDprChange);
    if (this._onPointerMove) {
      window.removeEventListener("pointermove", this._onPointerMove);
      document.documentElement.removeEventListener("pointerleave", this._onPointerLeave);
    }
    this.renderer.domElement.removeEventListener("webglcontextlost", this._onContextLost);
    for (const item of this._disposables) item.dispose();
    this.particles.forces.dispose();
    this.water.dispose();
    this.post.dispose();
    this.vegetation.group.traverse((obj) => obj.isInstancedMesh && obj.dispose());
    this.rocks.dispose();
    this.vegetation.dispose();
    this.scene.clear();
    this.renderer.dispose();
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
