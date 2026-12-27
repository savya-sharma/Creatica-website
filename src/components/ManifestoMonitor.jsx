"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { vertexShader, fragmentShader } from "./shaders/monitorDisplayShader";
import { projects } from "@/data/projects";
import { whenIdle } from "@/lib/whenIdle";
import { onPageEntered } from "@/lib/preloader";
import { whenNoTransition } from "@/lib/pageCurtain";
import { splitReveal } from "@/lib/splitReveal";

const MONITOR_PROJECTS = projects.map((project) => ({
  name: project.name,
  image: project.image,
}));

// Above the phone layout the section is shorter than the screen (globals.css:
// .manifesto, 75svh) while the scene was composed for a full-screen one: the
// camera comes in by the same share, so the monitor keeps its size on screen
// and only the empty band around it goes.
const SECTION_SHARE = 0.75;

// matches the CSS (globals.css: the .manifesto-monitor rule under the same
// query) where the 3D viewport switches from filling the whole section to a
// fixed-aspect contained box, framed from the monitor's measured bounds:
// phones, and tablets held upright (full height there left the monitor small
// in a tall, mostly empty section)
const FITTED_QUERY = "(max-width: 640px), (max-width: 1000px) and (orientation: portrait)";

function createScreenGeometry(w, h, r) {
  const shape = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;

  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);

  const geometry = new THREE.ShapeGeometry(shape);
  const positions = geometry.attributes.position;
  const uvs = new Float32Array(positions.count * 2);

  for (let i = 0; i < positions.count; i++) {
    uvs[i * 2] = (positions.getX(i) - x) / w;
    uvs[i * 2 + 1] = (positions.getY(i) - y) / h;
  }

  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

