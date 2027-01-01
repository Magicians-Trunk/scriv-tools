/**
 * The library's disk, `src/project/local-files.ts`, on the real disk of this computer, in a
 * temporary folder of its own. The tests run it on a disk in memory, so only this check shows what
 * the system itself does: a file written whole is in place with no temporary file beside it, its
 * folder syncs, and a project saved on the disk is the project saved in memory.
 *
 * It must show: each write leaves the new bytes and nothing else, and a save of a fixture project on
 * the disk writes each file that the same save in memory writes, byte for byte, and removes each
 * file that it removes. The project file's ModID alone differs, as each save gives it a new one.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkFolder } from '@magicians/config/vitest/live-check';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../test/fixture.ts';
import { compileModel } from '../src/compile/compile.ts';
import { projectDocuments } from '../src/document/document.ts';
import { insertParagraphs } from '../src/edit/edit.ts';
import { syncFolder, writeFileWhole } from '../src/project/local-files.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import { openProject } from '../src/project/open-project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';

/** A file's bytes as text, with the new ModID that each save gives the project file taken out. */
const alike = (bytes: Uint8Array) =>
  Buffer.from(bytes)
    .toString('latin1')
    .replace(/ ModID="[^"]*"/u, '');

/** When both saves say they were made, so that the files they stamp are alike. */
const NOW = new Date(Date.UTC(2026, 11, 5, 12));

/** Adds a paragraph to the item A's text and saves the project. */
async function edit(project: Project) {
  const document = await projectDocuments(project.dir, project.files).promises.text('A');
  await insertParagraphs(project, document, 1, [{ text: 'two' }]);
  await saveProject(project, { documents: new Map([['A', { content: document }]]), now: NOW });
}

describe('the library on the real disk', () => {
  it('writes a file whole, leaves no temporary file, and syncs its folder', () => {
    const dir = checkFolder('scriv-tools-disk-');
    const file = path.join(dir, 'a.rtf');
    fs.writeFileSync(file, 'old');
    writeFileWhole(file, new TextEncoder().encode('new'));
    writeFileWhole(path.join(dir, 'b.md'), 'text');
    syncFolder(dir);
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
    expect(fs.readdirSync(dir).toSorted()).toEqual(['a.rtf', 'b.md']);
  });

  it('saves a project on the disk as it saves the same project in memory', async () => {
    const { dir: held, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const dir = path.join(checkFolder('scriv-tools-disk-'), 'Fixture.scriv');
    const onDisk = (file: string) => path.join(dir, path.relative(held, file));
    for (const [file, bytes] of files.all()) {
      fs.mkdirSync(path.dirname(onDisk(file)), { recursive: true });
      fs.writeFileSync(onDisk(file), bytes);
    }
    files.takeChanges();
    await edit(await openInMemory(held, files));
    await edit(await openProject(dir));
    expect(await compileModel(await readModel(await openProject(dir)))).toContain('two');
    const { written, removed } = files.takeChanges();
    expect(written.size).toBeGreaterThan(0);
    const differing = [...written]
      .filter(([file, bytes]) => alike(bytes) !== alike(fs.readFileSync(onDisk(file))))
      .map(([file]) => file);
    expect(differing).toEqual([]);
    expect([...removed].filter((file) => fs.existsSync(onDisk(file)))).toEqual([]);
  });
});
