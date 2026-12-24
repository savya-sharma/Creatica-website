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
  TIMELINE_LENGTH,
  cameraKeyU,
  heroSpeedLimit,
} from "@/hero-scene/config";
import { createFlash } from "@/hero-scene/flash";
import { yieldToMain } from "@/hero-scene/steps";
import {
  claimWarmingScene,
  hasWebGL2,
  holdScene,
  keepScene,
  pickQuality,
  takeKeptScene,
  wantsPointerParallax,
} from "@/hero-scene/sceneStore";
import { createVaporText } from "@/hero-scene/vaporText";
import { createPlayhead } from "@/lib/scrollPlayhead";
import { createJourneyScroll } from "@/lib/journeyScroll";
import { createStageSnap } from "@/lib/stageSnap";
import { liftCurtain } from "@/lib/revealPacing";
import { frameNow } from "@/lib/frameClock";
import { gpuBusyUntil, whenGpuSettled } from "@/lib/introLoader/gpuSettled";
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
// Three thoughts: the first on screen from the start, the others one per scroll
// stage, the last in front of the ring, before the flash opens onto the
// Services section. The formation takes a new shape for each: JOURNEY_FORMS
// (hero-scene/config.js).
const HEADINGS = [
  {
    label: "01 / 03",
    place: "bl",
    lines: [["Every", "brand"], ["is", "a", "*feeling*"]],
    note: "Before the logo, the colour or the campaign, there is the way people should feel.",
  },
  {
    place: "ml",
    lines: [["Seen", "once."], ["*Remembered*"]],
    note: "We design for the second look, not only the first.",
  },
  {
    place: "br",
    lines: [["Bold", "ideas"], ["need", "a", "*stage*"]],
    note: "This is where yours begins.",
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
      {heading.note && <p className={index === 0 ? "hero-eyebrow" : "hero-service-note"}>{heading.note}</p>}
    </div>
  );
}

// The scene is kept between visits, and warmed on other pages before the
// first one (hero-scene/sceneStore.js).

