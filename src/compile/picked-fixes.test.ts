import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts, titled } from '../../test/compile-project.ts';
import { bareSections } from '../../test/changed-back.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { indexBinder, openInMemory } from '../project/project.ts';
import { readModel } from '../project/model.ts';
import { saveProject } from '../project/save.ts';
import { applyChangeSet } from './apply-change-set.ts';
import type { ChangeSet } from './change-set.ts';
import { compileModel } from './compile.ts';
import { sameText } from '../markdown/style-fits.ts';
import type { StyleAnswer } from '../markdown/style-fits.ts';
import { choiceStages } from './fix-choices.ts';
import type { Scrformat } from './scrformat.ts';
import type { SectionAnswer } from './section-fixes.ts';
import { uncompile } from './uncompile.ts';
import type { UncompileInput } from './uncompile-input.ts';

const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
const ALPHA: ItemSpec = { id: 'A', title: 'Alpha', text: 'Aye text' };
const BETA: ItemSpec = { id: 'B', title: 'Beta', text: 'Bee text' };
const KID: ItemSpec = { id: 'K', title: 'Kid', text: 'Kid text' };

/** Titled sections, with nothing of the layout's around them. */
function bare(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
}

/** Bare sections whose titles have one hash at every level. */
function flat(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
}

/** What a person says, and the files beside the one file of the compile. */
type Said = Partial<UncompileInput>;

/** Two readings of one project in memory: as committed, and as it is now. */
async function both(fixture: FixtureOptions, now: ItemSpec[] = fixture.items) {
  const open = async (items: ItemSpec[]) => {
    const { dir, files } = fixtureFiles({ topLevel: [TRASH], ...fixture, items });
    return { dir, files, model: await readModel(await openInMemory(dir, files)) };
  };
  return { committed: (await open(fixture.items)).model, held: await open(now) };
}

/** What a project with other items, or an edit by hand, compiles to. */
async function edited(fixture: FixtureOptions, edit: ItemSpec[] | ((text: string) => string)) {
  const { committed } = await both(
    typeof edit === 'function' ? fixture : { ...fixture, items: edit },
  );
  const text = await compileModel(committed);
  return typeof edit === 'function' ? edit(text) : text;
}

/** The change set of an edit with what the person says, and what the project compiles to with it. */
async function taken(
  fixture: FixtureOptions,
  edit: ItemSpec[] | ((text: string) => string),
  said: Said,
  now?: ItemSpec[],
) {
  const { committed, held } = await both(fixture, now);
  const file = await edited(fixture, edit);
  const { dir, files, model } = held;
  const read = async () => file;
  const set = await uncompile({ committed, project: model, output: 'out.md', read, ...said });
  const documents = applyChangeSet(model, set, committed.project);
  await saveProject(model.project, { documents, now: new Date('2026-12-24T10:00:00Z') });
  const saved = await readModel(await openInMemory(dir, files));
  return { file, set, saved, compiled: await compileModel(saved) };
}

/** Why each change stays out. */
const reasons = ({ files }: ChangeSet) =>
  files.flatMap(({ changes }) =>
    changes.flatMap(({ noMapBack = [] }) => noMapBack.map(({ reason }) => reason)),
  );

/** The IDs of the items in the Trash of a project. */
const trashOf = ({ project }: Awaited<ReturnType<typeof taken>>['saved']) =>
  project.binder.find(({ type }) => type === 'TrashFolder')!.children.map(({ id }) => id);

/** The pick of the Trash for Beta. */
const GONE: SectionAnswer = { file: 'out.md', item: 'B', fix: 'trash' };

