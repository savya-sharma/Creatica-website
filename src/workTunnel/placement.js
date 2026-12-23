// Where the projects hang, and how each image fills its place.
//
// Kept apart from the tunnel's geometry and camera: it only needs the path
// (path.js) and the walls' measurements (config.js).
//
// Places: the works hang centred on the walls' height. The composition is
// an exhibition's, and asymmetric: along the outer (right) wall, which the
// turn shows far round, works one after another with generous room between
// them - the room follows how many there are (gapFor); on the inner (left)
// wall, which hides all but a short stretch, one large work at a time.
//
// The tunnel never ends, so the selected category's projects repeat in order:
// placement g shows items[g % count]. Every placement has its own id
// ("<project>@<g>"), so each hung image can be found, hovered or selected on
// its own. `wrap` is a length after which projects, places and every surface
// pattern all repeat together: the gallery wraps on it without a seam.
//
// Positions are in virtual travel distance. The gallery renders around a
// wrapped position: subtract its `base` from s first (TunnelGallery.toLocal).

export const WALLS = ["right", "left"];
export const ROWS = ["middle"];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * The room between neighbouring images on the outer wall (squares) for
 * `count` projects: `spread` / count, held to [min, max] - more projects, a
 * smaller gap.
 */
export function gapFor(count, { spread = 4.8, min = 0.7, max = 1.2 } = {}) {
  return Math.min(max, Math.max(min, spread / Math.max(1, count)));
}

/**
 * The outer wall's spacing (world units), how many of its works go by for
 * each one on the inner wall (`every`), and the wrap it all repeats on.
 *   want    the ideal spacing: an image's width plus the gap
 *   sight   the inner wall's works are about this far apart - about as much
 *           of it as is in view - so one is nearly always there, and rarely
 *           two
 * The spacing is nudged (a few percent at most) so whole rounds of the
 * projects fit a whole number of periods exactly.
 */
export function spacingFor(count, { period, want, sight = 0 }) {
  const n = Math.max(1, count);
  const every = Math.max(2, Math.round(sight / want));
  const perBlock = every + 1; // placements a block: `every` outer, one inner
  const block = every; // spacings a block
  const cycle = (n / gcd(n, perBlock)) * block; // spacings until all repeats
  let best = null;
  for (let periods = 1; periods <= 16; periods++) {
    const cycles = Math.max(1, Math.round((period * periods) / (cycle * want)));
    const spacing = (period * periods) / (cycles * cycle);
    if (!best || Math.abs(spacing - want) < Math.abs(best.spacing - want) - 1e-9) best = { spacing, every, wrap: period * periods };
  }
  return best;
}

/**
 * The layout for `items`:
 *   square     the unit images are measured in (world units)
 *   period     the length every surface pattern repeats on
 *   first      squares from the entrance to the first work
 *   width      the images' width (squares)
 *   gap        the room between them: squares, or gapFor's options
 *   feature    the inner wall's works' scale
 *   sight      world units of the inner wall in view at once (spacingFor)
 */
export function layoutFor(items, { square, period, first = 2, width = 1, gap = {}, feature = 1.5, sight = 0 }) {
  const count = items.length;
  const room = typeof gap === "number" ? gap : gapFor(count, gap);
  const want = (width + room) * square;
  const fit = spacingFor(count, { period, want, sight });
  return { items, count, square, start: first * square, spacing: fit.spacing, every: fit.every, gap: room, feature, wrap: fit.wrap };
}

/**
 * Placement `g` (0, 1, 2, ...): its project, wall, distance and scale. The
 * tunnel goes in blocks of `every` works on the outer (right) wall, evenly
 * spaced, and one large work on the inner (left) wall, at the block's middle.
 */
export function placementAt(layout, g) {
  const { items, count, start, spacing, every, feature } = layout;
  if (!count || g < 0) return null;
  const item = items[g % count];
  const block = Math.floor(g / (every + 1));
  const j = g % (every + 1);
  const inner = j === every;
  return {
    id: `${item.id}@${g}`,
    index: g,
    item,
    surface: inner ? "left" : "right",
    row: "middle",
    s: start + (inner ? (block + 0.5) * every : block * every + j + 0.5) * spacing,
    height: 0, // centred on the wall's height
    scale: inner ? feature : 1,
  };
}

