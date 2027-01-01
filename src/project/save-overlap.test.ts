import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { heldCalls, withOwn } from '../../test/held-calls.ts';
import { heldCall } from '../../test/held-call.ts';
import { setItem } from '../binder/binder-edit.ts';
import { renameFormat } from '../compile/format-naming.ts';
import { listFormats, projectFormatFile } from '../compile/compile-format.ts';
import { projectDocuments } from '../document/document.ts';
import { insertParagraphs } from '../edit/edit.ts';
import { readTextAsync, textBytes, utf8Text } from './files.ts';
import { openProject } from './open-project.ts';
import { flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import {
  addSnapshot,
  readSnapshots,
  snapshotFile,
  snapshotText,
  takeSnapshot,
} from './snapshots.ts';

const TAKEN = '2026-11-12 09:30:00 -0500';
const LATER = '2026-11-13 09:30:00 -0500';

/** The project of each test: two items with text. */
const made = () =>
  fixtureFiles({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two' },
    ],
  });

/**
 * The project opened from a file system in memory, whose writes wait once `hold` is called until
 * `letGo`. `reached` settles as the first write waits.
 */
async function slow() {
  const { dir, files } = made();
  const calls = await heldCalls(files.all());
  const gate = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  let holds = false;
  const fileSystem = withOwn<FileCalls>(calls, {
    rename: async (from: string, to: string) => {
      if (holds) {
        reached.resolve();
        await gate.promise;
      }
      await calls.rename(from, to);
    },
  });
  return {
    dir,
    calls,
    project: await openProject(dir, fileSystem),
    hold: () => {
      holds = true;
    },
    reached: reached.promise,
    letGo: () => gate.resolve(),
  };
}

const itemOf = (project: Project, id: string) =>
  flatten(project.binder).find((item) => item.id === id)!;

/** The titles of a project's items with text, as its files hold them. */
const titlesOf = (project: Project) => ['A', 'B'].map((id) => itemOf(project, id).title);

/** A change that puts a paragraph after an item's text. */
async function typed(project: Project, id: string, text: string) {
  const document = await projectDocuments(project.dir, project.files).promises.text(id);
  await insertParagraphs(project, document, 1, [{ text }]);
  return { documents: new Map([[id, { content: document }]]) };
}

const textOf = async (project: Project, id: string) =>
  (await projectDocuments(project.dir, project.files).promises.text(id)).paragraphs
    .map(({ content }) => content.map((run) => ('text' in run ? run.text : '')).join(''))
    .filter((line) => line !== '');

