import SIZES from "@/data/projectImageSizes.json";

// The smaller copies of the project images (scripts/optimize-project-images.mjs):
// public/ProjectsImg/sized/<name>-<width>.webp, the longest side at most
// <width>. Images without copies are used as they are.

const nameOf = (src) => src?.match(/\/ProjectsImg\/([^/]+)\.webp$/)?.[1];

/**
 * The smallest copy whose longest side is at least `longest` px (the original
 * when none is), so a texture or picture of that size loses nothing.
 */
export function projectImageFor(src, longest) {
  const entry = SIZES[nameOf(src)];
  if (!entry) return src;
  for (const [width, [w, h]] of Object.entries(entry.sized).sort((a, b) => a[0] - b[0])) {
    if (Math.max(w, h) >= longest) return src.replace(/([^/]+)\.webp$/, `sized/$1-${width}.webp`);
  }
  return src;
}

/** A srcset of the copies and the original, by their real widths ("" without copies). */
export function projectSrcSet(src) {
  const entry = SIZES[nameOf(src)];
  if (!entry) return "";
  const sized = Object.entries(entry.sized)
    .sort((a, b) => a[0] - b[0])
    .map(([width, [w]]) => `${src.replace(/([^/]+)\.webp$/, `sized/$1-${width}.webp`)} ${w}w`);
  return [...sized, `${src} ${entry.width}w`].join(", ");
}
