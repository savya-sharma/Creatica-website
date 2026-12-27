import * as THREE from "three";
import gsap from "gsap";
import { cappedPixelRatio } from "@/lib/renderQuality";
import { TUNNEL, PALETTE, LOOK, TRAVEL, PLACEMENT, FOCUS, profileFor, verticalFov, PROFILES } from "./config";
import { createPath } from "./path";
import { createTravel } from "./travel";
import { tunnelVertex, tunnelFragment, panelVertex, panelFragment } from "./shaders";
import { placementsBetween, anchorAt, fitFor, boxesFor, rhythmOf } from "./placement";
import { DEFAULT_CATEGORY, WORK_CATEGORIES } from "./categories";
import { projectImageFor } from "@/lib/projectImages";
import {
  PRIORITY,
  bumpImage,
  cancelQueued,
  decodedImage,
  forgetImage,
  imageUrlFor,
  layoutForCategory,
  loadOrder,
  setImageConcurrency,
  textureSizeFor,
  tunnelLowPower,
} from "./imageLoading";

// The Work page's gallery: a square tunnel - dark ceiling and floor, plain
// light walls - that turns, on a short broad curve and for ever, to the
// left, from its very entrance. Travelled by scrolling, forwards and back.
// The projects hang like an exhibition (placement.js): one after another
// along the outer wall, one large work at a time on the inner wall, each in
// a soft glow of light drawn by the walls' own shader.
//
// Drawing: the tunnel is ONE draw call. A single straight segment is a small
// geometry, instanced a couple of dozen times; the vertex shader bends each
// copy onto its piece of the path (shaders.js). Segments are recycled by
// giving them new pieces as the camera moves - nothing is created or
// destroyed. Each project is one more draw: its image, made into a texture
// and material once, is instanced into every square it hangs in.
//
// Travel position: `travel.position` is the visitor's real (virtual) distance
// along the tunnel, from 0 at the entrance. Once the turn has fully eased in,
// the path is a circle, and the surfaces and projects repeat every
// `layout.wrap` - so the scene is drawn around
//   local = position - base,   base = a whole number of wraps
// which looks exactly the same (one stretch of a circle is another, turned),
// keeps every number small however far one travels, and makes the wrap
// invisible.
//
// The view turns a little towards the mouse, easing after it.
//
// Projects: hovering one (a mouse) shows a small capsule over it, "Click to
// Explore", which the page draws (`hoverEl`) and this places; on a touch
// screen the first tap shows it and a second opens. Opening one (select)
// holds the travel where it is and brings the camera round to face the
// project squarely, framed with room around it; exit() takes it back the
// same way to exactly where it was. `onSelect` tells the page, for its Exit
// button.
//
// Frames run on GSAP's ticker - the site's one loop, which SmoothScroll times
// from the browser's frame clock - and only while the gallery is on screen
// and the tab is visible.

const color = (hex) => new THREE.Color(hex).convertLinearToSRGB();
const MIN_RATIO = 0.75;
const RATIO_STEP = 0.85;
// an open project's resolution (applyRatio)
const FOCUS_RATIO = () => Math.min(window.devicePixelRatio || 1, 2);

