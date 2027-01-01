import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { sealOf } from '../compile/item-compile.ts';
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

/** Runs a command. */
const scrivTools = (...args: string[]) => streams(run.command!, args);

/** What a command prints, which has to do all that it was told. */
async function printed(...args: string[]): Promise<string> {
  const { exit, stdout, stderr } = await scrivTools(...args);
  expect({ exit, stderr }).toEqual({ exit: EXIT.done, stderr: '' });
  return stdout;
}

const heading = (text: string) => `<$Scr_H::1>${text}<!$Scr_H::1>${PARA}`;

/** A folder that matches, with an item in it that matches and one that does not, and two outside it. */
const project = () =>
  fixtureOnDisk({
    items: [
      {
        id: 'BOX',
        title: 'Box',
        type: 'Folder',
        text: 'mid box',
        custom: { place: 'sea' },
        children: [
          {
            id: 'NOTE',
            title: 'Note',
            text: `${heading('Setup')}mid note`,
            custom: { place: 'sea' },
          },
          { id: 'PLAIN', title: 'Plain', text: 'other' },
        ],
      },
      { id: 'LAST', title: 'Last', text: `${heading('End')}mid last` },
      { id: 'FAR', title: 'Far', text: 'far' },
    ],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });

/** Exports what a selector names, and gives the paths of the two files and what they hold. */
async function exported(dir: string, selector: readonly string[]) {
  const out = path.join(scratchFolder('export-selectors'), 'out');
  await printed('item', 'export', dir, ...selector, '-o', out);
  const files = { markdown: `${out}.md`, structured: `${out}.json` };
  const markdown = fs.readFileSync(files.markdown, 'utf8');
  const structured: ItemParagraphs[] = JSON.parse(fs.readFileSync(files.structured, 'utf8'));
  return { files, markdown, structured };
}

/** The IDs of the items that `item find` names. */
async function found(dir: string, selector: readonly string[]): Promise<string[]> {
  const items: { id: string }[] = JSON.parse(
    await printed('item', 'find', dir, ...selector, '--json'),
  );
  return items.map(({ id }) => id);
}

/** An item of the structured form with more words at its end. */
const withWords = (item: ItemParagraphs, words: string): ItemParagraphs => ({
  ...item,
  paragraphs: [...item.paragraphs, { text: [{ text: words }] }],
});

/** The IDs of the project's items whose text holds these words. */
async function holding(dir: string, words: string): Promise<string[]> {
  const { structured } = await exported(dir, ['path:Draft']);
  return structured
    .filter(({ paragraphs }) => JSON.stringify(paragraphs).includes(words))
    .map(({ item }) => item);
}

describe('the items that a selector names', () => {
  it.each([
    { selector: ['id:BOX'], finds: ['BOX'], brings: ['BOX', 'NOTE', 'PLAIN'] },
    { selector: ['path:Draft/Box'], finds: ['BOX'], brings: ['BOX', 'NOTE', 'PLAIN'] },
    { selector: ['field:place=sea'], finds: ['BOX', 'NOTE'], brings: ['BOX', 'NOTE', 'PLAIN'] },
    { selector: ['text:mid'], finds: ['BOX', 'NOTE', 'LAST'] },
    { selector: ['heading:Setup'], finds: ['NOTE', 'PLAIN'] },
    { selector: ['id:BOX', 'text:mid'], finds: ['BOX', 'NOTE'] },
    { selector: ['path:Draft/Box', 'text:note'], finds: ['NOTE'] },
    { selector: ['field:place=sea', 'text:mid'], finds: ['BOX', 'NOTE'] },
    { selector: ['field:place=sea', 'heading:Setup'], finds: ['NOTE', 'PLAIN'] },
  ])(
    'are the same, each once, in find, export and import: $selector',
    async ({ selector, finds, brings = finds }) => {
      const dir = project();
      expect(await found(dir, selector)).toEqual(finds);
      const { files, markdown, structured } = await exported(dir, selector);
      expect(structured.map(({ item }) => item)).toEqual(brings);
      const named = [...markdown.matchAll(/^<!-- item (\S+)/gm)].map(([, item]) => item);
      expect(named).toEqual(brings);
      const edited = structured.map((item) => withWords(item, 'new words'));
      fs.writeFileSync(files.structured, JSON.stringify(edited));
      await printed('item', 'import', dir, ...selector, files.structured, '--quiet');
      expect(await holding(dir, 'new words')).toEqual(brings);
    },
  );
});

