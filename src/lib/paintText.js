// Draws an element's text into a 2D canvas exactly where the browser laid it out:
// every word measured with a Range, in its own computed font, letter spacing,
// case, colour, opacity and shadow, and clipped to the boxes that clip it in the
// DOM. For the effects that show a page's text in WebGL: the hero's vapor
// (hero-scene/vaporText.js) and the mouse fluid (fluidText.js).

// "rgba(40, 12, 52, 0.3) 0px 2px 30px, ..." -> [{ color, x, y, blur }]
function parseShadows(value) {
  if (!value || value === "none") return [];
  return value.split(/,(?![^(]*\))/).map((part) => {
    const color = part.match(/rgba?\([^)]*\)|#[0-9a-f]+|[a-z]+(?=\s|$)/i)?.[0] ?? "rgba(0,0,0,0.3)";
    const [x = 0, y = 0, blur = 0] = (part.replace(color, "").match(/-?[\d.]+px/g) ?? []).map(parseFloat);
    return { color, x, y, blur };
  });
}

function transformText(text, mode) {
  if (mode === "uppercase") return text.toUpperCase();
  if (mode === "lowercase") return text.toLowerCase();
  if (mode === "capitalize") return text.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return text;
}

/**
 * @param ctx - a 2D context, already scaled by dpr
 * @param {Element} el - its own opacity (and its ancestors') is left out
 * @param options.originX, originY - the canvas's top left, in viewport px
 * @returns {{ left: number, right: number }} the text's extent (px from originX)
 */
export function paintText(ctx, el, { originX, originY, dpr }) {
  let textLeft = Infinity;
  let textRight = -Infinity;
  const FAR = 4000; // shadows are cast from text drawn this far off-canvas

  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !node.data.trim()) continue;
    const cs = getComputedStyle(parent);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    let alpha = 1;
    for (let e = parent; e && e !== el; e = e.parentElement) alpha *= parseFloat(getComputedStyle(e).opacity) || 0;
    const shadows = parseShadows(cs.textShadow);
    // the DOM clips each word (and its shadow) to its mask box
    const clip = maskOf(parent, el)?.getBoundingClientRect();
    for (const match of node.data.matchAll(/\S+/g)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      const text = transformText(match[0], cs.textTransform);
      const m = ctx.measureText(text);
      const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
      const descent = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
      const tx = rect.left - originX;
      const ty = rect.top - originY + (rect.height - (ascent + descent)) / 2 + ascent;
      textLeft = Math.min(textLeft, tx);
      textRight = Math.max(textRight, tx + rect.width);
      ctx.save();
      if (clip) {
        ctx.beginPath();
        ctx.rect(clip.left - originX, clip.top - originY, clip.width, clip.height);
        ctx.clip();
      }
      ctx.globalAlpha = alpha;
      for (const s of shadows) {
        ctx.shadowColor = s.color;
        ctx.shadowBlur = s.blur * dpr;
        ctx.shadowOffsetX = (s.x + FAR) * dpr;
        ctx.shadowOffsetY = s.y * dpr;
        ctx.fillStyle = "#000";
        ctx.fillText(text, tx - FAR, ty);
      }
      ctx.shadowColor = "transparent";
      ctx.fillStyle = cs.color;
      ctx.fillText(text, tx, ty);
      ctx.restore();
    }
  }
  return { left: textLeft, right: textRight };
}

// the box a word is masked by: the nearest clipping element, within el
function maskOf(parent, el) {
  for (let e = parent; e && e !== el; e = e.parentElement) {
    const { overflow, display } = getComputedStyle(e);
    if (overflow !== "visible" && display !== "inline") return e;
  }
  return null;
}
