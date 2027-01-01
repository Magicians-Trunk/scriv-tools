import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { layouts, LINKS, mmd, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import type { ChangeSet, UnsureMove } from './change-set.ts';
import { compileFiles } from './compile-files.ts';
import { reasonText } from './reason-text.ts';
import type { Scrformat } from './scrformat.ts';
import { uncompile } from './uncompile.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** Titled sections with nothing of the layout's around them, whose links go to anchors. */
function bare(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
  mmd(format).usePandocSyntax = true;
}

/** Bare sections whose headings have one hash at every level. */
function flat(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
}

/** An item in the file `file`. */
const page = (id: string, title: string, file: string, text: string): ItemSpec => ({
  id,
  title,
  text,
  custom: { targetfile: file },
});

const MOVED = 'Seven quick foxes jump far.';
const NAP = 'Walruses nap.';
const ALPHA = page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${MOVED}`);
const DELTA = page('D', 'Delta', 'd.md', 'Dee text');
/** A file of two items. A link to `B.md`, in other capitals, asks which item it goes to. */
const SHARED = [page('B', 'Beta', 'b.md', 'Bee text'), page('C', 'Gamma', 'b.md', 'Cee text')];
const ITEMS = [ALPHA, DELTA, ...SHARED];

/** The change set of some changes to the files of a compile to many files in `docs`. */
async function edit(
  change: (files: Map<string, string>) => void,
  input: Partial<UncompileInput> = {},
  items = ITEMS,
  format = bare,
): Promise<ChangeSet> {
  const read = async () => await readModel(await fixtureProject({ format, compile: LINKS, items }));
  const { files } = await compileFiles(await read(), 'targetfile');
  const held = new Map(files.map(({ name, text }) => [`docs/${name}`, text]));
  change(held);
  return await uncompile({
    committed: await read(),
    project: await read(),
    output: 'docs',
    read: async (file) => held.get(file),
    ...input,
  });
}

/** Puts `now` in the place of `was` in a file. */
function put(files: Map<string, string>, file: string, was: string, now: string): void {
  const text = files.get(`docs/${file}`)!;
  expect(text).toContain(was);
  files.set(`docs/${file}`, text.split(was).join(now));
}

/** The items whose text the change set changes. */
const changed = (set: ChangeSet) => set.items.map(({ item }) => item);

/** Why each change of a file stays out. */
const reasons = (set: ChangeSet, file: string) =>
  set.files
    .filter((each) => each.file === `docs/${file}`)
    .flatMap(({ changes }) =>
      changes.map(({ noMapBack = [] }) => noMapBack.map(({ reason }) => reason)),
    );

/** Moves a sentence beside a link that fits two items, with one word changed. */
function foxesToHares(files: Map<string, string>): void {
  put(files, 'a.md', `\n\n${MOVED}`, '');
  const hares = MOVED.replace('foxes', 'hares');
  put(files, 'd.md', 'Dee text', `Dee text\n\n${hares} See [it](B.md).`);
}

/** Renames Alpha, changes its first paragraph, and puts its last one under a new heading. */
function renamedAndSplit(files: Map<string, string>): void {
  put(files, 'a.md', '# Alpha\n\nOne word', '# Bravo\n\nNew text');
  put(files, 'a.md', 'Last words', '## New\n\nLast words');
}

describe('a change whose words went to a place that stays out', () => {
  it('stays out where the paragraph went to another file', async () => {
    const set = await edit((files) => {
      put(files, 'a.md', `\n\n${MOVED}`, '');
      put(files, 'd.md', 'Dee text', `Dee text\n\n${MOVED} See [it](B.md).`);
    });
    expect(changed(set)).toEqual([]);
    expect(reasons(set, 'a.md')).toEqual([['words-half']]);
    expect(reasons(set, 'd.md')).toEqual([['unsure-link']]);
    expect(reasonText({ reason: 'words-half' })).toContain('neither place changes');
  });

  it('goes in with the other place, once the person says where the link goes', async () => {
    const answer = { file: 'docs/d.md', link: 'B.md', text: 'it', item: 'B' };
    const set = await edit(
      (files) => {
        put(files, 'a.md', `\n\n${MOVED}`, '');
        put(files, 'd.md', 'Dee text', `Dee text\n\n${MOVED} See [it](B.md).`);
      },
      { linkAnswers: [answer] },
    );
    expect(changed(set).toSorted()).toEqual(['A', 'D']);
  });

  it('stays out where a few words of a sentence went', async () => {
    const set = await edit((files) => {
      put(files, 'a.md', ' foxes jump', '');
      put(files, 'd.md', 'Dee text', 'Dee foxes jump text, as [here](B.md)');
    });
    expect(changed(set)).toEqual([]);
  });

  it('stays out where the words went to another item of its file', async () => {
    const items = [page('B', 'Beta', 'b.md', 'Bee quick fox'), page('C', 'Gamma', 'b.md', 'Cee')];
    const set = await edit(
      (files) => {
        put(files, 'b.md', 'Bee quick fox', 'Bee');
        put(files, 'b.md', 'Cee', 'Cee quick fox, as [here](B.md)');
      },
      {},
      items,
    );
    expect(changed(set)).toEqual([]);
  });

  it('asks where a sentence moved with one word changed', async () => {
    const set = await edit(foxesToHares);
    expect(changed(set)).toEqual([]);
    const [pair] = set.unsureMoves;
    expect(pair).toMatchObject({ was: MOVED, now: 'Seven quick hares jump far.' });
    const two = await edit(foxesToHares, { twoChanges: [pair!] });
    expect(changed(two)).toEqual(['A']);
  });

  it.each<[string, (files: Map<string, string>) => void, UnsureMove]>([
    [
      'went to a place that stays out',
      (files) => {
        put(files, 'a.md', `\n\n${NAP}`, '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nWalruses swim. See [it](B.md).');
      },
      { file: 'docs/d.md', was: NAP, now: 'Walruses swim.' },
    ],
    [
      'went to a new heading that stays out',
      (files) => {
        put(files, 'a.md', `\n\n${NAP}`, '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\n# New\n\nThe walruses swim. See [it](B.md).');
      },
      { file: 'docs/d.md', was: NAP, now: 'The walruses swim.' },
    ],
    [
      'came from a place that stays out',
      (files) => {
        put(files, 'a.md', NAP, 'See [it](B.md).');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nWalruses swim.');
      },
      { file: 'docs/d.md', was: 'Walruses', now: 'Walruses swim.' },
    ],
  ])('asks where a sentence %s, with most of its words changed', async (_name, change, pair) => {
    const items = [page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${NAP}`), DELTA, ...SHARED];
    const set = await edit(change, {}, items);
    expect(changed(set)).toEqual([]);
    expect(set.unsureMoves).toEqual([pair]);
    const two = await edit(change, { twoChanges: [pair] }, items);
    expect(changed(two)).toHaveLength(1);
  });

  it.each([
    ['a word that stands at another place too', 'Dee walruses text'],
    ['no word but those of an address', 'Dee text'],
  ])('asks nothing where the two places share %s', async (_name, text) => {
    const items = [
      page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${NAP} Beta.`),
      page('D', 'Delta', 'd.md', text),
      ...SHARED,
    ];
    const shared = text === 'Dee text' ? 'Seals' : 'Walruses';
    const set = await edit(
      (files) => {
        put(files, 'a.md', `\n\n${NAP} Beta.`, '');
        put(files, 'd.md', text, `${text}\n\n${shared} swim. See [it](B.md).`);
      },
      {},
      items,
    );
    expect(set.unsureMoves).toEqual([]);
    expect(changed(set)).toEqual(['A']);
  });

  it('asks nothing where the two places share only the label of an empty footnote', async () => {
    const items = [page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${NAP}`), DELTA, ...SHARED];
    const set = await edit(
      (files) => {
        put(files, 'a.md', `\n\n${NAP}`, '');
        put(files, 'd.md', 'Dee text', 'Dee[^walruses] text. See [it](B.md).\n\n[^walruses]:');
      },
      {},
      items,
    );
    expect(set.unsureMoves).toEqual([]);
    expect(changed(set)).toEqual(['A']);
  });

  it('asks of each move that a change which stays out for another one brings to light', async () => {
    const items = [
      page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${NAP}`),
      page('E', 'Epsilon', 'e.md', `Any text${PARA}${PARA}Lions roar.`),
      DELTA,
      ...SHARED,
    ];
    const set = await edit(
      (files) => {
        put(files, 'a.md', `One word\n\n${NAP}`, 'One word of lions');
        put(files, 'e.md', '\n\nLions roar.', '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nWalruses swim. Lions swim. See [it](B.md).');
      },
      {},
      items,
    );
    expect(changed(set)).toEqual([]);
    expect(set.unsureMoves).toEqual([
      { file: 'docs/d.md', was: NAP, now: 'Walruses swim.' },
      { file: 'docs/a.md', was: 'Lions roar.', now: 'of lions' },
    ]);
  });

  it('asks nothing where no place stays out', async () => {
    const items = [page('A', 'Alpha', 'a.md', `One word${PARA}${PARA}${NAP}`), DELTA, ...SHARED];
    const set = await edit(
      (files) => {
        put(files, 'a.md', `\n\n${NAP}`, '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nWalruses swim.');
      },
      {},
      items,
    );
    expect(set.unsureMoves).toEqual([]);
    expect(changed(set).toSorted()).toEqual(['A', 'D']);
  });

  it('lets a change with other words go in', async () => {
    const set = await edit((files) => {
      put(files, 'a.md', 'One word', 'One bright word');
      put(files, 'd.md', 'Dee text', 'Dee text, as [here](B.md)');
    });
    expect(changed(set)).toEqual(['A']);
  });

  it('keeps the items of a file that went, whose words stay out in another', async () => {
    const set = await edit((files) => {
      files.delete('docs/a.md');
      put(files, 'd.md', 'Dee text', `Dee text, as [here](B.md)\n\n${MOVED}`);
    });
    expect(set.gone).toEqual([
      expect.objectContaining({ file: 'docs/a.md', noMapBack: [{ reason: 'words-half' }] }),
    ]);
  });
});

describe('an item whose heading changed with its text', () => {
  const LONG = page('A', 'Alpha', 'a.md', ['One word', MOVED, 'Last words'].join(PARA + PARA));

  it('keeps its text where a new heading takes some, and the person leaves it', async () => {
    const asked = await edit(renamedAndSplit, {}, [LONG, DELTA]);
    expect([asked.ties.length, asked.documents.length]).toEqual([1, 1]);
    const left = await edit(renamedAndSplit, { leftTies: ['A'] }, [LONG, DELTA]);
    expect([changed(left), left.documents]).toEqual([[], []]);
    expect(reasons(left, 'a.md')).toContainEqual(['words-half']);
  });

  it('has no fix to pick where a paragraph of it went to a place that stays out', async () => {
    const set = await edit((files) => {
      put(files, 'a.md', 'Alpha', 'Bravo');
      put(files, 'a.md', `\n\n${MOVED}`, '');
      put(files, 'd.md', 'Dee text', `Dee text\n\n${MOVED} See [it](B.md).`);
    });
    expect(set.ties).toEqual([]);
    expect(changed(set)).toEqual([]);
    expect(reasons(set, 'a.md')).toEqual([['renamed-or-new'], ['words-half']]);
  });
});

/** What the report says of the changes to the file `b.md`. */
const said = (set: ChangeSet) =>
  set.files
    .filter(({ file }) => file === 'docs/b.md')
    .flatMap(({ changes }) => changes.flatMap(({ noMapBack = [] }) => noMapBack))
    .map(reasonText);

describe('a whole section that went, whose text went to another place', () => {
  const TWICE = 'so the project holds that text twice until you pick a fix';

  it('names the item that took the text', async () => {
    const set = await edit(
      (files) => {
        put(files, 'b.md', '\n\n# Gamma\n\nCee text here', '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nCee text here');
      },
      {},
      [ALPHA, DELTA, SHARED[0]!, page('C', 'Gamma', 'b.md', 'Cee text here')],
    );
    expect(changed(set)).toEqual(['D']);
    expect(said(set).at(-1)).toContain(`"Delta" took text of it, ${TWICE}.`);
  });

  it('names an item with no title by its ID', async () => {
    const set = await edit(
      (files) => {
        put(files, 'b.md', '\n\n# Gamma\n\nCee text here', '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nCee text here');
      },
      {},
      [ALPHA, { ...DELTA, title: '' }, SHARED[0]!, page('C', 'Gamma', 'b.md', 'Cee text here')],
    );
    expect(said(set).at(-1)).toContain(`"D" took text of it, ${TWICE}.`);
  });

  it('says that an item may have the text, where only a few words are the same', async () => {
    const set = await edit((files) => {
      put(files, 'b.md', '\n\n# Gamma\n\nCee text', '');
      put(files, 'd.md', 'Dee text', 'Dee text\n\nCee text');
    });
    expect(said(set).at(-1)).toContain('"Delta" may have taken text of it. If so, the project');
  });

  it('says that an item may have the text, where most of its words changed', async () => {
    const set = await edit(
      (files) => {
        put(files, 'b.md', `\n\n# Gamma\n\n${NAP}`, '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\nWalruses swim.');
      },
      {},
      [ALPHA, DELTA, SHARED[0]!, page('C', 'Gamma', 'b.md', NAP)],
    );
    expect(changed(set)).toEqual(['D']);
    expect(said(set).at(-1)).toContain('"Delta" may have taken text of it. If so, the project');
  });

  it('names a new document that took the text', async () => {
    const set = await edit(
      (files) => {
        put(files, 'b.md', '\n\n# Gamma\n\nCee text here', '');
        put(files, 'd.md', 'Dee text', 'Dee text\n\n# New\n\nCee text here');
      },
      {},
      [ALPHA, DELTA, SHARED[0]!, page('C', 'Gamma', 'b.md', 'Cee text here')],
    );
    expect(set.documents.map(({ item }) => item.title)).toEqual(['New']);
    expect(said(set).at(-1)).toContain(`"New" took text of it, ${TWICE}.`);
  });

  it('says that an item may have the text, where the rename of the item waits', async () => {
    const items = [ALPHA, DELTA, SHARED[0]!, page('C', 'Gamma', 'b.md', 'Cee text here')];
    const set = await edit(
      (files) => {
        put(files, 'b.md', '\n\n# Gamma\n\nCee text here', '');
        put(files, 'd.md', '# Delta\n\nDee text', '# Dover\n\nDee text\n\nCee text here');
      },
      {},
      items,
    );
    expect(set.ties).toHaveLength(1);
    expect(said(set).at(-1)).toContain('"Delta" may have taken text of it.');
  });

  it('names nothing where no place took the text', async () => {
    const set = await edit((files) => put(files, 'b.md', '\n\n# Gamma\n\nCee text', ''));
    expect(said(set).at(-1)).toMatch(/^The whole section of \[C\] went\. Pick one: [^.]+\.$/);
  });
});

/** Two items, one in the other, whose headings have one hash, so a new one has two places. */
const nested = (words: string): ItemSpec[] => [
  { ...page('A', 'Alpha', 'a.md', 'First'), children: [page('K', 'Kid', 'a.md', words)] },
];

describe('a new heading that stays out', () => {
  it.each([
    ['splits a paragraph', 'One two three four', 'One two three\n\n# NEW\n\nfour'],
    ['takes a paragraph that moved', `One${PARA}${PARA}Two${PARA}${PARA}Three`, undefined],
  ])('leaves the text of its item as it was, where it %s', async (_name, was, now) => {
    const set = await edit(
      (files) =>
        now === undefined
          ? put(files, 'a.md', 'One\n\nTwo\n\nThree', 'One\n\nThree\n\n# New\n\nTwo')
          : put(files, 'a.md', was, now),
      {},
      nested(was),
      flat,
    );
    expect(set.documents).toEqual([]);
    expect(set.unsureHeadings).toHaveLength(1);
    expect(changed(set)).toEqual([]);
  });
});
