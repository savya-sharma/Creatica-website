// The way to the home page's Service Enquiry section (components/enquiry/
// ServiceEnquiry.jsx) - the site's one enquiry form - from any CTA
// (components/enquiry/EnquiryButton.jsx).
//
//   on the home page   - smooth-scrolls there with the site's Lenis, the
//                        CTA's service (if any) pre-selected
//   on any other page  - the CTA is a link to /#service-enquiry, so the
//                        page transition takes the visitor home; the
//                        section then picks up the request on mount and
//                        lands on itself
//
// A direct visit to /#service-enquiry lands there too.

import { lenisStore } from "@/lib/lenis";

export const ENQUIRY_SECTION_ID = "service-enquiry";
export const ENQUIRY_HREF = `/#${ENQUIRY_SECTION_ID}`;
export const ENQUIRY_SELECT_EVENT = "enquiry:select";

// a request made on another page, for the section to pick up once home has
// mounted (module scope: survives the client-side navigation)
let pending = null;

export function requestEnquiry({ service, focus = false } = {}) {
  pending = { service, focus };
}

export function takePendingEnquiry() {
  const request = pending;
  pending = null;
  return request;
}

// pre-select a service in the form (ignored if it isn't one it offers)
export function selectEnquiryService(service) {
  if (!service) return;
  window.dispatchEvent(new CustomEvent(ENQUIRY_SELECT_EVENT, { detail: { service } }));
}

// gentle at both ends - no jolt as it sets off, a soft settle on arrival
// (Lenis's own default is an expo-out: an abrupt launch, then a long crawl)
const easeInOutQuart = (t) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

// longer trips take a little longer, within limits: ~0.9s for a short hop,
// up to ~2s from the top of the page
function durationFor(distance) {
  const viewports = Math.abs(distance) / window.innerHeight;
  return Math.min(2, Math.max(0.9, 0.75 + viewports * 0.22));
}

// Scrolls the section's top just clear of the fixed navbar - no visual
// effect on arrival. With `focus` (a CTA pressed from the keyboard), keyboard
// focus then moves to the first field, without scrolling again; a pointer
// click leaves the form untouched. Returns false if the section isn't on
// this page.
export function scrollToEnquiry({ immediate = false, focus = false } = {}) {
  const section = document.getElementById(ENQUIRY_SECTION_ID);
  if (!section) return false;

  const nav = document.querySelector("nav");
  const offset = -((nav?.offsetHeight ?? 0) + 16);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const jump = immediate || reduced;
  const arrive = () => {
    if (focus) section.querySelector("select, input, textarea")?.focus({ preventScroll: true });
  };

  const distance = section.getBoundingClientRect().top + offset;
  const lenis = lenisStore.instance;
  if (lenis) {
    lenis.scrollTo(section, {
      offset,
      immediate: jump,
      duration: durationFor(distance),
      easing: easeInOutQuart,
      // a wheel/touch mid-glide can't fight the scroll into a stutter
      lock: true,
      // also while something holds Lenis stopped (the entry loader)
      force: true,
      onComplete: arrive,
    });
    // an immediate scroll may complete without the callback
    if (jump) arrive();
  } else {
    window.scrollTo({ top: window.scrollY + distance, behavior: jump ? "auto" : "smooth" });
    arrive();
  }
  return true;
}
