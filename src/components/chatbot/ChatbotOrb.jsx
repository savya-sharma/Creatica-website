"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { onPreloaderDone } from "@/lib/preloader";
import { whenIdle } from "@/lib/whenIdle";
import { onLenisReady } from "@/lib/lenis";
import { createOrbScene } from "./orbScene";
import { createExpansionLayer } from "./expansionLayer";
import { FLUID_SPHERE_CONFIG } from "./fluidSphere";
import ChatPanel from "./ChatPanel";
import "./chatbot-orb.css";

// The AI assistant's orb, fixed bottom-right on every page (layout.js).
//
// It waits for the entry intro to finish and the browser to go idle, so its
// shader never competes with the intro or the hero's first frames. All
// animation runs inside orbScene.js on Three's render loop; React renders
// this component only when the orb comes up and when the layer changes phase.
//
// Once it is up, the chat layer and its panel are built in idle time too,
// hidden: creating their WebGL contexts and compiling their shaders takes up
// to a second on a cold start, and done on the click it froze the page and
// swallowed the opening animation. They are kept between openings, stopped.
//
// Clicking it opens a dark, softly lit environment out of the orb's exact
// centre until it covers the screen (expansionLayer.js). The chat panel
// (ChatPanel.jsx: the liquid-glass spheres, the "Ask anything..." bar) is
// there from the click on, revealed with the same growing disc, updated
// every frame (revealPanel), so it is never seen outside it. The close
// button (or Escape) plays the expansion in reverse,
// back into the orb, and the page is as it was.
//
//   closed -> opening -> open -> closing -> closed
// Only "closed" accepts the orb's click and only "open" accepts a close, so
// fast repeat clicks can never stack animations.

// Shows the panel only where the opening layer already is (shape: its disc,
// CSS px; null once it covers the screen): the sphere fades along the disc's
// soft edge in its own shader, and the intro and the bar each fade in as the
// disc takes in their furthest corner. Not a CSS gradient mask over the whole
// panel: Chrome re-drew that full-screen every frame, and froze for ~0.25 s
// mid-opening the first time it met one.
function revealPanel(el, sphere, shape, opacity) {
  el.style.opacity = String(opacity);
  sphere?.setReveal(shape);
  const items = [...el.querySelectorAll("[data-reveal]")];
  const shares = items.map((item) => {
    if (!shape) return 1;
    const b = item.getBoundingClientRect();
    const far = Math.hypot(
      Math.max(Math.abs(shape.x - b.left), Math.abs(shape.x - b.right)),
      Math.max(Math.abs(shape.y - b.top), Math.abs(shape.y - b.bottom)),
    );
    return Math.min(1, Math.max(0, (shape.radius - far) / shape.feather));
  });
  items.forEach((item, i) => {
    item.style.opacity = shares[i].toFixed(3);
  });
}

