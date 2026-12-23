import { edit } from "./.tmp-edit.mjs";
edit("src/components/HeroFluid.jsx", [
[`import { whenGpuQuiet } from "@/lib/introLoader/gpuSettled";
`, `import { whenGpuQuiet } from "@/lib/introLoader/gpuSettled";
import { compileQuietly } from "@/lib/gpuCompile";
`],
[`    return gl.compileAsync(object, camera, scene).catch(() => {});`, `    return compileQuietly(gl, object, camera, scene).catch(() => {});`],
]);
edit("src/lib/stableFluid.js", [
[`  // thread on each link. compileAsync uses KHR_parallel_shader_compile where
  // available, so the driver compiles them all in the background instead.`,
`  // thread on each link. compileQuietly (gpuCompile.js) uses
  // KHR_parallel_shader_compile where available, so the driver compiles them
  // all in the background instead.`],
]);
