/** The picture of the sitting: a PNG file that is the same on every machine. */
import { crc32, deflateSync } from 'node:zlib';

/** What each PNG file starts with. */
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The bytes that a chunk has beside its data: its length, its name and its checksum. */
const CHUNK_FRAME = 12;
/** Where a chunk's name is, and its data after it. */
const NAME_AT = 4;
const DATA_AT = 8;

/** One chunk of a PNG file. */
function chunk(name: string, data: Uint8Array): Buffer {
  const bytes = Buffer.alloc(data.length + CHUNK_FRAME);
  bytes.writeUInt32BE(data.length, 0);
  bytes.write(name, NAME_AT, 'latin1');
  bytes.set(data, DATA_AT);
  bytes.writeUInt32BE(crc32(bytes.subarray(NAME_AT, DATA_AT + data.length)), DATA_AT + data.length);
  return bytes;
}

/**
 * A whole PNG file of grey stripes, one bit to the pixel. It is stored with no compression, so that
 * each version of zlib writes the same bytes.
 *
 * @param width - Its width in pixels, a multiple of 8.
 * @param height - Its height in pixels.
 */
export function stripedPng(width: number, height: number): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, NAME_AT);
  header[DATA_AT] = 1;
  const row = [0, ...Array.from({ length: width / 8 }, () => 0xf0)];
  const rows = Uint8Array.from(Array.from({ length: height }, () => row).flat());
  return Buffer.concat([
    Uint8Array.from(SIGNATURE),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 0 })),
    chunk('IEND', new Uint8Array()),
  ]);
}
