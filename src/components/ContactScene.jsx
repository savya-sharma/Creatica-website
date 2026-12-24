"use client";

import { useEffect, useRef } from "react";
import { CONTACT_VIEW, CONTACT_VIEW_CLOSE } from "@/hero-scene/config";
import {
  claimWarmingScene,
  hasWebGL2,
  holdScene,
  keepScene,
  pickQuality,
  takeKeptScene,
  wantsPointerParallax,
} from "@/hero-scene/sceneStore";
import { onPreloaderDone } from "@/lib/preloader";
import { whenNoTransition } from "@/lib/pageCurtain";

// The Contact page's picture: the home page's 3D world (hero-scene/), seen from
// another place in it (config.js CONTACT_VIEW; on a phone, CONTACT_VIEW_CLOSE) - the land, the pond, the grass
// and the rocks, without the formation. It is the very same scene, renderer and
// all: the one a visit to the home page kept, or warmed on this page
// (hero-scene/sceneStore.js), or built here and kept for the home page in turn.
// It only draws while on screen. The <img> beside it stays the real element
// (alt text, layout, and what shows without WebGL); the scene fades in over it
// once its first frame is drawn.

export default function ContactScene() {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    // no 3D here: the still image stands in (contact.css)
    const fallBack = () => host.parentElement?.classList.add("is-fallback");
    if (!hasWebGL2()) {
      fallBack();
      return undefined;
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const quality = pickQuality();
    const release = holdScene();
    let cancelled = false;
    let scene = null;
    let ready = false;
    let inView = true;
    const stops = [];
    // across the whole screen (stacked above the form): the close-up view
    const pickView = () => (host.clientWidth >= window.innerWidth * 0.9 ? CONTACT_VIEW_CLOSE : CONTACT_VIEW);
    let view = pickView();

    // only on screen, in a visible tab; reduced motion keeps one still frame
    const sync = () => {
      if (!scene || !ready) return;
      if (!reduced && inView && !document.hidden) scene.start();
      else scene.stop();
    };
    const shown = (s) => {
      scene = s;
      ready = true;
      host.classList.add("is-ready");
      sync();
      if (new URLSearchParams(window.location.search).has("debug")) {
        // (for choosing the viewpoint from the console)
        window.__contactView = (next) => s.setView({ ...view, ...next });
        // (and for weighing its cost: one frame's draws, and the clumps drawn)
        window.__contactStats = () => {
          const { calls, triangles } = s.renderer.info.render;
          let clumps = 0;
          for (const chunk of s.vegetation?.chunks ?? []) if (chunk.grass?.visible) clumps += chunk.grass.geometry.instanceCount;
          return { calls, triangles, clumps, tier: s.quality?.name };
        };
      }
    };
    // a lost context: the image is what stays
    const lost = (s) => {
      if (scene !== s) return;
      scene = null;
      ready = false;
      host.classList.remove("is-ready");
      s.dispose();
    };
    // a prepared scene, from the home page or a warm-up
    const adopt = (s) => {
      if (cancelled) {
        keepScene(s, quality);
        return;
      }
      s.adopt(host, { view, onContextLost: () => lost(s) });
      shown(s);
    };
    // none to take: built here, once the page has opened (never behind the
    // entry loader or a page transition, which it would hold up), a piece per
    // idle moment, so the form stays responsive meanwhile
    const pause = () =>
      new Promise((resolve) => {
        if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(resolve, { timeout: 1000 });
        else setTimeout(resolve, 30);
      });
    const build = () =>
      import("@/hero-scene/BloomingScene")
        .then(({ BloomingScene }) => {
          if (cancelled) return undefined;
          const s = new BloomingScene(host, quality, {
            pointerParallax: wantsPointerParallax(),
            onContextLost: () => lost(s),
            deferBuild: true,
          });
          scene = s;
          return s
            .buildInSteps(pause, 8)
            .then(() => {
              if (cancelled || scene !== s) return undefined;
              s.setView(view);
              return s.prepare();
            })
            .then(() => {
              if (cancelled || scene !== s || !s.prepared) return;
              shown(s);
            });
        })
        .catch(() => {
          if (scene && !ready) scene.dispose();
          scene = null;
          if (!cancelled) fallBack();
        });

    const kept = takeKeptScene(quality);
    const warming = kept ? null : claimWarmingScene(quality);
    if (kept) adopt(kept);
    else if (warming) warming.then((s) => (s ? adopt(s) : !cancelled && build()));
    else {
      stops.push(
        onPreloaderDone(() => {
          stops.push(
            whenNoTransition(() => {
              const timer = setTimeout(() => !cancelled && build(), 0);
              stops.push(() => clearTimeout(timer));
            }),
          );
        }),
      );
    }

    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    visibility.observe(host);
    const resize = new ResizeObserver(() => {
      // (a turned phone, a resized window: the layout may have changed)
      const next = pickView();
      if (next !== view) {
        view = next;
        if (scene) scene.setView(view);
      }
      scene?.resize();
    });
    resize.observe(host);
    document.addEventListener("visibilitychange", sync);

    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
      visibility.disconnect();
      resize.disconnect();
      document.removeEventListener("visibilitychange", sync);
      delete window.__contactView;
      delete window.__contactStats;
      // a prepared scene is kept for the next page that shows it (the home page)
      if (scene && ready) keepScene(scene, quality);
      else scene?.dispose();
      scene = null;
      host.classList.remove("is-ready");
      release();
    };
  }, []);

  return <div className="contact-scene" ref={hostRef} aria-hidden="true" />;
}
