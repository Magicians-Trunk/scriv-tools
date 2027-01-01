/** A GIF file made up for a test, as text: the part of one that says its size. */

/** The most points on a side that one letter of text holds. */
const MOST = 127;

/**
 * A GIF file's start, which a fixture takes as text.
 *
 * @param width - Its width, in pixels, up to 127.
 * @param height - Its height, in pixels, up to 127.
 */
export function gifFile(width: number, height: number): string {
  if (Math.max(width, height) > MOST) {
    throw new Error(`A test's GIF file has sides of ${MOST} pixels or fewer.`);
  }
  return `GIF89a${String.fromCodePoint(width, 0, height, 0)}`;
}