export class TunnelGallery {
  constructor(stage, { onMove, onSelect, hoverEl = null, debug = false } = {}) {
    this.stage = stage;
    this.onMove = onMove;
    this.onSelect = onSelect;
    this.hoverEl = hoverEl;
    this.hover = null; // the placement the capsule is over
    this.mouse = null; // the mouse over the stage, client px
    // the camera turns a little towards the mouse: where it points (-1..1
    // across the stage each way) and where the view has eased to
    this.lookTarget = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.hoverCheck = false; // the mouse or the camera moved: look again
    this.hoverAt = "";
    this.down = null;
    this.focus = null; // the opened project, and how far the camera has come to it (k)
    this.focusTween = null;
    this.disposed = false;
    this.onScreen = true;
    this.lost = false;
    this.time = 0;
    this.base = 0;
    this.local = 0;
    this.firstSegment = null;
    this.ratioScale = 1;
    this.slowFrames = [];
    this.moved = false;
    this.profile = null;
    this.textures = new Map(); // project id -> { material, texture, name, boxes, mesh, placements, ready, fade }

    this.lowPower = tunnelLowPower(); // fewer cores or little memory (imageLoading.js)
    setImageConcurrency(this.lowPower ? 2 : 3);
    this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reduced = this.motionQuery.matches;

    this.canvas = document.createElement("canvas");
    this.canvas.className = "work-tunnel__canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    stage.appendChild(this.canvas);

    // throws without WebGL: WorkTunnelGallery.jsx shows the still fallback
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true, // smooth edges on the walls' bend and the images (the grid also antialiases itself)
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, 0); // the stage's haze shows behind
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 120);
    this.scene = new THREE.Scene();
    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.uniforms = {
      uSegment: { value: TUNNEL.segmentLength },
      uHalf: { value: 2 },
      uSquare: { value: 1.2 },
      uPeriod: { value: TUNNEL.period },
      uTime: { value: 0 },
      uGlowRight: { value: new THREE.Vector4(0, 1, 0, 0) },
      uGlowLeft: { value: new THREE.Vector4(0, 1, 0, 0) },
      uGlowFocus: { value: new THREE.Vector4(0, 0, 0, 0) },
      uGlowOn: { value: 0 },
      uGlow: { value: color(PALETTE.glow) },
      uFogNear: { value: 10 },
      uFogFar: { value: 70 },
      uFog: { value: LOOK.fog },
      uDeck: { value: color(PALETTE.deck) },
      uWall: { value: color(PALETTE.wall) },
      uHaze: { value: color(PALETTE.haze) },
      uOcclusion: { value: LOOK.occlusion },
      uWallShade: { value: LOOK.wallShade },
      uGlowStrength: { value: LOOK.glow },
      uGlowSpread: { value: LOOK.glowSpread },
      uGlowLift: { value: LOOK.glowLift },
      uGlowFloor: { value: LOOK.glowFloor },
      uGrain: { value: LOOK.grain },
      uAtmosphere: { value: LOOK.atmosphere },
    };

    // enough segments for the longest view any profile draws
    const longest = Math.max(...Object.values(PROFILES).map((p) => p.viewDistance));
    this.capacity = Math.ceil((longest + TUNNEL.behind) / TUNNEL.segmentLength) + 1;
    this.geometry = this.buildGeometry();
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: tunnelVertex,
      fragmentShader: tunnelFragment,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false; // positions are made in the shader
    this.scene.add(this.mesh);

    // the image quads: one unit square, scaled to the work's size; in strips
    // across, so the vertex shader can lay it onto the wall's curve
    this.panelGeometry = new THREE.PlaneGeometry(1, 1, 24, 1);
    // shared by every work's material: the turn's centre, and the open work
    this.panelShared = {
      uPivot: { value: new THREE.Vector3() },
      uFocus: { value: new THREE.Vector4(0, 0, 0, 0) },
    };
    // two images per square (one each wall), over the longest view
    // as many as the closest spacing fits over the longest view
    // (the outer wall's works an image width plus the least gap apart, the
    // inner wall's fewer - all one project's, at most, if it is the only one)
    const tightest = Math.min(...Object.values(PROFILES).map((p) => p.square * (PLACEMENT.fill + PLACEMENT.gap.min)));
    this.instanceCapacity = (Math.ceil((longest + TUNNEL.behind + 8) / tightest) + 2) * 2;
    this.matrix = new THREE.Matrix4();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.point = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.facing = new THREE.Quaternion();
    this.ink = color(PALETTE.deck);
    this.paper = color(PALETTE.paper);
    // the names are set in the site's italic face, once it has loaded
    this.fontReady = (document.fonts?.load?.('italic 48px "Apply"') ?? Promise.resolve()).catch(() => null);

    this.travel = createTravel({
      omega: this.reduced ? TRAVEL.reducedOmega : TRAVEL.omega,
      maxLead: TRAVEL.maxLead,
      min: TRAVEL.start,
    });
    this.eye = [0, 0, 0];
    this.ahead = [0, 0, 0];
    this.side = [0, 0, 0];
    this.pose = [0, 0, 0, 0];

    this.category = DEFAULT_CATEGORY;
    this.bindInput();
    this.bindLifecycle();
    this.resize();
    this.setCategory(DEFAULT_CATEGORY);
    this.place();
    // drawn before the page transition opens onto it
    this.renderer.compile(this.scene, this.camera);
    this.render();

    this.tick = this.tick.bind(this);
    gsap.ticker.add(this.tick);
    if (debug) window.__tunnel = this;
  }

  // One straight segment: four faces (floor, ceiling, left, right), each a
  // strip two vertices wide and rowsPerSegment long. Faces are flat across,
  // so only the length needs steps (for the bend).
  buildGeometry() {
    const rows = TUNNEL.rowsPerSegment;
    const grid = [];
    const face = [];
    const index = [];
    for (let f = 0; f < 4; f++) {
      const first = grid.length / 2;
      for (let r = 0; r <= rows; r++) {
        const along = r / rows;
        grid.push(-1, along, 1, along);
        face.push(f, f);
      }
      for (let r = 0; r < rows; r++) {
        const a = first + r * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute("aGrid", new THREE.Float32BufferAttribute(grid, 2));
    geometry.setAttribute("aFace", new THREE.Float32BufferAttribute(face, 1));
    // three needs a position attribute to size the draw; the shader ignores it
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(grid.length * 1.5), 3));
    this.starts = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity), 1);
    this.starts.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("aStart", this.starts);
    this.poses = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.poses.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("aPose", this.poses);
    geometry.instanceCount = this.capacity;
    return geometry;
  }

  // -- input ----------------------------------------------------------------

  bindInput() {
    const stage = this.stage;
    // wheel and touchpad: one event moves the target at most so far, and
    // the lead cap (travel.js) bounds the pace however hard the scroll
    this.onWheel = (e) => {
      if (e.ctrlKey) return; // pinch-zoom stays the browser's
      e.preventDefault();
      let d = e.deltaY;
      if (e.deltaMode === 1) d *= 16;
      else if (e.deltaMode === 2) d *= window.innerHeight;
      d = Math.max(-TRAVEL.maxWheelEvent, Math.min(TRAVEL.maxWheelEvent, d));
      this.push(d * TRAVEL.wheel);
    };
    stage.addEventListener("wheel", this.onWheel, { passive: false });

    // touch and pen: drag up to go forward; a swipe carries on a little.
    // The stage has touch-action: none, so the browser neither scrolls nor
    // pulls to refresh underneath. A press that hardly moves is a tap or a
    // click, on a project or not (tap).
    this.drag = null;
    this.onPointerDown = (e) => {
      this.down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, type: e.pointerType, button: e.button };
      const mouse = e.pointerType === "mouse";
      // the mouse drags the gallery round too - from the space between the
      // works, not from one (that is a click), and not while one is open
      if (mouse && (e.button !== 0 || this.focus || this.hitAt(e.clientX, e.clientY))) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, speed: 0, mouse };
      stage.setPointerCapture?.(e.pointerId);
      if (mouse) this.setCursor("grabbing");
    };
    this.onPointerMove = (e) => {
      if (e.pointerType === "mouse") {
        this.mouse = { x: e.clientX, y: e.clientY };
        this.hoverCheck = true;
        const rect = stage.getBoundingClientRect();
        this.lookTarget.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
        this.lookTarget.y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      }
      const drag = this.drag;
      if (!drag || e.pointerId !== drag.id) return;
      // a finger travelling, not tapping: the capsule it showed goes
      const down = this.down;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > FOCUS.tap.distance) this.setHover(null);
      const dy = drag.y - e.clientY;
      const dt = Math.max(1, e.timeStamp - drag.t) / 1000;
      const units = drag.mouse ? (dy + drag.x - e.clientX) * TRAVEL.mouse : dy * TRAVEL.touch;
      this.push(units);
      // smoothed speed, units per second, for the release
      drag.speed = drag.speed * 0.6 + (units / dt) * 0.4;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.t = e.timeStamp;
    };
    this.onPointerUp = (e) => {
      const down = this.down;
      if (down && e.pointerId === down.id) {
        this.down = null;
        const still = Math.hypot(e.clientX - down.x, e.clientY - down.y) <= FOCUS.tap.distance;
        if (e.type === "pointerup" && still && e.timeStamp - down.t <= FOCUS.tap.time && down.button === 0) {
          if (this.drag?.mouse) this.hoverCheck = true; // (the grab cursor goes)
          this.drag = null;
          this.tap(e.clientX, e.clientY, down.type);
          return;
        }
      }
      const drag = this.drag;
      if (!drag || e.pointerId !== drag.id) return;
      this.drag = null;
      if (drag.mouse) this.hoverCheck = true;
      // a finger held still before lifting is not a swipe
      if (e.timeStamp - drag.t < 90) this.push(drag.speed * TRAVEL.fling);
    };
    this.onPointerLeave = (e) => {
      if (e.pointerType !== "mouse") return;
      this.mouse = null;
      this.lookTarget.x = 0;
      this.lookTarget.y = 0;
      this.setHover(null);
    };
    stage.addEventListener("pointerdown", this.onPointerDown);
    stage.addEventListener("pointermove", this.onPointerMove);
    stage.addEventListener("pointerup", this.onPointerUp);
    stage.addEventListener("pointercancel", this.onPointerUp);
    stage.addEventListener("pointerleave", this.onPointerLeave);

    // keyboard: arrows, Page Up / Down and Space, unless something else on
    // the page (a button, the menu) has the keys; Escape closes a project
    this.onKeyDown = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && this.focus && !this.focus.leaving) {
        e.preventDefault();
        this.exit();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target && target !== stage && target !== document.body && target !== document.documentElement) return;
      const step = {
        ArrowDown: TRAVEL.key,
        ArrowUp: -TRAVEL.key,
        PageDown: TRAVEL.page,
        PageUp: -TRAVEL.page,
        " ": e.shiftKey ? -TRAVEL.page : TRAVEL.page,
      }[e.key];
      if (!step) return;
      e.preventDefault();
      this.push(step);
    };
    window.addEventListener("keydown", this.onKeyDown);
  }

  /** one work along the tunnel (1) or back (-1): the arrow buttons */
  step(direction) {
    this.push(direction * (this.layout?.spacing || TRAVEL.page));
  }

  push(units) {
    if (this.focus) return; // the travel waits while a project is open
    this.travel.nudge(units);
    if (!this.moved && Math.abs(this.travel.target - TRAVEL.start) > 1) {
      this.moved = true;
      this.onMove?.();
    }
  }

  // A click opens the project under it, however far off. A tap on a
  // project close by shows the capsule over it first, and a second tap opens
  // it (one further off opens at once: it shows no capsule); a tap anywhere
  // else takes the capsule away. While a project is open, a click or tap
  // anywhere but on it goes back.
  tap(x, y, type) {
    if (this.focus) {
      if (this.hitAt(x, y)?.placement.id !== this.focus.placement.id) this.exit();
      return;
    }
    const hit = this.hitAt(x, y);
    if (!hit) {
      this.setHover(null);
      return;
    }
    const { placement } = hit;
    if (type === "mouse" || hit.distance > this.reach || this.hover?.id === placement.id) this.select(placement);
    else this.setHover(placement);
  }

  // -- lifecycle ------------------------------------------------------------

  bindLifecycle() {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.stage);
    this.visibility = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
    });
    this.visibility.observe(this.stage);
    this.onMotion = () => {
      this.reduced = this.motionQuery.matches;
      this.travel.setOmega(this.reduced ? TRAVEL.reducedOmega : TRAVEL.omega);
      this.dirty = true;
    };
    this.motionQuery.addEventListener("change", this.onMotion);
    this.onLost = (e) => {
      e.preventDefault(); // lets the browser restore it
      this.lost = true;
    };
    this.onRestored = () => {
      this.lost = false;
      this.firstSegment = null; // re-upload the segments
      this.dirty = true;
    };
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
  }

  // Composition for this screen: the profile's tunnel size and turn, squares
  // and LED rhythm, field of view, draw distance and resolution. Also on
  // orientation changes.
  resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.stage.clientWidth);
    const h = Math.max(1, this.stage.clientHeight);
    const profile = profileFor(w);
    if (profile !== this.profile) {
      // a new composition: an open project closes at once
      this.exit({ immediate: true });
      this.setHover(null);
      this.profile = profile;
      this.path = createPath({ radius: profile.radius, straight: TUNNEL.straight, ramp: TUNNEL.ramp, piece: TUNNEL.segmentLength });
      // wrapping starts once everything drawn behind the camera is on the circle
      this.wrapFrom = this.path.circleFrom + TUNNEL.behind + TUNNEL.segmentLength;
      const u = this.uniforms;
      u.uHalf.value = profile.size / 2;
      u.uSquare.value = profile.square;
      // the turn's centre: the walls are circles round it
      const from = this.path.circleFrom;
      const c = this.path.centre(from);
      const r = this.path.right(from);
      this.panelShared.uPivot.value.set(c[0] - r[0] * profile.radius, 0, c[2] - r[2] * profile.radius);
      this.relayout();
      this.reach = FOCUS.reach * (profile.size / PROFILES.desktop.size);
    }

    this.view = profile.viewDistance * (this.lowPower ? 0.9 : 1);
    this.segments = Math.min(this.capacity, Math.ceil((this.view + TUNNEL.behind) / TUNNEL.segmentLength) + 1);
    this.geometry.instanceCount = this.segments;
    this.firstSegment = null;
    this.uniforms.uFogNear.value = this.view * 0.35;
    this.uniforms.uFogFar.value = this.view * 0.95;

    this.camera.aspect = w / h;
    this.baseFov = verticalFov(profile, w / h);
    this.camera.fov = this.baseFov;
    this.camera.far = this.view + TUNNEL.segmentLength;
    this.camera.updateProjectionMatrix();

    this.applyRatio();
  }

  // The resolution to render at: the profile's, lowered on a slow device -
  // but an open project, once the camera has come to it, is drawn as sharp
  // as the screen allows (up to 2x): the view is still, so it costs little.
  applyRatio() {
    const w = Math.max(1, this.stage.clientWidth);
    const h = Math.max(1, this.stage.clientHeight);
    const limit = this.profile.maxRatio * (this.lowPower ? 0.8 : 1);
    this.ratio = Math.max(MIN_RATIO, cappedPixelRatio(limit, w, h) * this.ratioScale);
    const held = this.focus && !this.focusTween && !this.focus.leaving;
    const ratio = held ? Math.max(this.ratio, FOCUS_RATIO()) : this.ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.dirty = true;
  }

  // the selected category's projects laid out in this profile's squares
  relayout() {
    if (!this.profile) return;
    const profile = this.profile;
    const websites = this.category === "websites";
    this.layout = layoutForCategory(this.category, profile);
    this.items = this.layout.items;
    // the glows keep time with the works: each wall's rhythm, and the size
    // of its images (every image in a category has the same frame)
    const { right, left } = rhythmOf(this.layout);
    const w = (websites ? PLACEMENT.wide : PLACEMENT.fill) * profile.square * 0.5;
    const h = (websites ? PLACEMENT.wide / PLACEMENT.screen : PLACEMENT.fill) * profile.square * 0.5;
    const f = PLACEMENT.feature;
    this.rhythm = { right, left };
    this.uniforms.uGlowRight.value.set(right.first, right.spacing, w, h);
    this.uniforms.uGlowLeft.value.set(left.first, left.spacing, w * f, h * f);
    this.uniforms.uGlowOn.value = this.items.length ? 1 : 0;
  }

  // camera on the path, looking along it - or on its way to an open project,
  // or there; segments and images around it
  place() {
    const { segmentLength, behind } = TUNNEL;
    const profile = this.profile;
    const position = this.travel.position;
    const wrap = this.layout.wrap;
    // (the travel holds still while a project is open, so the base does too)
    this.base = position > this.wrapFrom ? Math.floor((position - this.wrapFrom) / wrap) * wrap : 0;
    let local = position - this.base;

    const focus = this.focus;
    if (focus) {
      // where the camera is going: its distance along the tunnel, across it,
      // and its height (see focusPose); the camera eases there by k, along
      // the tunnel and never through a wall, turning from looking along the
      // tunnel to facing the project as it comes
      const end = this.focusPose(focus);
      const k = focus.k;
      local += (end.s - local) * k;
      this.aim(local);
      const right = this.path.right(local, this.ahead);
      const lat = (end.lat - this.lane()) * k; // (from the walk's lane to the project)
      this.camera.position.x += right[0] * lat;
      this.camera.position.z += right[2] * lat;
      this.camera.position.y = profile.eye + (end.height - profile.eye) * k;
      this.camera.quaternion.slerp(this.facing, k);
      this.setFov(this.baseFov + (end.fov - this.baseFov) * k);
    } else {
      this.aim(local);
      this.setFov(this.baseFov);
    }
    this.local = local;

    // the glows in the drawn frame; while a work is open, the others' glows
    // and images fade with the camera's approach
    const u = this.uniforms;
    u.uGlowRight.value.x = this.rhythm.right.first - this.base;
    u.uGlowLeft.value.x = this.rhythm.left.first - this.base;
    const shared = this.panelShared.uFocus.value;
    if (focus) {
      const p = focus.placement;
      const a = anchorAt(this.path, p, p.s - this.base, { size: profile.size, inset: PLACEMENT.inset });
      shared.set(a.position[0], a.position[1], a.position[2], focus.k * FOCUS.dim);
      u.uGlowFocus.value.set(p.s - this.base, p.surface === "right" ? 1 : -1, focus.k * FOCUS.dim, 0);
    } else {
      shared.w = 0;
      u.uGlowFocus.value.set(0, 0, 0, 0);
    }

    const first = Math.floor((local - behind) / segmentLength);
    if (first !== this.firstSegment) {
      this.firstSegment = first;
      const starts = this.starts.array;
      const poses = this.poses.array;
      for (let i = 0; i < this.segments; i++) {
        const piece = this.path.pieceAt(first + i);
        starts[i] = piece.start;
        poses.set([piece.x, piece.z, piece.heading, piece.curvature], i * 4);
      }
      this.starts.needsUpdate = true;
      this.poses.needsUpdate = true;
    }

    this.hang(this.base + local);
    this.hoverCheck = true;
  }

  setFov(fov) {
    if (Math.abs(this.camera.fov - fov) < 1e-6) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  // the travelling camera at `s` (drawn distance): on the path at eye
  // height, looking along it, leaning the slightest bit into the turn
  aim(s) {
    const profile = this.profile;
    const eye = this.path.centre(s, this.eye);
    const ahead = this.path.centre(s + profile.lookAhead, this.ahead);
    // off the middle, towards the right wall, looking along the walk
    const lane = this.lane();
    const side = this.path.right(s, this.side);
    this.camera.position.set(eye[0] + side[0] * lane, profile.eye, eye[2] + side[2] * lane);
    this.path.right(s + profile.lookAhead, side);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(ahead[0] + side[0] * lane, profile.eye, ahead[2] + side[2] * lane);
    this.camera.rotateZ(this.path.curvature(s + profile.lookAhead * 0.5) * profile.roll);
    // and a little towards the mouse
    const { yaw, pitch } = FOCUS.look;
    if (this.look.x || this.look.y) {
      this.camera.rotateY((-this.look.x * yaw * Math.PI) / 180);
      this.camera.rotateX((-this.look.y * pitch * Math.PI) / 180);
    }
  }

  // how far the walk runs off the tunnel's middle (world units, + right)
  lane() {
    return this.profile.lane * this.profile.size;
  }

  // the view eases towards the mouse (not with reduced motion); true while
  // it is still turning
  easeLook(dt) {
    const target = this.reduced ? { x: 0, y: 0 } : this.lookTarget;
    const look = this.look;
    const dx = target.x - look.x;
    const dy = target.y - look.y;
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
      look.x = target.x;
      look.y = target.y;
      return false;
    }
    const a = this.reduced ? 1 : 1 - Math.exp(-FOCUS.look.ease * dt);
    look.x += dx * a;
    look.y += dy * a;
    return true;
  }

  // Facing an open project: straight out from its wall, level with it, and
  // as far back as frames it - its image and name - with room around them
  // on this screen, and a little of the works either side of it in view. Also sets `this.facing`, the camera's turn there.
  focusPose({ placement, boxes }) {
    const profile = this.profile;
    const { square, size } = profile;
    // a profile may frame its open works its own way (config.js: mobile)
    const F = profile.focus ? { ...FOCUS, ...profile.focus } : FOCUS;
    const s = placement.s - this.base;
    const side = placement.surface === "right" ? 1 : -1;
    const aspect = this.camera.aspect;
    const tanV = Math.tan((Math.min(this.baseFov, F.fov ?? this.baseFov) * Math.PI) / 360);
    const tanH = tanV * aspect;
    const w = boxes.group[0] * placement.scale;
    const h = boxes.group[1] * placement.scale;
    // the neighbours (the same size, a spacing away along the tunnel, on the
    // same wall): their near edges and a little more, round the wall's curve
    // (the turn's angle; the outer wall curves towards the camera, the inner away)
    const wall = profile.radius + (side * size) / 2;
    const turn = this.rhythm[placement.surface].spacing / profile.radius - ((w * square) / 2 - F.peek * square) / wall;
    const across = wall * Math.sin(turn);
    const toward = side * wall * (1 - Math.cos(turn));
    const back = Math.max((w * square) / 2 / tanH / F.frameWidth, (h * square) / 2 / tanV / F.frameHeight, F.widen ? across / tanH + toward : 0);
    const distance = Math.min(size - F.clearance, Math.max(F.nearest, back));
    const lat = side * (size / 2 - distance);
    // where the tunnel is too narrow to stand back far enough (a large work,
    // a narrow screen), the view widens instead, so the work is never cut -
    // and a little, as far as F.widen, to keep the neighbours in view
    const beside = Math.min(tanV * F.widen, across / Math.max(0.1, distance - toward) / aspect);
    const needV = Math.max(tanV, beside, (w * square) / 2 / distance / F.frameWidth / aspect, (h * square) / 2 / distance / F.frameHeight);
    const fov = Math.min(110, (Math.atan(needV) * 360) / Math.PI);
    const height = placement.height;

    const centre = this.path.centre(s);
    const right = this.path.right(s);
    this.point.set(centre[0] + right[0] * lat, height, centre[2] + right[2] * lat);
    const a = anchorAt(this.path, placement, s, { size, inset: PLACEMENT.inset });
    this.target.set(a.position[0], a.position[1], a.position[2]);
    this.matrix.lookAt(this.point, this.target, this.camera.up.set(0, 1, 0));
    this.facing.setFromRotationMatrix(this.matrix);
    return { s, lat, height, fov };
  }

  // the projects in view, each an instance of its project's mesh, on its wall
  hang(position) {
    const { behind } = TUNNEL;
    const square = this.profile.square;
    const qx = PLACEMENT.quad[0] * square;
    const qy = PLACEMENT.quad[1] * square;
    for (const entry of this.textures.values()) {
      if (!entry.mesh) continue;
      entry.mesh.count = 0;
      entry.placements.length = 0;
    }
    for (const placement of placementsBetween(this.layout, position - behind - square, position + this.view)) {
      const entry = this.textures.get(placement.item.id);
      if (!entry?.mesh || entry.mesh.count >= this.instanceCapacity) continue;
      const a = anchorAt(this.path, placement, placement.s - this.base, {
        size: this.profile.size,
        inset: PLACEMENT.inset,
      });
      // columns: the quad's right, up and facing, scaled to its size (the
      // inner wall's works larger)
      const [ax, , az] = a.across;
      const [nx, , nz] = a.normal;
      const [px, py, pz] = a.position;
      const k = placement.scale;
      this.matrix.set(ax * qx * k, 0, nx, px, 0, qy * k, 0, py, az * qx * k, 0, nz, pz, 0, 0, 0, 1);
      const i = entry.mesh.count++;
      entry.mesh.setMatrixAt(i, this.matrix);
      entry.placements[i] = placement;
    }
    for (const entry of this.textures.values()) {
      if (!entry.mesh) continue;
      entry.mesh.visible = entry.mesh.count > 0;
      entry.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  render() {
    if (this.lost) return;
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }

  tick(time, deltaMs) {
    if (this.disposed || !this.onScreen || document.hidden || this.lost) return;
    const dt = Math.min(deltaMs, 100) / 1000;
    const looking = this.easeLook(dt);
    const moving = !this.travel.resting || !!this.focusTween || looking;
    this.travel.step(dt);
    this.fadeImages(dt);
    // with reduced motion the light holds still, and frames are drawn only
    // when something changed
    if (!this.reduced) this.time += dt;
    if (!this.reduced || moving || this.dirty) {
      this.uniforms.uTime.value = this.time;
      this.place();
      this.render();
      // (not over an open project: drawn finer on purpose, and still)
      if (!this.focus) this.watchFrames(deltaMs);
    }
    this.updateHover();
  }

  // A device that can't keep up renders at a lower resolution: the median
  // frame of each window over target steps it down (never back up, so it
  // doesn't flicker between the two).
  watchFrames(deltaMs) {
    if (!deltaMs || deltaMs > 250) return;
    const frames = this.slowFrames;
    frames.push(deltaMs);
    if (frames.length < 30) return;
    const median = [...frames].sort((a, b) => a - b)[frames.length >> 1];
    frames.length = 0;
    if (median > 1000 / 45 && this.ratio > MIN_RATIO) {
      this.ratioScale *= RATIO_STEP;
      this.resize();
    }
  }

  // -- projects ---------------------------------------------------------------

  /** The selected category: lays out its projects and loads their images. */
  setCategory(id) {
    if (id !== this.category) {
      this.exit({ immediate: true });
      this.setHover(null);
    }
    this.category = id;
    this.relayout();
    this.loadImages();
    this.dirty = true;
  }

  // The category's images, most urgent first: those in view, then those the
  // visitor is travelling towards, then the rest; once they are in, while
  // the page is idle, the other categories' (so a switch shows them at once).
  // Textures already made are kept across switches. (imageLoading.js)
  loadImages() {
    if (!this.layout) return;
    const position = Math.max(0, this.travel.position - (this.base || 0));
    const direction = this.travel.velocity < 0 ? -1 : 1;
    const order = loadOrder(this.layout, position, { direction, view: this.view });
    const pending = order.map(({ item, priority }) => this.load(item, priority));
    const token = (this.loadToken = (this.loadToken || 0) + 1);
    Promise.allSettled(pending).then(() => {
      if (this.disposed || token !== this.loadToken) return;
      this.whenIdle(() => {
        for (const { id } of WORK_CATEGORIES) {
          if (id === this.category) continue;
          const layout = layoutForCategory(id, this.profile);
          for (const { item } of loadOrder(layout, position, { view: this.view })) this.load(item, PRIORITY.idle);
        }
      });
    });
  }

  whenIdle(callback) {
    if (this.idleHandle) return;
    const run = () => {
      this.idleHandle = null;
      if (!this.disposed) callback();
    };
    this.idleHandle =
      typeof requestIdleCallback === "function"
        ? { idle: requestIdleCallback(run, { timeout: 2500 }) }
        : { timeout: setTimeout(run, 400) };
  }

  // A project's image as a texture, once: fetched and decoded in the
  // background from a copy sized for its texture (imageLoading.js), its
  // backdrop crop applied, scaled to the screen's texture size (smaller on
  // phones and low-powered devices) and uploaded to the GPU before its panel
  // is shown. Returns a promise that settles when it is ready (or failed).
  load(item, priority = PRIORITY.category) {
    const existing = this.textures.get(item.id);
    if (existing) {
      if (!existing.ready && !existing.failed) bumpImage(existing.url, priority);
      return existing.loaded;
    }
    const url = imageUrlFor(item, this.profile, this.lowPower);
    const entry = { url, ready: false, fade: 0, material: null, texture: null, name: null, boxes: null, mesh: null, placements: [] };
    this.textures.set(item.id, entry);
    entry.loaded = decodedImage(url, priority)
      // (a missing copy falls back to the original)
      .catch(() => (url !== item.src && !this.disposed ? decodedImage(item.src, priority) : Promise.reject()))
      .then((image) => {
        forgetImage(url);
        forgetImage(item.src);
        if (this.disposed) return;
        const texture = this.imageTexture(image, item, textureSizeFor(this.profile, this.lowPower));
        const canvas = texture.image;
        // packaging covering its square, websites in their wide frame; the
        // name under the image, the two centred in their place
        const fit = fitFor(item.category, canvas.width / canvas.height, PLACEMENT);
        const boxes = boxesFor(fit.size, this.profile.label ?? PLACEMENT.label);
        const name = this.nameTexture(item.title);
        const u = this.uniforms;
        entry.texture = texture;
        entry.name = name;
        entry.boxes = boxes;
        entry.material = new THREE.ShaderMaterial({
          uniforms: {
            uMap: { value: texture },
            uName: { value: name.texture },
            uNamed: { value: 0 },
            uCard: { value: 0 },
            uPaper: { value: this.paper },
            uQuad: { value: new THREE.Vector2(...PLACEMENT.quad) },
            uImage: { value: new THREE.Vector4(...boxes.image) },
            uLabel: { value: new THREE.Vector4(...boxes.label) },
            uInk: { value: this.ink },
            uCrop: { value: new THREE.Vector4(...fit.crop) },
            uOpacity: { value: 0 },
            uLit: { value: 0.98 },
            uSquare: u.uSquare,
            uPivot: this.panelShared.uPivot,
            uFocus: this.panelShared.uFocus,
            uHaze: u.uHaze,
            uFogNear: u.uFogNear,
            uFogFar: u.uFogFar,
            uFog: u.uFog,
          },
          vertexShader: panelVertex,
          fragmentShader: panelFragment,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
        });
        const mesh = new THREE.InstancedMesh(this.panelGeometry, entry.material, this.instanceCapacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false; // instances move every frame
        mesh.renderOrder = 1; // after the tunnel, over its wall
        mesh.userData.entry = entry;
        entry.mesh = mesh;
        this.scene.add(mesh);
        entry.ready = true;
        this.dirty = true;
        name.ready.then((card) => {
          if (this.disposed) return;
          entry.material.uniforms.uNamed.value = 1;
          entry.material.uniforms.uCard.value = card || 0;
          this.dirty = true;
        });
      })
      .catch(() => {
        // a missing image leaves its square empty; the rest still hang
        entry.failed = true;
      });
    return entry.loaded;
  }

  // A project's image, cropped and drawn to a texture no longer than `longest`
  // (px), uploaded now: one image at a time, not all in the frame they first show.
  imageTexture(image, item, longest) {
    const crop = item.crop || { x: 0, y: 0, w: 1, h: 1 };
    const sw = image.naturalWidth * crop.w;
    const sh = image.naturalHeight * crop.h;
    const scale = Math.min(1, longest / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, image.naturalWidth * crop.x, image.naturalHeight * crop.y, sw, sh, 0, 0, canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = this.anisotropy;
    if (!this.lost) this.renderer.initTexture(texture);
    return texture;
  }

  // The open project's image, on a profile that sharpens it (config.js
  // `sharp`): a copy as fine as the work is drawn on this screen, swapped in
  // once decoded; the walk's own texture comes back on Exit (unsharpen), so
  // only the one open work ever holds the finer copy.
  sharpen(entry, item) {
    const cap = this.profile.sharp;
    if (!cap || entry.sharp) return;
    const crop = item.crop || { w: 1, h: 1 };
    const ratio = Math.max(this.ratio, FOCUS_RATIO()); // as the open view is drawn
    const longest = Math.min(cap, Math.ceil(Math.max(window.innerWidth, window.innerHeight * 0.7) * ratio));
    if (longest <= textureSizeFor(this.profile, this.lowPower) * 1.2) return;
    const url = projectImageFor(item.src, Math.ceil(longest / Math.min(crop.w, crop.h)));
    const sharp = { url, texture: null };
    entry.sharp = sharp;
    decodedImage(url, PRIORITY.view)
      .then((image) => {
        forgetImage(url);
        if (this.disposed || entry.sharp !== sharp) return;
        sharp.texture = this.imageTexture(image, item, longest);
        entry.material.uniforms.uMap.value = sharp.texture;
        this.dirty = true;
      })
      .catch(() => {
        if (entry.sharp === sharp) entry.sharp = null;
      });
  }

  unsharpen(entry) {
    const sharp = entry?.sharp;
    if (!sharp) return;
    entry.sharp = null;
    if (entry.material) entry.material.uniforms.uMap.value = entry.texture;
    sharp.texture?.dispose();
    this.dirty = true;
  }

  // a loaded image appears gently (at once with reduced motion)
  fadeImages(dt) {
    for (const entry of this.textures.values()) {
      if (!entry.ready || entry.fade >= 1) continue;
      entry.fade = this.reduced ? 1 : Math.min(1, entry.fade + dt / PLACEMENT.fadeIn);
      entry.material.uniforms.uOpacity.value = entry.fade * entry.fade * (3 - 2 * entry.fade);
      this.dirty = true;
    }
  }

  // A project's name, for under its image: set once in the site's mono face,
  // uppercase and spaced like its labels, white on clear (the shader inks it),
  // at one size for every project - smaller only if a long name needs it.
  nameTexture(title) {
    const { width, height } = this.profile.label ?? PLACEMENT.label;
    const canvas = document.createElement("canvas");
    canvas.width = this.profile.nameCanvas ?? (this.lowPower ? 1024 : 1536);
    canvas.height = Math.round((canvas.width * height) / width);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = this.anisotropy;
    const ready = this.fontReady.then(() => {
      if (this.disposed) return;
      const ctx = canvas.getContext("2d");
      const text = String(title || "").toUpperCase();
      const set = (px) => {
        ctx.font = `italic ${px}px "Apply", serif`;
        if ("letterSpacing" in ctx) ctx.letterSpacing = `${(px * 0.16).toFixed(2)}px`;
      };
      let px = canvas.height * 0.36;
      set(px);
      // room for the card's padding either side (the shader draws the card)
      const pad = canvas.height * 0.6;
      const room = canvas.width - pad * 2;
      let measured = ctx.measureText(text).width;
      if (measured > room) {
        px *= room / measured;
        set(px);
        measured = ctx.measureText(text).width;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // the spacing also follows the last letter: half of it back to centre
      const spacing = "letterSpacing" in ctx ? px * 0.16 : 0;
      ctx.fillText(text, canvas.width / 2 + spacing / 2, canvas.height / 2);
      texture.needsUpdate = true;
      // the card's half width, in squares: the text and its padding
      return (Math.min(canvas.width, measured - spacing + pad * 2) / canvas.width) * (width / 2);
    });
    return { texture, ready };
  }

  // the placement whose image (or name) is under a point on screen, client
  // px, and how far off it is: { placement, distance }
  hitAt(clientX, clientY) {
    if (!this.layout) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const shown = [...this.textures.values()].filter((entry) => entry.mesh?.visible && entry.fade > 0.5).map((entry) => entry.mesh);
    // instances move every frame: their bounds are measured afresh
    shown.forEach((mesh) => (mesh.boundingSphere = null));
    const [qx, qy] = PLACEMENT.quad;
    for (const hit of this.raycaster.intersectObjects(shown, false)) {
      const entry = hit.object.userData.entry;
      const placement = entry.placements[hit.instanceId];
      if (!placement || !hit.uv) continue;
      const x = (hit.uv.x - 0.5) * qx;
      const y = (hit.uv.y - 0.5) * qy;
      const { image, label } = entry.boxes;
      const onImage = Math.abs(x - image[0]) <= image[2] && Math.abs(y - image[1]) <= image[3];
      const onName = Math.abs(x - label[0]) <= image[2] && Math.abs(y - label[1]) <= label[3];
      // on the project itself, not the clear quad or the shadow around it
      if (onImage || onName) return { placement, distance: hit.distance };
    }
    return null;
  }

  /**
   * The project under a point on screen (client pixels), or null:
   * { id, index, item }.
   */
  projectAt(clientX, clientY) {
    const placement = this.hitAt(clientX, clientY)?.placement;
    if (!placement) return null;
    const { id, index, item } = placement;
    return { id, index, item };
  }

  setCursor(cursor) {
    if (this.stage.style.cursor !== cursor) this.stage.style.cursor = cursor;
  }

  setHover(placement) {
    if (placement && placement.id === this.hover?.id) return;
    this.hover = placement || null;
    this.hoverCheck = true;
  }

  // The mouse's project, looked for again whenever the mouse or the camera
  // has moved; and the capsule kept over its image, wherever that goes.
  updateHover() {
    if (this.hoverCheck && this.mouse && !this.focus) {
      // any work under the mouse can be clicked; only one close by shows
      // the capsule
      const hit = this.hitAt(this.mouse.x, this.mouse.y);
      this.setCursor(this.drag?.mouse ? "grabbing" : hit ? "pointer" : "grab");
      this.setHover(hit && !this.drag && hit.distance <= this.reach ? hit.placement : null);
    } else if (this.focus || !this.mouse) {
      this.setCursor("");
    }
    if (!this.hoverCheck) return;
    this.hoverCheck = false;
    const el = this.hoverEl;
    if (!el) return;
    let at = "";
    const hover = this.focus ? null : this.hover;
    const entry = hover && this.textures.get(hover.item.id);
    if (entry?.boxes) {
      const { size, square } = this.profile;
      const a = anchorAt(this.path, hover, hover.s - this.base, { size, inset: PLACEMENT.inset });
      this.point.set(a.position[0], a.position[1] + entry.boxes.image[1] * square, a.position[2]).project(this.camera);
      const { x, y, z } = this.point;
      if (z < 1 && Math.abs(x) < 0.98 && Math.abs(y) < 0.98) {
        const w = this.stage.clientWidth;
        const h = this.stage.clientHeight;
        const pill = el.firstElementChild;
        const rx = (pill?.offsetWidth || 0) / 2 + 12;
        const ry = (pill?.offsetHeight || 0) / 2 + 12;
        // with the mouse: beside the pointer, following it; on touch: over the image
        let px = ((x + 1) / 2) * w;
        let py = ((1 - y) / 2) * h;
        if (this.mouse) {
          const rect = this.stage.getBoundingClientRect();
          px = this.mouse.x - rect.left + rx + 2;
          py = this.mouse.y - rect.top + ry + 6;
        }
        // kept whole on screen, however near its edge the image is
        px = Math.min(w - rx, Math.max(rx, px));
        py = Math.min(h - ry, Math.max(ry, py));
        at = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      }
    }
    if (at && at !== this.hoverAt) el.style.transform = at;
    if (!at !== !this.hoverAt) {
      if (at) el.dataset.show = "";
      else delete el.dataset.show;
    }
    this.hoverAt = at;
  }

  /** Opens a placement: the camera comes round to face it. */
  select(placement) {
    if (this.focus || !placement) return;
    const entry = this.textures.get(placement.item.id);
    if (!entry?.boxes) return;
    // the gallery holds where it is, to come back to
    this.travel.jump(this.travel.position);
    this.setHover(null);
    const away = Math.abs(placement.s - this.travel.position);
    const duration = this.reduced ? 0 : FOCUS.duration + FOCUS.farther * Math.min(1, away / 40);
    const focus = { placement, boxes: entry.boxes, k: 0, duration, leaving: false };
    this.focus = focus;
    this.sharpen(entry, placement.item);
    this.focusTween = gsap.to(focus, {
      k: 1,
      duration,
      ease: "power2.inOut",
      onUpdate: () => (this.dirty = true),
      onComplete: () => {
        this.focusTween = null;
        this.applyRatio(); // arrived: sharpen the view
      },
    });
    this.dirty = true;
    this.onSelect?.({ id: placement.id, item: placement.item });
  }

  /** Closes the open project: the camera goes back to exactly where it was. */
  exit({ immediate = false } = {}) {
    const focus = this.focus;
    if (!focus || focus.leaving) return;
    focus.leaving = true;
    this.focusTween?.kill();
    this.applyRatio(); // back to the walk's resolution
    this.onSelect?.(null);
    const done = () => {
      this.unsharpen(this.textures.get(focus.placement.item.id));
      if (this.focus === focus) this.focus = null;
      this.focusTween = null;
      this.dirty = true;
      this.hoverCheck = true;
    };
    if (immediate || this.reduced || focus.k <= 0) {
      done();
      return;
    }
    this.focusTween = gsap.to(focus, {
      k: 0,
      duration: focus.duration * Math.max(0.5, focus.k),
      ease: "power2.inOut",
      onUpdate: () => (this.dirty = true),
      onComplete: done,
    });
  }

  /** Virtual distance along the tunnel -> the frame the scene is drawn in. */
  toLocal(s) {
    return s - this.base;
  }

  dispose() {
    this.disposed = true;
    gsap.ticker.remove(this.tick);
    this.resizeObserver.disconnect();
    this.visibility.disconnect();
    this.motionQuery.removeEventListener("change", this.onMotion);
    const stage = this.stage;
    stage.removeEventListener("wheel", this.onWheel);
    stage.removeEventListener("pointerdown", this.onPointerDown);
    stage.removeEventListener("pointermove", this.onPointerMove);
    stage.removeEventListener("pointerup", this.onPointerUp);
    stage.removeEventListener("pointercancel", this.onPointerUp);
    stage.removeEventListener("pointerleave", this.onPointerLeave);
    this.focusTween?.kill();
    window.removeEventListener("keydown", this.onKeyDown);
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    // requests not yet started are dropped (those under way finish into the cache)
    cancelQueued();
    if (this.idleHandle?.idle) cancelIdleCallback(this.idleHandle.idle);
    if (this.idleHandle?.timeout) clearTimeout(this.idleHandle.timeout);
    this.idleHandle = null;
    for (const entry of this.textures.values()) {
      entry.mesh?.dispose();
      entry.texture?.dispose();
      entry.name?.texture.dispose();
      entry.sharp?.texture?.dispose();
      entry.material?.dispose();
    }
    this.textures.clear();
    this.panelGeometry.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    if (window.__tunnel === this) delete window.__tunnel;
  }
}
