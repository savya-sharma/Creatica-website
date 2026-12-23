// The flash: light breaking out of the ring's opening, its torn, glowing rim
// racing outward until it covers every pixel. Behind the rim lies not white but
// the paper of the page that follows, so once it fills the screen the section
// is simply there, and only its words have to appear.
//
// One full-screen fragment shader on its own small canvas, over the scene and
// under the navigation: it has to cover the headings and the page too, which a
// pass in the scene's own pipeline could not. Everything about its shape follows
// from the timeline's values alone - no clock, no chance - so scrolling back
// runs exactly the same light in reverse. Nothing is drawn while it is dark.

import { whenIdle } from "@/lib/whenIdle";

const SCALE = 0.6; // of a CSS pixel: the light is soft, the page scales it up ...
const LONGEST = 1280; // ... and its longer side is never more than this, px

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uSpread; // 0 nothing .. 1 every pixel
uniform float uGlow;   // the light ahead of it, 0..1
uniform vec3 uPaper;
uniform float uSeed;
out vec4 color;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

void main() {
  // from the middle, half the height = 1
  float aspect = uSize.x / uSize.y;
  vec2 p = (gl_FragCoord.xy / uSize * 2.0 - 1.0) * vec2(aspect, 1.0);
  float away = length(p);
  vec2 dir = p / max(away, 1e-4);
  float flow = uSeed + uSpread * 1.6; // the rim changes as it travels

  // how far it reaches here: slow swells round the circle, never the same twice
  float reach = uSpread * (length(vec2(aspect, 1.0)) + 0.65) / 0.84;
  float swell = noise(dir * 1.3 + flow) * 0.65 + noise(dir * 3.1 - flow) * 0.35 - 0.5;
  // and torn sideways in rows, broad ones and hair-fine ones
  float grown = smoothstep(0.0, 0.7, reach);
  float tear = (noise(vec2(p.x * 1.2 + flow, p.y * 5.0)) - 0.5) * 0.2
    + (noise(vec2(p.x * 2.0 - flow, p.y * 19.0)) - 0.5) * 0.1
    + (noise(vec2(p.x * 2.5 + flow, p.y * 74.0)) - 0.5) * 0.045;
  float edge = away - reach * (1.0 + 0.3 * swell) - tear * grown * (0.35 + 0.65 * abs(dir.x));

  // the paper, behind a white rim of uneven width
  float rim = (0.045 + 0.12 * noise(vec2(p.x * 1.5 + 7.0 - flow, p.y * 8.0)) + 0.03 * noise(vec2(p.x * 2.0, p.y * 40.0))) * (0.3 + 0.7 * grown);
  float paper = smoothstep(rim, rim + 0.014, -edge);
  float solid = smoothstep(0.03, -0.02, edge) * smoothstep(0.0, 0.06, reach);

  // vapour ahead of it, drawn out in the same rows; its colours part a little
  float wisp = 0.6 + 0.8 * noise(vec2(p.x * 1.6 + flow, p.y * 28.0));
  float ahead = max(edge, 0.0);
  vec3 near = exp(-ahead / (vec3(0.105, 0.09, 0.13) * wisp * (0.45 + 0.55 * grown)));
  vec3 far = exp(-ahead / (vec3(0.36, 0.28, 0.44) * (0.5 + 0.5 * grown))) * vec3(0.4, 0.33, 0.46);
  vec3 light = (near * 0.9 + far * (1.0 - near)) * uGlow;

  vec3 lit = mix(light, mix(vec3(1.0), uPaper, paper), solid);
  color = vec4(lit, max(solid, max(light.r, max(light.g, light.b))));
}`;

/**
 * @param {HTMLElement} host   the canvas is added to it
 * @param {string[]} papers    one flash for each: the colour it opens onto (#rrggbb)
 */
export function createFlash(host, papers) {
  const canvas = document.createElement("canvas");
  canvas.className = "hero-flash";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);
  // animated by the timeline; never two at a time
  const states = papers.map(() => ({ spread: 0, glow: 0, opacity: 1 }));
  const colors = papers.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
  let gl = null;
  let program = null;
  let at = null; // the uniforms, found at the first drawing
  let shown = false;
  let drawn = "";

  const build = () => {
    gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) return;
    program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program); // (asked about only later: it compiles meanwhile)
    at = null;
    drawn = "";
  };

  const paint = ({ spread, glow }, paper, seed) => {
    if (!at) {
      gl.useProgram(program);
      at = Object.fromEntries(["uSize", "uSpread", "uGlow", "uPaper", "uSeed"].map((name) => [name, gl.getUniformLocation(program, name)]));
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.uSize, canvas.width, canvas.height);
    gl.uniform1f(at.uSpread, spread);
    gl.uniform1f(at.uGlow, glow);
    gl.uniform3fv(at.uPaper, paper);
    gl.uniform1f(at.uSeed, seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const draw = () => {
    const i = states.findIndex(({ spread, glow, opacity }) => opacity > 0.001 && (glow > 0.001 || spread > 0));
    const visible = i >= 0;
    if (visible !== shown) {
      shown = visible;
      canvas.style.visibility = visible ? "visible" : "hidden";
    }
    if (!visible) return;
    ensureBuilt(); // (wanted before the idle moment came)
    const { spread, glow, opacity } = states[i];
    if (!gl || gl.isContextLost()) {
      // no shader to be had: the plain colour, in time for the change beneath
      canvas.style.backgroundColor = papers[i];
      canvas.style.opacity = opacity * Math.min(1, spread * 1.25) ** 3;
      return;
    }
    canvas.style.opacity = opacity;
    const key = `${i} ${spread} ${glow}`; // (only its opacity changes while it fades)
    if (key === drawn) return;
    drawn = key;
    paint(states[i], colors[i], 3.7 + i * 11.3);
  };

  const resize = () => {
    const { innerWidth: w, innerHeight: h } = window;
    const k = Math.min(SCALE, LONGEST / Math.max(w, h, 1));
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    drawn = "";
  };

  const onLost = (event) => event.preventDefault();
  const onRestored = () => {
    canvas.style.backgroundColor = "";
    build();
    draw();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  // its context (and program) made in the page's first idle moment, not while
  // the page loads - it is only wanted at the end of the journey
  let built = false;
  let warm = 0;
  const ensureBuilt = () => {
    if (built) return;
    built = true;
    build();
    // drawn once ahead, unseen, so that its first moment costs no pause - once
    // the driver says the program is done (asked before that, the drawing
    // would wait for it on the main thread)
    const parallel = gl?.getExtension("KHR_parallel_shader_compile");
    const warmUp = () => {
      if (!gl || gl.isContextLost() || shown) return;
      if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
        warm = setTimeout(warmUp, 100);
        return;
      }
      paint({ spread: 0.5, glow: 1 }, colors[0], 0);
      drawn = "";
    };
    warm = setTimeout(warmUp, 1500);
  };
  const cancelBuild = whenIdle(ensureBuilt, 3000);
  resize();

  return {
    states,
    draw,
    resize,
    dispose() {
      cancelBuild();
      clearTimeout(warm);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
