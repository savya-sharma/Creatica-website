// Light that never moves, computed once on the CPU from the analytic field
// instead of every frame on the GPU:
//
//   ground light - a texture over the near meadow: R = visibility of the key
//     light, G = visibility of the low sun, B = ambient occlusion. Rocks
//     cast soft shadows (ray vs. each rock's ellipsoid, the penumbra widening
//     with distance from the caster) and darken the ground at their feet.
//     Bushes join them as softer casters (`shade` < 1: foliage lets light
//     through), so the soil and grass around a bush sit in its contact shade.
//     The low sun's shadows stretch long toward the camera. (The meadow's
//     own undulations are left out on purpose: at a 9 degree sun they would
//     dapple the whole basin and lose the backlit glow the scene is built
//     on.) The terrain, grass, seed heads and rock bases all read it, so a
//     rock's shadow falls across the blades as well as the soil - without
//     shadow maps or a single extra draw call.
//   noise - a small tiling value-noise texture (two independent channels)
//     that drives the wind, cloud shadows and mist cheaply, also in vertex
//     shaders.

import * as THREE from "three";
import { KEY_DIRECTION, SUN_DIRECTION } from "./config.js";
import { NEAR_SIZE } from "./field.js";
import { createRandom } from "./noise.js";

const normalize = ([x, y, z]) => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Soft visibility of light direction L from point p past one rock, treated
 * as its yawed ellipsoid (in the rock's unit-sphere space).
 */
function rockVisibility(rock, cy, p, L) {
  const c = Math.cos(rock.yaw);
  const s = Math.sin(rock.yaw);
  const ax = rock.sx * 0.8;
  const ay = rock.sy * 0.92;
  const az = rock.sz * 0.8;
  // into the rock's frame (inverse yaw), then unit-sphere space
  const dx = p[0] - rock.x;
  const dy = p[1] - cy;
  const dz = p[2] - rock.z;
  const qx = (c * dx - s * dz) / ax;
  const qy = dy / ay;
  const qz = (s * dx + c * dz) / az;
  let lx = (c * L[0] - s * L[2]) / ax;
  let ly = L[1] / ay;
  let lz = (s * L[0] + c * L[2]) / az;
  const ll = Math.hypot(lx, ly, lz);
  lx /= ll;
  ly /= ll;
  lz /= ll;
  const q2 = qx * qx + qy * qy + qz * qz;
  if (q2 < 1) return 0;
  const t = -(qx * lx + qy * ly + qz * lz);
  if (t <= 0) return 1;
  const dmin = Math.sqrt(Math.max(q2 - t * t, 0));
  const w = 0.05 + 0.07 * t;
  return smooth(1 - w, 1 + w * 0.6, dmin);
}

/** Ambient occlusion of the ground around a rock (1 = open sky). */
function rockOcclusion(rock, cy, p) {
  const c = Math.cos(rock.yaw);
  const s = Math.sin(rock.yaw);
  const dx = p[0] - rock.x;
  const dz = p[2] - rock.z;
  const qx = (c * dx - s * dz) / rock.sx;
  const qy = (p[1] - cy) / rock.sy;
  const qz = (s * dx + c * dz) / rock.sz;
  const d = Math.sqrt(qx * qx + qy * qy * 0.5 + qz * qz);
  return 1 - 0.62 * Math.pow(smooth(1.5, 0.75, d), 1.4);
}

/**
 * @param grid - createHeightGrid() over the near terrain
 * @param rocks - rockLayout(), plus any soft casters ({ ...rock, shade })
 * @param resolution - texels a side
 */
export function* bakeGroundLight(grid, rocks, resolution) {
  const size = NEAR_SIZE;
  const half = size / 2;
  const n = resolution;
  const texel = size / n;
  const key = new Float32Array(n * n).fill(1);
  const sun = new Float32Array(n * n).fill(1);
  const ao = new Float32Array(n * n).fill(1);
  const ground = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      ground[j * n + i] = grid.height(-half + (i + 0.5) * texel, -half + (j + 0.5) * texel);
    }
  }
  yield;

  const keyDir = normalize(KEY_DIRECTION);
  const sunDir = normalize(SUN_DIRECTION);
  const p = [0, 0, 0];

  // rocks: visit only the texels each rock can affect
  for (const rock of rocks) {
    const groundY = grid.height(rock.x, rock.z);
    const cy = groundY - rock.sink * rock.sy;
    const top = rock.sy * (1 - rock.sink) + 0.3;
    const reach = Math.max(rock.sx, rock.sz) * 1.9;
    const shade = rock.shade ?? 1;
    const lights = [
      [keyDir, key],
      [sunDir, sun],
    ];
    for (const [L, out] of lights) {
      // the shadow stretches away from the light, up to top / tan(elevation)
      const len = Math.min(40, top / Math.max(L[1], 0.05)) * Math.hypot(L[0], L[2]);
      const fx = -L[0] / Math.hypot(L[0], L[2]);
      const fz = -L[2] / Math.hypot(L[0], L[2]);
      const xs = [rock.x - reach, rock.x + reach, rock.x + fx * len - reach, rock.x + fx * len + reach];
      const zs = [rock.z - reach, rock.z + reach, rock.z + fz * len - reach, rock.z + fz * len + reach];
      const i0 = Math.max(0, Math.floor((Math.min(...xs) + half) / texel));
      const i1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + half) / texel));
      const j0 = Math.max(0, Math.floor((Math.min(...zs) + half) / texel));
      const j1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + half) / texel));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * n + i;
          p[0] = -half + (i + 0.5) * texel;
          p[1] = ground[k] + 0.12;
          p[2] = -half + (j + 0.5) * texel;
          const v = 1 - shade * (1 - rockVisibility(rock, cy, p, L));
          if (v < out[k]) out[k] = v;
        }
      }
    }
    const r = Math.max(rock.sx, rock.sz) * 1.9;
    const i0 = Math.max(0, Math.floor((rock.x - r + half) / texel));
    const i1 = Math.min(n - 1, Math.ceil((rock.x + r + half) / texel));
    const j0 = Math.max(0, Math.floor((rock.z - r + half) / texel));
    const j1 = Math.min(n - 1, Math.ceil((rock.z + r + half) / texel));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * n + i;
        p[0] = -half + (i + 0.5) * texel;
        p[1] = ground[k];
        p[2] = -half + (j + 0.5) * texel;
        ao[k] *= 1 - shade * (1 - rockOcclusion(rock, cy, p));
      }
    }
    yield;
  }

  // the land's own occlusion: ground lying below its surroundings' mean
  // height sees less sky (hollows, the feet of slopes, gullies), at the
  // scale of a fold and of a hillside
  for (const [metres, strength] of [[2.5, 0.5], [9, 0.16]]) {
    yield;
    const mean = blur(ground, n, Math.max(1, Math.round(metres / texel)));
    yield;
    for (let k = 0; k < n * n; k++) {
      const hollow = mean[k] - ground[k];
      ao[k] *= 1 - Math.min(0.55, Math.max(0, hollow * strength)) + Math.min(0, hollow * strength) * -0.12;
    }
  }

  const data = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    data[k * 4] = Math.round(key[k] * 255);
    data[k * 4 + 1] = Math.round(sun[k] * 255);
    data[k * 4 + 2] = Math.round(Math.min(1, 0.36 + 0.64 * ao[k]) * 255);
    data[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return {
    texture,
    rect: new THREE.Vector4(-half, -half, 1 / size, 1 / size),
  };
}