/** Every placement centred within [from, to] (virtual distance). */
export function placementsBetween(layout, from, to) {
  const { count, start, spacing, every } = layout;
  if (!count || to < from) return [];
  const length = every * spacing;
  const lo = Math.max(0, Math.floor((from - start) / length));
  const hi = Math.floor((to - start) / length);
  const out = [];
  for (let b = lo; b <= hi; b++) {
    for (let j = 0; j <= every; j++) {
      const placement = placementAt(layout, b * (every + 1) + j);
      if (placement.s >= from && placement.s <= to) out.push(placement);
    }
  }
  return out;
}

/** Where the glows go: each wall's first work and spacing (virtual distance). */
export function rhythmOf(layout) {
  const { start, spacing, every } = layout;
  return {
    right: { first: start + 0.5 * spacing, spacing },
    left: { first: start + 0.5 * every * spacing, spacing: every * spacing },
  };
}

/**
 * How an image of `aspect` (width / height) fills its place, in squares:
 *   packaging  a `fill` x `fill` square, covered: cropped evenly from the
 *              image's longer sides
 *   websites   one landscape frame for all of them, `wide` across and
 *              `screen` (width / height) in shape, so every row lines up;
 *              the image covers it unstretched - a wider one loses a sliver
 *              of each side, a taller one its bottom, keeping the top of the
 *              page (its header) in view
 * Returns `size`, the image's width and height (squares), and `crop`, the
 * part of the image shown: [x, y, width, height] in texture coordinates (y
 * up, as the GPU samples it).
 */
export function fitFor(category, aspect, { fill = 1, wide = 1, screen = 2 } = {}) {
  if (category === "websites") {
    const size = [wide, wide / screen];
    if (aspect >= screen) {
      const shown = screen / aspect; // the share of its width that fits
      return { size, crop: [(1 - shown) / 2, 0, shown, 1] };
    }
    const shown = aspect / screen; // the share of its height that fits
    return { size, crop: [0, 1 - shown, 1, shown] };
  }
  if (aspect >= 1) return { size: [fill, fill], crop: [(1 - 1 / aspect) / 2, 0, 1 / aspect, 1] };
  return { size: [fill, fill], crop: [0, (1 - aspect) / 2, 1, aspect] };
}

/**
 * An image and its name in their place (squares, from the place's centre,
 * y up): the image centred in its row - as much wall above it as below, in
 * every row - and the name under it after `gap`, in the room below. Each box
 * is [centre x, centre y, half width, half height]; `group` is what framing
 * it needs, about the image's centre: its width, and twice the reach of the
 * name below.
 */
export function boxesFor(size, { width, height, gap }) {
  const [w, h] = size;
  const reach = h / 2 + gap + height; // centre to the foot of the name
  return {
    image: [0, 0, w / 2, h / 2],
    label: [0, -(h / 2 + gap + height / 2), width / 2, height / 2],
    group: [w, reach * 2],
  };
}

/**
 * A placement's frame on the curved tunnel:
 *   position  its centre on its wall, `inset` into the tunnel
 *   normal    out of the wall, into the tunnel
 *   along     the direction of travel there
 *   up        world up
 *   across    the image's own right, as seen from inside the tunnel
 * `s` here is the drawn (local) distance, `base` already taken off.
 */
export function anchorAt(path, placement, s, { size, inset = 0.01 }) {
  const half = size / 2;
  const centre = path.centre(s);
  const along = path.tangent(s);
  const right = path.right(s);
  const side = placement.surface === "right" ? 1 : -1;
  const offset = half - inset;
  const position = [centre[0] + right[0] * offset * side, placement.height, centre[2] + right[2] * offset * side];
  const normal = [-right[0] * side, 0, -right[2] * side];
  // facing the wall from inside, its right-hand side points along the
  // tunnel on the left wall, back down it on the right wall
  const across = [along[0] * -side, 0, along[2] * -side];
  return { position, normal, along, up: [0, 1, 0], across };
}
