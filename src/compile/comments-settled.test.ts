/** Where the comments of a project go together, where more than one place or comment is there. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { kept, remarksOf, taken, TRASH } from '../../test/commented-project.ts';
import type { Made } from '../../test/commented-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare, noted, roundTrip } from '../../test/round-trip.ts';
import { footnote, link, PARA } from '../../test/rtf-builder.ts';
import { commentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import type { FixChoice } from './fix-choice.ts';
import type { Scrformat } from './scrformat.ts';

const on = (id: string, words: string) => link(`scrivcmt://${id}`, words);
const RED = { id: 'C1', text: 'First' };
const BLUE = { id: 'C2', text: 'Second' };
const GREEN = { id: 'C3', text: 'Third' };
const notes = (...held: { id: string; text: string }[]) =>
  held.map((each) => ({ ...each, footnote: true }));
/** Paragraphs with an empty one between them, after the first. */
const lines = (...texts: string[]) => texts.join(PARA + PARA);

/** Items that each compile to a file of their own, `a.md`, `b.md` and so on. */
const filed = (
  items: Partial<ItemSpec>[],
  compile?: FixtureOptions['compile'],
  format: FixtureOptions['format'] = bare,
): Promise<Made> =>
  inMemory(
    items.map((each, at) => ({
      id: 'ABC'[at]!,
      title: ['Alpha', 'Beta', 'Gamma'][at]!,
      text: 'Bee text',
      custom: { targetfile: `${'abc'[at]}.md` },
      ...each,
    })),
    {
      filed: true,
      format,
      topLevel: [TRASH],
      ...(compile === undefined ? {} : { compile }),
    },
  );

/** Writes files in the output folder. */
function put(made: Made, files: Record<string, string>) {
  for (const [name, held] of Object.entries(files)) {
    made.write(path.join(made.output, name), held);
  }
}

/** The text of each compiled file, by its name. */
const compiled = async (made: Made) =>
  Object.fromEntries((await made.compiled()).map(({ file, text }) => [path.basename(file), text]));

/** The words of each fix of a choice. */
const wordsIn = ({ fixes }: FixChoice) => fixes.map(({ words }) => words);

/** The ID of the fix whose words hold a piece of text. */
const fixOf = (open: readonly FixChoice[], piece: string) =>
  open.flatMap(({ fixes }) => fixes).find(({ words }) => words.includes(piece))!.id;

/** The text of an item's paragraphs, and the IDs and the texts of its comments. */
async function textOf(made: Made, id: string) {
  const { documents } = await made.model();
  const { paragraphs, comments } = await documents.promises.text(id);
  return {
    lines: paragraphs.map(({ content }) => markupText(content)),
    ids: comments.map((each) => each.id),
    says: comments.map((each) => commentText(each)),
  };
}

describe('several comments in one paragraph', () => {
  const TWO = `See ${on('C1', 'red')} and ${on('C2', 'blue')} now`;
  const THREE = `${TWO} or ${on('C3', 'green')} then`;
  const cases = [
    { text: TWO, held: [RED, BLUE], plain: 'See red and blue now' },
    { text: THREE, held: [RED, BLUE, GREEN], plain: 'See red and blue now or green then' },
  ];
  const settings = [
    { name: 'comments that the compile keeps', compile: kept, as: (each: typeof RED) => each },
    {
      name: 'linked footnotes',
      compile: noted,
      as: (each: typeof RED) => ({ ...each, footnote: true }),
    },
  ];
  const places = [
    { to: 'an item', files: (moved: string) => ({ 'b.md': `# Beta\n\nBee text\n\n${moved}` }) },
    { to: 'a new file', files: (moved: string) => ({ 'c.md': `# New\n\n${moved}` }) },
    {
      to: 'a new document',
      files: (moved: string) => ({ 'b.md': `# Beta\n\nBee text\n\n# New\n\n${moved}` }),
    },
  ];
  for (const { name, compile, as } of settings) {
    for (const { to, files } of places) {
      it(`go to ${to}, each on its words: ${name}`, async () => {
        for (const { text, held, plain } of cases) {
          const made = await filed(
            [{ text: lines('One here', text), comment: held.map(as) }, {}],
            compile,
          );
          const was = (await compiled(made))['a.md']!;
          const moved = was.slice(was.indexOf('See'));
          const now = { 'a.md': '# Alpha\n\nOne here', ...files(moved) };
          put(made, now);
          const { applied } = await taken(made);
          expect(applied.isWhole).toBe(true);
          const { project } = await made.model();
          const items = project.binder[0]!.children;
          const texts = await Promise.all(items.map(({ id }) => textOf(made, id)));
          expect(texts.flatMap((each) => each.lines)).toContain(plain);
          const remarks = Object.values(await remarksOf(made)).flat();
          expect(remarks).toEqual(
            ['red: First', 'blue: Second', 'green: Third'].slice(0, held.length),
          );
          expect(await compiled(made)).toEqual({ 'b.md': '# Beta\n\nBee text', ...now });
        }
      });
    }
  }
});

