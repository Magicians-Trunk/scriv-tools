import { expect, it } from 'vite-plus/test';
import { gifFile } from '../../test/gif-file.ts';
import { jpegFile, ON_ITS_SIDE } from '../../test/jpeg-file.ts';
import { pngFile } from '../../test/png-file.ts';
import { textBytes } from '../project/files.ts';
import { ownSize } from './image-own-size.ts';

it('is the width and the height that the file gives', () => {
  expect(ownSize(pngFile(30, 20))).toEqual({ width: 30, height: 20 });
  expect(ownSize(textBytes(gifFile(30, 20)))).toEqual({ width: 30, height: 20 });
});

it('has its sides the other way round where the file turns the image on its side', () => {
  expect(ownSize(jpegFile(30, 20))).toEqual({ width: 30, height: 20 });
  expect(ownSize(jpegFile(30, 20, ON_ITS_SIDE))).toEqual({ width: 20, height: 30 });
});

it('is none for a file that gives no size', () => {
  expect(ownSize(textBytes('%PDF-1.4'))).toBeUndefined();
  expect(ownSize(textBytes(gifFile(0, 20)))).toBeUndefined();
  expect(ownSize(textBytes(gifFile(20, 0)))).toBeUndefined();
});
