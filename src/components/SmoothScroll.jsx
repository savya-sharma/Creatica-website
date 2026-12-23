"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { lenisStore, LENIS_READY_EVENT } from "@/lib/lenis";
import { frameClock } from "@/lib/frameClock";
import { routeHistory } from "@/lib/routeHistory";

gsap.registerPlugin(ScrollTrigger);

// Wheel and touchpad input, normalised before Lenis applies it. Lenis eases
// the page towards a target that each wheel event moves; left alone, a few
// quick touchpad flicks stack into a target far down the page, and the
// eased scroll races there - every scroll-driven section (and the reveals
// they trigger) crossing several stages in an instant. Two caps keep the
// scroll's pace controlled without adding a second smoothing system:
//   MAX_EVENT_DELTA - one event moves the target at most this far (px), so a
//     single burst event cannot leap; an ordinary wheel notch is below it
//   MAX_LEAD - the target may run at most this far ahead of the visible
//     scroll (viewport heights) in the direction of travel; input beyond it
//     is dropped, not saved up. With Lenis's lerp this bounds the scroll's
//     speed (~ lead x 5.7 per second at lerp 0.09), however hard the flicks
// Turning back is never limited (it shrinks the lead), so the page answers
// a change of direction at once. Touch, keys and the scrollbar stay native.
const SCROLL_INPUT = {
  MAX_EVENT_DELTA: 150,
  MAX_LEAD: 0.55,
};

export default function SmoothScroll() {
  const pathname = usePathname();
  const lastPath = useRef(null);

  useEffect(() => {
    let lenis = null;
    const normaliseWheel = (data) => {
      const { event } = data;
      if (!lenis || !event.type.includes("wheel") || event.ctrlKey) return true;
      const cap = SCROLL_INPUT.MAX_EVENT_DELTA;
      let delta = Math.max(-cap, Math.min(cap, data.deltaY));
      const lead = lenis.targetScroll - lenis.animatedScroll;
      if (delta !== 0 && Math.sign(delta) === Math.sign(lead)) {
        const room = window.innerHeight * SCROLL_INPUT.MAX_LEAD - Math.abs(lead);
        if (room <= 0.5) {
          // already at full pace: this event is dropped (and the native
          // scroll it would otherwise cause, too)
          if (event.cancelable) event.preventDefault();
          return false;
        }
        if (Math.abs(delta) > room) delta = Math.sign(delta) * room;
      }
      data.deltaY = delta;
      return true;
    };

    lenis = new Lenis({
      // lower than Lenis's own default (0.1), and lower than this project's
      // previous 0.12, for a smoother, more "premium" trail behind the
      // input - a deliberately modest drop, low enough to read as fluid
      // rather than snappy, not so low it reads as laggy/delayed
      lerp: 0.09,
      // explicit, even though it's Lenis's own default: a reduced-motion
      // preference should fall back to plain native scrolling rather than
      // smoothed/lerped motion
      respectReducedMotion: true,
      // fast wheel / touchpad input, normalised (SCROLL_INPUT above); the
      // Hero chains its own hold after this one
      virtualScroll: normaliseWheel,
    });

    lenisStore.instance = lenis;
    window.dispatchEvent(new CustomEvent(LENIS_READY_EVENT, { detail: lenis }));

    // this is the actual fix for section reveals triggering late during
    // fast scrolling: Lenis was previously driven by its own independent
    // requestAnimationFrame loop, one frame out of step with GSAP/
    // ScrollTrigger's own ticker, and ScrollTrigger only recalculated
    // trigger positions whenever the browser got around to firing a
    // native scroll event. Routing Lenis's raf through gsap.ticker keeps
    // both on the exact same frame clock, and telling ScrollTrigger to
    // update on every Lenis "scroll" tick keeps every trigger's progress
    // reading Lenis's current interpolated position immediately rather
    // than lagging a frame or more behind it.
    const unsubscribeScrollTrigger = lenis.on("scroll", ScrollTrigger.update);

    // One coordinated loop per frame, in this order: Lenis moves the scroll
    // (and, through the listener above, ScrollTrigger reads it and retargets
    // every scrub), then GSAP's root timeline advances every tween to this
    // frame (so a scrubbed animation answers the scroll in the same frame,
    // not the next), then anything rendering on the ticker afterwards (the
    // hero's WebGL scene) draws the result. All three on the browser's
    // vsync-aligned frame timestamp rather than GSAP's whole-millisecond
    // Date.now() clock (lib/frameClock.js), so motion advances evenly on
    // high-refresh displays too.
    let offset = null; // rAF time base -> GSAP's own time base, in ms
    let last = 0;
    function frame(time, deltaTime, tickerFrame, rafTime) {
      let now = typeof rafTime === "number" ? rafTime : performance.now();
      if (now <= last) now = last + 0.01; // never backwards
      last = now;
      if (offset === null) offset = now - time * 1000; // continuous with GSAP's clock
      frameClock.now = now;
      frameClock.frame = tickerFrame;
      lenis.raf(now);
      gsap.updateRoot((now - offset) / 1000);
    }
    gsap.ticker.remove(gsap.updateRoot);
    gsap.ticker.add(frame, false, true); // first on the ticker
    // with GSAP's root update now inside this listener, the ticker must
    // never "auto-sleep" when idle (it never did: it always had two
    // listeners), or Lenis would stop with it
    gsap.config({ autoSleep: 0 });
    // Lenis already smooths out dropped frames on its own - GSAP's own
    // lag compensation on top of that fights it during fast scrolling
    // instead of helping
    gsap.ticker.lagSmoothing(0);

    // ScrollTrigger only re-measures on window resize, but the document
    // also changes height on its own: lazy images, web fonts swapping in,
    // SplitText re-wrapping. Stale trigger positions make reveals fire
    // late, or - with `once` triggers past the new end of the page - never,
    // leaving text hidden. Re-measure whenever the page's height actually
    // changes (coalesced, since several loads usually land together).
    let lastHeight = document.documentElement.scrollHeight;
    let refreshTimer = 0;
    const heightObserver = new ResizeObserver(() => {
      const height = document.documentElement.scrollHeight;
      if (height === lastHeight) return;
      lastHeight = height;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 150);
    });
    heightObserver.observe(document.body);
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled) ScrollTrigger.refresh();
    });

    return () => {
      cancelled = true;
      clearTimeout(refreshTimer);
      heightObserver.disconnect();
      gsap.ticker.remove(frame);
      gsap.ticker.add(gsap.updateRoot); // GSAP back on its own clock
      unsubscribeScrollTrigger();
      lenisStore.instance = null;
      lenis.destroy();
    };
  }, []);

  // A client-side navigation hands over to a new page: stop any smooth
  // scroll still in flight from the old one (it would otherwise keep easing
  // toward the previous page's target and land the new page mid-way down),
  // start at the top, and re-measure every trigger against the new layout
  // once it has been committed.
  useEffect(() => {
    // compared against the last path seen rather than "first run", so a
    // Strict Mode effect re-run isn't counted as a navigation
    if (lastPath.current === null || lastPath.current === pathname) {
      lastPath.current = pathname;
      return undefined;
    }
    lastPath.current = pathname;
    routeHistory.inAppNavigations++;
    const lenis = lenisStore.instance;
    lenis?.scrollTo(0, { immediate: true, force: true });
    lenis?.resize();
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return null;
}
