import { simplexNoise3D } from "./noise";

// The orb's surface. A very low-frequency noise breathes the radius by a
// percent or two, so the silhouette stays a sphere but never reads as a
// perfectly rigid one. Lighting keeps the undeformed normal: at this
// amplitude the difference is invisible and the shading stays silky.
export const orbVertexShader = /* glsl */ `
uniform float uTime;
uniform float uDeform;

varying vec3 vNormal;  // view space
varying vec3 vSurface; // unit position on the undeformed sphere (object space)

${simplexNoise3D}

void main() {
  vec3 dir = normalize(position);
  float breathe = snoise(dir * 1.25 + vec3(0.0, uTime * 0.11, uTime * 0.07));
  vec3 displaced = position * (1.0 + breathe * uDeform);

  vSurface = dir;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
}
`;
