import { describe, expect, it } from 'vite-plus/test';
import {
  annotation,
  codeSpan,
  footnote,
  LIST,
  link,
  listItem,
  PARA,
  PLAIN,
  table,
} from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';
import type { Setup, TrialResult } from '../../test/setting-trial.ts';
import { FILTER } from '../../test/setting-trials/contents.ts';
import type { Statistics } from './output-settings.ts';
import { compileModel, readText } from './compile.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { readDocumentText } from '../document/document.ts';
import { readModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';
import { findItem, indexBinder } from '../project/project.ts';

/** An embedded picture. */
const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename chart}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ffd8}}`;

/** The Statistics settings of a new format: everything but the front and back matter. */
const ALL: Statistics = {
  excludeFrontMatter: true,
  excludeBackMatter: true,
  countAllText: true,
  countMainText: true,
  includeFootnotes: true,
};

/** The Statistics settings with only the main text ticked. */
const MAIN: Statistics = { ...ALL, countAllText: false, includeFootnotes: false };

/** Compiles a project whose format has these Statistics settings, or none. */
const counting = (statistics: Statistics | undefined, setup: Setup): Promise<TrialResult> =>
  compileOn({
    ...setup,
    format: (format) => {
      setup.format?.(format);
      format.statistics = statistics;
    },
  });

/** The compiled text of one document called First. */
const textOf = async (statistics: Statistics | undefined, text: string, setup: Setup = {}) =>
  (await counting(statistics, { ...setup, text })).text;

/** A format with no Statistics settings. */
function withNoStatistics(format: Scrformat) {
  delete format.statistics;
}

/** The warnings of a compile on a count that no sample settles. */
const warned = async (statistics: Statistics, setup: Setup) =>
  (await counting(statistics, setup)).warnings.filter((each) => each.message.includes('No sample'));

/** A document with these notes and this text, whose layout writes both. */
const noted = (notes: string, text: string): Setup => ({
  item: { notes },
  text,
  format: ({ sectionLayouts }) => {
    for (const layout of sectionLayouts) {
      layout.include = { titles: false, text: true, notes: true };
    }
  },
});

/** A word with a linked footnote, beside the count of the words. */
const linkedNote: Setup = {
  item: { comment: { id: 'C', text: 'a note', footnote: true } },
  text: `<$wc> ${link('scrivcmt://C', 'one')}`,
};

/** The compiled text of a project whose items a setup gives. */
const textOfItems = async (statistics: Statistics, setup: Setup) =>
  (await counting(statistics, setup)).text;

describe('a count of the compiled text', () => {
  it('is 0 in a format with no Statistics settings, as Scrivener compiled the outstanding sample', async () => {
    expect(await textOf(undefined, 'one <$wc> <$cc> <$wc100>')).toContain('one 0 0 0');
  });

  it('counts the title and the text with Include all text on, itself as one word', async () => {
    expect(await textOf(ALL, 'one two <$wc>')).toContain('one two 4');
  });

  it('writes a count with its thousands apart', async () => {
    const text = `${'word '.repeat(1200)}<$wc100>`;
    expect(await textOf(MAIN, text)).toMatch(/ 1,200$/);
  });

  it('counts the main text alone, with Include all text off', async () => {
    expect(await textOf(MAIN, 'one two <$wc>')).toContain('one two 3');
  });

  it('counts the text of a link, and not its address', async () => {
    const linked = `see ${link('https://example.com/a/b', 'here')} <$wc>`;
    const setup: Setup = {
      compile: ({ projectSettings: { options } }) => {
        options.convertLinksToMmd = true;
        options.removeHyperlinks = false;
      },
    };
    expect(await textOf(MAIN, linked, setup)).toContain('[here](https://example.com/a/b) 3');
  });

  it('counts a word that a style starts inside as one word', async () => {
    const styled = `in${codeSpan(0, 'ter')}val <$wc>`;
    const setup: Setup = { item: { styles: ['Code Span'] } };
    expect(await textOf(MAIN, styled, setup)).toMatch(/in\S*ter\S*val 2/);
  });

  it('counts each cell of a table by itself', async () => {
    const cells = table([
      [{ text: 'one' }, { text: 'two' }],
      [{ text: 'three' }, { text: 'four' }],
    ]);
    expect(await textOf(MAIN, `${cells}${PLAIN}<$wc>`)).toMatch(/\n5$/);
  });

  it('counts the characters of a placeholder as its name has them, with each line break, and with no space where the pane says so', async () => {
    const text = `ab c${PARA}<$cc>`;
    expect(await textOf(MAIN, text)).toMatch(/\n10$/);
    expect(await textOf({ ...MAIN, spacesExcludeWhitespace: true }, text)).toMatch(/\n8$/);
  });

  it('rounds to the nearest 50, 100, 500 and 1000, and leaves a count that would be 0 as it is', async () => {
    const words = 'word '.repeat(270);
    const text = `${words}<$wc50> <$wc100> <$wc500> <$wc1000>`;
    expect(await textOf(MAIN, text)).toContain('word 250 300 500 274');
  });

  it('counts the footnotes, the comments and the annotations where the pane says so', async () => {
    const text = `<$wc> ${footnote('a note')}${annotation('one remark here')}`;
    expect(await textOf(MAIN, text)).toMatch(/\n1 /);
    expect(await textOf({ ...MAIN, includeFootnotes: true }, text)).toMatch(/\n3 /);
    expect(await textOf({ ...MAIN, includeAnnotations: true }, text)).toMatch(/\n4 /);
  });

  it('counts the metadata, the notes and the synopsis of a layout with Include all text on', async () => {
    const setup: Setup = {
      item: { notes: 'two notes', synopsis: 'the short synopsis' },
      format: ({ sectionLayouts }) => {
        for (const layout of sectionLayouts) {
          layout.include = { titles: false, text: true, notes: true, synopses: true };
        }
      },
    };
    expect(await textOf(ALL, '<$wc>', setup)).toContain('\n6\n');
    expect(await textOf({ ...MAIN, countNotes: true }, '<$wc>', setup)).toContain('\n3\n');
    const synopses = { ...MAIN, countMainText: false, countSynopses: true };
    expect(await textOf(synopses, '<$wc>', setup)).toContain('\n3\n');
  });

  it('counts a placeholder as written with Include all text off, and its value with it on', async () => {
    const text = '<$level1_title> one <$cc>';
    const setup: Setup = { item: { title: 'Two words' } };
    expect(await textOf(MAIN, text, setup)).toMatch(/ one 25$/);
    // The title and an empty line stand before the text.
    expect(await textOf(ALL, text, setup)).toMatch(/ one 30$/);
  });

  it('leaves out the metadata of a layout with Include all text off', async () => {
    const setup: Setup = {
      format: ({ sectionLayouts }) => {
        for (const layout of sectionLayouts) {
          layout.include = { titles: false, text: true, metadata: true };
        }
      },
    };
    expect(await textOf(MAIN, 'one <$wc>', setup)).toMatch(/one 2$/);
  });

  it('counts no footnote where the main text does not count', async () => {
    const notes = { ...MAIN, countMainText: false, countNotes: true, includeFootnotes: true };
    expect(await textOf(notes, `<$wc> ${footnote('a note')}`)).toMatch(/\n0 /);
  });

  it('warns of a count that no sample settles, and of no other', async () => {
    const withNotes: Setup = {
      item: { notes: 'two notes' },
      text: `<$wc> <$cc> ${footnote('a note')}`,
      format: ({ sectionLayouts }) => {
        for (const layout of sectionLayouts) {
          layout.include = { titles: false, text: true, notes: true };
        }
      },
    };
    const notes = { ...MAIN, countMainText: false, countNotes: true };
    expect(await warned(notes, withNotes)).toEqual([]);
    expect(await warned({ ...notes, spacesExcludeWhitespace: true }, withNotes)).toHaveLength(1);
    expect(await warned(ALL, { text: 'one two <$wc>' })).toEqual([]);
    expect(await warned(MAIN, { text: `one <$title> <$cc> <$wc> ${footnote('a note')}` })).toEqual(
      [],
    );
    // No sample shows the characters beside a title, or without the spaces.
    expect(await warned(ALL, { text: 'one two <$cc>' })).toHaveLength(1);
    expect(
      await warned({ ...MAIN, spacesExcludeWhitespace: true }, { text: '<$cc>' }),
    ).toHaveLength(1);
  });

  it.each<[string, Setup]>([
    ['a linked footnote', linkedNote],
    ['a numbered list', { text: `${LIST}${listItem(2, 0, '1.', 'one')}${PLAIN}<$wc>` }],
  ])('warns of the words of %s, which no sample counts', async (_, setup) => {
    expect(await warned({ ...MAIN, includeFootnotes: true }, setup)).toHaveLength(1);
  });

  it('warns of no linked footnote where the pane leaves the footnotes out', async () => {
    expect(await warned(MAIN, linkedNote)).toEqual([]);
  });

  it('counts the text of an included document, and warns of its characters', async () => {
    const setup: Setup = {
      items: [
        { id: 'A', title: 'First', text: '<$include:Second> <$wc> <$cc>' },
        { id: 'B', title: 'Second', text: 'two words', include: false },
      ],
    };
    expect(await textOfItems(MAIN, setup)).toContain('two words 4 21');
    expect(await warned(MAIN, setup)).toHaveLength(1);
  });

  it('counts the manuscript up to the end of the group, with the footnotes before it', async () => {
    const before = `one two${footnote('three four')}`;
    const setup: Setup = {
      items: [
        { id: 'A', title: 'A', text: before },
        {
          id: 'PART',
          type: 'Folder',
          title: 'Part',
          children: [{ id: 'B', title: 'B', text: `five${footnote('six seven')} <$wc>` }],
        },
        { id: 'C', title: 'C', text: 'eight nine' },
      ],
      options: { group: { kind: 'container', id: 'PART' } },
    };
    const notes = { ...MAIN, includeFootnotes: true };
    // A footnote runs on from the word before it, so each of the two takes one word less.
    expect(await textOfItems(notes, setup)).toContain('five[^cf1] 6');
    expect(await textOfItems({ ...notes, countAllText: true }, setup)).toContain('five[^cf1] 4');
  });

  it('counts an annotation across paragraphs in HTML with a line break between them', async () => {
    const setup: Setup = {
      text: `a ${annotation(`one${PARA}two`)} b <$wc> <$cc>`,
      format: (format) => {
        format.footnotesAndComments = {
          comments: { annotationPrefix: '', annotationSuffix: '', convertToHtml: true },
        };
      },
    };
    expect(await textOf({ ...MAIN, includeAnnotations: true }, setup.text!, setup)).toMatch(
      / b 6 23$/,
    );
  });

  it('counts no line break that a replacement takes out after an empty paragraph', async () => {
    const setup: Setup = {
      format: (format) => void (format.replacements = [{ replace: '\\n', with: '', regex: true }]),
    };
    // The title has 5 characters, the text 8, and the placeholder 5.
    expect(await textOf(ALL, `${PARA}one two <$cc>`, setup)).toContain('Firstone two 18');
  });

  it('warns of a count that takes in an annotation in the notes, and not of one in the text', async () => {
    const remark = `x ${annotation('one remark here')}`;
    const notes = { ...MAIN, countMainText: false, countNotes: true };
    expect(await warned(notes, noted(remark, '<$wc>'))).toHaveLength(1);
    expect(await warned(notes, noted('two notes', `<$wc> ${remark}`))).toEqual([]);
  });

  it('counts only the compile group', async () => {
    const setup: Setup = {
      items: [
        {
          id: 'PART',
          type: 'Folder',
          title: 'Part',
          children: [{ id: 'A', title: 'A', text: 'one <$wc>' }],
        },
        { id: 'B', title: 'B', text: 'left out of the group' },
      ],
      options: { group: { kind: 'container', id: 'PART' } },
    };
    expect((await counting(MAIN, setup)).text).toContain('one 2');
  });

  it('warns of each thing once, though the compile evaluates twice', async () => {
    const { leftAsWritten } = await counting(MAIN, { text: '<$wc> <$mystery>' });
    expect(leftAsWritten).toEqual(['<$mystery>']);
  });

  it('takes a picture inside a line as one character, though the Markdown names it twice', async () => {
    const setup: Setup = {
      topLevel: [
        { id: 'PIC', type: 'Other', title: 'Pic', file: { extension: 'png', content: 'bytes' } },
      ],
    };
    expect(await textOf(ALL, 'one X two <$cc>', setup)).toContain('one X two 22');
    expect(await textOf(ALL, 'one <$img:Pic> two <$cc>', setup)).toContain(
      'one ![Pic.png](Pic.png) two 22',
    );
  });

  it.each([
    ['under it, at the end', `${PICTURE}${PARA}[two words]`],
    ['above it, at the end', `[two words]${PARA}${PICTURE}`],
    ['under it, before a paragraph', `${PICTURE}${PARA}[two words]${PARA}last`],
  ])('takes a picture and its caption %s, and warns of the characters', async (_, held) => {
    const last = held.endsWith('last');
    const setup: Setup = { text: `<$wc> <$cc>${PARA}${held}` };
    const { text } = await counting(MAIN, setup);
    expect(text).toContain('![two words][');
    // The placeholders, a line break, the picture and the nine characters of its caption.
    expect(text).toContain(last ? '5 27' : '4 22');
    expect(await warned(MAIN, setup)).toHaveLength(1);
    expect(await warned(MAIN, { text: `<$wc>${PARA}${held}` })).toEqual([]);
  });

  it.each(["don't", '1,200', '3.5', 'me@home', 'a:b'])(
    'warns of the words of a text with %s, which no sample counts',
    async (word) => {
      expect(await warned(MAIN, { text: `${word} <$wc>` })).toHaveLength(1);
      expect(await warned(MAIN, { text: `${word} <$cc>` })).toEqual([]);
    },
  );

  it('warns of a count of the main text with a filter, which no sample shows', async () => {
    const filtered: Setup = {
      text: 'one <$wc>',
      set: {
        [`${FILTER}@State`]: 'On',
        [`${FILTER}@Exclude`]: 'Yes',
        [`${FILTER}@Type`]: 'Label',
        [`${FILTER}/Label`]: '2',
      },
    };
    expect(await warned(MAIN, filtered)).toHaveLength(1);
    expect(await warned(ALL, filtered)).toEqual([]);
  });

  it('keeps the footnote markers of a document before the group, whatever the group joins', async () => {
    const setup: Setup = {
      items: [
        { id: 'A', title: 'A', text: `one${footnote('two')} three${footnote('four five')}` },
        {
          id: 'PART',
          type: 'Folder',
          title: 'Part',
          children: [
            {
              id: 'B',
              title: 'B',
              text: `six${footnote('[ref]')} seven${footnote('[ref]eight')} <$wc>`,
            },
          ],
        },
      ],
      options: { group: { kind: 'container', id: 'PART' } },
    };
    const text = await textOfItems({ ...MAIN, includeFootnotes: true }, setup);
    expect(text).toContain('six[^cf1] seven 6');
  });

  it('takes a suffix that a layout writes after the subdocuments', async () => {
    const setup: Setup = {
      format: ({ sectionLayouts }) => {
        for (const layout of sectionLayouts) {
          layout.suffix = { afterSubdocs: true, document: readDocumentText('the end') };
        }
      },
    };
    expect(await textOf(ALL, '<$wc>', setup)).toContain('\n4');
  });

  it('is 0 with no Statistics settings, also where another placeholder looks ahead', async () => {
    const { text } = await compileOn({
      format: withNoStatistics,
      text: '<$wc> <$n#fig:key> <$n:fig:key>',
    });
    expect(text).toContain('0 1 1');
  });

  it('stops in a document that compiles alone', async () => {
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'First', text: '<$wc>' }],
      format: (format) => {
        format.statistics = MAIN;
      },
    });
    const item = findItem(indexBinder(project.binder), 'A');
    await expect(readText(await readModel(project), item)).rejects.toThrow(
      '<$wc> outside a whole compile',
    );
    expect(await compileModel(await readModel(project))).toContain('1');
  });
});
