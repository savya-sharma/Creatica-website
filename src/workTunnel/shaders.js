// The gallery's shaders (TunnelGallery.js).
//
// Tunnel, vertex: one straight segment of the square tunnel - four faces, each
// a strip along the segment - is bent here onto its piece of the path: an arc
// from the piece's start pose (x, z, heading) with the piece's curvature,
// exactly as path.js computes it. Recycling a segment is only new attributes.
//
// Tunnel, fragment: everything is drawn from the surface's own coordinates
// (across the face, and s along the tunnel), so the works'
// glows run on unbroken across segment joins. Every pattern along s repeats on
// uPeriod, which is what makes the gallery's position wrap invisible.
//
// Colours are the palette's sRGB values, written out as they are (no colour
// management in these shaders), so the hexes in config.js are what shows.

export const tunnelVertex = /* glsl */ `
  uniform float uSegment;   // segment length
  uniform float uHalf;      // half the tunnel's size

  attribute vec2 aGrid;     // x across the face (-1..1), y along the segment (0..1)
  attribute float aFace;    // 0 floor, 1 ceiling, 2 left wall, 3 right wall
  attribute float aStart;   // per instance: where the segment starts along the tunnel
  attribute vec4 aPose;     // per instance: start x, start z, heading, curvature

  varying vec2 vSurface;    // (across the face, along the tunnel) in world units
  varying float vFace;
  varying float vDepth;

  float sinc(float x) {
    return abs(x) < 1e-4 ? 1.0 - x * x / 6.0 : sin(x) / x;
  }

  void main() {
    // each segment reaches a hair into its neighbours, so their shared edge
    // never opens into a pixel-wide crack where the background shows through
    float t = aGrid.y * (uSegment + 0.02) - 0.01;
    float s = aStart + t;
    // along the arc: forward(h) = (-sin h, 0, -cos h), turning left as h grows
    float bend = aPose.w * t;
    float chord = t * sinc(bend * 0.5);
    float mid = aPose.z + bend * 0.5;
    vec3 centre = vec3(aPose.x - sin(mid) * chord, 0.0, aPose.y - cos(mid) * chord);
    float heading = aPose.z + bend;
    vec3 right = vec3(cos(heading), 0.0, -sin(heading));

    float a = aGrid.x * uHalf;
    vec2 cross;
    if (aFace < 0.5) cross = vec2(a, -uHalf);
    else if (aFace < 1.5) cross = vec2(a, uHalf);
    else if (aFace < 2.5) cross = vec2(-uHalf, a);
    else cross = vec2(uHalf, a);

    vec3 world = centre + right * cross.x + vec3(0.0, cross.y, 0.0);
    vSurface = vec2(a, s);
    vFace = aFace;
    vec4 view = viewMatrix * vec4(world, 1.0);
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

// Shared by both fragment shaders: the haze of distance.
const fogChunk = /* glsl */ `
  uniform vec3 uHaze;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uFog;

  float fogAt(float depth) {
    return uFog * smoothstep(uFogNear, uFogFar, depth);
  }
