# Shrub textures (hero scene)

Photographed textures from [Poly Haven](https://polyhaven.com), released under
**CC0** (public domain; no attribution required, credited here anyway):

| files    | source asset                                                       | authors                                                       |
| -------- | ------------------------------------------------------------------ | ------------------------------------------------------------- |
| `leaf_*` | [Shrub 04](https://polyhaven.com/a/shrub_04)                       | Rico Cilliers                                                 |
| `bark_*` | [Wild Rooibos Bush](https://polyhaven.com/a/wild_rooibos_bush)     | James Ray Cock (modelling), Jenelle van Heerden (photography) |

- `leaf_albedo.png` - eight single leaves cut from the Shrub 04 leaf atlas and
  repacked into a 4 x 2 grid (256 x 512 cells, stalk at the bottom of each),
  with the photographed cut-out mask as alpha and colour bled into the
  transparent margin (so mip levels never fringe dark). 1024² (high tier) and
  512² (`_512`, low tier).
- `leaf_normal.jpg` - the matching OpenGL-convention normal map, same layout.
- `bark_albedo.jpg`, `bark_normal.jpg` - the bark strip of the Wild Rooibos
  Bush atlas (128 x 512), tiled along the branches.

`src/hero-scene/bushes.js` grows the shrubs' wood procedurally, places these
leaves along it, and recolours them to the scene's palette by their own
luminance (the veins, edges and blemishes stay photographed).
