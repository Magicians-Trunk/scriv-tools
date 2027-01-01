/** An uncompile of files that a person or a formatter wrapped again. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { taken } from '../../test/commented-project.ts';
import type { Made } from '../../test/commented-project.ts';
import { FILED } from '../../test/committed-files.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { drifted } from '../compile/drift-report.ts';
import { OrderError, SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { folderDrift } from './folder-drift.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';

/** The words for one line that joins. */
const joins = (made: Made, line: number, file = made.output) =>
  `${file}: The compile joins 1 wrapped line to the line before, the first on line ${line}.`;

/** A project of one text under a title, whose compile has an empty line between paragraphs. */
const project = (text: string, format: FixtureOptions['format'] = spaced) =>
  inMemory([{ id: 'A', title: 'Alpha', text }], { format });

/** A compiled text with a line end that a tool puts in. */
const byTool = (text: string) => text.replaceAll('of the', 'of\nthe');

/** An order whose tool after Write wraps the files. */
const wrapping: OrderReader = {
  ...SCRIVENER_ORDER_READER,
  whole: async (_, files) => ({
    texts: new Map(files.map(({ file, text }) => [file, byTool(text)])),
    made: new Map(),
  }),
};

/** The text of each paragraph with words that an item holds. */
async function textsOf(made: Made, id = 'A'): Promise<string[]> {
  const { project: held, documents } = await made.model();
  return readParagraphs(held, await documents.promises.text(id))
    .map(({ text }) => text.map((each) => each.text).join(''))
    .filter((text) => text !== '');
}

