import { describe, expect, it } from 'vite-plus/test';
import { layouts, mmd } from '../../test/compile-project.ts';
import { field, separators, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';
import type { CompileXml, MetadataValue } from './compile-xml.ts';
import type { Replacement } from './replacements.ts';
import type { Scrformat } from './scrformat.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';
import {
  bare,
  metadataOf,
  noted,
  roundTrip,
  spaced,
  unfenced,
  withMetadata,
} from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';

/** Bare sections, with the layout of their text changed. */
const laidOut = (change: (layout: SectionLayoutModel) => void) => (format: Scrformat) => {
  bare(format);
  change(layouts(format).textSection);
};

/** Bare sections with a separator of this type between them. */
const separated =
  (type: string, text = '') =>
  (format: Scrformat) => {
    bare(format);
    const chosen = { ...separators(type), before: { type, text }, between: { type, text } };
    format.separatorSettings = { folderSeparators: chosen, textSeparators: chosen };
  };

/** Compile settings with these replacements. */
const replacing =
  (...rows: Replacement[]) =>
  (settings: CompileXml) =>
    void (settings.projectSettings.replacements = rows);

/** Compile settings that give no section type a layout of the format's, so each item is as it is. */
function asIs(settings: CompileXml) {
  for (const { sectionLayouts } of settings.formats) {
    for (const choice of sectionLayouts) {
      choice.layoutId = AS_IS_LAYOUT;
    }
  }
}

/** Compile settings with no layouts, and a replacement. */
function asIsReplaced(settings: CompileXml) {
  asIs(settings);
  replacing({ replace: 'cat', with: 'dog', caseSensitive: true })(settings);
}

/** Compile settings that leave the metadata out. */
function noMetadata(settings: CompileXml) {
  delete settings.projectSettings.metadata;
}

/** A format with no titles on its sections. */
const untitledWith = (format: (made: Scrformat) => void) => (made: Scrformat) => {
  format(made);
  layouts(made).textSection.include = { text: true };
};

/** Sections with the notes after the text. */
const withNotesToo = (layout: SectionLayoutModel) =>
  void (layout.include = { titles: true, text: true, notes: true });

/** Sections with the synopsis before the text. */
const withSynopsis = (layout: SectionLayoutModel) =>
  void (layout.include = { titles: true, text: true, synopses: true });

/** A row of the format's own metadata alone, with no place for the project's. */
function withOnlyOwnRow(format: Scrformat) {
  bare(format);
  mmd(format).metadata = [{ key: 'Css', value: 'a.css' }];
}

/** A row of the format's own metadata, then the project's. */
function withOwnRow(format: Scrformat) {
  withOnlyOwnRow(format);
  mmd(format).metadata.push({ isProjectMetadataPlaceholder: true, value: '' });
}

/** Sections of text alone, with a single return between them. */
function singleReturns(format: Scrformat) {
  separated('Single')(format);
  layouts(format).textSection.include = { text: true };
}

/** Bare sections, with a Document suffix. */
function suffixed(format: Scrformat) {
  bare(format);
  format.pageLayout = { ...format.pageLayout, documentSuffix: ' END' };
}

/** A new heading before B, in a layout that writes titles in capitals. */
const headed = (text: string) => ['# BETA', `# ${text}\n\nnew\n\n# BETA`] as const;

/** A text's lines, without the spaces that end them. */
const trimmedLines = (text: string) => text.split('\n').map((line) => line.trimEnd());

describe('a footnote', () => {
  const a = { text: `One${footnote('first note')} two${footnote('other')}${PARA}${PARA}Second` };
  const fixture = { compile: noted };

  it('takes the words that changed in its definition, and no other footnote does', async () => {
    const trip = await roundTrip({ a, fixture, change: ['[^cf2]: other', '[^cf2]: another'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{first note} two{another}', '', 'Second']);
    expect(trip.report.changes).toEqual([
      { file: 'out.md', part: 'footnote', item: 'A', maps: 'item' },
    ]);
  });

  it('takes its words with a change to the paragraph that holds it', async () => {
    const tail = '[^cf2]\n\nSecond\n\n# Beta\n\nBee text\n\n[^cf1]: first ';
    const trip = await roundTrip({
      a,
      fixture,
      change: [` two${tail}note`, ` three${tail}words`],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{first words} three{other}', '', 'Second']);
  });

  it('takes its words where the text links to it', async () => {
    const trip = await roundTrip({
      a: {
        text: `See ${link('scrivcmt://C1', 'here')} and${footnote('inline')}`,
        comment: { id: 'C1', text: 'Linked words', footnote: true },
      },
      fixture,
      change: ['[^fn1]: Linked words', '[^fn1]: Linked text'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.comments).toEqual(['Linked text']);
  });

  it('takes words inside formatted text, and beside another footnote', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('a {\\b bold} note')} two${footnote('other')}` },
      fixture,
      change: ['a bold note\n\n[^cf2]: other', 'a bolder note\n\n[^cf2]: others'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{a bolder note} two{others}']);
  });

  it('takes the same words at each of two links to one comment, and refuses others', async () => {
    const here = link('scrivcmt://C1', 'here');
    const linked = {
      text: `See ${here} and ${here}`,
      comment: { id: 'C1', text: 'Words', footnote: true },
    };
    const both = await roundTrip({
      a: linked,
      fixture,
      change: ['Words\n\n[^fn2]: Words', 'Text\n\n[^fn2]: Text'],
    });
    const second = await roundTrip({
      a: linked,
      fixture,
      change: ['[^fn2]: Words', '[^fn2]: Text'],
    });
    expect(both.again).toBe(both.file);
    expect(both.comments).toEqual(['Text']);
    expect(second.first?.[0]).toEqual({ reason: 'compiles-otherwise' });
    expect(second.comments).toEqual(['Words']);
  });

  it('cannot map back where it has more than one paragraph', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote(`first${PARA}last`)} two` },
      fixture,
      change: ['last', 'end'],
    });
    expect(trip.reasons).toEqual([['footnote-elsewhere']]);
  });

  it('takes its words in each paragraph of a linked one, and refuses one more paragraph', async () => {
    const held = {
      text: `See ${link('scrivcmt://C1', 'here')}`,
      comment: { id: 'C1', text: `One word${PARA}Two words`, footnote: true },
    };
    const trip = await roundTrip({
      a: held,
      fixture,
      change: ['One word\n\tTwo', 'A word\n\tMany'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.comments).toEqual(['A word\nMany words']);
    const more = await roundTrip({ a: held, fixture, change: ['\tTwo', '\tMore\n\tTwo'] });
    expect(more.comments).toEqual(['One word\nTwo words']);
    expect(more.reasons).toEqual([['refused']]);
  });

  it('takes its words where a reference stands for it, and beside it', async () => {
    const held = {
      text: `See${footnote('[Long]')} here${PARA}${PARA}X${footnote('[Long] A long note')} y${footnote('other')}`,
    };
    const words = await roundTrip({ a: held, fixture, change: ['A long note', 'A short note'] });
    expect(words.again).toBe(words.file);
    expect(words.text).toEqual(['See{[Long]} here', '', 'X{[Long] A short note} y{other}']);
    const first = await roundTrip({ a: held, fixture, change: ['A long note', 'The long note'] });
    expect(first.text).toEqual(['See{[Long]} here', '', 'X{[Long] The long note} y{other}']);
    const beside = await roundTrip({ a: held, fixture, change: [': other', ': another'] });
    expect(beside.text).toEqual(['See{[Long]} here', '', 'X{[Long] A long note} y{another}']);
    const text = await roundTrip({ a: held, fixture, change: ['X y', 'X z'] });
    expect(text.again).toBe(text.file);
    expect(text.text).toEqual(['See{[Long]} here', '', 'X{[Long] A long note} z{other}']);
  });

  it('is told apart from a link to a comment that is gone', async () => {
    const gone = link('scrivcmt://GONE', 'lost');
    const trip = await roundTrip({
      a: {
        text: `See ${gone} and ${link('scrivcmt://C1', 'here')}`,
        comment: { id: 'C1', text: 'Linked words', footnote: true },
      },
      fixture,
      change: ['Linked words', 'Linked text'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.comments).toEqual(['Linked text']);
  });

  it('keeps a curly quote that the compile made plain, beside the words that changed', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote("He said \\'93hi\\'94 there")}` },
      fixture,
      change: ['said "hi" there', 'said "hi" here'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{He said “hi” here}']);
  });

  it('goes where its definition and its marker both went', async () => {
    const middle = '\n\nSecond\n\n# Beta\n\nBee text\n\n[^cf1]: first note';
    const trip = await roundTrip({
      a,
      fixture,
      change: [`[^cf2]${middle}\n\n[^cf2]: other`, middle],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{first note} two', '', 'Second']);
  });

  it('cannot map back where its definition went and its marker stays', async () => {
    const alone = await roundTrip({ a, fixture, change: ['\n\n[^cf2]: other', ''] });
    const beside = await roundTrip({
      a,
      fixture,
      change: [
        'two[^cf2]\n\nSecond\n\n# Beta\n\nBee text\n\n[^cf1]: first note\n\n[^cf2]: other',
        'three[^cf2]\n\nSecond\n\n# Beta\n\nBee text\n\n[^cf1]: first note',
      ],
    });
    expect(alone.reasons).toEqual([['footnote-gone']]);
    expect(beside.reasons).toEqual([['footnote-gone'], ['footnote-gone']]);
    expect(alone.text).toEqual(['One{first note} two{other}', '', 'Second']);
  });

  it('comes in new, with a marker and a definition as the compile writes them', async () => {
    const notes = '\n\n[^cf1]: first note\n\n[^cf2]: other';
    const trip = await roundTrip({
      a,
      fixture,
      change: [`Bee text${notes}`, `Bee[^cf3] text${notes}\n\n[^cf3]: a new one`],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.report.changes.map(({ part, item }) => [part, item])).toEqual([
      ['text', 'B'],
      ['footnote', 'B'],
    ]);
  });

  it('moves with its paragraph, in the item and into a new document', async () => {
    const first = 'One[^cf1] two[^cf2]';
    const moved = await roundTrip({
      a,
      fixture,
      change: [`${first}\n\nSecond`, `Second\n\n${first}`],
    });
    const split = await roundTrip({
      a: { text: `Zero${PARA}${PARA}${a.text}` },
      fixture,
      change: [first, `# New\n\n${first}`],
    });
    expect(moved.again).toBe(moved.file);
    expect(moved.text).toEqual(['Second', '', 'One{first note} two{other}']);
    expect(split.again).toBe(split.file);
    expect(split.text).toEqual(['Zero']);
  });

  it('comes in with a new document that holds it', async () => {
    const notes = 'Bee text\n\n[^cf1]: first note\n\n[^cf2]: other';
    const trip = await roundTrip({
      a,
      fixture,
      change: [`# Beta\n\n${notes}`, `# New\n\nIn[^cf3]\n\n# Beta\n\n${notes}\n\n[^cf3]: new`],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.report.changes).toEqual([
      { file: 'out.md', part: 'text', item: 'A', maps: 'document', title: 'New' },
    ]);
  });

  it('gives text after the footnotes, and a definition with no marker, no place', async () => {
    const after = await roundTrip({ a, fixture, change: [': other', ': other\n\nAfter'] });
    const loose = await roundTrip({ a, fixture, change: [': other', ': other\n\n[^x]: loose'] });
    expect(after.reasons).toEqual([['after-footnotes']]);
    expect(loose.reasons).toEqual([['after-footnotes']]);
  });

  it("cannot map back where it is in the item's notes", async () => {
    const trip = await roundTrip({
      a: { notes: `Aside${footnote('in the notes')}` },
      fixture: { ...fixture, format: laidOut(withNotesToo) },
      change: ['in the notes', 'in a note'],
    });
    expect(trip.reasons).toEqual([['footnote-elsewhere']]);
  });
});

describe('the number of a footnote', () => {
  const fixture = { compile: noted };
  const two = { text: `One${footnote('first note')} two${footnote('other')} three` };
  const bee = [{ id: 'C', title: 'Gamma', text: `Sea${footnote('sea note')} text` }];

  it.each<[string, Trip, string[]]>([
    [
      'the first one of the file comes in',
      { change: [/One([^]*)$/, (text) => `${text.replace('One', 'One[^cf1]')}\n\n[^cf1]: new`] },
      ['One{new}'],
    ],
    [
      'one comes in before the others',
      {
        a: two,
        more: bee,
        change: [
          /One[^]*/,
          () =>
            'One[^cf1] two[^cf2] three[^cf3]\n\n# Beta\n\nBee text\n\n# Gamma\n\nSea[^cf4] text' +
            '\n\n[^cf1]: new\n\n[^cf2]: first note\n\n[^cf3]: other\n\n[^cf4]: sea note',
        ],
      },
      ['One{new} two{first note} three{other}'],
    ],
    [
      'one goes from before the others',
      {
        a: two,
        more: bee,
        change: [
          /One[^]*/,
          () =>
            'One two[^cf1] three\n\n# Beta\n\nBee text\n\n# Gamma\n\nSea[^cf2] text' +
            '\n\n[^cf1]: other\n\n[^cf2]: sea note',
        ],
      },
      ['One two{other} three'],
    ],
    [
      'a marker moves in its paragraph',
      { a: two, change: ['two[^cf2] three', 'two three[^cf2]'] },
      ['One{first note} two three{other}'],
    ],
    [
      'a marker moves past one word',
      { a: two, change: ['One[^cf1] two[^cf2] three', '[^cf1]One two[^cf2] three'] },
      ['{first note}One two{other} three'],
    ],
    [
      'one goes and another comes in one paragraph',
      {
        a: { text: `One two three${footnote('first note')} four` },
        change: [
          /One[^]*/,
          () => 'One new[^cf1] two three four\n\n# Beta\n\nBee text\n\n[^cf1]: other words',
        ],
      },
      ['One new{other words} two three four'],
    ],
    [
      'two footnotes say the same',
      {
        a: { text: `One${footnote('same')} two${footnote('same')} three` },
        change: [/One[^]*/, () => 'One two[^cf1] three\n\n# Beta\n\nBee text\n\n[^cf1]: same'],
      },
      ['One two{same} three'],
    ],
  ])('means nothing where %s', async (_, trip, text) => {
    const { file, again, reasons, text: held } = await roundTrip({ fixture, ...trip });
    expect(again).toBe(file);
    expect(held).toEqual(text);
    expect(reasons.flat()).not.toContain('compiles-otherwise');
  });

  it('tells a footnote with other words from a new one before it', async () => {
    const trip = await roundTrip({
      a: { text: `One two cat${footnote('my note')}` },
      fixture,
      change: [
        /One[^]*/,
        () => 'One[^cf1] two cat[^cf2]\n\n# Beta\n\nBee text\n\n[^cf1]: new\n\n[^cf2]: our note',
      ],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One{new} two cat{our note}']);
  });

  it('is no name of its own, so the next compile gives a label of a person a number', async () => {
    const own = await roundTrip({
      fixture,
      change: ['Bee text', 'Bee[^mine] text\n\n[^mine]: my note'],
    });
    const kept = await roundTrip({
      a: two,
      fixture,
      change: [
        /One[^]*/,
        (text) => text.replace('[^cf1]', '').replace('[^cf1]: first note\n\n', ''),
      ],
    });
    expect(own.again).toContain('Bee[^cf1] text\n\n[^cf1]: my note');
    expect(kept.text).toEqual(['One two{other} three']);
  });

  it('changes nothing where the definitions stand in another order', async () => {
    const trip = await roundTrip({
      a: two,
      fixture,
      change: ['[^cf1]: first note\n\n[^cf2]: other', '[^cf2]: other\n\n[^cf1]: first note'],
    });
    expect(trip.reasons).toEqual([]);
  });

  it('stays with a marker whose paragraph changed before, beside and after it', async () => {
    const trip = await roundTrip({
      a: { text: `One small cat${footnote('first note')} ran off today` },
      fixture,
      change: ['One small cat[^cf1] ran off today', 'Some small dog[^cf1] ran off later'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Some small dog{first note} ran off later']);
  });

  it('reads a label in capitals as the one in small letters, and stays before a mark that changed', async () => {
    const capital = await roundTrip({
      fixture,
      change: ['Bee text', 'Bee[^Mine] text\n\n[^mine]: my note'],
    });
    const mark = await roundTrip({
      a: { text: `One cat${footnote('first note')}, two dogs` },
      fixture,
      change: ['[^cf1], two', '[^cf1]; two'],
    });
    expect(capital.again).toContain('Bee[^cf1] text\n\n[^cf1]: my note');
    expect(mark.text).toEqual(['One cat{first note}; two dogs']);
  });

  it('leaves a label that the text holds as typed', async () => {
    const typed = `One[^x] two${footnote('first note')}`;
    const gone = await roundTrip({
      a: { text: typed },
      fixture,
      change: [/One[^]*/, () => 'One[^x] two\n\n# Beta\n\nBee text'],
    });
    const defined = await roundTrip({
      a: { text: `One[^x] two${PARA}${PARA}[^x]: typed note` },
      fixture,
      change: ['typed note', 'typed words'],
    });
    expect(gone.again).toBe(gone.file);
    expect(gone.text).toEqual(['One[^x] two']);
    expect(defined.text).toEqual(['One[^x] two', '', '[^x]: typed words']);
    expect(defined.reasons).toEqual([undefined]);
  });

  it.each(['straße', 'İ', 'Note', '注', 'a\\]b'])(
    'reads the label %s in a file as one',
    async (label) => {
      const trip = await roundTrip({
        fixture,
        change: ['Bee text', `Bee[^${label}] text\n\n[^${label}]: my note`],
      });
      expect(trip.again).toContain('Bee[^cf1] text\n\n[^cf1]: my note');
    },
  );

  it.each([
    ['a quote stays text', '> [^x]: typed', 'One[^x]'],
    ['a list item comes in as a footnote', '* item\n\n  [^x]: typed', 'One{typed}'],
  ])('keeps a typed label, and a new one whose definition is in %s', async (_, held, one) => {
    const trip = await roundTrip({
      a: { text: ['One[^x] two', '', ...held.split('\n')].join(PARA) },
      fixture,
      change: ['One[^x] two', 'Brand new[^x] words that differ'],
    });
    const came = await roundTrip({
      fixture,
      change: [/One([^]*)/, (found) => `${found.replace('One', 'One[^x]')}\n\n${held}`],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.reasons).toEqual([undefined]);
    expect(came.text).toEqual([one]);
  });

  it('brings back the words that changed in a definition that the text holds first', async () => {
    const trip = await roundTrip({
      a: { title: '', text: `[^1]: note${PARA}${PARA}Text[^1].` },
      fixture: { ...fixture, format: untitledWith(bare) },
      change: ['note', 'other'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['[^1]: other', '', 'Text[^1].']);
  });

  it('has no place where its marker came in text of no item, in a title or in a synopsis', async () => {
    const above = await roundTrip({
      fixture,
      change: [/[^]*/, (text) => `Words[^cf1]\n\n${text}\n\n[^cf1]: new`],
    });
    const inTitle = await roundTrip({
      fixture,
      change: [/Alpha[^]*/, (text) => `${text.replace('Alpha', 'Alpha[^cf1]')}\n\n[^cf1]: new`],
    });
    expect(above.reasons).toEqual([['before-sections'], ['before-sections']]);
    const heading = await roundTrip({
      fixture,
      change: [
        /[^]*/,
        (text) => `${text.replace('# Beta', '# New[^cf1]\n\nwords\n\n# Beta')}\n\n[^cf1]: new`,
      ],
    });
    const synopsis = await roundTrip({
      a: { synopsis: 'Short words' },
      fixture: { compile: noted, format: laidOut(withSynopsis) },
      change: [/[^]*/, (text) => `${text.replace('Short', 'Short[^cf1]')}\n\n[^cf1]: new`],
    });
    expect(inTitle.title).toBe('Alpha');
    expect(inTitle.reasons).toEqual([['footnote-in-words'], ['footnote-elsewhere']]);
    expect(heading.titles).toEqual(['Alpha', 'Beta']);
    expect(heading.reasons).toEqual([
      ['footnote-in-words'],
      ['footnote-in-words'],
      ['footnote-in-words'],
    ]);
    expect(synopsis.reasons).toEqual([['footnote-in-words'], ['footnote-elsewhere']]);
  });

  it('follows a marker to another item, with what its definition says now', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('first note')}` },
      fixture,
      change: [
        'One[^cf1]\n\n# Beta\n\nBee text\n\n[^cf1]: first note',
        'One\n\n# Beta\n\nBee[^cf1] text\n\n[^cf1]: first word',
      ],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One']);
  });

  it('refuses a marker that moves past another one, and says so', async () => {
    const trip = await roundTrip({
      a: two,
      fixture,
      change: [
        /One[^]*/,
        () =>
          'One two[^cf1] three[^cf2]\n\n# Beta\n\nBee text\n\n[^cf1]: other\n\n[^cf2]: first note',
      ],
    });
    expect(trip.text).toEqual(['One{first note} two{other} three']);
    expect(trip.first).toEqual([
      {
        reason: 'refused',
        why: 'The change moves a footnote, annotation or picture past another one.',
      },
    ]);
  });

  it('takes the place of a placeholder whose words a person changed', async () => {
    const a = { text: `One${footnote('see <$projecttitle> page')}` };
    const changed = await roundTrip({ a, fixture, change: ['Fixture', 'Other'] });
    const beside = await roundTrip({ a, fixture, change: ['page', 'leaf'] });
    expect(changed.again).toBe(changed.file);
    expect(changed.text).toEqual(['One{see Other page}']);
    expect(beside.text).toEqual(['One{see <$projecttitle> leaf}']);
  });
});

describe('a layout that writes capitals', () => {
  const title = laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' }));
  const words = laidOut((layout) => void (layout.uppercasedFirstWords = 2));
  const a = { title: 'Alpha one', text: 'one two three four' };

  it('refuses the new words of a title, and names the setting', async () => {
    const trip = await roundTrip({ a, fixture: { format: title }, change: ['ONE', 'TWO'] });
    expect(trip.first).toEqual([{ reason: 'title-case', layout: 'Text Section' }]);
    expect(trip.title).toBe('Alpha one');
  });

  it.each([
    ['a word that went', ' ONE', '', 'Alpha'],
    ['a number', 'ONE', '2', 'Alpha 2'],
  ])('brings back %s in a title, and keeps its other letters', async (_, piece, put, held) => {
    const trip = await roundTrip({ a, fixture: { format: title }, change: [piece, put] });
    expect(trip.again).toBe(trip.file);
    expect(trip.title).toBe(held);
  });

  it('takes the title that the project holds now, where it compiles to the same', async () => {
    const trip = await roundTrip({
      a,
      // The item has an edit of the project's own too, so its title is no settled change.
      now: { title: 'Alpha Two', text: `${a.text} five` },
      fixture: { format: title },
      change: ['ONE', 'TWO'],
    });
    expect(trip.again).toBe(trip.file.replace('four', 'four five'));
    expect(trip.title).toBe('Alpha Two');
    expect(trip.report.conflicts).toEqual([]);
  });

  it('brings a new heading back where its title has no letters, and refuses one with them', async () => {
    const number = await roundTrip({ fixture: { format: title }, change: headed('2') });
    const letters = await roundTrip({ fixture: { format: title }, change: headed('NEW') });
    expect(number.again).toBe(number.file);
    expect(letters.reasons).toEqual([['title-case'], ['title-case']]);
  });

  it('refuses new words among the first words of the text', async () => {
    const trip = await roundTrip({ a, fixture: { format: words }, change: ['ONE', 'UNO'] });
    const document = await roundTrip({
      a,
      fixture: { format: words },
      change: ['# Beta', '# New\n\nNEW TEXT here\n\n# Beta'],
    });
    expect(trip.first).toEqual([{ reason: 'uppercased-words', layout: 'Text Section', words: 2 }]);
    expect(trip.text).toEqual([a.text]);
    expect(document.reasons).toEqual([['uppercased-words'], ['uppercased-words']]);
  });

  it.each([
    ['a number among them', 'ONE', '2', '2 two three four'],
    ['a word after them', 'four', 'five', 'one two three five'],
    ['a word after them that went', 'three ', '', 'one two four'],
  ])('brings back %s', async (_, piece, put, held) => {
    const trip = await roundTrip({ a, fixture: { format: words }, change: [piece, put] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual([held]);
  });

  it('takes the first words that the project holds now, where they compile to the same', async () => {
    const trip = await roundTrip({
      a,
      // The item has an edit of the project's own too, so its first word is no settled change.
      now: { title: 'Alpha two', text: 'uno two three four' },
      fixture: { format: words },
      change: ['ONE', 'UNO'],
    });
    expect(trip.again).toBe(trip.file.replace('Alpha one', 'Alpha two'));
    expect(trip.text).toEqual(['uno two three four']);
  });

  it('names the setting where a first word that went leaves another that is not in capitals', async () => {
    const trip = await roundTrip({ a, fixture: { format: words }, change: ['ONE ', ''] });
    expect(trip.first?.[0]).toEqual({ reason: 'compiles-otherwise' });
    expect(trip.first?.at(-1)).toEqual({
      reason: 'uppercased-words',
      layout: 'Text Section',
      words: 2,
    });
  });
});

describe('a layout with a prefix on its titles and Title off', () => {
  const format = laidOut((layout) => {
    layout.include = { text: true };
    layout.titles = { prefix: { text: 'Part' } };
  });

  it('refuses a title typed after the prefix, and names the setting', async () => {
    const typed = await roundTrip({ fixture: { format }, change: ['# Part', '# Part One'] });
    const heading = await roundTrip({
      fixture: { format },
      change: ['Bee text', 'Bee text\n\n# Part Two\n\nnew'],
    });
    const off = [{ reason: 'titles-off', layout: 'Text Section' }];
    expect(typed.first).toEqual(off);
    expect(heading.first).toEqual(off);
  });

  it('gives an item with no title the one typed after the prefix, with Title on', async () => {
    const on = laidOut((layout) => void (layout.titles = { prefix: { text: 'Part ' } }));
    const trip = await roundTrip({
      more: [{ id: 'C', text: 'Sea' }],
      fixture: { format: on },
      change: ['# Part \n\nSea', '# Part Three\n\nSea'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.titles).toEqual(['Alpha', 'Beta', 'Three']);
  });

  it("gives a change to the prefix as the layout's text", async () => {
    const trip = await roundTrip({ fixture: { format }, change: ['# Part', '# Book'] });
    expect(trip.reasons).toEqual([['layout-text']]);
  });
});

describe.each(['~', '* * *'])('a layout that writes %s for each empty line', (text) => {
  const format = laidOut((layout) => void (layout.blankLineSeparator = { text }));
  const a = { text: `one${PARA}${PARA}two` };
  const loss = { reason: 'blank-line-separator', layout: 'Text Section', separator: text };

  it('brings back a change beside one, which stays an empty line', async () => {
    const trip = await roundTrip({ a, fixture: { format }, change: ['two', 'dos'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['one', '', 'dos']);
  });

  it('takes the empty line out where its text went', async () => {
    const trip = await roundTrip({ a, fixture: { format }, change: [`${text}\n`, ''] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['one', 'two']);
  });

  it('refuses a line that says the text, in the item and in a new document', async () => {
    const typed = await roundTrip({
      a,
      fixture: { format },
      change: ['two', `two\n${text}\nthree`],
    });
    const heading = await roundTrip({
      a,
      fixture: { format },
      change: ['# Beta', `# New\n\nx\n${text}\ny\n\n# Beta`],
    });
    expect(typed.first).toEqual([loss]);
    expect(heading.first).toEqual([loss]);
    expect(typed.text).toEqual(['one', '', 'two']);
  });

  it('names the setting where a new paragraph or a rule compiles otherwise', async () => {
    const added = await roundTrip({ a, fixture: { format }, change: ['two', 'two\n\nthree'] });
    const rule = await roundTrip({ a, fixture: { format }, change: [text, '***'] });
    expect(added.first?.at(-1)).toEqual(loss);
    expect(rule.first?.at(-1)).toEqual(loss);
  });

  it('takes other text in the place of one as a line of the item', async () => {
    const trip = await roundTrip({ a, fixture: { format }, change: [text, '%%'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['one', '%%', 'two']);
  });
});

describe('a layout that puts text in a style of its own', () => {
  const format = laidOut((layout) => {
    layout.formatting = {
      override: true,
      text: {
        document: field('<$Scr_Ps::0>x<!$Scr_Ps::0>'),
        styleIds: ['F-QUOTE'],
      },
    };
  });

  it('brings a changed paragraph back in no style, as the item holds it', async () => {
    const trip = await roundTrip({ fixture: { format }, change: ['> One', '> Uno'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Uno']);
    expect(trip.styles).toEqual([undefined]);
  });

  it('keeps the own style of a paragraph beside it', async () => {
    const code = '<$Scr_Ps::0>let one<!$Scr_Ps::0>';
    const a = { text: `One${PARA}${PARA}${code}`, styles: [STYLES.codeBlock] };
    for (const change of [
      ['One', 'Uno'],
      ['let one', 'let two'],
    ] as const) {
      const trip = await roundTrip({ a, fixture: { format }, change });
      expect(trip.again).toBe(trip.file);
      expect(trip.styles).toEqual([undefined, undefined, 'Code Block']);
    }
  });

  it('refuses a new paragraph, whose style cannot be told, and names the setting', async () => {
    const trip = await roundTrip({ fixture: { format }, change: ['> One', '> One\n>\n> New'] });
    expect(trip.first).toEqual([
      { reason: 'text-style', layout: 'Text Section', style: 'Block Quote' },
    ]);
  });
});

describe('an item that compiles as it is, with no layout', () => {
  it('takes its text back', async () => {
    const fixture = { format: spaced, compile: asIs };
    const changed = await roundTrip({ fixture, change: ['One', 'Uno'] });
    const added = await roundTrip({ fixture, change: ['One', 'One\n\nNew'] });
    expect(changed.again).toBe(changed.file);
    expect(changed.text).toEqual(['Uno']);
    expect(added.again).toBe(added.file);
  });

  it('names the row that finds its new words, and no layout', async () => {
    const trip = await roundTrip({
      fixture: { compile: asIsReplaced },
      change: ['One', 'cat'],
    });
    expect(trip.first?.slice(0, 2)).toEqual([
      { reason: 'compiles-otherwise' },
      { reason: 'row-finds', list: 'project', row: 0 },
    ]);
    expect(trip.reasons.flat()).not.toContain('uppercased-words');
  });
});

describe('a replacement', () => {
  const cat: Replacement = { replace: 'cat', with: 'dog' };

  it('names the row that finds new words, beside a paragraph that went', async () => {
    const trip = await roundTrip({
      a: { text: `one${PARA}${PARA}two${PARA}${PARA}three` },
      fixture: { compile: replacing(cat) },
      change: ['one\n\ntwo\n\nthree', 'two\n\ncat'],
    });
    expect(trip.reasons.flat()).toContain('row-finds');
    expect(trip.text).toEqual(['one', '', 'two', '', 'three']);
  });

  it.each([
    ['that a person typed', 'here', 'here with a dog', 'a Cat here with a dog'],
    ['typed beside the text of the row', 'dog', 'dog, dog', 'a Cat, dog here'],
    ['that holds the text of the row', 'dog', 'dogs', 'a dogs here'],
  ])('leaves text %s as written', async (_, piece, put, held) => {
    const trip = await roundTrip({
      a: { text: 'a Cat here' },
      fixture: { compile: replacing(cat) },
      change: [piece, put],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual([held]);
  });

  it('leaves the same words of a title and of a new document as written', async () => {
    const title = await roundTrip({
      a: { title: 'A cat' },
      fixture: { compile: replacing(cat) },
      change: ['# A dog', '# A dog and a dog'],
    });
    const heading = await roundTrip({
      fixture: { compile: replacing(cat) },
      change: ['# Beta', '# A dog\n\none dog\n\n# Beta'],
    });
    expect(title.again).toBe(title.file);
    expect(title.title).toBe('A cat and a dog');
    expect(heading.again).toBe(heading.file);
    expect(heading.report.changes.map((change) => change.title)).toEqual(['A dog']);
  });

  it('keeps what it found in text that moves into a new document', async () => {
    const trip = await roundTrip({
      a: { text: `a Cat here${PARA}${PARA}one Cat` },
      fixture: { compile: replacing(cat) },
      change: ['one dog', '# New\n\none dog'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['a Cat here']);
  });

  it('runs back by what each row wrote, where a later row changes the text of one', async () => {
    const trip = await roundTrip({
      a: { text: 'a cat and dog here' },
      fixture: {
        compile: replacing(
          { ...cat, caseSensitive: true },
          { replace: 'dog', with: 'cow', caseSensitive: true },
        ),
      },
      change: ['here', 'here, cow'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['a cat and dog here, cow']);
  });

  it('names the row of each list that finds words of the change', async () => {
    const trip = await roundTrip({
      a: { text: 'One here' },
      fixture: {
        compile: replacing({ ...cat, ignore: true }, cat),
        format: (format) => {
          bare(format);
          format.replacements = [{ replace: 'c.t', with: 'cow', regex: true }];
        },
      },
      change: ['here', 'cat'],
    });
    expect(trip.first?.slice(0, 3)).toEqual([
      { reason: 'compiles-otherwise' },
      { reason: 'row-finds', list: 'project', row: 1 },
      { reason: 'row-finds', list: 'format', row: 0 },
    ]);
  });
});

describe('the metadata block', () => {
  const noted2 = { text: `One${footnote('first note')}${PARA}${PARA}Two` };
  const rows: MetadataValue[] = [
    { key: 'Title', value: 'A cat' },
    { key: 'Lang', value: 'en' },
  ];
  const fixture = { format: withMetadata, compile: metadataOf(...rows) };
  const withNotes: Partial<FixtureOptions> = {
    format: withMetadata,
    compile: (settings) => {
      metadataOf(...rows)(settings);
      noted(settings);
    },
  };

  it.each([
    ['a changed value', 'A cat', 'A dog', [{ key: 'Title', value: 'A dog' }, rows[1]]],
    ['a changed key', 'lang: en', 'locale: en', [rows[0], { key: 'locale', value: 'en' }]],
    ['a line that went', '\nlang: en', '', [rows[0]]],
    [
      'a line that came last',
      'lang: en',
      'lang: en\ncss: x',
      [...rows, { key: 'css', value: 'x' }],
    ],
    ['a line that came first', 'title:', 'css: x\ntitle:', [{ key: 'css', value: 'x' }, ...rows]],
  ])('brings %s back to the rows of the Metadata tab', async (_, piece, put, held) => {
    const trip = await roundTrip({ fixture, change: [piece, put] });
    expect(trimmedLines(trip.again)).toEqual(trimmedLines(trip.file));
    expect(trip.metadata).toEqual(held);
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.report.changes.map(({ part, maps }) => [part, maps])).toEqual([
      ['metadata', 'metadata'],
    ]);
  });

  it("brings a row back in MultiMarkdown's syntax, which has no fences", async () => {
    const trip = await roundTrip({
      fixture: { ...fixture, format: unfenced },
      change: ['A cat', 'A dog'],
    });
    expect(trip.again).toBe(trip.file);
  });

  const plain = { ...fixture, format: unfenced };
  const block = 'title: A cat  \nlang: en\n---';

  it.each<[string, Partial<FixtureOptions>, Trip['change']]>([
    ['went', fixture, [`---\n${block}\n\n`, '']],
    ['with no fences went', plain, ['Title: A cat  \nLang: en\n\n', '']],
  ])('takes each row out where the block %s whole', async (_, from, change) => {
    const trip = await roundTrip({ fixture: from, change });
    expect(trip.again).toBe(trip.file);
    expect(trip.metadata).toEqual([]);
    expect(trip.reasons).toEqual([undefined, undefined]);
    expect(trip.text).toEqual(['One']);
  });

  it.each<[string, Partial<FixtureOptions>, Trip['change']]>([
    ['lost its closing fence', fixture, [block, 'title: A cat  \nlang: en']],
    [
      'gave its place to a paragraph with a colon',
      plain,
      ['Title: A cat  \nLang: en\n\n', 'Note: be careful\n\n'],
    ],
  ])('keeps each row, and says so, where the block %s', async (_, from, change) => {
    const trip = await roundTrip({ fixture: from, change });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons[0]).toEqual(['metadata-lost']);
    expect(trip.text).toEqual(['One']);
  });

  it.each<[string, Trip['change']]>([
    ['with spaces after a fence', ['---\ntitle', '---  \ntitle']],
    ['that dots close', [block, 'title: A cat  \nlang: en\n...']],
    ['below an empty line', ['---\ntitle', '\n---\ntitle']],
    ['with Windows line ends', [/[\s\S]*/, (text: string) => text.replaceAll('\n', '\r\n')]],
  ])('reads the same block %s, with no change', async (_, change) => {
    const trip = await roundTrip({ a: noted2, fixture: withNotes, change });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons).toEqual([]);
  });

  it.each([
    ['fences', fixture, '---\ntitle: A cat', 'Words\n\n---\ntitle: A dog', ['Title', 'Lang']],
    ['no fences', plain, 'Title: A cat', 'Note: Words\n\nTitle: A dog', ['Title', 'Lang']],
  ])('takes a changed row below other text, with %s', async (_, from, piece, put, keys) => {
    const trip = await roundTrip({ fixture: from, change: [piece, put] });
    expect(trip.metadata).toEqual([{ key: keys[0], value: 'A dog' }, rows[1]]);
    expect(trip.reasons).toEqual([undefined, ['before-sections']]);
  });

  it('leaves a paragraph that starts as a key in the text of the first item', async () => {
    const trip = await roundTrip({
      a: { title: 'Alpha', text: 'Note: be careful' },
      fixture: plain,
      change: ['be careful', 'be slow'],
    });
    expect(trip.text).toEqual(['Note: be slow']);
    expect(trip.metadata).toEqual(rows);
  });

  it.each([
    ['other words', 'one\ntwo', 'one\nthree', 'one\nthree'],
    ['a colon', 'one\ntwo', 'one\ntwo: three', 'one\ntwo: three'],
    ['its first line changed', 'one\ntwo', 'six\ntwo', 'six\ntwo'],
  ])('takes %s in a value of two lines', async (_, piece, put, value) => {
    const trip = await roundTrip({
      fixture: {
        format: withMetadata,
        compile: metadataOf({ key: 'Abstract', value: 'one\ntwo' }, rows[1]!),
      },
      change: [piece, put],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.metadata).toEqual([{ key: 'Abstract', value }, rows[1]]);
  });

  it('keeps a value whose words went to a paragraph that stays out', async () => {
    const words = 'Seven quick foxes jump far.';
    const row = { key: 'Abstract', value: words };
    const compile: FixtureOptions['compile'] = (settings) => {
      metadataOf(row)(settings);
      noted(settings);
    };
    const trip = await roundTrip({
      fixture: { format: withMetadata, compile },
      change: [
        /[^]*/,
        (found) =>
          found
            .replace(words, 'Other')
            .replace('Bee text', `Bee text\n\n${words}[^x]\n\n[^x]: A **bold** note.`),
      ],
    });
    expect(trip.reasons[0]).toEqual(['words-half']);
    expect(trip.metadata).toEqual([row]);
  });

  it('gives a row with an empty key the key that the file does', async () => {
    const trip = await roundTrip({
      fixture: { format: withMetadata, compile: metadataOf({ key: '', value: 'x' }, rows[1]!) },
      change: [': x', 'css: x'],
    });
    expect(trip.metadata).toEqual([{ key: 'css', value: 'x' }, rows[1]]);
  });

  it('keeps the key and the placeholder of a row that moves, and of one with another key', async () => {
    const placed = { key: 'Title', value: '<$projecttitle>' };
    const from = { format: withMetadata, compile: metadataOf(placed, rows[1]!) };
    const moved = await roundTrip({
      fixture: from,
      change: ['title: Fixture  \nlang: en', 'lang: en  \ntitle: Fixture'],
    });
    const keyed = await roundTrip({ fixture: from, change: ['title:', 'subject:'] });
    const ours = await roundTrip({
      fixture: from,
      settings: metadataOf({ key: 'Title', value: 'Ours' }, rows[1]!),
      change: ['title: Fixture  \nlang: en', 'lang: en  \ntitle: Fixture'],
    });
    expect(moved.metadata).toEqual([rows[1], placed]);
    expect(moved.reasons).toEqual([undefined]);
    expect(keyed.metadata).toEqual([{ key: 'subject', value: '<$projecttitle>' }, rows[1]]);
    expect(ours.metadata).toEqual([rows[1], { key: 'Title', value: 'Ours' }]);
  });

  it.each<[string, Trip, string[]]>([
    [
      'between fences',
      {
        a: { text: ['x', '', '---', 'Lang: de', '---', '', 'y'].join(PARA) },
        fixture,
        change: [/^---[^]*?---\n\n/, () => ''],
      },
      ['x', '', '---', 'Lang: de', '---', '', 'y'],
    ],
    [
      'between fences at its start',
      {
        a: { title: '', text: ['---', 'Css: y', '---', '', 'x'].join(PARA) },
        fixture: { ...fixture, format: untitledWith(withMetadata) },
        change: [/^---[^]*?---\n\n/, () => ''],
      },
      ['---', 'Css: y', '---', '', 'x'],
    ],
  ])(
    'takes each row out where the block went whole, and the text has one %s',
    async (_, trip, text) => {
      const { again, file, metadata, reasons, text: now } = await roundTrip(trip);
      expect(again).toBe(file);
      expect(metadata).toEqual([]);
      expect(reasons).toEqual([undefined, undefined]);
      expect(now).toEqual(text);
    },
  );

  it.each<[string, Trip, string[]]>([
    [
      'with no fences, which changed',
      {
        a: { title: '', text: 'Lang: de is German' },
        fixture: { ...plain, format: untitledWith(unfenced) },
        change: [/^Title[^]*?German/, () => 'Lang: de is Dutch'],
      },
      ['Lang: de is Dutch'],
    ],
  ])('keeps every row where the block went, and the text has one %s', async (_, trip, text) => {
    const { metadata, reasons, text: now } = await roundTrip(trip);
    expect(metadata).toEqual(rows);
    expect(reasons[0]).toEqual(['metadata-lost']);
    expect(now).toEqual(text);
  });

  it('brings a row back beside text that reads like the block', async () => {
    const fenced = await roundTrip({
      a: { text: ['---', 'words', '---', '', '---', 'Lang: de', '---', '', 'y'].join(PARA) },
      fixture,
      change: ['A cat', 'A dog'],
    });
    const typed = await roundTrip({
      a: { title: '', text: 'Lang: de is German' },
      fixture: { ...plain, format: untitledWith(unfenced) },
      change: ['A cat', 'A dog'],
    });
    for (const { metadata, reasons } of [fenced, typed]) {
      expect(metadata).toEqual([{ key: 'Title', value: 'A dog' }, rows[1]]);
      expect(reasons).toEqual([undefined]);
    }
  });

  it('brings a row back beside a footnote that said the value of one, and changed', async () => {
    const trip = await roundTrip({
      a: { text: `One${footnote('en')}` },
      fixture: {
        ...plain,
        compile: (settings) => (noted(settings), metadataOf(...rows)(settings)),
      },
      change: [/A cat[^]*/, (found) => found.replace('A cat', 'A dog').replace(']: en', ']: new')],
    });
    expect(trip.metadata).toEqual([{ key: 'Title', value: 'A dog' }, rows[1]]);
    expect(trip.text).toEqual(['One{new}']);
  });

  it('says that the block moved below a section, and still takes a row', async () => {
    const trip = await roundTrip({
      fixture,
      change: [
        /^(---[^]*?---)\n\n([^]*)$/,
        (found) => `${found.slice(found.indexOf('# Alpha'))}\n\n---\ntitle: A dog  \nlang: en\n---`,
      ],
    });
    expect(trip.metadata).toEqual([{ key: 'Title', value: 'A dog' }, rows[1]]);
    expect(trip.reasons).toEqual([['metadata-moved'], undefined]);
    expect(trip.report.changes[0]!.reasons).toEqual([
      'The compile writes the metadata block at the top of the file, so its place is no part of the project. To take out this change, move the block back to the top.',
    ]);
  });

  it('says that the empty line below a block with no fences went', async () => {
    const trip = await roundTrip({ fixture: plain, change: ['en\n\n# Alpha', 'en\n# Alpha'] });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons).toEqual([['metadata-gap']]);
    expect(trip.report.changes[0]!.reasons).toEqual([
      'The compile writes an empty line below the metadata block. Without it, the text below reads as a part of the block. To take out this change, put the empty line back.',
    ]);
  });

  it('reads an ideographic space at the end of a value as a part of it', async () => {
    const trip = await roundTrip({ fixture, change: ['lang: en', 'lang: en\u3000'] });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons).toEqual([['metadata-otherwise']]);
  });

  it('puts rows that come and move to one place in the order of the file', async () => {
    const trip = await roundTrip({
      fixture: {
        ...fixture,
        compile: metadataOf(...rows, { key: 'Book', value: 'x' }, { key: 'Css', value: 'y' }),
      },
      change: [
        'title: A cat  \nlang: en  \nbook: x  \ncss: y',
        'css: y  \nnew: z  \ntitle: A cat  \nbook: x',
      ],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.metadata.map(({ key }) => key)).toEqual(['Css', 'new', 'Title', 'Book']);
  });

  it('keeps both lines of a value that moves with another key', async () => {
    const book = { key: 'Book', value: 'x' };
    const trip = await roundTrip({
      fixture: {
        format: unfenced,
        compile: metadataOf(...rows, book, { key: 'Abstract', value: 'one\ntwo' }),
      },
      change: [
        'Lang: en  \nBook: x  \nAbstract: one\ntwo',
        'summary: one\ntwo  \nLang: en  \nBook: x',
      ],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.metadata).toEqual([rows[0], { key: 'summary', value: 'one\ntwo' }, rows[1], book]);
  });

  it('reads two keys as one where the syntax writes them the same', async () => {
    const trip = await roundTrip({
      fixture,
      settings: metadataOf(...rows, { key: 'Css', value: 'y' }),
      change: ['lang: en', 'lang: en\ncss: x'],
    });
    const apart = await roundTrip({
      fixture: plain,
      settings: metadataOf(...rows, { key: 'Css', value: 'y' }),
      change: ['Lang: en', 'Lang: en  \ncss: x'],
    });
    expect(trip.metadata).toEqual([...rows, { key: 'Css', value: 'y' }]);
    expect(trip.report.conflicts).toEqual([{ key: 'Css', parts: ['metadata'] }]);
    expect(apart.report.conflicts).toEqual([]);
    expect(apart.metadata).toHaveLength(rows.length + 2);
  });

  it.each([
    ['a list', 'tags:\n  - a\n  - b'],
    ['a list with no spaces before it', 'tags:\n- a\n- b'],
    ['keys inside a key', 'author: x\n  mail: a'],
  ])('refuses %s whole, and makes no row of it', async (_, lines) => {
    const trip = await roundTrip({ fixture, change: ['lang: en', `lang: en\n${lines}`] });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons).toEqual([['metadata-lines']]);
  });

  it('makes no part of a value of two lines from a list or a row below it', async () => {
    const abstract = { key: 'Abstract', value: 'one\ntwo' };
    const trip = await roundTrip({
      fixture: { format: withMetadata, compile: metadataOf(rows[0]!, abstract) },
      change: ['one\ntwo', 'six\ntags:\n  - a'],
    });
    const row = await roundTrip({
      fixture: { format: withMetadata, compile: metadataOf(rows[0]!, abstract) },
      change: ['one\ntwo', 'six  \ncss: x'],
    });
    expect(trip.metadata).toEqual([rows[0], { key: 'Abstract', value: 'six' }]);
    expect(trip.reasons).toEqual([undefined, ['metadata-lines']]);
    expect(row.metadata).toEqual([
      rows[0],
      { key: 'Abstract', value: 'six' },
      { key: 'css', value: 'x' },
    ]);
  });

  it('keeps a row that moved to the place of a value of two lines that went', async () => {
    const trip = await roundTrip({
      fixture: {
        format: withMetadata,
        compile: metadataOf(
          ...rows,
          { key: 'Book', value: 'x' },
          { key: 'Abstract', value: 'one\ncat' },
        ),
      },
      change: [/title:[^]*?one\ncat\n/, () => 'lang: en  \nbook: x  \ntitle: A cat\n'],
    });
    expect(trip.metadata).toEqual([rows[1], { key: 'Book', value: 'x' }, rows[0]]);
    expect(trip.reasons).toEqual([undefined, undefined]);
  });

  it('refuses a row that lost its colon', async () => {
    const trip = await roundTrip({ fixture, change: ['lang: en', 'lang en'] });
    expect(trip.metadata).toEqual(rows);
    expect(trip.reasons).toEqual([['metadata-line']]);
  });

  it('takes the row that fits beside one that does not, and keeps every row where none can go', async () => {
    const beside = await roundTrip({
      fixture,
      change: ['A cat  \nlang: en', 'A dog  \nLang: en'],
    });
    const empty = await roundTrip({ fixture, change: ['title: A cat  \nlang: en\n', ''] });
    expect(beside.metadata).toEqual([{ key: 'Title', value: 'A dog' }, rows[1]]);
    expect(beside.reasons).toEqual([undefined, ['metadata-otherwise']]);
    expect(empty.metadata).toEqual(rows);
    expect(empty.reasons).toEqual([['metadata-otherwise'], ['metadata-otherwise']]);
  });

  it('changes nothing where the project made the same change to its rows', async () => {
    const css = { key: 'css', value: 'x' };
    const added = await roundTrip({
      fixture,
      settings: metadataOf(...rows, css),
      change: ['lang: en', 'lang: en  \ncss: x'],
    });
    const gone = await roundTrip({
      fixture,
      settings: metadataOf(rows[0]!),
      change: ['\nlang: en', ''],
    });
    expect(added.metadata).toEqual([...rows, css]);
    expect(gone.metadata).toEqual([rows[0]]);
    expect([...added.report.conflicts, ...gone.report.conflicts]).toEqual([]);
  });

  it('keeps a row of the project alone beside the same change to another', async () => {
    const [css, own] = [
      { key: 'css', value: 'x' },
      { key: 'own', value: 'y' },
    ];
    const added = await roundTrip({
      fixture,
      settings: metadataOf(...rows, css, own),
      change: ['lang: en', 'lang: en  \ncss: x'],
    });
    const gone = await roundTrip({
      fixture,
      settings: metadataOf(rows[0]!, own),
      change: ['\nlang: en', ''],
    });
    expect(added.metadata).toEqual([...rows, css, own]);
    expect(gone.metadata).toEqual([rows[0], own]);
    expect([...added.report.conflicts, ...gone.report.conflicts]).toEqual([]);
  });

  it.each([
    ['new row', [...rows, { key: 'own', value: 'y' }]],
    ['lost block', []],
  ])(
    'changes nothing of a text that the project changed too, beside a %s of its own',
    async (_, own) => {
      const trip = await roundTrip({
        a: { text: 'one two' },
        now: { text: 'one three' },
        fixture,
        settings: metadataOf(...own),
        change: ['one two', 'one three'],
      });
      expect(trip.metadata ?? []).toEqual(own);
      expect(trip.text).toEqual(['one three']);
      expect(trip.reasons).toEqual([]);
    },
  );

  it('refuses a comment, and a key whose capitals the syntax takes away', async () => {
    const comment = await roundTrip({ fixture, change: ['lang: en', '# note: hi\nlang: en'] });
    const capital = await roundTrip({ fixture, change: ['lang: en', 'Lang: en'] });
    expect(comment.reasons).toEqual([['metadata-line']]);
    expect(capital.reasons).toEqual([['metadata-otherwise']]);
    expect(comment.metadata).toEqual(rows);
    expect(capital.metadata).toEqual(rows);
  });

  it('keeps what a replacement row found in a value', async () => {
    const trip = await roundTrip({
      fixture: {
        ...fixture,
        compile: (settings) => {
          metadataOf(...rows)(settings);
          replacing({ replace: 'cat', with: 'cow' })(settings);
        },
      },
      change: ['A cow', 'One cow'],
    });
    expect(trip.metadata[0]).toEqual({ key: 'Title', value: 'One cat' });
  });

  it('keeps a placeholder beside words that changed, and refuses a change to its own', async () => {
    const placed = {
      ...fixture,
      compile: metadataOf({ key: 'Title', value: 'On <$projecttitle> x' }),
    };
    const beside = await roundTrip({ fixture: placed, change: ['On Fixture x', 'Of Fixture y'] });
    const own = await roundTrip({ fixture: placed, change: ['Fixture', 'Other'] });
    const empty = await roundTrip({
      fixture: { format: withMetadata },
      change: ['author:', 'author: Bo'],
    });
    expect(beside.again).toBe(beside.file);
    expect(beside.metadata).toEqual([{ key: 'Title', value: 'Of <$projecttitle> y' }]);
    expect(own.first).toEqual([
      { reason: 'metadata-placeholder', key: 'Title', value: 'On <$projecttitle> x' },
    ]);
    expect(empty.first).toEqual([
      { reason: 'metadata-placeholder', key: 'Author', value: '<$author>' },
    ]);
  });

  it('comes back where the file ends with the block', async () => {
    const trip = await roundTrip({
      fixture: { ...fixture, format: unfenced },
      change: ['A cat  \nLang: en\n\n# Alpha\n\nOne\n\n# Beta\n\nBee text', 'A dog\nLang: en'],
    });
    expect(trip.metadata[0]).toEqual({ key: 'Title', value: 'A dog' });
    expect(trip.reasons.flat()).toContain('section-gone');
  });

  it('keeps settings with no metadata as they are, and names one that a line needs', async () => {
    const changed = await roundTrip({ fixture, settings: noMetadata, change: ['A cat', 'A dog'] });
    const added = roundTrip({
      fixture,
      settings: noMetadata,
      change: ['lang: en', 'lang: en\ncss: x'],
    });
    expect(changed.metadata).toEqual([]);
    expect(changed.report.conflicts).toEqual([{ key: 'Title', parts: ['metadata'] }]);
    await expect(added).rejects.toThrow('a change to compile settings with no MetaData element');
  });

  it('refuses a line with no key, and a value that the compile writes otherwise', async () => {
    const line = await roundTrip({ fixture, change: ['lang: en', 'lang: en\nwords'] });
    const value = await roundTrip({ fixture, change: ['A cat', 'A — cat'] });
    expect(line.reasons).toEqual([['metadata-line']]);
    expect(value.reasons).toEqual([
      expect.arrayContaining(['compiles-otherwise', 'smart-punctuation']),
    ]);
  });

  it("keeps the project's row where the project changed it too, and says so", async () => {
    const ours = metadataOf({ key: 'Title', value: 'A cow' }, rows[1]!);
    const changed = await roundTrip({ fixture, settings: ours, change: ['A cat', 'A dog'] });
    const same = await roundTrip({ fixture, settings: ours, change: ['A cat', 'A cow'] });
    const gone = await roundTrip({
      fixture,
      settings: metadataOf(rows[1]!),
      change: ['A cat', 'A dog'],
    });
    const added = await roundTrip({
      fixture,
      settings: metadataOf(...rows, { key: 'css', value: 'y' }),
      change: ['lang: en', 'lang: en\ncss: x'],
    });
    expect(changed.metadata[0]).toEqual({ key: 'Title', value: 'A cow' });
    expect(changed.report.conflicts).toEqual([{ key: 'Title', parts: ['metadata'] }]);
    expect(same.report.conflicts).toEqual([]);
    expect(gone.report.conflicts).toEqual([{ key: 'Title', parts: ['metadata'] }]);
    expect(gone.metadata).toEqual([rows[1]]);
    expect(added.report.conflicts).toEqual([{ key: 'css', parts: ['metadata'] }]);
  });

  it('tells two rows of one key apart', async () => {
    const twice = metadataOf({ key: 'Author', value: 'Ada' }, { key: 'Author', value: 'Bo' });
    const one = { format: withMetadata, compile: twice };
    const changed = await roundTrip({ fixture: one, change: ['author: Bo', 'author: Cy'] });
    const added = await roundTrip({
      fixture: one,
      change: ['author: Bo', 'author: Bo\nauthor: Cy'],
    });
    expect(changed.again).toBe(changed.file);
    expect(changed.metadata.map(({ value }) => value)).toEqual(['Ada', 'Cy']);
    expect(changed.report.conflicts).toEqual([]);
    expect(added.metadata.map(({ value }) => value)).toEqual(['Ada', 'Bo', 'Cy']);
    expect(added.report.conflicts).toEqual([]);
  });

  it("gives a line of the format's own keys as the format's", async () => {
    const changed = await roundTrip({
      fixture: { ...fixture, format: withOwnRow },
      change: ['a.css', 'b.css'],
    });
    const added = await roundTrip({
      fixture: {
        ...fixture,
        format: withOnlyOwnRow,
      },
      change: ['a.css', 'a.css\nlang: en'],
    });
    expect(changed.reasons).toEqual([['metadata-block']]);
    expect(added.reasons).toEqual([['metadata-block']]);
  });

  it.each([
    ['fences', withMetadata],
    ['no fences', unfenced],
  ])('reads a metadata document past its empty line, with %s', async (_, format) => {
    const a = { title: 'Metadata', text: `Editor: Bob${PARA}Year: 2020${PARA}${PARA}Place: here` };
    const last = await roundTrip({ a, fixture: { format }, change: ['here', 'there'] });
    const swapped = await roundTrip({
      a,
      fixture: { format },
      change: ['Editor: Bob\nYear: 2020', 'Year: 2020\nEditor: Bob'],
    });
    expect(last.again).toBe(last.file);
    expect(last.text.at(-1)).toBe('Place: there');
    expect(swapped.again).toBe(swapped.file);
    expect(swapped.text).toEqual(['Year: 2020', 'Editor: Bob', '', 'Place: here']);
  });

  it('brings a line of a metadata document back to its item', async () => {
    const trip = await roundTrip({
      a: { title: 'Metadata', text: 'Editor: Bob' },
      fixture: { format: withMetadata },
      change: ['Bob', 'Rob'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Editor: Rob']);
  });
});

describe('paragraphs that go', () => {
  it('leave no empty one where the first two of an item go together', async () => {
    const trip = await roundTrip({
      a: { text: `One${PARA}${PARA}Two${PARA}${PARA}Three` },
      change: ['One\n\nTwo\n\n', ''],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Three']);
  });
});

describe('the text between sections', () => {
  it.each([
    ['a page break', 'PageBreak', '', '\n\n----\n\n'],
    ['a line of its own', 'Custom', '§', '\n§\n'],
    ['a rule', 'Custom', '* * *', '\n* * *\n'],
  ])('is no text of a section, with %s', async (_, type, text, written) => {
    const fixture = { format: separated(type, text) };
    const edited = await roundTrip({ fixture, change: ['One', 'One more'] });
    const added = await roundTrip({ fixture, change: [`One${written}`, `One\n\nNew${written}`] });
    const before = await roundTrip({
      fixture,
      change: ['# Beta', `# New\n\nnew text${written}# Beta`],
    });
    const last = await roundTrip({
      fixture,
      change: ['Bee text', `Bee text${written}# New\n\nnew text`],
    });
    for (const trip of [edited, added, before, last]) {
      expect(trip.again).toBe(trip.file);
      expect(trip.reasons.flat()).toEqual(trip.reasons.map(() => undefined));
    }
    expect(edited.text).toEqual(['One more']);
    expect(added.text).toEqual(['One', '', 'New']);
  });

  it('names the Separators pane where a separator changes, with metadata above or not', async () => {
    const plain = separated('Custom', '§');
    const above = (format: Scrformat) => {
      plain(format);
      mmd(format).metadata = [{ isProjectMetadataPlaceholder: true, value: '' }];
    };
    for (const format of [plain, above]) {
      const trip = await roundTrip({ fixture: { format }, change: ['\n§\n', '\n%\n'] });
      expect(trip.reasons.flat()).toContain('separator');
      expect(trip.reasons.flat()).not.toContain('metadata-block');
    }
  });

  it('brings text back on either side of a single return, and names one that went', async () => {
    const first = await roundTrip({
      fixture: { format: singleReturns },
      change: ['One  \n', 'Uno dos  \n'],
    });
    const next = await roundTrip({ fixture: { format: singleReturns }, change: ['Bee', 'Wasp'] });
    const added = await roundTrip({
      fixture: { format: singleReturns },
      change: ['One  \n', 'One\n\nNew  \n'],
    });
    const joined = await roundTrip({
      fixture: { format: singleReturns },
      change: ['One  \nBee', 'One Bee'],
    });
    for (const trip of [first, next, added]) {
      expect(trip.again).toBe(trip.file);
    }
    expect(added.text).toEqual(['One', '', 'New']);
    expect(joined.reasons.flat()).toContain('separator');
  });

  it('brings text back between two single returns, as items with no layout', async () => {
    const trip = await roundTrip({
      more: [{ id: 'C', title: 'Gamma', text: 'Sea' }],
      fixture: { format: separated('Single'), compile: asIs },
      change: ['One  \nBee text  \nSea', 'Uno  \nBee words  \nSee'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['Uno']);
  });

  it('brings text back below two separators in one block of HTML, as items with no layout', async () => {
    const trip = await roundTrip({
      a: { text: '<div>One</div>' },
      more: [{ id: 'C', title: 'Gamma', text: 'Sea' }],
      fixture: { format: separated('Custom', '§'), compile: asIs },
      change: ['\nSea', '\nSee'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.reasons).toEqual([undefined]);
  });

  it('brings back an ideographic indent that went above a separator', async () => {
    const trip = await roundTrip({
      a: { title: '', text: String.raw`\u12288 ?\u12288 ?\u30002 ?\u20057 ?` },
      fixture: { format: untitledWith(separated('Custom', '----')) },
      change: ['\u3000\u3000甲乙', '甲乙'],
    });
    expect(trip.text).toEqual(['甲乙']);
    expect(trip.reasons).toEqual([undefined]);
  });

  it('names the separator where a line right above it makes a heading of both', async () => {
    const trip = await roundTrip({
      fixture: { format: separated('PageBreak') },
      change: ['One\n\n----', 'One\n----'],
    });
    expect(trip.text).toEqual(['One']);
    expect(trip.reasons.flat()).toContain('separator');
  });

  it('finds the separator below an empty line that holds a space', async () => {
    const trip = await roundTrip({
      fixture: { format: separated('PageBreak') },
      change: ['One\n\n----', 'Uno\n \n----'],
    });
    expect(trip.text).toEqual(['Uno']);
    expect(trip.reasons).toEqual([undefined]);
  });

  it.each([
    ['a page break', 'PageBreak', '', '\n\n----\n\n'],
    ['a line of its own', 'Custom', '§', '\n§\n'],
    ['a rule', 'Custom', '* * *', '\n* * *\n'],
  ])(
    'goes between new documents where the compile wrote none, with %s',
    async (_, type, text, written) => {
      const trip = await roundTrip({
        alone: true,
        fixture: { format: separated(type, text) },
        change: ['One', `One${written}# New\n\nwords${written}# Next\n\nmore`],
      });
      expect(trip.again).toBe(trip.file);
      expect(trip.titles).toEqual(['Alpha', 'New', 'Next']);
    },
  );

  it('says that text above the first section is in no item', async () => {
    const trip = await roundTrip({ change: ['# Alpha', 'Words\n\n# Alpha'] });
    expect(trip.reasons).toEqual([['before-sections']]);
  });

  it('keeps a separator in code as code', async () => {
    const trip = await roundTrip({
      a: { styles: [STYLES.codeBlock], text: '<$Scr_Ps::0>* * *<!$Scr_Ps::0>' },
      fixture: { format: separated('Custom', '* * *') },
      change: ['Bee text', 'Bee words'],
    });
    expect(trip.again).toBe(trip.file);
  });

  it('ends with the Document suffix, which is no text of the last section', async () => {
    const text = await roundTrip({
      fixture: { format: suffixed },
      change: ['Bee text', 'Bee text more'],
    });
    const suffix = await roundTrip({ fixture: { format: suffixed }, change: ['END', 'FIN'] });
    expect(text.again).toBe(text.file);
    expect(suffix.reasons).toEqual([['document-suffix']]);
  });
});

describe('paragraph spacing that the format turns into empty lines', () => {
  it('needs an empty paragraph only where a paragraph has no spacing', async () => {
    const fixture = { format: spaced };
    const none = await roundTrip({ fixture, change: ['One', 'One\n\nNew'] });
    const some = await roundTrip({
      a: { text: '\\pard\\sa240 One' },
      fixture,
      change: ['One\n\n', 'One\n\nNew\n\n'],
    });
    expect(none.again).toBe(none.file);
    expect(none.text).toEqual(['One', '', 'New']);
    expect(some.again).toBe(some.file);
    expect(some.text).toEqual(['One', 'New']);
  });

  it('keeps each line of a block with no spacing a paragraph', async () => {
    const trip = await roundTrip({
      a: { text: `one${PARA}two` },
      fixture: { format: spaced },
      change: ['one\ntwo', 'one\ndos\ntres'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['one', 'dos', 'tres']);
  });
});
