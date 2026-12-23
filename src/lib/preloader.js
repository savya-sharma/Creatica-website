// Cross-component signal for "the entry preloader has finished". Preloader
// and the Hero are siblings under RootLayout (not parent/child), so there is
// no prop to pass this through - mirrors the onLenisReady pattern in
// lib/lenis.js: a plain module-scope flag plus a DOM CustomEvent, so a
// listener added after the event already fired still gets called immediately
// instead of waiting forever. The module itself is only ever loaded fresh on
// a real document load, so `done` naturally resets there and stays true
// across client-side navigation within the same page load - exactly the
// "did the loader already run this visit" the Hero's reveal needs, with no
// sessionStorage/localStorage involved.
const PRELOADER_DONE_EVENT = "preloader:done";

const state = { done: false };

export function markPreloaderDone() {
  if (state.done) return;
  state.done = true;
  window.dispatchEvent(new CustomEvent(PRELOADER_DONE_EVENT));
}

// Calls `callback` the moment the preloader finishes; if it already has
// (e.g. this component mounted late, or after a client-side nav back to a
// page that mounts it), calls back immediately instead of missing the event.
export function onPreloaderDone(callback) {
  if (state.done) {
    callback();
    return () => {};
  }
  window.addEventListener(PRELOADER_DONE_EVENT, callback, { once: true });
  return () => window.removeEventListener(PRELOADER_DONE_EVENT, callback);
}

export function preloaderIsDone() {
  return state.done;
}

// How far the loader has opened onto the page, 0..1; 1 whenever no loader is up.
// The one value both sides of the entrance are drawn from, every frame: the
// loader's dissolve (lib/introLoader/reveal.js) and the hero settling back to
// its own size behind it (hero-scene/BloomingScene.js).
export const introOpening = { value: 1 };

// Two more moments, each a signal that is remembered like the one above:
//   wake      just before it opens: what stands behind the loader starts moving
//             now, so that it already runs when it is first seen (until then
//             nothing can be seen of it, and it costs nothing)
//   entered   it has opened completely: the time for heavy work that would make
//             the opening stutter
function createSignal(name) {
  let given = false;
  return {
    give() {
      if (given) return;
      given = true;
      window.dispatchEvent(new CustomEvent(name));
    },
    on(callback) {
      if (given) {
        callback();
        return () => {};
      }
      window.addEventListener(name, callback, { once: true });
      return () => window.removeEventListener(name, callback);
    },
  };
}
const wake = createSignal("preloader:wake");
const entered = createSignal("preloader:entered");
export const wakePage = wake.give;
export const onPageWake = wake.on;
export const markPageEntered = entered.give;
export const onPageEntered = entered.on;
