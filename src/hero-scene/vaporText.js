// The hero's headings, revealed through moving liquid.
//
// The headings stay real DOM text (their fonts, sizes, positions, responsive
// layout and accessibility are untouched). This overlay - its own small
// WebGL2 canvas over the stage - draws each heading block while it is revealed
// or taken away:
//   1. raster: the block's text is drawn into a texture exactly where the
//      browser laid it out (every word measured with a Range, in its own
//      computed font, letter spacing, case, colour, opacity and shadow, and
//      clipped to its word box as the DOM clips it). Redrawn on resize and
//      when fonts load.
//   2. liquid: a fragment shader samples that texture through a slow flow
//      field of domain-warped noise (FBM warped by FBM, drifting with time).
//      A wave front crosses the text in reading direction, its edge bent by
//      the same currents: ahead of it the letters are hidden, on it they bend,
//      stretch and ripple as if seen through moving water or glass, with a
//      faint refraction (colour split, light on the edge), and behind it the
//      distortion dies away to nothing, leaving the raster exactly.
// Progress (uProgress: 0 hidden .. 1 revealed) is a plain object the hero's
// timeline tweens from the scroll playhead, so the reveal scrubs both ways and
// taking a heading away is the same wave run backwards. Once a block is fully
// revealed the overlay hands over to the DOM text (a short crossfade under
// it), so the resting type is the browser's own, perfectly crisp.
//
// It draws on GSAP's ticker, after Lenis and the timeline have advanced the
// frame (lib/frameClock.js), so the text always shows the scroll position
// the camera shows - one loop for the whole hero, never a second one.

import gsap from "gsap";
import { frameNow } from "@/lib/frameClock";
import { whenIdle } from "@/lib/whenIdle";
import { paintText } from "@/lib/paintText";

const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
uniform vec4 uRect;   // the block's quad in css px (x, y, w, h)
uniform vec2 uView;   // the canvas in css px
out vec2 vUv;
void main() {
  vUv = aPos;
  vec2 c = (uRect.xy + aPos * uRect.zw) / uView * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}
`;

const LIQUID_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uText;            // the block's raster, premultiplied, mipmapped
uniform float uProgress;            // 0 hidden .. 1 revealed
uniform float uTime;                // s
uniform vec2 uResolution;           // the quad in css px
uniform float uDistortionStrength;  // 1 = as designed
uniform float uEm;                  // the title's font size in css px: the liquid's scale
uniform float uSeed;
uniform vec2 uSpan;                 // the text's own span inside the quad (x0, x1 as uv)
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s / 0.9375;
}

const float EDGE = 0.2; // half the width of the wave front (share of the text)

void main() {
  vec2 q = vUv * uResolution / uEm; // em
  float t = uTime;

  // the liquid: slow currents, warped by slower ones (domain-warped FBM)
  vec2 deep = vec2(fbm(q * 0.55 + vec2(0.0, t * 0.07) + uSeed), fbm(q * 0.55 + vec2(t * 0.06, 0.0) + uSeed + 5.2));
  vec2 flow = vec2(
    fbm(q * 0.9 + deep * 1.7 + vec2(t * 0.11, -t * 0.05) + 1.7),
    fbm(q * 0.9 + deep * 1.7 + vec2(-t * 0.04, t * 0.09) + 9.2)
  ) - 0.5;

  // the wave front, crossing the text in reading direction, its edge bent by
  // the same currents; all of it hidden at 0, all of it through by 0.9 (so the
  // handover to the DOM text finds the type whole)
  float x01 = clamp((vUv.x - uSpan.x) / max(uSpan.y - uSpan.x, 1e-3), 0.0, 1.0);
  float front = 0.12 + x01 * 0.72 + (fbm(q * 0.8 + deep * 1.2 + uSeed * 2.0) - 0.5) * 0.5;
  float p = mix(-0.25 - EDGE, 1.15 + EDGE, clamp(uProgress / 0.9, 0.0, 1.0));
  float r = smoothstep(front - EDGE, front + EDGE, p); // revealed
  float loose = 1.0 - r;
  float band = 4.0 * r * loose; // on the front

  // the displacement (em): the letters bend with the flow and stretch along
  // the wave's way, the front ripples; it dies away to exactly nothing behind
  vec2 disp = flow * (0.32 * loose + 0.2 * band);
  disp.x *= 1.3;
  disp.y += sin(q.x * 5.0 - t * 2.4 + flow.x * 6.0) * 0.04 * band;
  vec2 off = disp * uDistortionStrength * uEm / uResolution;

  // refraction on the front: the channels bend by slightly different amounts,
  // and what is still in the liquid is a little softened
  float lod = loose * 1.4;
  vec4 base = textureLod(uText, vUv + off, lod);
  vec4 red = textureLod(uText, vUv + off * (1.0 + 0.06 * band), lod);
  vec4 blue = textureLod(uText, vUv + off * (1.0 - 0.06 * band), lod);
  vec4 col = vec4(red.r, base.g, blue.b, max(base.a, max(red.a, blue.a)));
  // light caught on the liquid's surface, along the front
  float caustic = smoothstep(0.35, 0.75, fbm(q * 2.2 + flow * 3.0 - vec2(t * 0.15, 0.0)));
  col.rgb = min(col.rgb + vec3(0.16 * band * caustic) * col.a, vec3(col.a));

  outColor = col * clamp(r + 0.3 * band, 0.0, 1.0);
}
`;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Starts compiling and linking; nothing here waits for the driver. Asking a
// program anything before it has finished blocks the main thread until it
// has (for this shader, about half a second on a first visit), so its status
// is asked only once KHR_parallel_shader_compile says it is done (linked()).
function compile(gl, vert, frag) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(program, 0, "aPos");
  gl.linkProgram(program);
  return { program, uniforms: null };
}

