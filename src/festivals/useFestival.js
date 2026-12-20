"use client";

import { useSyncExternalStore } from "react";
import { FESTIVALS, FESTIVAL_SETTINGS } from "./registry";
import { dateIn, msUntilNextDay, selectFestival, validFestivals } from "./select";

// The active festival for this browser tab, as a tiny store: resolved from
// the registry's dates (India time, whatever the device's time zone) and, in
// development, the preview. Subscribers - the decoration slots, the cursor
// ink, the page transition - mount, restore or clean up live when it changes.
//
// Kept current while the page is open, never trusting a stale answer:
//   - a timer for the next India-time midnight (the only moment a festival
//     can start or end), so a page left open switches on its own
//   - a re-check whenever the page comes back: visible again, shown again
//     (including from the back/forward cache - iOS Safari's usual way back),
//     focused, or resumed after the browser froze it
// Every check reads the real clock and aims the timer afresh from it, so a
// timer that was throttled, frozen or slept through (a locked iPhone, a
// backgrounded tab) is corrected the moment the page is back. One timer at
// most; it and the listeners run only while something is subscribed.
//
// Preview: ?festival=<id> | none | auto, remembered for the session -
// development builds only unless FESTIVAL_SETTINGS.previewInProduction. A
// production build never reads or writes the preview.

const PREVIEW_KEY = "cc-festival-preview";
const GUIDES_KEY = "cc-festival-guides";
const DEV = process.env.NODE_ENV !== "production";
const PREVIEW_ON = DEV || FESTIVAL_SETTINGS.previewInProduction;

const SERVER_STATE = Object.freeze({ festival: null, guides: false });
let state = null;
const listeners = new Set();

function readSession(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
}

function writeSession(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // storage blocked: the preview lasts for this page only
  }
}

// the URL's ?festival / ?festivalGuides, remembered for the session
function absorbUrl() {
  if (!PREVIEW_ON) return;
  const params = new URLSearchParams(window.location.search);
  const festival = params.get("festival");
  if (festival === "auto") writeSession(PREVIEW_KEY, null);
  else if (festival) writeSession(PREVIEW_KEY, festival);
  const guides = params.get("festivalGuides");
  if (DEV && FESTIVAL_SETTINGS.guidesInDevelopment) {
    if (guides === "1") writeSession(GUIDES_KEY, "1");
    else if (guides === "0") writeSession(GUIDES_KEY, null);
  }
}

function compute() {
  const preview = PREVIEW_ON ? readSession(PREVIEW_KEY) : null;
  return {
    festival: selectFestival({ festivals: FESTIVALS, date: dateIn(FESTIVAL_SETTINGS.timeZone), preview }),
    guides: DEV && FESTIVAL_SETTINGS.guidesInDevelopment && readSession(GUIDES_KEY) === "1",
  };
}

function refresh() {
  const next = compute();
  if (state && next.festival === state.festival && next.guides === state.guides) return;
  state = next;
  listeners.forEach((listener) => listener());
}

// -- keeping it current ------------------------------------------------------

let timer = 0;
let watching = false;

// re-check now, and aim the timer at the next India-time midnight from the
// real clock (a second past it, so the new date has surely begun)
function check() {
  refresh();
  clearTimeout(timer);
  timer = setTimeout(check, msUntilNextDay(FESTIVAL_SETTINGS.timeZone) + 1000);
}

const onVisible = () => document.visibilityState === "visible" && check();

function watch() {
  if (watching) return;
  watching = true;
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", check); // also a back/forward-cache restore
  window.addEventListener("focus", check);
  document.addEventListener("resume", check); // Chromium: unfrozen after a freeze
  check();
}

function unwatch() {
  if (!watching) return;
  watching = false;
  document.removeEventListener("visibilitychange", onVisible);
  window.removeEventListener("pageshow", check);
  window.removeEventListener("focus", check);
  document.removeEventListener("resume", check);
  clearTimeout(timer);
  timer = 0;
}

function init() {
  if (state) return;
  absorbUrl();
  state = compute();
  if (DEV) {
    const { problems } = validFestivals(FESTIVALS);
    if (problems.length) console.warn("[festivals] skipped:", problems.join("; "));
    // development handle: inspect or switch the festival from the console
    window.__festival = {
      get: () => state,
      preview: setFestivalPreview,
    };
  }
}

/** { festival, guides } now (client), resolving on first use. */
export function getFestivalState() {
  if (typeof window === "undefined") return SERVER_STATE;
  init();
  // nothing subscribed (so nothing keeping it current): check now - the same
  // object comes back unless the answer changed
  if (!watching) refresh();
  return state;
}

/** The active festival's id, or null. */
export function getFestival() {
  return getFestivalState().festival;
}

/**
 * Calls `listener` whenever the active festival (or guides) change. The
 * first subscriber starts the timer and the lifecycle checks; the last one
 * to leave stops them.
 */
export function onFestivalChange(listener) {
  init();
  listeners.add(listener);
  watch();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) unwatch();
  };
}

/**
 * Development preview: a festival id, "none" (forced off) or "auto" (back to
 * the calendar). No effect in production unless previewInProduction is set.
 */
export function setFestivalPreview(value) {
  if (!PREVIEW_ON) return;
  writeSession(PREVIEW_KEY, value === "auto" ? null : value);
  refresh();
}

/**
 * { festival, guides } for this tab. null/false during the server render and
 * hydration (so the markup matches), then live.
 */
export function useFestival() {
  return useSyncExternalStore(onFestivalChange, getFestivalState, () => SERVER_STATE);
}
