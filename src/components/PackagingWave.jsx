"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { workSlides } from "@/carousel/workData";
import { lenisStore } from "@/lib/lenis";
import { pacedReveal } from "@/lib/revealPacing";
import { projectSrcSet } from "@/lib/projectImages";
import RollingText from "./RollingText";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";
import "./packaging-wave.css";

gsap.registerPlugin(ScrollTrigger);

// The packaging projects from the Work page (carousel/workData.js: same images,
// titles and crops), hung on one long wave. The stage is held (position: sticky)
// while the scroll draws the row across it, and each piece rides the wave at the
// place it has reached on the screen, so the swell runs through the whole row.
// Only transforms move, once a frame. Without JS or with reduced motion it is a
// plain staggered arrangement (packaging-wave.css).
//
//   shape   width / height of the image file
//   height  of the piece, % of the screen's height
//   swing   how far it rides up and down, % of the screen's height
//   phase   how far it is ahead of (or behind) the wave, radians
//   sway    how far it gives sideways, px
const PIECES = [
  { title: "Premium Jasmine Agarbatti", shape: 1, height: 54, swing: 6.5, phase: 0, sway: 12 },
  { title: "Freezo Fresh Belgium Chocolate", shape: 1, height: 44, swing: 9, phase: 0.35, sway: 20 },
  { title: "Celestia Eucalyptus & Rosemary", shape: 1190 / 1800, height: 60, swing: 5, phase: -0.25, sway: 10 },
  { title: "Just Sipp Chai 20", shape: 1, height: 46, swing: 8.5, phase: 0.5, sway: 18 },
  { title: "Magic Hustle Mango Duet", shape: 1, height: 54, swing: 6, phase: -0.1, sway: 14 },
  { title: "Just Sipp Kadak Tea", shape: 1, height: 48, swing: 8, phase: 0.4, sway: 20 },
].flatMap((piece) => {
  const project = workSlides.find((slide) => slide.title === piece.title);
  return project ? [{ ...project, ...piece }] : [];
});

const WAVE = {
  LENGTH: 1.35, // one swell, in screen widths
  FLOW: 0.75, // how many swells pass through while the section is crossed
  SMOOTH: 0.6, // s the row takes to catch up with the scroll
  PACE: 0.85, // px of scroll for each px the row travels
};

const TURN = Math.PI * 2;

// `crop` (workData.js): the artwork without the backdrop it was shot on
function cropStyle({ crop, shape }) {
  if (!crop) return { box: shape };
  return {
    box: (shape * crop.w) / crop.h,
    image: {
      width: `${100 / crop.w}%`,
      height: `${100 / crop.h}%`,
      left: `${(-crop.x / crop.w) * 100}%`,
      top: `${(-crop.y / crop.h) * 100}%`,
    },
  };
}

