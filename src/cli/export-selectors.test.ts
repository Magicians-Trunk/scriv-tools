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
import { sealedMarkdown } from '../markdown/items-markdown.ts';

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

/** Each file of a project, with what it holds. */
const diskText = (dir: string) =>
  new Map(
    fs
      .readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => fs.statSync(path.join(dir, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(dir, file), 'latin1')]),
  );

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

  it('takes in the one copy that the person keeps, and passes over what the project has', async () => {
    const dir = project();
    const { files, structured } = await exported(dir, ['text:mid']);
    const [box, note, last] = structured.map((item) => withWords(item, 'new words'));
    const args = ['item', 'import', dir, 'text:mid', files.structured, '--quiet'];
    fs.writeFileSync(files.structured, JSON.stringify([box, structured[1], note, last]));
    expect(await scrivTools(...args)).toMatchObject({ exit: EXIT.failed, stderr: REFUSED });
    fs.writeFileSync(files.structured, JSON.stringify([box, note, last]));
    await printed(...args);
    expect(await holding(dir, 'new words')).toEqual(['BOX', 'NOTE', 'LAST']);
    const { paragraphs } = (await exported(dir, ['id:BOX'])).structured[0]!;
    expect(paragraphs.map(({ text }) => text[0]?.text)).toEqual(['mid box', 'new words']);
  });

  it('does the same in Markdown', async () => {
    const dir = project();
    const { files, markdown } = await exported(dir, ['text:mid']);
    const args = ['item', 'import', dir, 'text:mid', files.markdown, '--quiet'];
    // The first place of each is the item's own text, and the next is its compiled text.
    const kept = markdown.replace('mid note', 'mid new note').replace('mid last', 'mid new last');
    const at = [kept.indexOf('<!-- item NOTE'), kept.indexOf('<!-- item LAST')];
    fs.writeFileSync(
      files.markdown,
      `${kept.slice(0, at[1])}${kept.slice(...at)}${kept.slice(at[1])}`,
    );
    expect(await scrivTools(...args)).toMatchObject({ exit: EXIT.failed, stderr: REFUSED });
    expect(await holding(dir, 'mid new')).toEqual(['LAST']);
    fs.writeFileSync(files.markdown, kept);
    await printed(...args);
    expect(await holding(dir, 'mid new')).toEqual(['NOTE', 'LAST']);
  });

  it('refuses it where a person changed the compiled text of a copy', async () => {
    const dir = project();
    const { files, structured } = await exported(dir, ['id:NOTE']);
    const [note] = structured;
    const copy = { ...note!, compiled: { kind: 'text', pieces: ['mine'], seal: 'none' } };
    fs.writeFileSync(files.structured, JSON.stringify([note, copy]));
    const args = ['item', 'import', dir, 'id:NOTE', files.structured, '--quiet'];
    expect(await scrivTools(...args)).toMatchObject({ exit: EXIT.failed, stderr: REFUSED });
  });

  it.each(['markdown', 'structured'] as const)(
    'passes over copies that nobody edited, in the %s form, beside an edit of another item',
    async (form) => {
      const dir = project();
      const { files, structured, markdown } = await exported(dir, ['text:mid']);
      const args = ['item', 'import', dir, 'text:mid', files[form], '--quiet'];
      const note = markdown.slice(
        markdown.indexOf('<!-- item NOTE'),
        markdown.indexOf('<!-- item LAST'),
      );
      const doubled = {
        markdown: sealedMarkdown(
          markdown.slice(0, markdown.indexOf('\n<!-- exported ')).replace(note, `${note}${note}`),
        ),
        structured: JSON.stringify([...structured, structured[1]]),
      }[form];
      const before = diskText(dir);
      fs.writeFileSync(files[form], doubled);
      await printed(...args);
      expect(diskText(dir)).toEqual(before);
      fs.writeFileSync(files[form], doubled.replace('mid last', 'mid last, new'));
      await printed(...args);
      expect(await holding(dir, 'new')).toEqual(['LAST']);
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

describe('item import of a file that nobody edited', () => {
  it.each([
    ['id:BOX'],
    ['path:Draft/Box'],
    ['field:place=sea'],
    ['text:mid'],
    ['heading:Setup'],
    ['id:BOX', 'text:mid'],
    ['path:Draft/Box', 'heading:Setup'],
    ['field:place=sea', 'text:mid'],
  ])('leaves each byte of the project as it was: %s %s', async (...selector) => {
    const dir = project();
    const { files } = await exported(dir, selector);
    const before = diskText(dir);
    for (const file of [files.markdown, files.structured]) {
      for (const options of [[], ['--force']]) {
        await printed('item', 'import', dir, ...selector, file, '--quiet', ...options);
        expect(diskText(dir)).toEqual(before);
      }
    }
  });
});

/** A project whose item has two paragraphs that match `text:mid`, with any more words after the first. */
const parts = (...words: string[]) =>
  fixtureOnDisk({
    items: [
      {
        id: 'A',
        title: 'A',
        text: ['mid one', ...words, 'between', 'mid two', 'tail'].join(PARA),
      },
    ],
  });

/** The paragraphs of the item. */
async function texts(dir: string): Promise<string[]> {
  const { structured } = await exported(dir, ['id:A']);
  return structured[0]!.paragraphs.map(({ text }) => text.map((piece) => piece.text).join(''));
}

describe('item import of a part of an item', () => {
  /** What the import says of an item whose part is not as at the export. */
  const OTHER_PLACE =
    'The command refused A and wrote nothing for it: The selector does not name the same text in it as at the export, so the import does not know where the words of the file go. Export the item by its ID and make the edit there.\n';

  const FORCES = [
    { options: [], form: 'markdown' as const },
    { options: ['--force'], form: 'markdown' as const },
    { options: [], form: 'structured' as const },
    { options: ['--force'], form: 'structured' as const },
  ];

  it.each(FORCES)(
    'passes over an edit that the project has, in the $form form with $options',
    async ({ options, form }) => {
      const dir = parts();
      const { files } = await exported(dir, ['text:mid']);
      const edited = fs.readFileSync(files[form], 'utf8').replace('mid one', 'changed one');
      fs.writeFileSync(files[form], edited);
      const args = ['item', 'import', dir, 'text:mid', files[form], '--quiet'];
      await printed(...args);
      await printed(...args, ...options);
      expect(await texts(dir)).toEqual(['changed one', 'between', 'mid two', 'tail']);
    },
  );

  it('passes over such an edit beside an empty paragraph', async () => {
    const dir = parts('');
    const { files, markdown } = await exported(dir, ['text:mid']);
    fs.writeFileSync(files.markdown, markdown.replace('mid one', 'changed one'));
    const args = ['item', 'import', dir, 'text:mid', files.markdown, '--quiet'];
    await printed(...args);
    await printed(...args);
    expect(await texts(dir)).toEqual(['changed one', '', 'between', 'mid two', 'tail']);
  });

  it.each(FORCES)(
    'puts a new paragraph in once, in the $form form with $options',
    async ({ options, form }) => {
      const dir = parts();
      const { files, markdown, structured } = await exported(dir, ['text:mid']);
      const edited = {
        markdown: markdown.replace('mid two\n', 'mid two\n\nnew words\n'),
        structured: JSON.stringify(structured.map((item) => withWords(item, 'new words'))),
      }[form];
      fs.writeFileSync(files[form], edited);
      const args = ['item', 'import', dir, 'text:mid', files[form], '--quiet'];
      await printed(...args);
      await printed(...args, ...options);
      expect(await texts(dir)).toEqual(['mid one', 'between', 'mid two', 'new words', 'tail']);
    },
  );

  it.each(FORCES)(
    'keeps text that the file never showed, in the $form form with $options',
    async ({ options, form }) => {
      const dir = parts();
      const { files } = await exported(dir, ['text:mid']);
      const whole = await exported(dir, ['id:A']);
      const more = fs.readFileSync(whole.files[form], 'utf8').replace('tail', 'mid last');
      fs.writeFileSync(whole.files[form], more);
      await printed('item', 'import', dir, 'id:A', whole.files[form], '--quiet');
      const edited = fs.readFileSync(files[form], 'utf8').replace('mid one', 'changed one');
      fs.writeFileSync(files[form], edited);
      const args = ['item', 'import', dir, 'text:mid', files[form], '--quiet', ...options];
      expect(await scrivTools(...args)).toEqual({
        exit: EXIT.failed,
        stdout: '',
        stderr: OTHER_PLACE,
      });
      expect(await texts(dir)).toEqual(['mid one', 'between', 'mid two', 'mid last']);
    },
  );

  it('refuses a part with no seal, also with --force', async () => {
    const dir = project();
    const { files, structured } = await exported(dir, ['id:NOTE', 'text:mid']);
    const { seal: _seal, ...unsealed } = withWords(structured[0]!, 'new words');
    fs.writeFileSync(files.structured, JSON.stringify([unsealed]));
    const args = ['item', 'import', dir, 'id:NOTE', 'text:mid', files.structured, '--force'];
    const { exit, stderr } = await scrivTools(...args);
    expect({ exit, stderr }).toEqual({
      exit: EXIT.failed,
      stderr: expect.stringContaining('It has no seal of its words as exported'),
    });
    expect(await holding(dir, 'new words')).toEqual([]);
  });
});

/** A file of `id:BOX text:mid` that shows none of the text of the items under Box. */
async function boxAlone() {
  const dir = project();
  const { files, structured } = await exported(dir, ['id:BOX']);
  const [box, ...under] = structured;
  const shownAs = under.map((item) => ({ ...item, seal: sealOf([]), paragraphs: [] }));
  return { dir, files, box: box!, under: shownAs };
}

describe('item import of a file with an item that its export showed nothing of', () => {
  it.each([{ options: [] }, { options: ['--force'] }])(
    'keeps the text of that item, with $options',
    async ({ options }) => {
      const { dir, files, box, under } = await boxAlone();
      const args = ['item', 'import', dir, 'id:BOX', 'text:mid', files.structured, '--quiet'];
      const before = diskText(dir);
      fs.writeFileSync(files.structured, JSON.stringify([box, ...under]));
      await printed(...args, ...options);
      expect(diskText(dir)).toEqual(before);
      const edited = JSON.stringify([box, ...under]).replace('"mid box"', '"mid box, new"');
      fs.writeFileSync(files.structured, edited);
      await printed(...args, ...options);
      expect(await holding(dir, 'mid box, new')).toEqual(['BOX']);
      expect(await holding(dir, 'mid note')).toEqual(['NOTE']);
    },
  );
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
