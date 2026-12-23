// The entry loader's shader, drawn in a worker on an OffscreenCanvas
// (reveal.js, IntroReveal). Its WebGL context, its compile and its every frame
// happen here, off the page's main thread: while the page loads, the GPU
// process is busy rastering it, and any WebGL call on the main thread that has
// to wait for an answer (creating a context does) froze the page - and the
// loader with it - for up to a second and a half. Here only this thread waits,
// and the atmosphere keeps moving whatever the page is doing.
//
// It draws exactly what three.js drew on the main thread: the same shaders
// under three's WebGL2 prefix, one full-screen pass, blended as a transparent
// material over a cleared (transparent) canvas, at the same drawing-buffer size.
//
// Messages in:  { type: "init", canvas, uniforms, flowSpeed, size }
//               { type: "size", size: { width, height, ratio } }
//               { type: "set", values: { uGather?, uOpen? } }
// Messages out: { type: "context" } (it has its context: the GPU has caught up
//               with the page, gpuSettled.js) | { type: "ready" } | { type: "fail" }
//               | { type: "lost" }
import { vertexShader, fragmentShader } from "./shader";

const VERTEX_PREFIX = `#version 300 es
#define attribute in
#define varying out
precision highp float;
precision highp int;
in vec3 position;
`;
const FRAGMENT_PREFIX = `#version 300 es
#define varying in
precision highp float;
precision highp int;
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
`;

const nextFrame =
  typeof self.requestAnimationFrame === "function"
    ? (fn) => self.requestAnimationFrame(fn)
    : (fn) => setTimeout(fn, 16);

let canvas = null;
let gl = null;
let program = null;
let locations = null;
let parallel = null;
let lost = false;
let flowSpeed = 0.05;
let size = null; // the size to apply on the next frame
let clock = 0;
let lastTick = 0;
const uniforms = {};

function fail() {
  postMessage({ type: "fail" });
  close();
}

function init(data) {
  canvas = data.canvas;
  flowSpeed = data.flowSpeed;
  Object.assign(uniforms, data.uniforms);
  size = data.size;
  gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return fail();
  postMessage({ type: "context" });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    postMessage({ type: "lost" });
  });

  program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_PREFIX + vertexShader],
    [gl.FRAGMENT_SHADER, FRAGMENT_PREFIX + fragmentShader],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(program, 0, "position");
  gl.linkProgram(program);
  parallel = gl.getExtension("KHR_parallel_shader_compile");

  // one triangle over the whole screen
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // a transparent material, normal blending (as three.js set it up)
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  nextFrame(frame);
}

// true once the program can be used; asked only when the driver says it has
// finished (where it can say so), so nothing here waits on the compile either
function linked() {
  if (locations) return true;
  if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    fail();
    return false;
  }
  locations = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    locations[name] = gl.getUniformLocation(program, name);
  }
  gl.useProgram(program);
  postMessage({ type: "ready" });
  return true;
}

function setUniform(name, value) {
  const at = locations[name];
  if (!at) return;
  if (typeof value === "number") gl.uniform1f(at, value);
  else if (value.length === 2) gl.uniform2fv(at, value);
  else gl.uniform3fv(at, value);
}

function frame() {
  if (!gl) return;
  nextFrame(frame);
  if (lost || !linked()) return;
  const now = performance.now();
  // the flow clock: real frame time, capped, so a stall never makes it jump
  if (lastTick) clock += Math.min(now - lastTick, 100);
  lastTick = now;
  if (size) {
    // (three.js: canvas and drawing buffer floored, at the given pixel ratio)
    canvas.width = Math.max(1, Math.floor(size.width * size.ratio));
    canvas.height = Math.max(1, Math.floor(size.height * size.ratio));
    uniforms.uSize = [canvas.width, canvas.height];
    size = null;
  }
  uniforms.uTime = (clock / 1000) * (flowSpeed / 0.05);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT);
  for (const name in uniforms) setUniform(name, uniforms[name]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

self.onmessage = ({ data }) => {
  if (data.type === "init") init(data);
  else if (data.type === "size") size = data.size;
  else if (data.type === "set") Object.assign(uniforms, data.values);
};
