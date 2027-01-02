import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { NOT_AN_ALERT } from '../markdown/markdown-refusals.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** Runs a command. */
const scrivTools = (...args: string[]) => streams(run.command!, args);

/** What a command prints, which has to do all that it was told. */
async function printed(...args: string[]): Promise<string> {
  const { exit, stdout, stderr } = await scrivTools(...args);
  expect({ exit, stderr }).toEqual({ exit: EXIT.done, stderr: expect.any(String) });
  return stdout.trim();
}

/** Adds a note, so that the files which come in leave the format of the project as it is. */
const inUse = (dir: string) => printed('item', 'add', dir, 'path:Research', '--title', 'A note');

/**
 * An item of a new project with some Markdown, and the file that an export of the item writes. `ready`
 * changes the project before the Markdown comes in.
 */
async function exported(text: string, ready?: (dir: string) => Promise<string>) {
  const folder = scratchFolder('import-alerts');
  const dir = await printed('project', 'new', 'Book', '--folder', folder);
  await ready?.(dir);
  const source = path.join(folder, 'x.md');
  fs.writeFileSync(source, text);
  await printed('item', 'ingest', dir, 'path:Draft', source);
  const out = path.join(folder, 'out');
  await printed('item', 'export', dir, 'path:Draft/x', '-o', out);
  return { dir, file: `${out}.md` };
}

/** What an import says of an item whose Markdown a person changed, and what the project compiles to. */
async function imported(was: string, now: string, ready?: (dir: string) => Promise<string>) {
  const { dir, file } = await exported(`${was}\n`, ready);
  const markdown = fs.readFileSync(file, 'utf8');
  expect(markdown).toContain(`-->\n\n${was}\n`);
  fs.writeFileSync(file, markdown.replace(`-->\n\n${was}\n`, `-->\n\n${now}\n`));
  const { exit, stderr } = await scrivTools('item', 'import', dir, 'path:Draft/x', file);
  return { exit, stderr, text: await printed('project', 'compile', dir) };
}

const NOTE = '> [!NOTE]\n> a';

describe('item import of an alert', () => {
  it.each([
    ['that comes', 'x', NOTE],
    ['with new words', NOTE, '> [!NOTE]\n> a b'],
    ['of another kind now', NOTE, '> [!TIP]\n> a'],
    ['that nobody changed', NOTE, NOTE],
    ['with no text', 'x', '> [!NOTE]'],
    ['beside one of another kind', 'x', '> [!NOTE]\n> a\n\n> [!TIP]\n> b'],
  ])('takes in one %s', async (_, was, now) => {
    expect(await imported(was, now)).toEqual({ exit: EXIT.done, stderr: '', text: now });
  });

  it.each([
    ['of two paragraphs', 'x', '> [!NOTE]\n> a\n>\n> b'],
    ['with an empty line under its kind', 'x', '> [!NOTE]\n>\n> a'],
    ['of a kind that no style writes', 'x', '> [!DANGER]\n> a'],
    ['with a hard line break after its kind', 'x', '> [!NOTE]  \n> a'],
    ['in a list item', '* a', '* a\n\n  > [!NOTE]\n  > b'],
  ])('refuses one %s, and changes nothing', async (_, was, now) => {
    const { exit, stderr, text } = await imported(was, now);
    expect({ exit, text }).toEqual({ exit: EXIT.failed, text: was });
    expect(stderr).toContain(NOT_AN_ALERT);
  });
});

/** What the project compiles two alerts side by side to: an empty paragraph keeps the two apart. */
const twoNotes = (one: string, two: string) => `> [!NOTE]\n> ${one}\n\n\n> [!NOTE]\n> ${two}`;

/** Gives the item that `exported` made these paragraphs, through the structured form. */
async function withParagraphs(paragraphs: object[]) {
  const { dir, file } = await exported('x\n');
  const form = file.replace(/md$/, 'json');
  const [item] = JSON.parse(fs.readFileSync(form, 'utf8'));
  fs.writeFileSync(form, JSON.stringify([{ ...item, paragraphs }]));
  await printed('item', 'import', dir, 'path:Draft/x', form);
  const again = path.join(path.dirname(file), 'again');
  await printed('item', 'export', dir, 'path:Draft/x', '-o', again);
  return { dir, file: `${again}.md` };
}

/** A paragraph of a project in the style of a note. */
const note = (text?: string) => ({
  style: 'Note',
  text: text === undefined ? [] : [{ text }],
  spaceAfter: 0,
});

