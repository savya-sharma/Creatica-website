// Rock formations: seven geological archetypes (jointed tor blocks, eroded
// boulders, bedded slabs, a split boulder, fractured chunks, debris), each
// shaped from a superellipsoid by joint planes, cracks and erosion, built at
// three levels of detail. Every (archetype, detail) pair in use is one
// InstancedMesh for all its placements.
//
// Surface detail comes from real photographed texture maps (Poly Haven,
// CC0; see public/hero-scene/rock/README.md): a weathered granite set and a
// lichen-crusted set, each albedo + normal + packed AO/roughness/height.
// They are projected triplanar in world space (the rocks never move, so the
// texel density is the same on every rock whatever its scale), the normal
// maps whiteout-blended. Procedural variation only breaks up the tiling and
// grades the stone toward the scene's cool purple-grey.

import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ROCK_VARIANTS } from "./field.js";
import { createNoise3D, createRandom } from "./noise.js";
import { LIGHTING_GLSL, NOISE_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL } from "./glsl.js";
import { PALETTE, SCENE_LAYERS } from "./config.js";
import { loadPhotoTexture } from "./photoTexture.js";

const TEXTURE_BASE = "/hero-scene/rock/";

// archetype recipes: superellipsoid exponent (2 = round, higher = blockier),
// erosion, joint planes (count, how deep they cut, edge rounding), cracks,
// bedding grooves, and the height the shape is normalised to
const ARCHETYPES = [
  { name: "tor block", exponent: 2.7, lumps: 0.16, planes: 4, cut: 0.62, round: 0.09, cracks: 1, bedding: 0, height: 1 },
  { name: "eroded boulder", exponent: 2.2, lumps: 0.24, planes: 2, cut: 0.72, round: 0.14, cracks: 0, bedding: 0, height: 1 },
  { name: "bedded slab", exponent: 3.1, lumps: 0.1, planes: 3, cut: 0.66, round: 0.07, cracks: 0, bedding: 1, height: 0.72 },
  { name: "split boulder", exponent: 2.4, lumps: 0.15, planes: 3, cut: 0.7, round: 0.1, cracks: 2, bedding: 0, height: 1 },
  { name: "fractured chunk", exponent: 2.5, lumps: 0.08, planes: 7, cut: 0.56, round: 0.05, cracks: 1, bedding: 0, height: 0.95 },
  { name: "rounded debris", exponent: 2.1, lumps: 0.2, planes: 1, cut: 0.7, round: 0.12, cracks: 0, bedding: 0, height: 0.9 },
  { name: "angular debris", exponent: 2.4, lumps: 0.1, planes: 5, cut: 0.55, round: 0.05, cracks: 0, bedding: 0, height: 0.85 },
];

/** Icosphere subdivision per detail level ([large, medium, small] rocks). */
const DETAIL = {
  high: [30, 16, 7],
  low: [18, 10, 5],
};

/** Which detail level a placement gets, from its largest dimension. */
export function rockLevel(rock) {
  const size = Math.max(rock.sx, rock.sy, rock.sz);
  return size > 2.3 ? 0 : size > 0.95 ? 1 : 2;
}

// soft ramp: ~0 below 0, ~x above, rounded over `r`
const softplus = (x, r) => (x > 8 * r ? x : r * Math.log1p(Math.exp(x / r)));

