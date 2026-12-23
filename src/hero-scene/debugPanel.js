// Testing panel for the hero scene. Loaded only with ?debug in the URL (see
// Hero.jsx), as its own chunk, so visitors never download it.
//
//  - Journey: jump along the scroll timeline, milestones, live state
//  - Camera: free orbit camera, path overlay, copy the current pose as a
//    keyframe for config.js
//  - Atmosphere / Sky / Meadow / Water / Rocks / Formation: live uniforms
//  - Visibility: every scene group on/off
//  - Performance: render stats, pixel ratio, adaptive quality

import * as THREE from "three";
import GUI from "three/examples/jsm/libs/lil-gui.module.min.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CAMERA_SEGMENTS, HEADING_SCHEDULE, TIMELINE_LENGTH } from "./config.js";
import { VORTEX_CENTER, heightAt } from "./field.js";

// a colour control for a THREE.Color uniform (shown and edited as sRGB hex)
function addColor(folder, label, color, onChange) {
  const proxy = { [label]: `#${color.getHexString()}` };
  return folder.addColor(proxy, label).onChange((hex) => {
    color.set(hex);
    onChange?.();
  });
}

/**
 * @param {import("./BloomingScene").BloomingScene} scene
 * @param {{ seek: (t: number) => void, progress: () => number }} journey
 * @returns {() => void} dispose
 */
