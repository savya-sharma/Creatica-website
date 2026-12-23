// While a page loads, the browser's GPU process is busy setting itself up and
// painting the page (on a cold start, for a second or more). A WebGL context
// made on the main thread meanwhile holds it until the GPU gets to the
// request - the page and the entry loader freeze for that long.
//
// The entry loader makes its own context first, in a worker (reveal.js): once
// that exists, the GPU has caught up. The page's own contexts (the hero scene,
// the mouse fluid) wait for that moment - never longer than `maxMs` - instead
// of freezing the main thread for it. Without an entry loader, at once.
//
// The hero scene's set-up then keeps the GPU busy for a while (its programs,
// its textures): what nobody sees under the loader yet (the mouse fluid) waits
// for that too (whenGpuQuiet), so the two don't hold each other up.

let settled = null;
let resolveSettled = null;

/** The entry loader is making its context (before any page effect runs). */
export function gpuSettling() {
  settled ??= new Promise((resolve) => (resolveSettled = resolve));
}

/** ...and has it (or gave up). */
export function gpuSettledNow() {
  resolveSettled?.();
}

/** Resolves once the GPU has caught up, or after `maxMs` at most. */
export function whenGpuSettled(maxMs = 2000) {
  if (!settled) return Promise.resolve();
  return Promise.race([settled, new Promise((resolve) => setTimeout(resolve, maxMs))]);
}

const busy = new Set();

/**
 * Heavy GPU set-up under way until `done` resolves. Returns a function that
 * takes it back (its owner went away first).
 * @param {Promise<unknown>} done
 */
export function gpuBusyUntil(done) {
  const entry = Promise.resolve(done).catch(() => {});
  busy.add(entry);
  const drop = () => busy.delete(entry);
  entry.then(drop);
  return drop;
}

/**
 * Under the entry loader: resolves once the GPU has caught up and every
 * gpuBusyUntil() set-up is done, or after `maxMs` at most. Otherwise at once.
 */
export function whenGpuQuiet(maxMs = 6000) {
  if (!settled) return Promise.resolve();
  const drained = async () => {
    await settled;
    while (busy.size) await Promise.all(busy);
  };
  return Promise.race([drained(), new Promise((resolve) => setTimeout(resolve, maxMs))]);
}
