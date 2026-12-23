// The home page's 3D scene outside the home page (components/Hero.jsx; the
// Contact page shows the same scene from its own viewpoint, ContactScene.jsx):
//
// - kept: a visit's prepared scene, set aside for the next visit, so a return
//   to the home page doesn't wait seconds behind its page transition for the
//   terrain, vegetation, light bake and every shader to be built again
// - warmed: on a visit that starts on another page, the same scene built in
//   that page's idle moments, a piece at a time, so the first trip to the home
//   page is as quick as a return
//
// Either way it is held stopped, drawing nothing, its canvas out of the page,
// and only on devices of the high tier (phones and small or low-memory devices
// build it on arrival, so they never hold its GPU memory behind other pages).

import { QUALITY } from "./config.js";
import { whenNoTransition } from "@/lib/pageCurtain";
import { onPreloaderDone } from "@/lib/preloader";

// The tier describes the device, so it is found once per page load:
// every visit to the home page then gets the same scene, whatever size the
// window happened to be when it was opened.
let deviceTier = null;

export function pickQuality() {
  deviceTier ??= detectQuality();
  return deviceTier;
}

function detectQuality() {
  // a small screen, not just a small window
  const small = Math.max(window.screen.width, window.innerWidth) <= 820;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const cores = navigator.hardwareConcurrency || 8;
  const memory = navigator.deviceMemory || 8;
  return small || coarse || cores <= 4 || memory <= 4 ? QUALITY.low : QUALITY.high;
}

// Whether the browser has WebGL2 at all. Not a trial context: making one (and
// throwing it away) is itself a long pause while the page loads; a device that
// has the API but can't give a context fails in the scene's own creation,
// which falls back to the painted backdrop just the same.
export function hasWebGL2() {
  return typeof window.WebGL2RenderingContext === "function";
}

/** Whether the scene takes pointer parallax (Hero.jsx builds it the same way). */
export function wantsPointerParallax() {
  return (
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  );
}

// -- in use -------------------------------------------------------------------

let users = 0; // pages showing the scene now (the home page, the Contact page)

/** A page shows the scene (no warm-up starts meanwhile). Returns the release. */
export function holdScene() {
  users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users--;
  };
}

// -- kept ---------------------------------------------------------------------

let kept = null; // { scene, quality }

export function keepScene(scene, quality) {
  if (kept && kept.scene !== scene) kept.scene.dispose();
  kept = null;
  if (quality !== QUALITY.high || scene.contextLost) {
    scene.dispose();
    return;
  }
  scene.park();
  kept = { scene, quality };
}

/** The kept scene, now the caller's (null if none, or not for this quality). */
export function takeKeptScene(quality) {
  const taken = kept;
  kept = null;
  if (!taken) return null;
  if (taken.quality !== quality || taken.scene.contextLost) {
    taken.scene.dispose();
    return null;
  }
  return taken.scene;
}

// -- warmed -------------------------------------------------------------------

const WARM_DELAY_MS = 2500; // the page has been open (and still) this long first
const IDLE_TIMEOUT_MS = 4000; // a busy page still gets the next piece built after this
const SLICE_MS = 8; // the longest a piece of the build holds the main thread

let warming = null; // { quality, promise, claimed, cancelled, hurry() }

const idle = (callback) => {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(callback, 60);
  return () => clearTimeout(id);
};

/**
 * The scene being warmed, now the caller's: the rest of it is built at once,
 * and the promise gives it prepared (or null, built afresh then). Null if
 * nothing is being warmed.
 */
export function claimWarmingScene(quality) {
  const w = warming;
  if (!w) return null;
  if (w.quality !== quality) {
    w.cancelled = true;
    w.hurry();
    return null;
  }
  w.claimed = true;
  w.hurry();
  return w.promise;
}

/**
 * On a page other than the home page: warm the home scene once the page has
 * settled (the entry loader gone, no transition running). Returns a cancel for
 * a warm-up that has not started yet; once started it carries on across pages.
 */
export function scheduleHomeWarmup() {
  if (kept || warming) return () => {};
  if (navigator.connection?.saveData) return () => {};
  if (pickQuality() !== QUALITY.high) return () => {};
  let stop = () => {};
  let timer = 0;
  const stopLoader = onPreloaderDone(() => {
    timer = setTimeout(() => {
      stop = whenNoTransition(() => {
        stop = idle(() => warm(pickQuality()));
      });
    }, WARM_DELAY_MS);
  });
  return () => {
    stopLoader();
    clearTimeout(timer);
    stop();
  };
}

function warm(quality) {
  // (the home page has its own by now, or this one is not wanted)
  if (kept || warming || users > 0 || document.hidden || !hasWebGL2()) return;

  const w = { quality, claimed: false, cancelled: false };
  let hurried = false;
  let wake = null;
  w.hurry = () => {
    hurried = true;
    wake?.();
  };
  // the next piece waits for an idle moment, never inside a transition
  // (unless the home page has claimed it: then it is built at once)
  const pause = () =>
    new Promise((resolve) => {
      if (hurried) return resolve();
      let stopIdle = () => {};
      let stopTransition = () => {};
      const finish = () => {
        wake = null;
        stopIdle();
        stopTransition();
        resolve();
      };
      wake = finish;
      stopTransition = whenNoTransition(() => {
        stopIdle = idle(finish);
      });
    });

  // its canvas needs the page's size while it is prepared, unseen
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;contain:strict;overflow:hidden";
  document.body.appendChild(host);

  let scene = null;
  w.promise = (async () => {
    try {
      const { BloomingScene } = await import("./BloomingScene.js");
      await pause();
      if (w.cancelled) return null;
      scene = new BloomingScene(host, quality, { pointerParallax: wantsPointerParallax(), deferBuild: true });
      await scene.buildInSteps(pause, SLICE_MS);
      await pause();
      if (w.cancelled || scene.disposed) return null;
      await scene.prepare();
      if (w.cancelled || scene.disposed || !scene.prepared || scene.contextLost) return null;
      scene.park();
      return scene;
    } catch {
      return null; // built afresh on arrival instead
    } finally {
      host.remove();
    }
  })().then((ready) => {
    if (warming === w) warming = null;
    if (!ready) {
      scene?.dispose();
      return null;
    }
    if (w.claimed) return ready;
    keepScene(ready, quality); // for the first visit to come
    return null;
  });
  warming = w;
}
