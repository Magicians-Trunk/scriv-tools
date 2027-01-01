/**
 * Writes the fixtures that scriv-tools makes, or the ones named: `node test/make-fixture.ts
 * <folder> [<name>.scriv ...]`. `made-fixtures.ts` lists them. With `test/fixtures` as the folder it
 * makes the committed ones again. With another, it makes projects for Scrivener to compile.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MADE_FIXTURES } from './made-fixtures.ts';

/** The files that the target holds from the last time, by their paths in it. */
const filesIn = (target: string) =>
  fs
    .readdirSync(target, { recursive: true, encoding: 'utf8' })
    .filter((file) => !file.endsWith('.md') && fs.statSync(path.join(target, file)).isFile());

const [folder, ...named] = process.argv.slice(2);
const names = named.length > 0 ? named : [...MADE_FIXTURES.keys()];
if (folder === undefined || names.some((name) => !MADE_FIXTURES.has(name))) {
  console.error(`usage: make-fixture.ts <folder> [${[...MADE_FIXTURES.keys()].join(' | ')}]`);
  process.exit(1);
}
for (const name of names) {
  const target = path.join(folder, name);
  // A folder can hold Markdown that Scrivener compiled, which stays.
  for (const file of fs.existsSync(target) ? filesIn(target) : []) {
    fs.rmSync(path.join(target, file));
  }
  for (const [file, bytes] of await MADE_FIXTURES.get(name)!()) {
    const full = path.join(target, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, bytes);
  }
  process.stdout.write(`${target}\n`);
}
