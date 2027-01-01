/** The warning of the files that a command read from outside the project. */
import { expect, it } from 'vite-plus/test';
import { memoryFiles } from '../project/memory-files.ts';
import { outsidePictures } from './outside-pictures.ts';

it('names each file once, and says nothing where no file came from outside', () => {
  const taken = new Set(['/a.png', '/b.png']);
  const reads = memoryFiles().promises;
  const files = memoryFiles([], [], {
    read: (file) => reads.readFile(file),
    outside: { reads, taken },
  });
  expect(outsidePictures({ files }, { files }, { files: memoryFiles() })).toEqual([
    'The command read files from outside the project: /a.png, /b.png.',
  ]);
  expect(outsidePictures({ files: memoryFiles() })).toEqual([]);
});