/** Box blur of an n x n field, radius r texels, clamped at the edges. */
function blur(source, n, r) {
  const pass = (from) => {
    // along rows, writing transposed: twice gives both axes
    const to = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      const at = (i) => from[j * n + Math.min(n - 1, Math.max(0, i))];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) {
        to[i * n + j] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return to;
  };
  return pass(pass(source));
}

/** Tiling value-noise fBm, two independent channels (R, G), 0..1. */
export function createNoiseTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const channel = (seed) => {
    const random = createRandom(seed);
    const out = new Float32Array(size * size);
    let amp = 1;
    for (const cells of [4, 8, 16, 32]) {
      const lattice = Float32Array.from({ length: cells * cells }, () => random());
      const at = (i, j) => lattice[((j + cells) % cells) * cells + ((i + cells) % cells)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells;
          const fy = (y / size) * cells;
          const i = Math.floor(fx);
          const j = Math.floor(fy);
          let tx = fx - i;
          let ty = fy - j;
          tx = tx * tx * (3 - 2 * tx);
          ty = ty * ty * (3 - 2 * ty);
          const a = at(i, j) + (at(i + 1, j) - at(i, j)) * tx;
          const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * tx;
          out[y * size + x] += (a + (b - a) * ty) * amp;
        }
      }
      amp *= 0.5;
    }
    // stretch to the full range
    let min = Infinity;
    let max = -Infinity;
    for (const v of out) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    for (let k = 0; k < out.length; k++) out[k] = (out[k] - min) / (max - min);
    return out;
  };
  const r = channel(5);
  const g = channel(19);
  for (let k = 0; k < size * size; k++) {
    data[k * 4] = Math.round(r[k] * 255);
    data[k * 4 + 1] = Math.round(g[k] * 255);
    data[k * 4 + 2] = 0;
    data[k * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
