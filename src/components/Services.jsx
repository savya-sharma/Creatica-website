"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { SERVICES } from "@/data/services";
import { ENQUIRY_ID, enquireAbout } from "@/lib/enquiryPick";
import { pacedReveal } from "@/lib/revealPacing";
import { whenIdle } from "@/lib/whenIdle";
import RollingText from "./RollingText";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";

gsap.registerPlugin(ScrollTrigger, SplitText);


// What the studio does: the first thing after the intro, uncovered in place as
// its flash clears. A short statement at the top left, the services
// as a quiet numbered list low on the right, coming up out of the page as it
// scrolls; each opens to its own details, and a way on to the enquiry below.
export default function Services() {
  const sectionRef = useRef(null);
  const [open, setOpen] = useState(-1);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    // set up in the page's first idle moment, not while it loads: the
    // section waits behind the hero's journey (and the entry loader) by then
    let ctx = null;
    const cancel = whenIdle(() => {
      ctx = gsap.context(() => {
        const intro = section.querySelector(".services-intro");
        const start = "top 85%";

        // the statement rises line by line out of its own masks; the label and
        // the button follow (both wait for the flash: revealPacing.js)
        let hasPlayed = false; // a later re-split must not hide it again
        const split = SplitText.create(section.querySelector(".services-statement"), {
          type: "lines",
          mask: "lines",
          autoSplit: true,
          onSplit(self) {
            if (hasPlayed) return undefined;
            return gsap.from(self.lines, {
              yPercent: 110,
              duration: 1.1,
              ease: "power3.out",
              stagger: 0.09,
              scrollTrigger: pacedReveal({
                trigger: intro,
                start,
                onEnter: () => {
                  hasPlayed = true;
                },
              }),
            });
          },
        });
        gsap.from(section.querySelectorAll("[data-fade]"), {
          opacity: 0.004, // (painted along with the section, not when it appears)
          y: 14,
          duration: 0.9,
          delay: 0.35,
          ease: "power3.out",
          stagger: 0.15,
          scrollTrigger: pacedReveal({ trigger: intro, start }),
        });

        // each service gathers strength as it rises from the foot of the screen
        section.querySelectorAll(".service").forEach((row) => {
          gsap.fromTo(
            row,
            { opacity: 0.06 },
            { opacity: 1, ease: "none", scrollTrigger: { trigger: row, start: "top 102%", end: "top 70%", scrub: true } },
          );
        });

        return () => split.revert();
      }, section);
    });

    return () => {
      cancel();
      ctx?.revert();
    };
  }, []);

  return (
    <div className="services" ref={sectionRef}>
      <header className="services-intro">
        <p className="section-mark services-label no-select" data-fade>
          Services
        </p>
        <h2 className="services-statement">
          <CornerDownRightIcon className="services-statement-arrow" />
          Strategy, design and technology, crafted to help brands grow.
        </h2>
        <div data-fade>
          <Link className="services-about btn-glass no-select" href="/about">
            <RollingText>More about us</RollingText>
            <CornerDownRightIcon className="btn-arrow" />
          </Link>
        </div>
      </header>

      <ol className="services-list">
        {SERVICES.map((service, index) => {
          const isOpen = open === index;
          const id = `service-${index + 1}`;
          return (
            <li className="service" key={service.title} data-open={isOpen || undefined}>
              <h3 className="service-heading">
                <button
                  type="button"
                  className="service-toggle"
                  id={id}
                  aria-expanded={isOpen}
                  aria-controls={`${id}-details`}
                  onClick={() => setOpen(isOpen ? -1 : index)}
                >
                  <span className="service-number" aria-hidden="true">
                    ({String(index + 1).padStart(3, "0")})
                  </span>
                  <span className="service-title">{service.title}</span>
                </button>
              </h3>

              <div className="service-details" id={`${id}-details`} role="region" aria-labelledby={id} inert={!isOpen}>
                <div className="service-details-inner">
                  <p className="service-statement">{service.statement}</p>
                  <ul className="service-capabilities">
                    {service.capabilities.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  <div className="service-foot">
                    <p className="service-delivery">
                      <span>Delivery</span> {service.delivery}
                    </p>
                    <a
                      className="service-enquire btn-glass no-select"
                      href={`#${ENQUIRY_ID}`}
                      aria-label={`Start a project: ${service.title}`}
                      onClick={(event) => {
                        if (enquireAbout(service.title)) event.preventDefault();
                      }}
                    >
                      <span>Start a project</span>
                      <CornerDownRightIcon />
                    </a>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <ServiceSpark sectionRef={sectionRef} />
    </div>
  );
}


// A click spark, now beside one service's number, now another's, at random:
// the list answers to a click. Only while the list is on screen; not at all
// with reduced motion.
const SPARK = {
  rays: 8,
  every: [1.4, 2.6], // s between sparks (random within)
  duration: 0.6, // s, one spark
  inner: 4, // px from its centre, where the rays start ...
  reach: 15, // ... and how far out they fly
  length: 7, // px, a ray at its longest
};

function ServiceSpark({ sectionRef }) {
  const sparkRef = useRef(null);

  useEffect(() => {
    const section = sectionRef.current;
    const spark = sparkRef.current;
    const list = section?.querySelector(".services-list");
    if (!section || !spark || !list) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;

    const rays = [...spark.querySelectorAll("line")];
    const angles = rays.map((_, i) => (i / rays.length) * Math.PI * 2 - Math.PI / 2);
    let last = -1;
    let next = null;
    let burst = null;

    // the rays at t (0..1): flying out from the centre, longest midway
    const draw = (t) => {
      const head = SPARK.inner + SPARK.reach * t;
      const length = SPARK.length * Math.sin(Math.PI * Math.min(1, t * 1.15));
      rays.forEach((ray, i) => {
        const c = Math.cos(angles[i]);
        const s = Math.sin(angles[i]);
        const tail = Math.max(SPARK.inner, head - length);
        ray.setAttribute("x1", (c * tail).toFixed(2));
        ray.setAttribute("y1", (s * tail).toFixed(2));
        ray.setAttribute("x2", (c * head).toFixed(2));
        ray.setAttribute("y2", (s * head).toFixed(2));
      });
    };

    const fire = () => {
      next = null;
      const numbers = [...list.querySelectorAll(".service-number")];
      if (!numbers.length) return;
      let index = Math.floor(Math.random() * numbers.length);
      if (index === last && numbers.length > 1) index = (index + 1 + Math.floor(Math.random() * (numbers.length - 1))) % numbers.length;
      last = index;
      // just after the number, level with its middle
      const n = numbers[index].getBoundingClientRect();
      const box = section.getBoundingClientRect();
      gsap.set(spark, { x: n.right - box.left + 14, y: n.top - box.top + n.height / 2, rotation: gsap.utils.random(-20, 20) });
      const state = { t: 0 };
      draw(0);
      burst = gsap
        .timeline({ onComplete: schedule })
        .set(spark, { autoAlpha: 1 })
        .to(state, { t: 1, duration: SPARK.duration, ease: "power2.out", onUpdate: () => draw(state.t) }, 0)
        .to(spark, { autoAlpha: 0, duration: SPARK.duration * 0.4, ease: "power1.in" }, SPARK.duration * 0.6);
    };
    const schedule = () => {
      burst = null;
      next = gsap.delayedCall(gsap.utils.random(SPARK.every[0], SPARK.every[1]), fire);
    };
    const stop = () => {
      next?.kill();
      burst?.kill();
      next = burst = null;
      gsap.set(spark, { autoAlpha: 0 });
    };

    const visibility = ScrollTrigger.create({
      trigger: list,
      start: "top 90%",
      end: "bottom 10%",
      onToggle: (self) => {
        if (self.isActive) {
          if (!next && !burst) next = gsap.delayedCall(0.6, fire);
        } else {
          stop();
        }
      },
    });

    return () => {
      stop();
      visibility.kill();
    };
  }, [sectionRef]);

  return (
    <svg className="service-spark" ref={sparkRef} viewBox="-20 -20 40 40" aria-hidden="true" focusable="false">
      {Array.from({ length: SPARK.rays }, (_, i) => (
        <line key={i} />
      ))}
    </svg>
  );
}
