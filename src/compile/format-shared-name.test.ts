import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { openInMemory } from '../project/project.ts';
import { textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { findFormatFile, PROJECT_FORMATS } from './compile-format.ts';
import { findFormat } from './compiled-format.ts';

const NAME = 'Fixture Format';

/**
 * A project in memory with two formats of the same name: its own, which compiles to `own`, and
 * Mine, a second file, which compiles to `other`. Each is a list of file types, none for every
 * type.
 */
async function shared(own: string[], other: string[]) {
  // The second format is the fixture's own, written for the other file types.
  const from = fixtureFiles({ items: [], format: (format) => (format.supportedTypes = other) });
  const { dir, files } = fixtureFiles({
    items: [],
    format: (format) => (format.supportedTypes = own),
  });
  const folder = path.join(dir, ...PROJECT_FORMATS);
  const mine = path.join(folder, 'Mine.scrformat');
  await files.writeAll([
    [
      mine,
      await from.files.promises.readFile(
        path.join(from.dir, ...PROJECT_FORMATS, 'Fixture-Format.scrformat'),
      ),
    ],
  ]);
  return {
    project: await openInMemory(dir, files),
    own: path.join(folder, 'Fixture-Format.scrformat'),
    user: mine,
    folder,
    files,
  };
}

describe('a name two compile formats share', () => {
  it('is the one that compiles to MultiMarkdown, when only one does', async () => {
    const second = await shared(['rtf'], ['mmd']);
    expect((await findFormatFile(second.project, NAME)).file).toBe(second.user);
    expect((await findFormat(second.project, NAME)).name).toBe(NAME);
    const first = await shared(['mmd'], ['rtf', 'pdf']);
    expect((await findFormatFile(first.project, NAME)).file).toBe(first.own);
    // A format that lists no file types compiles to every one.
    const every = await shared(['rtf'], []);
    expect((await findFormatFile(every.project, NAME)).file).toBe(every.user);
  });

  it('is refused, naming both files, when both compile to MultiMarkdown or neither does', async () => {
    for (const { project, own, user } of [
      await shared(['mmd'], []),
      await shared(['rtf'], ['pdf']),
    ]) {
      await expect(() => findFormatFile(project, NAME)).rejects.toThrow(
        new Error(
          `"${NAME}" names 2 compile formats: ${own}, ${user}. Give the one to use by its path.`,
        ),
      );
      expect((await findFormatFile(project, user)).file).toBe(user);
      expect((await findFormatFile(project, own)).file).toBe(own);
    }
  });

  it('stops on a later file whose read fails, which can be the one of the name to compile with', async () => {
    const { project, own, user } = await shared(['rtf'], ['mmd']);
    const held = new Map(project.files.all());
    held.delete(user);
    const files = memoryFiles(held, [user], {
      read: (file) => Promise.reject(new Error(`The disk stopped the read of ${file}.`)),
    });
    expect((await findFormatFile(project, NAME)).file).toBe(user);
    const unread = await openInMemory(project.dir, files);
    await expect(findFormatFile(unread, NAME)).rejects.toThrow(
      `The disk stopped the read of ${user}.`,
    );
    expect((await findFormatFile(unread, own)).file).toBe(own);
  });

  it('is the one found when a file after it is no compile format, as before a file was read past it', async () => {
    const { project, own, folder, files } = await shared(['mmd'], ['rtf']);
    await files.writeAll([[path.join(folder, 'Zed.scrformat'), textBytes('<Other/>')]]);
    expect((await findFormatFile(project, NAME)).file).toBe(own);
    await files.writeAll([[path.join(folder, 'Broken.scrformat'), textBytes('<Other/>')]]);
    await expect(() => findFormatFile(project, NAME)).rejects.toThrow(
      'has no <CompileFormat> element.',
    );
  });
});
