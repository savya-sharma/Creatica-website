// The orb's design comes straight from the reference image: colours that
// fan out like wedges from a pivot right of its centre, with a broad bright
// bloom on the left. Its pixels were sampled into a polar table around
// that pivot (orbPolar.js), re-mapped onto the site's theme colours
// (orbScene.js, ORB_CONFIG.THEME) and uploaded as the texture uPolar.
//
// With an orthographic camera a sphere's view-space normal.xy is its
// position in the unit disc, so each pixel finds its angle round the pivot
// and S, its share of the way from the pivot to the sphere's edge along
// that ray, and reads its colour back. The only thing added on top is a
// thin teal rim that keeps the silhouette clear on light pages.
//
// The movement: the whole design turns slowly about the sphere's centre
// (uTurn, with a gentle ebb and flow in its pace) - white bloom, wedges and
// their pivot together, so at every moment the orb is the reference itself,
// rotated - while the pivot drifts a little (uPivot), so the wedges flex
// and their meeting point wanders. Every colour on screen is still one
// from the table.
//
// Cost: a handful of arithmetic and one texture read per pixel.
export const orbFragmentShader = /* glsl */ `
uniform sampler2D uPolar;
uniform vec2 uPivot;   // the wedges' meeting point, in the unit disc
uniform float uTurn;   // radians the design has turned
uniform vec3 uRim;     // a theme teal round the very edge
uniform float uRimStrength;

varying vec3 vNormal;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

// S -> texture row: the table's rows sit at S = 0.15, 0.27 ... 0.75 (steps
// of 0.12), then 0.86 and 0.95
float rowOf(float s) {
  s = clamp(s, 0.15, 0.95);
  float f = s < 0.75 ? (s - 0.15) / 0.12
          : s < 0.86 ? 5.0 + (s - 0.75) / 0.11
          : 6.0 + (s - 0.86) / 0.09;
  return (f + 0.5) / 8.0;
}

void main() {
  vec3 N = normalize(vNormal);
  // turn the design: read the reference at this point turned back
  float ct = cos(uTurn);
  float st = sin(uTurn);
  vec2 m = mat2(ct, -st, st, ct) * N.xy;

  // the ray from the pivot through this point, to the sphere's edge
  vec2 d = m - uPivot;
  float r = length(d);
  vec2 dir = r > 1e-5 ? d / r : vec2(1.0, 0.0);
  float b = dot(uPivot, dir);
  float c = dot(uPivot, uPivot) - 1.0;
  float toEdge = -b + sqrt(max(b * b - c, 0.0));
  float s = r / toEdge;

  float angle = atan(dir.y, dir.x);
  float u = fract(angle / 6.28318530718);
  vec3 col = texture2D(uPolar, vec2(u, rowOf(s))).rgb;

  // a thin teal rim (in view space, so it never turns with the design):
  // the bloom touches the edge, and on the site's light surface that edge
  // would otherwise dissolve into the page
  float edge = length(N.xy);
  col = mix(col, uRim, smoothstep(0.8, 1.0, edge) * uRimStrength);

  // half-step dither against 8-bit banding in the soft blends
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