describe('an uncompile of wrapped lines', () => {
  it('brings nothing in of a paragraph that is only wrapped again, and says so', async () => {
    const made = await project('One two three four');
    made.edit('two three', 'two\nthree');
    const { report } = await uncompileChanges(await readUncompile(made.given));
    expect(drifted(report)).toBe(false);
    expect(report.writtenOtherwise).toEqual([joins(made, 4)]);
    const { lines, applied } = await taken(made);
    expect(lines).toEqual([joins(made, 4)]);
    expect(applied.isWhole).toBe(true);
    expect(await textsOf(made)).toEqual(['One two three four']);
  });

  it.each([
    ['a new word', 'One two\nthree big four', ['One two three big four']],
    ['a new word at the wrap', 'One two new\nthree four', ['One two new three four']],
    [
      'a new paragraph',
      'One two three four\n\nNew one\nhere',
      ['One two three four', 'New one here'],
    ],
  ])('takes wraps with %s in with no line end', async (_, now, texts) => {
    const made = await project('One two three four');
    made.edit('One two three four', now);
    const { applied } = await taken(made);
    expect(applied.isWhole).toBe(true);
    expect(await textsOf(made)).toEqual(texts);
  });

  it('takes a new word of one paragraph in beside another that is only wrapped', async () => {
    const made = await project(`One two three${PARA}${PARA}Four five six`);
    made.edit('two three', 'two\nthree');
    made.edit('six', 'six new');
    const { report, applied } = await taken(made);
    expect(report.changes).toHaveLength(1);
    expect(applied.isWhole).toBe(true);
    expect(await textsOf(made)).toEqual(['One two three', 'Four five six new']);
  });

  it('takes each line for a paragraph in a format that has each on a line of its own', async () => {
    const made = await project('One two three four', bare);
    made.edit('two three', 'two\nthree');
    const { report } = await taken(made);
    expect(report.writtenOtherwise).toBeUndefined();
    expect(await textsOf(made)).toEqual(['One two', 'three four']);
  });

  it.each([
    ['a space', ' '],
    ['a tab', '\t'],
  ])('joins the lines of a paragraph that ends with %s', async (_, end) => {
    const made = await project('One two');
    made.edit('One two', `One two\nthree four\nfive${end}\n`);
    const { report } = await taken(made);
    expect(report.writtenOtherwise).toEqual([expect.stringContaining('joins 2 wrapped lines')]);
    expect((await textsOf(made)).map((text) => text.trimEnd())).toEqual([
      'One two three four five',
    ]);
  });

  it.each([
    ['two spaces', 'One two  three', 'two  three', 'two\nthree'],
    ['a space of Thai', String.raw`\u3652?\u3607?\u3618? \u3604?\u3637?`, ' ดี', '\nดี'],
  ])('takes no change of a wrap at %s', async (_, text, was, now) => {
    const made = await project(text);
    const before = await textsOf(made);
    made.edit(was, now);
    expect(await folderDrift(made.given)).toMatchObject({ files: [] });
    const { report, applied } = await taken(made);
    expect(drifted(report)).toBe(false);
    expect(report.writtenOtherwise).toHaveLength(1);
    expect(applied.isWhole).toBe(true);
    expect(await textsOf(made)).toEqual(before);
  });

  it.each([
    ['another word before it', 'One', 'Old', 'Old two\nthree four five', undefined],
    ['a wrap after it', 'four five', 'four\nfive', 'One two\nthree four five', 5],
  ])('keeps a line end that Write wrote beside %s', async (_, was, now, reads, line) => {
    const made = await project('One two\\\nthree four five');
    made.edit(was, now);
    const read = await readUncompile(made.given);
    expect(await read.input.read(made.output)).toContain(`\n${reads}`);
    const { report } = await uncompileChanges(read);
    expect(report.writtenOtherwise).toEqual(line === undefined ? undefined : [joins(made, line)]);
  });

  it('joins a line where a hard break of the project went', async () => {
    const made = await project(String.raw`One two\\\
three four five`);
    made.edit('two\\\n', 'two\n');
    const read = await readUncompile(made.given);
    expect(await read.input.read(made.output)).toContain('One two three four five');
    expect((await uncompileChanges(read)).report.writtenOtherwise).toEqual([joins(made, 4)]);
  });

  it('takes a new file with wraps in, and names it', async () => {
    const made = await inMemory(FILED, { filed: true, format: spaced });
    const file = path.join(made.output, 'c.md');
    made.write(file, '# New\n\nSome new words\nwrapped here.\n');
    const { report, applied } = await taken(made);
    expect(report.writtenOtherwise).toEqual([joins(made, 4, file)]);
    expect(applied).toMatchObject({ isWhole: true, warnings: [] });
  });

  it.each([
    ['a new word', 'of the quick', 'of the big quick'],
    ['a word less', 'quick ', ''],
    ['other last words', 'river', 'lake at night'],
    ['a word twice at its wrap', 'by the river', 'of the park by the river'],
  ])('takes %s in where a tool wraps its paragraph again', async (_, was, now) => {
    const made = await project('One of the quick brown foxes of the forest runs by the river');
    const plain = made.text(made.output);
    const given = { ...made.given, order: wrapping };
    made.write(made.output, byTool(plain.replace(was, now)));
    const read = await readUncompile(given);
    const found = await uncompileChanges(read);
    expect(found.report.writtenOtherwise).toBeUndefined();
    expect(await applyUncompile(read, found)).toMatchObject({ isWhole: true, warnings: [] });
    expect((await made.compiled())[0]!.text).toBe(plain.replace(was, now));
  });

  it('names no line that a tool wraps for the first time, nor any where the tool fails', async () => {
    const made = await project('One old text');
    const plain = made.text(made.output);
    made.write(made.output, byTool(plain.replace('old text', 'word of the wise')));
    let runs = 0;
    const again = () => ({
      ...wrapping,
      whole: async (...[model, files]: Parameters<NonNullable<OrderReader['whole']>>) => {
        runs += 1;
        return await wrapping.whole!(model, files);
      },
    });
    const given = { ...made.given, order: { ...wrapping, again } };
    const { report } = await uncompileChanges(await readUncompile(given));
    expect(report.changes).toHaveLength(1);
    expect(report.writtenOtherwise).toBeUndefined();
    expect(runs).toBe(1);
    const failing = () => ({
      ...wrapping,
      whole: () => Promise.reject(new OrderError('The tool failed.')),
    });
    const read = await readUncompile({ ...made.given, order: { ...wrapping, again: failing } });
    expect((await uncompileChanges(read)).report.writtenOtherwise).toBeUndefined();
  });

  it('names the lines that a person wrapped in a file that a tool wraps', async () => {
    const made = await project(`One of the two words${PARA}${PARA}The last words`);
    made.write(made.output, byTool(made.text(made.output)).replace('The last', 'The\nlast'));
    const { report } = await uncompileChanges(
      await readUncompile({ ...made.given, order: wrapping }),
    );
    expect(drifted(report)).toBe(false);
    expect(report.writtenOtherwise).toEqual([joins(made, 7)]);
  });

  it('takes a new paragraph in beside one that a tool wraps', async () => {
    const made = await project(`One of the two words${PARA}${PARA}The last words`);
    const given = { ...made.given, order: wrapping };
    const compiled = byTool(made.text(made.output));
    made.write(made.output, compiled);
    const { report } = await uncompileChanges(await readUncompile(given));
    expect(drifted(report)).toBe(false);
    expect(report.writtenOtherwise).toBeUndefined();
    made.write(made.output, compiled.replace('The last', 'A new line of\nthe person\n\nThe last'));
    const read = await readUncompile(given);
    const found = await uncompileChanges(read);
    expect(found.report.writtenOtherwise).toBeUndefined();
    expect((await applyUncompile(read, found)).isWhole).toBe(true);
    expect(await textsOf(made)).toEqual([
      'One of the two words',
      'A new line of the person',
      'The last words',
    ]);
  });

  it('names a wrapped file that moved by its path now, and the look counts it only as moved', async () => {
    const text = `First words${PARA}${PARA}${'A long line that stays as it is. '.repeat(4)}`;
    const items = [{ ...FILED[0]!, text }, FILED[1]!];
    const made = await inMemory(items, { filed: true, format: spaced });
    const [from, to] = ['a.md', 'z.md'].map((name) => path.join('docs', name));
    const file = path.join(made.folder, to!);
    made.edit('First words', 'First\nwords', path.join(made.output, 'a.md'));
    const wrapped = await folderDrift(made.given);
    expect(wrapped).toMatchObject({ state: 'compared', files: [] });
    await made.move(from!, to!);
    const { report } = await uncompileChanges(await readUncompile(made.given));
    expect(report.writtenOtherwise).toEqual([
      expect.stringContaining(`${file}: The compile joins 1`),
    ]);
    expect(report.changes).toEqual([]);
  });
});