describe('an edit made while a save writes to the file system', () => {
  it('is not in that save, and the next save writes it whole', async () => {
    const { dir, calls, project, hold, reached, letGo } = await slow();
    hold();
    setItem(project, itemOf(project, 'A'), { title: 'First' });
    const saving = saveProject(project);
    await reached;
    setItem(project, itemOf(project, 'A'), { title: 'Second' });
    setItem(project, itemOf(project, 'B'), { title: 'Also' });
    letGo();
    await saving;
    expect(titlesOf(await openProject(dir, calls))).toEqual(['First', 'B']);
    expect(titlesOf(project)).toEqual(['Second', 'Also']);
    await saveProject(project);
    expect(titlesOf(await openProject(dir, calls))).toEqual(['Second', 'Also']);
  });

  it('keeps what it writes in the files in memory for the next save', async () => {
    const { dir, calls, project, hold, reached, letGo } = await slow();
    const extra = path.join(dir, 'Files', 'Data', 'B', 'extra.txt');
    const content = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    hold();
    const saving = saveProject(project, await typed(project, 'A', 'by the save'));
    await reached;
    await project.files.writeAll([[extra, textBytes('extra')]]);
    await project.files.writeAll([[content, textBytes('{\\rtf1 by the edit}')]]);
    letGo();
    await saving;
    expect(await calls.readFile(content, 'utf8')).toContain('by the save');
    expect(await readTextAsync(project.files.promises, content)).toBe('{\\rtf1 by the edit}');
    expect([...project.files.takeChanges().written.keys()]).toEqual([extra, content]);
  });

  it('that deletes an item still takes its files with the next save', async () => {
    const { dir, calls, project, hold, reached, letGo } = await slow();
    const content = path.join(dir, 'Files', 'Data', 'B', 'content.rtf');
    hold();
    setItem(project, itemOf(project, 'A'), { title: 'First' });
    const saving = saveProject(project);
    await reached;
    for (const { children } of [{ children: project.binder }, ...flatten(project.binder)]) {
      const at = children.findIndex(({ id }) => id === 'B');
      children.splice(at, at < 0 ? 0 : 1);
    }
    letGo();
    await saving;
    expect(await calls.readFile(content, 'utf8')).toContain('two');
    expect((await saveProject(project)).removed).toContain(content);
    await expect(calls.stat(content)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('that names a format again has the next save remove the file this one wrote', async () => {
    const { calls, project, hold, reached, letGo } = await slow();
    const format = (await listFormats(project))[0];
    expect(format).toBeDefined();
    await renameFormat(project, format!, 'Second name');
    hold();
    const saving = saveProject(project, { formats: [format!] });
    await reached;
    await renameFormat(project, format!, 'Third name');
    letGo();
    await saving;
    await calls.stat(projectFormatFile(project, 'Second name'));
    await saveProject(project, { formats: [format!] });
    await calls.stat(projectFormatFile(project, 'Third name'));
    await expect(calls.stat(projectFormatFile(project, 'Second name'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(format!.renamedFrom).toBeUndefined();
  });

  it('stays whole when the save then fails, as does what an earlier call wrote', async () => {
    const { dir, files } = made();
    const calls = await heldCalls(files.all());
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    const opening = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const project = await openProject(
      dir,
      withOwn<FileCalls>(calls, {
        rename: async () => {
          opening.resolve();
          await gate.promise;
          throw full;
        },
      }),
    );
    const inA = (name: string) => path.join(dir, 'Files', 'Data', 'A', name);
    await project.files.writeAll([[inA('one.txt'), textBytes('earlier')]]);
    await project.files.writeAll([[inA('two.txt'), textBytes('earlier')]]);
    const saving = saveProject(project);
    await opening.promise;
    await project.files.writeAll([[inA('two.txt'), textBytes('the edit')]]);
    gate.resolve();
    await expect(saving).rejects.toBe(full);
    const { written } = project.files.takeChanges();
    expect(new Map([...written].map(([file, bytes]) => [file, utf8Text(bytes).text]))).toEqual(
      new Map([
        [inA('one.txt'), 'earlier'],
        [inA('two.txt'), 'the edit'],
      ]),
    );
  });
});

describe('an edit made while a save reads the snapshots', () => {
  it('is not in that save at all, its title and its text alike', async () => {
    const { dir, files } = made();
    const project = await openInMemory(dir, files);
    const { content } = (await typed(project, 'A', 'by the save')).documents.get('A')!;
    const change = { documents: new Map([['A', { content, snapshot: 'Before' }]]) };
    const { reached, letGo } = heldCall(files, 'stat', path.join(dir, 'Snapshots', 'A.snapshots'));
    const saving = saveProject(project, change);
    await reached;
    setItem(project, itemOf(project, 'A'), { title: 'Edited' });
    await insertParagraphs(project, content, 1, [{ text: 'by the edit' }]);
    letGo();
    await saving;
    const saved = await openInMemory(dir, files);
    expect(itemOf(saved, 'A').title).toBe('A');
    expect(await textOf(saved, 'A')).toEqual(['one', 'by the save']);
    const [taken] = await readSnapshots(dir, 'A', files.promises);
    expect(await snapshotText(dir, 'A', taken!, files.promises)).not.toContain('by the save');
    await saveProject(project, change);
    const next = await openInMemory(dir, files);
    expect(itemOf(next, 'A').title).toBe('Edited');
    expect(await textOf(next, 'A')).toEqual(['one', 'by the edit', 'by the save']);
  });
});

describe('work on one project that overlaps', () => {
  it('saves in the order asked, so the last text asked is the one that stays', async () => {
    const { dir, calls, project, hold, reached, letGo } = await slow();
    const first = await typed(project, 'A', 'changed');
    const back = new Map([
      ['A', { content: await projectDocuments(project.dir, project.files).promises.text('A') }],
    ]);
    hold();
    const saving = saveProject(project, first);
    await reached;
    const again = saveProject(project, { documents: back });
    letGo();
    await Promise.all([saving, again]);
    expect(await textOf(await openProject(dir, calls), 'A')).toEqual(['one']);
    expect(await textOf(project, 'A')).toEqual(['one']);
  });

  it('keeps each snapshot of one item taken or added at once', async () => {
    const { dir, files } = made();
    await Promise.all([
      addSnapshot(dir, 'A', { title: 'Added', date: LATER }, '{\\rtf1 added}', files.promises),
      takeSnapshot(dir, 'A', 'One', new Date(2026, 10, 12, 9, 30), files.promises),
      takeSnapshot(dir, 'A', 'Two', new Date(2026, 10, 12, 9, 30), files.promises),
    ]);
    const snapshots = await readSnapshots(dir, 'A', files.promises);
    expect(snapshots.map(({ title }) => title)).toEqual(['Added', 'One', 'Two']);
    expect(new Set(snapshots.map(({ date }) => date)).size).toBe(3);
  });

  it('adds a snapshot after the save under way, and the next save writes it', async () => {
    const { dir, calls, project, hold, reached, letGo } = await slow();
    hold();
    const saving = saveProject(project, await typed(project, 'A', 'more'));
    await reached;
    const added = { title: 'Mine', date: TAKEN };
    const adding = addSnapshot(dir, 'A', added, '{\\rtf1 mine}', project.files.promises);
    letGo();
    await Promise.all([saving, adding]);
    expect(await readSnapshots(dir, 'A', calls)).toEqual([]);
    const { written } = await saveProject(project);
    expect(written).toEqual([]);
    expect(await readSnapshots(dir, 'A', calls)).toEqual([added]);
    const names = await calls.readdir(path.join(dir, 'Snapshots', 'A.snapshots'));
    expect(names.toSorted()).toEqual([snapshotFile(TAKEN), 'index.xml'].toSorted());
  });
});
