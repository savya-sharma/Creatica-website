import test from "node:test";
import assert from "node:assert/strict";
import { lowerCurtain, raiseCurtain, whenCurtainUp } from "./pageCurtain.js";

test("runs at once while the page is shown", () => {
  let runs = 0;
  whenCurtainUp(() => runs++);
  assert.equal(runs, 1);
});

test("waits behind the curtain, in order, and runs once", () => {
  const order = [];
  lowerCurtain();
  whenCurtainUp(() => order.push("a"));
  const cancel = whenCurtainUp(() => order.push("cancelled"));
  whenCurtainUp(() => order.push("b"));
  cancel();
  assert.deepEqual(order, []);
  raiseCurtain();
  raiseCurtain();
  assert.deepEqual(order, ["a", "b"]);
});
