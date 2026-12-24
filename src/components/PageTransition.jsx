"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TRANSITION_CONFIG } from "@/lib/pageTransition/config";
import { withFestival } from "@/festivals/theme";
import { onFestivalChange } from "@/festivals/useFestival";
import { SurfaceTransition } from "@/lib/pageTransition/controller";
import { PageMotion } from "@/lib/pageTransition/pageMotion";
import { lowerCurtain, raiseCurtain, setTransitioning } from "@/lib/pageCurtain";
import { heroReady } from "@/lib/introLoader/readiness";
import { WORK_VIEW } from "@/data/workView";
import { introOpening, onPageEntered } from "@/lib/preloader";
import { whenIdle } from "@/lib/whenIdle";
import { scheduleHomeWarmup } from "@/hero-scene/sceneStore";

// Page transition for in-site navigation (root layout), the entry loader's surface:
//
//   click a same-site link -> the surface spreads from it -> fully covered ->
//   navigate -> wait until the new route has rendered and its fonts and
//   on-screen images are ready -> it tears open from the same point.
//
// The pages move with it (lib/pageTransition/pageMotion.js), and the new page's own
// entrances start once it is opening (lib/pageCurtain.js).
//
// Links keep working as before: a capturing click listener only calls
// preventDefault(), which next/link respects (it skips its own navigation)
// while the link's own onClick still runs. Back/forward can't be covered in
// advance, so the cover snaps on before the new page paints, then reveals.
// A click during a transition retargets it; a page that never arrives is
// revealed anyway after maxWaitMs. Off for reduced motion and without WebGL
// - navigation is then exactly as before.

const normalize = (path) => (path.length > 1 ? path.replace(/\/+$/, "") : path);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const frames = (n) =>
  new Promise((resolve) => {
    const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });

