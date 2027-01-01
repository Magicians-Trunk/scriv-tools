/** A JPEG file made up for a test: the parts of one that say its size and which way up it is. */

/** A number as the two bytes that a JPEG file has it in. */
const twoBytes = (value: number) => value.toString(16).padStart(4, '0');

/** The Exif orientation of an image that is the right way up, and of one that lies on its side. */
const UPRIGHT = 1;
export const ON_ITS_SIDE = 6;

/**
 * A JPEG file's start: its Exif orientation, then its size.
 *
 * @param width - Its width, in pixels.
 * @param height - Its height, in pixels.
 * @param orientation - Its Exif orientation.
 */
export const jpegFile = (width: number, height: number, orientation = UPRIGHT): Uint8Array =>
  new Uint8Array(
    Buffer.from(
      [
        'ffd8',
        // The Exif block, with the orientation as its one field.
        'ffe10022457869660000',
        `4d4d002a0000000800010112000300000001${twoBytes(orientation)}000000000000`,
        // The start of the frame, with the size.
        `ffc0001108${twoBytes(height)}${twoBytes(width)}03012200021101031101`,
      ].join(''),
      'hex',
    ),
  );
