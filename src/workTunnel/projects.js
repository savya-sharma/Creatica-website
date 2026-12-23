import { workSlides } from "../carousel/workData.js";

// The tunnel gallery's projects: the studio's own work in public/ProjectsImg.
//
//   packaging-01..06  the packaging designs, in the order the carousel shows
//                     them (titles and backdrop crops from carousel/workData.js)
//   website-01..07    the website projects, in the order they were supplied
//
// Each project: { id, category, title, src, crop? }. `crop` (fractions of the
// image) trims a photographed backdrop so the artwork fills its cell; without
// it the whole image is shown. Images always keep their own shape.

const PACKAGING = workSlides
  .filter((slide) => /\/packaging-\d+\.webp$/.test(slide.src))
  .map((slide) => ({
    id: slide.src.match(/(packaging-\d+)\.webp$/)[1],
    category: "packaging",
    title: slide.title,
    src: slide.src,
    crop: slide.crop,
  }));

const WEBSITES = [
  "Dairy Machines India",
  "NorthArc Ventures",
  "Khushbu Aqua Cold",
  "Punjabi Dairy Delight",
  "Diamond Anmol",
  "Dahaman Energy",
  "Dostan Machines",
].map((title, i) => {
  const id = `website-${String(i + 1).padStart(2, "0")}`;
  return { id, category: "websites", title, src: `/ProjectsImg/${id}.webp` };
});

export const TUNNEL_PROJECTS = [...PACKAGING, ...WEBSITES];
