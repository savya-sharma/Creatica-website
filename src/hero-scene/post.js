// The image pipeline: the scene is drawn in linear HDR (half float, MSAA in
// the target itself), then finished in one composite. Three effects, all
// derived from the same small set of blurred copies:
//
//   bloom   - a soft-knee bright pass, blurred down and back up a mip chain
//             (13-tap down, tent up: wide, smooth, never boxy). Only light
//             that is truly brighter than the landscape passes the knee, so
//             the formation and the low sun glow and nothing else does.
//   shafts  - the same bright pass smeared away from the sun on screen, at
//             quarter resolution: whatever stands before the sun (a ridge, a
//             shrub) parts the light. Skipped when the sun is out of view.
//   grade   - filmic tone mapping (the renderer's), a gentle contrast curve,
//             cool shadows against warm lights, dither against sky banding.
//
// Materials write plain linear colour into the target (three applies tone
// mapping and sRGB only when drawing to the screen), so blending happens in
// linear light and everything is tone mapped exactly once. Without float
// render targets `supported` is false and the scene draws straight to the
// screen, where the same materials tone map themselves.

import * as THREE from "three";
import { compileQuietly } from "../lib/gpuCompile.js";

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel; // of the source
uniform float uFirst; // 1 = the bright pass
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
vec3 tap(vec2 o) { return min(texture2D(tSource, vUv + o * uTexel).rgb, vec3(24.0)); }
// a lone bright pixel (a particle glint) is weighed down by its own
// brightness, so it glows steadily instead of flickering
vec4 box(vec3 a, vec3 b, vec3 c, vec3 d) {
  vec3 m = (a + b + c + d) * 0.25;
  float w = uFirst > 0.5 ? 1.0 / (1.0 + max(m.r, max(m.g, m.b))) : 1.0;
  return vec4(m * w, w);
}
void main() {
  vec3 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
  vec3 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0)), f = tap(vec2(2.0, 0.0));
  vec3 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
  vec3 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
  vec4 sum = box(j, k, l, m) * 0.5 + (box(a, b, d, e) + box(b, c, e, f) + box(d, e, g, h) + box(e, f, h, i)) * 0.125;
  vec3 col = sum.rgb / sum.a;
  if (uFirst > 0.5) {
    float peak = max(col.r, max(col.g, col.b));
    float soft = clamp(peak - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    col *= max(soft, peak - uThreshold) / max(peak, 1e-4);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec4 o = uTexel.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
  vec3 s = texture2D(tSource, vUv - o.xy).rgb + texture2D(tSource, vUv + o.xy).rgb
         + texture2D(tSource, vUv - o.zy).rgb + texture2D(tSource, vUv + o.zy).rgb;
  s += 2.0 * (texture2D(tSource, vUv - o.wy).rgb + texture2D(tSource, vUv + o.wy).rgb
            + texture2D(tSource, vUv - o.xw).rgb + texture2D(tSource, vUv + o.xw).rgb);
  s += 4.0 * texture2D(tSource, vUv).rgb;
  gl_FragColor = vec4(s * uWeight / 16.0, 1.0);
}
`;

const SHAFT_FRAG = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uSun; // on screen, in uv
uniform float uAspect;
varying vec2 vUv;
// only sunlight, which is warm, makes rays: the beads' white and violet does not
vec3 sunlit(vec2 p) {
  vec3 c = texture2D(tSource, p).rgb;
  return c * smoothstep(0.03, 0.22, (c.r - c.b) / max(c.r, 1e-4));
}
void main() {
  vec2 step = (uSun - vUv) * (0.85 / 24.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 p = vUv + step * jitter;
  vec3 sum = vec3(0.0);
  float w = 1.0, total = 0.0;
  for (int i = 0; i < 24; i++) {
    sum += sunlit(p) * w;
    total += w;
    w *= 0.93;
    p += step;
  }
  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
  gl_FragColor = vec4(min(sum / total, vec3(3.0)) * exp(-dot(d, d) * 1.5), 1.0);
}
`;

const FINISH_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform float uBloom;
uniform float uShafts;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uShadowTint;
uniform vec3 uLightTint;
varying vec2 vUv;
void main() {
  vec3 col = texture2D(tScene, vUv).rgb;
  col += texture2D(tBloom, vUv).rgb * uBloom;
  col += texture2D(tShafts, vUv).rgb * uShafts;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  // the grade, on display-linear colour: contrast pivots on middle grey in
  // log space (no crushed blacks, no clipped lights), then a split tone
  vec3 c = clamp(gl_FragColor.rgb, 0.0, 1.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation);
  c = 0.18 * pow(max(c, 1e-5) / 0.18, vec3(uContrast));
  // (a soft shoulder brings the lifted lights back under 1)
  c = mix(c, 1.0 - exp(-(c - 0.6) / 0.4) * 0.4, step(0.6, c));
  c *= mix(uShadowTint, uLightTint, smoothstep(0.02, 0.5, l));
  gl_FragColor.rgb = c;
  #include <colorspace_fragment>
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor.rgb += (n - 0.5) / 255.0;
}
`;

export function createPost(renderer, quality) {
  const gl = renderer.getContext();
  const supported = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  if (!supported) return { supported, target: null, tuning: null, setSize() {}, render() {}, dispose() {} };

  const half = { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false };
  const target = new THREE.WebGLRenderTarget(1, 1, { ...half, depthBuffer: true, samples: quality.msaa });
  const mips = Array.from({ length: quality.bloomMips }, () => new THREE.WebGLRenderTarget(1, 1, half));
  const shafts = quality.shafts ? new THREE.WebGLRenderTarget(1, 1, half) : null;
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;

  const material = (name, fragmentShader, uniforms, extra) =>
    new THREE.ShaderMaterial({ name, vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
  const down = material("hero-post-down", DOWN_FRAG, {
    tSource: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uFirst: { value: 0 },
    uThreshold: { value: 3 },
    uKnee: { value: 0.35 },
  });
  const up = material(
    "hero-post-up",
    UP_FRAG,
    { tSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true },
  );
  const shaft = material("hero-post-shafts", SHAFT_FRAG, {
    tSource: { value: null },
    uSun: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
  });
  const finish = material("hero-post-finish", FINISH_FRAG, {
    tScene: { value: target.texture },
    tBloom: { value: mips[0].texture },
    tShafts: { value: black },
    uBloom: { value: 0.2 },
    uShafts: { value: 0 },
    uContrast: { value: 1.42 },
    uSaturation: { value: 1.14 },
    uShadowTint: { value: new THREE.Color(0.94, 0.95, 1.1) },
    uLightTint: { value: new THREE.Color(1.03, 1.0, 0.975) },
  });
  const tuning = { shafts: 2 };

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(geometry, finish);
  quad.frustumCulled = false;
  scene.add(quad);
  const sun = new THREE.Vector4();

  function draw(mat, to) {
    quad.material = mat;
    renderer.setRenderTarget(to);
    renderer.render(scene, camera);
  }

  function setSize(width, height) {
    target.setSize(width, height);
    mips.forEach((mip, i) => mip.setSize(Math.max(1, width >> (i + 1)), Math.max(1, height >> (i + 1))));
    shafts?.setSize(Math.max(1, width >> 2), Math.max(1, height >> 2));
    shaft.uniforms.uAspect.value = width / height;
  }

  /** From the drawn `target` to the screen. */
  function render(viewCamera, sunDir) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    let source = target;
    for (let i = 0; i < mips.length; i++) {
      down.uniforms.tSource.value = source.texture;
      down.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      draw(down, mips[i]);
      source = mips[i];
    }

    // the sun on screen; its shafts fade out as it leaves the frame
    let strength = 0;
    if (shafts) {
      sun.set(sunDir.x, sunDir.y, sunDir.z, 0).applyMatrix4(viewCamera.matrixWorldInverse).applyMatrix4(viewCamera.projectionMatrix);
      if (sun.w > 0) {
        const x = sun.x / sun.w;
        const y = sun.y / sun.w;
        strength = Math.max(0, 1 - Math.max(0, Math.max(Math.abs(x), Math.abs(y)) - 0.8) / 0.7);
        if (strength > 0) {
          shaft.uniforms.uSun.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
          shaft.uniforms.tSource.value = mips[Math.min(1, mips.length - 1)].texture;
          draw(shaft, shafts);
        }
      }
    }
    finish.uniforms.tShafts.value = strength > 0 ? shafts.texture : black;
    finish.uniforms.uShafts.value = strength * tuning.shafts;

    for (let i = mips.length - 1; i > 0; i--) {
      up.uniforms.tSource.value = mips[i].texture;
      up.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
      up.uniforms.uWeight.value = 0.85;
      draw(up, mips[i - 1]);
    }
    draw(finish, null);
    renderer.autoClear = autoClear;
  }

  /** Compiles the passes (each for the kind of target it draws to). */
  async function compile() {
    const jobs = [[down, mips[0]], [up, mips[0]], [finish, null]];
    if (shafts) jobs.push([shaft, shafts]);
    const pending = [];
    for (const [mat, to] of jobs) {
      quad.material = mat;
      renderer.setRenderTarget(to);
      pending.push(compileQuietly(renderer, scene, camera));
    }
    renderer.setRenderTarget(null);
    await Promise.all(pending);
  }

  function dispose() {
    for (const item of [target, ...mips, shafts, black, down, up, shaft, finish, geometry]) item?.dispose();
  }

  return { supported, target, setSize, render, compile, dispose, tuning, uniforms: { down: down.uniforms, finish: finish.uniforms } };
}
