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
// its flash clears (Hero.jsx). A large statement at the top left, the services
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
        <p className="services-label no-select" data-fade>
          Services
        </p>
        <h2 className="services-statement">
          <CornerDownRightIcon className="services-statement-arrow" />
          Where strategy, design and technology meet. We offer an integrated spectrum of creative and digital
          solutions designed to build, elevate, and transform brands.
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
    </div>
  );
}