describe('the picked fix of a section that went', () => {
  it('moves the item to the Trash, and the project compiles to the file', async () => {
    const fixture = { items: [ALPHA, BETA], format: bare };
    const { file, set, saved, compiled } = await taken(fixture, [ALPHA], {
      sectionAnswers: [GONE],
    });
    expect(reasons(set)).toEqual([]);
    expect(set.sections).toEqual([{ ...GONE, moves: [] }]);
    expect(trashOf(saved)).toEqual(['B']);
    expect(compiled).toBe(file);
  });

  it('turns Include in Compile off, and the project compiles to the file', async () => {
    const fixture = { items: [ALPHA, BETA], format: bare };
    const { file, saved, compiled } = await taken(fixture, [ALPHA], {
      sectionAnswers: [{ ...GONE, fix: 'exclude' }],
    });
    const item = indexBinder(saved.project.binder).byId.get('B')!;
    // Its Include in Compile was all the metadata that it had.
    expect(item).not.toHaveProperty('metadata');
    expect(trashOf(saved)).toEqual([]);
    expect(compiled).toBe(file);
  });

  it('leaves a subdocument that still compiles in the place of the item', async () => {
    const fixture = { items: [ALPHA, { ...BETA, children: [KID] }], format: flat };
    const { file, saved, compiled } = await taken(fixture, [ALPHA, KID], {
      sectionAnswers: [GONE],
    });
    expect(trashOf(saved)).toEqual(['B']);
    expect(compiled).toBe(file);
  });

  it('offers no Include in Compile off where the compile takes items by another scope', async () => {
    const fixture: FixtureOptions = {
      items: [ALPHA, BETA],
      format: bare,
      compile: ({ projectSettings }) => void (projectSettings.content!.scope = 'All'),
    };
    const { set } = await taken(fixture, [ALPHA], {
      sectionAnswers: [{ ...GONE, fix: 'exclude' }],
    });
    const gone = set.files[0]!.changes[0]!.noMapBack;
    expect(gone).toEqual([
      { reason: 'section-gone', item: 'B', fixes: [{ fix: 'trash', moves: [] }] },
    ]);
    expect(set.sections).toEqual([]);
  });

  it('holds for its file and its item alone', async () => {
    const fixture = { items: [ALPHA, BETA], format: bare };
    const other = [
      { ...GONE, file: 'other.md' },
      { ...GONE, item: 'A' },
    ];
    const { set } = await taken(fixture, [ALPHA], { sectionAnswers: other });
    expect(set.sections).toEqual([]);
    expect(new Set(reasons(set))).toEqual(new Set(['section-gone']));
  });

  it('has nothing to do where the project no longer holds the item', async () => {
    const fixture = { items: [ALPHA, BETA], format: bare };
    const { set } = await taken(fixture, [ALPHA], { sectionAnswers: [GONE] }, [ALPHA]);
    expect(set.sections).toEqual([]);
    expect(set.files).toEqual([]);
  });

  it('stays out where the item that took its text stays out', async () => {
    const fixture = { items: [ALPHA, BETA, KID], format: bare };
    const words = 'The whole long sentence of Beta that nothing else in the project says.';
    const items = [ALPHA, { ...BETA, text: words }, KID];
    const html = (text: string) =>
      text.replace(`# Beta\n\n${words}\n\n`, '').replace('Kid text', `Kid text ${words} <i>x</i>`);
    const { set } = await taken({ ...fixture, items }, html, { sectionAnswers: [GONE] });
    expect(set.sections).toEqual([]);
    expect(reasons(set)).toContain('words-half');
  });
});

/** A file that kept one section of three, one level up. */
const onlyDee = () => '## Dee\n\nDee text';

describe('the picked fixes of sections in each other', () => {
  const DEE: ItemSpec = { id: 'D', title: 'Dee', text: 'Dee text' };

  it('are one for each section where one fix for all compiles to other text', async () => {
    const items = [ALPHA, BETA, { ...KID, children: [DEE] }];
    const file = '# Alpha\n\nAye text\n\n## Dee\n\nDee text';
    const found = await taken({ items, format: bare }, () => file, {});
    const also = 'This fix for each section that went from the file compiles to other text.';
    expect(asked(found)).toEqual([
      [
        'out.md: the whole section of "Beta" went. Which fix?',
        `Move "Beta" to the Trash. ${also}`,
        'Turn Include in Compile off for "Beta".',
      ],
      [
        'out.md: the whole section of "Kid" went. Which fix?',
        'Turn Include in Compile off for "Kid".',
      ],
    ]);
  });

  it('stay out where they compile to other text together', async () => {
    const items = [{ ...BETA, children: [{ ...KID, children: [DEE] }] }];
    const fixture = { items, format: bare };
    const { set } = await taken(fixture, onlyDee, {});
    const fixes = set.files.flatMap(({ changes }) =>
      changes.flatMap(({ noMapBack = [] }) =>
        noMapBack.flatMap((why) =>
          why.reason === 'section-gone' ? [[why.item, ...why.fixes.map(({ fix }) => fix)]] : [],
        ),
      ),
    );
    expect(fixes).toContainEqual(['B', 'trash', 'exclude']);
    expect(fixes).toContainEqual(['K', 'trash', 'exclude']);
    const picked = (...picks: [string, 'trash' | 'exclude'][]) =>
      taken(fixture, onlyDee, {
        sectionAnswers: picks.map(([item, fix]) => ({ file: 'out.md', item, fix })),
      });
    const { set: trashed, compiled: none } = await picked(['B', 'trash'], ['K', 'trash']);
    expect(new Set(reasons(trashed))).toEqual(new Set(['refused']));
    expect(none).toBe(await edited(fixture, items));
    const one = await picked(['B', 'trash'], ['K', 'exclude']);
    expect(reasons(one.set)).toEqual([]);
    expect(one.compiled).toBe(one.file);
  });
});

