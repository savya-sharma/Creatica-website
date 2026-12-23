import gsap from "gsap";
import { whenCurtainUp } from "@/lib/pageCurtain";

// Paces the site's one-shot scroll reveals (SplitText line reveals and
// fade-ups) so a fast scroll cannot set them all off at once.
//
// Each reveal is a timed animation started by a `once` ScrollTrigger, so on
// its own it always plays in full: its lines rise one after another, its
// fades ease in. What fast scrolling used to break is the sequence between
// them: a couple of quick touchpad flicks carry several blocks past their
// start lines within a few frames, and their reveals all began together -
// many lines appearing at the same moment, the storytelling flattened.
//
// Here every reveal asks for a start slot instead of starting outright.
// Blocks whose triggers fire close together start one after another, GAP
// apart, in the order they were reached; everything belonging to one block
// (keyed by its trigger element) shares that block's slot, so a block's
// own parts still start together, as designed. The wait is capped
// (MAX_WAIT), so even a long burst never leaves text waiting noticeably.
// A normal scroll, one block at a time, is never delayed at all.

export const REVEAL_PACING = {
  GAP: 0.16, // s between the starts of reveals reached together
  MAX_WAIT: 0.9, // s: the longest any reveal waits for its slot
  SLOT_LIFE: 1.5, // s: a block's slot is reused within this, then renewed
};

// A section waiting out of sight behind something (attribute data-curtain) holds
// its reveals until it is uncovered: liftCurtain() lets them play.
const CURTAIN_LIFT = "curtain:lift";
export function liftCurtain(element) {
  if (!element?.hasAttribute("data-curtain")) return;
  element.removeAttribute("data-curtain");
  element.dispatchEvent(new Event(CURTAIN_LIFT));
}

let nextFree = 0; // when the next slot is free (s, performance clock)
const slots = new WeakMap(); // trigger element -> its slot's start time

const now = () => performance.now() / 1000;

/**
 * Runs `play` in the next free slot for `key` (a block's trigger element); behind
 * a page transition, the slots are given out once the page is being shown.
 */
export function queueReveal(key, play) {
  whenCurtainUp(() => takeSlot(key, play));
}

function takeSlot(key, play) {
  const t = now();
  let start = key ? slots.get(key) : undefined;
  if (start === undefined || start < t - REVEAL_PACING.SLOT_LIFE) {
    start = Math.min(Math.max(t, nextFree), t + REVEAL_PACING.MAX_WAIT);
    nextFree = start + REVEAL_PACING.GAP;
    if (key) slots.set(key, start);
  }
  const wait = start - t;
  if (wait > 0.001) gsap.delayedCall(wait, play);
  else play();
}

/**
 * ScrollTrigger vars for a paced one-shot reveal: use in place of
 * `{ trigger, start, once: true }` on the reveal's tween. The trigger no
 * longer plays the tween itself; it queues it, and the queue starts it
 * (from the top, with its delay). A scroll that shoots past the trigger in
 * one frame still reveals it (onLeave).
 */
export function pacedReveal({ onEnter, ...vars }) {
  let queued = false;
  const fire = (self) => {
    if (queued) return;
    queued = true;
    const reveal = () => {
      // (onEnter as it plays: until then its text may still be split again)
      queueReveal(self.trigger, () => {
        onEnter?.(self);
        self.animation?.restart(true);
      });
    };
    // still behind the home journey's flash (Hero.jsx): wait until it clears
    const curtain = self.trigger?.closest("[data-curtain]");
    if (curtain) curtain.addEventListener(CURTAIN_LIFT, reveal, { once: true });
    else reveal();
  };
  return {
    ...vars,
    once: true,
    toggleActions: "none none none none",
    onEnter: fire,
    onLeave: fire,
  };
}
