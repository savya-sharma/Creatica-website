// The light inside the formation: a soft white glow that never quite rests, and
// some of the beads beneath the surface - never the surface itself - blazing far
// brighter than the rest, their light spreading over the others around them. Most
// are half hidden and only a few pixels wide, too little for the image's own bloom
// (post.js) to take up, so each has a halo of its own. Beads and halos are drawn
// in particles.js; this keeps their few values.

import { Vector2 } from "three";
import { INNER_LIGHT } from "./config.js";

/** Which beads are chosen first: 0..1, the same sum as in the shader (seed: its x and w). */
export const choice = (x, w) => (x * 7.7 + w * 23.1) % 1;

/**
 * @param facing - how much of the formation is the ring the camera flies through, a uniform
 * @param coarse - the low tier's formation: fewer beads, each larger
 */
export function createInnerLight(facing, coarse) {
  const settings = { ...INNER_LIGHT };
  if (coarse) {
    // as many lights as on the full one, and showing past the larger beads
    settings.share *= 2.4;
    settings.haloSize *= 1.7;
  }
  const uniforms = {
    uInner: { value: 0 }, // the soft glow
    uHole: { value: 0 }, // the light standing in the ring's opening
    uBloom: { value: 0 }, // how brightly the chosen beads blaze
    uHalo: { value: new Vector2() }, // the light around each, and its reach
    uChosen: { value: 0 }, // their share of the beads inside
    uOpen: { value: 0 }, // how far the surface parts over them
  };
  let clock = 0;
  return {
    settings,
    uniforms,
    /** @param approach, glow - the timeline's: the light in the ring gathers with them */
    step(dt, approach, glow) {
      clock += dt;
      const breath = 0.75 + 0.18 * Math.sin(clock * 0.9) + 0.12 * Math.sin(clock * 0.53 + 1.1);
      const on = settings.enabled ? 1 : 0;
      uniforms.uInner.value = on * settings.glow * breath * (1 + 1.2 * approach);
      uniforms.uHole.value = on * facing.value * (settings.hole * breath + 1.6 * approach + 1.5 * glow);
      uniforms.uBloom.value = on * settings.bloom;
      uniforms.uHalo.value.set(on * settings.halo, settings.haloSize);
      uniforms.uChosen.value = settings.share;
      uniforms.uOpen.value = on * settings.open;
    },
  };
}
