import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { memoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { isProjectFile } from './project-names.ts';

const PACKAGE = path.join(import.meta.dirname, '..', '..');
const FIXTURES = path.join(PACKAGE, 'test', 'fixtures');
const REPOSITORY = path.join(PACKAGE, '..', '..');

/** The docs projects two folders up, at a repository's root. A copy of this package alone has none. */
const repositoryDocs = fs
  .readdirSync(REPOSITORY)
  .filter((name) => name.endsWith('.scriv'))
  .map((name) => path.join(REPOSITORY, name));

const projects = [
  ...fs
    .readdirSync(FIXTURES)
    .filter((name) => name.endsWith('.scriv'))
    .map((name) => path.join(FIXTURES, name)),
  path.join(PACKAGE, 'ScrivTools.scriv'),
  ...repositoryDocs,
];

/**
 * The device that a project's file names. What this repository commits is what the test is about, so
 * it reads that one file of each project, and no other.
 */
async function deviceOf(dir: string): Promise<string> {
  const file = path.join(dir, fs.readdirSync(dir).find(isProjectFile)!);
  const files = memoryFiles([[file, new Uint8Array(fs.readFileSync(file))]]);
  return (await openInMemory(file, files)).device;
}

describe('the projects this repository publishes, as its pre-commit step leaves them', () => {
  it('say they were saved on Mac, naming no machine', async () => {
    const named: string[] = [];
    for (const dir of projects) {
      const device = await deviceOf(dir);
      if (device !== 'Mac') {
        named.push(`${path.relative(PACKAGE, dir)} says Device="${device}"`);
      }
    }
    expect(named, 'Every project here says Device="Mac"').toEqual([]);
  });
});