/** Two styles that the format writes alike. */
const ALIKE: FixtureStyle[] = [
  { name: 'Aside', id: 'S-ASIDE', type: 'Para' },
  { name: 'Box', id: 'S-BOX', type: 'Para' },
];

/** Bare sections whose Aside and Box styles both stand between `:::box` and `:::`. */
function boxed(format: Scrformat) {
  bare(format);
  format.styles = [
    ...format.styles!,
    ...ALIKE.map(({ name }) => ({
      name,
      id: `F-${name}`,
      type: 'Para',
      prefix: ':::box\n',
      suffix: '\n:::',
    })),
  ];
}

/** Puts a new paragraph in the box that several styles write after Beta's text. */
const inBox = (words: string) => (text: string) =>
  text.replace('Bee text', `Bee text\n\n:::box\n${words}\n:::`);

describe('the picked style of a text that several styles fit', () => {
  const fixture = { items: [ALPHA, BETA], format: boxed, styles: ALIKE };
  const TEXT = { file: 'out.md', in: 'B', words: 'boxed words', nth: 0 };

  it.each(['Aside', 'Box'])('is %s, and the project compiles to the file', async (style) => {
    const styleAnswers = [{ ...TEXT, style }];
    const { file, set, saved, compiled } = await taken(fixture, inBox('boxed words'), {
      styleAnswers,
    });
    expect(reasons(set)).toEqual([]);
    const { styleIds } = await saved.documents.promises.text('B');
    expect(styleIds).toEqual([`S-${style.toUpperCase()}`]);
    expect(compiled).toBe(file);
  });

  it('holds for its file, its item, its words and a style that fits alone', async () => {
    const styleAnswers = [
      { ...TEXT, file: 'other.md', style: 'Box' },
      { ...TEXT, in: 'A', style: 'Box' },
      { ...TEXT, words: 'other words', style: 'Box' },
      { ...TEXT, nth: 1, style: 'Box' },
      { ...TEXT, style: 'Caption' },
    ];
    const { set } = await taken(fixture, inBox('boxed words'), { styleAnswers });
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
      [
        {
          reason: 'several-styles',
          in: 'B',
          words: 'boxed words',
          nth: 0,
          more: 0,
          styles: ['Aside', 'Box'],
        },
      ],
    ]);
  });

  it('is the only one that the project has, with nothing to ask', async () => {
    const styles = ALIKE.filter(({ name }) => name === 'Box');
    const { file, set, saved, compiled } = await taken(
      { ...fixture, styles },
      inBox('boxed words'),
      {},
    );
    expect(reasons(set)).toEqual([]);
    expect((await saved.documents.promises.text('B')).styleIds).toEqual(['S-BOX']);
    expect(compiled).toBe(file);
  });

  it('is none of those that the project does not have, and the change says why', async () => {
    const { set } = await taken({ ...fixture, styles: [] }, inBox('boxed words'), {});
    expect(set.files[0]!.changes.map(({ noMapBack }) => noMapBack)).toEqual([
      [{ reason: 'refused', why: 'The project has no style called "Aside".' }],
    ]);
  });
});

/** The picks of a style for each text that a change set asks of, in its order. */
const picksOf = ({ files }: ChangeSet, styles: readonly string[]): StyleAnswer[] =>
  files
    .flatMap(({ file, changes }) =>
      changes.flatMap(({ noMapBack = [] }) => noMapBack.map((why) => ({ file, why }))),
    )
    .flatMap(({ file, why }) =>
      why.reason === 'several-styles' ? [{ file, in: why.in, words: why.words, nth: why.nth }] : [],
    )
    .filter((each, at, all) => all.findIndex((other) => sameText(each, other)) === at)
    .map((each, at) => ({ ...each, style: styles[at]! }));