describe('item import of alerts side by side', () => {
  it.each([
    ['two that come', 'x', `${NOTE}\n\n> [!NOTE]\n> b`],
    ['one that comes after one', NOTE, `${NOTE}\n\n> [!NOTE]\n> b`],
    ['one in the place of text after one', `${NOTE}\n\nx`, `${NOTE}\n\n> [!NOTE]\n> b`],
    ['two whose text between goes', `${NOTE}\n\nx\n\n> [!NOTE]\n> b`, `${NOTE}\n\n> [!NOTE]\n> b`],
  ])('keeps %s apart', async (_, was, now) => {
    const { exit, text } = await imported(was, now);
    expect({ exit, text: text.replace(/\n{3,}/, '\n\n\n') }).toEqual({
      exit: EXIT.done,
      text: twoNotes('a', 'b'),
    });
  });

  it('leaves two paragraphs of one alert as they are, also where the words of one change', async () => {
    const { dir, file } = await withParagraphs([note('a'), note('b')]);
    const markdown = fs.readFileSync(file, 'utf8');
    expect(markdown).toContain('> [!NOTE]\n> a\n\n> [!NOTE]\n> b\n');
    const text = await printed('project', 'compile', dir);
    await printed('item', 'import', dir, 'path:Draft/x', file);
    expect(await printed('project', 'compile', dir)).toBe(text);
    fs.writeFileSync(file, markdown.replace('> b\n', '> b c\n'));
    await printed('item', 'import', dir, 'path:Draft/x', file);
    expect(await printed('project', 'compile', dir)).toBe(text.replace('b', 'b c'));
  });

  it('keeps one apart from the text beside the part of the item that the file holds', async () => {
    const { dir } = await exported(`${NOTE}\n\nmid\n\n> [!NOTE]\n> c\n`);
    const part = path.join(path.dirname(dir), 'part');
    await printed('item', 'export', dir, 'path:Draft/x', 'text:mid', '-o', part);
    const file = `${part}.md`;
    const markdown = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, markdown.replace('-->\n\nmid\n', '-->\n\n> [!NOTE]\n> b\n'));
    await printed('item', 'import', dir, 'path:Draft/x', 'text:mid', file);
    const text = await printed('project', 'compile', dir);
    expect(text.match(/> \[!NOTE\]\n> [abc]/g)).toEqual(
      ['a', 'b', 'c'].map((each) => `> [!NOTE]\n> ${each}`),
    );
  });
});

describe('item export of an alert with nothing in it', () => {
  it('writes none, so an import with no edit changes nothing', async () => {
    const { dir, file } = await withParagraphs([{ text: [{ text: 'x' }] }, note(), note('a')]);
    const markdown = fs.readFileSync(file, 'utf8');
    expect(markdown.match(/^> \[!NOTE\]$/gm)).toHaveLength(2);
    expect(markdown).toContain('-->\n\nx\n\n> [!NOTE]\n> a\n');
    const text = await printed('project', 'compile', dir);
    await printed('item', 'import', dir, 'path:Draft/x', file);
    expect(await printed('project', 'compile', dir)).toBe(text);
  });
});

describe('item import of a numbered list', () => {
  it.each([
    ['from 5', '5. a\n6. b', '1. a\n2. b', 'starts at a number other than 1'],
    [
      'a second time inside a list',
      '* a\n  1. b\n* c\n  1. d',
      '* a\n    1. b\n* c\n    2. d',
      'goes on from the numbers of the one before it',
    ],
  ])('names the numbers that change: %s', async (_, now, text, named) => {
    const made = await imported('x', now);
    expect(made).toMatchObject({ exit: EXIT.done, text });
    expect(made.stderr).toContain(named);
  });

  it('says nothing of a list from 1, or of an item that nobody changed', async () => {
    expect(await imported('x', '1. a\n2. b')).toMatchObject({ stderr: '', text: '1. a\n2. b' });
    expect(await imported('5. a\n6. b', '5. a\n6. b')).toMatchObject({ stderr: '' });
  });
});

describe('item import of a quote into a file that a new project took in', () => {
  it.each([
    ['right above a list', 'Words.\n\n* One\n* Two', 'Words.\n\n> A new quote.\n\n* One\n* Two'],
    ['above text', 'One\n\nTwo', 'One\n\n> Q\n\nTwo'],
    ['in the place of text', 'One\n\nTwo', '> One\n\nTwo'],
    ['of two paragraphs', 'One\n\nTwo', 'One\n\n> Q\n> \n> R\n\nTwo'],
    ['with a paragraph more', 'One\n\n> Q\n\nTwo', 'One\n\n> Q\n> \n> R\n\nTwo'],
    ['with a paragraph less', 'One\n\n> Q\n>\n> R\n\nTwo', 'One\n\n> Q\n\nTwo'],
    ['under a list', '* One\n* Two', '* One\n* Two\n\n> Q'],
  ])('writes it as typed, %s', async (_, was, now) => {
    expect(await imported(was, now)).toEqual({ exit: EXIT.done, stderr: '', text: now });
  });
});

