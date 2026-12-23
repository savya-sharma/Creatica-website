// The tunnel gallery's pure parts: path, travel, placement, projects, categories.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createPath } from "./path.js";
import { createTravel } from "./travel.js";
import { layoutFor, placementAt, placementsBetween, anchorAt, fitFor, boxesFor, gapFor, rhythmOf } from "./placement.js";
import { createCategoryStore, projectsFor, WORK_CATEGORIES, TUNNEL_PROJECTS } from "./categories.js";
import { TUNNEL, PROFILES, PLACEMENT, FOCUS, profileFor, verticalFov, innerSight } from "./config.js";

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const divides = (a, b) => near(b / a, Math.round(b / a), 1e-9);

const pathFor = (p) => createPath({ radius: p.radius, straight: TUNNEL.straight, ramp: TUNNEL.ramp, piece: TUNNEL.segmentLength });
const layoutOf = (p, items) =>
  layoutFor(items, {
    square: p.square,
    period: TUNNEL.period,
    first: PLACEMENT.first,
    width: items[0]?.category === "websites" ? PLACEMENT.wide : PLACEMENT.fill,
    gap: PLACEMENT.gap,
    feature: PLACEMENT.feature,
    sight: innerSight(p),
  });
const fake = (n, category = "packaging") => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, category }));

test("lengths along the tunnel divide the period, so every pattern repeats on it", () => {
  for (const p of Object.values(PROFILES)) {
    for (const length of [p.pitch, TUNNEL.segmentLength]) {
      assert.ok(divides(length, TUNNEL.period), `${length} divides ${TUNNEL.period}`);
    }
  }
});

test("the works are measured in half the wall's height", () => {
  for (const p of Object.values(PROFILES)) {
    assert.ok(near(p.square * 2, p.size, 1e-12));
    // even the inner wall's larger works, with their names, fit the wall
    assert.ok(PLACEMENT.quad[1] * PLACEMENT.feature * p.square < p.size);
  }
});

test("the path runs straight, then turns only ever to the left, broadly", () => {
  for (const p of Object.values(PROFILES)) {
    const path = pathFor(p);
    let heading = path.heading(0);
    for (let s = -10; s < path.circleFrom + 200; s += 0.25) {
      const k = path.curvature(s);
      assert.ok(k >= 0, "never bends right");
      assert.ok(k <= 1 / p.radius + 1e-12);
      if (s < TUNNEL.straight) assert.equal(k, 0, "straight from the entrance");
      if (s >= path.circleFrom) assert.ok(near(k, 1 / p.radius), "the full turn holds");
      const h = path.heading(s);
      assert.ok(h >= heading - 1e-12, "heading only turns left");
      heading = h;
      const t = path.tangent(s);
      const r = path.right(s);
      assert.ok(near(dot(t, r), 0, 1e-12) && near(Math.hypot(...r), 1, 1e-12));
      // turning left: the right-hand vector crossed with forward points down
      assert.ok(cross(r, t)[1] >= -1e-12);
    }
    // a short turn, so the outer wall comes round into view - but broad
    // enough that the inner wall never pinches the view
    assert.ok(p.radius >= p.size * 3 && p.radius <= p.size * 5, "a short, broad turn");
    assert.ok((p.roll / p.radius) * (180 / Math.PI) < 0.5, "the view stays level");
    // the walk a little towards the right wall, well clear of it
    assert.ok(p.lane > 0 && p.lane * p.size < p.size / 2 - FOCUS.nearest, "off the middle, clear of the wall");
    // drawn as far round as can be seen, and no further
    const inner = p.radius - p.size / 2;
    const seen = p.radius * (Math.acos(inner / p.radius) + Math.acos(inner / (p.radius + p.size / 2)));
    assert.ok(p.viewDistance > seen && p.viewDistance < seen * 1.5, `${seen.toFixed(1)} seen, ${p.viewDistance} drawn`);
  }
});