/** Puts two new headings after the text, each with a paragraph in the box. */
const withBoxed = (text: string) =>
  `${text}\n\n# One\n\n:::box\nuno\n:::\n\n# Two\n\n:::box\ndos\n:::`;

/** The format of `boxed`, with the notes after the text. */
function boxedWithNotes(format: Scrformat) {
  boxed(format);
  layouts(format).textSection.include = { titles: true, text: true, notes: true };
}

/** Puts a paragraph in the box after Beta's notes. */
const boxedNote = (text: string) => text.replace('Bee note', 'Bee note\n\n:::box\nin it\n:::');

/** Compile settings that write bold as Markdown. */
const converting: FixtureOptions['compile'] = ({ projectSettings: { options } }) => {
  options.convertRichTextToMmd = { convert: true, doNotEscape: true };
};

describe('the picked styles of several texts', () => {
  const fixture = { items: [ALPHA, BETA], format: boxed, styles: ALIKE };

  it('are one for the text of each new document, which one run names', async () => {
    const { set } = await taken(fixture, withBoxed, {});
    const styleAnswers = picksOf(set, ['Box', 'Aside']);
    expect(styleAnswers.map(({ words }) => words)).toEqual(['uno', 'dos']);
    const { file, compiled, set: now } = await taken(fixture, withBoxed, { styleAnswers });
    expect(reasons(now)).toEqual([]);
    expect(now.documents).toHaveLength(2);
    expect(compiled).toBe(file);
  });

  it('are asked where the item lost a paragraph too', async () => {
    const items = [ALPHA, { ...BETA, text: `more${PARA}${PARA}Bee text` }];
    const lost = await edited({ ...fixture, items }, inBox('in it'));
    const edit = () => lost.replace('more\n\n', '');
    const { set } = await taken({ ...fixture, items }, edit, {});
    const styleAnswers = picksOf(set, ['Box']);
    expect(styleAnswers.map(({ words }) => words)).toEqual(['in it']);
    const { file, compiled } = await taken({ ...fixture, items }, edit, { styleAnswers });
    expect(compiled).toBe(file);
  });

  it('are one for a run of paragraphs, and the question gives their number', async () => {
    const edit = inBox('one\n\ntwo\n\nthree');
    expect(asked(await taken(fixture, edit, {})).map(([question]) => question)).toEqual([
      'out.md: several styles fit the text "one" and the 2 paragraphs after it, and none of them wins. Which style do they take?',
    ]);
  });

  it('are one for the notes of an item too', async () => {
    const items = [{ ...BETA, notes: 'Bee note' }];
    const noted = { ...fixture, items, format: boxedWithNotes };
    const { set } = await taken(noted, boxedNote, {});
    const styleAnswers = picksOf(set, ['Box']);
    expect(styleAnswers.map(({ words }) => words)).toEqual(['in it']);
    const { file, compiled } = await taken(noted, boxedNote, { styleAnswers });
    expect(compiled).toBe(file);
  });

  it('are asked only among the styles whose text compiles to the file', async () => {
    const tips = ['One', 'Two', 'Three'].map((name) => ({
      name,
      id: `S-${name}`,
      type: 'Para' as const,
    }));
    const format = (settings: Scrformat) => {
      boxed(settings);
      settings.styles!.find(({ name }) => name === 'Box')!.rawMarkup = true;
      settings.styles!.push(
        ...tips.map(({ name }) => ({
          name,
          id: `F-${name}`,
          type: 'Para',
          prefix: ':::tip\n',
          suffix: '\n:::',
        })),
      );
    };
    const edit = inBox('uno\n:::\n\nplain\n\n:::box\n**dos**\n:::\n\nmore\n\n:::tip\ntres');
    const styles = [...ALIKE, ...tips];
    const made = { ...fixture, format, styles, compile: converting };
    const { set } = await taken(made, edit, {});
    const styleAnswers = picksOf(set, ['Box', 'Two']);
    // One of the two styles alone writes the bold words as the file has them.
    expect(styleAnswers.map(({ words }) => words)).toEqual(['uno', 'tres']);
    const { file, compiled } = await taken(made, edit, { styleAnswers });
    expect(compiled).toBe(file);
  });
});

