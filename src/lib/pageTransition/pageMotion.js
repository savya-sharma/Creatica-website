import { ScrollTrigger } from "gsap/ScrollTrigger";
import { introOpening } from "@/lib/preloader";

// The pages' own part in the transition, drawn from the surface's progress so the
// two always move together: the old page comes slightly closer as it is covered,
// the new one settles back to its size as it is uncovered (as the home scene does
// behind the entry loader). Only ever enlarged, so no edge shows.
//
// It is the `scale` property of the blocks on screen, about the middle of the
// window. Not of the whole page: that would tear its fixed layers (Contact's image,
// About's smoke) off the window.

const ZONE = ".site-fluid-zone";
const MARGIN = 0.1; // blocks this near the window (in its heights) move too
const TALL = 4; // window heights: a taller block is moved in its parts
const DEPTH = 3;

const isFixed = (el) => getComputedStyle(el).position === "fixed";

function collect(el, depth, found) {
  const box = el.getBoundingClientRect();
  const h = window.innerHeight;
  const parts = Array.from(el.children);
  const split = depth === 0 || (depth < DEPTH && (box.height > h * TALL || parts.some(isFixed)));
  if (split && parts.length) {
    parts.forEach((part) => collect(part, depth + 1, found));
    return;
  }
  if (!box.width || !box.height || box.bottom < -h * MARGIN || box.top > h * (1 + MARGIN)) return;
  found.push({ el, box });
}

export class PageMotion {
  constructor(amount) {
    this.amount = amount;
    this.blocks = [];
    this.scale = 1;
    // page positions are measured at the page's own size
    this.onRefreshInit = () => this.apply(1);
    this.onRefresh = () => this.apply(this.scale);
    ScrollTrigger.addEventListener("refreshInit", this.onRefreshInit);
    ScrollTrigger.addEventListener("refresh", this.onRefresh);
  }

  /** takes hold of the blocks now on screen */
  take(entering) {
    this.release();
    this.zone = document.querySelector(ZONE);
    if (!this.zone) return;
    const found = [];
    for (const page of this.zone.children) {
      if (!page.classList.contains("site-fluid")) collect(page, 0, found);
    }
    const x = window.innerWidth / 2;
    const y = window.innerHeight / 2;
    this.zone.classList.add("is-travelling");
    this.blocks = found
      // the home scene settles by its own camera (introOpening)
      .filter(({ el }) => !(entering && el.closest(".hero")))
      .map(({ el, box }) => {
        const { transformOrigin, willChange } = el.style;
        el.style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
        el.style.willChange = "transform, scale";
        return { el, transformOrigin, willChange };
      });
  }

  apply(scale) {
    this.blocks.forEach(({ el }) => {
      el.style.scale = scale === 1 ? "" : String(scale);
    });
  }

  /** 0 at rest .. 1 as close as it comes */
  set(near) {
    this.scale = 1 + this.amount * near;
    this.apply(this.scale);
  }

  /** the old page, 0..1 covered */
  leave(progress) {
    this.set(progress);
  }

  /** the new page, 0..1 uncovered */
  enter(progress) {
    this.set(1 - progress);
    introOpening.value = progress;
  }

  release() {
    this.scale = 1;
    this.blocks.forEach(({ el, transformOrigin, willChange }) => {
      el.style.scale = "";
      el.style.transformOrigin = transformOrigin;
      el.style.willChange = willChange;
    });
    this.blocks = [];
    this.zone?.classList.remove("is-travelling");
  }

  dispose() {
    this.release();
    ScrollTrigger.removeEventListener("refreshInit", this.onRefreshInit);
    ScrollTrigger.removeEventListener("refresh", this.onRefresh);
  }
}
