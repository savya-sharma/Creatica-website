import * as THREE from "three";
import { paintText } from "./paintText";

// The intro's headings, carried by the mouse fluid (components/HeroFluid.jsx).
// Only those: every other text and button on the site stays still (TEXTS).
//
// Text near the pointer is swapped for a copy in the fluid's own canvas, which
// is pushed along by the flow, its red and blue a little apart where it moves.
// The copy is drawn exactly as the DOM draws it (paintText.js) and follows its
// element every frame; the DOM text keeps its layout, selection and clicks and
// only stops painting ([data-fluid-text], globals.css). Once the flow has died
// down the DOM text paints again, so text at rest is always the browser's own.
//
// Left alone: text whose own background is stacked above the fluid (a copy would
// be behind it), and text that is blurred, rotated, scaled or very large.

const NEAR = 130; // px from the pointer to a text's box
const HOLD_MS = 3600; // it stays with the fluid this long after the pointer left
const EASE_MS = 500; // and lets go of it over the last of them
const JOIN_MS = 140;
const SCAN_MS = 90; // looking for text near the pointer
const LIST_MS = 1200; // listing the texts
const PAD = 36; // px round the text for the push and its shadows
const MAX_PIXELS = 3.2e6;

const TEXTS = ".hero .hero-title"; // what the fluid may carry

const VERT = /* glsl */ `
  uniform vec4 uRect;  // px in the canvas, from its top left
  uniform vec2 uSize;
  varying vec2 vUv;
  varying vec2 vPx;
  void main() {
    vUv = uv;
    vPx = uRect.xy + vec2(uv.x, 1.0 - uv.y) * uRect.zw;
    vec2 at = vPx / uSize;
    gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uText;   // premultiplied
  uniform sampler2D uFluid;  // zw: how far the flow has pushed, px
  uniform vec4 uRect;
  uniform vec4 uClip;        // left, top, right, bottom
  uniform vec2 uSize;
  uniform float uMax;
  uniform float uSplit;
  uniform float uHold;
  uniform float uAlpha;
  varying vec2 vUv;
  varying vec2 vPx;
  void main() {
    if (vPx.x < uClip.x || vPx.y < uClip.y || vPx.x > uClip.z || vPx.y > uClip.w) discard;
    vec2 push = texture2D(uFluid, vec2(vPx.x / uSize.x, 1.0 - vPx.y / uSize.y)).zw;
    push = uMax * tanh(push / uMax) * uHold;
    vec2 px = 1.0 / uRect.zw;
    vec4 text = texture2D(uText, vUv - push * px);
    float red = texture2D(uText, vUv - push * (1.0 + uSplit) * px).a;
    float blue = texture2D(uText, vUv - push * (1.0 - uSplit) * px).a;
    // what sticks out from under the letters on either side
    red = max(red - text.a, 0.0) * 0.75;
    blue = max(blue - text.a, 0.0) * 0.75;
    vec4 color = text + vec4(vec3(1.0, 0.13, 0.27) * red, red) + vec4(vec3(0.1, 0.42, 1.0) * blue, blue);
    gl_FragColor = color * uAlpha;
  }
`;

