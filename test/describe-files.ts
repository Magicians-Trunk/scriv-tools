/**
 * Describes the files that a person saved in Scrivener, so that scriv-tools can make them: `node
 * test/describe-files.ts <folder> <name>` reads the folder, and writes
 * `fixtures/described/<name>.json`. `make-fixture.ts` makes the files from it. The saved files
 * themselves stay outside the repository.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describeFiles, DESCRIBED_FOLDER } from './described-files.ts';

const [folder, name] = process.argv.slice(2);
if (folder === undefined || name === undefined) {
  console.error('usage: describe-files.ts <folder> <name>');
  process.exit(1);
}
const files = fs
  .readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
  .map((file) => [file, new Uint8Array(fs.readFileSync(path.join(folder, file)))] as const);
const { looks, files: described } = describeFiles(files);
// One look, and one file, to a line.
const rows = (values: string[]) => values.map((value) => `    ${value}`).join(',\n');
const text = [
  '{',
  '  "looks": [',
  rows(looks.map((look) => JSON.stringify(look))),
  '  ],',
  '  "files": {',
  rows(
    Object.entries(described).map(
      ([file, held]) => `${JSON.stringify(file)}: ${JSON.stringify(held)}`,
    ),
  ),
  '  }',
  '}',
  '',
].join('\n');
fs.mkdirSync(DESCRIBED_FOLDER, { recursive: true });
fs.writeFileSync(path.join(DESCRIBED_FOLDER, `${name}.json`), text);
