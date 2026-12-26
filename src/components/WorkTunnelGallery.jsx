"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TunnelGallery } from "@/workTunnel/TunnelGallery";
import { WORK_CATEGORIES, DEFAULT_CATEGORY, TUNNEL_PROJECTS, createCategoryStore, projectsFor } from "@/workTunnel/categories";
import CornerDownRightIcon from "@/components/icons/CornerDownRightIcon";
import "./work-tunnel.css";

// The Work page: a square tunnel turning gently to the left, travelled by
// scrolling (workTunnel/TunnelGallery.js), with the selected category's
// projects hung on its walls, and the category selector over it. Hovering a
// project shows a small "Click to Explore" capsule over it (placed by the
// gallery); opening one brings the camera to face it, and an Exit button,
// bottom left, takes it back. The same projects are listed for screen
// readers, which can't see the tunnel.
// The earlier ring carousel is kept whole (WorkRingCarousel.jsx) and can be
// brought back from data/workView.js.

export default function WorkTunnelGallery() {
  const stageRef = useRef(null);
  const galleryRef = useRef(null);
  const [store] = useState(() => createCategoryStore());
  const category = useSyncExternalStore(store.subscribe, store.get, () => DEFAULT_CATEGORY);
  const [moved, setMoved] = useState(false);
  const exploreRef = useRef(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    let gallery = null;
    try {
      gallery = new TunnelGallery(stage, {
        onMove: () => setMoved(true),
        onSelect: (project) => setSelected(project ? { id: project.id, title: project.item.title } : null),
        hoverEl: exploreRef.current,
        debug: new URLSearchParams(window.location.search).has("debug"),
      });
    } catch {
      // no WebGL: a still drawing of the tunnel in CSS (work-tunnel.css)
      stage.querySelector("canvas")?.remove();
      stage.dataset.fallback = "";
      return undefined;
    }
    galleryRef.current = gallery;
    gallery.setCategory(store.get());
    const unsubscribe = store.subscribe((id) => gallery.setCategory(id));
    return () => {
      unsubscribe();
      galleryRef.current = null;
      gallery.dispose();
    };
  }, [store]);

  return (
    <section className="work-tunnel" aria-labelledby="work-tunnel-title" data-open={selected ? "" : undefined}>
      <h1 id="work-tunnel-title" className="sr-only">
        Work
      </h1>
      <div
        className="work-tunnel__stage no-select"
        ref={stageRef}
        data-lenis-prevent
        tabIndex={0}
        role="region"
        aria-roledescription="gallery"
        aria-label="Work gallery. Scroll, swipe or use the arrow keys to travel through it."
      />
      <ul className="sr-only" aria-label={`${WORK_CATEGORIES.find((c) => c.id === category)?.label} projects`}>
        {projectsFor(TUNNEL_PROJECTS, category).map((project) => (
          <li key={project.id}>{project.title}</li>
        ))}
      </ul>
      <div className="work-tunnel__explore" ref={exploreRef} aria-hidden="true">
        <span className="work-tunnel__explore-pill">
          <span className="work-tunnel__explore-wheel">Click to Explore</span>
          <span className="work-tunnel__explore-touch">Tap to Explore</span>
          <CornerDownRightIcon className="work-tunnel__explore-arrow" />
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {selected ? `Viewing ${selected.title}` : ""}
      </p>
      <button
        type="button"
        className="work-tunnel__exit no-select"
        data-show={selected ? "" : undefined}
        inert={!selected}
        onClick={() => {
          galleryRef.current?.exit();
          stageRef.current?.focus({ preventScroll: true });
        }}
      >
        <svg className="work-tunnel__exit-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 18-6-6 6-6" />
        </svg>
        Exit
      </button>
      <div className="work-tunnel__ui" data-focused={selected ? "" : undefined} inert={!!selected}>
        <p className="work-tunnel__hint" data-moved={moved || undefined} aria-hidden="true">
          <span className="work-tunnel__hint-wheel">Scroll or drag to travel</span>
          <span className="work-tunnel__hint-touch">Swipe to travel</span>
        </p>
        <CategorySelect value={category} onChange={store.set} />
        {/* small screens only (work-tunnel.css): one above the other */}
        <div className="work-tunnel__steps">
          <ArrowButton direction={1} label="Next project" onClick={() => galleryRef.current?.step(1)} />
          <ArrowButton direction={-1} label="Previous project" onClick={() => galleryRef.current?.step(-1)} />
        </div>
      </div>
    </section>
  );
}

// A small round button: one work on along the tunnel (up), or back (down).
function ArrowButton({ direction, label, onClick }) {
  return (
    <button type="button" className="work-tunnel__arrow no-select" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={direction > 0 ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} />
      </svg>
    </button>
  );
}

// Two options as a radio group: arrow keys move between them, Tab enters and
// leaves the group at the selected one.
function CategorySelect({ value, onChange }) {
  const optionsRef = useRef([]);
  const index = Math.max(0, WORK_CATEGORIES.findIndex((c) => c.id === value));

  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (index + step + WORK_CATEGORIES.length) % WORK_CATEGORIES.length;
    onChange(WORK_CATEGORIES[next].id);
    optionsRef.current[next]?.focus();
  };

  return (
    <div className="work-tunnel-filter" role="radiogroup" aria-label="Project category" data-index={index} onKeyDown={onKeyDown}>
      <span className="work-tunnel-filter__thumb" aria-hidden="true" />
      {WORK_CATEGORIES.map((c, i) => (
        <button
          key={c.id}
          ref={(node) => {
            optionsRef.current[i] = node;
          }}
          type="button"
          role="radio"
          aria-checked={c.id === value}
          tabIndex={c.id === value ? 0 : -1}
          className="work-tunnel-filter__option no-select"
          onClick={() => onChange(c.id)}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