export default function ManifestoMonitor() {
  const containerRef = useRef(null);
  const statementRef = useRef(null);

  // Everything below - renderer, PMREM environment, monitor.glb, textures -
  // used to run synchronously the moment Home mounted, ahead of the hero
  // being usable. It now runs from idle time (see the effect after this).
  function initMonitor(container) {

    let disposed = false;
    let frameId = null;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 1000);
    camera.position.set(0, 0.15, 1);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    renderer.domElement.className = "manifesto-monitor-canvas";
    container.appendChild(renderer.domElement);

    // the monitor material is fully metallic (metalness: 1) with low
    // roughness, so it has virtually no diffuse response - without an
    // environment map to reflect, direct lights alone leave it looking flat
    // black instead of the silver/brushed-metal finish the asset was made for
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;

    scene.add(new THREE.AmbientLight(0xffffff, 5));

    const dirLight = new THREE.DirectionalLight(0xffffff, 2.5);
    dirLight.position.set(15, 10, -5);
    scene.add(dirLight);

    const topLight = new THREE.PointLight(0xffffff, 5, 10);
    topLight.position.set(-5, -2.5, 0);
    topLight.decay = 0.3;
    scene.add(topLight);

    const monitorGroup = new THREE.Group();
    // nudged up from dead-center, clear of the statement anchored near the
    // bottom of the section
    monitorGroup.position.y = 0.03;
    scene.add(monitorGroup);

    const gltfLoader = new GLTFLoader();
    gltfLoader.load("/model/monitor.glb", (gltf) => {
      if (disposed) return;
      const model = gltf.scene;
      const center = new THREE.Box3()
        .setFromObject(model)
        .getCenter(new THREE.Vector3());
      model.position.sub(center);
      // its programs compiled off the main thread first (where the browser
      // can): compiled by the first frame that draws it, they froze the page
      // for most of a second
      const show = () => {
        if (disposed) return;
        monitorGroup.add(model);
        measureMonitor();
        resize();
      };
      renderer.compileAsync(model, camera, scene).then(show, show);
    });

    // The brand images are display-sized copies (1426x1600, ~9 MB each once
    // decoded - see scripts/optimize-brand-images.mjs). The 3353x3763
    // originals were 48 MB each, ~1 GB for the set and twice that counting
    // the bitmaps kept alongside the GPU textures: past iOS WebKit's per-tab
    // memory limit, so the page was killed and reloaded right after the
    // preloader, over and over.
    // Loaded through an <img>, the decode and the flip-Y happen synchronously
    // inside the GPU upload, on the main thread: preloading all of them at
    // once used to freeze the page for seconds right as the preloader handed
    // over to the Hero, stalling its fluid. createImageBitmap
    // decodes (and flips) off the main thread instead; the pixels reaching
    // the GPU are identical - an sRGB texture is uploaded with no colour
    // conversion and no premultiply either way.
    const bitmapLoader =
      typeof createImageBitmap === "function"
        ? new THREE.ImageBitmapLoader().setOptions({
            imageOrientation: "flipY",
            premultiplyAlpha: "none",
          })
        : null;
    const imageLoader = bitmapLoader ? null : new THREE.ImageLoader();
    const textureCache = {};
    const textureReady = {};

    // Returns the texture straight away (callers bind it immediately); its
    // image arrives once decoded, and three uploads it on first use - or
    // earlier, from the idle-time preload below.
    function loadTexture(src) {
      if (textureCache[src]) return textureCache[src];

      const texture = new THREE.Texture();
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      // an ImageBitmap was already flipped while decoding
      texture.flipY = !bitmapLoader;
      textureCache[src] = texture;

      textureReady[src] = new Promise((resolve) => {
        const onImage = (image) => {
          // disposed, or released by trimTextures() while still decoding
          if (disposed || textureCache[src] !== texture) {
            image.close?.();
            resolve();
            return;
          }
          texture.image = image;
          texture.needsUpdate = true;
          // only the image actually on screen sets the screen's aspect - a
          // background preload finishing must not re-fit the current image
          if (displayMaterial.uniforms.map.value === texture) {
            displayMaterial.uniforms.imageAspect.value = image.width / image.height;
          }
          resolve();
        };
        if (bitmapLoader) {
          bitmapLoader.load(src, onImage, undefined, () => resolve());
        } else {
          imageLoader.load(
            src,
            // decode() also runs off the main thread where it can
            (img) => img.decode().catch(() => {}).then(() => onImage(img)),
            undefined,
            () => resolve()
          );
        }
      });

      return texture;
    }

    // The monitor cycles through the brands on its own, each loaded ahead of
    // its turn. Touch devices are the memory-constrained ones, so there only
    // what is on screen and the next image are kept - the rest are freed, GPU
    // and bitmap both; a desktop keeps the set, uploaded in idle time below.
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    function releaseTexture(src) {
      const texture = textureCache[src];
      if (!texture) return;
      delete textureCache[src];
      delete textureReady[src];
      texture.dispose();
      texture.image?.close?.();
    }

    function trimTextures(keep) {
      Object.keys(textureCache).forEach((src) => {
        if (!keep.includes(src)) releaseTexture(src);
      });
    }

    const firstImage = MONITOR_PROJECTS[0].image;
    const firstTexture = loadTexture(firstImage);

    // Pre-warm every brand's texture so no switch has to pay for a decode +
    // GPU upload it's the first to trigger - only once the entry preloader
    // has finished (kicking this off during it competed with its tile
    // animation), and then one image at a time: each is decoded off-thread,
    // then uploaded in browser idle time. Uploading a 48 MB texture still
    // costs the main thread, so they're never batched, and never land in the
    // middle of a busy frame - the Hero (fluid, text) keeps its frames
    // through the whole preload.
    let cancelPendingUpload = () => {};
    async function preloadTextures() {
      for (const project of MONITOR_PROJECTS) {
        if (disposed) return;
        const texture = loadTexture(project.image);
        await textureReady[project.image];
        if (disposed) return;
        if (!texture.image) continue; // failed to load
        await new Promise((resolve) => {
          // initTexture is a no-op for a texture already on screen
          cancelPendingUpload = whenIdle(() => {
            if (!disposed) renderer.initTexture(texture);
            resolve();
          });
        });
      }
    }
    const cancelTexturePreload = canHover
      ? onPageEntered(() => {
          if (!disposed) preloadTextures();
        })
      : () => {};

    const displayMaterial = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: firstTexture },
        imageAspect: { value: 1 },
        planeAspect: { value: 0.28 / 0.235 },
        iResolution: { value: new THREE.Vector2(512, 512) },
        glitchIntensity: { value: 0.0 },
        time: { value: 0.0 },
      },
      vertexShader,
      fragmentShader,
    });

    const displayGeometry = createScreenGeometry(1, 1, 0.03);
    const displayPlane = new THREE.Mesh(displayGeometry, displayMaterial);
    displayPlane.scale.set(0.28, 0.235, 1);
    displayPlane.position.set(-0.008, 0.005, 0.041);
    displayPlane.rotation.set(-0.18, 0, 0);
    monitorGroup.add(displayPlane);

    const mouse = { x: 0, y: 0 };
    const lerpedMouse = { x: 0, y: 0 };
    // latest raw pointer position; resolved against the container's rect
    // once per rendered frame instead of once per pointermove event (a
    // high-polling mouse fires several per frame, each forcing a layout read)
    const rawPointer = { x: 0, y: 0, pending: false };
    const timer = new THREE.Timer();

    // the aspect ratio this scene was composed at (roughly the desktop
    // viewport it was tuned against) - the vertical-FOV camera's
    // horizontal coverage narrows along with the aspect ratio, so any
    // viewport narrower than this needs the camera pulled back further or
    // the monitor's sides get cropped
    const DESKTOP_ASPECT = 1.5;
    const DESKTOP_BREAKPOINT = 1000; // matches the sitewide tablet breakpoint - desktop above this is untouched
    const mobileQuery = window.matchMedia(FITTED_QUERY);
    // only until monitor.glb has loaded - see frameMonitor() below
    const SMALL_SCREEN_ZOOM = 0.2;

    // The phone box is framed from the monitor's measured bounds instead of
    // a distance tuned by hand: the old height-based z * SMALL_SCREEN_ZOOM
    // put the camera *closer* the wider the phone (its box is shorter
    // relative to 768), and aimed at the origin while the monitor sits
    // 0.09 above it - so the top of the bezel ran past the canvas on every
    // phone, worst on the widest ones. The view direction is the composed
    // one (desktop's camera at (0, 0.15, 1)), so the perspective and pitch
    // are unchanged; the camera aims at the monitor's own centre and backs
    // off just far enough that every corner of its bounding box lands within
    // FIT_MARGIN of the canvas edges. The box is 4:3 from the width alone,
    // so Safari's address bar never changes it.
    const VIEW_DIRECTION = new THREE.Vector3(0, 0.15, 1).normalize();
    const FIT_MARGIN = 0.95;
    const fitCenter = new THREE.Vector3();
    const fitCorners = Array.from({ length: 8 }, () => new THREE.Vector3());
    const projected = new THREE.Vector3();
    let monitorMeasured = false;

    // measured at rest: the pointer tilt is not part of the framing
    function measureMonitor() {
      const { x, y } = monitorGroup.rotation;
      monitorGroup.rotation.set(0, 0, 0);
      monitorGroup.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(monitorGroup);
      monitorGroup.rotation.set(x, y, 0);
      box.getCenter(fitCenter);
      fitCorners.forEach((corner, i) =>
        corner.set(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z
        )
      );
      monitorMeasured = true;
    }

    function placeCamera(distance) {
      camera.position.copy(fitCenter).addScaledVector(VIEW_DIRECTION, distance);
      camera.lookAt(fitCenter);
      camera.updateMatrixWorld();
      return fitCorners.every((corner) => {
        projected.copy(corner).applyMatrix4(camera.matrixWorldInverse);
        if (projected.z > -camera.near) return false;
        projected.applyMatrix4(camera.projectionMatrix);
        return Math.abs(projected.x) <= FIT_MARGIN && Math.abs(projected.y) <= FIT_MARGIN;
      });
    }

    // whether the box fits only ever improves with distance: bisect for the
    // closest distance that fits, then settle there
    function frameMonitor() {
      let near = 0;
      let far = 10;
      for (let i = 0; i < 30; i++) {
        const mid = (near + far) / 2;
        if (placeCamera(mid)) far = mid;
        else near = mid;
      }
      placeCamera(far);
    }

    function resize() {
      const { clientWidth: w, clientHeight: h } = container;
      if (!w || !h) return;

      const aspect = w / h;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h);

      if (mobileQuery.matches && monitorMeasured) {
        frameMonitor();
        return;
      }

      // framed as for the full-screen section the scene was composed in (see
      // SECTION_SHARE), then the whole camera brought in by the same share
      const share = mobileQuery.matches ? 1 : SECTION_SHARE;
      const fullHeight = h / share;
      const fullAspect = w / fullHeight;
      let z = Math.max(1, 768 / fullHeight);

      // everything below is tablet/mobile-only - desktop (>1000px) keeps
      // exactly the plain height-based z above, untouched
      if (w <= DESKTOP_BREAKPOINT) {
        // narrower-than-desktop containers show less width at a given
        // distance (frustum width = frustum height * aspect) - pulling the
        // camera back in proportion to how much narrower keeps the same
        // width coverage regardless of the container's absolute size, so
        // this alone is safe for a full-height tablet-portrait fill as
        // much as the small mobile box below
        if (fullAspect < DESKTOP_ASPECT) {
          z *= DESKTOP_ASPECT / fullAspect;
        }

        // the compact mobile monitor box is small enough on an actual
        // phone screen that it still reads too small/thin even after the
        // width correction above, so it gets an additional, deliberate
        // zoom-in. Nothing else in the <=1000px range needs this: a
        // tablet in portrait or a phone in landscape both keep filling
        // the section at a size the correction above already handles
        // correctly - applying this same push-in there was over-zooming
        // the camera almost inside the screen, cropping the monitor on
        // every side
        if (mobileQuery.matches) {
          z *= SMALL_SCREEN_ZOOM;
        }
      }

      // x/y reset too: rotating a phone out of the fitted layout lands here
      // (both coordinates scaled, so the view's pitch stays as composed)
      camera.position.set(0, 0.15 * share, z * share);
      // moving along z without re-aiming shifts the look angle (the camera
      // sits off-axis at y=0.15, so its pitch to the origin depends on z) -
      // this ResizeObserver-driven resize() can fire from layout shifts as
      // small as a hover state changing the list's size, so it has to
      // re-lookAt every time or the monitor drifts off-target
      camera.lookAt(0, 0, 0);
    }

    resize();

    function animate() {
      frameId = requestAnimationFrame(animate);

      timer.update();
      displayMaterial.uniforms.time.value = timer.getElapsed();

      if (rawPointer.pending) {
        rawPointer.pending = false;
        resolvePointer(rawPointer.x, rawPointer.y);
      }

      lerpedMouse.x = gsap.utils.interpolate(lerpedMouse.x, mouse.x, 0.05);
      lerpedMouse.y = gsap.utils.interpolate(lerpedMouse.y, mouse.y, 0.05);
      monitorGroup.rotation.x = lerpedMouse.y * 0.15;
      monitorGroup.rotation.y = lerpedMouse.x * 0.15;

      renderer.render(scene, camera);
    }

    function startAnimating() {
      if (frameId === null) animate();
    }

    function stopAnimating() {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    }

    // (drawing starts once the section is on screen: visibilityObserver below)

    // tracked on window and gated on the container's own geometry, rather
    // than container.addEventListener("pointermove"/"pointerleave") - the
    // statement sits visually on top of this container (a higher z-index
    // sibling, not a child), so the browser's hit-testing would treat a
    // pointer over it as "leaving" the container underneath, resetting the
    // parallax tilt. Computing whether the cursor is within the container's
    // rect directly sidesteps that entirely
    function resolvePointer(clientX, clientY) {
      const rect = container.getBoundingClientRect();
      const withinBounds =
        rect.width > 0 &&
        rect.height > 0 &&
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom;

      if (withinBounds) {
        mouse.x = ((clientX - rect.left) / rect.width - 0.5) * 10;
        mouse.y = ((clientY - rect.top) / rect.height - 0.5) * 5;
      } else {
        mouse.x = 0;
        mouse.y = 0;
      }
    }

    function handlePointerMove(e) {
      // a finger dragging to scroll the page is not aiming at the monitor
      if (!isIntersecting || e.pointerType === "touch") return;
      rawPointer.x = e.clientX;
      rawPointer.y = e.clientY;
      rawPointer.pending = true;
    }

    function handlePointerLeave() {
      rawPointer.pending = false;
      mouse.x = 0;
      mouse.y = 0;
    }

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", handlePointerLeave);

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    let glitchAnimation = null;
    const glitchState = { intensity: 0 };
    let currentSrc = firstImage;

    // `nextSrc` is decoded ahead of time, so the following switch is instant
    function setDisplayImage(src, nextSrc) {
      // only a real change of image gets the glitch transition
      if (src === currentSrc) return;
      currentSrc = src;
      const texture = loadTexture(src);
      displayMaterial.uniforms.map.value = texture;
      if (nextSrc) loadTexture(nextSrc);
      if (!canHover) trimTextures([src, nextSrc]);

      if (glitchAnimation) glitchAnimation.kill();
      glitchState.intensity = 1.0;
      displayMaterial.uniforms.glitchIntensity.value = glitchState.intensity;

      glitchAnimation = gsap.to(glitchState, {
        intensity: 0,
        duration: 0.75,
        ease: "power3.out",
        onUpdate() {
          displayMaterial.uniforms.glitchIntensity.value = glitchState.intensity;
        },
      });

      if (texture.image) {
        displayMaterial.uniforms.imageAspect.value =
          texture.image.width / texture.image.height;
      }
    }

    // the monitor cycles through every brand on its own, on every screen,
    // for as long as the section is in view
    const AUTO_CYCLE_INTERVAL = 2800; // ms each brand stays on screen
    let isIntersecting = false;
    let autoCycleTimer = null;
    let autoCycleIndex = 0;

    const cycleImage = (index) => MONITOR_PROJECTS[index % MONITOR_PROJECTS.length].image;

    function startAutoCycle() {
      if (autoCycleTimer !== null) return;
      loadTexture(cycleImage(autoCycleIndex + 1));
      autoCycleTimer = setInterval(() => {
        autoCycleIndex = (autoCycleIndex + 1) % MONITOR_PROJECTS.length;
        setDisplayImage(cycleImage(autoCycleIndex), cycleImage(autoCycleIndex + 1));
      }, AUTO_CYCLE_INTERVAL);
    }

    function stopAutoCycle() {
      if (autoCycleTimer !== null) {
        clearInterval(autoCycleTimer);
        autoCycleTimer = null;
      }
    }

    function syncAutoCycle() {
      if (isIntersecting) startAutoCycle();
      else stopAutoCycle();
    }

    // pause rendering (and the auto-cycle) while the section is off-screen
    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        isIntersecting = entry.isIntersecting;
        if (isIntersecting) startAnimating();
        else stopAnimating();
        syncAutoCycle();
      },
      { threshold: 0 }
    );
    visibilityObserver.observe(container);

    return () => {
      disposed = true;
      cancelTexturePreload();
      cancelPendingUpload();
      stopAnimating();
      stopAutoCycle();

      window.removeEventListener("pointermove", handlePointerMove);
      document.documentElement.removeEventListener("pointerleave", handlePointerLeave);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();

      if (glitchAnimation) glitchAnimation.kill();

      monitorGroup.traverse((obj) => {
        if (!obj.isMesh) return;
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      });

      displayGeometry.dispose();
      displayMaterial.dispose();
      Object.values(textureCache).forEach((texture) => {
        texture.dispose();
        // decoded bitmaps hold their pixels outside the GPU texture too
        texture.image?.close?.();
      });

      envTexture.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      // release the context now, not whenever it is garbage collected: one
      // piled up per visit, and browsers drop the oldest beyond a limit
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let teardown = null;
    // building it (its environment map above all) holds the main thread for
    // most of a second: not while the entry loader or a page transition is
    // still opening, and then only once the browser is idle
    // (each step may run at once, synchronously: `stops` collects every cancel)
    const stops = [];
    stops.push(
      onPageEntered(() =>
        stops.push(
          whenNoTransition(() =>
            stops.push(
              whenIdle(() => {
                teardown = initMonitor(container);
              }),
            ),
          ),
        ),
      ),
    );
    return () => {
      stops.forEach((stop) => stop());
      teardown?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the statement rises line by line as it scrolls into view
  useEffect(() => {
    const split = splitReveal(statementRef.current);
    return () => split?.revert();
  }, []);

  // the statement is a sibling of the canvas container, not nested inside
  // it, so container.clientWidth/clientHeight (what resize() measures for
  // the camera/renderer) always reflects only the 3D viewport itself. On
  // desktop it sits over the bottom of the section (.manifesto-brands is
  // absolutely positioned via CSS); on mobile it flows directly beneath.
  return (
    <>
      <p className="section-mark manifesto-mark no-select">Our clients</p>
      <div className="manifesto-monitor" ref={containerRef} />
      <div className="manifesto-brands">
        <h2 className="manifesto-statement no-select" ref={statementRef}>
          Brands we’ve helped <em>move forward.</em>
        </h2>
      </div>
    </>
  );
}
