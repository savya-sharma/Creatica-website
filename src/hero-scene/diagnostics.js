// Rendering-quality log for the hero scene: during development (and with
// ?debug on a production build) every step of the scene's life prints the
// configuration it renders with, and a visit that differs from an earlier one
// on the same device and viewport is reported as a warning.
//
//   __heroQuality.table()   every recorded step, across visits
//   __heroQuality.log       the same, as data

import * as THREE from "three";

const log = [];
const baselines = new Map(); // device + viewport -> the first visit's configuration
let visits = 0;

function configuration(scene) {
  const { renderer, post, quality, governor, particles } = scene;
  const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
  const { finish, down } = post.uniforms ?? {};
  return {
    tier: quality.name,
    pixelRatio: +renderer.getPixelRatio().toFixed(3),
    intendedRatio: +governor.intended.toFixed(3),
    drawingBuffer: `${buffer.x}x${buffer.y}`,
    canvas: `${renderer.domElement.width}x${renderer.domElement.height}`,
    hdrTarget: post.target ? `${post.target.width}x${post.target.height} msaa ${post.target.samples}` : "none",
    bloom: post.supported ? `${quality.bloomMips} mips, ${finish.uBloom.value} over ${down.uThreshold.value}` : "off",
    shafts: post.supported && quality.shafts ? post.tuning.shafts : 0,
    toneMapping: `${renderer.toneMapping} @ ${renderer.toneMappingExposure}`,
    colorSpace: renderer.outputColorSpace,
    formation: particles.vortex.geometry.attributes.position.count,
  };
}

/** @returns {(event: string) => void} records one step of this scene's life */
export function createQualityLog(scene) {
  const visit = ++visits;
  if (typeof window !== "undefined") window.__heroQuality = { log, table: () => console.table(log) };
  return (event) => {
    const { container, renderer } = scene;
    const config = configuration(scene);
    const viewport = `${container.clientWidth}x${container.clientHeight} @${window.devicePixelRatio}`;
    const entry = {
      visit,
      event,
      viewport,
      ...config,
      context: renderer.getContext().isContextLost() ? "lost" : "ok",
      scene: scene.disposed ? "disposed" : scene.prepared ? (scene.running ? "running" : "ready") : "initialising",
    };
    log.push(entry);
    if (log.length > 200) log.shift();
    console.info(`[hero quality] ${event}`, JSON.stringify(entry));

    if (event !== "ready" && event !== "resized") return;
    const key = `${viewport} ${config.tier}`;
    const now = JSON.stringify(config);
    if (!baselines.has(key)) baselines.set(key, now);
    else if (baselines.get(key) !== now) {
      console.warn(`[hero quality] visit ${visit} renders differently from the first visit at ${viewport}\nfirst: ${baselines.get(key)}\nnow:   ${now}`);
    }
  };
}