describe('a comment and an item that a fix replaces', () => {
  it('goes with its words into the new document, and is in one item under its ID', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', 'red')} now`), comment: RED },
      {},
    ]);
    put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': '# Omega\n\nTwo\n\nSee red now' });
    const { open } = await taken(made);
    const { report } = await taken(made, fixOf(open, 'to the Trash'));
    expect(await remarksOf(made)).toEqual({ Alpha: [], Omega: ['red: First'] });
    expect(report.commentsOut).toBeUndefined();
    expect(report.commentsMoved).toEqual([
      expect.stringContaining(
        'the comment "First" on the words "red" goes to "See red now" in the new document "Omega"',
      ),
    ]);
  });

  it('stays in the old item alone where the new document lacks its words', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', 'red')} now`), comment: RED },
      {},
    ]);
    put(made, { 'a.md': '# Omega\n\nTwo there', 'b.md': '# Beta\n\nBee text\n\nSee red now' });
    const { open } = await taken(made);
    await taken(made, fixOf(open, 'to the Trash'));
    expect(await remarksOf(made)).toEqual({ Omega: [], Beta: ['red: First'] });
    expect((await textOf(made, 'A')).ids).toEqual(['C1']);
    expect((await textOf(made, 'B')).ids).not.toContain('C1');
  });

  it('waits with the tie, which stays a question', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', 'red')} now`), comment: RED },
      {},
    ]);
    put(made, { 'a.md': '# Omega\n\nTwo there', 'b.md': '# Beta\n\nBee text\n\nSee red now' });
    const { open, applied } = await taken(made);
    expect(open.map(({ question }) => question)).toEqual([expect.stringContaining('Which fix?')]);
    expect(applied.isWhole).toBe(false);
    expect(await remarksOf(made)).toEqual({ Alpha: ['red: First'], Beta: [] });
  });
});

/** Two comments on "red" whose paragraphs went, and two other places with that word. */
async function twoReds() {
  const made = await filed([
    {
      text: lines('One here', `See ${on('C1', 'red')} now`, `Eye ${on('C2', 'red')} too`),
      comment: [RED, BLUE],
    },
    {},
  ]);
  put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': '# Beta\n\nBee red text\n\nCee red end' });
  return made;
}

describe('a comment that waits in two runs of the uncompile', () => {
  it('is one question, with each place as a fix', async () => {
    const made = await filed([
      { text: 'lazy hen night' },
      { text: 'night lazy blue' },
      { text: lines(`the ${on('C1', 'lazy lazy')}`, 'door red red king'), comment: RED },
    ]);
    put(made, {
      'a.md': '# Alpha\n\nnight of lazy fox\n\nlazy hen night',
      'c.md': '# Gammax\n\ndoor red red NEW\n\nthe lazy big lazy',
    });
    const { open } = await taken(made);
    const asked = open.filter(({ question }) => question.includes('Which words is it on?'));
    expect(asked.map(wordsIn)).toEqual([
      [
        'The words in "night of lazy fox", in "Alpha".',
        'The words in "the lazy big lazy", in "Gamma".',
        'None of these. Take the comment out.',
      ],
    ]);
    const next = await taken(made, fixOf(asked, 'the lazy big lazy'), fixOf(open, 'Rename'));
    expect(next.open).toEqual([]);
    expect(next.applied.isWhole).toBe(true);
    expect(await remarksOf(made)).toEqual({
      Alpha: [],
      Beta: [],
      Gammax: ['lazy big lazy: First'],
    });
  });
});

