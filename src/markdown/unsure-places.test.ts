import { describe, expect, it } from 'vite-plus/test';
import { withTargetFile } from '../../test/compile-project.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { ROOT } from '../../test/ingested-folder.ts';
import { asTaken, ingestTrip } from '../../test/layout-ingest.ts';
import { LISTED, prefixed } from '../../test/layout-text.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';
import { placeWords, writtenWords } from './unsure-files.ts';
import type { PicksReading, PlaceQuestion } from './unsure-files.ts';
import type { ReadingName, UnsureCause, UnsurePlace } from './unsure-places.ts';

/** Sections whose heading styles write the hashes of each level, as text of an item. */
function headingStyles(format: Scrformat) {
  spaced(format);
  for (const level of [1, 3]) {
    const name = `Heading ${level}`;
    format.styles!.push({
      name,
      id: `F-H${level}`,
      type: 'Para+Char',
      prefix: `${'#'.repeat(level)} `,
    });
  }
}

/** Adds the style Own, which writes the mark of a list. */
const withOwn = (format: Scrformat) =>
  void format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', paraPrefix: '* ' });

/** Sections in the style Own too. */
function listStyle(format: Scrformat) {
  spaced(format);
  withOwn(format);
}

/** Sections in the style Own too, whose paragraphs have no empty line between them. */
function bareListStyle(format: Scrformat) {
  bare(format);
  withOwn(format);
}

/** A replacement that writes these words. */
const writing = (words: string) => (settings: CompileXml) =>
  void (settings.projectSettings.replacements = [
    { replace: 'Q', with: words, caseSensitive: true },
  ]);

/** A replacement that writes a heading. */
const headingWritten = writing('two\n\n# B');

/** A conflict of each kind: a file, and what each reading makes of it. */
interface Conflict {
  cause: UnsureCause;
  format: (format: Scrformat) => void;
  compile?: (settings: CompileXml) => void;
  file: string;
  line: number;
  /** What each reading makes: the title and the texts of each item, and the style of each text. */
  made: {
    reading: ReadingName;
    items: string[][];
    styles: (string | undefined)[];
    again?: string;
  }[];
  said: string;
}

const SAME = 'The ingest finds no difference in what the compile writes for the two.';

const CONFLICTS: Conflict[] = [
  {
    cause: 'level',
    format: headingStyles,
    file: 'one\n\n### C\n\ntwo',
    line: 3,
    made: [
      {
        reading: 'item',
        items: [
          ['', 'one'],
          ['C', 'two'],
        ],
        styles: [undefined, undefined],
        again: 'one\n\n## C\n\ntwo',
      },
      {
        reading: 'text',
        items: [['', 'one', 'C', 'two']],
        styles: [undefined, 'Heading 3', undefined],
      },
    ],
    said: 'a.md: line 3, "### C", can be a new item "C" or text of the item before it. As a new item "C": The compile writes 1 heading at another level, the first on line 3. As text of the item before it, that text stays as the file has it.',
  },
  {
    cause: 'replacement',
    format: headingStyles,
    compile: headingWritten,
    file: '# A\n\ntwo\n\n# B\n\nthree',
    line: 5,
    made: [
      {
        reading: 'item',
        items: [
          ['A', 'two'],
          ['B', 'three'],
        ],
        styles: [undefined, undefined],
      },
      {
        reading: 'text',
        items: [['A', 'two', 'B', 'three']],
        styles: [undefined, 'Heading 1', undefined],
      },
    ],
    said: `a.md: line 5, "# B", can be a new item "B" or text of the item "A". ${SAME}`,
  },
  {
    cause: 'list',
    format: listStyle,
    file: '# A\n\n* a\n* b',
    line: 3,
    made: [
      {
        reading: 'list',
        items: [['A', 'a', 'b']],
        styles: ['no style in a list', 'no style in a list'],
      },
      { reading: 'style', items: [['A', 'a', 'b']], styles: ['Own', 'Own'] },
    ],
    said: `a.md: line 3, "* a", can be a list or paragraphs in the style "Own". ${SAME}`,
  },
];

const OWN = [{ name: 'Own', id: 'S-OWN', type: 'Para' as const }];

/** Takes the file of a conflict in, with what a person says of its places. */
const trip = ({ format, compile, file }: Conflict, picks?: PicksReading) =>
  ingestTrip(format, file, compile, OWN, [], picks);

/** Picks one reading wherever a place has it. */
const picking =
  (reading: ReadingName): PicksReading =>
  async () =>
    reading;

/** Picks none. */
const leaving: PicksReading = async () => undefined;

