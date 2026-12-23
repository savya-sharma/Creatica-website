"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
<<<<<<< HEAD
import { onLenisReady } from "@/lib/lenis";
import EnquiryButton from "./enquiry/EnquiryButton";
=======
import { SERVICES } from "@/data/services";
import { ENQUIRY_ID, enquireAbout } from "@/lib/enquiryPick";
import { pacedReveal } from "@/lib/revealPacing";
import RollingText from "./RollingText";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";
>>>>>>> e8b5194 (new-version)

gsap.registerPlugin(ScrollTrigger, SplitText);

<<<<<<< HEAD
// `tier` sets each entry's weight in the index: "featured" (Web Development,
// the studio's strongest capability) leads, "primary" carries the main group,
// "secondary" sits as a compact pair beneath them
const SERVICES = [
  {
    title: "Digital Marketing",
    tier: "primary",
    statement:
      "Strategic campaigns designed to build awareness, reach the right audience, and drive growth.",
    capabilities: [
      "Meta, Google & Snapchat Ads",
      "Brand Awareness Campaigns",
      "Campaign Insights & Performance Analytics",
      "Ad Campaign Setup & Management",
      "Retargeting Campaigns",
      "Static Creative Design",
    ],
    delivery: "15–20 Days",
  },
  {
    title: "Web Development",
    tier: "featured",
    statement: "Creative digital experiences built from concept to launch.",
    capabilities: [
      "Creative Direction & Visual Concept",
      "UX/UI Design",
      "Custom Website Development",
      "Responsive Design",
      "Interactive Animations & Micro-interactions",
      "Product / Service Presentation",
      "Social Media & Third-party Integration",
      "Testing, Optimization & Deployment",
    ],
    delivery: "3–4 Weeks",
  },
  {
    title: "Video Creation",
    tier: "primary",
    statement:
      "Visual storytelling created to communicate your brand with impact.",
    capabilities: [
      "Creative Concept & Direction",
      "Storyboard & Visual Planning",
      "Product-focused Videos",
      "Social Media Content",
      "Motion Graphics & Transitions",
      "Video Editing",
    ],
    delivery: "15–20 Days",
  },
  {
    title: "Logo Design",
    tier: "secondary",
    statement: "Distinctive identities designed around your brand's character.",
    capabilities: [
      "Brand & Business Research",
      "2–4 Initial Logo Concepts",
      "Creative Direction",
      "Logo Refinement",
      "Brand Identity Creation",
      "High-resolution Final Files",
    ],
    delivery: "2–4 Days",
  },
  {
    title: "Label Design",
    tier: "secondary",
    statement: "Packaging visuals designed to make your product stand out.",
    capabilities: [
      "Product & Market Research",
      "Creative Label Direction",
      "2 Premium Design Concepts",
      "Typography & Visual Hierarchy",
      "Product Mockup Presentation",
      "Design Refinement",
      "Print-ready Files",
    ],
    delivery: "3–5 Days",
  },
];

const MARQUEE_TEXT = "Start your story";

// tuning for the scroll-driven push: a normal scroll produces a gentle
// nudge, a fast flick produces a stronger one, but velocity is always
// clamped so an aggressive wheel/trackpad burst can't send the strip flying
const VELOCITY_SCALE = 14; // lenis's per-frame scroll delta -> track px/sec
const MAX_VELOCITY = 900; // px/sec clamp fed into InertiaPlugin
const INERTIA_RESISTANCE = 300; // higher = decelerates and settles sooner

const REVEAL_START = "top 80%";
=======
>>>>>>> e8b5194 (new-version)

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

    const ctx = gsap.context(() => {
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

    return () => ctx.revert();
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
<<<<<<< HEAD

                <dl className="service-delivery" data-fade>
                  <dt className="service-label no-select">Delivery</dt>
                  <dd>{service.delivery}</dd>
                </dl>

                <EnquiryButton
                  className="service-enquire no-select"
                  service={service.title}
                  aria-label={`Discuss this service: ${service.title}`}
                  data-fade
                >
                  Discuss this service
                </EnquiryButton>
=======
>>>>>>> e8b5194 (new-version)
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
