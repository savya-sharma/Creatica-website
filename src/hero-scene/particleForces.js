// The cursor stirring the formation, as if it were a cloud afloat in space.
//
// How it works. A bead's place (its target: the shape, its slow drift, the
// approach) is always computed fresh in the formation's own vertex shader and
// never altered. What the cursor does to it is kept apart, as an offset and a
// velocity per bead, in a pair of small textures on the GPU. Once a frame the
// same vertex shader runs in a second build (FORCES_STEP) that draws each bead
// as one pixel into those textures, at the bead's own texel. The visible build
// adds the offset to the place. So a bead keeps its identity and its target
// through any disturbance, and always settles back exactly there.
//
// The forces. A moving cursor sets the medium around it flowing: outward, in
// depth as well as across the screen, along with the cursor in its path and
// back round its sides (a pair of eddies), all of it stirred by curl noise. The
// beads nearby are taken up by that flow, the more so the nearer they are. How
// strong and how wide it is follows the cursor's speed; a resting cursor
// moves nothing, and the shape stays whole beneath it. After that a bead is on
// its own: it coasts, its path bent by eddies, while a critically damped spring
// brings it home soon, without ever swinging past. No bead strays farther than its
// own limit (settings.reach, a little different for each): the shape stays
// recognisable, opened round the cursor. A few are held more loosely.
//
// The cursor is the stretch it covered since the last frame, seen from the
// camera and measured at each bead's own depth, so a fast stroke leaves no gaps.
// Coupling and spring are solved exactly over the step, not approximated: the
// motion is the same at any frame rate, and stable at any setting.

import * as THREE from "three";
import { PARTICLE_FORCES } from "./config.js";
import { compileQuietly } from "../lib/gpuCompile.js";

const WIDTH = 256;
const REST = 0.004; // a flow weaker than this is none
const MOST_STEPS = 5; // a fast stroke is taken in shorter ones, up to this many a frame
const LONGEST_STEP = 1 / 15; // s: after a stall the beads go on, they don't leap

