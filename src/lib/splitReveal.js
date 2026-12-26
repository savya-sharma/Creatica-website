import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { pacedReveal } from "@/lib/revealPacing";

gsap.registerPlugin(ScrollTrigger, SplitText);

// The site's masked line reveal (as on Services, About, Contact, the footer)
// for a heading on its own: its lines rise out of their masks, one after
// another, the first time it scrolls into view - paced with every other
// reveal (lib/revealPacing.js). Nothing is hidden with reduced motion.
//
// Returns the SplitText (revert() it on cleanup), or null without text.
export function splitReveal(element, { trigger = element, start = "top 85%" } = {}) {
  if (!element) return null;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // autoSplit re-splits on a resize or a late web font: never hide again what
  // has been shown
  let hasPlayed = false;
  // (room in each line's mask for descenders: globals.css)
  element.classList.add("split-reveal");
  return SplitText.create(element, {
    type: "lines",
    mask: "lines",
    autoSplit: true,
    onSplit(self) {
      if (reduced || hasPlayed) {
        gsap.set(self.lines, { yPercent: 0 });
        return undefined;
      }
      gsap.set(self.lines, { yPercent: 110 });
      return gsap.to(self.lines, {
        yPercent: 0,
        duration: 1,
        ease: "power3.out",
        stagger: 0.08,
        scrollTrigger: pacedReveal({
          trigger,
          start,
          onEnter: () => {
            hasPlayed = true;
          },
        }),
      });
    },
  });
}