function* createRockGeometry(variant, detail) {
  const recipe = ARCHETYPES[variant % ARCHETYPES.length];
  const random = createRandom(311 + variant * 97);
  const noise = createNoise3D(53 + variant * 17);
  const offset = random() * 50;

  yield;
  let geometry = new THREE.IcosahedronGeometry(1, detail);
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  yield;
  geometry = mergeVertices(geometry);
  yield;

  // joint planes: mostly steep (vertical jointing) with a sheeting plane on
  // top, as granite weathers
  const planes = Array.from({ length: recipe.planes }, (_, i) => {
    const steep = i === 0 ? 0.25 + random() * 0.35 : random() * 0.5;
    const a = random() * Math.PI * 2;
    const n = new THREE.Vector3(Math.cos(a), i === 0 ? 1.2 + random() : steep, Math.sin(a)).normalize();
    return { n, c: recipe.cut + random() * 0.2 };
  });
  // cracks: planes through (or near) the centre, carved as wobbling grooves
  const cracks = Array.from({ length: recipe.cracks }, (_, i) => {
    const a = random() * Math.PI * 2;
    const n = new THREE.Vector3(Math.cos(a), (random() - 0.5) * 0.5, Math.sin(a)).normalize();
    return {
      n,
      c: (random() - 0.5) * (i === 0 ? 0.25 : 0.9),
      depth: i === 0 ? 0.14 + random() * 0.08 : 0.07,
      width: i === 0 ? 0.07 : 0.045,
    };
  });

  const p = recipe.exponent;
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    // superellipsoid surface along v
    const r0 = Math.pow(Math.abs(v.x) ** p + Math.abs(v.y) ** p + Math.abs(v.z) ** p, -1 / p);
    q.copy(v).multiplyScalar(r0);
    // erosion at three scales: broad lumps, weathered knobs, pitting
    const e =
      recipe.lumps * noise(v.x * 1.3 + offset, v.y * 1.3, v.z * 1.3) +
      0.072 * noise(v.x * 3.7, v.y * 3.7 + offset, v.z * 3.7) +
      0.018 * noise(v.x * 9.5, v.y * 9.5, v.z * 9.5 + offset);
    q.multiplyScalar(1 + e);
    // joint planes cut flat faces with rounded, slightly chipped edges
    for (const { n, c } of planes) {
      const chip = 0.03 * noise(q.x * 6 + 3, q.y * 6, q.z * 6);
      const d = q.dot(n) - (c + chip);
      q.addScaledVector(n, -softplus(d, recipe.round) * 0.94);
    }
    // cracks: a groove pressed in along the crack's trace
    for (const crack of cracks) {
      const wobble = 0.05 * noise(q.x * 2.5, q.y * 2.5 + 7, q.z * 2.5);
      const d = q.dot(crack.n) - crack.c - wobble;
      const groove = crack.depth * Math.exp(-((d / crack.width) ** 2));
      const len = q.length();
      q.multiplyScalar(Math.max(0.2, (len - groove) / len));
    }
    // bedding: shallow horizontal grooves (slabs)
    if (recipe.bedding) {
      const band = Math.sin(q.y * 15 + noise(q.x * 2, 0, q.z * 2) * 2);
      q.multiplyScalar(1 - 0.018 * Math.max(0, band) ** 4);
    }
    // settled underside (it still reaches well down: on a bank the downhill
    // side shows more of it)
    if (q.y < -0.5) q.y = -0.5 + (q.y + 0.5) * 0.6;
    pos.setXYZ(i, q.x, q.y, q.z);
    if ((i & 255) === 255) yield;
  }

  // normalise: footprint radius 1 (so layout scales, grass exclusion and the
  // light bake agree), height to the archetype's proportion
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  // (centred first: the shape must fill the footprint it is given evenly)
  geometry.translate(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);
  const horizontal = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  const vertical = Math.max(-box.min.y, box.max.y);
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) / horizontal, (pos.getY(i) / vertical) * recipe.height, pos.getZ(i) / horizontal);
  }
  yield;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const ROCK_VERT = /* glsl */ `
attribute float aGround; // per rock: the ground height at its foot
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vParams;
varying float vGround;
varying float vSize;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  // inverse-transpose for the non-uniform instance scale: R * S * (n / S^2)
  vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (s * s)));
  vParams = instanceColor;
  vGround = aGround;
  vSize = s.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ROCK_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
uniform sampler2D tStoneA;
uniform sampler2D tStoneN;
uniform sampler2D tStoneO;
uniform sampler2D tLichenA;
uniform sampler2D tLichenN;
uniform sampler2D tLichenO;
uniform float uTexScale;
uniform float uNormalStrength;
uniform float uBrightness;
uniform vec3 uRock;
uniform vec3 uRockWarm;
uniform vec3 uLichen;
uniform vec3 uLichenWarm;
uniform vec3 uMoss;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vParams; // x: tone, y: lichen cover, z: moisture
varying float vGround;
varying float vSize;
${NOISE_GLSL}
${LIGHTING_GLSL}

vec3 wTri;
vec2 uvX, uvY, uvZ;
vec3 axisSign;

vec4 tri(sampler2D t) {
  return texture2D(t, uvX) * wTri.x + texture2D(t, uvY) * wTri.y + texture2D(t, uvZ) * wTri.z;
}

// whiteout-blended triplanar normal map (after Ben Golus), world space
vec3 triNormal(sampler2D t, vec3 n, float strength) {
  vec3 tx = texture2D(t, uvX).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(t, uvY).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(t, uvZ).xyz * 2.0 - 1.0;
  tx.xy *= strength; ty.xy *= strength; tz.xy *= strength;
  tx.x *= axisSign.x;
  ty.x *= axisSign.y;
  tz.x *= -axisSign.z;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
  ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
  tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * wTri.x + ty.xzy * wTri.y + tz.xyz * wTri.z);
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec3 n0 = normalize(vNormal);
  vec3 p = vWorld * uTexScale;
  wTri = pow(abs(n0), vec3(4.0));
  wTri /= wTri.x + wTri.y + wTri.z;
  axisSign = sign(n0);
  uvX = vec2(p.z * axisSign.x, p.y);
  uvY = vec2(p.x * axisSign.y, p.z);
  uvZ = vec2(-p.x * axisSign.z, p.y);

  vec3 stone = tri(tStoneA).rgb;
  vec3 orh = tri(tStoneO).rgb; // ao, roughness, height
  // the lichen set is sampled at another scale and offset: its crust
  // pattern never lines up with the stone's
  vec2 sx = uvX, sy = uvY, sz = uvZ;
  uvX = sx * 0.8 + 0.37; uvY = sy * 0.8 + 0.61; uvZ = sz * 0.8 + 0.13;
  vec3 lichenTex = tri(tLichenA).rgb;
  vec3 lichenN = triNormal(tLichenN, n0, uNormalStrength * 0.9);
  float lichenH = tri(tLichenO).b;
  uvX = sx; uvY = sy; uvZ = sz;
  vec3 stoneN = triNormal(tStoneN, n0, uNormalStrength);

  // macro variation, so one tile's features never repeat obviously
  float macro = texture2D(tNoise, vWorld.xz * 0.045 + vWorld.y * 0.03).r;
  float macro2 = texture2D(tNoise, vWorld.zy * 0.11 + 0.5).g;

  // grade the photographed stone toward the scene's cool purple-grey while
  // keeping some of its earthy undertone; per-rock tone variation
  float l = luma(stone);
  vec3 tint = mix(uRock, uRockWarm, smoothstep(0.35, 0.95, vParams.x));
  vec3 col = mix(stone, l * tint / max(luma(tint), 1e-3), 0.7);
  col *= mix(0.86, 1.1, macro) * mix(0.9, 1.06, vParams.x) * uBrightness;
  // crevices and pits hold shade (from the height map)
  col *= mix(0.45, 1.06, smoothstep(0.08, 0.6, orh.b));
  // rain streaks and stains, darker down the faces than on top
  float stain = texture2D(tNoise, vec2((vWorld.x + vWorld.z) * 0.19, vWorld.y * 0.035)).g;
  col *= mix(1.0, 0.62, smoothstep(0.45, 0.8, stain) * (1.0 - smoothstep(0.35, 0.8, n0.y)));

  // crustose lichen: on raised, sky-facing surfaces; the lichen set's pale
  // crust (bright, unsaturated texels), tinted lilac-grey, with ochre flecks
  float up = smoothstep(-0.15, 0.65, n0.y);
  float cover = vParams.y * up * smoothstep(0.12, 0.5, macro2 * 0.6 + orh.b * 0.4 + 0.1);
  float crust = smoothstep(0.12, 0.26, luma(lichenTex)) * smoothstep(0.25, 0.55, lichenH + 0.15);
  float lichen = clamp(crust * cover * 2.2, 0.0, 1.0);
  vec3 lichenCol = mix(uLichen, uLichenWarm, smoothstep(0.62, 0.8, macro2) * smoothstep(0.5, 0.8, lichenH));
  lichenCol *= 0.85 + 0.3 * luma(lichenTex) / 0.4;
  col = mix(col, lichenCol, lichen * 0.9);
  vec3 n = normalize(mix(stoneN, lichenN, lichen * 0.8));

  // moisture and moss at the foot, where the rock meets the wet meadow
  // (the band scales with the rock, so a pebble is not all foot)
  float above = vWorld.y - vGround;
  float foot = 1.0 - smoothstep(0.0, min(0.55, 0.35 * vSize) + 0.3 * macro * min(vSize, 1.0), above);
  float moss = foot * smoothstep(0.35, 0.7, macro2 + 0.25 * up) * (0.4 + 0.6 * vParams.z);
  col = mix(col, uMoss * (0.8 + 0.4 * l), moss * 0.7);
  col *= 1.0 - foot * 0.25 * vParams.z;
  float rough = clamp(mix(orh.g, 0.55, foot * vParams.z * 0.6), 0.35, 1.0);

  // light: the baked shadow / occlusion of the ground applies near the foot
  vec3 gl = groundLight(vWorld.xz);
  float nearGround = 1.0 - smoothstep(0.0, 1.3, above);
  // (a rock's own shadow lies on the ground under it, not up its side)
  float keyVis = mix(1.0, gl.x, nearGround * 0.6) * cloudShade(vWorld);
  float contact = mix(0.45, 1.0, smoothstep(-0.1, 0.7, above));
  float occlusion = mix(0.55, 1.0, orh.r) * mix(1.0, gl.z, nearGround) * contact;
  vec3 lit = lightSurfaceShadowed(col, n, 0.15, occlusion, keyVis);
  float key = max(dot(n, uKeyDir), 0.0);
  lit += col * uKeyColor * key * 0.25 * keyVis * uLightVar;
  lit += col * formationLight(vWorld, n);
  // a rough stone's broad, dim highlight
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 h = normalize(uKeyDir + v);
  float gloss = 1.0 - rough;
  float spec = pow(max(dot(n, h), 0.0), mix(6.0, 32.0, gloss)) * (0.04 + 0.3 * gloss * gloss);
  lit += uKeyColor * spec * key * keyVis * 0.5;
  // soft warm rim from the low sun behind
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * max(dot(-v, uSunDir), 0.0);
  lit += uSunColor * rim * 0.55 * mix(1.0, gl.y, nearGround);
  lit += uAmbGround * foot * 0.08;
  lit = applyAtmosphere(lit, vWorld, 1.0);
  gl_FragColor = vec4(lit, 1.0);
  ${OUTPUT_GLSL}
}
`;

