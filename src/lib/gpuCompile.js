// Waiting on the GPU without holding the main thread.
//
// Asking a WebGL context for an answer (a program's status, its uniforms) waits
// until the browser's GPU process has got through everything asked before it -
// and on a cold start that process is busy for a second or more (setting
// itself up, painting the page). A fence, looked at between tasks, is never
// waited on: once it has passed, the GPU has caught up and an answer is quick.

const GPU_WAIT_MS = 1500; // the longest gpuFinished() waits at once

/**
 * Resolves once the GPU has done all it was asked so far (or after
 * GPU_WAIT_MS, or at once where fences aren't available).
 * @param {WebGL2RenderingContext} gl
 */
export function gpuFinished(gl) {
  const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve();
  gl.flush();
  const started = performance.now();
  return new Promise((resolve) => {
    const look = () => {
      if (gl.isContextLost() || performance.now() - started > GPU_WAIT_MS || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
        if (!gl.isContextLost()) gl.deleteSync(sync);
        resolve();
      } else setTimeout(look, 4);
    };
    setTimeout(look, 0);
  });
}

/**
 * renderer.compileAsync(), without its one stall: three.js asks each program
 * whether it is ready every 10 ms, and each asking waits on the GPU (above).
 * Here a program is asked only once the GPU has caught up. Programs are set up
 * for the render target current at the call, as with compileAsync.
 * @param {import("three").WebGLRenderer} renderer
 * @param {import("three").Object3D} object
 * @param {import("three").Camera} camera
 * @param {import("three").Object3D | null} [targetScene]
 * @returns {Promise<import("three").Object3D>}
 */
export function compileQuietly(renderer, object, camera, targetScene = null) {
  let materials;
  try {
    materials = renderer.compile(object, camera, targetScene);
  } catch (error) {
    return Promise.reject(error);
  }
  const gl = renderer.getContext();
  return new Promise((resolve) => {
    const look = async () => {
      await gpuFinished(gl);
      if (!gl.isContextLost()) {
        for (const material of materials) {
          const program = renderer.properties.get(material).currentProgram;
          if (program === undefined || program.isReady()) materials.delete(material);
        }
      }
      if (gl.isContextLost() || materials.size === 0) resolve(object);
      else setTimeout(look, 10);
    };
    look();
  });
}
