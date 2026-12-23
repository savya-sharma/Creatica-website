import sharp from "sharp";
import { stat } from "fs/promises";
import path from "path";

// WebP copies of the hero scene's leaf atlas (public/hero-scene/bush), which
// bushes.js loads. The PNG originals are kept beside them.
//   - colour is lossy but high quality, and `exact` keeps the colour under the
//     transparent pixels, so filtering at the leaves' edges does not change;
//   - the alpha (the leaves' outline) is stored losslessly.
// The rock and other JPEG textures are left alone: re-encoding them as WebP
// saved little or made them larger.
// Run: node scripts/optimize-scene-textures.mjs
const DIR = path.resolve("public/hero-scene/bush");
const FILES = ["leaf_albedo.png", "leaf_albedo_512.png"];

for (const file of FILES) {
  const source = path.join(DIR, file);
  const target = source.replace(/\.png$/, ".webp");
  const before = (await stat(source)).size;
  const info = await sharp(source)
    .webp({ quality: 92, alphaQuality: 100, exact: true, smartSubsample: true, effort: 6 })
    .toFile(target);
  console.log(`${file} -> ${path.basename(target)} ${(before / 1024).toFixed(0)}KB -> ${(info.size / 1024).toFixed(0)}KB`);
}