describe('two comments that can go to one place', () => {
  it('refuses two picks of one place, with the reason', async () => {
    const made = await twoReds();
    const { open } = await taken(made);
    expect(open).toHaveLength(2);
    const [one, two] = open.map(({ fixes }) => fixes[0]!);
    await expect(taken(made, one!.id, two!.id)).rejects.toThrow(
      `The fixes ${two!.id} and ${one!.id} exclude each other. Leave out one of them. The change of ${two!.id}: ${open[1]!.question} The fix: ${two!.words} The change of ${one!.id}: ${open[0]!.question} The fix: ${one!.words}`,
    );
  });

  it('gives each a place of its own', async () => {
    const made = await twoReds();
    const { open } = await taken(made);
    const { applied } = await taken(made, open[0]!.fixes[0]!.id, open[1]!.fixes[1]!.id);
    expect(applied.isWhole).toBe(true);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['red: First', 'red: Second'] });
  });

  it('offers no place that a sure move takes', async () => {
    const made = await filed([
      {
        text: lines('One here', `See ${on('C1', 'red')} now`, `Eye ${on('C2', 'red')} too`),
        comment: [RED, BLUE],
      },
      {},
    ]);
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee red now\n\nCee red end',
    });
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      ['The words in "Cee red end", in "Beta".', 'None of these. Take the comment out.'],
    ]);
  });

  it('asks of both where one place fits both as well', async () => {
    const made = await filed([
      {
        text: lines('One here', `See ${on('C1', 'red')} now`, `See ${on('C2', 'red')} too`),
        comment: [RED, BLUE],
      },
      {},
    ]);
    put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': '# Beta\n\nBee text\n\nSee red end' });
    const { open } = await taken(made);
    expect(open).toHaveLength(2);
    await taken(made, open[0]!.fixes[0]!.id, open[1]!.fixes[1]!.id);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['red: First'] });
  });
});

/** "Check the date" goes, and "Open the door" comes. */
async function door() {
  const made = await filed([
    { text: lines('One here', `Check ${on('C1', 'the')} date`), comment: RED },
    {},
  ]);
  put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': '# Beta\n\nBee text\n\nOpen the door' });
  return made;
}

describe('a comment whose one place has no same word beside it', () => {
  it('is a question, and nothing changes with no answer', async () => {
    const made = await door();
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      ['The words in "Open the door", in "Beta".', 'None of these. Take the comment out.'],
    ]);
    expect(await remarksOf(made)).toEqual({ Alpha: ['the: First'], Beta: [] });
  });

  it('goes out with that answer, and the report says why', async () => {
    const made = await door();
    const { open } = await taken(made);
    const { report, applied } = await taken(made, fixOf(open, 'None of these'));
    expect(applied.isWhole).toBe(true);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [] });
    expect(report.commentsOut).toEqual([
      expect.stringContaining('goes out of the project, as you'),
    ]);
  });

  it('goes there with that answer, and the lines name it', async () => {
    const made = await door();
    const { open } = await taken(made);
    const { lines: said } = await taken(made, fixOf(open, 'Open the door'));
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['the: First'] });
    expect(said.join('\n')).toContain(
      'the comment "First" on the words "the" goes to "Open the door" in "Beta"',
    );
  });

  it('is a question where an edit left its link on a rewritten paragraph', async () => {
    const text = `Of go red ${on('C1', 'of')}`;
    const made = await filed([{ text: lines('One here', text), comment: RED }, {}]);
    put(made, { 'a.md': '# Alpha\n\nOne here\n\nRed see king of go\n\nof' });
    const { open } = await taken(made);
    expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
      'None of these. Take the comment out.',
    ]);
    const { applied } = await taken(made, fixOf(open, 'None of these'));
    expect(applied.isWhole).toBe(true);
    expect(await textOf(made, 'A')).toMatchObject({ ids: [] });
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: [] });
  });
});