describe('item import of a list into a file that a new project took in', () => {
  // The Markdown form indents an inner item by two spaces, and the compile by four.
  const NESTED = '* a\n  * b\n* c';

  it.each([
    ['a list', 'One\n\nTwo', 'One\n\n* a\n* b\n\nTwo'],
    ['a list with inner items', 'One\n\nTwo', `One\n\n${NESTED}\n\nTwo`],
    ['bullets and numbers', 'One\n\nTwo', 'One\n\n* a\n1. b\n2. c\n\nTwo'],
    ['two lists', 'One\n\nTwo', 'One\n\n* a\n* b\n\n1. a\n2. b\n\nTwo'],
    ['an item of a list', '* a\n* b\n\nTwo', '* a\n* b\n* c\n\nTwo'],
    ['an inner item', '* a\n* b\n\nTwo', '* a\n  * c\n* b\n\nTwo'],
    ['a number for a bullet', '* a\n* b\n\nTwo', '* a\n1. b\n\nTwo'],
    ['new words in a list', `${NESTED}\n\nTwo`, `${NESTED} d\n\nTwo`],
    ['no change', `One\n\n${NESTED}\n\n> Q\n\nTwo`, `One\n\n${NESTED}\n\n> Q\n\nTwo`],
  ])('writes it as typed: %s', async (_, was, now) => {
    const text = now.replace('\n  * ', '\n    * ');
    expect(await imported(was, now)).toEqual({ exit: EXIT.done, stderr: '', text });
  });
});

const TABLE = '| h |\n| :----- |\n| t |';

describe('item import of a quote, where the format of a project in use gives the style of quotes a space', () => {
  const SAID = 'The compile writes a line with ">" alone after a quote in ';

  it.each([
    ['right above a list', 'Words.\n\n* One', 'Words.\n\n> Q\n\n* One', '> Q\n> \n\n* One'],
    ['above text', 'One\n\nTwo', 'One\n\n> Q\n\nTwo', '> Q\n> \nTwo'],
    ['in the place of text', 'One\n\nTwo', '> One\n\nTwo', '> One\n> \nTwo'],
    ['above other text that is new', 'One', 'One\n\n> Q\n\nTwo', '> Q\n> \nTwo'],
    ['above a new table', 'One', `One\n\n> Q\n\n${TABLE}`, '> Q\n> \n'],
    ['that was there, with new text after it', '> q', '> q\n\nTwo', '> q\n> \nTwo'],
  ])('names the line with the mark alone: %s', async (_, was, now, written) => {
    const made = await imported(was, now, inUse);
    expect(made.exit).toBe(EXIT.done);
    expect(made.stderr).toContain(SAID);
    expect(made.text).toContain(written);
  });

  it.each([
    ['a quote with nothing after it', 'One', 'One\n\n> Q'],
    ['a quote in the place of the last paragraphs', 'One\n\nTwo\n\nThree', 'One\n\n> Q'],
    ['a quote of two paragraphs', 'One', 'One\n\n> Q\n>\n> R'],
    ['new words in a quote', '> One two\n\nTwo', '> One two three\n\nTwo'],
    ['other text', 'One', 'One\n\nTwo'],
  ])('says nothing of %s', async (_, was, now) => {
    expect((await imported(was, now, inUse)).stderr).toBe('');
  });
});

describe('item ingest where no compile can run', () => {
  const FILE = '5. a\n6. b\n';
  const LOSS = 'starts at a number other than 1';

  it.each([
    ['has never compiled', () => undefined],
    [
      'has no last used format',
      (xml: string) => xml.replace(/<LastUsedFormats>[^]*<\/LastUsedFormats>/, ''),
    ],
    [
      'has a compile setting that scriv-tools does not know',
      (xml: string) => xml.replace('<Options>', '<Options><Mystery/>'),
    ],
  ])('takes a file in, and names its list numbers, in a project that %s', async (_, change) => {
    const folder = scratchFolder('no-compile');
    const dir = await printed('project', 'new', 'Book', '--folder', folder);
    const settings = path.join(dir, 'Settings', 'compile.xml');
    const xml = fs.readFileSync(settings, 'utf8');
    const now = change(xml);
    expect(now).not.toBe(xml);
    if (now === undefined) {
      fs.rmSync(settings);
    } else {
      fs.writeFileSync(settings, now);
    }
    expect((await scrivTools('project', 'compile', dir)).exit).not.toBe(EXIT.done);
    const source = path.join(folder, 'x.md');
    fs.writeFileSync(source, FILE);
    const { exit, stderr } = await scrivTools('item', 'ingest', dir, 'path:Draft', source);
    expect({ exit, stderr }).toEqual({ exit: EXIT.done, stderr: expect.stringContaining(LOSS) });
    expect(await printed('item', 'find', dir, 'text:b')).toContain('Draft/x');
  });
});

describe('item ingest of a list with a quote of two paragraphs', () => {
  it('writes one mark for each item, also where a later one is raw markup with its footnote', async () => {
    const quote = '\n\n  > a[^1]\n  >\n  > b\n\n';
    const { dir } = await exported(`- one${quote}- two[^1]\n- three\n\n[^1]: Note.\n`);
    expect(await printed('project', 'compile', dir)).toBe(
      `* one${quote}* two[^1]\n* three\n\n[^1]: Note.`,
    );
  });
});
