"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { projects } from "@/data/projects";
import RollingText from "./RollingText";

export default function Brands() {
  const overlayRef = useRef(null);
  const layerARef = useRef(null);
  const layerBRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    const overlay = overlayRef.current;
    const list = listRef.current;
    const layerA = layerARef.current;
    const layerB = layerBRef.current;
    const rows = list.querySelectorAll(".work-item");

    const supportsHover = window.matchMedia(
      "(hover: hover) and (pointer: fine)"
    ).matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // window shapes for the clip-path reveals
    const CLIP_FULL = "inset(0% 0% 0% 0% round 6px)";
    const CLIP_CENTER = "inset(50% 50% 50% 50% round 6px)";
    const CLIP_FROM_BELOW = "inset(100% 0% 0% 0% round 6px)";
    const CLIP_FROM_ABOVE = "inset(0% 0% 100% 0% round 6px)";

    // the card follows the cursor on transforms (compositor only, no layout),
    // centred on it, and leans into its horizontal speed
    gsap.set(overlay, { xPercent: -50, yPercent: -50, clipPath: CLIP_CENTER });
    gsap.set([layerA, layerB], { opacity: 1, scale: 1, clipPath: CLIP_FULL, zIndex: 0 });
    const moveX = gsap.quickTo(overlay, "x", { duration: 0.6, ease: "power3" });
    const moveY = gsap.quickTo(overlay, "y", { duration: 0.6, ease: "power3" });
    const tilt = gsap.quickTo(overlay, "rotation", { duration: 0.5, ease: "power3" });

    let lastX = null;
    let visible = false;
    function onTick() {
      if (!visible) return;
      const x = gsap.getProperty(overlay, "x");
      if (lastX !== null) {
        const velocity = x - lastX; // px per frame of the trailing card
        tilt(reduced ? 0 : gsap.utils.clamp(-10, 10, velocity * 0.35));
      }
      lastX = x;
    }
    gsap.ticker.add(onTick);

    let activeLayer = null;
    let activeSrc = null;
    let activeIndex = -1;

    // the new image wipes in over the old one from the side the cursor is
    // travelling towards (down the list -> up from below, and the reverse),
    // settling from a slight zoom; the old image sinks back and dims under
    // it. Reuses the same two <img> nodes, so nothing is recreated.
    function showImage(src, index) {
      if (src === activeSrc) return;

      const incoming = activeLayer === layerA ? layerB : layerA;
      const outgoing = activeLayer;
      const goingDown = activeIndex === -1 || index > activeIndex;

      gsap.killTweensOf(incoming);
      incoming.src = src;

      if (!outgoing || reduced) {
        // first image of a hover: the card's own opening carries it
        gsap.set(incoming, { zIndex: 2, clipPath: CLIP_FULL, scale: reduced ? 1 : 1.25, filter: "brightness(1)" });
        if (!reduced) gsap.to(incoming, { scale: 1, duration: 1.1, ease: "expo.out" });
        if (outgoing) gsap.set(outgoing, { zIndex: 1 });
      } else {
        gsap.killTweensOf(outgoing);
        gsap.set(outgoing, { zIndex: 1 });
        gsap.to(outgoing, { scale: 1.08, filter: "brightness(0.55)", duration: 0.9, ease: "power3.out" });

        gsap.set(incoming, {
          zIndex: 2,
          clipPath: goingDown ? CLIP_FROM_BELOW : CLIP_FROM_ABOVE,
          scale: 1.3,
          yPercent: goingDown ? 12 : -12,
          filter: "brightness(1)",
        });
        gsap.to(incoming, { clipPath: CLIP_FULL, duration: 0.75, ease: "expo.out" });
        gsap.to(incoming, { scale: 1, yPercent: 0, duration: 1.1, ease: "expo.out" });
      }

      activeLayer = incoming;
      activeSrc = src;
      activeIndex = index;
    }

    function show(row, x, image, index) {
      cancelHide();
      const rect = row.getBoundingClientRect();
      const y = rect.top + rect.height / 2;

      if (!visible) {
        // opening: jump to the cursor (no slide in from the last spot), then
        // grow the window out from its centre
        visible = true;
        lastX = null;
        gsap.killTweensOf(overlay, "clipPath,scale,opacity");
        gsap.set(overlay, { x, y, rotation: 0 });
        moveX(x);
        moveY(y);
        gsap.set(overlay, { opacity: 1 });
        gsap.fromTo(
          overlay,
          { scale: reduced ? 1 : 0.85 },
          { scale: 1, duration: 0.8, ease: "expo.out" }
        );
        gsap.to(overlay, { clipPath: CLIP_FULL, duration: reduced ? 0.2 : 0.7, ease: "expo.out" });
      } else {
        moveY(y);
        moveX(x);
      }
      showImage(image, index);
    }

    // leaving a row only closes the card if no other row is entered right
    // after - moving between brands keeps it open and wipes to the next image
    let hideTimer = 0;
    function cancelHide() {
      clearTimeout(hideTimer);
      hideTimer = 0;
    }
    function scheduleHide() {
      cancelHide();
      hideTimer = setTimeout(hide, 80);
    }

    function hide() {
      cancelHide();
      if (!visible) return;
      visible = false;
      tilt(0);
      gsap.killTweensOf(overlay, "clipPath,scale,opacity");
      // the window closes back to its centre, taking both layers with it
      gsap.to(overlay, {
        clipPath: CLIP_CENTER,
        scale: reduced ? 1 : 0.9,
        duration: 0.5,
        ease: "power3.inOut",
        onComplete: () => {
          gsap.set(overlay, { opacity: 0 });
          gsap.killTweensOf([layerA, layerB]);
          gsap.set([layerA, layerB], { zIndex: 0, scale: 1, yPercent: 0, filter: "brightness(1)" });
          // fully reset so the next hover always re-triggers a fresh reveal,
          // even if it's the same image that was just showing
          activeLayer = null;
          activeSrc = null;
          activeIndex = -1;
        },
      });
    }

    const bindings = [];

    if (supportsHover) {
      rows.forEach((row) => {
        const index = Number(row.dataset.index);
        const project = projects[index];
        const onEnter = (e) => show(row, e.clientX, project.image, index);
        const onMove = (e) => moveX(e.clientX);

        row.addEventListener("mouseenter", onEnter);
        row.addEventListener("mousemove", onMove);
        row.addEventListener("mouseleave", scheduleHide);

        bindings.push({ row, onEnter, onMove });
      });

      // safety net: guarantees the overlay hides even if the cursor exits
      // the list without cleanly leaving through a row's own boundary
      list.addEventListener("mouseleave", hide);
    }

    return () => {
      bindings.forEach(({ row, onEnter, onMove }) => {
        row.removeEventListener("mouseenter", onEnter);
        row.removeEventListener("mousemove", onMove);
        row.removeEventListener("mouseleave", scheduleHide);
      });
      list.removeEventListener("mouseleave", hide);
      cancelHide();
      gsap.ticker.remove(onTick);
      gsap.killTweensOf([layerA, layerB, overlay]);
    };
  }, []);

  return (
    <div className="work-section">
      <header className="page-header">
        <h1>Brands</h1>
      </header>

      <div className="overlay" ref={overlayRef}>
        <img className="overlay__img" alt="" ref={layerARef} />
        <img className="overlay__img" alt="" ref={layerBRef} />
      </div>

      <ul className="work-list" ref={listRef}>
        {projects.map((p, i) => (
          <li className="work-item" data-index={i} key={p.name}>
            <span className="work-item__index no-select">{String(i + 1).padStart(2, "0")}</span>
            <span className="work-item__name">{p.name}</span>
            <span className="work-item__direction">{p.direction}</span>
            <a className="work-item__demo" href={p.demo}>
              <RollingText>Demo</RollingText>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
