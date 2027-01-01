/** The compiled files that a look names, each with its changes, in the words of the drift report. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { FILED, ITEMS } from '../../test/committed-files.ts';
import { kept as keepsComments } from '../../test/commented-project.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { link as linkTo } from '../../test/rtf-builder.ts';
import { bare, metadataOf, withMetadata } from '../../test/round-trip.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { folderDrift } from './folder-drift.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';
import type { UncompileFiles } from './uncompile-models.ts';

type Made = Awaited<ReturnType<typeof inMemory>>;

const TRASH: ItemSpec[] = [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }];

const filed = () => inMemory(FILED, { filed: true, format: bare, topLevel: TRASH });

/** A link of a text to the web address of its words. */
const link = (words: string) =>
  String.raw`{\field{\*\fldinst{HYPERLINK "https://${words}.test"}}{\fldrslt ${words}}}`;

/** What a look gives of each file that differs. */
async function changedIn(given: UncompileFiles) {
  const drift = await folderDrift(given);
  if (drift.state !== 'compared') {
    throw new Error(drift.state);
  }
  expect(drift.changed.map(({ file }) => file)).toEqual(drift.files);
  return drift.changed;
}

/** The lines that the command prints of the same files. */
const linesOf = async ({ given }: Made) =>
  (await uncompileChanges(await readUncompile(given))).lines;

/** Each line of a look, with the file that the command names before it. */
const saidIn = (changed: Awaited<ReturnType<typeof changedIn>>) =>
  changed.flatMap(({ file, lines, changes }) => [
    ...changes.map(({ words }) => `${file}: ${words}`),
    ...lines.map(({ of, words }) => (of === undefined ? words : `${of}: ${words}`)),
  ]);

/** Words enough that a file stays like itself where a paragraph of it goes. */
const FILLER =
  'The page opens with some words that stay. They say what the page is for, and for whom.';

/** The files of a project with a comment on a word of its first item. */
const remarked = () =>
  inMemory(
    [
      {
        ...FILED[0]!,
        text: `${FILLER} One para\\par\\par The ${linkTo('scrivcmt://C1', 'marked')} paragraph stands here now`,
        comment: { id: 'C1', text: 'Check this' },
      },
      FILED[1]!,
    ],
    { filed: true, format: bare, topLevel: TRASH, compile: keepsComments },
  );

/** A project with a change to a text, which the project changed too. */
async function bothChanged() {
  const made = await filed();
  made.edit('First words', 'Other words', path.join(made.output, 'a.md'));
  const file = path.join(made.dir, 'Files', 'Data', 'A', 'content.rtf');
  made.write(file, made.text(file).replace('First words', 'Third words'));
  return made;
}

/** A project one of whose files moved. */
async function oneMoved() {
  const made = await filed();
  await made.move('docs/a.md', 'docs/moved.md');
  return made;
}

/** A project with a new file. */
async function oneNew() {
  const made = await filed();
  made.write(path.join(made.output, 'c.md'), '# Sea\n\nQuite other text of its own.\n');
  return made;
}

/** A project one of whose files went. */
async function oneGone() {
  const made = await filed();
  made.remove(path.join(made.output, 'b.md'));
  return made;
}

/** A project with two links in a text, after a change to it. */
async function linked(piece: string, put: string) {
  const text = `See ${link('one')} and ${link('two')}.`;
  const made = await inMemory([{ ...FILED[0]!, text }, FILED[1]!], { filed: true, format: bare });
  made.edit(piece, put, path.join(made.output, 'a.md'));
  return made;
}

/** A project whose commented words went from their file, and stand in the other one where `isMoved`. */
async function remarkGone(isMoved: boolean) {
  const made = await remarked();
  const file = path.join(made.output, 'a.md');
  const [, last] = made.text(file).split('One para');
  made.edit(last!, '\n', file);
  if (isMoved) {
    made.edit('Bee words', `Bee words${last!.trimEnd()}`, path.join(made.output, 'b.md'));
  }
  return made;
}

/**
 * What gives the report each of its lists. None for one that only a picked fix or a trial fills, nor for
 * the wraps, which are no difference that a look shows.
 */
