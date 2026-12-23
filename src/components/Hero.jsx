"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { lenisStore, onLenisReady } from "@/lib/lenis";
import { whenCurtainUp } from "@/lib/pageCurtain";
import { onPageWake, onPreloaderDone } from "@/lib/preloader";
import {
  APPROACH,
  CAMERA_SEGMENTS,
  FLASH,
  FORM_SCHEDULE,
  HEADING_REVEAL,
  HEADING_DISTORTION,
  HEADING_SCHEDULE,
  JOURNEY_STOPS,
  LAST_FORM,
  HERO_PLAYHEAD,
  QUALITY,
  TIMELINE_LENGTH,
  cameraKeyU,
  heroSpeedLimit,
} from "@/hero-scene/config";
import { createFlash } from "@/hero-scene/flash";
import { createVaporText } from "@/hero-scene/vaporText";
import { createPlayhead } from "@/lib/scrollPlayhead";
import { createScrollGate } from "@/lib/scrollGate";
import { createJourneyScroll } from "@/lib/journeyScroll";
import { liftCurtain } from "@/lib/revealPacing";
import { frameNow } from "@/lib/frameClock";
import "@/hero-scene/hero.css";

gsap.registerPlugin(ScrollTrigger);

// The home hero: "The Blooming Dimension" - a pinned (sticky) stage holding
// the WebGL landscape (hero-scene/), explored by scrolling through one master
// GSAP timeline that drives the camera, the headings, the approach and the
// flash. The flash clears onto the Services section (`children`), in place
// beneath it; from there on the page is an ordinary one (lib/journeyScroll.js).
//
// Modes (data-mode on the section):
//   static     - the server-rendered default, and the result for reduced
//                motion or no WebGL: one screen, the establishing view (or a
//                painted gradient) with the first heading
//   cinematic  - the full scroll journey

// Each heading: its lines, each a list of words; *word* is set in the
// italic accent face. `place` positions it against the camera's
// composition at that milestone.
//
// The opening statement, then the services in the order (and the words) of the
// Services section. The formation takes a new shape for each: JOURNEY_FORMS
// (hero-scene/config.js).
const HEADINGS = [
  { label: "01 / 05 — Origin", place: "bl", lines: [["Ideas", "*begin*"], ["somewhere."]] },
  {
    place: "tr",
    lines: [["Digital"], ["*Marketing*"]],
    note: "Strategic campaigns designed to build awareness, reach the right audience, and drive growth.",
  },
  {
    place: "ml",
    lines: [["Web"], ["*Development*"]],
    note: "Creative digital experiences built from concept to launch.",
  },
  {
    place: "br",
    lines: [["Video"], ["*Creation*"]],
    note: "Visual storytelling created to communicate your brand with impact.",
  },
  {
    place: "ml",
    lines: [["Logo"], ["*Design*"]],
    note: "Distinctive identities designed around your brand's character.",
  },
  {
    place: "br",
    lines: [["Label"], ["*Design*"]],
    note: "Packaging visuals designed to make your product stand out.",
  },
];

function Word({ word }) {
  const accent = word.startsWith("*") && word.endsWith("*");
  return (
    <span className="hero-word">
      <span className={accent ? "hero-word-inner hero-word-accent" : "hero-word-inner"}>
        {accent ? word.slice(1, -1) : word}
      </span>
    </span>
  );
}

function Heading({ heading, index }) {
  const Tag = index === 0 ? "h1" : "h2";
  return (
    <div className={`hero-heading-block hero-heading-block--${heading.place}`} data-heading={index}>
      {heading.label && (
        <p className="hero-heading-label no-select" aria-hidden="true">
          <span className="hero-word">
            <span className="hero-word-inner">
              {heading.label}
            </span>
          </span>
        </p>
      )}
      <Tag className="hero-title no-select">
        {heading.lines.map((line, l) => (
          <span className="hero-title-line" key={l}>
            {line.map((word, w) => (
              <Word word={word} key={w} />
            ))}
          </span>
        ))}
      </Tag>
      {index === 0 && (
        <p className="hero-eyebrow">
          We give ambition a visual language — distinctive, meaningful, and made to last.
        </p>
      )}
      {heading.note && <p className="hero-service-note">{heading.note}</p>}
    </div>
  );
}

// Both answers describe the device, so they are found once per page load:
// every visit to the home page then gets the same scene, whatever size the
// window happened to be when it was opened.
let deviceTier = null;
let webgl2 = false;

