// Long, deterministic builds (the hero scene's terrain, rocks, meadow and
// formation) written as generators: each `yield` is a place the work may pause.
// Run at once with runSteps(), or a slice at a time (BloomingScene.buildInSteps)
// so the page - and the entry loader - keep answering while it is built.

/** Runs a generator to its end; returns its result. */
export function runSteps(steps) {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** Gives the main thread back for a moment (input, rendering), then resolves. */
export function yieldToMain() {
  if (typeof globalThis.scheduler?.yield === "function") return globalThis.scheduler.yield();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}
