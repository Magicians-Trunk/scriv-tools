import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { ItemParagraphs } from '../markdown/item-forms.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./binder.ts');
});

/** Runs a command that does all that it was told, with nothing on stderr. */
async function done(...args: string[]): Promise<void> {
  const { exit, stderr } = await streams(run.command!, args);
  expect({ exit, stderr }).toEqual({ exit: EXIT.done, stderr: '' });
}

const project = (...words: string[]) =>
  fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: words.join(PARA) }] });

/** Both forms of a file, by their extension. */
const FORMS = ['md', 'json'] as const;
type Form = (typeof FORMS)[number];

/** Exports what a selector names to a new file of a form, and gives its path. */
async function exported(dir: string, form: Form, ...selector: string[]): Promise<string> {
  const out = path.join(scratchFolder('import-parts'), 'out');
  await done('item', 'export', dir, ...selector, '-o', out, '--quiet');
  return `${out}.${form}`;
}

/** The paragraphs of the item. */
async function texts(dir: string): Promise<string[]> {
  const file = await exported(dir, 'json', 'id:A');
  const [item]: ItemParagraphs[] = JSON.parse(fs.readFileSync(file, 'utf8'));
  return item!.paragraphs.map(({ text }) => text.map((piece) => piece.text).join(''));
}

/** Gives the item in a file these paragraphs, as a person types them. */
function write(file: string, ...words: string[]): void {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) {
    const [item]: ItemParagraphs[] = JSON.parse(text);
    const paragraphs = words.map((word) => ({ text: [{ text: word }] }));
    fs.writeFileSync(file, JSON.stringify([{ ...item, paragraphs }]));
    return;
  }
  const [head, rest] = [text.indexOf('\n'), text.indexOf('<!-- compiled ')];
  fs.writeFileSync(file, `${text.slice(0, head)}\n\n${words.join('\n\n')}\n\n${text.slice(rest)}`);
}

/** Changes the whole item in the project, as a person does in an editor. */
async function rewrite(dir: string, ...words: string[]): Promise<void> {
  const file = await exported(dir, 'json', 'id:A');
  write(file, ...words);
  await done('item', 'import', dir, 'id:A', file, '--quiet');
  expect(await texts(dir)).toEqual(words);
}

/** Takes the mark of the part out of a file, as version 0.1.0 writes the file. */
function unmark(file: string): void {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.json')) {
    const [item]: ItemParagraphs[] = JSON.parse(text);
    const { part: _part, ...unmarked } = item!;
    fs.writeFileSync(file, JSON.stringify([unmarked]));
    return;
  }
  fs.writeFileSync(file, text.replace(/<!-- part of .*-->\n/, ''));
}

/** Imports a file that the command refuses, and gives the reason. The project stays as it was. */
async function refused(dir: string, ...args: string[]): Promise<string> {
  const before = await texts(dir);
  const { exit, stderr } = await streams(run.command!, ['item', 'import', dir, ...args, '--quiet']);
  expect(exit).toBe(EXIT.failed);
  expect(await texts(dir)).toEqual(before);
  return stderr.replace('The command refused A and wrote nothing for it: ', '').trim();
}

const OTHER_PLACE = expect.stringContaining('The selector does not name the same text in it');
const BESIDE = expect.stringContaining('The text beside the part that the file shows changed');
const NO_MARK = expect.stringContaining('The file does not say where its part is in the item');

const CASES = FORMS.flatMap((form) => [
  { form, options: [] },
  { form, options: ['--force'] },
]);