test("the path has no gaps or kinks where its pieces meet", () => {
  for (const p of Object.values(PROFILES)) {
    const path = pathFor(p);
    for (let i = -2; i < 40; i++) {
      const s = i * TUNNEL.segmentLength;
      const a = path.poseAt(s - 1e-7);
      const b = path.poseAt(s + 1e-7);
      assert.ok(near(a[0], b[0], 1e-5) && near(a[1], b[1], 1e-5), `position at ${s}`);
      assert.ok(near(a[2], b[2], 1e-6), `heading at ${s}`);
      // a piece's own start pose (what the shader bends from) is on the path
      const piece = path.pieceAt(i);
      const at = path.poseAt(s);
      assert.ok(near(piece.x, at[0], 1e-9) && near(piece.z, at[1], 1e-9) && near(piece.heading, at[2], 1e-9));
    }
  }
});

test("on the turn, any stretch looks exactly like any other (the wrap is invisible)", () => {
  const p = PROFILES.desktop;
  const path = pathFor(p);
  const local = (from, s) => {
    // where s is, seen from the traveller at `from` (their right, ahead)
    const o = path.centre(from);
    const r = path.right(from);
    const t = path.tangent(from);
    const c = path.centre(s);
    const d = [c[0] - o[0], 0, c[2] - o[2]];
    return [dot(d, r), dot(d, t), path.heading(s) - path.heading(from)];
  };
  // where the gallery starts wrapping: all it draws behind is on the circle
  const a = path.circleFrom + TUNNEL.behind + TUNNEL.segmentLength;
  for (const shift of [64, 192, 448, 1344]) {
    for (const ahead of [-6, 0.5, 9, 30, 70]) {
      const x = local(a, a + ahead);
      const y = local(a + shift, a + shift + ahead);
      assert.ok(near(x[0], y[0], 1e-6) && near(x[1], y[1], 1e-6) && near(x[2], y[2], 1e-9));
    }
  }
});

test("each screen gets its own composition", () => {
  assert.equal(profileFor(390), PROFILES.mobile);
  assert.equal(profileFor(820), PROFILES.tablet);
  assert.equal(profileFor(1440), PROFILES.desktop);
  const phone = verticalFov(PROFILES.mobile, 390 / 844);
  assert.ok(phone >= PROFILES.mobile.vfov[0] && phone <= PROFILES.mobile.vfov[1]);
  assert.ok(verticalFov(PROFILES.desktop, 16 / 9) < phone, "portrait phones see taller");
  assert.ok(PROFILES.mobile.texture < PROFILES.desktop.texture, "phones get lighter textures");
});

test("travel follows its target without overshoot, whatever the frame timing", () => {
  for (const hz of [60, 90, 120, 144]) {
    const t = createTravel({ omega: 4.2, maxLead: 14 });
    t.nudge(10);
    let last = 0;
    let seed = hz;
    for (let i = 0; i < hz * 4; i++) {
      seed = (seed * 16807) % 2147483647;
      const jitter = 0.6 + (seed / 2147483647) * 0.8;
      t.step(jitter / hz);
      assert.ok(t.position >= last - 1e-9, "never steps back");
      assert.ok(t.position <= 10 + 1e-9, "never passes the target");
      last = t.position;
    }
    assert.ok(t.resting, `${hz} Hz settles`);
  }
});

test("hard scrolling is held to a steady pace; turning back is immediate", () => {
  const t = createTravel({ omega: 4.2, maxLead: 14 });
  for (let i = 0; i < 200; i++) t.nudge(1.8); // a long hard flick
  assert.equal(t.target, 14, "input beyond the lead is dropped, not saved up");
  let fastest = 0;
  for (let i = 0; i < 240; i++) {
    t.nudge(1.8);
    const before = t.position;
    t.step(1 / 120);
    fastest = Math.max(fastest, (t.position - before) * 120);
  }
  assert.ok(fastest < 14 * 4.2, `speed bounded (${fastest.toFixed(1)} units/s)`);
  const ahead = t.target;
  t.nudge(-5);
  assert.equal(t.target, ahead - 5, "reverse input applies in full");
});

test("travel runs forwards without end, and back only to the entrance", () => {
  const t = createTravel({ omega: 9, maxLead: 14, min: 0 });
  for (let i = 0; i < 400; i++) {
    t.nudge(3);
    t.step(1 / 60);
  }
  assert.ok(t.position > 300);
  for (let i = 0; i < 2000; i++) {
    t.nudge(-3);
    t.step(1 / 60);
    assert.ok(t.position >= 0 && t.target >= 0, "never behind the entrance");
  }
  assert.equal(t.position, 0);
  assert.equal(t.nudge(-1), 0, "nothing further back");
});