describe('a linked footnote whose words go to an item in another file', () => {
  it('stays linked, with no second note', async () => {
    const made = await filed(
      [{ text: lines('One here', `See ${on('C1', 'red')} now`), comment: notes(RED) }, {}],
      noted,
    );
    const now = {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee red[^fn1] now\n\n[^fn1]: First',
    };
    put(made, now);
    const { applied, report } = await taken(made);
    expect(applied.isWhole).toBe(true);
    expect(report.commentsOut).toBeUndefined();
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['red: First'] });
    expect(await compiled(made)).toEqual(now);
  });

  it('keeps its own ID and words where two footnotes swap items', async () => {
    const made = await filed(
      [
        { text: `See a ${on('C1', 'red door')} now`, comment: notes(RED) },
        { text: `Eye ${on('C2', 'blue')} too`, comment: notes(BLUE) },
      ],
      noted,
    );
    put(made, {
      'a.md': '# Alpha\n\nEye blue[^fn2] too\n\n[^fn2]: Second',
      'b.md': '# Beta\n\nSee a red door[^fn1] now\n\n[^fn1]: First',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: ['blue: Second'], Beta: ['red door: First'] });
    expect((await textOf(made, 'A')).ids).toEqual(['C2']);
    expect((await textOf(made, 'B')).ids).toEqual(['C1']);
  });
});

describe('a linked footnote beside a footnote of the text', () => {
  it('goes out, and takes no footnote that was there before', async () => {
    const text = `See ${on('C1', 'red')} now and then${footnote('Inline')} go`;
    const made = await filed([{ text: lines('One here', text), comment: notes(RED) }, {}], noted);
    put(made, { 'a.md': '# Alpha\n\nOne here\n\nSee red so and then[^cf1] go\n\n[^cf1]: Inline' });
    const { report, applied } = await taken(made);
    expect(applied.isWhole).toBe(true);
    expect(report.commentsOut).toEqual([
      expect.stringContaining('since no compiled file has its marker after those words.'),
    ]);
    expect((await compiled(made))['a.md']).toContain('[^cf1]: Inline');
  });
});

describe('a swap of two paragraphs with the same commented words', () => {
  const SEE = `See ${on('C1', 'red')} now`;
  const EYE = `Eye ${on('C2', 'red')} too`;

  it('leaves each comment on its own paragraph in one item', async () => {
    const made = await filed([{ text: lines(SEE, EYE), comment: [RED, BLUE] }, {}]);
    put(made, { 'a.md': '# Alpha\n\nEye red too\n\nSee red now' });
    await taken(made);
    const { documents } = await made.model();
    const { paragraphs } = await documents.promises.text('A');
    const linked = paragraphs.map(({ content }) => [markupText(content), JSON.stringify(content)]);
    expect(linked.find(([words]) => words === 'Eye red too')![1]).toContain('"C2"');
    expect(linked.find(([words]) => words === 'See red now')![1]).toContain('"C1"');
  });

  it('takes each comment with its paragraph between two items', async () => {
    const made = await filed([
      { text: SEE, comment: RED },
      { text: EYE, comment: BLUE },
    ]);
    put(made, { 'a.md': '# Alpha\n\nEye red too', 'b.md': '# Beta\n\nSee red now' });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: ['red: Second'], Beta: ['red: First'] });
  });

  it('is a question where the old paragraph stands at two places', async () => {
    const made = await filed([{ text: lines('One here', SEE), comment: RED }, {}, {}]);
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee red now',
      'c.md': '# Gamma\n\nBee text\n\nSee red now',
    });
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      [
        'The words in "See red now", in "Beta".',
        'The words in "See red now", in "Gamma".',
        'None of these. Take the comment out.',
      ],
    ]);
  });
});

describe('a move with an edit inside the commented words', () => {
  const FOX = 'the quick brown fox';

  it('goes to the edited words where the words beside them show one place', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', FOX)} now`), comment: RED },
      {},
    ]);
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee the quick red fox now',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['the quick red fox: First'] });
  });

  it('is a question elsewhere, and never goes out on its own', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', FOX)} now`), comment: RED },
      {},
    ]);
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nLook at the quick red fox here',
    });
    const { open } = await taken(made);
    expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
      'None of these. Take the comment out.',
    ]);
    expect(await remarksOf(made)).toEqual({ Alpha: [`${FOX}: First`], Beta: [] });
  });

  it('goes with the marker of a footnote', async () => {
    const made = await filed(
      [{ text: lines('One here', `See ${on('C1', FOX)} now`), comment: notes(RED) }, {}],
      noted,
    );
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee the quick red fox[^fn1] now\n\n[^fn1]: First',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['the quick red fox: First'] });
  });

  it('goes with the text that the compile wrote on both sides', async () => {
    const made = await filed(
      [{ text: lines('One here', `See ${on('C1', FOX)} now`), comment: RED }, {}],
      kept,
    );
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee the quick red fox First now',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['the quick red fox: First'] });
    expect((await textOf(made, 'B')).lines).toContain('See the quick red fox now');
  });
});

