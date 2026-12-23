# Rock textures (hero scene)

Photographed PBR texture sets from [Poly Haven](https://polyhaven.com), released
under **CC0** (public domain; no attribution required, credited here anyway):

| files        | source asset                                                              | authors                                      |
| ------------ | ------------------------------------------------------------------------- | -------------------------------------------- |
| `stone_*`    | [Rock Boulder Dry](https://polyhaven.com/a/rock_boulder_dry)              | Dimitrios Savva (photography), Rico Cilliers |
| `lichen_*`   | [Lichen Rock](https://polyhaven.com/a/lichen_rock)                        | Rico Cilliers                                |

Each set was repacked from the 1k downloads into three JPEGs, at 1024² (high
tier) and 512² (`_512`, low tier):

- `*_albedo` - the diffuse map (sRGB)
- `*_normal` - the OpenGL-convention normal map
- `*_orh` - packed linear data: R = ambient occlusion, G = roughness, B = height
  (displacement)

`src/hero-scene/rocks.js` projects them triplanar in world space and grades the
stone toward the scene's palette.
