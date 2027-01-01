/** Media files made up for the fixtures: a picture, a page and a web page, each as small as it can be. */
import { textBytes } from '../src/project/files.ts';
import { stripedPng } from './sitting-image.ts';

/** The width of the smallest row that `stripedPng` writes: a byte of pixels. */
const PNG_WIDTH = 8;

/** A JPEG file's segments: one grey pixel, by a table of one quantity and two codes. */
const JPEG = [
  // The start of the picture.
  'ffd8',
  // The quantities: 1 for each of the 64 places.
  `ffdb004300${'01'.repeat(64)}`,
  // The frame: 8 bits, one row of one pixel, in one channel.
  'ffc0000b080001000101011100',
  // The code of the block's first value, then the code of its rest: each has the one bit 0.
  `ffc400140001${'00'.repeat(15)}00`,
  `ffc400141001${'00'.repeat(15)}00`,
  // The scan, its bits 0 and 0 with ones after them, and the end of the picture.
  'ffda0008010100003f003fffd9',
];

/** The smallest JPEG file: one grey pixel. */
const jpegFile = () => new Uint8Array(Buffer.from(JPEG.join(''), 'hex'));

/** A PDF of one blank page, where its cross-reference table gives each object's offset. */
export function blankPdf(): string {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  const start = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table.join('')}`;
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

/** The smallest web archive: a page of one word. */
const webArchive = () =>
  textBytes(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0"><dict><key>WebMainResource</key><dict>',
      `<key>WebResourceData</key><data>${Buffer.from('<p>Example</p>').toString('base64')}</data>`,
      '<key>WebResourceMIMEType</key><string>text/html</string>',
      '<key>WebResourceTextEncodingName</key><string>UTF-8</string>',
      '<key>WebResourceURL</key><string>https://example.com</string>',
      '</dict></dict></plist>',
      '',
    ].join('\n'),
  );

/** What makes the media file of each extension. */
export const MEDIA_FILES: Readonly<Record<string, () => Uint8Array>> = {
  jpg: jpegFile,
  pdf: () => textBytes(blankPdf()),
  png: () => stripedPng(PNG_WIDTH, 1),
  webarchive: webArchive,
};
