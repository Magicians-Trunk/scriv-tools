import { describe, expect, it } from 'vite-plus/test';
import { layouts, mmd, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';
import type { Scrformat } from './scrformat.ts';
import { readModel } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { compiledChanges } from './compiled-changes.ts';
import type { TitleReading } from './compiled-changes.ts';
import type { StylesBack } from './styles-back.ts';
import { committedOf, titlesIn } from './recompile.ts';
import { prepareCompile, writeMarked } from './compile.ts';

/**
 * Two items as the fixture's layouts compile them: each in its own section, with its title as a
 * heading, then its text.
 */
const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'First para\\par\\par Second para' },
  { id: 'B', title: 'Beta', text: 'Bee text' },
];

/**
 * The uncompile's second-pass reading of each compile below: each title as the recompile of the
 * project that compiled it writes the title, with no heading held. With it, the format's styles that
 * run back.
 */
const readings = new WeakMap<BoundText, { reading: TitleReading; styles: StylesBack }>();

/** The items compiled, with the marks the compile writes, in a format changed by `format`. */
async function compiled(
  format: (format: Scrformat) => void = titled(false),
  items: ItemSpec[] = ITEMS,
): Promise<BoundText> {
  const model = await readModel(await fixtureProject({ items, format }));
  const text = writeMarked(await prepareCompile(model));
  const committed = await committedOf(model, 'out.md', {});
  const titleAt = await titlesIn(committed, model, 'out.md');
  readings.set(text, { reading: { titleAt, held: new Map() }, styles: committed.styles });
  return text;
}

/** The changes from a compile's output to `markdown`, in the second pass. */
const changesOf = (text: BoundText, markdown: string) =>
  compiledChanges(text, markdown, readings.get(text)!.reading, readings.get(text)!.styles);

/** The text with `put` in place of `piece`, once. */
function changed(text: BoundText, piece: string, put: string): string {
  return text.text.replace(piece, put);
}

/** Where `piece` is in `text`. */
function placeOf(text: string, piece: string) {
  const start = text.indexOf(piece);
  return { start, end: start + piece.length };
}

