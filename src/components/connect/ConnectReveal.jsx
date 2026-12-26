"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { queueReveal } from "@/lib/revealPacing";
import { splitReveal } from "@/lib/splitReveal";
import { onPreloaderDone } from "@/lib/preloader";

gsap.registerPlugin(ScrollTrigger);

// A quiet entrance for /connect: everything marked data-reveal rises a few
// pixels into place as it scrolls into view (in a short stagger), once the
// entry loader has opened; the headings (data-split) rise line by line out
// of their masks instead (lib/splitReveal.js). Nothing is hidden without
// JavaScript or with reduced motion - the hidden start is set here, never in CSS.
export default function ConnectReveal({ children }) {
  const rootRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const items = root.querySelectorAll("[data-reveal]");
    const headings = [...root.querySelectorAll("[data-split]")];
    let splits = [];
    let unsubscribe = () => {};
    const ctx = gsap.context((self) => {
      gsap.set(items, { autoAlpha: 0, y: 18 });
      // out of sight until the loader has opened, then held in their masks
      gsap.set(headings, { autoAlpha: 0 });
      unsubscribe = onPreloaderDone(() =>
        self.add(() => {
          splits = headings.map((heading) => splitReveal(heading));
          gsap.set(headings, { autoAlpha: 1 });
          ScrollTrigger.batch(items, {
            start: "top 92%",
            once: true,
            // paced like every other reveal (lib/revealPacing.js)
            onEnter: (batch) =>
              queueReveal(batch[0], () =>
                gsap.to(batch, { autoAlpha: 1, y: 0, duration: 0.8, ease: "power3.out", stagger: 0.08 }),
              ),
          });
        }),
      );
    }, root);
    return () => {
      unsubscribe();
      splits.forEach((split) => split?.revert());
      ctx.revert();
    };
  }, []);

  return (
    <div className="connect-reveal" ref={rootRef}>
      {children}
    </div>
  );
}
