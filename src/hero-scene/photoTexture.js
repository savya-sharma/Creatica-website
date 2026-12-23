// The scene's photographed maps (rocks.js, bushes.js), decoded off the main
// thread where the browser can.
//
// three.js uploads an <img> without colour conversion and flipped, which makes
// the browser decode it again, synchronously, inside the upload: ~100 ms on
// the main thread for each 1024px map. An ImageBitmap decoded the same way
// (flipped, unpremultiplied, unconverted) is decoded in the background and
// uploads as it is - the same pixels. Used only where a small test shows the
// browser really flips at decode (older Safari ignored the option); elsewhere
// three's own loader, as before. Opaque maps only: for maps with alpha the
// premultiply option cannot be checked the same way.
import * as THREE from "three";

const OPTIONS = { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" };

let flips = null;

function flipsAtDecode() {
  flips ??= (async () => {
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return false;
    try {
      // red over blue: flipped, blue is on top
      const data = new ImageData(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), 1, 2);
      const bitmap = await createImageBitmap(data, OPTIONS);
      const context = new OffscreenCanvas(1, 2).getContext("2d");
      context.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      const [r, , b] = context.getImageData(0, 0, 1, 1).data;
      return r === 0 && b === 255;
    } catch {
      return false;
    }
  })();
  return flips;
}

/** An opaque photographed map as a texture (as TextureLoader.loadAsync would give it). */
export async function loadPhotoTexture(url) {
  if (!(await flipsAtDecode())) return new THREE.TextureLoader().loadAsync(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const bitmap = await createImageBitmap(await response.blob(), OPTIONS);
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false; // (flipped already, as it was decoded)
  return texture;
}