describe.each(CASES)(
  'item import of a part, from a .$form file with $options',
  ({ form, options }) => {
    it('refuses the file with an item form alone, and names the selector of the export', async () => {
      const dir = project('mid one', 'tail');
      const file = await exported(dir, form, 'id:A', 'text:mid one');
      write(file, 'mid one, new');
      expect(await refused(dir, 'id:A', file, ...options)).toBe(
        "The file holds only a part of it. Import the file with the selector of its export: id:A 'text:mid one'.",
      );
      await done('item', 'import', dir, 'id:A', 'text:mid one', file, '--quiet', ...options);
      expect(await texts(dir)).toEqual(['mid one, new', 'tail']);
    });

    it('refuses the file with another text form, and names the selector of the export', async () => {
      const dir = project('mid one', 'mid two', 'tail');
      const file = await exported(dir, form, 'text:one');
      write(file, 'mid one, new');
      const reason =
        'The file holds only a part of it. Import the file with the selector of its export: text:one.';
      expect(await refused(dir, 'text:two', file, ...options)).toBe(reason);
      expect(await refused(dir, 'text:mid', file, ...options)).toBe(reason);
    });

    it('puts in a new paragraph that reads as the one beside it, once', async () => {
      const dir = project('mid one', 'again', 'tail');
      const file = await exported(dir, form, 'text:mid');
      write(file, 'mid one', 'again');
      const args = ['item', 'import', dir, 'text:mid', file, '--quiet', ...options];
      await done(...args);
      expect(await texts(dir)).toEqual(['mid one', 'again', 'again', 'tail']);
      await done(...args);
      expect(await texts(dir)).toEqual(['mid one', 'again', 'again', 'tail']);
    });

    it.each([
      {
        side: 'after',
        words: ['mid one', 'new'],
        now: ['head', 'mid one', 'new, changed', 'tail'],
      },
      {
        side: 'before',
        words: ['new', 'mid one'],
        now: ['head', 'new, changed', 'mid one', 'tail'],
      },
    ])(
      'never adds a new paragraph $side the part again, once it changed',
      async ({ words, now }) => {
        const dir = project('head', 'mid one', 'tail');
        const file = await exported(dir, form, 'text:mid');
        write(file, ...words);
        await done('item', 'import', dir, 'text:mid', file, '--quiet');
        await rewrite(dir, ...now);
        expect(await refused(dir, 'text:mid', file, ...options)).toEqual(BESIDE);
      },
    );

    it('takes an edit in the part, where the text around it changed', async () => {
      const dir = project('head', 'mid one', 'between', 'mid two', 'tail');
      const file = await exported(dir, form, 'text:mid');
      write(file, 'mid one', 'between', 'new', 'mid two');
      await rewrite(dir, 'other head', 'mid one', 'between', 'mid two', 'other tail');
      await done('item', 'import', dir, 'text:mid', file, '--quiet', ...options);
      const now = ['other head', 'mid one', 'between', 'new', 'mid two', 'other tail'];
      expect(await texts(dir)).toEqual(now);
    });

    it.each([
      { words: ['mid one', 'new'], head: 'other head', tail: 'tail' },
      { words: ['new', 'mid one'], head: 'head', tail: 'other tail' },
    ])('takes $words where the text on the other side changed', async ({ words, head, tail }) => {
      const dir = project('head', 'mid one', 'tail');
      const file = await exported(dir, form, 'text:mid');
      write(file, ...words);
      await rewrite(dir, head, 'mid one', tail);
      await done('item', 'import', dir, 'text:mid', file, '--quiet', ...options);
      expect(await texts(dir)).toEqual([head, ...words, tail]);
    });

    it.each([
      { words: ['mid one', 'new'], head: 'head', tail: 'other tail' },
      { words: ['new', 'mid one'], head: 'other head', tail: 'tail' },
    ])('refuses $words where the text on that side changed', async ({ words, head, tail }) => {
      const dir = project('head', 'mid one', 'tail');
      const file = await exported(dir, form, 'text:mid');
      write(file, ...words);
      await rewrite(dir, head, 'mid one', tail);
      expect(await refused(dir, 'text:mid', file, ...options)).toEqual(BESIDE);
    });

    it('refuses a second import where the edit left no text that the selector names', async () => {
      const dir = fixtureOnDisk({
        items: [
          { id: 'A', title: 'A', text: ['mid one', 'tail'].join(PARA) },
          { id: 'B', title: 'B', text: 'mid other' },
        ],
      });
      const file = await exported(dir, form, 'text:mid');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('mid one', 'changed'));
      await done('item', 'import', dir, 'text:mid', file, '--quiet');
      expect(await texts(dir)).toEqual(['changed', 'tail']);
      expect(await refused(dir, 'text:mid', file, ...options)).toEqual(OTHER_PLACE);
    });

    it('refuses an edit where the project has less text than the export read', async () => {
      const dir = project('head', 'mid one', 'mid two', 'tail');
      const file = await exported(dir, form, 'text:mid');
      write(file, 'mid one', 'mid new');
      await rewrite(dir, 'mid one');
      expect(await refused(dir, 'text:mid', file, ...options)).toEqual(OTHER_PLACE);
    });

    it('takes an edit from a file with no mark, and refuses new paragraphs at its edge', async () => {
      const dir = project('head', 'mid one', 'tail');
      const file = await exported(dir, form, 'text:mid');
      unmark(file);
      write(file, 'mid one', 'new');
      expect(await refused(dir, 'text:mid', file, ...options)).toEqual(NO_MARK);
      write(file, 'mid changed');
      await done('item', 'import', dir, 'text:mid', file, '--quiet', ...options);
      expect(await texts(dir)).toEqual(['head', 'mid changed', 'tail']);
    });
  },
);

describe.each(FORMS)('item import of a whole item, from a .%s file', (form) => {
  it('passes over an edit that the project has', async () => {
    const dir = project('one', 'tail');
    const file = await exported(dir, form, 'id:A');
    write(file, 'one, new', 'tail');
    await done('item', 'import', dir, 'id:A', file, '--quiet');
    await done('item', 'import', dir, 'id:A', file, '--quiet');
    expect(await texts(dir)).toEqual(['one, new', 'tail']);
  });
});

describe('item import of Markdown whose mark of a part is not as written', () => {
  it.each([
    ['not JSON', (text: string) => text.replace(/(<!-- part of A: )\{/, '$1')],
    ['of another item', (text: string) => text.replace('<!-- part of A', '<!-- part of B')],
    ['of another shape', (text: string) => text.replace('"before"', '"over"')],
    ['there twice', (text: string) => text.replace(/<!-- part of .*-->\n/, '$&\n$&')],
  ])('refuses a mark that is %s', async (_, change) => {
    const dir = project('mid one', 'tail');
    const file = await exported(dir, 'md', 'text:mid');
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, change(text));
    expect(fs.readFileSync(file, 'utf8')).not.toBe(text);
    expect(await refused(dir, 'text:mid', file)).toBe(
      'The comment that says which part of it the file shows is not as export writes it. Export it again and make the edit there.',
    );
  });
});