// a lost WebGL context (a GPU reset, memory pressure): the painted backdrop
// stands in for a moment, then a new scene is built
const REBUILD_DELAY_MS = 1500;
const FLASH_IDLE_MS = 160; // without input inside the flash, it finishes by itself
const MAX_REBUILDS = 3; // per visit; then the backdrop stays
const BUILD_SLICE_MS = 8; // the longest the scene's build holds the main thread at once
const SETTLE_IDLE_MS = 350; // stopped between two stops (the scrollbar, a resize): on to the nearer
// One gesture, one stage (lib/stageSnap.js): how far a gesture must move
// before it counts - wheel or touchpad px; touch, a share of the screen's
// height (at least TOUCH_MIN px) - and, from Services back into the intro,
// how much further (SERVICES_PULL x): a small pull there must not throw the
// visitor back into the flash
const WHEEL_STEP = 24;
const TOUCH_STEP = 0.06;
const TOUCH_MIN = 40;
const SERVICES_PULL = 1.6;
// ... and only once the page has stood on Services this long (ms): flicks
// still on their way up to it end there
const SERVICES_DWELL_MS = 300;
// keys that step the journey (the rest stay the browser's)
const STEP_KEYS = { ArrowDown: 1, PageDown: 1, " ": 1, ArrowUp: -1, PageUp: -1 };
// a fling of the browser's own (touch further down the page) is stopped at
// Services for this long after the finger left (ms)
const FLING_MS = 3000;
// touch is carried by Lenis (so the journey's holds below apply to it, as to
// the wheel) for gestures that start above this far into Services (screen
// heights); further down the page it stays the browser's own
const SYNC_TOUCH_REACH = 1.5;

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
    let seekedTo = null; // (where the testing panel last put the page: left there)
    // where the page's scroll puts the journey, and the playhead that carries
    // the timeline toward it (see "the playhead" below)
    const journeyScroll = createJourneyScroll({ length: TIMELINE_LENGTH, flash: FLASH });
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
    const cleanups = [holdScene()];

    // ready (or settled on the painted backdrop) - or the loader opened first
    let settle;
    const settled = new Promise((resolve) => (settle = resolve));
    cleanups.push(onPreloaderDone(() => settle()));
    cleanups.push(gpuBusyUntil(settled)); // (the mouse fluid waits for it: gpuSettled.js)
    const markReady = () => {
      section.classList.add("hero-scene-ready");
      settle();
    };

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
            seekedTo = y;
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
    // through it (hero-scene/vaporText.js); without WebGL2, the words slide as before.
    // Its WebGL is set up once the scene has settled (or the loader opens, or
    // there is none): under the loader the GPU is busy with the page and the
    // scene, and a context made meanwhile waits for it on the main thread
    const blocks = [...section.querySelectorAll("[data-heading]")];
    const vapor = reduced
      ? null
      : createVaporText(section.querySelector(".hero-stage"), blocks, {
          after: section.querySelector(".hero-headings"),
          reveal: HEADING_REVEAL,
          distortion: HEADING_DISTORTION,
          ready: settled,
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
    const stageHidden = () => !inView || (timeline ? timeline.progress() * TIMELINE_LENGTH : 0) >= FLASH.covered;
    let resizeLater = false;
    const syncRunning = () => {
      if (resizeLater && scene && !stageHidden()) {
        resizeLater = false;
        scene.resize();
      }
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
      // the last visit's scene, if it was kept: ready at once
      const kept = takeKeptScene(quality);
      if (kept) {
        adoptScene(kept);
        return;
      }
      // one being warmed on another page: finished at once, then taken up
      const warming = claimWarmingScene(quality);
      if (warming) {
        warming.then((warm) => {
          if (cancelled) {
            if (warm) keepScene(warm, quality);
          } else if (warm) adoptScene(warm);
          else buildScene();
        });
        return;
      }
      buildScene();
    };

    // a prepared scene, taken up once this effect has set up the timeline it follows
    const adoptScene = (kept) => {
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
    };

    const buildScene = () => {
      // the scene code is large; it only loads on the home page, on the client.
      // Its renderer is made once the GPU has caught up with the page (under the
      // entry loader: lib/introLoader/gpuSettled.js), not while it would freeze
      // the main thread waiting for it
      import("@/hero-scene/BloomingScene")
        .then(({ BloomingScene }) => {
          if (cancelled) return undefined;
          const mounted = new BloomingScene(host, quality, {
            pointerParallax: wantsPointerParallax(),
            diagnostics: wantsDebugPanel(),
            onContextLost: () => replaceScene(mounted),
            deferBuild: true,
            // its context only once the entry loader's has been made (the
            // GPU is busiest then); the CPU's part of the build runs meanwhile
            whenGpu: () => whenGpuSettled(),
          });
          scene = mounted;
          if (timeline) scene.state = timeline.vars.data;
          // built in short slices, so the entry loader (or the page) keeps
          // answering - never one long freeze
          return mounted
            .buildInSteps(yieldToMain, BUILD_SLICE_MS)
            .then(() => (cancelled || scene !== mounted ? undefined : mounted.prepare()))
            .then(() => {
              if (cancelled || scene !== mounted || !mounted.prepared) return;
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

    // (a phone's toolbar coming and going changes the stage's height: while it
    // is hidden behind Services, or off screen, its canvas waits for it)
    const resizeObserver = new ResizeObserver(() => {
      if (stageHidden()) resizeLater = true;
      else scene?.resize();
    });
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

        // the formation: from shape to shape, one per thought. The scroll says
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

        // -- one gesture, one stage (lib/stageSnap.js) -----------------------
        // The journey rests only at its stops: the three thoughts, then
        // Services once the flash has cleared onto it. Whatever moves it -
        // wheel, touchpad, touch (carried by Lenis, below), keys - ends in one
        // place: Lenis's target set to a stop, which the playhead (above)
        // follows at its own pace. The scroll says which stop, the playhead
        // how the journey gets there, so the two never part ways.
        const AT = 2; // px: standing on a boundary (a scroll position may land on a fraction of a pixel)
        const STOPS = JOURNEY_STOPS.map((stop) => stop.at);
        const snap = createStageSnap(STOPS);
        const flashDone = () => playhead.state.currentProgress >= TIMELINE_LENGTH - 0.01;
        const onJourney = (y) => y <= marks.landing + AT; // (Services' own place included)
        let onServicesSince = null; // ms: the page standing on Services, the flash cleared
        const goTo = (units) => {
          const lenis = lenisStore.instance;
          const y = journeyScroll.yAt(units);
          // (not "programmatic": Lenis's target is the stop at once, so the
          // playhead heads straight for it instead of trailing Lenis's ease)
          if (lenis) lenis.scrollTo(y, { programmatic: false, lerp: lenis.options.lerp, force: true });
          else window.scrollTo({ top: y, behavior: "smooth" });
        };

        let touching = false;
        let nativeTouch = false; // the touch under way is the browser's own (further down the page)
        let flingUntil = 0;
        const onTouch = (event) => {
          touching = event.touches.length > 0;
          if (!touching && event.type !== "touchstart" && nativeTouch) flingUntil = performance.now() + FLING_MS;
        };
        for (const type of ["touchstart", "touchend", "touchcancel"]) {
          window.addEventListener(type, onTouch, { passive: true });
          cleanups.push(() => window.removeEventListener(type, onTouch));
        }

        // a fling of the browser's own, coming up the page, stops at Services
        // (the next gesture there goes on into the intro)
        let lastActual = window.scrollY;
        let lastLanding = marks.landing;
        let haltTimer = 0;
        let haltFrame = 0;
        // (setting the scroll alone does not end the browser's fling: taking
        // the page's overflow away for a frame does - a class, never a saved
        // inline style, so however often it is called the page always gets its
        // scroll back: two frames on, or by the timer if frames are held up)
        const release = () => {
          clearTimeout(haltTimer);
          cancelAnimationFrame(haltFrame);
          document.documentElement.classList.remove("hero-fling-halt");
        };
        cleanups.push(release);
        const stopFling = (now) => {
          const actual = window.scrollY;
          // a crossing is the page moving past Services, not Services' place
          // moving (a resize, a phone's toolbar)
          const crossed = lastLanding === marks.landing && lastActual >= marks.landing - 1 && actual < marks.landing - 1;
          lastActual = actual;
          lastLanding = marks.landing;
          if (!crossed || touching || now > flingUntil) return;
          lastActual = marks.landing;
          release();
          document.documentElement.classList.add("hero-fling-halt");
          if (lenisStore.instance) lenisStore.instance.scrollTo(marks.landing, { immediate: true, force: true });
          else window.scrollTo(0, marks.landing);
          haltFrame = requestAnimationFrame(() => (haltFrame = requestAnimationFrame(release)));
          haltTimer = setTimeout(release, 250);
        };

        // left between two stops (the scrollbar, a resize): on to the nearer
        // one once it rests there - inside the flash, the way it was going
        let heading = 1;
        let lastInput = y0;
        let movedAt = 0;
        const onStop = (y) => STOPS.some((u) => Math.abs(journeyScroll.yAt(u) - y) <= 1.5);
        const restOnStop = (now, y) => {
          if (Math.abs(y - lastInput) > 0.5 || touching) {
            if (y !== lastInput) heading = Math.sign(y - lastInput);
            lastInput = y;
            movedAt = now;
            return;
          }
          if (y <= marks.start + 1 || y >= marks.landing - 1 || onStop(y)) return;
          if (seekedTo !== null && Math.abs(y - seekedTo) < 1) return; // (the testing panel put it there)
          const inFlash = y > journeyScroll.yAt(FLASH.start - 1) + 1;
          if (now - movedAt < (inFlash ? FLASH_IDLE_MS : SETTLE_IDLE_MS)) return;
          movedAt = now;
          const u = journeyScroll.unitsAt(y, y);
          const nearest = STOPS.reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
          goTo(inFlash ? (heading > 0 ? TIMELINE_LENGTH : snap.next(FLASH.start, -1)) : nearest);
        };

        let last = 0;
        const step = (time, deltaTime, frame) => {
          const now = frameNow(frame);
          const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
          last = now;
          stopFling(now);
          const standing = flashDone() && Math.abs(window.scrollY - marks.landing) <= AT;
          onServicesSince = standing ? (onServicesSince ?? now) : null;
          const y = scrollInput();
          restOnStop(now, y);
          playhead.setInput(y, doorway(toUnits(y)));
          const { state } = playhead;
          if (state.currentProgress === state.targetProgress && state.renderVelocity === 0) {
            keepInPlace();
            return;
          }
          // the page already past a part of the journey that is still playing
          // (the scrollbar or a key like End can outrun the stages): finish it quickly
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

        // Wheel, touchpad and touch (while Lenis carries it: syncTouch, below),
        // ahead of SmoothScroll's own normalising, which only sees what goes on
        // to the page. On the journey (Services included) every event goes to
        // the stages, and none moves the page itself; below Services the page
        // scrolls as usual, except that the way up stops at Services.
        const exempt = (event) => {
          const own = event.type.startsWith("touch") ? "data-lenis-prevent-touch" : "data-lenis-prevent-wheel";
          return event
            .composedPath()
            .some((node) => node instanceof HTMLElement && (node.hasAttribute("data-lenis-prevent") || node.hasAttribute(own)));
        };
        const journeyInput = (data, page) => {
          const lenis = lenisStore.instance;
          const { event } = data;
          const { type } = event;
          const touch = type.startsWith("touch");
          if (type === "touchstart") snap.begin();
          if (!lenis || lenis.isStopped || event.ctrlKey) return page(data);
          if (touch ? !lenis.options.syncTouch : !type.includes("wheel")) return page(data);
          if (exempt(event)) return page(data);
          const from = lenis.targetScroll;
          // (a finger landing while the journey is on its way must not stop it
          // between two stops, as Lenis would)
          if (type === "touchstart") return onJourney(from) ? false : page(data);
          if (data.deltaY === 0) return page(data);
          const dir = Math.sign(data.deltaY);
          const coasting = type === "touchend"; // (the glide Lenis adds on letting go)
          if (!coasting) snap.feed(event.timeStamp || performance.now(), data.deltaY, touch);

          if (!onJourney(from)) {
            if (dir > 0) return page(data);
            const room = from - marks.landing;
            const wanted = coasting ? Math.abs(lenis.velocity) ** lenis.options.touchInertiaExponent : -data.deltaY;
            if (wanted < room) return page(data);
            // up to Services, and no further: the rest of this gesture stays there
            // (exactly onto it: a trimmed step could leave it a pixel short)
            snap.spend();
            if (event.cancelable && !coasting) event.preventDefault();
            const lerp = coasting ? lenis.options.syncTouchLerp : touch ? 1 : lenis.options.lerp;
            lenis.scrollTo(marks.landing, { programmatic: false, lerp });
            return false;
          }

          const atServices = from >= marks.landing - AT;
          const gesture = snap.gesture;
          // on from Services into the page once the flash has cleared - by a
          // gesture of its own, never the one that brought the journey here
          if (atServices && dir > 0 && flashDone() && gesture && !gesture.spent) return page(data);
          if (coasting) return false;
          if (event.cancelable) event.preventDefault();
          // (come to rest a pixel or two off Services: onto it exactly)
          if (atServices && Math.abs(from - marks.landing) > 0.5) {
            lenis.scrollTo(marks.landing, { programmatic: false, lerp: touch ? 1 : lenis.options.lerp });
          }
          // (back up from Services only once it has been seen: a gesture before that ends there)
          const now = event.timeStamp || performance.now();
          if (atServices && dir < 0 && flashDone() && !(now - (onServicesSince ?? now) >= SERVICES_DWELL_MS)) {
            snap.spend();
            return false;
          }
          const size = touch ? Math.max(TOUCH_MIN, window.innerHeight * TOUCH_STEP) : WHEEL_STEP;
          const threshold = size * (atServices && dir < 0 ? SERVICES_PULL : 1);
          const to = snap.decide(threshold, playhead.state.currentProgress, playhead.state.targetProgress);
          if (to !== null) goTo(to);
          return false;
        };
        let held = null;
        let previous;
        cleanups.push(
          onLenisReady((lenis) => {
            held = lenis;
            previous = lenis.options.virtualScroll;
            const page = (data) => previous?.(data) !== false;
            lenis.options.virtualScroll = (data) => journeyInput(data, page);
          }),
        );
        cleanups.push(() => {
          if (held) held.options.virtualScroll = previous;
        });

        // keys on the journey step it as a gesture does (held down: once)
        const onKey = (event) => {
          const key = STEP_KEYS[event.key];
          if (!key || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
          const field = "input, textarea, select, button, [contenteditable]:not([contenteditable='false'])";
          if (event.target instanceof Element && event.target.closest(field)) return;
          if (lenisStore.instance?.isStopped) return;
          const dir = event.key === " " && event.shiftKey ? -1 : key;
          const from = scrollInput();
          if (!onJourney(from) || (dir > 0 && from >= marks.landing - AT && flashDone())) return;
          event.preventDefault();
          if (event.repeat) return;
          const to = snap.press(dir, playhead.state.currentProgress, playhead.state.targetProgress);
          if (to !== null) goTo(to);
        };
        window.addEventListener("keydown", onKey);
        cleanups.push(() => window.removeEventListener("keydown", onKey));

        // Touch through Lenis for a gesture that starts in the journey or near
        // the top of Services: decided as each one starts (before Lenis sees
        // it), so one gesture is never handed over half-way. (Lenis scrolls
        // the page itself then, which also keeps a phone's toolbar still - no
        // viewport change in the middle of the journey.)
        const syncTouch = () => {
          const lenis = lenisStore.instance;
          if (!lenis) return;
          lenis.options.syncTouch = window.scrollY < marks.landing + window.innerHeight * SYNC_TOUCH_REACH;
          nativeTouch = !lenis.options.syncTouch;
        };
        window.addEventListener("touchstart", syncTouch, { capture: true, passive: true });
        cleanups.push(() => {
          window.removeEventListener("touchstart", syncTouch, { capture: true });
          if (lenisStore.instance) lenisStore.instance.options.syncTouch = false;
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
