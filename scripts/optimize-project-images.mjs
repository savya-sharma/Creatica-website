import sharp from "sharp";
import { mkdir, readdir, stat, writeFile } from "fs/promises";
import path from "path";

// Smaller copies of the project images in public/ProjectsImg, for places that
// never show them at full size:
//   - the Work tunnel (workTunnel/TunnelGallery.js) draws each one into a
//     768px (desktop) or 512px (phone) texture, so decoding a 1254-1917px
//     original there is wasted work on the main thread;
//   - the home page's packaging row (PackagingWave.jsx) picks one through
//     srcset.
// The originals stay where they are; the copies go to public/ProjectsImg/sized
// as <name>-<width>.webp, the longest side at most <width> (never enlarged).
// 1024 leaves the tunnel's 768px texture room for a backdrop crop (packaging
// crops keep >= 0.84 of each side); 640 does the same for the 512px one.
// Their sizes are listed in src/data/projectImageSizes.json (lib/projectImages.js
// reads it for srcset).
// Run: node scripts/optimize-project-images.mjs
const DIR = path.resolve("public/ProjectsImg");
const OUT = path.join(DIR, "sized");
const WIDTHS = [640, 1024];
const QUALITY = 82;

await mkdir(OUT, { recursive: true });
const files = (await readdir(DIR)).filter((f) => /^(packaging|website)-\d+\.webp$/.test(f));

const manifest = {};
let before = 0;
let after = 0;
for (const file of files) {
  const source = path.join(DIR, file);
  const size = (await stat(source)).size;
  const name = file.replace(/\.webp$/, "");
  const { width: w, height: h } = await sharp(source).metadata();
  manifest[name] = { width: w, height: h, sized: {} };
  for (const width of WIDTHS) {
    const target = path.join(OUT, `${name}-${width}.webp`);
    const info = await sharp(source)
      .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
      .webp({ quality: QUALITY, effort: 6 })
      .toFile(target);
    manifest[name].sized[width] = [info.width, info.height];
    before += size;
    after += info.size;
    console.log(`${file} -> sized/${name}-${width}.webp ${info.width}x${info.height} ${(size / 1024).toFixed(0)}KB -> ${(info.size / 1024).toFixed(0)}KB`);
  }
}
console.log(`total ${(before / 1024).toFixed(0)}KB (originals, once per width) -> ${(after / 1024).toFixed(0)}KB`);
await writeFile(path.resolve("src/data/projectImageSizes.json"), JSON.stringify(manifest, null, 2) + "\n");
