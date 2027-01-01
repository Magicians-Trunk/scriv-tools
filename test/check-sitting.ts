/**
 * Checks what the second Scrivener sitting left in its folder:
 * `node test/check-sitting.ts <folder> [part...]`, with the folder that `make-sitting.ts` wrote, and
 * the letters of the parts to look at, or none for all. It names each output that is there
 * and whole, each that is missing, empty or not whole, each project that was not saved, and each output
 * that is not on the list, and changes nothing. It exits with 1 where one is not whole, not saved or not
 * on the list.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkSitting, ofParts, sittingReport } from './sitting-check.ts';
import { SECOND_SITTING } from './sitting-outputs.ts';
import { SITTING_PROJECTS } from './sitting-projects.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'scrivener-sitting');

const [folder, ...letters] = process.argv.slice(2);
if (folder === undefined) {
  throw new Error('Name the folder of the sitting: node test/check-sitting.ts <folder> [part...]');
}

/** The text of a file. */
const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), 'utf8');

const files = fs
  .readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
  .map((file) => file.split(path.sep).join('/'));
const built = new Map(
  SITTING_PROJECTS.map(({ name }) => [name, read(FIXTURES, `${name}.scriv`, `${name}.scrivx`)]),
);
const sitting = {
  files,
  read: (file: string) => read(folder, file),
  sizeOf: (file: string) => fs.statSync(path.join(folder, file)).size,
};
const found = ofParts(checkSitting(sitting, SECOND_SITTING, built), letters);
process.stdout.write(`${sittingReport(found).join('\n')}\n`);
if (
  found.unsaved.length > 0 ||
  found.unlisted.length > 0 ||
  found.parts.some(
    ({ missing, empty, incomplete }) => missing.length + empty.length + incomplete.length > 0,
  )
) {
  process.exitCode = 1;
}