describe('item import of a file that holds an item more than once', () => {
  const REFUSED =
    'The command refused NOTE and wrote nothing for it: The file holds it 2 times. Keep one copy of it, with your changes, and import the file again.\n';

  it.each([
    { copies: 'alike', first: 'new words', options: [] },
    { copies: 'different', first: 'my words', options: [] },
    { copies: 'different, with --force', first: 'my words', options: ['--force'] },
  ])(
    'says so and takes in only the other items, with the copies $copies',
    async ({ first, options }) => {
      const dir = project();
      const { files, structured } = await exported(dir, ['text:mid']);
      const [box, note, last] = structured.map((item) => withWords(item, 'new words'));
      const copy = withWords(structured[1]!, first);
      fs.writeFileSync(files.structured, JSON.stringify([box, copy, note, last]));
      const args = ['item', 'import', dir, 'text:mid', files.structured, '--quiet', ...options];
      expect(await scrivTools(...args)).toEqual({
        exit: EXIT.failed,
        stdout: '',
        stderr: REFUSED,
      });
      expect(await holding(dir, 'new words')).toEqual(['BOX', 'LAST']);
      expect(await holding(dir, 'my words')).toEqual([]);
    },
  );

  it('says so of the Markdown form too', async () => {
    const dir = project();
    const { files, markdown } = await exported(dir, ['id:NOTE']);
    fs.writeFileSync(files.markdown, `${markdown.replace('mid note', 'mid new')}\n${markdown}`);
    expect(await scrivTools('item', 'import', dir, 'id:NOTE', files.markdown, '--quiet')).toEqual({
      exit: EXIT.failed,
      stdout: '',
      stderr: REFUSED,
    });
    expect(await holding(dir, 'mid new')).toEqual([]);
  });
});

/** A file whose items match `text:mid`, and PLAIN, which does not, with none of its text. */
async function withPlain() {
  const dir = project();
  const { files, structured } = await exported(dir, ['text:mid']);
  const [plain] = (await exported(dir, ['id:PLAIN'])).structured;
  return { dir, files, structured, plain: { ...plain!, seal: sealOf([]), paragraphs: [] } };
}

describe('item import of a file with an item that the selector does not match', () => {
  it('takes in the others, where the file has no words for it', async () => {
    const { dir, files, structured, plain } = await withPlain();
    const edited = structured.map((item) => withWords(item, 'new words'));
    fs.writeFileSync(files.structured, JSON.stringify([...edited, plain]));
    await printed('item', 'import', dir, 'text:mid', files.structured, '--quiet');
    expect(await holding(dir, 'new words')).toEqual(['BOX', 'NOTE', 'LAST']);
  });

  it('refuses it where the file has words for it, since their place in its text is not known', async () => {
    const { dir, files, plain } = await withPlain();
    fs.writeFileSync(files.structured, JSON.stringify([withWords(plain, 'new words')]));
    expect(
      await scrivTools('item', 'import', dir, 'text:mid', files.structured, '--quiet'),
    ).toEqual({
      exit: EXIT.failed,
      stdout: '',
      stderr:
        'The command refused PLAIN and wrote nothing for it: The selector names no text in it, so the import does not know where the words of the file go. Export the item by its ID and make the edit there.\n',
    });
    expect(await holding(dir, 'new words')).toEqual([]);
  });
});