export function createFluidText({ scene, root, textUniforms, split }) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = () =>
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uText: { value: null },
        uFluid: textUniforms.disp, // (shared: they follow the simulation)
        uSize: textUniforms.size,
        uRect: { value: new THREE.Vector4() },
        uClip: { value: new THREE.Vector4() },
        uMax: { value: 1 },
        uSplit: { value: split },
        uHold: { value: 0 },
        uAlpha: { value: 1 },
      },
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
    });

  const live = new Map(); // element -> its copy
  let texts = [];
  let listedAt = -Infinity;
  let scannedAt = -Infinity;

  /** Can its copy stand in for it? Also: the ancestors that clip it. */
  function inspect(el) {
    const clips = [];
    let shared = el;
    while (shared && !shared.contains(root)) shared = shared.parentElement;
    // which side of the fluid it is on: the outermost stacking level counts
    let painted = false; // a background met so far, going outward
    let covered = false; // by a background on the text's side of its last level
    const levelOf = (from, visit) => {
      let level = 0;
      for (let e = from; e && e !== shared; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (visit?.(e, cs) === false) return null;
        const before = level;
        level = NaN;
        if (cs.zIndex !== "auto") level = Number(cs.zIndex);
        else if (
          cs.isolation === "isolate" ||
          cs.transform !== "none" ||
          cs.opacity !== "1" ||
          /transform|opacity|filter/.test(cs.willChange) ||
          /sticky|fixed/.test(cs.position)
        ) level = 0;
        if (Number.isNaN(level)) level = before;
        else if (visit && painted) covered = true;
      }
      return level;
    };
    const level = levelOf(el, (e, cs) => {
      if (cs.filter !== "none" || cs.mixBlendMode !== "normal" || cs.visibility === "hidden" || cs.display === "none") return false;
      if (cs.webkitBackgroundClip === "text" || cs.scale !== "none" || (cs.rotate !== "none" && cs.rotate !== "0deg")) return false;
      if (cs.transform !== "none") {
        const m = new DOMMatrix(cs.transform);
        if (Math.abs(m.b) > 0.001 || Math.abs(m.c) > 0.001 || Math.abs(m.a - 1) > 0.001 || Math.abs(m.d - 1) > 0.001) return false;
      }
      if (cs.backgroundImage !== "none" || cs.backdropFilter !== "none" || !/, 0\)$|^transparent$/.test(cs.backgroundColor)) painted = true;
      if (e !== el && cs.overflow !== "visible" && cs.display !== "inline") clips.push(e);
      return undefined;
    });
    if (level === null || (covered && level > levelOf(root))) return null;
    return clips;
  }

  // changes whenever the text would be drawn differently: its words, their
  // places in the box, their colours
  function signature(el, box) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let out = `${el.textContent}|${Math.round(box.width)}x${Math.round(box.height)}`;
    let count = 0;
    for (let node = walker.nextNode(); node && count < 12; node = walker.nextNode()) {
      if (!node.data.trim()) continue;
      count++;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const cs = getComputedStyle(node.parentElement);
      out += `|${(r.left - box.left).toFixed(1)},${(r.top - box.top).toFixed(1)},${cs.color},${cs.opacity}`;
    }
    return out;
  }

  function draw(copy, box) {
    const { el, mesh } = copy;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.ceil((box.width + PAD * 2) * dpr);
    const h = Math.ceil((box.height + PAD * 2) * dpr);
    if (w * h > MAX_PIXELS) return false;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    // (its shadows are switched off while a copy stands in for it)
    el.removeAttribute("data-fluid-text");
    const { left } = paintText(ctx, el, { originX: box.left - PAD, originY: box.top - PAD, dpr });
    if (!Number.isFinite(left)) return false;
    const texture = new THREE.CanvasTexture(canvas);
    texture.premultiplyAlpha = true;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    mesh.material.uniforms.uText.value?.dispose();
    mesh.material.uniforms.uText.value = texture;
    // small type is pushed less and split less, or it could not be read
    const em = parseFloat(getComputedStyle(el).fontSize) || 16;
    mesh.material.uniforms.uMax.value = Math.min(textUniforms.max.value, Math.max(3, em * 0.3));
    mesh.material.uniforms.uSplit.value = split * Math.min(1, Math.max(0.35, em / 40));
    copy.size = [w / dpr, h / dpr];
    copy.dpr = dpr;
    return true;
  }

  function release(copy) {
    live.delete(copy.el);
    copy.el.removeAttribute("data-fluid-text");
    scene.remove(copy.mesh);
    copy.mesh.material.uniforms.uText.value?.dispose();
    copy.mesh.material.dispose();
  }

  function take(el, now) {
    if (!inspect(el)) return false;
    const mesh = new THREE.Mesh(geometry, material());
    mesh.frustumCulled = false;
    mesh.renderOrder = 2; // over the ink
    const copy = { el, mesh, near: now, since: now, drawn: "", clips: [], size: [1, 1], dpr: 1 };
    live.set(el, copy);
    scene.add(mesh);
    return true;
  }

  /** Where a copy goes this frame; false once its text can't be stood in for. */
  function place(copy, now, until, frame) {
    const { el, mesh } = copy;
    if (!el.isConnected) return false;
    const end = Math.min(copy.near + HOLD_MS, until);
    if (now >= end) return false;
    const clips = inspect(el);
    if (!clips) return false;
    const box = el.getBoundingClientRect();
    // never where the fluid's canvas doesn't reach
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, window.innerHeight);
    if (bottom <= top || top < frame.top - 1 || bottom > frame.bottom + 1) return false;

    const drawn = signature(el, box);
    if (drawn !== copy.drawn) {
      if (!draw(copy, box)) return false;
      copy.drawn = drawn;
    }
    const u = mesh.material.uniforms;
    const snap = (v) => Math.round(v * copy.dpr) / copy.dpr;
    u.uRect.value.set(snap(box.left - PAD - frame.left), snap(box.top - PAD - frame.top), copy.size[0], copy.size[1]);
    u.uClip.value.set(-1e5, -1e5, 1e5, 1e5);
    let alpha = 1;
    for (let e = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity);
    for (const clip of clips) {
      const c = clip.getBoundingClientRect();
      const v = u.uClip.value;
      v.set(Math.max(v.x, c.left - frame.left), Math.max(v.y, c.top - frame.top), Math.min(v.z, c.right - frame.left), Math.min(v.w, c.bottom - frame.top));
    }
    u.uAlpha.value = alpha;
    const ease = Math.min(1, (now - copy.since) / JOIN_MS, (end - now) / EASE_MS);
    u.uHold.value = ease * ease * (3 - 2 * ease);
    if (!el.hasAttribute("data-fluid-text")) el.setAttribute("data-fluid-text", "");
    return true;
  }

  return {
    /** every frame the fluid runs. x, y: the pointer in the canvas, or null;
        until: when the fluid goes to sleep. True while it holds any text: then
        the fluid has to run on, or that text would never be given back */
    frame(now, x, y, until) {
      const awake = now < until;
      if (awake && x !== null && now - scannedAt > SCAN_MS) {
        scannedAt = now;
        if (now - listedAt > LIST_MS) {
          listedAt = now;
          texts = document.querySelectorAll(TEXTS);
        }
        const frame = root.getBoundingClientRect();
        let taken = 0;
        for (const el of texts) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const dx = Math.max(r.left - frame.left - x, 0, x - (r.right - frame.left));
          const dy = Math.max(r.top - frame.top - y, 0, y - (r.bottom - frame.top));
          if (dx * dx + dy * dy > NEAR * NEAR) continue;
          const copy = live.get(el);
          if (copy) copy.near = now;
          else if (taken < 2 && take(el, now)) taken++; // (the rest with the next look)
        }
      }
      if (!live.size) return false;
      const frame = root.getBoundingClientRect();
      for (const copy of [...live.values()]) if (!awake || !place(copy, now, until, frame)) release(copy);
      return live.size > 0;
    },
    /** a stand-in to compile the program with, ahead of the first use */
    sample() {
      const mesh = new THREE.Mesh(geometry, material());
      mesh.frustumCulled = false;
      return mesh;
    },
    dispose() {
      for (const copy of [...live.values()]) release(copy);
      geometry.dispose();
    },
  };
}