test("the projects are the real, sequentially named files, one per category", () => {
  const ids = TUNNEL_PROJECTS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate ids");
  for (const c of WORK_CATEGORIES) {
    const items = projectsFor(TUNNEL_PROJECTS, c.id);
    assert.ok(items.length > 0, `${c.id} has projects`);
    const prefix = c.id === "websites" ? "website" : "packaging";
    items.forEach((item, i) => {
      const name = `${prefix}-${String(i + 1).padStart(2, "0")}`;
      assert.equal(item.id, name, "named in order");
      assert.equal(item.src, `/ProjectsImg/${name}.webp`);
      assert.ok(fs.existsSync(new URL(`../../public${item.src}`, import.meta.url)), `${item.src} exists`);
      assert.ok(item.title, "titled");
    });
  }
});

test("the gap between projects follows how many there are, never sparse or crowded", () => {
  const { gap } = PLACEMENT;
  let last = Infinity;
  for (let n = 1; n <= 40; n++) {
    const g = gapFor(n, gap);
    assert.ok(g <= last, "more projects never spread further apart");
    assert.ok(g >= gap.min && g <= gap.max, `${n}: ${g}`);
    last = g;
  }
  assert.ok(gapFor(3, gap) > gapFor(12, gap), "fewer projects, more room");
  // each work given room: at least most of an image's width between two
  assert.ok(gap.min >= 0.8 * PLACEMENT.fill);
  for (const p of Object.values(PROFILES)) {
    for (const category of ["packaging", "websites"]) {
      const width = category === "websites" ? PLACEMENT.wide : PLACEMENT.fill;
      for (let n = 1; n <= 30; n++) {
        const layout = layoutOf(p, fake(n, category));
        const want = (width + gapFor(n, gap)) * p.square;
        // the exact fit to the period nudges it a few percent at most
        assert.ok(Math.abs(layout.spacing - want) / want < 0.04, `${n}: ${layout.spacing} vs ${want}`);
        assert.ok(divides(TUNNEL.period, layout.wrap), "wraps on whole periods");
        assert.ok(layout.spacing - width * p.square > gap.min * p.square * 0.9, "room between neighbours");
        assert.ok(layout.spacing >= PLACEMENT.label.width * p.square, "names clear of each other");
      }
    }
  }
});

test("an exhibition: works along the outer wall, one large work at a time on the inner", () => {
  for (const p of Object.values(PROFILES)) {
    for (const n of [...WORK_CATEGORIES.map((c) => projectsFor(TUNNEL_PROJECTS, c.id).length), 1, 3, 12, 25]) {
      for (const category of ["packaging", "websites"]) {
        const items = fake(n, category);
        const layout = layoutOf(p, items);
        const list = placementsBetween(layout, 0, 300);
        assert.ok(list.length > n, "the sequence carries on");
        // exactly the placements in range, none skipped
        const want = [];
        for (let g = 0; ; g++) {
          const pl = placementAt(layout, g);
          if (pl.s > 300 + layout.every * layout.spacing) break;
          if (pl.s <= 300) want.push(g);
        }
        assert.deepEqual(list.map((pl) => pl.index), want);
        list.forEach((pl) => {
          assert.equal(pl.item, items[pl.index % n], "projects in order, repeating");
          assert.equal(pl.height, 0, "centred on the wall's height");
        });
        const outer = list.filter((pl) => pl.surface === "right");
        const inner = list.filter((pl) => pl.surface === "left");
        assert.ok(near(outer.length / inner.length, layout.every, 0.2), `${layout.every} outer to each inner`);
        outer.forEach((pl, i) => {
          assert.equal(pl.scale, 1);
          if (i) assert.ok(near(pl.s - outer[i - 1].s, layout.spacing, 1e-9), "evenly spaced");
        });
        const width = (category === "websites" ? PLACEMENT.wide : PLACEMENT.fill) * PLACEMENT.feature * p.square;
        inner.forEach((pl, i) => {
          assert.equal(pl.scale, PLACEMENT.feature, "larger");
          if (!i) return;
          const apart = pl.s - inner[i - 1].s;
          assert.ok(near(apart, layout.every * layout.spacing, 1e-9));
          // about as far apart as the inner wall shows: one nearly always
          // in view, rarely two, and room between them
          assert.ok(apart >= innerSight(p) * 0.7 && apart <= innerSight(p) * 1.6, `${apart} apart`);
          assert.ok(apart - width >= width * 0.8, "room between them");
        });
        assert.equal(new Set(list.map((pl) => pl.id)).size, list.length, "every hung image has its own id");
        assert.deepEqual(placementsBetween(layout, -50, -1), [], "nothing before the entrance");
      }
    }
  }
});