export default function PackagingWave() {
  const sectionRef = useRef(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    const stage = section.querySelector(".packaging-stage");
    const track = section.querySelector(".packaging-track");
    const cards = [...section.querySelectorAll(".packaging-piece")];
    const link = section.querySelector(".packaging-outro a");
    section.dataset.wave = "";

    let view = { w: 1, h: 1, held: 1, travel: 0, pin: 1, total: 1 };
    let centres = [];
    const state = { scrolled: 0 }; // px since the section's top met the screen's foot
    const setTrack = gsap.quickSetter(track, "x", "px");
    const setters = cards.map((card) => [gsap.quickSetter(card, "x", "px"), gsap.quickSetter(card, "y", "px")]);

    const place = () => {
      const { w, h, held, travel, pin, total } = view;
      const x = -travel * gsap.utils.clamp(0, 1, (state.scrolled - pin) / held);
      const flow = (state.scrolled / total) * WAVE.FLOW * TURN;
      setTrack(x);
      setters.forEach(([setX, setY], i) => {
        const { swing, phase, sway } = PIECES[i];
        const at = ((centres[i] + x) / (w * WAVE.LENGTH)) * TURN + flow + phase;
        setY(Math.sin(at) * swing * 0.01 * h);
        setX(Math.cos(at) * sway);
      });
    };

    const measure = () => {
      const w = window.innerWidth;
      const h = stage.offsetHeight;
      const travel = Math.max(0, track.offsetWidth - w);
      const held = Math.max(1, Math.round(travel * WAVE.PACE));
      // the stage is a screen high, or on small screens as high as the row
      // (packaging-wave.css), held where its sticky top puts it: the row moves
      // from when it gets there (pin, px scrolled since the section's top met
      // the screen's foot) for `held` px
      section.style.setProperty("--packaging-stage", `${h}px`);
      const vh = window.innerHeight;
      const pin = vh - (parseFloat(getComputedStyle(stage).top) || 0);
      view = { w, h, held, travel, pin, total: held + h + vh };
      centres = cards.map((card) => card.offsetLeft + card.offsetWidth / 2);
      section.style.setProperty("--packaging-held", `${held}px`);
    };
    measure();
    place();

    const ctx = gsap.context(() => {
      gsap.to(state, {
        scrolled: () => view.total,
        ease: "none",
        onUpdate: place,
        scrollTrigger: {
          trigger: section,
          start: "top bottom",
          end: "bottom top",
          scrub: WAVE.SMOOTH,
          invalidateOnRefresh: true,
          onRefresh: place,
          onToggle: ({ isActive }) => section.toggleAttribute("data-live", isActive),
        },
      });

      const start = "top 62%";
      const reveal = () => pacedReveal({ trigger: section, start });
      gsap.from(section.querySelectorAll(".packaging-line > span"), {
        yPercent: 112,
        duration: 1.15,
        ease: "power3.out",
        stagger: 0.1,
        scrollTrigger: reveal(),
      });
      gsap.from(section.querySelectorAll("[data-fade]"), {
        opacity: 0,
        y: 14,
        duration: 0.9,
        delay: 0.35,
        ease: "power3.out",
        stagger: 0.12,
        scrollTrigger: reveal(),
      });
    }, section);
    ScrollTrigger.addEventListener("refreshInit", measure);

    // the link waits at the row's end: reached with the keyboard, the row goes there
    const toEnd = () => {
      if (!link.matches(":focus-visible")) return;
      const y = section.getBoundingClientRect().top + window.scrollY + view.held;
      const lenis = lenisStore.instance;
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    };
    link.addEventListener("focus", toEnd);

    return () => {
      link.removeEventListener("focus", toEnd);
      ScrollTrigger.removeEventListener("refreshInit", measure);
      ctx.revert();
      gsap.set([track, ...cards], { clearProps: "transform" });
      delete section.dataset.wave;
      section.removeAttribute("data-live");
      section.style.removeProperty("--packaging-held");
      section.style.removeProperty("--packaging-stage");
    };
  }, []);

  return (
    <section className="packaging" ref={sectionRef} aria-labelledby="packaging-title">
      <div className="packaging-stage">
        <div className="packaging-track">
          <header className="packaging-intro">
            <p className="section-mark packaging-label no-select" data-fade>
              Selected packaging
            </p>
            <h2 className="packaging-title no-select" id="packaging-title">
              <span className="packaging-line">
                <span>Go on, judge</span>
              </span>{" "}
              <span className="packaging-line">
                <span>
                  it <em>by its</em>
                </span>
              </span>{" "}
              <span className="packaging-line">
                <span>
                  <em>cover.</em>
                </span>
              </span>
            </h2>
            <p className="packaging-text" data-fade>
              Tea, ice cream, incense and soap: six packs we designed to win the second before anyone reads the label.
            </p>
          </header>

          <ol className="packaging-list">
            {PIECES.map((piece, i) => {
              const { box, image } = cropStyle(piece);
              // the picture's width on screen (packaging-wave.css: the piece's height
              // times its shape, widened by the crop), so srcset picks the copy it needs
              const sizes = `calc(min(${piece.height}vh, ${(76 / box).toFixed(2)}vw, 40rem) * ${(box / (piece.crop?.w ?? 1)).toFixed(4)})`;
              return (
                <li
                  className="packaging-piece"
                  key={piece.title}
                  style={{ "--piece-h": piece.height, "--piece-shape": box.toFixed(4) }}
                >
                  <figure>
                    <div className="packaging-frame">
                      <img
                        src={piece.src}
                        srcSet={projectSrcSet(piece.src) || undefined}
                        sizes={sizes}
                        alt={`${piece.title}: ${piece.deliverables.join(", ").toLowerCase()}`}
                        style={image}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                      />
                    </div>
                    <figcaption>
                      <span className="packaging-number" aria-hidden="true">
                        ({String(i + 1).padStart(3, "0")})
                      </span>
                      <span>{piece.title}</span>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ol>

          <div className="packaging-outro">
            <p>
              Yours could be <em>next.</em>
            </p>
            <Link className="btn-glass no-select" href="/work">
              <RollingText>See all work</RollingText>
              <CornerDownRightIcon className="btn-arrow" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
