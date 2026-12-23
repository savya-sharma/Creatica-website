"use client";

import { useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { INTRO_CONFIG } from "@/lib/introLoader/config";
import { withFestival } from "@/festivals/theme";
import { LOADER_SCENES } from "@/festivals/loaderScenes";
import { IntroReveal } from "@/lib/introLoader/reveal";
import { IntroCount } from "@/lib/introLoader/count";
import { trackReadiness } from "@/lib/introLoader/readiness";
import { introOpening, markPageEntered, markPreloaderDone, wakePage } from "@/lib/preloader";
import { onLenisReady } from "@/lib/lenis";
import RollingText from "./RollingText";
import "./intro-loader.css";

// The way into the site: a dark, slowly moving atmosphere (the shader), and one
// button at its exact centre - "Click to enter".
//
//   waiting   the page loads behind it, counted at the centre
//             (lib/introLoader/count.js). Once the count has reached 100 the
//             button takes its place - never shown before it can be used; the
//             hero behind is moving by then (wakePage), so that nothing has to
//             start up under the click
//   opening   at the click: the surface tears open at its centre, folding, and
//             on outward onto the page (lib/introLoader/). One value,
//             introOpening, drives both the shader and the hero's return to its own
//             scale (hero-scene/BloomingScene.js), so they are one movement
//
// Only the first click counts: the rest are ignored while it opens.
//
// The overlay is in the server-rendered HTML, so the page under it is
// never seen first. It signals markPreloaderDone() as it opens (the hero's
// words, the monitor and others wait for that) and locks scrolling until it is
// gone. A stalled asset never holds the count up for longer than maxLoadMs.
// Every frame writes straight to the DOM / shader uniforms - no React
// renders until the very end.
// Reduced motion: the button on the still surface, then a short fade.

const NUMBERS = Array.from({ length: 101 }, (_, n) => n);

// when each loader began (document timeline, ms). In development React runs the
// effect below twice, the second time a moment later on the same elements: the
// count and the words carry on from there instead of starting over (the words
// would vanish and fade in again, the count drop back to 0)
const began = new WeakMap();

function EnterButton({ onEnter, disabled }) {
  return (
    <button
      type="button"
      className="intro-enter no-select"
      disabled={disabled}
      onClick={() => onEnter.current()}
    >
      <span className="intro-enter-glow" aria-hidden="true" />
      <RollingText>Click to enter</RollingText>
    </button>
  );
}

export default function IntroLoader() {
  const rootRef = useRef(null);
  const enterRef = useRef(() => {});
  const [gone, setGone] = useState(false);
  const [counted, setCounted] = useState(false); // the count reached 100: they may enter

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    // an active festival may recolour it, or bring its own scene
    // (festivals/registry.js theme, festivals/loaderScenes.js)
    const config = withFestival(INTRO_CONFIG, "loader");
    const Scene = LOADER_SCENES[config.scene] ?? IntroReveal;
    if (Scene !== IntroReveal) root.dataset.scene = config.scene;
    const html = document.documentElement;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let seen = false;
    try {
      seen = sessionStorage.getItem(config.storageKey) === "1";
    } catch {
      // storage blocked: treat as a first visit
    }
    const asks = config.askEveryLoad || !seen;
    const words = root.querySelector(".intro-words");
    const status = root.querySelector(".intro-status");
    if (!began.has(root)) began.set(root, document.timeline?.currentTime ?? null);
    const startedAt = began.get(root);
    const count = { numbers: new IntroCount(root.querySelector(".intro-count-strip"), config, startedAt), done: false };
    const button = root.querySelector(".intro-enter");

    let cancelled = false;
    let chosen = false;
    const timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));

    // the page behind stands ready, a little enlarged (reduced motion: as it is)
    introOpening.value = reduced ? 1 : 0;

    // -- scroll lock -------------------------------------------------------
    html.classList.add("preloader-lock");
    let lockedLenis = null;
    const stopLenisWait = onLenisReady((lenis) => {
      lockedLenis = lenis;
      lenis.stop();
    });
    let unlocked = false;
    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      stopLenisWait();
      lockedLenis?.start();
      html.classList.remove("preloader-lock");
    };

    // -- the shader ----------------------------------------------------------
    let reveal = null;
    if (!reduced) {
      try {
        reveal = new Scene(root, config);
        reveal.onContextLost = () => root.classList.remove("is-covered");
      } catch {
        reveal = null; // no WebGL: the overlay fades instead
      }
    }

    // -- readiness ---------------------------------------------------------
    let ready = false;
    trackReadiness(config.signalTimeoutMs, () => {}, reveal ? [reveal.ready] : []).then(() => {
      ready = true;
    });
    later(() => (ready = true), config.maxLoadMs);

    // -- the entrance --------------------------------------------------------
    let entrance = null;
    const finish = () => {
      if (cancelled) return;
      introOpening.value = 1;
      unlock();
      reveal?.dispose();
      reveal = null;
      markPageEntered();
      setGone(true);
    };

    const enter = () => {
      if (cancelled) return;
      try {
        sessionStorage.setItem(config.storageKey, "1");
      } catch {
        // storage blocked: it may simply ask again next load
      }
      wakePage();
      // no WebGL, reduced motion, or the context was lost (iOS memory
      // pressure): a plain fade instead
      if (!reveal || reveal.lost) {
        introOpening.value = 1;
        markPreloaderDone();
        entrance = gsap.to(root, {
          opacity: 0,
          duration: (reduced ? config.reducedFadeMs : 700) / 1000,
          ease: "power1.out",
          onComplete: finish,
        });
        return;
      }
      const duration = asks ? config.revealDuration : config.quickRevealDuration;
      const ease = config.revealEase;
      root.classList.add("is-covered", "is-revealing");
      markPreloaderDone();
      // (a festival's own scene runs its own opening, of the same length)
      if (!reveal.setOpen) reveal.play(duration, ease);
      entrance = gsap.timeline({ onComplete: finish });
      wordsIn?.cancel();
      entrance.to(words, { opacity: 0, y: 18, duration: 0.35, ease: "power2.out" }, 0);
      if (reveal.gather) entrance.add(reveal.gather(config.gatherDuration), 0);
      entrance.to(introOpening, { value: 1, duration, ease, onUpdate: () => reveal?.setOpen?.(introOpening.value) }, 0);
    };

    const enterWhenReady = () => {
      if (cancelled) return;
      if (ready) enter();
      else later(enterWhenReady, 50);
    };

    // -- the way in -----------------------------------------------------------
    enterRef.current = () => {
      if (chosen || cancelled) return;
      chosen = true;
      root.dataset.chosen = "";
      button.setAttribute("aria-disabled", "true");
      enterWhenReady();
    };

    // only the button can be reached by keyboard while the page is covered
    const onKey = (event) => {
      if (event.key !== "Tab" || !asks) return;
      event.preventDefault();
      if (!chosen) button.focus();
    };
    document.addEventListener("keydown", onKey);

    let wordsIn = null;
    if (asks) {
      root.dataset.state = "asking";
      gsap.set(words, { opacity: 1 });
      // (the browser's own animation, as the count: the page is busy)
      if (!reduced) {
        wordsIn = words.animate(
          [
            { opacity: 0, transform: "translateY(14px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 1300, delay: config.wordsDelay * 1000, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
        );
        if (startedAt !== null) wordsIn.startTime = startedAt;
      }
    } else {
      chosen = true;
      enterWhenReady();
    }

    // -- what follows the count -------------------------------------------------
    let finishing = false;
    const tick = () => {
      const { value } = count.numbers;
      reveal?.setLoad?.(value / 100);
      if (ready && !finishing) {
        finishing = true;
        count.numbers.finish();
        return;
      }
      if (value < 100) return;
      gsap.ticker.remove(tick);
      count.done = true;
      status.dataset.done = "";
      setCounted(true);
      wakePage();
      // the canvas covers the page by itself from here on: what is under it is
      // painted now, not at the click
      if (reveal && !reveal.lost) root.classList.add("is-covered");
    };
    gsap.ticker.add(tick);

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      gsap.ticker.remove(tick);
      count.numbers.dispose();
      wordsIn?.cancel();
      delete status.dataset.done;
      document.removeEventListener("keydown", onKey);
      entrance?.kill();
      gsap.killTweensOf([root, words, introOpening]);
      reveal?.dispose();
      root.classList.remove("is-covered", "is-revealing");
      delete root.dataset.chosen;
      introOpening.value = 1;
      unlock();
    };
  }, []);

  if (gone) return null;

  return (
    <div className="intro" ref={rootRef} role="dialog" aria-modal="true" aria-label="Enter Creatica Crown">
      <div className="intro-words">
        {/* the button at the exact centre, the count in its place until then */}
        <div className="intro-center">
          <EnterButton onEnter={enterRef} disabled={!counted} />
          <p className="intro-status" aria-hidden="true">
            <span className="intro-status-count">
              Loading
              <span className="intro-count">
                <span className="intro-count-strip">
                  {NUMBERS.map((n) => (
                    <span key={n}>{`${n}%`}</span>
                  ))}
                </span>
              </span>
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