describe('why a comment goes out', () => {
  const words = lines('One here', `See ${on('C1', 'red')} now`);
  const cases = [
    {
      name: 'its words are another link',
      b: '# Beta\n\nBee text\n\nSee [red](https://x.test) now',
      why: 'since the words are another link now.',
    },
    {
      name: 'only a heading has its words',
      b: '# Beta\n\nBee text\n\n# See red now\n\nMore',
      why: 'since only a heading has the words now, and a title holds no comment.',
    },
    {
      name: 'its own text changed beside its words',
      compile: kept,
      b: '# Beta\n\nBee text\n\nSee red Changed now',
      why: "since the comment's own text is not beside the words as the compile writes it.",
    },
    {
      name: 'no file has its words',
      b: '# Beta\n\nBee text here',
      why: 'since no compiled file has the words.',
    },
  ];
  for (const { name, b, compile, why } of cases) {
    it(`says that ${name}`, async () => {
      const made = await filed([{ text: words, comment: RED }, {}], compile);
      put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': b });
      const { report } = await taken(made);
      expect(report.commentsOut).toEqual([
        `${path.join(made.output, 'a.md')}: the comment "First" on the words "red" goes out of the project, ${why}`,
      ]);
    });
  }

  it('says that the files have the words at old places alone, where a copy of the item holds one ID', async () => {
    const made = await filed([
      { text: words, comment: RED },
      { text: words, comment: RED },
    ]);
    put(made, { 'a.md': '# Alpha\n\nOne here' });
    const { report } = await taken(made);
    expect(report.commentsOut).toEqual([
      expect.stringContaining(
        'since its words went, and the files have them only at other places.',
      ),
    ]);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['red: First'] });
  });
});

describe('one ID in two items', () => {
  it('takes the comment of each with its own words', async () => {
    const made = await filed([
      { text: lines('One here', `See ${on('C1', 'red')} now`), comment: RED },
      {
        text: lines('Two here', `Eye ${on('C1', 'blue')} too`),
        comment: { id: 'C1', text: 'Other' },
      },
      {},
    ]);
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nTwo here\n\nEye blue too\n\nSee red now',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({
      Alpha: [],
      Beta: ['blue: Other', 'red: First'],
      Gamma: [],
    });
    expect(new Set((await textOf(made, 'B')).ids).size).toBe(2);
  });
});

describe('a comment that goes in one compiled file', () => {
  it('takes all the words of a footnote whose paragraph changed too', async () => {
    const trip = await roundTrip({
      a: { text: lines('One here', `Go see ${on('C1', 'red door')} now`), comment: notes(RED)[0]! },
      fixture: { compile: noted },
      change: [
        /\n\nGo see[^]*/,
        () => '\n\n# Beta\n\nBee text\n\n# New\n\nCome see red door[^fn1] here\n\n[^fn1]: First',
      ],
    });
    expect(trip.remarks).toEqual({ Alpha: [], Beta: [], New: ['red door: First'] });
  });
});

/** Uncompiles where Alpha lost its last paragraph, which `text` is, and Beta got `came`. */
async function carried(
  text: string,
  came: string,
  compile?: FixtureOptions['compile'],
  comment: { id: string; text: string } | { id: string; text: string }[] = RED,
) {
  const made = await filed([{ text: lines('One here', text), comment }, {}], compile);
  put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': `# Beta\n\nBee text\n\n${came}` });
  const { open } = await taken(made);
  return { made, open, beta: (await remarksOf(made))['Beta'] };
}

/** Bare sections, whose format writes a comment on both sides of its words. */
function aroundWords(format: Scrformat) {
  bare(format);
  format.footnotesAndComments = {
    ...format.footnotesAndComments,
    comments: {
      annotationPrefix: '',
      annotationSuffix: '',
      convertToHtml: false,
      commentFormat: { use: true, template: '(<$cmt>: <$lnk>!)' },
    },
  };
}

