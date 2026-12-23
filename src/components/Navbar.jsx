"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import gsap from "gsap";
import { FaInstagram, FaLinkedinIn } from "react-icons/fa6";
import { CustomEase } from "gsap/CustomEase";
import { scrambleHoverProps } from "@/lib/scrambleHover";
import { onLenisReady } from "@/lib/lenis";
import CornerDownRightIcon from "./icons/CornerDownRightIcon";
import "./nav-menu.css";
import { WORK_PAGE_DARK_QUERY } from "@/data/workView";

gsap.registerPlugin(CustomEase);

// whether /work wants the light navbar right now (data/workView.js)
const workDarkQuery = () => (WORK_PAGE_DARK_QUERY && typeof window !== "undefined" ? window.matchMedia(WORK_PAGE_DARK_QUERY) : null);
const subscribeWorkDark = (onChange) => {
  const query = workDarkQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
};
const getWorkDark = () => !!workDarkQuery()?.matches;
const getWorkDarkOnServer = () => WORK_PAGE_DARK_QUERY === "all";

// where the crown sits inside the navbar logo, as fractions of the rendered
// logo image (measured by overlaying CROWN.svg on the logo; the crown is
// merged into the letter paths there so it can't be targeted directly).
// LOGO-NAV.svg is LOGO.svg without the tagline row - same width, cropped
// from 1701 to 1280 units tall - so the crown's height fraction scales up.
const CROWN_RECT = { left: 0.3647, top: 0, width: 0.1813, height: 0.324 * (1701 / 1280) };
const BURST_COUNT = 11;
const MAX_LIVE_PARTICLES = 24;

const CARD_RADIUS = 28; // px, of the open menu

const SOCIAL_LINKS = [
  {
    href: "https://www.instagram.com/creaticacrown/",
    label: "Creatica Crown on Instagram",
    name: "Instagram",
    Icon: FaInstagram,
  },
  {
    href: "https://www.linkedin.com/company/creaticacrown/posts/?feedView=all",
    label: "Creatica Crown on LinkedIn",
    name: "LinkedIn",
    Icon: FaLinkedinIn,
  },
];

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// created on first use and reused - not re-parsed on every logo click
let crownBrushEase = null;
function getCrownBrushEase() {
  crownBrushEase ??= CustomEase.create("crownBrush", "M0,0 C0.1,0.6 0.25,1 1,1");
  return crownBrushEase;
}

const MENU_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/work", label: "Work" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Contact" },
];