// shared by both builds: where the last offsets and velocities are read
export const FORCES_GLSL = /* glsl */ `
uniform float uForces; // 1 while there are offsets to add
uniform highp sampler2D tOffset;
vec3 forceOffset() {
  if (uForces < 0.5) return vec3(0.0);
  return texelFetch(tOffset, ivec2(gl_VertexID % ${WIDTH}, gl_VertexID / ${WIDTH}), 0).xyz;
}
#ifdef FORCES_STEP
uniform highp sampler2D tVelocity;
uniform vec3 uEye;
uniform vec3 uRayFrom;   // through the cursor a frame ago, and now
uniform vec3 uRayTo;
uniform vec3 uHeading;   // the way it moves, in the world; up to 1 long
uniform vec4 uStir;      // strength 0..1, radius (m), flow (m/s), coupling (1/s)
uniform vec4 uFlow;      // of the flow: outward, in depth, eddies, turbulence
uniform vec4 uReturn;    // homing (1/s), homing of the loose, their share, bending (1/s)
uniform float uRough;    // how differently the beads are moved, 0 as one .. 1
uniform float uReach;    // how far a bead may stray, m
uniform float uForceDt;
uniform float uForceRows;
varying vec3 vOffset;
varying vec3 vVelocity;
void stepForces(vec3 target, vec4 s) {
  ivec2 texel = ivec2(gl_VertexID % ${WIDTH}, gl_VertexID / ${WIDTH});
  vec3 offset = texelFetch(tOffset, texel, 0).xyz;
  vec3 velocity = texelFetch(tVelocity, texel, 0).xyz;
  vec3 at = target + offset;
  float loose = smoothstep(1.0 - uReturn.z, 1.0, s.w);
  float limit = uReach * mix(0.92, 0.7 + 0.45 * s.x, uRough) * (1.0 + 0.6 * loose);
  vec3 eddy = curl(at * 0.42 + s.xyz * 0.12 * uRough, uTime * 0.35);

  // taken up by the flow round the cursor
  if (uStir.x > 0.0) {
    vec3 from = at - uEye;
    vec3 a = uRayFrom * dot(from, uRayFrom);
    vec3 b = uRayTo * dot(from, uRayTo);
    vec3 stretch = b - a;
    float along = clamp(dot(from - a, stretch) / max(dot(stretch, stretch), 1e-6), 0.0, 1.0);
    vec3 aside = from - a - stretch * along;
    // (no two beads feel quite the same reach: the edge of the disturbance is
    // ragged and soft, never a circle)
    float reach = uStir.y * (mix(0.95, 0.72 + 0.4 * s.x, uRough) + 0.3 * eddy.x);
    float gap = length(aside);
    float near = max(1.0 - gap * gap / (reach * reach), 0.0);
    near *= near;
    if (near > 0.0) {
      // the near side feels it more than the far side
      float depth = clamp(dot(at - uCenter, uRayTo) / 2.4, -1.0, 1.0);
      vec3 n = normalize(aside + (s.zxy - 0.5) * 0.25 * uRough);
      vec3 side = cross(uRayTo, n);
      // one already carried off is not driven ever farther but mixed back in:
      // however long it is stirred, the cloud stays a cloud
      float strayed = smoothstep(0.4, 1.1, length(offset) / limit);
      // nothing at the cursor itself, most of it part of the way out: the shape
      // stretches round it, where a push equal right up to it would tear it open
      float open = mix(smoothstep(0.0, 0.7, gap / reach) * 1.25, 1.0, uRough);
      vec3 flow = n * open * uFlow.x * (1.0 - 0.5 * strayed) - offset / limit * strayed * 0.4
        + uRayTo * uFlow.y * (0.6 * depth + 1.5 * mix(eddy.z * 0.5, s.y - 0.5, uRough))
        + (uHeading * near - side * dot(uHeading, side) * (1.0 - near) + side * 0.25 * open) * uFlow.z
        + eddy * uFlow.w;
      flow *= uStir.x * uStir.z * mix(1.0, 0.7 + 0.6 * s.z, uRough) * (1.0 + 0.4 * loose);
      flow /= 1.0 + length(flow) / (1.6 * uStir.z); // (none is flung out of sight)
      // a long stretch passes each bead in one step: it counts for as long as
      // the cursor was really near it
      float passing = 2.0 * reach / (2.0 * reach + length(stretch));
      float taken = 1.0 - exp(-uForceDt * uStir.w * near * passing * mix(1.0, 0.5, depth * 0.5 + 0.5) * smoothstep(0.0, 0.25, uStir.x));
      velocity += (flow - velocity) * taken;
    }
  }

  // eddies bend its path while it is fast; they never speed it up, so all of it
  // dies down, and they leave the last of the way home alone
  float speed = length(velocity);
  if (speed > 1e-4) {
    vec3 bent = velocity + cross(eddy, velocity) * uReturn.w * speed / (speed + 2.0) * uForceDt;
    velocity = bent * (speed / length(bent));
  }

  // the nearer its limit, the less it can move outward: it slows, it never hits
  float far = length(offset);
  if (far > 1e-4) {
    vec3 out1 = offset / far;
    velocity -= out1 * max(dot(velocity, out1), 0.0) * smoothstep(0.35, 1.0, far / limit);
  }

  // home again: the exact path of a critically damped spring
  float homing = mix(uReturn.x * mix(1.0, 0.8 + 0.4 * s.y, uRough), uReturn.y, loose);
  float decay = exp(-homing * uForceDt);
  vec3 pull = velocity + homing * offset;
  vOffset = (offset + pull * uForceDt) * decay;
  vVelocity = (velocity - homing * pull * uForceDt) * decay;
  vOffset *= min(1.0, 1.1 * limit / max(length(vOffset), 1e-4)); // (after a long frame)
  gl_PointSize = 1.0;
  gl_Position = vec4((vec2(texel) + 0.5) / vec2(${WIDTH}.0, uForceRows) * 2.0 - 1.0, 0.0, 1.0);
}
#endif
`;

const STEP_FRAG = /* glsl */ `
layout(location = 0) out vec4 offsetOut;
layout(location = 1) out vec4 velocityOut;
varying vec3 vOffset;
varying vec3 vVelocity;
void main() {
  offsetOut = vec4(vOffset, 1.0);
  velocityOut = vec4(vVelocity, 1.0);
}
`;

/**
 * @param geometry the formation's beads; @param vertexShader its vertex shader
 *   (which includes FORCES_GLSL); @param uniforms its uniforms, shared as they are
 */