const LISTS: Record<keyof DriftReport, (() => Promise<Made>) | undefined> = {
  changes: bothChanged,
  conflicts: bothChanged,
  moved: oneMoved,
  newFiles: oneNew,
  gone: oneGone,
  linksLeft: () => linked('See one', 'See [one](https://one.test)'),
  linksOut: () => linked('one and two', 'one and that'),
  commentsOut: () => remarkGone(false),
  commentsMoved: () => remarkGone(true),
  writtenOtherwise: undefined,
  trashed: undefined,
  settings: undefined,
  choices: undefined,
};

describe('the changes of a look', () => {
  it.each(Object.entries(LISTS).flatMap(([list, make]) => (make ? [{ list, make }] : [])))(
    'say all that the command says of the $list of the report',
    async ({ list, make }) => {
      const made = await make();
      const { report, lines } = await uncompileChanges(await readUncompile(made.given));
      expect(report).toHaveProperty(`${list}[0]`);
      const changed = await changedIn(made.given);
      expect(saidIn(changed).toSorted()).toEqual(lines.toSorted());
    },
  );

  it('say that a comment goes out at its file, also where the file moved', async () => {
    const made = await remarked();
    await made.move('docs/a.md', 'docs/moved.md');
    const file = path.join(made.output, 'moved.md');
    made.edit(made.text(file).split('One para')[1]!, '\n', file);
    const [moved, ...more] = await changedIn(made.given);
    expect(more).toEqual([]);
    expect(moved!.file).toBe(file);
    const { report } = await uncompileChanges(await readUncompile(made.given));
    expect(report.commentsOut).toHaveLength(1);
    expect(saidIn([moved!])).toContain(report.commentsOut![0]);
  });

  it('name the items of a file that moved or went, and give the text of a new one', async () => {
    const [moved] = await changedIn((await oneMoved()).given);
    expect(moved!.lines.map(({ items, facts }) => ({ items, facts }))).toEqual([
      { items: undefined, facts: { kind: 'moved' } },
      {
        items: [{ id: 'A', title: 'Alpha' }],
        facts: { kind: 'path', targetFile: 'moved.md' },
      },
    ]);
    const [gone] = await changedIn((await oneGone()).given);
    expect(gone!.lines).toMatchObject([
      { items: [{ id: 'B', title: 'Beta' }], facts: { kind: 'gone' } },
    ]);
    const [came] = await changedIn((await oneNew()).given);
    expect(came!.lines).toMatchObject([{ after: '# Sea\n\nQuite other text of its own.\n' }]);
  });

  it('give the reasons that a file that went keeps its items, beside the words', async () => {
    const made = await oneGone();
    made.write(path.join(made.output, 'c.md'), '# Sea\n\nQuite other text of its own.\n');
    const [gone] = (await changedIn(made.given)).filter(({ file }) => file.endsWith('b.md'));
    const { words, facts } = gone!.lines[0]!;
    expect(facts!.why).not.toBe('');
    expect(words).toBe(`the file went, and its items stay. It cannot map back: ${facts!.why}`);
  });

  it('name an item that the project no longer holds by its title at the last commit', async () => {
    const made = await filed();
    made.edit('Bee words', 'Bee sting', path.join(made.output, 'b.md'));
    const names = await made.given.fileSystem.readdir(made.dir);
    const binder = path.join(
      made.dir,
      names.find((name) => name.endsWith('.scrivx'))!,
    );
    const item = /<BinderItem[^>]*UUID="B"[^]*?<\/BinderItem>/u;
    expect(made.text(binder)).toMatch(item);
    made.write(binder, made.text(binder).replace(item, ''));
    const [file] = await changedIn(made.given);
    expect(file!.changes).toMatchObject([{ item: { id: 'B', title: 'Beta' }, part: 'text' }]);
  });

  it('say where a text stands in its item, for one of three paragraphs alike', async () => {
    const text = ['Top.', 'See below.', 'More.', 'See below.', 'End.', 'See below.'];
    const made = await inMemory(
      [{ ...FILED[0]!, text: text.join(String.raw`\par\par `) }, FILED[1]!],
      { filed: true, format: bare },
    );
    made.edit('More.\n\nSee below.', 'More.\n\nSee above.', path.join(made.output, 'a.md'));
    made.edit('# Beta\n\nBee', '# Bravo\n\nSea', path.join(made.output, 'b.md'));
    const [first, second] = await changedIn(made.given);
    expect(first!.changes[0]!.place).toMatchObject({ previous: 'More.', next: 'End.' });
    expect(first!.changes[0]!.place!.paragraph).toBeGreaterThan(2);
    expect(second!.changes.map(({ part, place }) => [part, place])).toEqual([
      ['title', undefined],
      ['text', { paragraph: 0, previous: '', next: '' }],
    ]);
  });

  it('give the text of each change before and after, and its item', async () => {
    const made = await filed();
    made.edit('First words', 'Other words', path.join(made.output, 'a.md'));
    made.edit('# Beta', '# Bravo', path.join(made.output, 'b.md'));
    const changed = await changedIn(made.given);
    expect(changed.map(({ changes }) => changes)).toMatchObject([
      [
        {
          before: 'First words',
          after: 'Other words',
          item: { id: 'A', title: 'Alpha' },
          maps: 'item',
        },
      ],
      [{ before: '# Beta', after: '# Bravo', item: { id: 'B', title: 'Beta' }, maps: 'item' }],
    ]);
    expect(saidIn(changed)).toEqual(await linesOf(made));
  });

  it('give one change for a new document, with all of its text', async () => {
    const made = await inMemory(ITEMS, { format: bare });
    made.edit('# Beta', '# Gamma\n\nSea\n\n# Beta');
    const [file] = await changedIn(made.given);
    expect(file!.changes).toMatchObject([
      { after: '# Gamma\n\nSea', maps: 'document', newTitle: 'Gamma' },
    ]);
    expect(file!.changes[0]).not.toHaveProperty('before');
    // No item is there for it yet.
    expect(file!.changes[0]).not.toHaveProperty('item');
    expect(saidIn([file!])).toEqual(await linesOf(made));
  });

  it('give a text that went with none after it, and why it waits', async () => {
    const made = await inMemory(ITEMS, { format: bare, topLevel: TRASH });
    made.edit('\n\n# Beta\n\nBee words', '');
    const [file] = await changedIn(made.given);
    expect(file!.changes.map(({ before, after, maps }) => [before, after, maps])).toEqual([
      ['# Beta', undefined, 'none'],
      ['Bee words', undefined, 'none'],
    ]);
    for (const { why } of file!.changes) {
      expect(why).toMatch(/^The whole section of \[B\] went\./);
    }
    expect(saidIn([file!])).toEqual(await linesOf(made));
  });

  it('give what the project holds otherwise than the file, for a change that comes in', async () => {
    const made = await inMemory(ITEMS, { format: bare });
    made.edit('First words', 'First words\n\n1. a\n2. b\n1. c');
    const [file] = await changedIn(made.given);
    expect(file!.changes.map(({ otherwise }) => otherwise)).toEqual([
      expect.stringContaining('"c" is number 3 in the project'),
    ]);
  });

  it('name each change by a key of its own, which another change leaves as it is', async () => {
    const made = await filed();
    const file = path.join(made.output, 'b.md');
    made.edit('Bee words', 'Sea words\n\nDee words', file);
    const [was] = await changedIn(made.given);
    const keys = was!.changes.map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    made.edit('First', 'Other', path.join(made.output, 'a.md'));
    const [, now] = await changedIn(made.given);
    expect(now!.changes.map(({ key }) => key)).toEqual(keys);
  });

  it('say what a new file, a file that went and a file that moved come to', async () => {
    const made = await filed();
    await made.move('docs/a.md', 'docs/moved.md');
    made.edit('First', 'Other', path.join(made.output, 'moved.md'));
    made.remove(path.join(made.output, 'b.md'));
    made.write(path.join(made.output, 'c.md'), '# Sea\n\nQuite other text of its own.\n');
    const changed = await changedIn(made.given);
    const moved = changed.find(({ from }) => from !== undefined)!;
    expect(path.basename(moved.from!)).toBe('a.md');
    expect(moved.changes).toMatchObject([{ before: 'First words', after: 'Other words' }]);
    expect(saidIn(changed).toSorted()).toEqual((await linesOf(made)).toSorted());
  });

  it('say where the project changed the same words too', async () => {
    const made = await filed();
    made.edit('First words', 'Other words', path.join(made.output, 'a.md'));
    const file = path.join(made.dir, 'Files', 'Data', 'A', 'content.rtf');
    made.write(file, made.text(file).replace('First words', 'Third words'));
    const changed = await changedIn(made.given);
    expect(changed[0]!.lines).toMatchObject([
      { words: expect.stringContaining('the project changed its text too') },
    ]);
    expect(saidIn(changed)).toEqual(await linesOf(made));
  });

  it('say where the project changed the same row of the metadata, at its file', async () => {
    const made = await inMemory(ITEMS, {
      format: withMetadata,
      compile: metadataOf({ key: 'Lang', value: 'en-GB' }),
    });
    made.edit('en-GB', 'fr');
    const settings = path.join(made.dir, 'Settings', 'compile.xml');
    made.write(settings, made.text(settings).replaceAll('en-GB', 'de'));
    const changed = await changedIn(made.given);
    expect(changed[0]!.changes).toMatchObject([{ before: expect.stringContaining('en-GB') }]);
    expect(changed[0]!.changes[0]).not.toHaveProperty('item');
    expect(changed[0]!.lines).toMatchObject([
      { words: expect.stringContaining('The Metadata tab: the project changed') },
    ]);
    expect(saidIn(changed)).toEqual(await linesOf(made));
  });

  it('say which link stays in the project and which goes out', async () => {
    const text = `See ${link('one')} and ${link('two')}.`;
    const made = await inMemory([{ id: 'A', title: 'Alpha', text }, ITEMS[1]!], { format: bare });
    const was = made.text(made.output);
    made.edit('See one', 'See [one](https://one.test)');
    const kept = await changedIn(made.given);
    expect(kept[0]!.lines).toMatchObject([
      { words: expect.stringContaining('the project keeps the link "two"') },
    ]);
    expect(saidIn(kept)).toEqual(await linesOf(made));
    made.write(made.output, was);
    made.edit('one and two', 'one and that');
    const gone = await changedIn(made.given);
    expect(gone[0]!.lines).toMatchObject([
      { words: expect.stringContaining('the link "two" to https://two.test goes out') },
    ]);
    expect(saidIn(gone)).toEqual(await linesOf(made));
    // A heading that changed with its text waits for the person, and so does its link.
    made.edit('Alpha', 'Xray');
    const waits = await changedIn(made.given);
    expect(waits[0]!.lines).toEqual([]);
    expect(saidIn(waits)).toEqual(await linesOf(made));
  });

  it('name a file that only a tool makes, as the command does', async () => {
    const made = await filed();
    const other = path.join(made.output, 'list.md');
    const order = {
      ...SCRIVENER_ORDER_READER,
      whole: async (_: unknown, files: readonly { file: string; text: string }[]) => ({
        texts: new Map(files.map((each) => [each.file, each.text])),
        made: new Map([[other, 'A list\n']]),
      }),
    };
    made.write(other, 'Another list\n');
    const [file] = await changedIn({ ...made.given, order });
    expect(file).toEqual({
      file: other,
      changes: [],
      lines: [
        {
          words: `${other} is a file that a tool makes after the compile, so a change to it cannot map back.`,
        },
      ],
      choices: [],
      together: [],
    });
  });

  it('have the words that the project has, once an earlier change came in', async () => {
    const text = String.raw`First words\par\par Last words`;
    const made = await inMemory([{ ...FILED[0]!, text }, FILED[1]!], { filed: true, format: bare });
    const a = path.join(made.output, 'a.md');
    const bringBack = async () => {
      const read = await readUncompile(made.given);
      await applyUncompile(read, await uncompileChanges(read));
    };
    made.edit('First words', 'First of all the words', a);
    await bringBack();
    made.edit('Last words', 'Last sounds', a);
    const changed = await changedIn(made.given);
    expect(changed.flatMap(({ changes }) => changes)).toMatchObject([
      { before: 'Last words', after: 'Last sounds' },
    ]);
    await bringBack();
    expect(await changedIn(made.given)).toEqual([]);
  });

  it('say where the project compiles otherwise than a file, once its change came in', async () => {
    const made = await inMemory(ITEMS, {
      format(format) {
        bare(format);
        const code = format.styles!.find(({ name }) => name === 'Code Block')!;
        Object.assign(code, { prefix: '```\n', suffix: '\n```\n' });
      },
    });
    made.edit('First words', 'First words\n\n```\nlet one\n```');
    const read = await readUncompile(made.given);
    await applyUncompile(read, await uncompileChanges(read));
    const [file] = await changedIn(made.given);
    expect(file!.lines).toMatchObject([
      { words: expect.stringContaining('Compile the project to see the difference.') },
    ]);
  });
});