function pickQuality() {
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

// The prepared scene of the last visit, kept for the next one (null if none):
// building it is seconds of work - terrain, vegetation, the light bake, every
// shader - that a return to the home page would otherwise wait for behind its
// page transition. Kept stopped, drawing nothing, its canvas out of the page;
// only on devices of the high tier (phones and small or low-memory devices
// build it afresh, so they never hold its GPU memory behind other pages).
let keptScene = null;

function keepScene(scene, quality) {
  if (keptScene && keptScene.scene !== scene) keptScene.scene.dispose();
  keptScene = null;
  if (quality !== QUALITY.high || scene.contextLost) {
    scene.dispose();
    return;
  }
  scene.park();
  keptScene = { scene, quality };
}

function takeKeptScene(quality) {
  const kept = keptScene;
  keptScene = null;
  if (!kept) return null;
  if (kept.quality !== quality || kept.scene.contextLost) {
    kept.scene.dispose();
    return null;
  }
  return kept.scene;
}

function hasWebGL2() {
  if (webgl2) return true; // (a failure is asked again: it can be temporary)
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    webgl2 = Boolean(gl);
    // browsers allow only so many contexts at once: hand the probe's back
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl2 = false;
  }
  return webgl2;
}

// a lost WebGL context (a GPU reset, memory pressure): the painted backdrop
// stands in for a moment, then a new scene is built
const REBUILD_DELAY_MS = 1500;
const FLASH_IDLE_MS = 160; // without input inside the flash, it finishes by itself
const MAX_REBUILDS = 3; // per visit; then the backdrop stays

