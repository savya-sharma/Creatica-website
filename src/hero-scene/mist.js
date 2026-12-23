// Low mist over the pond: one or two horizontal sheets just above the water,
// their wisps drifting with the wind (the same noise and wind as the ground
// mist in the atmosphere), thicker seen edge-on than from above, and never
// in front of the lens. Normal blending at low alpha, no depth writes, and
// only these one or two large quads: no stacks of overlapping sprites.

import * as THREE from "three";
import { LIGHTING_GLSL, OUTPUT_GLSL, SHARED_UNIFORMS_GLSL } from "./glsl.js";
import { POND, WATER_LEVEL } from "./field.js";

const MIST_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const MIST_FRAG = /* glsl */ `
${SHARED_UNIFORMS_GLSL}
uniform float uLayer;
uniform float uSheet;
uniform vec2 uPond;
uniform vec2 uPondRadii;
varying vec3 vWorld;
${LIGHTING_GLSL}
void main() {
  vec2 p = vWorld.xz;
  vec2 drift = uWindDir * uTime * (0.32 + 0.14 * uLayer);
  float n = texture2D(tNoise, (p - drift) / 27.0 + uLayer * 0.31).g * 0.62
          + texture2D(tNoise, (p - drift * 1.7) / 8.5 + 0.5).r * 0.38;
  float wisps = smoothstep(0.45, 0.88, n);
  float pond = length((p - uPond) / uPondRadii);
  float area = 1.0 - smoothstep(0.45, 1.0, pond);
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag);
  vec3 v = toFrag / dist;
  float grazing = 1.0 - smoothstep(0.08, 0.4, abs(v.y)) * 0.92;
  float lens = smoothstep(1.5, 7.0, dist);
  float a = wisps * area * grazing * lens * uSheet * (uMist / 0.008);
  // lit by the sky, glowing a little toward the low sun
  vec3 col = uMistColor * mix(0.85, 1.0, uLightVar) + uSunColor * pow(max(dot(v, uSunDir), 0.0), 4.0) * 0.35;
  col = applyAtmosphere(col, vWorld, 1.0);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.5));
  ${OUTPUT_GLSL}
}
`;

export function createMist(quality, shared) {
  const group = new THREE.Group();
  group.name = "pond-mist";
  const geometry = new THREE.PlaneGeometry(POND.rx * 2.6, POND.rz * 2.6, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const materials = [];
  const heights = quality.mistLayers > 1 ? [0.32, 0.85] : [0.5];
  heights.forEach((h, layer) => {
    const material = new THREE.ShaderMaterial({
      name: `hero-mist-${layer}`,
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: {
        ...shared,
        uLayer: { value: layer },
        uSheet: { value: layer === 0 ? 0.3 : 0.2 },
        uPond: { value: new THREE.Vector2(POND.x, POND.z) },
        uPondRadii: { value: new THREE.Vector2(POND.rx * 1.25, POND.rz * 1.25) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `pond-mist-${layer}`;
    mesh.position.set(POND.x, WATER_LEVEL + h, POND.z);
    mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    materials.push(material);
  });
  return { group, geometry, materials };
}