describe('what shows where a comment goes', () => {
  const red = `See ${on('C1', 'red')} now`;

  it('is the same word on both sides of its words', async () => {
    expect((await carried(red, 'Oh See red now then')).beta).toEqual(['red: First']);
    expect((await carried(red, 'I see it: See red now')).beta).toEqual(['red: First']);
  });

  it('is the whole old paragraph in the new one, where a word is on one side alone', async () => {
    const end = `See ${on('C1', 'red')}`;
    expect((await carried(end, 'Now See red later')).beta).toEqual(['red: First']);
    const { open } = await carried(end, 'Now Foresee red later');
    expect(open.map((each) => wordsIn(each)[0])).toEqual([
      'The words in "Foresee red later", in "Beta".',
    ]);
  });

  it('is one same word where its words stay at the same end, and in no other line', async () => {
    const start = `${on('C1', 'red')} fox runs`;
    expect((await carried(start, 'red fox sleeps')).beta).toEqual(['red: First']);
    const end = `See the ${on('C1', 'red')}`;
    expect((await carried(end, 'Go to the red')).beta).toEqual(['red: First']);
    const { open } = await carried(end, 'Go to the red\n\nOne red fox');
    expect(open).toHaveLength(1);
    expect((await carried(end, 'Go to the red fox')).open).toHaveLength(1);
  });

  it('is no word on one side alone, so that it asks and changes nothing', async () => {
    for (const came of ['See red later', 'Go red now', 'You all See red']) {
      const { made, open } = await carried(red, came);
      expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
        'None of these. Take the comment out.',
      ]);
      expect(await remarksOf(made)).toEqual({ Alpha: ['red: First'], Beta: [] });
    }
  });

  it('is no word on one side of words that an edit took from their paragraph', async () => {
    const made = await filed([{ text: `One two ${on('C1', 'red')} fox jumps`, comment: RED }, {}]);
    put(made, {
      'a.md': '# Alpha\n\nOne two fox jumps',
      'b.md': '# Beta\n\nBee text\n\nDogs like red fox',
    });
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      ['The words in "like red fox", in "Beta".', 'None of these. Take the comment out.'],
    ]);
  });

  it('is no place that another old paragraph went to, so that it asks', async () => {
    const text = lines('One here', `See ${on('C1', 'red')} now`, 'Old red hat');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { 'a.md': '# Alpha\n\nOne here', 'b.md': '# Beta\n\nBee text\n\nMy Old red hat' });
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      ['The words in "Old red hat", in "Beta".', 'None of these. Take the comment out.'],
    ]);
    expect(await remarksOf(made)).toEqual({ Alpha: ['red: First'], Beta: [] });
  });

  it('is no place where other old words went, so that it asks', async () => {
    const text = lines(red, 'Eye red too');
    const { open } = await carried(text, 'Go eye red too');
    expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
      'None of these. Take the comment out.',
    ]);
  });

  it('is not enough where two comments say the same and one place is there', async () => {
    const text = lines(red, `Eye ${on('C2', 'red')} too`);
    const { open } = await carried(text, 'Go red First on', kept, [RED, { ...RED, id: 'C2' }]);
    expect(open).toHaveLength(2);
  });

  it('is a word beside it where a word of its own went at one end', async () => {
    const big = `See ${on('C1', 'big red fox')} now`;
    expect((await carried(big, 'See red fox now')).beta).toEqual(['red fox: First']);
    expect((await carried(big, 'See big red now')).beta).toEqual(['big red: First']);
    const king = `red door ${on('C1', 'king night')} king song`;
    expect((await carried(king, 'go door night king song')).beta).toEqual(['night: First']);
  });

  it('is no word beside a comment on a whole paragraph', async () => {
    const { open } = await carried(on('C1', 'the quick fox'), 'the slow fox');
    expect(open.map((each) => wordsIn(each)[0])).toEqual([
      'The words in "the slow fox", in "Beta".',
    ]);
  });

  it('is the text on both sides that the compile wrote, where the words changed', async () => {
    const made = await filed(
      [{ text: lines('One here', `See ${on('C1', 'the red fox')} now`), comment: RED }, {}],
      kept,
      aroundWords,
    );
    put(made, {
      'a.md': '# Alpha\n\nOne here',
      'b.md': '# Beta\n\nBee text\n\nSee (First: a blue fox!) now',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({ Alpha: [], Beta: ['a blue fox: First'] });
    expect((await textOf(made, 'B')).lines).toContain('See a blue fox now');
  });

  it('is the marker of a footnote, whose words are the nearest one where it moved before them', async () => {
    const { beta } = await carried(
      `See ${on('C1', 'red')} now`,
      'Go[^fn1] see red now\n\n[^fn1]: First',
      noted,
      notes(RED),
    );
    expect(beta).toEqual(['Go: First']);
  });
});