describe('the picked place of a new heading before the subdocuments of an item', () => {
  const NEW = '# New part\n\nNew text';
  const items = [{ ...ALPHA, text: `Aye text${PARA}${PARA}more`, children: [KID] }, BETA];

  it('moves the subdocuments into the new document, and the project compiles to the file', async () => {
    const headingAnswers = [{ file: 'out.md', heading: '# New part', nth: 0, into: 'DRAFT' }];
    const { file, set, saved, compiled } = await taken(
      { items, format: flat },
      (text) => text.replace('more', `more\n\n${NEW}`),
      { headingAnswers },
    );
    expect(reasons(set)).toEqual([]);
    const { byId } = indexBinder(saved.project.binder);
    const made = [...byId.values()].find(({ title }) => title === 'New part')!;
    expect(byId.get('A')!.children).toEqual([]);
    expect(made.children.map(({ id }) => id)).toEqual(['K']);
    expect(compiled).toBe(file);
  });

  it('offers no place where the text of the heading cannot come in at any', async () => {
    const { set } = await taken(
      { items, format: flat },
      (text) => text.replace('Bee text', 'Bee text\n\n# New part\n\nNew <i>text</i>'),
      {},
    );
    expect(set.unsureHeadings).toEqual([]);
    expect(set.documents).toEqual([]);
    expect(reasons(set)).not.toContain('several-places');
  });
});

/** The format of `flat`, whose titles are in capitals. */
function flatCapitals(format: Scrformat) {
  flat(format);
  layouts(format).textSection.titles = { mmdHashCount: 1, titleCase: 'Uppercase' };
}

/** Puts two new headings after the text. */
const withTwo = (text: string) => `${text}\n\n# ONE\n\nuno\n\n# TWO\n\ndos`;

describe('the places of two new headings', () => {
  it('are asked of the second while the first waits for its title', async () => {
    const fixture = { items: [ALPHA, BETA], format: flatCapitals };
    const first = await taken(fixture, withTwo, {});
    const places = first.set.unsureHeadings.flatMap((each) => ('places' in each ? [each] : []));
    expect(places.map(({ heading }) => heading)).toEqual(['# ONE', '# TWO']);
    const {
      file,
      heading,
      nth,
      places: [place],
    } = places[0]!;
    const headingAnswers = [{ file, heading, nth, into: place!.into }];
    const { set } = await taken(fixture, withTwo, { headingAnswers });
    expect(set.unsureHeadings.map((each) => ['places' in each, each.heading])).toEqual([
      [false, '# ONE'],
      [true, '# TWO'],
    ]);
  });
});

/** The question of each choice that a change set leaves, with the words of its fixes. */
const asked = ({ set, saved }: Awaited<ReturnType<typeof taken>>) =>
  choiceStages(set, saved.project.binder, 'out.md')
    .flatMap(({ choices }) => choices)
    .map(({ question, fixes }) => [question, ...fixes.map(({ words }) => words)]);

/** Puts a new heading and its text after Alpha's text. */
const withPart = (text: string) => text.replace('Aye text', 'Aye text\n\n# New part\n\nNew text');

describe('the words of a choice', () => {
  it('name the subdocuments that stay out of the Trash', async () => {
    const fixture = { items: [ALPHA, { ...BETA, children: [KID] }], format: flat };
    expect(asked(await taken(fixture, [ALPHA, KID], {}))).toEqual([
      [
        'out.md: the whole section of "Beta" went. Which fix?',
        'Move "Beta" to the Trash. These stay out of the Trash, in the place of "Beta": "Kid".',
        'Turn Include in Compile off for "Beta".',
      ],
    ]);
  });

  it('name an item with no title by its ID', async () => {
    const untitled = { ...BETA, title: '' };
    const [choice] = asked(await taken({ items: [ALPHA, untitled], format: bare }, [ALPHA], {}));
    expect(choice![0]).toBe('out.md: the whole section of "B" went. Which fix?');
  });

  it('say that the one place of a heading moves subdocuments into it', async () => {
    const items = [{ ...ALPHA, children: [KID] }];
    expect(asked(await taken({ items, format: bare }, withPart, {}))).toEqual([
      [
        'out.md: the new heading "# New part" makes a new document only where the subdocuments after it move into it. Where does it go?',
        'After "Alpha". Its subdocuments move into the new document.',
      ],
    ]);
  });
});