test("packaging covers its square; websites share one wide frame, unstretched", () => {
  for (const aspect of [0.66, 1, 1.5]) {
    const { size, crop } = fitFor("packaging", aspect, PLACEMENT);
    assert.deepEqual(size, [PLACEMENT.fill, PLACEMENT.fill], "the whole square");
    // what is shown keeps the image's proportions: crop width / height = 1 / aspect
    assert.ok(near(crop[2] / crop[3], 1 / aspect, 1e-12), "not stretched");
    assert.ok(near(crop[0] * 2 + crop[2], 1, 1e-12) && near(crop[1] * 2 + crop[3], 1, 1e-12), "cropped evenly");
  }
  const frame = [PLACEMENT.wide, PLACEMENT.wide / PLACEMENT.screen];
  assert.ok(PLACEMENT.wide > PLACEMENT.fill, "websites larger than before");
  assert.ok(PLACEMENT.screen > 1, "landscape");
  for (const aspect of [1.87, 2.15, 2.19, 2.2, 0.8]) {
    const { size, crop } = fitFor("websites", aspect, PLACEMENT);
    assert.deepEqual(size, frame, "every website the same frame");
    // shown part, in the image's own pixels, has the frame's shape: not stretched
    assert.ok(near((crop[2] * aspect) / crop[3], PLACEMENT.screen, 1e-9), "not stretched");
    assert.ok(crop[2] <= 1 && crop[3] <= 1 && crop[0] >= 0 && crop[1] >= 0);
    if (aspect < PLACEMENT.screen) {
      assert.equal(crop[2], 1, "a taller page keeps its full width");
      assert.ok(near(crop[1] + crop[3], 1, 1e-12), "and its top (the header)");
    } else {
      assert.ok(near(crop[0] * 2 + crop[2], 1, 1e-12), "a wider one loses its sides evenly");
    }
  }
  // the real screenshots (1600 x 722..744, 1917 x 1023) lose very little
  for (const aspect of [1600 / 744, 1600 / 722, 1917 / 1023]) {
    const { crop } = fitFor("websites", aspect, PLACEMENT);
    assert.ok(crop[2] * crop[3] > 0.85, `aspect ${aspect.toFixed(2)} keeps ${(crop[2] * crop[3] * 100).toFixed(0)}%`);
  }
});

test("each image is centred in its row, its name under it, inside the quad", () => {
  const { label, quad } = PLACEMENT;
  for (const category of ["packaging", "websites"]) {
    const { size } = fitFor(category, 1.5, PLACEMENT);
    const { image, label: name, group } = boxesFor(size, label);
    // the image is centred: as much wall above as below, in every row
    assert.deepEqual(image.slice(0, 2), [0, 0], `${category}: centred`);
    const top = image[1] + image[3];
    const bottom = name[1] - name[3];
    // the name fits in the room below the image, clear of the next row
    assert.ok(-bottom < 0.5, `${category}: name within its row`);
    assert.ok(near(-bottom * 2, group[1], 1e-12), "framing reaches the name");
    // the name directly under the image, after the gap
    assert.ok(near(image[1] - image[3] - (name[1] + name[3]), label.gap, 1e-12), `${category}: gap`);
    assert.equal(image[0], 0);
    assert.equal(name[0], 0, "centred under it");
    // inside the square's height (room between the rows) and the quad
    assert.ok(group[1] < 1, `${category}: fits its row`);
    assert.ok(top + 0.03 <= quad[1] / 2 && -bottom <= quad[1] / 2);
    assert.ok(image[2] + 0.03 <= quad[0] / 2 && name[2] <= quad[0] / 2, `${category}: fits the quad`);
  }
  // the same name size for both
  const a = boxesFor(fitFor("packaging", 1, PLACEMENT).size, label).label;
  const b = boxesFor(fitFor("websites", 2, PLACEMENT).size, label).label;
  assert.equal(a[2], b[2]);
  assert.equal(a[3], b[3]);
});

