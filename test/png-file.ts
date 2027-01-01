/** A PNG file made up for a test: the part of one that says its size. */

/** Where a PNG file's width is, and its height after it, each a big-endian number of four bytes. */
const WIDTH_AT = 16;
const HEIGHT_AT = 20;

/**
 * A PNG file's start, its signature and header chunk.
 *
 * @param width - Its width, in pixels.
 * @param height - Its height, in pixels.
 */
export function pngFile(width: number, height: number): Uint8Array {
  const header = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(header);
  header.writeUInt32BE(width, WIDTH_AT);
  header.writeUInt32BE(height, HEIGHT_AT);
  return new Uint8Array(header);
}
