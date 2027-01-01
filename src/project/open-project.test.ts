import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { replaceText } from '../edit/edit-text.ts';
import { readForEditing } from '../edit/editable.ts';
import { textBytes } from './files.ts';
import { isFailedRead } from './held-files.ts';
import { isFolderThere, isThere } from './file-reads.ts';
import { FILES_AT_ONCE, filesFoundIn, openProject } from './open-project.ts';
import { ProjectNotFoundError } from './project-path.ts';
import { saveProject } from './save.ts';

/** More paths than a call takes as its arguments. */
const HUGE = 200_000;

/** The made-up folder in memory that the tests' projects are in. */
const WORK = path.join(path.sep, 'work');

/** A file system in memory that holds these files, with the folders they are in. */
async function holding(files: Iterable<readonly [string, Uint8Array]>): Promise<FileCalls> {
  const calls = memoryFileSystem().promises;
  for (const [file, bytes] of files) {
    await calls.mkdir(path.dirname(file), { recursive: true });
    await calls.writeFile(file, bytes);
  }
  return calls;
}

/** A file system in memory with a project of one document, and the path of its text. */
async function withText() {
  const { dir, files } = fixtureFiles(
    { items: [{ id: 'A', title: 'A', text: 'one' }] },
    path.join(WORK, 'Notes.scriv'),
  );
  const text = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
  return { dir, calls: await holding(files.all()), text };
}

describe('openProject', () => {
  it('reads its .scrivx, its styles and its compile settings, and lists each other file', async () => {
    const { dir, files } = fixtureFiles(
      { items: [{ id: 'A', title: 'A', text: 'one' }] },
      path.join(WORK, 'Notes.scriv'),
    );
    const own = ['Fixture.scrivx', 'Files/styles.xml', 'Settings/compile.xml'].map((file) =>
      path.join(dir, file),
    );
    const calls = await holding(files.all());
    const readFile = vi.spyOn(calls, 'readFile');
    const project = await openProject(dir, calls);
    expect(project.dir).toBe(dir);
    expect(project.fileSystem).toBe(calls);
    expect(readFile.mock.calls.map(([file]) => file)).toEqual(own);
    expect([...project.files.stamps().keys()].toSorted()).toEqual(
      [...files.all().keys()].toSorted(),
    );
    expect((await openProject(path.join(dir, 'Fixture.scrivx'), calls)).dir).toBe(dir);
  });

  it('reads a file once, when calls first need it, and keeps it', async () => {
    const { dir, calls, text } = await withText();
    const { files } = await openProject(dir, calls);
    const readFile = vi.spyOn(calls, 'readFile');
    const [one, other] = await Promise.all([
      files.promises.readFile(text, 'utf8'),
      files.promises.readFile(text, 'utf8'),
    ]);
    expect(one).toContain('one');
    expect(other).toBe(one);
    expect(await files.promises.readFile(text, 'utf8')).toBe(one);
    expect(readFile.mock.calls).toEqual([[text]]);
    expect(files.takeChanges().written.size).toBe(0);
  });

  it('names a file that it can no longer read, not as one that is not there, and reads again', async () => {
    const { dir, calls, text } = await withText();
    const { files } = await openProject(dir, calls);
    const held = await calls.readFile(text);
    const { mtimeMs } = await calls.stat(text);
    await calls.rm(text);
    const stopped = await files.promises.readFile(text).catch((failed: unknown) => failed);
    expect(String(stopped)).toContain(`scriv-tools could not read ${text}: ENOENT`);
    expect(stopped).not.toHaveProperty('code');
    expect(isFailedRead(stopped)).toBe(true);
    await calls.writeFile(text, held);
    vi.spyOn(calls, 'stat').mockResolvedValue({ ...(await calls.stat(text)), mtimeMs });
    expect(await files.promises.readFile(text)).toEqual(new Uint8Array(held));
  });

  it.each([
    ['size', { size: 1 }],
    ['modified time', { mtimeMs: 1 }],
  ])('refuses a file with another %s than as the project opened', async (_what, changed) => {
    const { dir, calls, text } = await withText();
    const { files } = await openProject(dir, calls);
    const found = await calls.stat(text);
    vi.spyOn(calls, 'stat').mockResolvedValue({ ...found, ...changed });
    await expect(files.promises.readFile(text)).rejects.toThrow(
      `${text} changed after scriv-tools opened the project. Open the project again to read it.`,
    );
  });

  it('is saved with a read of what changed, and of no other document or media file', async () => {
    const { dir, files } = fixtureFiles(
      {
        items: [
          { id: 'A', title: 'A', text: 'one' },
          { id: 'B', title: 'B', text: 'two' },
        ],
      },
      path.join(WORK, 'Notes.scriv'),
    );
    const data = path.join(dir, 'Files', 'Data');
    const media = path.join(data, 'M', 'content.mov');
    const calls = await holding([...files.all(), [media, textBytes('movie')]]);
    const { project, documents } = await readForEditing(dir, calls);
    const content = await documents.promises.text('A');
    await replaceText(project, content, 0, 'one', 'new');
    const readFile = vi.spyOn(calls, 'readFile');
    const { written } = await saveProject(project, {
      documents: new Map([['A', { content }]]),
    });
    expect(written).toContain(path.join(data, 'A', 'content.rtf'));
    const read = readFile.mock.calls.map(([file]) => file);
    expect(read).not.toContain(path.join(data, 'B', 'content.rtf'));
    expect(read).not.toContain(media);
    expect(project.files.isUnread(media)).toBe(true);
    expect(await calls.readFile(media, 'utf8')).toBe('movie');
  });

  it('stops on a path where nothing is, as not found', async () => {
    const calls = await holding([]);
    const gone = path.join(WORK, 'Gone.scriv');
    await expect(openProject(gone, calls)).rejects.toThrow(ProjectNotFoundError);
    await expect(openProject(gone, calls)).rejects.toThrow(`Project not found: ${gone}`);
  });

  it('stops on an empty folder as on one with no .scrivx', async () => {
    const calls = await holding([]);
    const empty = path.join(WORK, 'Empty');
    await calls.mkdir(empty, { recursive: true });
    await expect(openProject(empty, calls)).rejects.toThrow(
      `${empty} is not a Scrivener project, since it holds no .scrivx file. Give the .scriv folder of a project.`,
    );
  });

  it('stops on what the file system refuses, as it gave it', async () => {
    const calls = await holding([]);
    const refused = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    vi.spyOn(calls, 'stat').mockRejectedValue(refused);
    await expect(openProject(path.join(WORK, 'Notes.scriv'), calls)).rejects.toBe(refused);
  });
});