describe('a link that an edit left in its item', () => {
  it('is a question where no word beside it stayed, and its words stand in another line', async () => {
    const made = await filed([
      { text: lines('door door night door the', `of go red ${on('C1', 'of')}`), comment: RED },
      { text: 'red old of river king song' },
      { text: 'red see king of go' },
    ]);
    put(made, {
      'a.md': '# Alpha\n\ndoor door night door the\n\nred see king of go\n\nof',
      'c.md': '# Gamma\n\nof go red',
    });
    const { open } = await taken(made);
    const [asked] = open.filter(({ question }) => question.includes('Which words is it on?'));
    expect(wordsIn(asked!)).toEqual([
      'The words in "of", in "Alpha".',
      'The words in "of go", in "Gamma".',
      'None of these. Take the comment out.',
    ]);
    // The other questions are of paragraphs that share a word.
    const others = open.filter((each) => each !== asked).map(({ fixes }) => fixes[0]!.id);
    const { applied } = await taken(made, ...others, asked!.fixes.at(-1)!.id);
    expect(applied.isWhole).toBe(true);
    expect((await textOf(made, 'A')).ids).toEqual([]);
  });

  it('is a question where two paragraphs are gone and one with its words came', async () => {
    const text = lines('One here', `Two red dogs ${on('C1', 'red')} fox`, 'Old lazy cats');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { 'a.md': '# Alpha\n\nOne here\n\nBig lakes red fox' });
    const { open } = await taken(made);
    expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
      'None of these. Take the comment out.',
    ]);
  });

  it('stays where a person edited the one paragraph between two others', async () => {
    const text = lines('One here', `Two dogs like ${on('C1', 'red')} fox`, 'Last here');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { 'a.md': '# Alpha\n\nOne here\n\nTwo cats see red fox now\n\nLast here' });
    const { open } = await taken(made);
    expect(open).toEqual([]);
    expect(await remarksOf(made)).toEqual({ Alpha: ['red: First'], Beta: [] });
  });

  it('stays in an edited paragraph with no same word beside it, where no other place has its words', async () => {
    const text = lines('One here', `Two dogs like ${on('C1', 'red')} fox`, 'Last here');
    const files = { 'a.md': '# Alpha\n\nOne here\n\nTwo dogs want red hens\n\nLast here' };
    const alone = await filed([{ text, comment: RED }, {}]);
    put(alone, files);
    expect((await taken(alone)).open).toEqual([]);
    expect(await remarksOf(alone)).toEqual({ Alpha: ['red: First'], Beta: [] });
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { ...files, 'b.md': '# Beta\n\nBee text\n\nBig red lakes' });
    const { open } = await taken(made);
    expect(open.map(wordsIn)).toEqual([
      [
        'The words in "want red hens", in "Alpha".',
        'The words in "Big red lakes", in "Beta".',
        'None of these. Take the comment out.',
      ],
    ]);
  });

  it.each([
    ['the words that changed', ['Red beer is good', 'White beer is bad'], ['beer', 'beer']],
    ['other words', ['Red wine was good', 'White wines are bad'], ['wine', 'wines']],
    ['more of the words', ['Some wine was fine', 'His ales are bad'], ['wine', 'ales']],
  ])('stays in each of some paragraphs that a person edited in place: %s', async (_, now, on1) => {
    const text = lines(
      'One here',
      `Red ${on('C1', 'wine')} is good`,
      `White ${on('C2', now[1]!.includes('beer') || now[1]!.includes('wines') ? 'wine' : 'ale')} is bad`,
      'Last here',
    );
    const made = await filed([{ text, comment: [RED, BLUE] }, {}]);
    put(made, { 'a.md': `# Alpha\n\nOne here\n\n${now.join('\n\n')}\n\nLast here` });
    const { open, applied } = await taken(made);
    expect(open).toEqual([]);
    expect(applied.isWhole).toBe(true);
    expect((await remarksOf(made)).Alpha).toEqual([`${on1[0]}: First`, `${on1[1]}: Second`]);
  });

  it.each([
    ['a new paragraph after it', 'Two cats see red fox\n\nAll new here', 'red'],
    ['a new paragraph before it', 'All new here\n\nTwo cats see red fox', 'red'],
    ['a split before its words', 'Two dogs\n\nlike red hens', 'red'],
    ['a split before its words, at a word that changed', 'Two dogs\n\nwant red hens', 'red'],
    ['a split after its words', 'Two dogs want red\n\nfox', 'red'],
  ])('stays in an edited paragraph beside %s', async (_, now, words) => {
    const text = lines('One here', `Two dogs like ${on('C1', 'red')} fox`, 'Last here');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { 'a.md': `# Alpha\n\nOne here\n\n${now}\n\nLast here` });
    expect((await taken(made)).open).toEqual([]);
    expect(await remarksOf(made)).toEqual({ Alpha: [`${words}: First`], Beta: [] });
  });

  it.each([
    ['its last word', 'Two dogs like red foxes', 'Two dogs like red hens', 'red hens'],
    ['its first word', 'Two dogs like red foxes', 'Two dogs like old foxes', 'old foxes'],
    ['each word', 'Two dogs like red foxes', 'Two dogs like old hens', 'old hens'],
    [
      'its last word, beside a new paragraph',
      'Two dogs like red foxes',
      'Two dogs like red hens\n\nAll new here',
      'red hens',
    ],
  ])('stays at the end of an edited paragraph that changed %s', async (_, was, now, words) => {
    const text = lines('One here', was.replace('red foxes', on('C1', 'red foxes')), 'Last here');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, { 'a.md': `# Alpha\n\nOne here\n\n${now}\n\nLast here` });
    expect((await taken(made)).open).toEqual([]);
    expect(await remarksOf(made)).toEqual({ Alpha: [`${words}: First`], Beta: [] });
  });

  it('is a question in one of more new paragraphs that keeps no word beside it, nor its words', async () => {
    const text = lines('One here', `Two dogs like ${on('C1', 'red')} fox`, 'Last here');
    const made = await filed([{ text, comment: RED }, {}]);
    put(made, {
      'a.md':
        '# Alpha\n\nOne here\n\nTwo dogs want blue hens\n\nTwo dogs want old hens\n\nLast here',
    });
    const { open } = await taken(made);
    expect(open.map((each) => wordsIn(each).at(-1))).toEqual([
      'None of these. Take the comment out.',
    ]);
  });

  it('starts at a word where the word before it went', async () => {
    const trip = await roundTrip({
      a: { text: `Red door ${on('C1', 'king night')} king song`, comment: notes(RED)[0]! },
      fixture: { compile: noted },
      change: ['Red door king night', 'Go door night'],
    });
    expect(trip.linked[0]).toEqual(['night: First']);
  });
});

describe('two linked footnotes of one item that go to each other', () => {
  it('keep their IDs beside another comment and another paragraph', async () => {
    const three = notes(RED, BLUE, GREEN);
    const made = await filed(
      [
        {
          text: lines(`See ${on('C1', 'red')} and ${on('C3', 'green')} now`, 'More here'),
          comment: [three[0]!, three[2]!],
        },
        { text: `Eye ${on('C2', 'blue')} too`, comment: three[1]! },
      ],
      noted,
    );
    put(made, {
      'a.md':
        '# Alpha\n\nEye blue[^fn3] too and green[^fn2] now\n\nMore here\n\n[^fn3]: Second\n\n[^fn2]: Third',
      'b.md': '# Beta\n\nSee red[^fn1] on\n\n[^fn1]: First',
    });
    await taken(made);
    expect(await remarksOf(made)).toEqual({
      Alpha: expect.arrayContaining(['blue: Second', 'green: Third']),
      Beta: ['red: First'],
    });
    expect((await textOf(made, 'A')).ids.toSorted()).toEqual(['C2', 'C3']);
  });
});
