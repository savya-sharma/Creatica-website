// The hero's terrain and camera choreography (field.js, cameraRig.js,
// config.js) - pure functions, checked in Node.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  NEAR_SIZE,
  POND,
  VORTEX_CENTER,
  WATER_LEVEL,
  createHeightGrid,
  heightAt,
  pondDistance,
  rockLayout,
  rockRadius,
} from "./field.js";
import { createCameraRig } from "./cameraRig.js";
import {
  APPROACH,
  CAMERA_KEYS,
  CAMERA_SEGMENTS,
  FLASH,
  HEADING_SCHEDULE,
  TIMELINE_LENGTH,
  cameraKeyU,
} from "./config.js";

const rig = createCameraRig();
const pos = new THREE.Vector3();
const target = new THREE.Vector3();

test("the pond holds water at its centre, land beyond its shore", () => {
  assert.ok(heightAt(POND.x, POND.z) < WATER_LEVEL - 1);
  assert.ok(heightAt(VORTEX_CENTER.x, VORTEX_CENTER.z) < WATER_LEVEL);
  for (let a = 0; a < Math.PI * 2; a += 0.3) {
    const x = POND.x + Math.cos(a) * POND.rx * 1.8;
    const z = POND.z + Math.sin(a) * POND.rz * 1.8;
    assert.ok(pondDistance(x, z) > 1, `outside the shore at angle ${a}`);
    assert.ok(heightAt(x, z) > WATER_LEVEL, `land at angle ${a}`);
  }
});

test("the journey starts on the exact establishing composition, and every thought on its own view", () => {
  const establish = CAMERA_KEYS.find((k) => k.id === "establish");
  rig.sample(0, pos, target);
  assert.deepEqual(pos.toArray().map((v) => +v.toFixed(6)), establish.pos);
  assert.deepEqual(target.toArray().map((v) => +v.toFixed(6)), establish.look);
  for (const id of ["remembered", "stage"]) {
    const key = CAMERA_KEYS.find((k) => k.id === id);
    rig.sample(cameraKeyU(id), pos, target);
    assert.deepEqual(pos.toArray().map((v) => +v.toFixed(6)), key.pos, id);
  }
});

test("the path stays above the ground (before the runtime clamp)", () => {
  const end = cameraKeyU("beyond");
  for (let i = 0; i <= 2000; i++) {
    rig.sample((i / 2000) * end, pos, target);
    const clearance = pos.y - heightAt(pos.x, pos.z);
    assert.ok(clearance > 1.1, `u=${((i / 2000) * end).toFixed(3)} clearance ${clearance.toFixed(2)}`);
  }
});

test("the path never passes through a rock", () => {
  const rocks = rockLayout();
  for (let i = 0; i <= 2000; i++) {
    rig.sample(i / 2000, pos, target);
    for (const rock of rocks) {
      const top = heightAt(rock.x, rock.z) + rock.sy * (1 - rock.sink) + 0.6;
      if (pos.y > top) continue;
      const d = Math.hypot(pos.x - rock.x, pos.z - rock.z);
      assert.ok(d > rockRadius(rock) + 0.5, `u=${i / 2000} inside a rock at ${rock.x},${rock.z}`);
    }
  }
});

test("the camera keeps its distance from the formation until the approach", () => {
  const center = new THREE.Vector3(VORTEX_CENTER.x, VORTEX_CENTER.y, VORTEX_CENTER.z);
  // (where the path reaches the approach key: the even pacing between milestones
  // does not pass it at its index)
  const approachZ = CAMERA_KEYS.find((k) => k.id === "approach").pos[2];
  let approachStart = 1;
  for (let i = 0; i <= 4000; i++) {
    rig.sample(i / 4000, pos, target);
    if (i / 4000 > cameraKeyU("stage") && pos.z <= approachZ + 0.01) {
      approachStart = i / 4000;
      break;
    }
  }
  for (let i = 0; i <= 1000; i++) {
    const u = (i / 1000) * approachStart;
    rig.sample(u, pos, target);
    assert.ok(pos.distanceTo(center) > 9, `u=${u.toFixed(3)} too close`);
  }
  // ... which leads through its very middle: the ring's opening
  let nearest = Infinity;
  for (let i = 0; i <= 1000; i++) {
    rig.sample(approachStart + (1 - approachStart) * (i / 1000), pos, target);
    nearest = Math.min(nearest, pos.distanceTo(center));
  }
  assert.ok(nearest < 0.25, `the final approach misses the middle by ${nearest}`);
});

test("the timeline schedule is ordered and complete", () => {
  let previousEnd = 0;
  let previousTo = "establish";
  for (const [from, to, start, end] of CAMERA_SEGMENTS) {
    assert.equal(from, previousTo, "segments chain from milestone to milestone");
    assert.ok(start >= previousEnd && end > start, `${from} -> ${to}`);
    assert.ok(CAMERA_KEYS.find((k) => k.id === to)?.milestone, `${to} is a milestone`);
    previousEnd = end;
    previousTo = to;
  }
  assert.equal(previousTo, "beyond");
  for (const slot of HEADING_SCHEDULE) {
    if (slot.in) assert.ok(slot.in[1] <= slot.out[0], "a heading is fully in before it leaves");
    assert.ok(slot.out[1] <= APPROACH.end, "none stands in the flash");
  }
  assert.ok(FLASH.start < FLASH.covered && FLASH.covered < FLASH.fadeEnd && FLASH.fadeEnd === TIMELINE_LENGTH);
  assert.ok(APPROACH.end <= FLASH.covered, "the formation is dispersed before the screen is white");
});

test("the shared height grid is the field at its vertices, and close between them", () => {
  const grid = createHeightGrid(NEAR_SIZE, 144);
  const step = NEAR_SIZE / 144;
  for (const [i, j] of [[0, 0], [72, 72], [10, 130], [143, 1]]) {
    const x = -NEAR_SIZE / 2 + i * step;
    const z = -NEAR_SIZE / 2 + j * step;
    assert.ok(Math.abs(grid.height(x, z) - heightAt(x, z)) < 1e-4, `vertex ${i},${j}`);
  }
  // between vertices the bilinear surface stays near the analytic one
  // (the meadow sits on the mesh, which is built from the same vertices)
  let worst = 0;
  for (let k = 0; k < 400; k++) {
    const x = Math.sin(k * 12.9898) * 60;
    const z = Math.cos(k * 78.233) * 60;
    worst = Math.max(worst, Math.abs(grid.height(x, z) - heightAt(x, z)));
  }
  assert.ok(worst < 0.25, `max deviation ${worst}`);
});