/** Titles in capitals, after the prefix "Part: ". */
function cased(format: Scrformat) {
  titled(false)(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase', prefix: { text: 'Part: ' } };
}

/** Titled sections with nothing of the layout's around them, and no metadata. */
function bare(format: Scrformat) {
  titled(false)(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  mmd(format).metadata = [];
}

/** Sections of text alone, with no title, nothing of the layout's around them, and no metadata. */
function textAlone(format: Scrformat) {
  bare(format);
  layouts(format).textSection.include = { text: true };
}

/** Bare sections whose titles run into the text after them, after the suffix ". ". */
function runIn(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { runInHead: true, suffix: { text: '. ' } };
}

/** Two items whose lists run into one Markdown list, compiled as text alone. */
const lists = () =>
  compiled(textAlone, [
    { id: 'A', title: 'Alpha', text: `Intro${PARA}${PARA}${LIST}${bullets('one', 'two')}` },
    { id: 'B', title: 'Beta', text: `${LIST}${bullets('three', 'four')}${PLAIN}${PARA}end` },
  ]);

/** Bulleted list items of list 1, one for each text. */
function bullets(...texts: string[]): string {
  return texts.map((text) => listItem(1, 0, '•', text)).join('');
}

/** Item A alone, which holds `text`, compiled as text alone. */
const alone = (text: string) => compiled(textAlone, [{ id: 'A', title: 'Alpha', text }]);

describe('compiledChanges', async () => {
  const plain = await compiled();

  it('finds no change in the text as the compile wrote it', () => {
    expect(changesOf(plain, plain.text)).toEqual([]);
  });

  it("ties a changed paragraph to the item's text", () => {
    const now = changed(plain, 'Second para', 'Second paragraph');
    expect(changesOf(plain, now)).toEqual([
      {
        part: { kind: 'text', item: 'A' },
        was: placeOf(plain.text, 'Second para'),
        now: placeOf(now, 'Second paragraph'),
      },
    ]);
  });

  it.each([
    ['one space', ' '],
    ['three spaces', '   '],
  ])('finds no change in %s before text, which Markdown leaves out', (_, indent) => {
    const now = changed(plain, 'Second para', `${indent}Second para`);
    expect(changesOf(plain, now)).toEqual([]);
  });

  it('finds the change in four spaces before text, which make it code', () => {
    const now = changed(plain, 'Second para', '    Second para');
    expect(changesOf(plain, now)).not.toEqual([]);
  });

  it("ties a renamed title to the item's title, which comes back as it is", () => {
    const now = changed(plain, '# Beta', '# Bravo');
    expect(changesOf(plain, now)).toEqual([
      {
        part: { kind: 'title', item: 'B', exact: true },
        was: placeOf(plain.text, '# Beta'),
        now: placeOf(now, '# Bravo'),
      },
    ]);
  });

  it('says a title in the case the layout gives it comes back only in part', async () => {
    const capitals = await compiled(cased);
    const now = changed(capitals, '# Part: BETA', '# Part: BRAVO');
    expect(changesOf(capitals, now).map(({ part }) => part)).toEqual([
      { kind: 'title', item: 'B', exact: false },
    ]);
  });

  it("ties the layout's own text, and the heading's hashes, to the layout of the section", async () => {
    const capitals = await compiled(cased);
    const prefix = changed(capitals, '# Part: BETA', '# Book: BETA');
    const hashes = changed(plain, '# Beta', '## Beta');
    const fence = changed(plain, '::: {file=""}\n\n# Alpha', '::: {file="a"}\n\n# Alpha');
    expect(changesOf(capitals, prefix).map(({ part }) => part)).toEqual([
      { kind: 'layout', item: 'B' },
    ]);
    expect(changesOf(plain, hashes).map(({ part }) => part)).toEqual([
      { kind: 'layout', item: 'B' },
    ]);
    expect(changesOf(plain, fence).map(({ part }) => part)).toEqual([
      { kind: 'layout', item: 'A' },
    ]);
  });

  it("ties a line of the metadata block to the project's row that wrote it, or to the format", () => {
    const row = changed(plain, 'title: Fixture', 'title: Other');
    const fence = changed(plain, 'author:\n---', 'author:\n# words\n---');
    expect(changesOf(plain, row)).toEqual([
      {
        part: { kind: 'metadata', row: 0, key: 'title' },
        was: placeOf(plain.text, 'title: Fixture'),
        now: placeOf(row, 'title: Other'),
      },
    ]);
    expect(changesOf(plain, fence).map(({ part }) => part)).toEqual([
      { kind: 'metadata', row: 1, key: '# words' },
    ]);
  });

  it('ties a paragraph that went to the item that held it', () => {
    const now = changed(plain, 'Bee text\n\n', '');
    expect(changesOf(plain, now)).toEqual([
      { part: { kind: 'text', item: 'B' }, was: placeOf(plain.text, 'Bee text') },
    ]);
  });

  it('ties a paragraph that came to the text of the item before it, after its title or text', () => {
    const afterTitle = changed(plain, '# Alpha\n\n', '# Alpha\n\nNew\n\n');
    const afterText = changed(plain, 'Bee text', 'Bee text\n\nNew');
    expect(changesOf(plain, afterTitle)).toEqual([
      {
        part: { kind: 'text', item: 'A' },
        now: placeOf(afterTitle, 'New'),
        at: plain.text.indexOf('# Alpha') + '# Alpha'.length,
      },
    ]);
    expect(changesOf(plain, afterText).map(({ part }) => part)).toEqual([
      { kind: 'text', item: 'B' },
    ]);
  });

  it("ties a paragraph that came among the layout's text to the layout", () => {
    const now = changed(
      plain,
      ':::\n\n::: {file=""}\n\n# Beta',
      ':::\n\nNew\n\n::: {file=""}\n\n# Beta',
    );
    expect(changesOf(plain, now).map(({ part }) => part)).toEqual([{ kind: 'layout', item: 'A' }]);
  });

  it('ties a paragraph that came at the start to the text after it', async () => {
    const text = await alone('One');
    expect(text.text).toBe('One');
    expect(changesOf(text, 'New\n\nOne').map(({ part }) => part)).toEqual([
      { kind: 'text', item: 'A' },
    ]);
  });

  it('ties a paragraph that came before the first title, or the metadata, to the layout', async () => {
    const titles = await compiled(bare);
    expect(titles.text).toBe('# Alpha\n\nFirst para\n\nSecond para\n\n# Beta\n\nBee text');
    expect(changesOf(titles, `Preface\n\n${titles.text}`).map(({ part }) => part)).toEqual([
      { kind: 'layout', from: 'before-sections' },
    ]);
    expect(changesOf(plain, `New\n\n${plain.text}`).map(({ part }) => part)).toEqual([
      { kind: 'layout', from: 'before-sections' },
    ]);
  });

  it('ties what came in place of no text to the layout alone', async () => {
    const empty = await alone('');
    expect(empty.text).toBe('');
    expect(changesOf(empty, 'New')).toEqual([
      { part: { kind: 'layout', from: 'before-sections' }, now: { start: 0, end: 3 }, at: 0 },
    ]);
  });

  it('pairs a heading only with a heading of its level', async () => {
    const titles = await compiled(bare);
    const now = changed(titles, '# Beta', '## Notes\n\n# Bravo');
    expect(changesOf(titles, now)).toEqual([
      {
        part: { kind: 'text', item: 'A' },
        now: placeOf(now, '## Notes'),
        at: placeOf(titles.text, 'Second para').end,
      },
      {
        part: { kind: 'title', item: 'B', exact: true },
        was: placeOf(titles.text, '# Beta'),
        now: placeOf(now, '# Bravo'),
      },
    ]);
  });

  it('pairs a block that went with one of its kind that came, and keeps the rest apart', async () => {
    const text = await alone('One\\par\\par Two');
    expect(text.text).toBe('One\n\nTwo');
    const lines = changesOf(text, '* List\n\nOther').map(({ was, now, at }) => ({
      was,
      now,
      at,
    }));
    expect(lines).toEqual([
      { now: { start: 0, end: 6 }, at: 0 },
      { was: { start: 0, end: 3 }, now: { start: 8, end: 13 } },
      { was: { start: 5, end: 8 } },
    ]);
  });

  it('puts a block that came at the start before the first block, and one at the end after the last', async () => {
    const text = await alone('One');
    expect(changesOf(text, 'New\n\nOne').map(({ at }) => at)).toEqual([0]);
    expect(changesOf(text, 'One\n\nNew').map(({ at }) => at)).toEqual([3]);
  });

  describe('in a block that parts share', async () => {
    const runs = await compiled(runIn);
    const listed = await lists();

    it('gives a run-in title and the text after it a change each', () => {
      expect(runs.text).toBe('Alpha. First para\n\nSecond para\n\nBeta. Bee text');
      const now = changed(runs, 'Alpha. First para', 'Alfa. Primo para');
      expect(changesOf(runs, now)).toEqual([
        {
          part: { kind: 'title', item: 'A', exact: true },
          was: placeOf(runs.text, 'Alpha. '),
          now: placeOf(now, 'Alfa. '),
        },
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(runs.text, 'First para'),
          now: placeOf(now, 'Primo para'),
        },
      ]);
    });

    it('reads a run-in title up to the suffix the compile writes, where the text holds the suffix too', () => {
      const now = changed(runs, 'Alpha. First para', 'Note. Other\n\nAlpha. First para. More text');
      expect(changesOf(runs, now)).toEqual([
        {
          part: { kind: 'layout', from: 'before-sections' },
          now: placeOf(now, 'Note. Other'),
          at: 0,
        },
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(runs.text, 'First para'),
          now: placeOf(now, 'First para. More text'),
        },
      ]);
    });

    it('gives a change to the text alone the place of the text, without the run-in title', () => {
      const now = changed(runs, 'First para', 'Primo para');
      expect(changesOf(runs, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(runs.text, 'First para'),
          now: placeOf(now, 'Primo para'),
        },
      ]);
    });

    it('gives words that came where the text starts to the text', () => {
      const now = changed(runs, 'Alpha. First', 'Alpha. New First');
      expect(changesOf(runs, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(runs.text, 'First para'),
          now: placeOf(now, 'New First para'),
        },
      ]);
    });

    it("gives each item's part of a list that runs on into the next item's a change", () => {
      expect(listed.text).toBe('Intro\n\n* one\n* two\n\n\n* three\n* four\n\nend');
      const now = changed(listed, 'one\n* two\n\n\n* three', 'uno\n* two\n\n\n* tres');
      expect(changesOf(listed, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(listed.text, '* one\n* two\n\n\n'),
          now: placeOf(now, '* uno\n* two\n\n\n'),
        },
        {
          part: { kind: 'text', item: 'B' },
          was: placeOf(listed.text, '* three\n* four'),
          now: placeOf(now, '* tres\n* four'),
        },
      ]);
    });

    it('gives words that came at the end of the list to the item it ends with', () => {
      const now = changed(listed, '* four', '* four\n* five');
      expect(changesOf(listed, now)).toEqual([
        {
          part: { kind: 'text', item: 'B' },
          was: placeOf(listed.text, '* three\n* four'),
          now: placeOf(now, '* three\n* four\n* five'),
        },
      ]);
    });

    it('gives a block that came after the list to the item the list ends with', () => {
      const now = changed(listed, '* four', '* four\n\nNew');
      expect(changesOf(listed, now).map(({ part }) => part)).toEqual([{ kind: 'text', item: 'B' }]);
    });

    it('splits words that went across two parts, since each part loses its own', () => {
      const now = changed(runs, 'Alpha. First para', 'para');
      expect(changesOf(runs, now)).toEqual([
        {
          part: { kind: 'title', item: 'A', exact: true },
          was: placeOf(runs.text, 'Alpha. '),
          now: { start: 0, end: 0 },
        },
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(runs.text, 'First para'),
          now: placeOf(now, 'para'),
        },
      ]);
    });

    it('gives each part the list lines it lost, with the marker of each line, across two items', () => {
      const now = changed(listed, '* two\n\n\n* three\n', '');
      expect(now).toBe('Intro\n\n* one\n* four\n\nend');
      expect(changesOf(listed, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(listed.text, '* one\n* two\n\n\n'),
          now: placeOf(now, '* one\n'),
        },
        {
          part: { kind: 'text', item: 'B' },
          was: placeOf(listed.text, '* three\n* four'),
          now: placeOf(now, '* four'),
        },
      ]);
    });

    it('gives a line added after the last line of the first item to that item', () => {
      const now = changed(listed, '* two\n', '* two\n* two-b\n');
      expect(changesOf(listed, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(listed.text, '* one\n* two\n\n\n'),
          now: placeOf(now, '* one\n* two\n* two-b\n\n\n'),
        },
      ]);
    });

    it('gives the empty lines between two items to the item whose line went with them', () => {
      const first = changed(listed, '\n\n\n* three', '');
      const last = changed(listed, '* two\n\n\n', '');
      expect(changesOf(listed, first)).toEqual([
        {
          part: { kind: 'text', item: 'B' },
          was: placeOf(listed.text, '\n\n* three\n* four'),
          now: placeOf(first, '* four'),
        },
      ]);
      expect(changesOf(listed, last)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(listed.text, '* one\n* two\n\n\n'),
          now: placeOf(last, '* one\n'),
        },
      ]);
    });

    it('keeps one change where words in place of others cross two parts', () => {
      const now = changed(listed, 'one\n* two\n\n\n* three', 'x');
      expect(changesOf(listed, now)).toEqual([
        {
          part: { kind: 'text', item: 'A' },
          was: placeOf(listed.text, '* one\n* two\n\n\n* three\n* four'),
          now: placeOf(now, '* x\n* four'),
        },
      ]);
    });

    it('gives each part of a block that went a change', () => {
      const now = changed(listed, '* one\n* two\n\n\n* three\n* four\n\n', '');
      expect(changesOf(listed, now)).toEqual([
        { part: { kind: 'text', item: 'A' }, was: placeOf(listed.text, '* one\n* two\n\n\n') },
        { part: { kind: 'text', item: 'B' }, was: placeOf(listed.text, '* three\n* four') },
      ]);
    });
  });
});