export function createDebugPanel(scene, journey) {
  const gui = new GUI({ title: "Blooming Dimension · debug (Shift+D)", width: 300 });
  const root = gui.domElement;
  // clear of the nav's menu button, scrollable on its own (not by Lenis)
  Object.assign(root.style, {
    top: "5.5rem",
    right: "1rem",
    maxHeight: "calc(100vh - 7rem)",
    overflowY: "auto",
    zIndex: "1000",
  });
  root.setAttribute("data-lenis-prevent", "");

  // Shift+D hides / shows the panel (outside text fields)
  const onKey = (event) => {
    if (!event.shiftKey || event.key.toLowerCase() !== "d") return;
    if (event.target.closest?.("input, textarea, [contenteditable]")) return;
    gui.show(gui._hidden);
  };
  window.addEventListener("keydown", onKey);

  const { renderer, camera, shared, particles, vegetation, water, rocks, quality, tuning } = scene;
  // the scene, for poking at from the console while the panel is open
  window.__heroScene = scene;
  const cleanups = [() => window.removeEventListener("keydown", onKey), () => delete window.__heroScene];

  // -- journey ----------------------------------------------------------------
  const journeyFolder = gui.addFolder("Journey");
  const live = { position: 0, u: 0, approach: 0, glow: 0 };
  const scrubber = journeyFolder
    .add(live, "position", 0, TIMELINE_LENGTH, 0.1)
    .name("timeline (scroll)")
    .onChange((t) => journey.seek(t))
    .listen();
  // while it's being dragged, the slider leads and the readout doesn't fight it
  let dragging = false;
  const down = () => (dragging = true);
  const up = () => (dragging = false);
  scrubber.domElement.addEventListener("pointerdown", down);
  window.addEventListener("pointerup", up);
  cleanups.push(() => window.removeEventListener("pointerup", up));
  journeyFolder.add(live, "u").name("camera u").disable().listen();
  journeyFolder.add(live, "approach").disable().listen();
  journeyFolder.add(live, "glow").disable().listen();
  const stops = {};
  const milestones = [["01 establish", 0], ...CAMERA_SEGMENTS.map(([, to, , end]) => [to, end])];
  for (const [name, t] of milestones) {
    stops[name] = () => journey.seek(t);
    journeyFolder.add(stops, name).name(`→ ${name} (${t})`);
  }
  const headingStops = {};
  HEADING_SCHEDULE.forEach((slot, i) => {
    const t = slot.in ? slot.in[1] : 0;
    headingStops[`h${i + 1}`] = () => journey.seek(t);
  });
  const headingsFolder = journeyFolder.addFolder("Headings").close();
  Object.keys(headingStops).forEach((key) => headingsFolder.add(headingStops, key).name(`heading ${key.slice(1)}`));
  journeyFolder.add(tuning, "timeScale", 0, 3, 0.05).name("time scale (0 = pause)");

  // -- camera -------------------------------------------------------------------
  const cameraFolder = gui.addFolder("Camera").close();
  const cam = {
    free: false,
    path: false,
    copyPose: () => {
      const target = scene.debugControls ? scene.debugControls.target : camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(10).add(camera.position);
      const r = (v) => Math.round(v * 100) / 100;
      const key = `{ id: "new-key", pos: [${camera.position.toArray().map(r).join(", ")}], look: [${target.toArray().map(r).join(", ")}] },`;
      navigator.clipboard?.writeText(key).catch(() => {});
      console.info("[hero debug] camera key (copied):", key);
    },
  };
  cameraFolder.add(tuning, "parallax").name("pointer parallax");
  const freeCamera = cameraFolder
    .add(cam, "free")
    .name("free orbit camera")
    .onChange((on) => {
      if (on) {
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(VORTEX_CENTER.x, VORTEX_CENTER.y, VORTEX_CENTER.z);
        controls.enableDamping = true;
        renderer.domElement.style.pointerEvents = "auto";
        renderer.domElement.style.touchAction = "none";
        // wheel / touch on the canvas drive the orbit, not the page scroll
        renderer.domElement.setAttribute("data-lenis-prevent", "");
        // the stage's headings and flash sit over the canvas; let it be grabbed
        renderer.domElement.parentElement.style.zIndex = "4";
        scene.debugControls = controls;
      } else {
        scene.debugControls?.dispose();
        scene.debugControls = null;
        renderer.domElement.parentElement.style.zIndex = "";
        renderer.domElement.style.touchAction = "";
        renderer.domElement.removeAttribute("data-lenis-prevent");
      }
    });
  cameraFolder.add(cam, "copyPose").name("copy pose as keyframe");

  // close-ups for checking materials: switch to the free camera and frame
  const inspect = cameraFolder.addFolder("Inspect (free camera)").close();
  const views = {
    "tor rocks": [[13.5, 4.2, -3.8], [21.5, 1.8, -11.5]],
    "foreground boulders": [[-2.6, 1.9, 20.6], [-7.2, 1.0, 15.8]],
    "grass level": [[7.5, 0.9, 17.5], [1.5, 0.7, 8]],
    "bushes (north shore)": [[2.5, 2.6, -7], [6.8, 0.6, -13.8]],
    "bushes (left meadow)": [[-6.5, 1.3, 14.5], [-12, 0.5, 8.5]],
    "bush (close-up)": [[-5.2, 1.3, 13.2], [-7.4, 0.6, 11.2]],
    "shore stones": [[4, 2.2, 9.5], [0, 0.2, 3]],
    "far ranges": [[0, 5, 22], [0, 24, -220]],
  };
  for (const [name, [pos, look]] of Object.entries(views)) {
    const go = () => {
      if (!cam.free) freeCamera.setValue(true);
      const ground = (p) => heightAt(p[0], p[2]);
      camera.position.set(pos[0], ground(pos) + pos[1], pos[2]);
      scene.debugControls.target.set(look[0], ground(look) + look[1], look[2]);
      scene.debugControls.update();
    };
    inspect.add({ [name]: go }, name);
  }

  let pathHelpers = null;
  cameraFolder
    .add(cam, "path")
    .name("show camera path")
    .onChange((on) => {
      if (on && !pathHelpers) {
        const line = (curve, color) =>
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(curve.getPoints(400)),
            new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }),
          );
        pathHelpers = new THREE.Group();
        pathHelpers.add(line(scene.rig.positions, 0x3fe0ff), line(scene.rig.targets, 0xffb03b));
        pathHelpers.renderOrder = 10;
        scene.scene.add(pathHelpers);
      }
      if (pathHelpers) pathHelpers.visible = on;
    });

  // -- atmosphere ---------------------------------------------------------------
  const atmo = gui.addFolder("Atmosphere").close();
  atmo.add(shared.uFogDensity, "value", 0, 0.03, 0.0002).name("haze density");
  atmo.add(renderer, "toneMappingExposure", 0.4, 2, 0.01).name("exposure");
  const sun = { azimuth: 0, elevation: 0 };
  {
    const d = shared.uSunDir.value;
    sun.azimuth = THREE.MathUtils.radToDeg(Math.atan2(d.x, -d.z));
    sun.elevation = THREE.MathUtils.radToDeg(Math.asin(d.y));
  }
  const applySun = () => {
    const az = THREE.MathUtils.degToRad(sun.azimuth);
    const el = THREE.MathUtils.degToRad(sun.elevation);
    shared.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  };
  atmo.add(sun, "azimuth", -180, 180, 1).name("sun azimuth").onChange(applySun);
  atmo.add(sun, "elevation", -5, 60, 0.5).name("sun elevation").onChange(applySun);
  addColor(atmo, "sun", shared.uSunColor.value);
  addColor(atmo, "key light", shared.uKeyColor.value);
  addColor(atmo, "ambient sky", shared.uAmbSky.value);
  addColor(atmo, "ambient ground", shared.uAmbGround.value);
  addColor(atmo, "aerial (distance)", shared.uAerial.value);

  // -- image --------------------------------------------------------------------
  const { post } = scene;
  if (post.supported) {
    const image = gui.addFolder("Image").close();
    const { down, finish } = post.uniforms;
    image.add(finish.uBloom, "value", 0, 1, 0.01).name("bloom");
    image.add(down.uThreshold, "value", 0, 3, 0.01).name("bloom threshold");
    image.add(post.tuning, "shafts", 0, 2, 0.01).name("sun shafts");
    image.add(finish.uContrast, "value", 0.8, 1.6, 0.01).name("contrast");
    image.add(finish.uSaturation, "value", 0, 1.6, 0.01).name("saturation");
  }

  // -- weather -------------------------------------------------------------------
  const weather = gui.addFolder("Weather").close();
  weather.add(shared.uWind, "value", 0, 3, 0.05).name("wind strength");
  weather.add(tuning, "gustiness", 0, 1.5, 0.05).name("gustiness");
  weather.add(tuning, "weather").name("changing weather").onChange((on) => {
    if (!on) shared.uLightVar.value = 1;
  });
  weather.add(shared.uGust, "value", 0, 1.5, 0.01).name("gust now").listen().disable();
  weather.add(shared.uMist, "value", 0, 0.04, 0.001).name("ground mist");
  weather.add(shared.uCloudShadow, "value", 0, 1.5, 0.05).name("cloud shadows");
  addColor(weather, "mist", shared.uMistColor.value);

  const skyFolder = gui.addFolder("Sky").close();
  const skyU = scene.skyMesh.material.uniforms;
  addColor(skyFolder, "top", skyU.uSkyTop.value);
  addColor(skyFolder, "mid", skyU.uSkyMid.value);
  addColor(skyFolder, "horizon", skyU.uSkyHorizon.value);
  addColor(skyFolder, "cloud", skyU.uCloud.value);
  addColor(skyFolder, "cloud lit", skyU.uCloudLit.value);

  // -- meadow -------------------------------------------------------------------
  const meadow = gui.addFolder("Meadow").close();
  const relod = () => vegetation.updateLod(camera.position, true);
  meadow.add(quality, "lodNear", 0, 60, 1).name("LOD full density to (m)").onChange(relod);
  meadow.add(quality, "lodFar", 20, 160, 1).name("LOD thin out by (m)").onChange(relod);
  const [grassMat, leafMat, woodMat] = vegetation.materials;
  addColor(meadow, "grass crown", grassMat.uniforms.uRoot.value);
  addColor(meadow, "green undertone", grassMat.uniforms.uGreen.value);
  addColor(meadow, "dry clumps", grassMat.uniforms.uDry.value);
  // shrubs: the palette (natural white by default, or the meadow's violet)
  const shrubState = { palette: "white" };
  const shrubColors = [];
  meadow
    .add(shrubState, "palette", ["white", "violet"])
    .name("bush palette")
    .onChange((name) => {
      vegetation.shrubs.setPalette(name);
      for (const [ctrl, color] of shrubColors) ctrl.setValue(`#${color.getHexString()}`);
    });
  for (const [label, color] of [
    ["bush leaves (dry)", leafMat.uniforms.uEarth.value],
    ["bush bark", woodMat.uniforms.uBark.value],
  ]) {
    shrubColors.push([addColor(meadow, label, color), color]);
  }
  meadow.add(leafMat.uniforms.uLeafSize, "value", 0.03, 0.3, 0.005).name("bush leaf size (m)");
  meadow.add(leafMat.uniforms.uLeafNormal, "value", 0, 2, 0.05).name("bush leaf relief");
  meadow.add(leafMat.uniforms.uSway, "value", 0, 3, 0.05).name("bush wind response");
  const terrainU = scene.terrain.materials[0].uniforms;
  addColor(meadow, "ground low", terrainU.uLow.value);
  addColor(meadow, "ground high", terrainU.uHigh.value);
  addColor(meadow, "ground dry", terrainU.uDry.value);

  // -- water ----------------------------------------------------------------------
  const waterFolder = gui.addFolder("Water").close();
  const waterU = water.mesh.material.uniforms;
  addColor(waterFolder, "shallow", waterU.uShallow.value);
  addColor(waterFolder, "deep", waterU.uDeep.value);
  if (waterU.tReflect.value) {
    waterFolder
      .add(tuning, "reflection")
      .name("planar reflection pass")
      .onChange((on) => {
        waterU.uHasReflection.value = on ? 1 : 0;
      });
  } else {
    waterFolder.add({ note: "shader-only (low tier)" }, "note").name("reflection").disable();
  }

  // -- rocks --------------------------------------------------------------------------
  const rockFolder = gui.addFolder("Rocks").close();
  const rockU = rocks.material.uniforms;
  addColor(rockFolder, "stone (cool)", rockU.uRock.value);
  addColor(rockFolder, "stone (earthy)", rockU.uRockWarm.value);
  addColor(rockFolder, "lichen", rockU.uLichen.value);
  addColor(rockFolder, "lichen flecks", rockU.uLichenWarm.value);
  addColor(rockFolder, "moss", rockU.uMoss.value);
  rockFolder.add(rockU.uBrightness, "value", 0.5, 2.5, 0.01).name("brightness");
  rockFolder.add(rockU.uNormalStrength, "value", 0, 3, 0.05).name("normal map strength");
  rockFolder.add(rockU.uTexScale, "value", 0.1, 1.5, 0.01).name("texture scale (1/m)");

  // -- formation ----------------------------------------------------------------------
  const formation = gui.addFolder("Formation").close();
  const [vortexMat, , ambientMat, foregroundMat] = particles.materials;
  formation.add(vortexMat.uniforms.uIntensity, "value", 0, 1.5, 0.01).name("bloom intensity");
  formation.add(tuning, "formationLight", 0, 5, 0.05).name("light on the land");
  formation.add(tuning, "glowBase", 0, 1, 0.01).name("glow at rest");
  formation.add(tuning, "glowGain", 0, 6, 0.05).name("glow at approach");
  formation.add(ambientMat.uniforms.uIntensity, "value", 0, 1.5, 0.01).name("motes intensity");
  formation.add(foregroundMat.uniforms.uIntensity, "value", 0, 1.5, 0.01).name("bokeh intensity");
  formation.add(particles.uniforms.maxSize, "value", 4, 160, 1).name("max point size (px)");
  const drift = formation.addFolder("Organic movement").close();
  for (const [label, uniform] of [["body", vortexMat.uniforms.uBody], ["current", vortexMat.uniforms.uCurrent], ["inside", vortexMat.uniforms.uInside]]) {
    drift.add(uniform.value, "x", 0, 1, 0.005).name(`${label}: reach (m)`);
    drift.add(uniform.value, "y", 0.05, 3, 0.01).name(`${label}: scale (1/m)`);
    drift.add(uniform.value, "z", 0, 1, 0.01).name(`${label}: pace`);
  }
  drift.add(vortexMat.uniforms.uFine.value, "x", 0, 0.2, 0.005).name("each bead: reach (m)");
  drift.add(vortexMat.uniforms.uFine.value, "y", 0, 2, 0.05).name("strays: reach (m)");
  drift.add(vortexMat.uniforms.uFine.value, "z", 0.001, 0.4, 0.005).name("strays: share");
  drift.add(vortexMat.uniforms.uFringe.value, "x", 0, 0.6, 0.01).name("fringe: share");
  drift.add(vortexMat.uniforms.uFringe.value, "y", 0, 3, 0.05).name("fringe: reach (m)");
  drift.add(vortexMat.uniforms.uOwn, "value", 0, 2, 0.01).name("each its own way");
  const inside = formation.addFolder("Light inside").close();
  const { settings: light } = particles.innerLight;
  inside.add(light, "enabled").name("on");
  inside.add(light, "glow", 0, 3, 0.05).name("white glow");
  inside.add(light, "bloom", 0, 60, 1).name("blooming beads: light");
  inside.add(light, "halo", 0, 10, 0.1).name("blooming beads: halo");
  inside.add(light, "haloSize", 0.05, 2, 0.05).name("blooming beads: reach (m)");
  inside.add(light, "share", 0, 1, 0.01).name("blooming beads: share");
  inside.add(light, "open", 0, 0.8, 0.01).name("surface parts");
  inside.add(light, "hole", 0, 3, 0.05).name("light in the ring's opening");
  const stirring = formation.addFolder("Cursor").close();
  const forces = particles.forces.settings;
  stirring.add(forces, "enabled").name("stirs the beads");
  stirring.add(forces, "reach", 0.1, 5, 0.05).name("farthest stray (m)");
  stirring.add(forces, "smooth", 0, 1, 0.05).name("moving as one");
  stirring.add(forces, "radius", 0.2, 4, 0.05).name("radius (m)");
  stirring.add(forces, "widen", 0, 3, 0.05).name("wider at speed");
  stirring.add(forces, "quick", 1, 30, 0.5).name("full effect at (m/s)");
  stirring.add(forces, "flow", 0, 40, 0.5).name("strength (m/s)");
  stirring.add(forces, "coupling", 1, 40, 0.5).name("coupling");
  for (const part of ["outward", "depth", "eddies", "turbulence"]) stirring.add(forces, part, 0, 2, 0.05);
  stirring.add(forces, "bending", 0, 12, 0.1).name("curved paths");
  stirring.add(forces, "homing", 0.5, 12, 0.1).name("return");
  stirring.add(forces, "loose", 0, 0.5, 0.01).name("loose beads (share)");
  stirring.add(forces, "looseHoming", 0.5, 12, 0.05).name("their return");

  // -- visibility -----------------------------------------------------------------------
  const vis = gui.addFolder("Visibility").close();
  const objects = {
    sky: scene.skyMesh,
    "terrain near": scene.terrain.near,
    "terrain far": scene.terrain.far,
    water: water.mesh,
    "pond mist": scene.mist.group,
    vegetation: vegetation.group,
    rocks: rocks.group,
    vortex: particles.vortex,
    glow: particles.glow,
    motes: particles.ambient,
    "foreground bokeh": particles.foreground,
  };
  for (const [name, object] of Object.entries(objects)) {
    vis.add(object, "visible").name(name);
  }
  vis
    .add({ overlay: true }, "overlay")
    .name("DOM headings & scrim")
    .onChange((on) => {
      const stage = renderer.domElement.closest(".hero-stage");
      stage?.querySelectorAll(".hero-headings, .hero-scrim, .hero-scroll-hint, .hero-progress").forEach((el) => {
        el.style.display = on ? "" : "none";
      });
    });

  // -- performance ----------------------------------------------------------------------
  const perf = gui.addFolder("Performance");
  const stats = { fps: 0, "draw calls": 0, triangles: "0", points: "0", "clumps drawn": "0", "pixel ratio": 0, tier: quality.name };
  perf.add(stats, "tier").disable();
  for (const key of ["fps", "draw calls", "triangles", "points", "clumps drawn", "pixel ratio"]) {
    perf.add(stats, key).disable().listen();
  }
  perf.add(tuning, "adaptive").name("adaptive resolution");
  perf
    .add(quality, "maxPixelRatio", 0.5, 2, 0.05)
    .name("max pixel ratio")
    .onChange(() => scene.resize());

  // browser frames per second (the scene draws on the same rAF clock)
  let frames = 0;
  let last = performance.now();
  let rafId = 0;
  const loop = () => {
    frames++;
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  cleanups.push(() => cancelAnimationFrame(rafId));

  const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
  const interval = setInterval(() => {
    const now = performance.now();
    stats.fps = Math.round((frames * 1000) / (now - last));
    frames = 0;
    last = now;
    const info = renderer.info.render;
    stats["draw calls"] = info.calls;
    stats.triangles = fmt(info.triangles);
    stats.points = fmt(info.points);
    let drawn = 0;
    for (const chunk of vegetation.chunks) {
      if (chunk.grass?.visible) drawn += chunk.grass.geometry.instanceCount;
    }
    stats["clumps drawn"] = fmt(drawn);
    stats["pixel ratio"] = Math.round(renderer.getPixelRatio() * 100) / 100;
    if (!dragging) live.position = Math.round(journey.progress() * TIMELINE_LENGTH * 10) / 10;
    live.u = Math.round(scene.state.u * 1000) / 1000;
    live.approach = Math.round(scene.state.approach * 100) / 100;
    live.glow = Math.round(scene.state.glow * 100) / 100;
  }, 250);
  cleanups.push(() => clearInterval(interval));

  return () => {
    cleanups.forEach((fn) => fn());
    scene.debugControls?.dispose();
    scene.debugControls = null;
    if (pathHelpers) {
      scene.scene.remove(pathHelpers);
      pathHelpers.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    gui.destroy();
  };
}
