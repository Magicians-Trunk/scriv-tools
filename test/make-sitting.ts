/**
 * Writes the projects of the second Scrivener sitting to a new folder:
 * `node test/make-sitting.ts <folder>`. Beside them goes a folder for the outputs of each part. It
 * refuses a folder that is there. `make-fixture.ts` writes the committed projects.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { sittingFiles } from './made-fixtures.ts';
import { SECOND_SITTING } from './sitting-outputs.ts';
import { SITTING_PROJECTS } from './sitting-projects.ts';

const [folder] = process.argv.slice(2);
if (folder === undefined) {
  console.error('usage: make-sitting.ts <folder>');
  process.exit(1);
}
// Fails where the folder is there, so a second run never writes over what a sitting saved.
fs.mkdirSync(folder);
for (const file of SECOND_SITTING.flatMap(({ outputs }) => outputs.map((each) => each.file))) {
  fs.mkdirSync(path.join(folder, 'outputs', path.dirname(file)), { recursive: true });
}
const opened = new Set(SECOND_SITTING.map(({ project }) => project));
for (const project of SITTING_PROJECTS.filter(({ name }) => opened.has(name))) {
  const target = path.join(folder, `${project.name}.scriv`);
  for (const [file, bytes] of await sittingFiles(project)) {
    fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
    fs.writeFileSync(path.join(target, file), bytes);
  }
  process.stdout.write(`${target}\n`);
}