describe('a place of a file whose two readings conflict', () => {
  it.each(CONFLICTS)('gives both readings of a $cause, each with what it makes', async (each) => {
    const { unsure } = await trip(each, asTaken);
    expect(unsure).toHaveLength(1);
    const { cause, line, readings, taken, isAnswered } = unsure[0]!;
    expect({ cause, line, isAnswered }).toEqual({ cause: each.cause, line: each.line });
    expect(readings.map(({ reading }) => reading)).toEqual(each.made.map(({ reading }) => reading));
    expect(taken).toBe(readings[0].reading);
  });

  it.each(CONFLICTS)('takes a file with a $cause in as the person says', async (each) => {
    for (const { reading, items: made, styles, again: now = each.file } of each.made) {
      const { items, again, paragraphs, questions, left } = await trip(each, picking(reading));
      expect(items).toEqual(made);
      expect(again).toBe(now);
      expect([questions, left]).toEqual([[], []]);
      expect(paragraphs.map(([style]) => style)).toEqual(styles);
    }
  });

  it.each(CONFLICTS)('leaves a file with a $cause out with no answer', async (each) => {
    const { items, questions, left } = await trip(each, leaving);
    expect(items).toEqual([]);
    expect(questions.map(placeWords)).toEqual([each.said]);
    expect(left).toEqual([`${each.said} So the file stays out.`]);
  });
});

describe('the words of a question', () => {
  const LIST = 'As a list';
  const STYLE = 'As paragraphs in the style "Own"';
  const KEPT = 'that text stays as the file has it.';

  it.each([
    {
      name: 'a style that leaves out the empty line after a list',
      format: bareListStyle,
      file: '* a\n* b\n\ny',
      again: ['* a\n* b\n\ny', '* a\n* b\ny'],
      said: `${STYLE}: The compile leaves out empty lines before 1 block, the first on line 4. ${LIST}, ${KEPT}`,
    },
    {
      name: 'a list that gains an empty line before it',
      format: bareListStyle,
      file: 'x\n* a\n* b\ny',
      again: ['x\n\n* a\n* b y', 'x\n* a\n* b y'],
      said: `${LIST}: The compile writes empty lines more before 1 block, the first on line 2. ${STYLE}, ${KEPT}`,
    },
    {
      name: 'a list that loses the address of a link by reference',
      format: listStyle,
      file: '* [a][r]\n\n[r]: https://example.com',
      again: ['* a\n\n[r]: https://example.com', '* [a][r]\n\n[r]: https://example.com'],
      said: `${LIST}: The compile leaves out the address of 1 link, the first on line 1. ${STYLE}, ${KEPT}`,
    },
    {
      name: 'a link whose definition is in the same item',
      format: listStyle,
      file: '[r]: https://example.com\n\n* [a][r]',
      again: ['[r]: https://example.com\n\n* a', '[r]: https://example.com\n\n* a'],
      said: SAME,
    },
    {
      name: 'a list at the end of a file that ends in a line break',
      format: listStyle,
      file: '* a\n* b\n',
      again: ['* a\n* b\n', '* a\n* b\n'],
      said: SAME,
    },
    {
      name: 'a list beside text that a replacement changes for both',
      format: listStyle,
      compile: writing('R'),
      file: '* a\n* b\n\nQ',
      again: ['* a\n* b\n\nR', '* a\n* b\n\nR'],
      said: SAME,
    },
    {
      name: 'a replacement that writes a heading which skips a level',
      format: headingStyles,
      compile: writing('two\n\n### B'),
      file: '# A\n\ntwo\n\n### B\n\nthree',
      again: ['# A\n\ntwo\n\n## B\n\nthree', '# A\n\ntwo\n\n### B\n\nthree'],
      said: `As a new item "B": The compile writes 1 heading at another level, the first on line 5. As text of the item "A", ${KEPT}`,
    },
  ])('say what each reading changes of $name', async ({ format, compile, file, again, said }) => {
    for (const [at, now] of again.entries()) {
      const asked: string[] = [];
      const pick: PicksReading = async (question) => {
        asked.push(writtenWords(question));
        return question.readings[at]!.reading;
      };
      const made = await ingestTrip(format, file, compile, OWN, [], pick);
      expect(made.again).toBe(now);
      expect(asked).toEqual([said]);
    }
  });

  it('leave out what the compile writes otherwise for both readings', async () => {
    const quote = { name: 'Remark', type: 'Para' } as const;
    const asked: string[] = [];
    const { otherwise } = await ingestTrip(
      (format) => {
        listStyle(format);
        format.styles!.push({ ...quote, id: 'F-REMARK', prefix: '> Note:\n', paraPrefix: '> ' });
      },
      '* a\n* b\n\n> Note:\n> one\n> \n> two\n',
      undefined,
      [...OWN, { ...quote, id: 'S-REMARK' }],
      [],
      async (question) => {
        asked.push(writtenWords(question));
        return 'list';
      },
    );
    expect(asked).toEqual([SAME]);
    expect(otherwise).toEqual([
      'Line 6 is a quote mark alone after text in the style Remark. The compile does not write that mark.',
    ]);
  });
});