export default function Hero({ children }) {
  const sectionRef = useRef(null);
  const trackRef = useRef(null);
  const sceneHostRef = useRef(null);
  const interludeRef = useRef(null); // what the flash opens onto

  // a reload on Home always starts at the top of the journey (the browser's
  // own scroll restoration is off, see layout.js; this keeps Lenis in step)
  useEffect(() => {
    window.scrollTo(0, 0);
    return onLenisReady((lenis) => lenis.scrollTo(0, { immediate: true }));
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const track = trackRef.current;
    const host = sceneHostRef.current;
    const interlude = interludeRef.current;
    if (!section || !track || !host || !interlude) return undefined;
    const stage = host.parentElement;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const quality = pickQuality();
    let cancelled = false;
    let scene = null;
    let sceneReady = false;
    let inView = true;
    let awake = false; // the entry loader is about to open (or there is none)
    let timeline = null;
    // where the page's scroll puts the journey, and the playhead that carries
    // the timeline toward it (see "the playhead" below)
    const journeyScroll = createJourneyScroll({
      length: TIMELINE_LENGTH,
      lag: HERO_PLAYHEAD.maxLag,
      flash: FLASH,
    });
    const { marks } = journeyScroll;
    const playhead = createPlayhead({
      length: TIMELINE_LENGTH,
      smoothTime: HERO_PLAYHEAD.smoothTime,
      maxAccel: HERO_PLAYHEAD.maxAccel,
      maxDecel: HERO_PLAYHEAD.maxDecel,
      maxJerk: HERO_PLAYHEAD.maxJerk,
      rounding: HERO_PLAYHEAD.rounding,
      speedLimit: (x) => heroSpeedLimit(x),
    });
    const cleanups = [];

    const markReady = () => section.classList.add("hero-scene-ready");

    // the testing panel (hero-scene/debugPanel.js), its own chunk: always
    // during development (`next dev`), with ?debug on a production build,
    // never with ?debug=0
    const wantsDebugPanel = () => {
      const flag = new URLSearchParams(window.location.search).get("debug");
      if (flag === "0") return false;
      return flag !== null || process.env.NODE_ENV !== "production";
    };
    let closePanel = null;
    cleanups.push(() => closePanel?.());
    const openDebugPanel = () =>
      import("@/hero-scene/debugPanel").then(({ createDebugPanel }) => {
        if (cancelled || !scene) return;
        const journey = {
          // jump the page to timeline position t (in timeline units)
          seek: (t) => {
            if (!timeline) return;
            const y = journeyScroll.yAt(t);
            if (lenisStore.instance) lenisStore.instance.scrollTo(y, { immediate: true, force: true });
            else window.scrollTo(0, y);
            // a jump, not a journey
            playhead.jump(t);
            timeline.progress(t / TIMELINE_LENGTH);
            syncRunning();
          },
          progress: () => (timeline ? timeline.progress() : 0),
        };
        closePanel?.(); // a rebuilt scene gets its own panel
        closePanel = createDebugPanel(scene, journey);
        // (for inspecting the heading overlay from the console)
        window.__heroVapor = vapor;
        cleanups.push(() => delete window.__heroVapor);
      });

    // the headings are revealed through moving liquid, and taken away
    // through it (hero-scene/vaporText.js); without WebGL2, the words slide as before
    const blocks = [...section.querySelectorAll("[data-heading]")];
    const vapor = reduced
      ? null
      : createVaporText(section.querySelector(".hero-stage"), blocks, {
          after: section.querySelector(".hero-headings"),
          reveal: HEADING_REVEAL,
          distortion: HEADING_DISTORTION,
        });
    if (vapor) cleanups.push(() => vapor.dispose());

    // the first heading's entrance, once the intro loader has revealed the
    // page; separate from the timeline (it animates the wrapper, or the
    // vapor's intro factor; the timeline the words, or the vapor's
    // progress), so the two never fight over a property
    const ctx = gsap.context((self) => {
      const intro = section.querySelector('[data-heading="0"]');
      const hint = section.querySelector(".hero-scroll-hint");
      if (reduced) return;
      gsap.set(hint, { autoAlpha: 0, y: 24 });
      if (vapor) gsap.set(vapor.state(0), { q: 0 });
      else gsap.set(intro, { autoAlpha: 0, y: 24 });
      cleanups.push(
        onPreloaderDone(() => {
          // (arriving from another page: once its transition opens)
          cleanups.push(
            whenCurtainUp(() =>
              self.add(() => {
                if (vapor) gsap.to(vapor.state(0), { q: 1, duration: 2.6, ease: "sine.inOut", delay: 0.15 });
                else gsap.to(intro, { autoAlpha: 1, y: 0, duration: 1.4, ease: "power3.out", delay: 0.15 });
                gsap.to(hint, { autoAlpha: 1, y: 0, duration: 1.2, ease: "power3.out", delay: 0.6 });
              }),
            ),
          );
        }),
      );
    }, section);

    // reduced motion: one still frame of the establishing view, never a loop
    const syncRunning = () => {
      if (!scene || !sceneReady || reduced) return;
      // behind Services the hidden scene needs no frames
      const at = timeline ? timeline.progress() * TIMELINE_LENGTH : 0;
      if (awake && inView && at < FLASH.covered) scene.start();
      else scene.stop();
    };

    cleanups.push(
      onPageWake(() => {
        awake = true;
        syncRunning();
      }),
    );

    // -- the WebGL scene (falls back to the painted backdrop on failure) ------
    // Built from nothing on every visit and disposed completely on leaving:
    // no renderer runs behind other pages, and no state outlives a visit.
    let rebuilds = 0;
    const mountScene = () => {
      // the last visit's scene, if it was kept: ready at once (taken up once
      // this effect has set up the timeline it follows)
      const kept = takeKeptScene(quality);
      if (kept) {
        scene = kept;
        Promise.resolve().then(() => {
          if (cancelled || scene !== kept) return;
          if (timeline) kept.state = timeline.vars.data;
          kept.adopt(host, { onContextLost: () => replaceScene(kept) });
          sceneReady = true;
          section.dataset.webgl = "ready";
          markReady();
          syncRunning();
          if (wantsDebugPanel()) openDebugPanel();
        });
        return;
      }
      // the scene code is large; it only loads on the home page, on the client
      import("@/hero-scene/BloomingScene")
        .then(({ BloomingScene }) => {
          if (cancelled) return undefined;
          const mounted = new BloomingScene(host, quality, {
            pointerParallax: !reduced && window.matchMedia("(hover: hover) and (pointer: fine)").matches,
            diagnostics: wantsDebugPanel(),
            onContextLost: () => replaceScene(mounted),
          });
          scene = mounted;
          if (timeline) scene.state = timeline.vars.data;
          return mounted.prepare().then(() => {
            if (cancelled || scene !== mounted) return;
            sceneReady = true;
            section.dataset.webgl = "ready";
            markReady();
            syncRunning();
            if (wantsDebugPanel()) openDebugPanel();
          });
        })
        .catch(() => {
          // no context, a compile failure: the painted backdrop stays
          if (cancelled) return;
          section.dataset.webgl = "failed";
          markReady();
          // (after a GPU reset the browser may refuse contexts for a while)
          if (rebuilds > 0) rebuildSoon();
        });
    };

    const replaceScene = (lost) => {
      if (cancelled || scene !== lost) return;
      // nothing of the old scene is reused: its GPU objects are gone
      sceneReady = false;
      scene = null;
      lost.dispose();
      section.dataset.webgl = "lost";
      markReady(); // (lost while still preparing: nothing should wait for it)
      rebuildSoon();
    };

    let rebuildTimer = 0;
    const rebuild = () => {
      if (document.hidden) return; // done when the tab is looked at again
      stopWaiting();
      mountScene();
    };
    const stopWaiting = () => {
      clearTimeout(rebuildTimer);
      document.removeEventListener("visibilitychange", rebuild);
    };
    const rebuildSoon = () => {
      if (rebuilds >= MAX_REBUILDS) return;
      rebuilds++;
      stopWaiting();
      rebuildTimer = setTimeout(() => {
        if (document.hidden) document.addEventListener("visibilitychange", rebuild);
        else rebuild();
      }, REBUILD_DELAY_MS);
    };
    cleanups.push(stopWaiting);

    if (hasWebGL2()) {
      mountScene();
    } else {
      section.dataset.webgl = "unsupported";
      markReady();
    }

    const resizeObserver = new ResizeObserver(() => scene?.resize());
    try {
      // in device pixels: also reports a new pixel ratio at the same CSS size
      resizeObserver.observe(host, { box: "device-pixel-content-box" });
    } catch {
      resizeObserver.observe(host); // Safari
    }

    // the scene only draws while its track is on screen
    const visibility = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        vapor?.setActive(inView);
        syncRunning();
      },
      { rootMargin: "100px 0px" },
    );
    visibility.observe(track);

    // -- the master timeline (cinematic mode only) ------------------------------
    if (!reduced) {
      section.dataset.mode = "cinematic";
      section.dataset.quality = quality.name;

      ctx.add(() => {
        const state = { u: 0, approach: 0, glow: 0, form: 0 };
        // paused: the follower below sets its progress every frame
        timeline = gsap.timeline({ paused: true, data: state, defaults: { ease: "none" } });
        if (scene) scene.state = state;

        // the full length, so every position below is in timeline units
        timeline.to({}, { duration: TIMELINE_LENGTH }, 0);

        // camera: u along the one path, settling at each milestone
        for (const [from, to, start, end, ease] of CAMERA_SEGMENTS) {
          timeline.fromTo(
            state,
            { u: cameraKeyU(from) },
            { u: cameraKeyU(to), duration: end - start, ease, immediateRender: false },
            start,
          );
        }

        // the formation: from shape to shape, one per service. The scroll says
        // which; the scene turns it no faster than its own pace (FORM_PACE)
        FORM_SCHEDULE.forEach(([start, end], i) => {
          timeline.fromTo(state, { form: i }, { form: i + 1, duration: end - start, immediateRender: false }, start);
        });

        // the approach: the ring loosens a little, its heart begins to blaze
        timeline.fromTo(
          state,
          { approach: 0 },
          { approach: 1, duration: APPROACH.end - APPROACH.start, ease: "power2.in", immediateRender: false },
          APPROACH.start,
        );
        timeline.fromTo(
          state,
          { glow: 0 },
          { glow: 1, duration: FLASH.covered - APPROACH.start - 3, ease: "power3.in", immediateRender: false },
          APPROACH.start + 3,
        );

        // under the flash's cover Services comes forward, and the 3D world behind
        // it is hidden
        // (first painted while the screen is all white: the moment that takes
        // cannot be seen there)
        gsap.set(interlude, { opacity: 0, pointerEvents: "none" });
        timeline.set(interlude, { opacity: 1, pointerEvents: "auto" }, FLASH.covered);
        timeline.set(stage, { autoAlpha: 0 }, FLASH.covered);
        timeline.set(stage.parentElement, { backgroundColor: FLASH.paper }, FLASH.covered);

        // headings on the camera's milestones: revealed through liquid and
        // taken away through it, following the scroll both ways, but never
        // faster than their own pace (the easing and the block's visibility
        // are the overlay's, vaporText.js)
        HEADING_SCHEDULE.forEach((slot, index) => {
          const block = section.querySelector(`[data-heading="${index}"]`);
          if (vapor) {
            const progress = vapor.state(index);
            if (slot.in) {
              const [a, b] = slot.in;
              timeline.fromTo(progress, { p: 0 }, { p: 1, duration: b - a, immediateRender: false }, a);
            }
            const [c, d] = slot.out;
            timeline.fromTo(progress, { p: 1 }, { p: 0, duration: d - c, immediateRender: false }, c);
            return;
          }
          // (without WebGL2) word by word
          const words = block.querySelectorAll(".hero-word-inner");
          const eyebrow = block.querySelector(".hero-eyebrow, .hero-service-note");
          if (slot.in) {
            const [a, b] = slot.in;
            timeline.set(block, { autoAlpha: 1 }, a);
            if (eyebrow) timeline.fromTo(eyebrow, { opacity: 0 }, { opacity: 1, duration: (b - a) * 0.5 }, (a + b) / 2);
            timeline.fromTo(
              words,
              { yPercent: 115, opacity: 0 },
              { yPercent: 0, opacity: 1, duration: (b - a) * 0.7, stagger: ((b - a) * 0.3) / words.length, ease: "power3.out" },
              a,
            );
          }
          const [c, d] = slot.out;
          timeline.to(
            words,
            { yPercent: -70, opacity: 0, duration: (d - c) * 0.7, stagger: ((d - c) * 0.3) / words.length, ease: "power2.in" },
            c,
          );
          if (eyebrow) timeline.to(eyebrow, { opacity: 0, y: -12, duration: d - c, ease: "power2.in" }, c);
          timeline.set(block, { autoAlpha: 0 }, d);
        });
        // later headings start hidden
        if (!vapor) gsap.set(section.querySelectorAll('[data-heading]:not([data-heading="0"])'), { autoAlpha: 0 });

        timeline.to(section.querySelector(".hero-scroll-hint-track"), { opacity: 0, duration: 3 }, 0.5);
        timeline.fromTo(
          section.querySelector(".hero-progress-bar"),
          { scaleX: 0 },
          { scaleX: 1, duration: FLASH.start, ease: "none" },
          0,
        );
        timeline.to(section.querySelector(".hero-progress"), { opacity: 0, duration: 3 }, FLASH.start - 3);

        // the flash (flash.js): light in the ring's opening, breaking outward
        // as the camera passes through until it covers every pixel, then clearing
        // onto Services
        const flash = createFlash(section, [FLASH.paper]);
        cleanups.push(() => flash.dispose());
        const { start, covered, fadeEnd } = FLASH;
        const [light] = flash.states;
        timeline.fromTo(light, { glow: 0 }, { glow: 1, duration: 2, ease: "sine.inOut", immediateRender: false }, start - 1);
        timeline.fromTo(
          light,
          { spread: 0 },
          { spread: 1, duration: covered - start - 0.1, ease: "power3.in", immediateRender: false },
          start,
        );
        timeline.fromTo(
          light,
          { opacity: 1 },
          { opacity: 0, duration: fadeEnd - covered - 0.4, ease: "power1.inOut", immediateRender: false },
          covered + 0.4,
        );
        timeline.eventCallback("onUpdate", flash.draw);
        const onResize = () => {
          flash.resize();
          flash.draw();
        };
        window.addEventListener("resize", onResize);
        cleanups.push(() => window.removeEventListener("resize", onResize));
      });

      // -- the playhead: the scroll sets a target, the journey moves to it -----
      // One virtual playhead (lib/scrollPlayhead.js) drives the whole
      // timeline - camera, headings, approach, flash - so they stay in step
      // at any scroll speed. The scroll only says where the journey should
      // be; the playhead moves there at one nearly even pace from the first
      // scroll to the end hold (a touch slower while a heading forms or
      // dissolves), its acceleration building and fading gradually, so fast
      // gestures never surge the scene, and reversing just as smoothly. Time
      // based, so the same on 30 Hz and 144 Hz. Tuned in HERO_PLAYHEAD.
      ctx.add(() => {
        const measure = () => {
          const y = window.scrollY;
          journeyScroll.measure({
            start: track.getBoundingClientRect().top + y,
            // (the end of the run, not the section itself: that may be held)
            landing: interlude.previousElementSibling.getBoundingClientRect().bottom + y,
            near: stage.offsetHeight * 0.06,
          });
        };
        measure();
        ScrollTrigger.addEventListener("refresh", measure);
        cleanups.push(() => ScrollTrigger.removeEventListener("refresh", measure));

        // Services, waiting behind the flash, plays its reveals once uncovered
        interlude.setAttribute("data-curtain", "");
        cleanups.push(() => interlude.removeAttribute("data-curtain"));

        // where the scroll is heading: Lenis's target while the wheel drives
        // it (the journey answers at once, without Lenis's own trail added on
        // top), the actual position under native touch, keys or scrollbar
        const scrollInput = () => lenisStore.instance?.targetScroll ?? window.scrollY;
        const toUnits = (y) => journeyScroll.unitsAt(y, window.scrollY);

        const y0 = scrollInput();
        playhead.jump(toUnits(y0));
        timeline.progress(playhead.state.currentProgress / TIMELINE_LENGTH);

        // (for testing and tuning: the playhead's live state, read-only)
        if (wantsDebugPanel()) {
          window.__heroPlayheadState = playhead.state;
          window.__heroJourney = journeyScroll;
          cleanups.push(() => {
            delete window.__heroPlayheadState;
            delete window.__heroJourney;
          });
        }

        // one heading per scroll gesture (the first one never holds a visitor)
        const gate = createScrollGate(JOURNEY_STOPS, { length: TIMELINE_LENGTH });
        // (Services has no heading: what is there shows)
        const isShowing = (i) => {
          const { heading } = JOURNEY_STOPS[i];
          return !heading || !vapor || vapor.shown(heading) >= 0.5;
        };

        // the camera only flies through the finished ring: when a hard gesture
        // outruns a change of shape, the journey waits at the door for the moment
        // that takes, then goes on by itself
        const doorway = (units) => {
          if (!scene?.running || playhead.state.currentProgress > APPROACH.start) return units;
          return scene.form.value < LAST_FORM - 0.08 ? Math.min(units, APPROACH.start) : units;
        };

        // Services stays exactly in place for as long as it can be seen: the
        // page may already be on its way up (or not quite down yet) while the
        // flash is still over it
        let lifted = 0;
        const keepInPlace = () => {
          const shows = playhead.state.currentProgress >= FLASH.covered;
          const lift = shows ? Math.max(0, marks.landing - window.scrollY) : 0;
          if (lift === lifted) return;
          lifted = lift;
          interlude.style.transform = lift ? `translateY(${-lift}px)` : "";
        };
        cleanups.push(() => interlude.style.removeProperty("transform"));

        // nobody is left standing inside the flash: when the scrolling stops
        // there, it goes on by itself the way it was going
        let heading = 1;
        let lastInput = y0;
        let movedAt = 0;
        let touching = false;
        const onTouch = (event) => {
          touching = event.touches.length > 0;
        };
        for (const type of ["touchstart", "touchend", "touchcancel"]) {
          window.addEventListener(type, onTouch, { passive: true });
          cleanups.push(() => window.removeEventListener(type, onTouch));
        }
        const finishFlash = (now, y) => {
          if (Math.abs(y - lastInput) > 0.5 || touching) {
            if (y !== lastInput) heading = Math.sign(y - lastInput);
            lastInput = y;
            movedAt = now;
            return;
          }
          const inside = y > journeyScroll.yAt(FLASH.start - 1) + 1 && y < marks.landing - 1;
          if (!inside || now - movedAt < FLASH_IDLE_MS) return;
          movedAt = now;
          const to = heading > 0 ? marks.landing : journeyScroll.yAt(FLASH.start - 1.5);
          if (lenisStore.instance) lenisStore.instance.scrollTo(to);
          else window.scrollTo({ top: to, behavior: "smooth" });
        };

        let last = 0;
        const step = (time, deltaTime, frame) => {
          const now = frameNow(frame);
          // (further down the page is past every stop: a gesture that comes back up
          // from there arrives at Services, and rests on it like on any other)
          const below = window.scrollY > marks.landing + marks.near;
          gate.track(now, below ? Infinity : playhead.state.currentProgress, isShowing);
          const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
          last = now;
          const y = scrollInput();
          finishFlash(now, y);
          playhead.setInput(y, doorway(toUnits(y)));
          const { state } = playhead;
          if (state.currentProgress === state.targetProgress && state.renderVelocity === 0) {
            keepInPlace();
            return;
          }
          // the page already past a part of the journey that is still playing
          // (native input can outrun the hold below): finish it quickly
          const late = window.scrollY > marks.landing + 1 && state.currentProgress < TIMELINE_LENGTH;
          playhead.setCatchUp(late, HERO_PLAYHEAD.catchUp);
          playhead.step(dt);
          timeline.progress(state.currentProgress / TIMELINE_LENGTH);
          keepInPlace();
          if (state.currentProgress >= FLASH.covered) {
            liftCurtain(interlude);
            vapor?.settle(); // no heading may linger once the flash gives way
          }
          syncRunning();
        };
        // after SmoothScroll's frame (prioritised; it stamps the frame clock
        // and moves Lenis), before the scene's and the headings' frame
        // callbacks, which only join the ticker later and read the state set
        // here
        gsap.ticker.add(step);
        cleanups.push(() => gsap.ticker.remove(step));

        // Wheel input (Lenis), coupled to the playhead. Three holds, after
        // SmoothScroll's own normalising:
        //   - one gesture travels to the next heading at most
        //   - the target may lead the playhead by at most maxLag units, in
        //     either direction: input beyond that is dropped, not saved up,
        //     so a burst never leaves a backlog that plays on after the
        //     visitor stops (as the playhead advances, room opens again, so
        //     continued scrolling keeps the journey moving at its pace)
        //   - the page is held under the flash until it has faded, with
        //     Services exactly in place
        const hold = (data) => {
          const lenis = lenisStore.instance;
          const { event } = data;
          if (!lenis || !event.type.includes("wheel") || event.ctrlKey || data.deltaY === 0) return true;
          const from = lenis.targetScroll;
          const dir = Math.sign(data.deltaY);
          const current = playhead.state.currentProgress;
          // px the target may still move this way
          const limit = journeyScroll.room(from, window.scrollY, dir, current, gate.limit(performance.now(), current));
          if (Math.abs(data.deltaY) <= limit) return true;
          if (limit > 0.5) {
            data.deltaY = dir * limit;
            return true;
          }
          if (event.cancelable) event.preventDefault();
          return false;
        };
        let held = null;
        let previous;
        cleanups.push(
          onLenisReady((lenis) => {
            held = lenis;
            previous = lenis.options.virtualScroll;
            lenis.options.virtualScroll = (data) => {
              const { event } = data;
              // the gate sees every wheel event at its raw strength, also
              // those the normalising then trims or drops
              if (event.type.includes("wheel") && !event.ctrlKey) {
                gate.input(event.timeStamp || performance.now(), event.deltaY * (event.deltaMode === 1 ? 33 : 1));
              }
              return previous?.(data) === false ? false : hold(data);
            };
          }),
        );
        cleanups.push(() => {
          if (held) held.options.virtualScroll = previous;
        });
      });

      // ScrollTrigger measured before the cinematic track height applied
      ScrollTrigger.refresh();
    } else {
      section.dataset.mode = "static";
    }

    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
      resizeObserver.disconnect();
      visibility.disconnect();
      ctx.revert(); // kills the timeline, its ScrollTrigger and every inline style
      timeline = null;
      // a prepared scene is kept for the next visit; one still being built
      // (or lost) is let go
      if (scene && sceneReady) keepScene(scene, quality);
      else scene?.dispose();
      scene = null;
      section.classList.remove("hero-scene-ready");
      delete section.dataset.mode;
      delete section.dataset.webgl;
      delete section.dataset.quality;
    };
  }, []);

  return (
    <section className="hero" ref={sectionRef} aria-label="Creatica Crown — The Blooming Dimension">
      <div className="hero-track" ref={trackRef}>
        <div className="hero-pin">
          <div className="hero-stage">
            <div className="hero-scene" ref={sceneHostRef} />
            <div className="hero-scrim" aria-hidden="true" />

            <div className="hero-headings">
              {HEADINGS.map((heading, index) => (
                <Heading heading={heading} index={index} key={index} />
              ))}
            </div>

            <div className="hero-scroll-hint no-select" aria-hidden="true">
              <span className="hero-scroll-hint-track">
                <span className="hero-scroll-hint-text">Scroll to explore</span>
                <span className="hero-scroll-hint-line" />
              </span>
            </div>

            <div className="hero-progress" aria-hidden="true">
              <span className="hero-progress-bar" />
            </div>
          </div>
        </div>

        <div className="hero-run" style={{ "--hero-run": FLASH.covered }} aria-hidden="true" />
        <div className="hero-interlude" ref={interludeRef}>
          {children}
        </div>
      </div>
    </section>
  );
}
