/** The size of an image itself, from the bytes of its file. */
import { imageSize } from 'image-size';
import type { Size } from '../edit/picture-size.ts';

/** The first Exif orientation that turns an image on its side. Each one after it does too. */
const ON_ITS_SIDE = 5;

/**
 * The width and the height of an image, as a person sees it: a photo that its file turns on its side
 * has its sides the other way round.
 *
 * @param bytes - The bytes of its file.
 * @returns Its size in pixels. None where the bytes give no size, such as those of a PDF.
 */
export function ownSize(bytes: Uint8Array): Size | undefined {
  try {
    const { width, height, orientation = 1 } = imageSize(bytes);
    if (width === 0 || height === 0) {
      return undefined;
    }
    return orientation < ON_ITS_SIDE ? { width, height } : { width: height, height: width };
  } catch {
    return undefined;
  }
}