describe('the text of a layout that stands alone', () => {
  it('is a place whose readings conflict, and each reading loses no text', async () => {
    const file = '* red\n    * blue\n\n# Alpha\n\n* red\n    * blue';
    const { unsure } = await ingestTrip(prefixed(LISTED), file, undefined, undefined, [], asTaken);
    expect(unsure.filter(({ cause }) => cause === 'layout')).toHaveLength(1);
    for (const reading of ['item', 'text'] as const) {
      const { again, questions } = await ingestTrip(
        prefixed(LISTED),
        file,
        undefined,
        undefined,
        [],
        picking(reading),
      );
      expect(questions).toEqual([]);
      expect(again).toBe(file);
    }
  });
});

describe('the questions of a file', () => {
  const TWO = 'one\n\n### C\n\ntwo\n\n#### D\n\nthree\n\n##### E\n\nfour';

  it('come one after another, and an answer can end the later ones', async () => {
    const asked: PlaceQuestion[] = [];
    const { items } = await ingestTrip(
      headingStyles,
      TWO,
      undefined,
      undefined,
      [],
      async (each) => {
        asked.push(each);
        return 'item';
      },
    );
    expect(asked.map(({ words }) => words)).toEqual(['### C']);
    expect(items.map(([title]) => title)).toEqual(['', 'C', 'D', 'E']);
  });

  it('keep each answer before the next question of the same file', async () => {
    const file = '# A\n\n* a\n* b\n\nmid\n\n* c\n* d';
    const picks: ReadingName[] = ['style', 'list'];
    const { paragraphs, again, questions } = await ingestTrip(
      listStyle,
      file,
      undefined,
      OWN,
      [],
      async () => picks.shift(),
    );
    expect(paragraphs.map(([style]) => style)).toEqual([
      'Own',
      'Own',
      undefined,
      'no style in a list',
      'no style in a list',
    ]);
    expect([again, questions, picks]).toEqual([file, [], []]);
  });

  it('do not come where no style writes the hashes of a heading', async () => {
    const file = 'one\n\n### C\n\ntwo';
    const { again, questions, otherwise } = await ingestTrip(
      spaced,
      file,
      undefined,
      undefined,
      [],
      leaving,
    );
    expect([again, questions]).toEqual(['one\n\n## C\n\ntwo', []]);
    expect(otherwise).toEqual([
      'The compile writes 1 heading at another level, the first on line 3.',
    ]);
  });

  it('do not come where a list is raw markup by both readings', async () => {
    const file = '* a[^1]\n\n[^1]: note';
    const { unsure, questions } = await ingestTrip(listStyle, file, undefined, OWN, [], leaving);
    expect(unsure.map(({ cause }) => cause)).toEqual(['start']);
    expect(questions).toEqual([]);
  });

  it('do not come where a heading has the level of its item', async () => {
    const file = 'one\n\n## C\n\ntwo';
    const { unsure, again, questions } = await ingestTrip(
      spaced,
      file,
      undefined,
      undefined,
      [],
      leaving,
    );
    expect(unsure.map(({ cause }) => cause)).toEqual(['start']);
    expect([again, questions]).toEqual([file, []]);
  });
});

/** The places of a file with these answers and rules, and the titles of its sections. */
async function read(
  text: string,
  answers: [string, ReadingName][] = [],
  rules?: SourceSettings['rules'],
  format = headingStyles,
  compile: (settings: CompileXml) => void = () => undefined,
) {
  const { dir, files: held } = fixtureFiles({
    items: [{ id: 'KEPT', title: 'Kept' }],
    format,
    compile,
    scrivx: withTargetFile,
    styles: ['Own', 'Other', 'Heading 1', 'Chapter'].map((name) => ({
      name,
      id: `S-${name}`,
      type: 'Para',
    })),
  });
  await held.writeAll([[`${ROOT}/a.md`, textBytes(text)]]);
  const model = await readModel(await openInMemory(dir, held));
  const ruled = rules ? { ...model, order: { steps: [], source: { rules } } } : model;
  const { files } = await classifyFolder(ruled, ROOT, styleRoles(model.project), {
    answers: new Map(answers),
  });
  const { unsure = [], sections } = files[0]!;
  return { unsure, titles: sections.map(({ title }) => title) };
}