function placeholderTexture(r, g, b) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Loads the rock texture sets (1k on the high tier, 512 on the low) into the
 * material's uniforms. Until they arrive the rocks render with neutral
 * placeholders. Resolves either way (a failed load keeps the placeholders).
 */
function loadTextures(quality, uniforms, renderer, owned) {
  const suffix = quality.name === "high" ? "" : "_512";
  const anisotropy = Math.min(quality.name === "high" ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
  const maps = [
    ["tStoneA", "stone_albedo", true],
    ["tStoneN", "stone_normal", false],
    ["tStoneO", "stone_orh", false],
    ["tLichenA", "lichen_albedo", true],
    ["tLichenN", "lichen_normal", false],
    ["tLichenO", "lichen_orh", false],
  ];
  return Promise.all(
    maps.map(([uniform, file, color]) =>
      loadPhotoTexture(`${TEXTURE_BASE}${file}${suffix}.jpg`)
        // a dropped request must not leave this visit with the placeholder
        .catch(() => loadPhotoTexture(`${TEXTURE_BASE}${file}${suffix}.jpg`))
        .then((texture) => {
          texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
          owned.push(texture);
          uniforms[uniform].value = texture;
        })
        .catch(() => {}),
    ),
  );
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * @param heightAt - ground height (the shared grid's, so rocks sit on the
 *   rendered terrain)
 */
export function* createRocks(quality, shared, layout, renderer, heightAt) {
  const placeholders = [placeholderTexture(150, 140, 150), placeholderTexture(128, 128, 255), placeholderTexture(255, 220, 160)];
  const [flat, flatNormal, flatORH] = placeholders;
  const uniforms = {
    ...shared,
    tStoneA: { value: flat },
    tStoneN: { value: flatNormal },
    tStoneO: { value: flatORH },
    tLichenA: { value: flat },
    tLichenN: { value: flatNormal },
    tLichenO: { value: flatORH },
    uTexScale: { value: 1 / 1.9 },
    uNormalStrength: { value: 1.45 },
    uBrightness: { value: 1.2 },
    uRock: { value: new THREE.Color(PALETTE.rock) },
    uRockWarm: { value: new THREE.Color(PALETTE.rockWarm) },
    uLichen: { value: new THREE.Color(PALETTE.lichen) },
    uLichenWarm: { value: new THREE.Color(PALETTE.lichenWarm) },
    uMoss: { value: new THREE.Color(PALETTE.moss) },
  };
  const material = new THREE.ShaderMaterial({
    name: "hero-rock",
    vertexShader: ROCK_VERT,
    fragmentShader: ROCK_FRAG,
    uniforms,
  });

  // a rock on a bank is bedded to its downhill side, not hung from its
  // uphill one: seated on a level between its middle and the lowest ground under its footprint
  const seat = (rock) => {
    const centre = heightAt(rock.x, rock.z);
    const r = Math.max(rock.sx, rock.sz) * 0.75;
    let low = centre;
    for (let k = 0; k < 8; k++) low = Math.min(low, heightAt(rock.x + Math.cos(k * 0.785) * r, rock.z + Math.sin(k * 0.785) * r));
    return centre + (low - centre) * 0.4;
  };

  const textures = [];
  const ready = loadTextures(quality, uniforms, renderer, textures);

  const detail = DETAIL[quality.name] ?? DETAIL.low;
  const random = createRandom(4242);
  const group = new THREE.Group();
  group.name = "rocks";
  const meshes = [];
  const geometries = [];
  for (let variant = 0; variant < ROCK_VARIANTS; variant++) {
    for (let level = 0; level < 3; level++) {
      const placements = layout.filter((rock) => rock.variant === variant && rockLevel(rock) === level);
      if (!placements.length) continue;
      const geometry = yield* createRockGeometry(variant, detail[level]);
      geometries.push(geometry);
      const grounds = new Float32Array(placements.length);
      // a rock stacked on another has no meadow foot: no moss, wet or contact shade
      placements.forEach((rock, k) => {
        grounds[k] = rock.sink < 0 ? -1000 : seat(rock);
      });
      geometry.setAttribute("aGround", new THREE.InstancedBufferAttribute(grounds, 1));
      const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
      mesh.name = `rocks-${ARCHETYPES[variant].name.replace(/\s/g, "-")}-${level}`;
      placements.forEach((rock, k) => {
        const ground = seat(rock);
        _e.set(rock.tilt, rock.yaw, rock.tilt * 0.6);
        _q.setFromEuler(_e);
        _p.set(rock.x, ground - rock.sink * rock.sy, rock.z);
        _s.set(rock.sx, rock.sy, rock.sz);
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(k, _m);
        // per rock: tone, lichen cover, moisture (shore stones are wetter)
        const wet = rock.sink >= 0.4 ? 0.7 + random() * 0.3 : random() * 0.6;
        mesh.setColorAt(k, _c.setRGB(random(), 0.35 + random() * 0.65, wet));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.layers.enable(SCENE_LAYERS.REFLECT);
      group.add(mesh);
      meshes.push(mesh);
      yield;
    }
  }

  function dispose() {
    geometries.forEach((g) => g.dispose());
    meshes.forEach((m) => m.dispose());
    material.dispose();
    textures.forEach((t) => t.dispose());
    placeholders.forEach((t) => t.dispose());
  }

  return { group, meshes, geometries, material, ready, dispose };
}
