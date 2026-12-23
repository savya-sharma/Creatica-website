// Whether a page transition is hiding the page. The transition lowers the curtain
// before it changes the page and raises it as it opens (components/PageTransition.jsx);
// entrances wait for that, so they play as the page appears, not unseen behind it.
let down = false;
const waiting = new Set();

export function lowerCurtain() {
  down = true;
}

export function raiseCurtain() {
  if (!down) return;
  down = false;
  const callbacks = [...waiting];
  waiting.clear();
  callbacks.forEach((callback) => callback());
}

/** Runs `callback` now, or as soon as the page is being shown. Returns a cancel. */
export function whenCurtainUp(callback) {
  if (!down) {
    callback();
    return () => {};
  }
  waiting.add(callback);
  return () => waiting.delete(callback);
}

// Whether a page transition is running at all (from the first click until the
// new page is fully open). Heavy one-off work (building a WebGL scene) waits
// for it to finish, so it never makes the transition stutter or wait.
let transitioning = false;
const afterTransition = new Set();

export function setTransitioning(on) {
  transitioning = on;
  if (on) return;
  const callbacks = [...afterTransition];
  afterTransition.clear();
  callbacks.forEach((callback) => callback());
}

/** Runs `callback` now, or once the running page transition has finished. Returns a cancel. */
export function whenNoTransition(callback) {
  if (!transitioning) {
    callback();
    return () => {};
  }
  afterTransition.add(callback);
  return () => afterTransition.delete(callback);
}
