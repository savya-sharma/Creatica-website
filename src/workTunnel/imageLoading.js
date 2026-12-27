import { TUNNEL, PLACEMENT, profileFor, innerSight } from "./config";
import { layoutFor, placementsBetween } from "./placement";
import { TUNNEL_PROJECTS, projectsFor, DEFAULT_CATEGORY } from "./categories";
import { projectImageFor } from "@/lib/projectImages";

// How the Work tunnel's images arrive (TunnelGallery.js uses all of this):
//   - each is fetched and decoded once, in the background (Image.decode), and
//     only a decoded image is ever made a texture;
//   - from a copy sized to the texture it becomes (lib/projectImages.js), not
//     the full-size original;
//   - a few at a time, most urgent first: what is in view, then what the
//     visitor is travelling towards, then the rest of the category, then (when
//     the page is idle) the other category, so switching shows it at once;
//   - the page transition starts the first ones while it covers the old page
//     (preloadTunnel), and the gallery picks up the same requests.

/** Load priorities, most urgent first. */
export const PRIORITY = { view: 3, ahead: 2, category: 1, idle: 0 };

// Same test as the gallery's: a device with few cores or little memory gets
// smaller textures (and so smaller copies).
export function tunnelLowPower() {
  const cores = navigator.hardwareConcurrency || 8;
  const memory = navigator.deviceMemory || 8; // Chromium only; absent = no hint
  return cores <= 4 || memory <= 4;
}

/** The longest side (px) of a project's texture on this profile (never under 512: smaller looks blurred). */
export function textureSizeFor(profile, lowPower) {
  return Math.max(512, Math.round(profile.texture * (lowPower ? 0.67 : 1)));
}

/** The image file to load for a project: the smallest copy that fills its texture. */
export function imageUrlFor(item, profile, lowPower) {
  const crop = item.crop || { w: 1, h: 1 };
  return projectImageFor(item.src, Math.ceil(textureSizeFor(profile, lowPower) / Math.min(crop.w, crop.h)));
}

/** A category's projects laid out along the tunnel for this profile. */
export function layoutForCategory(category, profile) {
  const items = projectsFor(TUNNEL_PROJECTS, category);
  const websites = category === "websites";
  return layoutFor(items, {
    square: profile.square,
    period: TUNNEL.period,
    first: PLACEMENT.first,
    // the category's images' width (websites are wider)
    width: websites ? PLACEMENT.wide : PLACEMENT.fill,
    gap: PLACEMENT.gap,
    feature: PLACEMENT.feature,
    sight: innerSight(profile), // so only one of the inner wall's works is in view
  });
}

/**
 * Every project of `layout` once, most urgent first, with its priority: those
 * in view from `position` (nearest first), then those ahead in the direction
 * of travel (`direction`: 1 forward, -1 back), then the rest.
 */
export function loadOrder(layout, position, { direction = 1, view, behind = TUNNEL.behind }) {
  const order = [];
  const seen = new Set();
  const add = (placements, priority, sort) => {
    for (const placement of [...placements].sort(sort)) {
      const { item } = placement;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      order.push({ item, priority });
    }
  };
  const square = layout.square;
  add(placementsBetween(layout, position - behind - square, position + view), PRIORITY.view, (a, b) => Math.abs(a.s - position) - Math.abs(b.s - position));
  // ahead: one full turn of the layout (every project comes round in it)
  const turn = Math.max(layout.wrap || 0, (layout.every + 1) * layout.spacing * layout.count);
  if (direction >= 0) {
    add(placementsBetween(layout, position + view, position + view + turn), PRIORITY.ahead, (a, b) => a.s - b.s);
  } else {
    add(placementsBetween(layout, Math.max(0, position - behind - square - turn), position - behind - square), PRIORITY.ahead, (a, b) => b.s - a.s);
  }
  add(layout.items.map((item) => ({ item, s: 0 })), PRIORITY.category, () => 0);
  return order;
}

// -- the shared queue ---------------------------------------------------------

const jobs = new Map(); // url -> { url, priority, started, promise, resolve, reject }
const queue = [];
let active = 0;
let limit = 3;

/** How many images may be fetched and decoded at once (2 on low-powered devices). */
export function setImageConcurrency(n) {
  limit = Math.max(1, n);
  pump();
}

function pump() {
  while (active < limit && queue.length) {
    // most urgent first; among equals, in the order asked
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].priority > queue[best].priority) best = i;
    const job = queue.splice(best, 1)[0];
    job.started = true;
    active++;
    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = job.priority >= PRIORITY.ahead ? "high" : "low";
    image.src = job.url;
    image
      .decode()
      .then(
        () => job.resolve(image),
        (error) => {
          jobs.delete(job.url); // may be asked again
          job.reject(error);
        },
      )
      .finally(() => {
        active--;
        pump();
      });
  }
}

/**
 * The image at `url`, fetched and decoded. Asked again before it has started,
 * it moves up to the more urgent priority; asked again later, it is the same
 * promise (and the same request).
 */
export function decodedImage(url, priority = PRIORITY.category) {
  let job = jobs.get(url);
  if (job) {
    if (!job.started && priority > job.priority) job.priority = priority;
    return job.promise;
  }
  job = { url, priority, started: false };
  job.promise = new Promise((resolve, reject) => {
    job.resolve = resolve;
    job.reject = reject;
  });
  jobs.set(url, job);
  queue.push(job);
  pump();
  return job.promise;
}

/** Lets go of a decoded image once its texture is made (the file stays in the HTTP cache). */
export function forgetImage(url) {
  const job = jobs.get(url);
  if (job?.started) jobs.delete(url);
}

/** Drops requests not yet started (the gallery is gone); those under way finish. */
export function cancelQueued() {
  for (const job of queue.splice(0)) {
    jobs.delete(job.url);
    job.reject(new DOMException("cancelled", "AbortError"));
  }
}

/**
 * Called as the page transition heads to /work: starts the default category's
 * images, those in the first view first, so they are decoded (or nearly) by
 * the time the tunnel is built. The gallery asks for the same files.
 */
export function preloadTunnel() {
  if (typeof window === "undefined") return;
  const profile = profileFor(Math.max(1, window.innerWidth));
  const lowPower = tunnelLowPower();
  setImageConcurrency(lowPower ? 2 : 3);
  const layout = layoutForCategory(DEFAULT_CATEGORY, profile);
  const view = profile.viewDistance * (lowPower ? 0.9 : 1);
  for (const { item, priority } of loadOrder(layout, 0, { view })) {
    decodedImage(imageUrlFor(item, profile, lowPower), priority).catch(() => {});
  }
}

/** Moves a request not yet started up to `priority`; never starts a new one. */
export function bumpImage(url, priority) {
  const job = jobs.get(url);
  if (job && !job.started && priority > job.priority) job.priority = priority;
}