test("a selected project is framed from inside the tunnel", () => {
  for (const p of Object.values(PROFILES)) {
    assert.ok(FOCUS.nearest > 0.1 * 4, "well beyond the camera's near plane");
    assert.ok(p.size - FOCUS.clearance > FOCUS.nearest, "room to stand back");
    // only works close by can be hovered or opened, but those in view nearby can
    const reach = FOCUS.reach * (p.size / PROFILES.desktop.size);
    assert.ok(reach > p.size && reach < p.viewDistance / 2);
  }
  assert.ok(FOCUS.frameWidth < 1 && FOCUS.frameHeight < 1, "room around it");
  assert.ok(FOCUS.dim > 0.3 && FOCUS.dim < 1, "the others fade, but stay faintly in view");
  assert.ok(FOCUS.peek > 0 && FOCUS.peek < 0.5, "a little of each neighbour");
  assert.ok(FOCUS.widen >= 1 && FOCUS.widen < 1.5, "without a fisheye");
});

test("the wrap repeats projects, places and every pattern together", () => {
  for (const p of Object.values(PROFILES)) {
    for (const c of WORK_CATEGORIES) {
      const items = projectsFor(TUNNEL_PROJECTS, c.id);
      const layout = layoutOf(p, items);
      assert.ok(divides(TUNNEL.period, layout.wrap), "a whole number of periods");
      const blocks = layout.wrap / (layout.every * layout.spacing);
      assert.ok(near(blocks, Math.round(blocks), 1e-9), "whole blocks");
      const n = Math.round(blocks) * (layout.every + 1);
      assert.equal(n % items.length, 0, "whole rounds of the projects");
      for (const g of [0, 1, 5, 12]) {
        const a = placementAt(layout, g);
        const b = placementAt(layout, g + n);
        assert.equal(a.item, b.item);
        assert.equal(a.surface, b.surface);
        assert.ok(near(b.s - a.s, layout.wrap, 1e-9));
      }
      // the glows keep time with the works
      const { right, left } = rhythmOf(layout);
      for (const pl of placementsBetween(layout, 0, 200)) {
        const r = pl.surface === "right" ? right : left;
        const k = (pl.s - r.first) / r.spacing;
        assert.ok(near(k, Math.round(k), 1e-9), "a glow behind every work");
        assert.ok(divides(r.spacing, layout.wrap));
      }
    }
  }
});

test("each image sits flat on its wall, in its row, facing into the tunnel", () => {
  for (const p of Object.values(PROFILES)) {
    const path = pathFor(p);
    const layout = layoutOf(p, projectsFor(TUNNEL_PROJECTS, "websites"));
    for (const pl of placementsBetween(layout, 0, 200)) {
      const a = anchorAt(path, pl, pl.s, { size: p.size, inset: 0 });
      const c = path.centre(pl.s);
      const rel = [a.position[0] - c[0], a.position[1], a.position[2] - c[2]];
      assert.ok(near(Math.abs(dot(rel, path.right(pl.s))), p.size / 2, 1e-9), "on the wall");
      assert.ok(near(a.position[1], 0, 1e-12), "in its row, mid-wall");
      assert.ok(dot(a.normal, rel) < 0, "faces the centreline");
      // a right-handed frame: the image reads the right way round
      const n = cross(a.across, a.up);
      assert.ok(near(n[0], a.normal[0], 1e-12) && near(n[2], a.normal[2], 1e-12));
    }
  }
});

test("the category store follows the selection and ignores unknown ids", () => {
  const store = createCategoryStore();
  const seen = [];
  const stop = store.subscribe((id) => seen.push(id));
  store.set("websites");
  store.set("websites");
  store.set("posters");
  store.set("packaging");
  stop();
  store.set("websites");
  assert.deepEqual(seen, ["websites", "packaging"]);
  assert.equal(store.get(), "websites");
});