/** Sections in the style Own under another name. */
const named = (name: string) => (format: Scrformat) => {
  listStyle(format);
  format.styles!.at(-1)!.name = name;
};

/** The titles of the items that each reading of a place makes. */
const titlesOf = ({ readings }: UnsurePlace) =>
  readings.map(({ items }) => items.map(({ title }) => title));

describe('the reading that a person chose', () => {
  const FILE = '# A\n\none\n\n# B\n\ntwo\n\n# C\n\nthree\n';

  it('is found again in the same file, and changes the reading of a heading', async () => {
    const before = await read(FILE);
    expect(before.titles).toEqual(['A', 'B', 'C']);
    const [b, c] = before.unsure;
    expect((await read(FILE)).unsure).toEqual(before.unsure);
    const now = await read(FILE, [[b!.id, 'text']]);
    expect(now.titles).toEqual(['A', 'C']);
    expect(now.unsure[0]).toEqual({ ...b, taken: 'text', isAnswered: true });
    expect(now.unsure[1]!.id).toBe(c!.id);
    const kept = await read(FILE, [[b!.id, 'item']]);
    expect(kept.unsure[0]).toEqual({ ...b, isAnswered: true });
  });

  it('gives the items of each reading', async () => {
    const [b] = (await read(FILE)).unsure;
    const at = (words: string, end: string) => ({
      start: FILE.indexOf(words),
      end: FILE.indexOf(end) + end.length,
    });
    expect(b!.readings).toMatchObject([
      {
        reading: 'item',
        items: [
          { title: 'A', text: at('one', 'one') },
          { title: 'B', text: at('two', 'two') },
        ],
      },
      { reading: 'text', items: [{ title: 'A', text: at('one', 'two') }] },
    ]);
  });

  it('holds no longer once the file or a rule changes', async () => {
    const [b] = (await read(FILE)).unsure;
    const changed = await read(FILE.replace('three', 'four'), [[b!.id, 'text']]);
    expect(changed.titles).toEqual(['A', 'B', 'C']);
    const ruled = await read(FILE, [[b!.id, 'text']], {
      one: { match: 'prefix', text: 'one', style: 'Quote' },
    });
    expect(ruled.titles).toEqual(['A', 'B', 'C']);
  });

  it('holds no longer once the style of a list has another name', async () => {
    const first = (await read('* a\n* b', [], undefined, named('Own'))).unsure[0]!;
    const kept = await read('* a\n* b', [[first.id, 'style']], undefined, named('Own'));
    expect(kept.unsure[0]!.isAnswered).toBe(true);
    const other = await read('* a\n* b', [[first.id, 'style']], undefined, named('Other'));
    expect(other.unsure[0]!.isAnswered).toBeUndefined();
  });

  it('holds no longer once a style or a replacement of a heading changes', async () => {
    const [b] = (await read(FILE)).unsure;
    const renamed = (format: Scrformat) => {
      headingStyles(format);
      format.styles!.find(({ name }) => name === 'Heading 1')!.name = 'Chapter';
    };
    const answer: [string, ReadingName][] = [[b!.id, 'text']];
    expect((await read(FILE, answer)).titles).toEqual(['A', 'C']);
    expect((await read(FILE, answer, undefined, renamed)).titles).toEqual(['A', 'B', 'C']);
    const replaced = await read(FILE, answer, undefined, headingStyles, writing('zzz'));
    expect(replaced.titles).toEqual(['A', 'B', 'C']);
  });

  it('gives the same sections and places with half of the headings answered as text', async () => {
    const file = Array.from({ length: 12 }, (_, at) => `# H${at}\n\ntext ${at}\n`).join('\n');
    const all = await read(file);
    const picked = all.unsure.filter((_, at) => at % 3 !== 0);
    const answers = picked.map(({ id }): [string, ReadingName] => [id, 'text']);
    const now = await read(file, answers);
    expect(now.unsure.map(({ id, line, words }) => [id, line, words])).toEqual(
      all.unsure.map(({ id, line, words }) => [id, line, words]),
    );
    expect(now.titles).toEqual(['H0', 'H1', 'H4', 'H7', 'H10']);
    // Each place is read beside the answers of the others: H3 as an item stands apart from H2's text.
    expect(titlesOf(now.unsure[2]!)).toEqual([['H1', 'H3'], ['H1']]);
  });
});