// the incoming page has finished its start-up burst (building WebGL scenes,
// compiling shaders): a few smooth frames in a row, or maxMs at most
function settled(maxMs) {
  return new Promise((resolve) => {
    const start = performance.now();
    let last = start;
    let smooth = 0;
    const step = (now) => {
      smooth = now - last < 40 ? smooth + 1 : 0;
      last = now;
      if (smooth >= 3 || now - start > maxMs) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// the incoming page is ready: committed and painted, web fonts in, the images it
// shows on screen decoded, and the home scene drawn (capped by readyTimeoutMs)
async function pageReady(config) {
  await frames(2);
  const onScreen = Array.from(document.images).filter((img) => {
    if (img.complete) return false;
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
  });
  await Promise.race([
    Promise.all([document.fonts?.ready, heroReady(), ...onScreen.map((img) => img.decode().catch(() => {}))]),
    wait(config.readyTimeoutMs),
  ]);
  await frames(1);
}

export default function PageTransition() {
  const router = useRouter();
  const pathname = usePathname();
  const stateRef = useRef(null);

  // on any other page, the home page's 3D scene is built in idle moments, so
  // the first trip home doesn't wait for it behind the cover
  // (hero-scene/sceneStore.js; a trip back home reuses the visit's own)
  useEffect(() => {
    if (normalize(pathname) === "/") return undefined;
    return scheduleHomeWarmup();
  }, [pathname]);

  // route commits wake whoever is waiting for the new page
  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    state.pathname = pathname;
    state.poke();
  }, [pathname]);

  useEffect(() => {
    // an active festival may recolour it (festivals/registry.js theme)
    const config = withFestival(TRANSITION_CONFIG, "transition");
    if (!config.enabled) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    let disposed = false;
    let ctrl = null;
    let failed = false;
    const motion = new PageMotion(config.pageScale);
    // The surface (its own WebGL context) is made in the first idle moment
    // after the entry loader has opened, not while the page loads (when the
    // GPU is at its busiest and a new context waits on it) - or at once, if a
    // link is followed before then. Null without WebGL: navigation is then plain.
    const surface = () => {
      if (ctrl || failed || disposed) return ctrl;
      try {
        ctrl = new SurfaceTransition(withFestival(TRANSITION_CONFIG, "transition"));
      } catch {
        failed = true; // no WebGL: plain navigation
        return null;
      }
      ctrl.onProgress = (value) => {
        if (!ctrl.revealing) {
          motion.leave(value);
          return;
        }
        motion.enter(value);
        if (value >= config.entranceAt) raiseCurtain();
      };
      // development only: lets the transition be inspected from the console
      if (process.env.NODE_ENV !== "production") window.__pageTransition = ctrl;
      return ctrl;
    };
    let cancelIdle = () => {};
    const stopEntered = onPageEntered(() => {
      cancelIdle = whenIdle(surface);
    });
    const cancelSurface = () => {
      stopEntered();
      cancelIdle();
    };
    // completely hidden: the page can change, and is made ready at its own size
    const hidePage = () => {
      motion.release();
      lowerCurtain();
    };
    // completely shown, whichever way it got there
    const showPage = () => {
      motion.release();
      introOpening.value = 1;
      raiseCurtain();
    };

    // a festival switching on or off while the site is open recolours the
    // cover (back to exactly TRANSITION_CONFIG's colours when none is active)
    const stopFestival = onFestivalChange(() => ctrl?.setColors(withFestival(TRANSITION_CONFIG, "transition")));

    const state = {
      pathname: normalize(window.location.pathname),
      next: null, // { href, path, pop }
      running: false,
      waiters: new Set(),
      poke() {
        state.waiters.forEach((check) => check());
      },
    };
    stateRef.current = state;

    // resolves when `done()` turns true (checked on every route commit and
    // every new request), after `ms`, or on unmount
    const until = (done, ms) =>
      new Promise((resolve) => {
        const timer = setTimeout(finish, ms);
        function finish() {
          clearTimeout(timer);
          state.waiters.delete(check);
          resolve();
        }
        function check() {
          if (disposed || done()) finish();
        }
        state.waiters.add(check);
        check();
      });

    async function run() {
      state.running = true;
      setTransitioning(true);
      while (state.next && !disposed) {
        if (!state.next.pop) {
          // (called back mid-reveal, the new page is still held)
          if (!ctrl.visible) motion.take();
          // (quicker on the way Home: its scene is built under the cover)
          await ctrl.cover(state.next.from, state.next.path === "/" ? config.homeCoverDuration : undefined);
          if (disposed) return;
          // never navigate under a partial cover
          if (!ctrl.covered) continue;
        }
        const target = state.next;
        state.next = null;
        const coveredAt = performance.now();

        hidePage();
        if (!target.pop) router.push(target.href);
        // the route has committed (or a newer request has come in)
        await until(() => normalize(state.pathname) === target.path || !!state.next, config.maxWaitMs);
        if (state.next || disposed) continue;

        await pageReady(config);
        // let the new page's heavy start-up pass, so the reveal plays on
        // smooth frames instead of stalling through them
        await settled(config.settleMaxMs);
        await wait(Math.max(0, config.minCoverMs - (performance.now() - coveredAt)));
        if (state.next || disposed) continue;

        motion.take(true);
        motion.enter(0);
        await ctrl.reveal(target.path === "/" ? config.homeRevealDuration : undefined);
        if (!state.next) showPage();
      }
      state.running = false;
      if (!disposed) setTransitioning(false);
    }

    function request(target) {
      state.next = target;
      if (!target.pop) router.prefetch(target.href);
      // the home page's 3D scene is its own (large) chunk: fetched while the
      // cover spreads, not after it
      if (target.path === "/") import("@/hero-scene/BloomingScene").catch(() => {});
      // the Work tunnel's first images: fetched and decoded under the cover
      if (target.path === "/work" && WORK_VIEW === "tunnel") {
        import("@/workTunnel/imageLoading")
          .then((m) => m.preloadTunnel())
          .catch(() => {});
      }
      state.poke();
      // a new navigation stops a reveal mid-way (cover() then closes it back
      // up); a cover already growing just carries on
      if (ctrl.revealing) ctrl.interrupt();
      if (!state.running) run();
    }

    function onClick(e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      if ("noTransition" in link.dataset) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // same page (incl. hash-only changes): leave it to the browser / Next
      if (normalize(url.pathname) === normalize(window.location.pathname) && url.search === window.location.search) return;
      if (!surface()) return; // no WebGL: plain navigation
      e.preventDefault();
      // from the pointer, or (keyboard) from the link's middle
      const box = link.getBoundingClientRect();
      const from = e.detail ? { x: e.clientX, y: e.clientY } : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      request({ href: url.pathname + url.search + url.hash, path: normalize(url.pathname), pop: false, from });
    }

    function onPopState() {
      const path = normalize(window.location.pathname);
      if (path === normalize(state.pathname)) return; // hash / same page
      if (!surface()) return; // no WebGL: plain navigation
      ctrl.setCovered(); // before React paints the page it is going to
      request({ href: null, path, pop: true });
    }

    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      disposed = true;
      cancelSurface();
      stopFestival();
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      state.waiters.forEach((check) => check());
      stateRef.current = null;
      if (ctrl && window.__pageTransition === ctrl) delete window.__pageTransition;
      ctrl?.dispose();
      showPage();
      setTransitioning(false);
      motion.dispose();
    };
  }, [router]);

  return null;
}