// a click before the layer is ready waits for it, but never longer than this
const READY_TIMEOUT = 2500; // ms

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function ChatbotOrb() {
  const hostRef = useRef(null);
  const buttonRef = useRef(null);
  const closeRef = useRef(null);
  const inputRef = useRef(null);
  const sphereRef = useRef(null);
  const revealRef = useRef(null);
  const sphereApiRef = useRef(null);
  const [armed, setArmed] = useState(false);
  const [mounted, setMounted] = useState(false); // the hidden panel is in place
  const [session, setSession] = useState(0);
  const [phase, setPhaseState] = useState("closed");
  const phaseRef = useRef("closed");
  const layerRef = useRef(null);
  const orbRef = useRef(null);
  const swellRef = useRef(null);
  const lenisRef = useRef(null);
  const stopLenisWaitRef = useRef(() => {});

  const setPhase = (next) => {
    phaseRef.current = next;
    setPhaseState(next);
  };

  useEffect(() => {
    let cancelIdle = () => {};
    const stop = onPreloaderDone(() => {
      cancelIdle = whenIdle(() => setArmed(true), 2000);
    });
    return () => {
      stop();
      cancelIdle();
    };
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!armed || !host) return undefined;
    let cancelIdle = () => {};
    const orb = createOrbScene(host, {
      reducedMotion: prefersReducedMotion(),
      // fade in (and become clickable) only once there is a real frame
      onFirstFrame: () => {
        host.dataset.state = "live";
        cancelIdle = whenIdle(() => setMounted(true), 2000);
      },
    });
    // no WebGL: the orb simply stays absent
    if (!orb) return undefined;
    orbRef.current = orb;
    return () => {
      cancelIdle();
      orbRef.current = null;
      delete host.dataset.state;
      orb.dispose();
    };
  }, [armed]);

  // scroll lock while covered: stopping Lenis clips the page's overflow, so
  // it is only ever toggled while the layer hides the page completely
  const lockScroll = () => {
    stopLenisWaitRef.current = onLenisReady((instance) => {
      lenisRef.current = instance;
      instance.stop();
    });
  };
  const unlockScroll = () => {
    stopLenisWaitRef.current();
    stopLenisWaitRef.current = () => {};
    lenisRef.current?.start();
    lenisRef.current = null;
  };

  // the layer, built once and kept
  const ensureLayer = () => {
    if (layerRef.current) return layerRef.current;
    const button = buttonRef.current;
    layerRef.current = createExpansionLayer(
      () => {
        const r = button.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
      },
      {
        // the panel's main sphere, once it is up: the environment lights
        // the space behind it
        getFocus: () => {
          const box = sphereRef.current;
          if (!box) return null;
          const r = box.getBoundingClientRect();
          if (!r.width) return null;
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 / FLUID_SPHERE_CONFIG.VIEW_HALF };
        },
        onReveal: (shape, opacity) => {
          if (revealRef.current) revealPanel(revealRef.current, sphereApiRef.current, shape, opacity);
        },
      },
    );
    return layerRef.current;
  };

  // the panel is in place: warm its sphere, then (another idle moment) the
  // layer, so neither lands in one long task
  useEffect(() => {
    if (!mounted) return undefined;
    sphereApiRef.current?.warm().catch(() => {});
    return whenIdle(() => ensureLayer()?.warm().catch(() => {}), 1500);
  }, [mounted]);

  const openLayer = async () => {
    if (phaseRef.current !== "closed") return;
    const layer = ensureLayer();
    if (!layer) return; // no WebGL: nothing to open into
    setMounted(true);
    setPhase("opening");

    const reducedMotion = prefersReducedMotion();
    // the orb swells a touch as the mist leaves it
    const canvas = hostRef.current?.querySelector("canvas");
    swellRef.current = canvas && !reducedMotion ? gsap.to(canvas, { scale: 1.08, duration: 0.7, ease: "power2.out" }) : null;

    // two frames for React to show the panel (still invisible) and the
    // browser to lay it out; then whatever is not ready yet
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.race([
      Promise.allSettled([layer.warm(), sphereApiRef.current?.warm()]),
      new Promise((resolve) => setTimeout(resolve, READY_TIMEOUT)),
    ]);
    if (layerRef.current !== layer) return; // unmounted meanwhile
    sphereApiRef.current?.setRunning(true);
    await layer.open({ reducedMotion });
    if (layerRef.current !== layer) return;
    lockScroll();
    // hidden under the layer: no need to keep drawing it
    orbRef.current?.setHidden(true);
    setPhase("open");
  };

  const closeLayer = () => {
    if (phaseRef.current !== "open") return;
    const layer = layerRef.current;
    setPhase("closing");
    // still fully covered at this instant: the scrollbar comes back unseen
    unlockScroll();
    orbRef.current?.setHidden(false);
    swellRef.current?.reverse();
    layer.close({ reducedMotion: prefersReducedMotion() }).then(() => {
      if (layerRef.current !== layer) return;
      sphereApiRef.current?.setRunning(false);
      swellRef.current?.kill();
      swellRef.current = null;
      setPhase("closed");
      setSession((n) => n + 1);
      buttonRef.current?.focus({ preventScroll: true });
    });
  };

  // open: focus the question field, and Escape closes
  useEffect(() => {
    if (phase !== "open") return undefined;
    (inputRef.current ?? closeRef.current)?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") closeLayer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // closeLayer only reads refs; re-binding per render is unnecessary
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // unmount (never in practice - it lives in the root layout): leave the
  // page scrollable and free the layer's GL context
  useEffect(
    () => () => {
      layerRef.current?.dispose();
      layerRef.current = null;
      unlockScroll();
    },
    [],
  );

  const busy = phase !== "closed";

  return (
    <>
      <div ref={hostRef} className="chatbot-orb">
        <button
          ref={buttonRef}
          type="button"
          className="chatbot-orb__button"
          aria-label="Open the Creatica Crown assistant"
          aria-expanded={phase === "opening" || phase === "open"}
          disabled={busy}
          onClick={openLayer}
        />
      </div>
      {mounted && (
        <div ref={revealRef} className="chatbot-reveal" data-active={busy ? "true" : "false"} inert={!busy}>
          <ChatPanel inputRef={inputRef} sphereRef={sphereRef} apiRef={sphereApiRef} session={session} />
        </div>
      )}
      {busy && (
        <button
          ref={closeRef}
          type="button"
          className="chatbot-close"
          data-visible={phase === "open" ? "true" : "false"}
          aria-label="Close the assistant"
          disabled={phase !== "open"}
          onClick={closeLayer}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </>
  );
}
