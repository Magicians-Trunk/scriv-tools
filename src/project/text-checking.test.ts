import { describe, expect, it } from 'vite-plus/test';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import {
  checksSpellingWhileTyping,
  setChecksSpellingWhileTyping,
  setTextCheck,
  textCheckOf,
} from './text-checking.ts';
import { NotUtf8Error } from './unsupported.ts';
import { MACHINE } from '../../test/written-on.ts';

describe('checking spelling while typing', () => {
  it('is on in a new project, as Scrivener makes one', async () => {
    const project = await createProject('/work', 'Checked', MACHINE, memoryFiles());
    expect(await checksSpellingWhileTyping(project)).toBe(true);
  });

  it('is kept in the project when turned off and on again', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Checked', MACHINE, files);
    expect(await setChecksSpellingWhileTyping(project, false)).toEqual([
      `${project.dir}/Settings/ui-common.xml`,
    ]);
    expect(await checksSpellingWhileTyping(project)).toBe(false);
    const xml = new TextDecoder().decode(
      await files.promises.readFile(`${project.dir}/Settings/ui-common.xml`),
    );
    expect(xml).toContain('<Spelling>No</Spelling>');
    await setChecksSpellingWhileTyping(project, true);
    expect(await checksSpellingWhileTyping(project)).toBe(true);
  });

  it('writes nothing when it is so already', async () => {
    const project = await createProject('/work', 'Checked', MACHINE, memoryFiles());
    expect(await setChecksSpellingWhileTyping(project, true)).toEqual([]);
  });

  it("is read and kept whatever the project's other settings files hold", async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Checked', MACHINE, files);
    const broken = `${project.dir}/Settings/favorites.xml`;
    await files.writeAll([[broken, new TextEncoder().encode('<Favorites')]]);
    expect(await checksSpellingWhileTyping(project)).toBe(true);
    expect(await setChecksSpellingWhileTyping(project, false)).toEqual([
      `${project.dir}/Settings/ui-common.xml`,
    ]);
    expect(await checksSpellingWhileTyping(project)).toBe(false);
  });

  it("writes nothing over window state that isn't UTF-8", async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Checked', MACHINE, files);
    const file = `${project.dir}/Settings/ui-common.xml`;
    const text = await files.promises.readFile(file);
    const firstLine = text.indexOf(0x0a) + 1;
    // A comment with a Latin-1 byte, as a file saved in another encoding would.
    const comment = new TextEncoder()
      .encode('<!-- caf\u0000 -->\n')
      .map((byte) => (byte === 0 ? 0xe9 : byte));
    const held = new Uint8Array([
      ...text.slice(0, firstLine),
      ...comment,
      ...text.slice(firstLine),
    ]);
    await files.writeAll([[file, held]]);
    await expect(setChecksSpellingWhileTyping(project, false)).rejects.toThrow(NotUtf8Error);
    expect(await files.promises.readFile(file)).toEqual(held);
  });

  it('is not said by window state with no text settings, which cannot keep it', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Bare', MACHINE, files);
    const file = `${project.dir}/Settings/ui-common.xml`;
    await files.writeAll([
      [file, new TextEncoder().encode('<?xml version="1.0"?>\n<UIStates/>\n')],
    ]);
    expect(await checksSpellingWhileTyping(project)).toBeUndefined();
    await expect(setChecksSpellingWhileTyping(project, false)).rejects.toThrow(
      'keeps no window state',
    );
  });

  it('is not said by a project with no window state, which cannot keep it', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Bare', MACHINE, files);
    await files.writeAll([[`${project.dir}/Settings/ui-common.xml`, undefined]]);
    expect(await checksSpellingWhileTyping(project)).toBeUndefined();
    await expect(setChecksSpellingWhileTyping(project, false)).rejects.toThrow(
      'keeps no window state',
    );
  });
});

describe('smart quotes and smart dashes', () => {
  it.each(['smartQuotes', 'smartDashes'] as const)(
    'has %s on in a new project, and keeps it off and on again',
    async (substitution) => {
      const files = memoryFiles();
      const project = await createProject('/work', 'Typed', MACHINE, files);
      expect(await textCheckOf(project, substitution)).toBe(true);
      expect(await setTextCheck(project, substitution, false)).toEqual([
        `${project.dir}/Settings/ui-common.xml`,
      ]);
      expect(await textCheckOf(project, substitution)).toBe(false);
      expect(await checksSpellingWhileTyping(project)).toBe(true);
      expect(await setTextCheck(project, substitution, false)).toEqual([]);
      await setTextCheck(project, substitution, true);
      expect(await textCheckOf(project, substitution)).toBe(true);
    },
  );

  it("writes Scrivener's own elements", async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Typed', MACHINE, files);
    await setTextCheck(project, 'smartQuotes', false);
    await setTextCheck(project, 'smartDashes', false);
    const xml = new TextDecoder().decode(
      await files.promises.readFile(`${project.dir}/Settings/ui-common.xml`),
    );
    expect(xml).toContain('<SmartQuotes>No</SmartQuotes>');
    expect(xml).toContain('<SmartDashes>No</SmartDashes>');
  });

  it('is not said by a project with no window state, which cannot keep it', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Bare', MACHINE, files);
    await files.writeAll([[`${project.dir}/Settings/ui-common.xml`, undefined]]);
    expect(await textCheckOf(project, 'smartQuotes')).toBeUndefined();
    await expect(setTextCheck(project, 'smartDashes', true)).rejects.toThrow(
      'keeps no window state',
    );
  });
});