export function createParticleForces({ geometry, vertexShader, uniforms }) {
  const settings = { ...PARTICLE_FORCES };
  const count = geometry.getAttribute("position").count;
  const rows = Math.ceil(count / WIDTH);
  let gpu = null; // the textures and the pass
  let quiet = Infinity; // seconds since the last stir
  let speed = 0; // the cursor's, m/s at the formation: quick to rise, slower to fall
  const last = new THREE.Vector2(); // where the cursor was a frame ago
  let seen = false;
  const heading = new THREE.Vector3(); // its velocity, smoothed
  const eye = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const moved = new THREE.Vector3();
  const start = new THREE.Vector3(); // this frame's stroke
  const end = new THREE.Vector3();
  let stroke = 0; // its length at the formation, m

  const create = (renderer) => {
    const target = () =>
      new THREE.WebGLRenderTarget(WIDTH, rows, {
        count: 2,
        // (halves are too coarse for the last, slowest part of the way home)
        type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: false,
        generateMipmaps: false,
      });
    const own = {
      tOffset: { value: null },
      tVelocity: { value: null },
      uEye: { value: eye },
      uRayFrom: { value: from },
      uRayTo: { value: to },
      uHeading: { value: new THREE.Vector3() },
      uStir: { value: new THREE.Vector4() },
      uFlow: { value: new THREE.Vector4() },
      uReturn: { value: new THREE.Vector4() },
      uRough: { value: 1 },
      uReach: { value: 0 },
      uForceDt: { value: 0 },
      uForceRows: { value: rows },
    };
    const material = new THREE.ShaderMaterial({
      name: "hero-vortex-forces",
      glslVersion: THREE.GLSL3,
      defines: { FORCES_STEP: 1 },
      vertexShader,
      fragmentShader: STEP_FRAG,
      uniforms: { ...uniforms, ...own },
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(points);
    return { read: target(), write: target(), own, material, scene, fresh: true };
  };

  // one step on the GPU: from the last textures into the other pair
  const run = (renderer, camera, dt) => {
    const { own } = gpu;
    const previous = renderer.getRenderTarget();
    if (gpu.fresh) {
      const gl = renderer.getContext();
      for (const target of [gpu.read, gpu.write]) {
        renderer.setRenderTarget(target);
        for (const buffer of [0, 1]) gl.clearBufferfv(gl.COLOR, buffer, [0, 0, 0, 0]);
      }
      gpu.fresh = false;
    }
    own.uForceDt.value = dt;
    [own.tOffset.value, own.tVelocity.value] = gpu.read.textures;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(gpu.write);
    renderer.render(gpu.scene, camera);
    renderer.setRenderTarget(previous);
    renderer.autoClear = autoClear;
    [gpu.read, gpu.write] = [gpu.write, gpu.read];
    uniforms.tOffset.value = gpu.read.textures[0];
  };

  // the cursor's motion since the last frame, in the world. Only its own: what
  // the camera does beneath a resting cursor stirs nothing.
  const follow = (camera, pointer, calm, dt) => {
    const here = settings.enabled && pointer.over;
    if (!here || !seen) last.set(pointer.x, pointer.y);
    seen = here;
    eye.setFromMatrixPosition(camera.matrixWorld);
    const away = eye.distanceTo(uniforms.uCenter.value);
    end.set(pointer.x, -pointer.y, 0.5).unproject(camera).sub(eye).normalize();
    start.set(last.x, -last.y, 0.5).unproject(camera).sub(eye).normalize();
    last.set(pointer.x, pointer.y);
    moved.subVectors(end, start).multiplyScalar(away / dt);
    stroke = moved.length() * dt;
    heading.lerp(moved, 1 - Math.exp(-dt * 22));
    const now = moved.length();
    speed += (now - speed) * (1 - Math.exp(-dt * (now > speed ? 26 : 5)));
    return (1 - Math.exp(-speed / settings.quick)) * calm;
  };

  return {
    settings,
    /** Makes and compiles everything ahead, so that the first stir costs no pause. */
    async prepare(renderer, camera) {
      if (!settings.enabled || gpu) return;
      gpu = create(renderer);
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(gpu.write);
      const compiled = compileQuietly(renderer, gpu.scene, camera);
      renderer.setRenderTarget(previous);
      await compiled;
      if (gpu) run(renderer, camera, 0);
    },
    /**
     * Advances the beads by dt seconds. `pointer`: { x, y } in -1..1 (y down) and
     * `over`, whether it is on the scene. `calm`: 1 the cursor's full effect, 0
     * none. Costs nothing once every bead is home.
     */
    step(renderer, camera, pointer, calm, dt) {
      if (dt <= 0) return;
      const stir = follow(camera, pointer, calm, dt);
      const stirred = stir > REST;
      quiet = stirred ? 0 : quiet + dt;
      // (by then the slowest bead is within a hair of its place)
      if (quiet > 14 / Math.min(settings.homing * 0.8, settings.looseHoming)) {
        uniforms.uForces.value = 0;
        if (gpu) gpu.fresh = true;
        return;
      }
      gpu ??= create(renderer);
      const { own } = gpu;
      own.uHeading.value.copy(heading).multiplyScalar(1 / Math.max(heading.length(), settings.quick * 0.5));
      own.uStir.value.set(stirred ? stir : 0, settings.radius * (1 + settings.widen * stir), settings.flow, settings.coupling * (0.5 + 1.8 * stir));
      own.uFlow.value.set(settings.outward, settings.depth, settings.eddies, settings.turbulence);
      own.uReturn.value.set(settings.homing, settings.looseHoming, settings.loose, settings.bending);
      own.uRough.value = 1 - settings.smooth;
      own.uReach.value = settings.reach;
      // overlapping steps, so a stroke parts the beads evenly all along
      const steps = stirred ? Math.min(MOST_STEPS, Math.max(1, Math.ceil(stroke / (settings.radius * 0.35)))) : 1;
      for (let i = 0; i < steps; i++) {
        from.lerpVectors(start, end, i / steps).normalize();
        to.lerpVectors(start, end, (i + 1) / steps).normalize();
        run(renderer, camera, Math.min(dt, LONGEST_STEP) / steps);
      }
      uniforms.uForces.value = 1;
    },
    dispose() {
      gpu?.read.dispose();
      gpu?.write.dispose();
      gpu?.material.dispose();
      gpu = null;
    },
  };
}