// the link for the page being shown: "/" only on the home page itself,
// the others on their own route and anything under it
function isCurrentLink(href, pathname) {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export default function Navbar() {
  const pathname = usePathname();
  const navRef = useRef(null);
  // /about is dark; /work over the ring carousel's black backdrop, or the
  // tunnel's dark green ceiling on a portrait screen (data/workView.js)
  const workDark = useSyncExternalStore(subscribeWorkDark, getWorkDark, getWorkDarkOnServer);
  const darkPage = pathname?.startsWith("/about") || (workDark && pathname?.startsWith("/work"));

  const menuRef = useRef(null);
  const glassRef = useRef(null);
  const panelRef = useRef(null);
  const menuTimeline = useRef(null);
  const menuOpenRef = useRef(false);
  const closeMenuRef = useRef(null);
  const triggerRef = useRef(null);

  // The bar stays where it is while the page scrolls under it. Three things
  // follow the scrolling: an open menu closes when it goes down, the page is
  // softened behind the bar (never over the 3D journey, which has nothing to
  // collide with), and over the dark footer the bar takes its light colours.
  const [overPage, setOverPage] = useState(false);
  useEffect(() => {
    let unsubscribeScroll = () => {};
    const cleanupLenisReady = onLenisReady((lenis) => {
      unsubscribeScroll = lenis.on("scroll", () => {
        if (lenis.direction === 1) closeMenuRef.current?.();
        // (on Home the page begins with what follows the journey: Hero.jsx)
        const after = document.querySelector(".hero-interlude");
        setOverPage(after ? after.getBoundingClientRect().top < 40 : lenis.scroll > 24);
      });
    });
    return () => {
      cleanupLenisReady();
      unsubscribeScroll();
    };
  }, []);

  const [overFooter, setOverFooter] = useState(false);
  const isDark = darkPage || overFooter;
  useEffect(() => {
    const footer = document.querySelector(".site-footer");
    if (!footer) return undefined;
    let observer = null;
    const observe = () => {
      observer?.disconnect();
      // a line across the window at the middle of the logo
      const box = navRef.current.querySelector(".nav-logo").getBoundingClientRect();
      const y = Math.round(box.top + box.height / 2);
      observer = new IntersectionObserver(([entry]) => setOverFooter(entry.isIntersecting), {
        rootMargin: `-${y}px 0px -${Math.max(0, window.innerHeight - y - 1)}px 0px`,
      });
      observer.observe(footer);
    };
    observe();
    window.addEventListener("resize", observe);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", observe);
      setOverFooter(false);
    };
  }, [pathname]);

  // what the user last asked for (drives aria-expanded / inert straight
  // away), independent of where the open/close animation currently is
  const [menuOpen, setMenuOpen] = useState(false);

  // open: the trigger's capsule grows LEFT to the full menu width, then opens
  // into a rounded card (its size animates, it is never scaled), then the links
  // and social buttons reveal. Close plays the same timeline backwards, so content
  // retracts first, the panel lifts, and the bar pulls back to the trigger.
  // Either can be interrupted by the other at any point: a click never gets
  // swallowed because an animation happens to be running - the timeline
  // just turns around from wherever it is.
  function openMenu() {
    const menu = menuRef.current;
    const glass = glassRef.current;
    const panel = panelRef.current;
    if (!menu || !glass || !panel || menuOpenRef.current) return;

    menuOpenRef.current = true;
    setMenuOpen(true);

    const running = menuTimeline.current;
    if (running && running.progress() > 0) {
      // caught mid-close: carry on opening from here
      running.timeScale(1).play();
      return;
    }

    running?.kill();
    const items = panel.querySelectorAll(".nav-menu-reveal");
    const socials = panel.querySelectorAll(".nav-menu-social");

    // the trigger and the card are ONE glass surface, which starts as the
    // trigger's capsule, widens to the full menu width, then opens up. The moving light lives inside
    // it at full-menu size, so the glass simply uncovers more of it.
    gsap.set(glass, { clearProps: "width,height,top,borderRadius" });
    const bar = { width: glass.offsetWidth, height: glass.offsetHeight, top: glass.offsetTop };
    const fullWidth = menu.offsetWidth;
    const fullHeight = menu.offsetHeight + panel.offsetHeight + 2;
    menu.style.setProperty("--menu-full-h", fullHeight + "px");

    gsap.set(panel, { visibility: "visible" });
    gsap.set(glass, { ...bar, borderRadius: bar.height / 2 });
    gsap.set(items, { yPercent: 110 });
    gsap.set(socials, { opacity: 0, y: 10 });

    const tl = gsap.timeline({
      onReverseComplete: () => {
        gsap.set(panel, { visibility: "hidden" });
        gsap.set(glass, { clearProps: "width,height,top,borderRadius" });
      },
    });
    tl.to(glass, { width: fullWidth, duration: 0.5, ease: "power3.inOut" })
      .to(glass, { height: fullHeight, top: 0, borderRadius: CARD_RADIUS, duration: 0.65, ease: "power4.out" }, ">-0.04")
      .to(items, { yPercent: 0, duration: 0.5, stagger: 0.06, ease: "power3.out" }, "-=0.4")
      .to(socials, { opacity: 1, y: 0, duration: 0.5, stagger: 0.08, ease: "power3.out" }, "<0.2");
    // reduced motion: same states, reached near-instantly
    if (prefersReducedMotion()) tl.timeScale(12);
    menuTimeline.current = tl;
  }

  function closeMenu() {
    const tl = menuTimeline.current;
    if (!tl || !menuOpenRef.current) return;
    menuOpenRef.current = false;
    setMenuOpen(false);
    tl.timeScale(prefersReducedMotion() ? 12 : 1.35).reverse();
  }
  // the latest closeMenu, for the listeners/effects below that outlive a
  // render (declared before them, so it's assigned before they run)
  useEffect(() => {
    closeMenuRef.current = closeMenu;
  });

  function toggleMenu() {
    if (menuOpenRef.current) closeMenu();
    else openMenu();
  }

  // any route change (a menu link, the logo, browser back) leaves the menu
  // closed on the new page
  useEffect(() => {
    closeMenuRef.current?.();
  }, [pathname]);

  useEffect(() => {
    function onKey(event) {
      if (event.key !== "Escape" || !menuOpenRef.current) return;
      const focusWasInside = menuRef.current?.contains(document.activeElement);
      closeMenuRef.current?.();
      // the links are about to go inert - hand focus back to the control
      // that opened them instead of dropping it on <body>
      if (focusWasInside) triggerRef.current?.focus();
    }
    function onPointerDown(event) {
      if (menuOpenRef.current && !menuRef.current?.contains(event.target)) {
        closeMenuRef.current?.();
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      menuTimeline.current?.kill();
    };
  }, []);

  const liveParticles = useRef(0);
  const layerRef = useRef(null);
  const burstTimelines = useRef(new Set());

  // clean up any in-flight particles if the navbar unmounts
  useEffect(() => {
    const timelines = burstTimelines.current;
    return () => {
      timelines.forEach((tl) => tl.kill());
      timelines.clear();
      layerRef.current?.remove();
      layerRef.current = null;
      liveParticles.current = 0;
    };
  }, []);

  // clicking the logo bursts small copies of the crown out of its real
  // position; the click is left to bubble so Link navigation is untouched
  function handleLogoClick(event) {
    if (prefersReducedMotion()) return;
    if (liveParticles.current + BURST_COUNT > MAX_LIVE_PARTICLES) return;

    const logo = event.currentTarget.querySelector("img");
    if (!logo) return;
    const box = logo.getBoundingClientRect();
    if (!box.width) return;

    if (!layerRef.current) {
      const layer = document.createElement("div");
      layer.setAttribute("aria-hidden", "true");
      layer.className = "crown-burst-layer";
      document.body.appendChild(layer);
      layerRef.current = layer;
    }
    const layer = layerRef.current;

    const crownW = box.width * CROWN_RECT.width;
    const crownH = box.height * CROWN_RECT.height;
    const originX = box.left + box.width * CROWN_RECT.left + crownW / 2;
    const originY = box.top + box.height * CROWN_RECT.top + crownH / 2;
    const spread = Math.max(crownW, 60);
    const brush = getCrownBrushEase();

    for (let i = 0; i < BURST_COUNT; i++) {
      const el = document.createElement("img");
      el.src = "/logo/CROWN.svg";
      el.alt = "";
      el.draggable = false;
      el.className = "crown-particle";
      gsap.set(el, {
        width: crownW,
        left: originX - crownW / 2,
        top: originY - crownH / 2,
        scale: gsap.utils.random(0.7, 1.3),
        rotation: gsap.utils.random(-25, 25),
        opacity: 0,
        filter: isDark ? "invert(1)" : "none",
      });
      layer.appendChild(el);
      liveParticles.current++;

      const side = i % 2 ? 1 : -1;
      const angle = gsap.utils.random(-35, 55) * (Math.PI / 180);
      const reach = gsap.utils.random(0.5, 1.5) * spread;
      const dx = side * Math.cos(angle) * reach;
      const dy = Math.sin(angle) * reach * 0.6;
      const fall = gsap.utils.random(70, 190);
      const spin = gsap.utils.random(-140, 140);

      const tl = gsap.timeline({
        delay: i * 0.012,
        onComplete: () => {
          burstTimelines.current.delete(tl);
          el.remove();
          liveParticles.current--;
        },
      });
      burstTimelines.current.add(tl);
      tl.to(el, { opacity: 1, duration: 0.08, ease: "none" }, 0)
        .to(
          el,
          { x: dx, y: dy, rotation: `+=${spin * 0.4}`, duration: 0.42, ease: brush },
          0
        )
        .to(
          el,
          {
            x: dx * 1.25,
            y: dy + fall,
            rotation: `+=${spin * 0.6}`,
            duration: gsap.utils.random(0.7, 1.05),
            ease: "power2.in",
          },
          0.42
        )
        .to(el, { opacity: 0, duration: 0.35, ease: "power1.in" }, ">-0.4");
    }
  }

  return (
    <nav className={isDark ? "nav-dark no-select" : "no-select"} data-over-page={overPage || undefined} ref={navRef}>
      <div className="nav-logo">
        <Link
          href="/"
          aria-label="Creatica Crown home"
          onClick={handleLogoClick}
        >
          <img src="/logo/LOGO-NAV.svg" alt="Creatica Crown" />
        </Link>
      </div>

      <p className="nav-tagline">Creative Marketing Agency</p>

      <div className="nav-menu" ref={menuRef}>
        {/* first in the DOM so Tab goes trigger -> links (the panel used to
            come first, so opening the menu from the keyboard and pressing
            Tab jumped straight past it). Paint order is unchanged: the
            trigger's own z-index keeps it above the glass either way. */}
        <button
          type="button"
          className="nav-menu-trigger"
          ref={triggerRef}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="nav-menu-panel"
          onClick={toggleMenu}
        >
          <span className="nav-menu-word" aria-hidden="true">
            <span>Menu</span>
            <span>Close</span>
          </span>
          <span className="nav-menu-lines" aria-hidden="true">
            <i />
            <i />
          </span>
        </button>
        <div className="nav-menu-glass" ref={glassRef}>
          <div className="nav-menu-light" aria-hidden="true">
            <i className="nav-menu-blob nav-menu-blob-a" />
            <i className="nav-menu-blob nav-menu-blob-b" />
            <i className="nav-menu-blob nav-menu-blob-c" />
            <i className="nav-menu-blob nav-menu-blob-swirl" />
            <i className="nav-menu-edge" />
          </div>
          <div
            className="nav-menu-panel"
            id="nav-menu-panel"
            ref={panelRef}
            inert={!menuOpen}
          >
            <div className="nav-menu-inner">
              <ul className="nav-menu-list">
<<<<<<< HEAD
                {MENU_LINKS.map((link) => {
=======
                {MENU_LINKS.map((link, index) => {
>>>>>>> e8b5194 (new-version)
                  const current = isCurrentLink(link.href, pathname);
                  return (
                    <li key={link.href} className="nav-menu-item">
                      <Link
                        href={link.href}
                        className={current ? "nav-menu-link is-current" : "nav-menu-link"}
                        aria-current={current ? "page" : undefined}
                        onClick={closeMenu}
                        {...scrambleHoverProps}
                      >
                        <span className="nav-menu-reveal">
<<<<<<< HEAD
                          <span className="nav-menu-current-dot" aria-hidden="true" />
                          <span className="scramble-target">{link.label}</span>
=======
                          <span className="nav-menu-index" aria-hidden="true">
                            ({String(index + 1).padStart(3, "0")})
                          </span>
                          <span className="scramble-target">{link.label}</span>
                          <CornerDownRightIcon />
>>>>>>> e8b5194 (new-version)
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="nav-menu-socials">
                {SOCIAL_LINKS.map(({ href, label, name, Icon }) => (
                  <a
                    key={href}
                    className="nav-menu-social"
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                  >
                    <Icon className="nav-menu-social-icon" aria-hidden="true" />
                    {name}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </nav>
  );
}
