"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import RollingText from "./RollingText";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { pacedReveal } from "@/lib/revealPacing";
import { whenIdle } from "@/lib/whenIdle";
import { SplitText } from "gsap/SplitText";
import FooterInfoGrid from "./FooterInfoGrid";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";
import { FooterFluid } from "@/components/SiteFluid";
import FestivalSlot from "@/festivals/FestivalSlot";

gsap.registerPlugin(ScrollTrigger, SplitText);

export default function Footer() {
  const footerRef = useRef(null);
  const pathname = usePathname();
  // the Contact page builds this same closing block into its own
  // scrollable column (it has its own independent scroll container, not
  // the page scroll), so the site-wide footer would just be dead,
  // unreachable content sitting below it
  const hideOnContactPage = pathname?.startsWith("/contact");
  // /work is a single full-viewport WebGL section (the ring carousel) with
  // nothing to scroll to - a footer sitting below it would both never be
  // reachable and give the page just enough extra height to let vertical
  // scroll/wheel input leak past the carousel onto the page instead of
  // driving its rotation
  const hideOnWorkPage = pathname?.startsWith("/work");

  // same masked bottom-to-top line reveal used elsewhere on the site,
  // triggered once when the footer itself scrolls into view. The footer
  // lives in the root layout and outlives every page, so this is rebuilt
  // per route: the footer element is recreated after /work or /contact
  // (which render none), and each page puts it at a different scroll
  // position - a reveal set up once for the first page could point at a
  // removed element or wait at an offset the new page never reaches,
  // leaving the footer's text hidden.
  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const elements = Array.from(
      footer.querySelectorAll(
        ".site-footer-heading, .site-footer-blurb, .site-footer-col h3, .site-footer-col p:not(.site-footer-email), .site-footer-col li a"
      )
    );
    if (!elements.length) return;

    // guards against the reveal re-hiding/replaying text that has already
    // been shown once, if autoSplit re-splits later (resize, a web font
    // finishing its load, etc.)
    let hasPlayed = false;

    // set up in the page's first idle moment, not while it loads, when the
    // footer is far below the fold; at once when it is near (a short page,
    // or one restored scrolled down), so its text is never seen unhidden
    let split = null;
    const setup = () => {
      split = SplitText.create(elements, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit(self) {
          if (prefersReducedMotion || hasPlayed) {
            gsap.set(self.lines, { yPercent: 0 });
            return;
          }

          gsap.set(self.lines, { yPercent: 110 });

          return gsap.to(self.lines, {
            yPercent: 0,
            duration: 1,
            ease: "power3.out",
            stagger: 0.05,
            scrollTrigger: pacedReveal({
              trigger: footer,
              start: "top 75%",
              onEnter: () => {
                hasPlayed = true;
              },
            }),
          });
        },
      });
    };
    const near = footer.getBoundingClientRect().top < window.innerHeight * 2;
    const cancel = near ? (setup(), () => {}) : whenIdle(setup);

    return () => {
      cancel();
      split?.revert();
    };
  }, [pathname]);

  if (hideOnContactPage || hideOnWorkPage) return null;

  return (
    <footer className="site-footer" ref={footerRef}>
      <FooterFluid />
      <FestivalSlot area="footer" />
      <div className="site-footer-cta">
        <div className="site-footer-cta-main">
          <h2 className="site-footer-heading no-select">
            <em>Let&apos;s</em> Build
            <br />
            <span className="site-footer-arrow">
              <CornerDownRightIcon />
            </span>{" "}
            Something
            <br />
            Meaningful
          </h2>

          <Link className="btn-glass no-select" href="/contact">
            <RollingText>Start Project</RollingText>
            <CornerDownRightIcon className="btn-arrow" />
          </Link>
        </div>

        <div className="site-footer-info">
          <p className="site-footer-blurb">
            Have an idea, a product, or a vision? We&apos;d
            <br />
            love to help you bring it to life
          </p>

          <FooterInfoGrid />
        </div>
      </div>

      <div className="site-footer-bottom">
        <span>&copy; 2025-{new Date().getFullYear()}. All rights reserved</span>
        <div className="site-footer-bottom-links no-select">
          <Link href="/policy">
            <RollingText>Terms of Services</RollingText>
          </Link>
          <Link href="/policy?tab=privacy">
            <RollingText>Privacy Policy</RollingText>
          </Link>
        </div>
      </div>
    </footer>
  );
}