`;

export const tunnelFragment = /* glsl */ `
  uniform vec3 uDeck;
  uniform vec3 uWall;
  uniform vec3 uGlow;

  uniform float uHalf;
  uniform float uPeriod;      // every pattern along the tunnel repeats on it
  uniform float uTime;

  // the works' glows, a wall each: first (drawn distance), spacing, and the
  // image's half width and half height - all world units
  uniform vec4 uGlowRight;
  uniform vec4 uGlowLeft;
  uniform vec4 uGlowFocus;    // an open work: its distance, wall (+1 right, -1 left), how far the others have faded
  uniform float uGlowOn;      // 0 before the works are laid out

  uniform float uOcclusion;
  uniform float uWallShade;
  uniform float uGlowStrength;
  uniform float uGlowSpread;
  uniform float uGlowLift;
  uniform float uGlowFloor;
  uniform float uGrain;
  uniform float uAtmosphere;

  ${fogChunk}

  varying vec2 vSurface;
  varying float vFace;
  varying float vDepth;

  const float TAU = 6.2831853;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // smooth value noise, repeating every 'wrap' lattice steps along y
  float noise(vec2 p, float wrap) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float y0 = mod(i.y, wrap);
    float y1 = mod(i.y + 1.0, wrap);
    float a = hash(vec2(i.x, y0));
    float b = hash(vec2(i.x + 1.0, y0));
    float c = hash(vec2(i.x, y1));
    float d = hash(vec2(i.x + 1.0, y1));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // signed distance to a box of half size h with corners rounded by r
  float roundBox(vec2 p, vec2 h, float r) {
    vec2 q = abs(p) - h + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  // The nearest work on a wall (g: first, spacing, half width, half height):
  // the offset along the tunnel to its centre, and how much it is shown
  // (the others fade while one is open; none before the first). The
  // shift (whole spacings) gives the next work along instead.
  vec2 nearestWork(float s, vec4 g, float side, float shift) {
    float d = mod(s - g.x + g.y * 0.5, g.y) - g.y * 0.5 + shift * g.y;
    float centre = s - d;
    float shown = uGlowOn * step(g.x - g.y * 0.25, centre);
    float open = step(abs(centre - uGlowFocus.x), g.y * 0.25) * step(0.5, side * uGlowFocus.y);
    shown *= 1.0 - uGlowFocus.z * (1.0 - open);
    return vec2(d, shown);
  }

  // The soft light around a work, on its wall: following the image's
  // rectangle, reaching past it and fading out with no edge, a little higher
  // than the image (the light comes from above). 1 at the image.
  float glowAt(vec2 p, vec2 hs) {
    float reach = hs.x * uGlowSpread;
    vec2 box = hs + vec2(reach * 0.35, reach * 0.55);
    float d = roundBox(p - vec2(0.0, hs.y * uGlowLift), box, min(box.x, box.y) * 0.85);
    return 1.0 - smoothstep(-reach * 0.6, reach * 1.25, d);
  }

  void main() {
    float across = vSurface.x;
    float s = vSurface.y;
    vec2 p = vSurface;
    float edge = uHalf - abs(across); // to the nearest corner

    bool ceiling = vFace > 0.5 && vFace < 1.5;
    bool wall = vFace > 1.5;

    vec3 col;
    if (wall) {
      // plain and quiet away from the works, a touch lighter towards the top,
      // with a trace of the deck colour bounced off floor and ceiling
      float up = (across + uHalf) / (2.0 * uHalf); // 0 at the floor, 1 at the ceiling
      col = uWall * uWallShade * (0.95 + 0.05 * smoothstep(0.0, 1.0, up));
      col = mix(col, uDeck, 0.05 * exp(-edge * 2.5));
      // each work's glow, washing the wall around it to a warm white
      float side = vFace > 2.5 ? 1.0 : -1.0;
      vec4 g = side > 0.0 ? uGlowRight : uGlowLeft;
      // (the nearest, or the next one along where its glow reaches further -
      // an open work's, past halfway to its faded neighbour)
      vec2 work = nearestWork(s, g, side, 0.0);
      vec2 next = nearestWork(s, g, side, work.x > 0.0 ? -1.0 : 1.0);
      float glow = max(glowAt(vec2(work.x, across), g.zw) * work.y, glowAt(vec2(next.x, across), g.zw) * next.y);
      col = mix(col, uGlow, glow * uGlowStrength);
      // contact shadows: deeper where the wall meets the floor
      float contact = up < 0.5 ? 1.0 : 0.55;
      col *= 1.0 - uOcclusion * contact * exp(-edge * 4.0);
    } else {
      // the deck colour, with a slow tonal grain - a matt, slightly uneven finish
      float grain = noise(p * vec2(1.1, 0.55), uPeriod * 0.55)
                  + 0.5 * noise(p * vec2(3.3, 1.65) + 7.0, uPeriod * 1.65);
      col = uDeck * (1.0 + uGrain * (grain - 0.75) * 1.6);
      col *= 1.0 - uOcclusion * 1.2 * exp(-edge * 3.0); // into the corners

      if (!ceiling) {
        // a faint pool of each work's light on the floor in front of it
        for (int i = 0; i < 2; i++) {
          float side = i == 0 ? 1.0 : -1.0;
          vec4 g = i == 0 ? uGlowRight : uGlowLeft;
          vec2 work = nearestWork(s, g, side, 0.0);
          float fromWall = uHalf - across * side;
          vec2 q = vec2(work.x / (g.z * 1.6), (fromWall - uHalf * 0.3) / (uHalf * 0.55));
          col = mix(col, uGlow, uGlowFloor * exp(-dot(q, q) * 1.6) * work.y);
        }
      }
    }

    // a slow drift of light, so the space is never quite still - built from
    // waves that repeat on the period
    float k = TAU / uPeriod;
    float drift = sin(s * k * 3.0 + uTime * 0.13 + sin(across * 0.9 + uTime * 0.07) * 1.4)
                * sin(s * k * 5.0 - uTime * 0.09 + across * 0.7 + sin(s * k * 2.0 + uTime * 0.05) * 2.0);
    col *= 1.0 + uAtmosphere * drift;

    // the distance: a light haze over the walls, the decks deepening into it
    vec3 haze = wall ? uHaze : mix(uDeck, uHaze, 0.45);
    col = mix(col, haze, fogAt(vDepth));

    // a whisper of dither against banding in the long gradients
    col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// A project hung on its wall (one material and one instanced draw per
// project, an instance per place it hangs in; TunnelGallery.js). The quad is
// a little larger than the place (PLACEMENT.quad); on it, in squares from its
// centre, the image as placement.js fitFor() fits it, its name underneath
// (boxesFor), and a soft shadow on the wall a touch below the image (the
// light is overhead). Beyond those the quad is clear. The quad is flat but
// the walls curve: each vertex is laid back onto its wall's curve, so a work
// sits flush however wide. While one work is open the others fade away.
export const panelVertex = /* glsl */ `
  uniform vec3 uPivot;      // the turn's centre (the walls are circles round it)
  uniform vec4 uFocus;      // an open work's centre, and how far the others have faded

  varying vec2 vUv;
  varying float vDepth;
  varying float vShown;

  void main() {
    vUv = uv;
    vec4 world = vec4(position, 1.0);
    vShown = 1.0;
    #ifdef USE_INSTANCING
      world = instanceMatrix * world;
      vec3 centre = instanceMatrix[3].xyz;
      // onto the wall's curve: the same distance from the pivot as the centre
      vec2 r = world.xz - uPivot.xz;
      world.xz = uPivot.xz + r * (length(centre.xz - uPivot.xz) / max(length(r), 1e-4));
      vShown = 1.0 - uFocus.w * step(0.05, distance(centre, uFocus.xyz));
    #endif
    vec4 view = modelViewMatrix * world;
    vDepth = -view.z;
    gl_Position = projectionMatrix * view;
  }
`;

export const panelFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uName;  // the project's name, white on clear
  uniform vec2 uQuad;       // the quad's size, squares
  uniform vec4 uImage;      // the image's box: centre, half size (squares)
  uniform vec4 uLabel;      // the name's box
  uniform vec4 uCrop;       // the part of the image shown: x, y, width, height
  uniform vec3 uInk;        // the name's colour
  uniform float uNamed;     // 1 once the name is drawn
  uniform float uCard;      // the card behind the name: its half width (squares)
  uniform vec3 uPaper;      // ...and its colour
  uniform float uSquare;    // the square, world units (for the shadow's scale)
  uniform float uOpacity;   // fades in once loaded
  uniform float uLit;       // the light the work is lit by

  ${fogChunk}

  varying vec2 vUv;
  varying float vDepth;
  varying float vShown;

  float box(vec2 p, vec2 h) {
    vec2 q = abs(p) - h;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }

  void main() {
    vec2 p = (vUv - 0.5) * uQuad;
    float px = length(fwidth(p));
    vec2 ip = p - uImage.xy;
    vec2 h = uImage.zw;
    float inside = 1.0 - smoothstep(-px * 0.5, px * 0.5, box(ip, h));
    float f = fogAt(vDepth);

    // the soft shadow on the wall behind and below
    float sh = 0.03 / uSquare + 0.01;
    float shadow = 1.0 - smoothstep(-sh, sh * 1.6, box(ip - vec2(0.0, -0.012), h));
    float a = shadow * 0.14 * (1.0 - f);
    vec3 col = vec3(0.0);

    // the name's card, over the shadow: a pale plaque, softly shadowed
    vec2 cp = p - uLabel.xy;
    vec2 card = vec2(uCard, uLabel.w);
    float lift = 1.0 - smoothstep(0.0, 0.03, box(cp - vec2(0.0, -0.006), card));
    a = 0.08 * lift * (1.0 - f) * uNamed + a * (1.0 - 0.08 * lift * uNamed);
    float plaque = (1.0 - smoothstep(-px * 0.5, px * 0.5, box(cp, card))) * 0.92 * uNamed;
    col = mix(uPaper, uHaze, f) * plaque + col * (1.0 - plaque);
    a = plaque + a * (1.0 - plaque);

    // the name, on its card
    vec2 lp = (p - uLabel.xy) / (2.0 * uLabel.zw) + 0.5;
    if (all(greaterThanEqual(lp, vec2(0.0))) && all(lessThanEqual(lp, vec2(1.0)))) {
      float ink = texture2D(uName, lp).a * 0.82 * uNamed;
      col = mix(uInk, uHaze, f) * ink + col * (1.0 - ink);
      a = ink + a * (1.0 - ink);
    }

    // the image, over both
    if (inside > 0.0) {
      vec2 uv = clamp((ip + h) / (2.0 * h), 0.0, 1.0);
      vec3 img = texture2D(uMap, uCrop.xy + uv * uCrop.zw).rgb * uLit;
      img = mix(img, uHaze, f);
      col = img * inside + col * (1.0 - inside);
      a = inside + a * (1.0 - inside);
    }

    // premultiplied
    gl_FragColor = vec4(col, a) * uOpacity * vShown;
  }
`;