/**
 * @param stage - the element the overlay covers (the hero's stage)
 * @param blocks - the heading blocks, in order
 * @param options.after - the overlay is inserted right after this element
 * @param options.distortion - how strongly the liquid bends the letters (1 = as designed)
 * @param options.reveal - { form, dissolve }: seconds a block takes at least
 * @param options.ready - its WebGL is set up once this resolves (at once without):
 *   a context made while the GPU is busy (as it is while the page loads) holds
 *   the main thread until the GPU gets to it. Until then the blocks keep their
 *   state, and the DOM text stands in (as it does for a lost context)
 * @returns {VaporText | null} null where WebGL2 is unavailable
 */
export function createVaporText(stage, blocks, options = {}) {
  try {
    return new VaporText(stage, blocks, options);
  } catch {
    return null;
  }
}

class VaporText {
  constructor(stage, blocks, { after = null, reveal = { form: 0, dissolve: 0 }, maxDpr = 1.5, distortion = 1, ready = null } = {}) {
    if (typeof window.WebGL2RenderingContext !== "function") throw new Error("webgl2");
    const canvas = document.createElement("canvas");
    canvas.className = "hero-vapor";
    canvas.setAttribute("aria-hidden", "true");
    this.gl = null; // (attach())
    this.canvas = canvas;
    this.stage = stage;
    this.maxDpr = maxDpr;
    this.distortion = distortion;
    this.reveal = reveal;
    this.last = 0;

    // per block: the progress the timeline tweens (p, linear) and an intro
    // factor (q, the first heading's entrance), both 0..1; `linear` follows p
    // at the reveal's own pace at most, and `shown` is what is drawn
    this.blocks = blocks.map((el, i) => ({
      el,
      state: { p: i === 0 ? 1 : 0, q: 1 },
      linear: i === 0 ? 1 : 0,
      shown: i === 0 ? 1 : 0,
      hidden: null,
      seed: 3.1 + i * 7.7,
      texture: null,
      rect: null,
      solid: -1,
    }));
    this.active = true;
    this.disposed = false;
    this.lost = false;
    this.drewLast = false;
    this.start = performance.now();
    this.apply();

    stage.insertBefore(canvas, after ? after.nextSibling : null);
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      this.apply();
    });

    this.relayout = this.relayout.bind(this);
    this.frame = this.frame.bind(this);
    let timer = 0;
    this.resizeObserver = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(this.relayout, 120);
    });
    this.resizeObserver.observe(stage);
    this.onFonts = () => this.relayout();
    document.fonts?.addEventListener?.("loadingdone", this.onFonts);
    (document.fonts?.ready ?? Promise.resolve()).then(this.relayout);
    this.ticking = false;
    this.setActive(true);
    Promise.resolve(ready).then(() => this.attach());
  }

  // its context, program and quad
  attach() {
    if (this.disposed || this.gl || this.lost) return;
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) {
      this.lost = true; // the DOM text, as for a lost context
      this.apply();
      return;
    }
    this.gl = gl;
    this.type = compile(gl, VERT, LIQUID_FRAG);
    this.parallel = gl.getExtension("KHR_parallel_shader_compile");

    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    const quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); // aPos (bound before linking)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.buffers = [quadBuffer];
    if (this.view) this.relayout(); // (laid out already: its textures now)
  }

  // the program, once the driver has finished it: false while it is still
  // compiling (or not yet begun); a failure falls back to the DOM text (as a
  // lost context does)
  linked() {
    const t = this.type;
    if (!t) return false;
    if (t.uniforms) return true;
    const gl = this.gl;
    if (this.parallel && !gl.getProgramParameter(t.program, this.parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(t.program, gl.LINK_STATUS)) {
      this.lost = true;
      this.apply();
      return false;
    }
    const uniforms = {};
    const count = gl.getProgramParameter(t.program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(t.program, i);
      uniforms[name] = gl.getUniformLocation(t.program, name);
    }
    t.uniforms = uniforms;
    return true;
  }

  /** The tweenable progress of block i: { p, q }. */
  state(i) {
    return this.blocks[i].state;
  }

  /** How much of block i is on screen now, 0..1. */
  shown(i) {
    return this.blocks[i].shown;
  }

  /** Drops any reveal still under way: every block as the timeline has it. */
  settle() {
    for (const block of this.blocks) block.linear = block.state.p;
  }

  /** Moves every block toward the timeline's progress, at its own pace. */
  advance(dt) {
    const { form, dissolve } = this.reveal;
    for (const block of this.blocks) {
      const d = block.state.p - block.linear;
      const seconds = d > 0 ? form : dissolve;
      const step = seconds > 0 ? dt / seconds : 1;
      block.linear = Math.abs(d) <= step ? block.state.p : block.linear + Math.sign(d) * step;
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, block.linear)));
      block.shown = eased * block.state.q;
    }
  }

  /** Runs only while the hero is on screen. */
  setActive(on) {
    this.active = on && !this.disposed;
    if (this.active === this.ticking) return;
    this.ticking = this.active;
    if (this.active) gsap.ticker.add(this.frame);
    else gsap.ticker.remove(this.frame);
  }

  relayout() {
    if (this.disposed) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const box = this.stage.getBoundingClientRect();
    this.dpr = dpr;
    this.view = [box.width, box.height];
    this.canvas.width = Math.max(1, Math.round(box.width * dpr));
    this.canvas.height = Math.max(1, Math.round(box.height * dpr));
    // the blocks on screen (or on their way) drawn now; the rest one at a
    // time in idle moments (rasterLater), or as soon as one is wanted
    for (const block of this.blocks) block.stale = true;
    for (const block of this.blocks) if (this.wanted(block)) this.raster(block, box, dpr);
    this.rasterLater();
    this.drewLast = true; // redraw
  }

  wanted(block) {
    return block.state.p > 0 || block.shown > 0;
  }

  rasterLater() {
    if (this.cancelIdle || this.disposed || !this.gl) return;
    this.cancelIdle = whenIdle(() => {
      this.cancelIdle = null;
      if (this.disposed) return;
      // (not before the program is read: that read would wait for the uploads)
      if (!this.lost && !this.linked()) {
        this.rasterLater();
        return;
      }
      const block = this.blocks.find((b) => b.stale);
      if (!block) return;
      this.raster(block, this.stage.getBoundingClientRect(), this.dpr);
      this.rasterLater();
    }, 1000);
  }

  /** Draws a block's text into its texture, exactly as the DOM lays it out. */
  raster(block, box, dpr) {
    const gl = this.gl;
    if (!gl) return; // (attach() draws it)
    block.stale = false;
    const el = block.el;
    const title = el.querySelector(".hero-title") ?? el;
    const em = parseFloat(getComputedStyle(title).fontSize) || 48;
    const bounds = el.getBoundingClientRect();
    const margin = Math.round(em * 1.3);
    const x = bounds.left - box.left - margin;
    const y = bounds.top - box.top - margin;
    const W = Math.max(1, Math.ceil((bounds.width + margin * 2) * dpr));
    const H = Math.max(1, Math.ceil((bounds.height + margin * 2) * dpr));
    // (the size the texture really has: stretched to the block's own, the type
    // would shift a little as it hands over to the DOM text)
    const w = W / dpr;
    const h = H / dpr;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    const originX = bounds.left - margin;
    const originY = bounds.top - margin;
    const { left: textLeft, right: textRight } = paintText(ctx, el, { originX, originY, dpr });

    if (!block.texture) block.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, block.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    block.rect = [x, y, w, h];
    block.em = em;
    block.text = Number.isFinite(textLeft) ? [textLeft / w, textRight / w] : [0, 1];
  }

  /** The DOM text's share of each block: solid once revealed, hidden before. */
  apply() {
    for (const block of this.blocks) {
      const p = Math.min(1, Math.max(0, block.shown));
      const hidden = p <= 0;
      if (hidden !== block.hidden) {
        block.hidden = hidden;
        block.el.style.visibility = hidden ? "hidden" : "";
      }
      // without the overlay (context lost), the DOM text simply appears
      const solid = this.lost || !block.texture ? (p > 0.5 ? 1 : 0) : smoothstep(0.93, 1, p);
      if (solid !== block.solid) {
        block.solid = solid;
        for (const child of block.el.children) child.style.filter = solid >= 1 ? "" : `opacity(${solid.toFixed(3)})`;
      }
    }
  }

  frame(tickerTime, deltaTime, tickerFrame) {
    const now = frameNow(tickerFrame);
    this.advance(this.last ? Math.min(0.1, (now - this.last) / 1000) : 0);
    this.last = now;
    // (a block wanted before its idle moment came)
    for (const block of this.blocks) {
      if (block.stale && this.wanted(block)) this.raster(block, this.stage.getBoundingClientRect(), this.dpr);
    }
    this.apply();
    if (this.lost || !this.view || !this.linked()) return;
    const drawing = this.blocks.filter((b) => {
      const p = b.shown;
      return b.texture && p > 0.001 && p < 1;
    });
    if (!drawing.length && !this.drewLast) return;
    this.drewLast = drawing.length > 0;

    const gl = this.gl;
    const time = (now - this.start) / 1000;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!drawing.length) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const t = this.type;
    const u = t.uniforms;
    gl.useProgram(t.program);
    gl.uniform2fv(u.uView, this.view);
    gl.uniform1f(u.uTime, time);
    gl.uniform1f(u.uDistortionStrength, this.distortion);
    gl.uniform1i(u.uText, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.quad);
    for (const block of drawing) {
      gl.uniform4fv(u.uRect, block.rect);
      gl.uniform2f(u.uResolution, block.rect[2], block.rect[3]);
      gl.uniform1f(u.uSeed, block.seed);
      gl.uniform1f(u.uEm, block.em);
      gl.uniform2fv(u.uSpan, block.text);
      gl.uniform1f(u.uProgress, Math.min(1, block.shown));
      gl.bindTexture(gl.TEXTURE_2D, block.texture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  dispose() {
    if (this.disposed) return;
    this.setActive(false);
    this.disposed = true;
    this.cancelIdle?.();
    this.resizeObserver.disconnect();
    document.fonts?.removeEventListener?.("loadingdone", this.onFonts);
    const gl = this.gl;
    for (const block of this.blocks) {
      for (const child of block.el.children) child.style.filter = "";
      block.el.style.visibility = "";
      if (block.texture) gl.deleteTexture(block.texture);
    }
    if (gl) {
      this.buffers.forEach((b) => gl.deleteBuffer(b));
      gl.deleteVertexArray(this.quad);
      gl.deleteProgram(this.type.program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
    this.canvas.remove();
  }
}
