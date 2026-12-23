import { lenisStore } from "@/lib/lenis";

// From a service on the home page to the enquiry further down, that service chosen.
export const ENQUIRY_ID = "project-enquiry";
const PICK = "enquiry:pick";

/** scrolls to the enquiry and chooses `service` (a name in data/services.js) there */
export function enquireAbout(service) {
  const section = document.getElementById(ENQUIRY_ID);
  if (!section) return false;
  window.dispatchEvent(new CustomEvent(PICK, { detail: service }));
  const lenis = lenisStore.instance;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (lenis && !reduced) {
    lenis.scrollTo(section, { duration: 2.2, easing: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2) });
  } else section.scrollIntoView();
  return true;
}

export function onEnquiryPick(callback) {
  const listen = (event) => callback(event.detail);
  window.addEventListener(PICK, listen);
  return () => window.removeEventListener(PICK, listen);
}