describe('isThere', () => {
  it('tells whether a file or folder is there, and throws any other failure', async () => {
    const calls = await holding([[path.join(WORK, 'a.txt'), textBytes('a')]]);
    expect(await isThere(calls, path.join(WORK, 'a.txt'))).toBe(true);
    expect(await isThere(calls, WORK)).toBe(true);
    expect(await isThere(calls, path.join(WORK, 'b.txt'))).toBe(false);
    const denied = Object.assign(new Error('EACCES: permission denied, stat'), { code: 'EACCES' });
    const refusing: FileCalls = { ...calls, stat: async () => Promise.reject(denied) };
    await expect(isThere(refusing, WORK)).rejects.toBe(denied);
  });
});

describe('isFolderThere', () => {
  it('tells a folder from a file and from nothing, and throws any other failure', async () => {
    const calls = await holding([[path.join(WORK, 'a.txt'), textBytes('a')]]);
    expect(await isFolderThere(calls, WORK)).toBe(true);
    expect(await isFolderThere(calls, path.join(WORK, 'a.txt'))).toBe(false);
    expect(await isFolderThere(calls, path.join(WORK, 'b.txt'))).toBe(false);
    const denied = Object.assign(new Error('EACCES: permission denied, stat'), { code: 'EACCES' });
    const refusing: FileCalls = { ...calls, stat: async () => Promise.reject(denied) };
    await expect(isFolderThere(refusing, WORK)).rejects.toBe(denied);
  });
});

describe('readForEditing', () => {
  it('reads a project by its path, through the file system it is given', async () => {
    const { dir, files } = fixtureFiles(
      { items: [{ id: 'A', title: 'A', text: 'one' }] },
      path.join(WORK, 'Notes.scriv'),
    );
    const calls = await holding(files.all());
    const { project, documents } = await readForEditing(dir, calls);
    expect(project.fileSystem).toBe(calls);
    expect((await documents.promises.text('A')).source).toContain('one');
  });

  it('looks at no more than FILES_AT_ONCE files at once, and reads none', async () => {
    const many = Array.from(
      { length: FILES_AT_ONCE * 2 + 1 },
      (_, at) => [path.join(WORK, 'Many', `${at}.txt`), textBytes(String(at))] as const,
    );
    const calls = await holding(many);
    let open = 0;
    let most = 0;
    const stat = calls.stat.bind(calls);
    const readFile = vi.spyOn(calls, 'readFile');
    vi.spyOn(calls, 'stat').mockImplementation(async (file) => {
      open += 1;
      most = Math.max(most, open);
      const found = await stat(file);
      open -= 1;
      return found;
    });
    expect(await filesFoundIn(calls, path.join(WORK, 'Many'))).toHaveLength(many.length);
    expect(most).toBe(FILES_AT_ONCE);
    expect(readFile).not.toHaveBeenCalled();
  });

  it('lists a folder of more files than a call takes arguments', async () => {
    const calls = await holding([[path.join(WORK, 'Huge', 'one.txt'), textBytes('1')]]);
    const [file] = await calls.readdir(path.join(WORK, 'Huge'), { withFileTypes: true });
    const readdir = calls.readdir.bind(calls);
    vi.spyOn(calls, 'readdir').mockImplementation(async (folder, options) =>
      folder === path.join(WORK, 'Huge')
        ? Array.from({ length: HUGE }, (_, at) =>
            Object.create(file!, { name: { value: `${at}` } }),
          )
        : readdir(folder, options),
    );
    vi.spyOn(calls, 'stat').mockResolvedValue(await calls.stat(path.join(WORK, 'Huge', 'one.txt')));
    expect(await filesFoundIn(calls, WORK)).toHaveLength(HUGE);
  });
});
