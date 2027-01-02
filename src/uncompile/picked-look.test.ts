/** The questions of a look at the compiled files, and what the files come to with some fixes picked. */
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { FILED, ITEMS } from '../../test/committed-files.ts';
import { layouts } from '../../test/compile-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import { footnote, PARA } from '../../test/rtf-builder.ts';
import type { FixKind } from '../compile/fix-choice.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import { uncompile } from '../compile/uncompile.ts';
import type { ChangedFile } from './changed-files.ts';
import { folderDrift } from './folder-drift.ts';
import { outBy, pickedLook } from './picked-look.ts';
import type { LookPicks, PickedFix } from './picked-look.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges } from './uncompile-changes.ts';

vi.mock('../compile/uncompile.ts', { spy: true });

type Made = Awaited<ReturnType<typeof inMemory>>;

const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

const filed = (items: ItemSpec[] = FILED) =>
  inMemory(items, { filed: true, format: bare, topLevel: [TRASH] });

/** What changed in the files of a project. */
async function driftOf(made: Made) {
  const drift = await folderDrift(made.given);
  if (drift.state !== 'compared') {
    throw new Error(drift.state);
  }
  return drift;
}

/** A look, and the files with the picks. */
async function looked(made: Made, picks: LookPicks = {}, stop?: AbortSignal) {
  const drift = await driftOf(made);
  return { drift, picked: await pickedLook(made.given, drift, picks, stop && { stop }) };
}

const choicesIn = (files: readonly ChangedFile[]) => files.flatMap(({ choices }) => choices);

/** Where each change of the files maps, by its key. */
const mapsIn = (files: readonly ChangedFile[]) =>
  Object.fromEntries(
    files.flatMap(({ changes }) => changes.map(({ key, maps }) => [key, maps] as const)),
  );

/** A project whose heading changed in place with its text. */
async function renamed() {
  const made = await filed();
  made.edit(
    '# Alpha\n\nFirst words',
    '# Omega\n\nQuite another text',
    path.join(made.output, 'a.md'),
  );
  return made;
}

/** A project whose rows put `y` in the place of two words, each in a file that has the word. */
async function twoRows() {
  const made = await inMemory(FILED, {
    filed: true,
    format: bare,
    compile: (settings) =>
      void (settings.projectSettings.replacements = [
        { replace: 'xx', with: 'y' },
        { replace: 'qq', with: 'y' },
      ]),
  });
  made.edit('First', 'xx', path.join(made.output, 'a.md'));
  made.edit('Bee', 'qq', path.join(made.output, 'b.md'));
  return made;
}

/** Two rows that each bring one change in, and the pick of the fix of the first. */
async function firstPicked() {
  const made = await twoRows();
  const drift = await driftOf(made);
  const [first, second] = drift.changed.flatMap(({ changes }) => changes);
  const offered = await pickedLook(made.given, drift, { of: [first!.key] });
  const choice = choicesIn(offered.files)[0]!;
  const picks = [{ ...choice.fixes[0]!, file: choice.file }];
  return { made, drift, first: first!, second: second!, choice, picks };
}

/** The changes of a renamed item's file with the fix of a kind picked. */
async function withFix(kind: FixKind) {
  const made = await renamed();
  const [choice] = choicesIn((await looked(made)).drift.changed);
  const fix = choice!.fixes.find((each) => each.kind === kind)!;
  const { picked } = await looked(made, { picks: [{ ...fix, file: choice!.file }] });
  expect(picked.dropped).toEqual([]);
  expect(choicesIn(picked.files)).toMatchObject([
    { id: choice!.id, answer: fix.id, keys: picked.files[0]!.changes.map(({ key }) => key) },
  ]);
  return picked.files[0]!.changes;
}

describe('the questions of a look', () => {
  it('stand at their file, each with the changes that wait for it, as the command asks them', async () => {
    const made = await renamed();
    const { drift } = await looked(made);
    const [file] = drift.changed;
    const { report } = await uncompileChanges(await readUncompile(made.given));
    expect(report.choices).toHaveLength(1);
    expect(file!.choices).toEqual([
      { ...report.choices![0], keys: file!.changes.map(({ key }) => key) },
    ]);
    expect(file!.changes.every(({ maps }) => maps === 'none')).toBe(true);
  });

  it('are none for a change that maps back', async () => {
    const made = await filed();
    made.edit('First words', 'Other words', path.join(made.output, 'a.md'));
    expect(choicesIn((await looked(made)).drift.changed)).toEqual([]);
  });
});

describe('a new heading with no text before it', () => {
  it('has the place of the text that went for it', async () => {
    const made = await inMemory(
      ITEMS.map((item) => ({ ...item })),
      { format: bare, topLevel: [TRASH] },
    );
    made.edit('Bee words', '# NEW\n\nfirst');
    const { drift } = await looked(made);
    expect(drift.changed.flatMap(({ changes }) => changes)).toContainEqual(
      expect.objectContaining({
        before: 'Bee words',
        after: '# NEW\n\nfirst',
        place: expect.objectContaining({ paragraph: 0 }),
      }),
    );
  });
});

/** A format whose text sections write their titles as headings. */
const withTitles: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
};

/** A project with two new headings, whose places exclude each other. */
async function twoHeadings() {
  const made = await inMemory(ITEMS, { format: withTitles });
  made.edit('Bee words', 'Bee words\n\n# One\n\nfirst\n\n# Two\n\nsecond');
  const [one, two] = choicesIn((await looked(made)).drift.changed);
  const after = one!.fixes.find(({ words }) => words === 'After "Beta".')!;
  const within = two!.fixes.find(({ words }) => words.includes("It can't go there where"))!;
  return { made, one: one!, two: two!, after, within };
}

describe('an answered question of a look', () => {
  it('stays with its answer and each of its fixes, at the changes that it is about', async () => {
    const { made, one, two, after } = await twoHeadings();
    const { picked } = await looked(made, { picks: [{ ...after, file: made.output }] });
    const [first, second] = choicesIn(picked.files);
    expect(first).toMatchObject({ id: one.id, answer: after.id, fixes: one.fixes });
    expect(second!.id).toBe(two.id);
    expect(second).not.toHaveProperty('answer');
    const textOf = new Map(
      picked.files.flatMap(({ changes }) => changes.map((each) => [each.key, each.after])),
    );
    expect(first!.keys.map((key) => textOf.get(key))).toEqual(['# One\n\nfirst']);
    expect(second!.keys.map((key) => textOf.get(key))).toEqual(['# Two', 'second']);
  });

  it('stays at its change where a setting gives the footnotes other names', async () => {
    const items = ITEMS.map((item, at) => ({
      ...item,
      text: `${item.text}${footnote(at === 0 ? 'one xx' : 'two note')}`,
    }));
    const made = await inMemory(items, {
      format: withTitles,
      topLevel: [TRASH],
      compile: ({ projectSettings }) => {
        projectSettings.replacements = [{ replace: 'xx', with: 'y' }];
        projectSettings.options.removeFootnotes = false;
      },
    });
    made.edit('First words', 'First words[^nn] xx');
    made.edit('Bee words', 'Bee words\n\n[^nn]: said xx\n\n');
    const drift = await driftOf(made);
    const of = drift.changed.flatMap(({ changes }) => changes.map(({ key }) => key));
    const [choice] = choicesIn((await pickedLook(made.given, drift, { of })).files);
    const picks = [{ ...choice!.fixes[0]!, file: choice!.file }];
    const picked = await pickedLook(made.given, drift, { picks });
    const [answered] = choicesIn(picked.files);
    const about = picked.files.flatMap(({ changes }) =>
      changes.filter(({ key }) => answered!.keys.includes(key)).map(({ after }) => after),
    );
    expect(about).toContainEqual(expect.stringMatching(/^First words\[\^\w+\] xx/));
  });

  it('is the only one where its setting closes the others', async () => {
    const more = ['now fox dog', 'of door dog fox', 'dog red night lazy'];
    const items = [
      ...ITEMS,
      { id: 'C', title: 'Gamma', text: more.join(PARA + PARA) },
      { id: 'D', title: 'Delta', text: 'door fox hen' },
    ];
    const made = await inMemory(items, { format: withTitles, topLevel: [TRASH] });
    made.edit('# Alpha\n\nFirst words\n\n', '');
    made.edit(
      `# Gamma\n\n${more.join('\n\n')}\n\n# Delta\n\n`,
      `# ONE\n\nnew text\n\n# Delta\n\n${more[1]}\n\n`,
    );
    const drift = await driftOf(made);
    const of = drift.changed.flatMap(({ changes }) => changes.map(({ key }) => key));
    const asked = choicesIn((await pickedLook(made.given, drift, { of })).files);
    expect(asked.map(({ fixes }) => fixes[0]!.kind)).toEqual(['trash', 'setting']);
    const { fixes, file, id } = asked[1]!;
    const picked = await pickedLook(made.given, drift, { picks: [{ ...fixes[0]!, file }] });
    expect(choicesIn(picked.files)).toMatchObject([{ id, answer: fixes[0]!.id }]);
  });

  it('stays where only an earlier pick made its fix', async () => {
    const made = await inMemory(ITEMS, { format: withTitles });
    made.edit('Bee words', 'Bee words\n\n# ONE\n\nfirst\n\n# ONE\n\nsecond');
    const picks: PickedFix[] = [];
    const pickAt = async (at: number, words: string) => {
      const { picked } = await looked(made, { picks });
      const { fixes, file } = choicesIn(picked.files)[at]!;
      const fix = fixes.find((each) => each.words === words)!;
      picks.push({ ...fix, file });
    };
    await pickAt(0, 'After "Beta".');
    await pickAt(1, 'In "ONE".');
    const { picked } = await looked(made, { picks });
    expect(picked.dropped).toEqual([]);
    expect(choicesIn(picked.files).map(({ answer }) => answer)).toEqual(picks.map(({ id }) => id));
  });

  it('stands at the place of a possible move that waits, in the other file', async () => {
    const made = await inMemory(
      [
        { id: 'A', title: 'Alpha', text: `The red fox runs home${PARA}${PARA}One`, file: 'a.md' },
        { id: 'B', title: 'Beta', text: 'Bee words', file: 'b.md' },
      ].map(({ file, ...item }) => ({ ...item, custom: { targetfile: file } })),
      {
        filed: true,
        format: bare,
        compile: (settings) =>
          void (settings.projectSettings.replacements = [{ replace: 'xx', with: 'y' }]),
      },
    );
    made.write(path.join(made.output, 'a.md'), '# Alpha\n\nOne');
    made.write(path.join(made.output, 'b.md'), '# Beta\n\nBee words\n\nThe red fox runs xx');
    const { drift } = await looked(made);
    const [choice] = choicesIn(drift.changed);
    expect(choice!.fixes.map(({ kind }) => kind)).toEqual(['two-changes']);
    const a = drift.changed.find(({ file }) => file.endsWith('a.md'))!;
    expect(a.choices).toEqual([choice]);
    expect(choice!.keys).toContain(a.changes[0]!.key);
  });

  it('keeps its file on the list where a setting leaves the file with no change', async () => {
    const made = await filed();
    made.edit('# Alpha\n\n', '', path.join(made.output, 'a.md'));
    const { drift } = await looked(made);
    const [change] = drift.changed.flatMap(({ changes }) => changes);
    const [choice] = choicesIn((await looked(made, { of: [change!.key] })).picked.files);
    const title = choice!.fixes.find(({ words }) => words.startsWith('Turn off Title'))!;
    const { picked } = await looked(made, { picks: [{ ...title, file: choice!.file }] });
    expect(picked.files.map(({ file }) => file)).toContain(path.join(made.output, 'a.md'));
    expect(choicesIn(picked.files)).toMatchObject([{ answer: title.id }]);
  });

  it('stands at the text that a fix takes away', async () => {
    const made = await inMemory([...ITEMS, { id: 'C', title: 'Gamma', text: 'Gee words' }], {
      format: bare,
      topLevel: [TRASH],
    });
    made.edit('# Beta\n\nBee words\n\n', '');
    const [choice] = choicesIn((await looked(made)).drift.changed);
    const { picked } = await looked(made, {
      picks: [{ ...choice!.fixes[0]!, file: choice!.file }],
    });
    const keys = picked.files.flatMap(({ changes }) => changes.map(({ key }) => key));
    expect(keys).toHaveLength(2);
    expect(choicesIn(picked.files)).toMatchObject([{ id: choice!.id, keys }]);
  });
});

/** Some changed files with a pick each, where one file was edited since. It gives the runs of a look. */
async function pickedFiles(count: number) {
  const items = Array.from({ length: count }, (_, at) => ({
    id: `I${at}`,
    title: `Item ${at}`,
    text: `First words ${at}`,
    custom: { targetfile: `f${at}.md` },
  }));
  const made = await filed(items);
  const file = (at: number) => path.join(made.output, `f${at}.md`);
  items.forEach(({ title, text }, at) =>
    made.edit(`# ${title}\n\n${text}`, `# Omega ${at}\n\nQuite another text ${at}`, file(at)),
  );
  const picks = choicesIn((await driftOf(made)).changed).map((each) => ({
    ...each.fixes[0]!,
    file: each.file,
  }));
  expect(picks).toHaveLength(count);
  made.edit('Quite another text 0', 'Now this', file(0));
  const now = await driftOf(made);
  /** The runs of the uncompile in a look with the first of the picks. */
  return async (taken: number) => {
    vi.mocked(uncompile).mockClear();
    const { dropped } = await pickedLook(made.given, now, { picks: picks.slice(0, taken) });
    expect(dropped).toEqual([{ id: picks[0]!.id }]);
    return vi.mocked(uncompile).mock.calls.length;
  };
}

describe('the stop of a look', () => {
  it('ends it before its next comparison, once the message that stops it can come', async () => {
    const { made, after } = await twoHeadings();
    const { drift } = await looked(made);
    const stop = new AbortController();
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener('message', () => stop.abort(new Error('stopped')), { once: true });
    port1.start();
    const picks = [{ ...after, file: made.output }];
    vi.mocked(uncompile).mockClear();
    const ends = pickedLook(made.given, drift, { picks }, { stop: stop.signal });
    port2.postMessage(undefined);
    await expect(ends).rejects.toThrow('stopped');
    port1.close();
    const runs = vi.mocked(uncompile).mock.calls.length;
    await pickedLook(made.given, drift, { picks }, { stop: new AbortController().signal });
    expect(vi.mocked(uncompile).mock.calls.length - runs).toBeGreaterThan(runs);
  });

  describe('where one change of four was edited', () => {
    let runsOf: Awaited<ReturnType<typeof pickedFiles>>;
    let few: number;
    beforeAll(async () => {
      runsOf = await pickedFiles(4);
      few = await runsOf(3);
    });

    it('compares a few times, not once for each pick', async () => {
      expect(few).toBeGreaterThan(0);
      expect(await runsOf(4)).toBe(few);
    });
  });

  it('compares the files once with the same picks', async () => {
    const runsOf = await pickedFiles(2);
    await runsOf(2);
    const asked = vi
      .mocked(uncompile)
      .mock.calls.map(([{ tieAnswers, leftTies }]) => JSON.stringify([tieAnswers, leftTies]));
    expect(asked).toHaveLength(new Set(asked).size);
  });
});

describe('a look with picked fixes', () => {
  it('shows each change on its own where the item takes them', async () => {
    expect((await withFix('rename')).map(({ maps }) => maps)).toEqual(['item', 'item']);
  });

  it('shows one change, with its whole text, where a new document takes them', async () => {
    expect(await withFix('replace')).toMatchObject([
      {
        maps: 'document',
        before: '# Alpha\n\nFirst words',
        after: '# Omega\n\nQuite another text',
      },
    ]);
  });

  it('lets go of a fix whose change is another one now, and keeps the others', async () => {
    const made = await inMemory(
      FILED.map((item) => ({ ...item })),
      { filed: true, format: bare, topLevel: [TRASH] },
    );
    made.edit('# Alpha\n\nFirst', '# Omega\n\nQuite another', path.join(made.output, 'a.md'));
    made.edit('# Beta\n\nBee', '# Gamma\n\nSome new', path.join(made.output, 'b.md'));
    const { drift } = await looked(made);
    const picks = choicesIn(drift.changed).map(({ file, fixes }) => ({ ...fixes[0]!, file }));
    expect(picks).toHaveLength(2);
    made.edit('Quite another', 'Once more', path.join(made.output, 'a.md'));
    const { picked } = await looked(made, { picks });
    expect(picked.dropped).toEqual([{ id: picks[0]!.id }]);
    expect(
      choicesIn(picked.files).map(({ file, answer }) => [path.basename(file), answer]),
    ).toEqual([
      ['a.md', undefined],
      ['b.md', picks[1]!.id],
    ]);
  });

  it.each([
    { title: 'the place of the second heading', isFirstLast: false },
    { title: 'the place of the first heading', isFirstLast: true },
  ])('holds $title where it is picked later, and names both', async ({ isFirstLast }) => {
    const { made, one, two, after, within } = await twoHeadings();
    const [went, holds] = isFirstLast
      ? [
          { ...within, of: two },
          { ...after, of: one },
        ]
      : [
          { ...after, of: one },
          { ...within, of: two },
        ];
    const picks = [went, holds].map(({ id, kind }) => ({ id, kind, file: made.output }));
    const { picked } = await looked(made, { picks });
    expect(picked.dropped).toEqual([
      {
        id: went.id,
        why: `Two picked fixes exclude each other, so the one picked later holds: ${holds.words} Its change: ${holds.of.question} The one picked earlier went: ${went.words} Its change: ${went.of.question}`,
      },
    ]);
    const answers = choicesIn(picked.files).map(({ id, answer }) => [id, answer]);
    expect(answers).toContainEqual([holds.of.id, holds.id]);
    expect(answers).toContainEqual([went.of.id, undefined]);
  });

  it('holds the later of two fixes of one question', async () => {
    const made = await renamed();
    const [choice] = choicesIn((await looked(made)).drift.changed);
    const [rename, replace] = choice!.fixes.map((fix) => ({ ...fix, file: choice!.file }));
    const { picked } = await looked(made, { picks: [replace!, rename!] });
    expect(picked.dropped).toEqual([
      {
        id: replace!.id,
        why: `One change takes one fix, so the one picked later holds: ${rename!.words} The one picked earlier went: ${replace!.words} The change: ${choice!.question}`,
      },
    ]);
    expect(choicesIn(picked.files)).toMatchObject([{ answer: rename!.id }]);
  });
});

describe('a pick that a look cannot make', () => {
  it('goes where no file differs any more', async () => {
    const made = await renamed();
    const [choice] = choicesIn((await looked(made)).drift.changed);
    await made.compile();
    const picks = [{ ...choice!.fixes[0]!, file: choice!.file }];
    expect((await looked(made, { picks })).picked).toEqual({
      files: [],
      dropped: [{ id: picks[0]!.id }],
    });
  });

  it('goes alone where two files say that they are the same one, and the later one holds', async () => {
    const twins = FILED.map((item) => ({ ...item, title: '', text: 'The same words' }));
    const made = await filed(twins);
    made.write(path.join(made.output, 'in', 'c.md'), made.text(path.join(made.output, 'a.md')));
    await made.move('docs/a.md', 'docs/in/a.md');
    await made.move('docs/b.md', 'docs/in/b.md');
    const choices = choicesIn((await looked(made)).drift.changed);
    const from = `Yes, it is ${path.join(made.output, 'a.md')},`;
    const picks = choices.map(({ file, fixes }) => ({
      ...fixes.find(({ words }) => words.startsWith(from))!,
      file,
    }));
    expect(picks).toHaveLength(2);
    const { picked } = await looked(made, { picks });
    expect(picked.dropped).toEqual([
      { id: picks[0]!.id, why: expect.stringContaining(path.join('in', 'b.md')) },
    ]);
  });

  it('is offered with no word of other new files where only one came', async () => {
    const twins = FILED.map((item) => ({ ...item, title: '', text: 'The same words' }));
    const made = await filed(twins);
    made.write(path.join(made.output, 'in', 'c.md'), made.text(path.join(made.output, 'a.md')));
    await made.move('docs/a.md', 'docs/in/a.md');
    await made.move('docs/b.md', 'b.md');
    const [choice, ...others] = choicesIn((await looked(made)).drift.changed);
    expect(others).toEqual([]);
    expect(choice!.question).not.toContain('Each file that went is one new file at most.');
    expect(choice!.fixes.map(({ kind }) => kind)).toEqual(['moved', 'moved', 'new-file']);
  });

  it('leaves a fix of another kind in the same file', async () => {
    const outBySameFile = [
      { id: 'text', kind: 'rename', file: 'b.md' },
      { id: 'one', kind: 'moved', file: 'a.md' },
      { id: 'other', kind: 'moved', file: 'b.md' },
    ] as const;
    const problem = { kind: 'same-file', files: ['a.md', 'b.md'], went: 'c.md' } as const;
    expect(outBy({ ...problem, files: [...problem.files] }, outBySameFile)).toEqual([
      outBySameFile[1],
    ]);
  });
});

describe('the fixes of a setting', () => {
  it('come at the change that asks for them, and at no other', async () => {
    const made = await twoRows();
    const { drift } = await looked(made);
    expect(choicesIn(drift.changed)).toEqual([]);
    const [first] = drift.changed.flatMap(({ changes }) => changes);
    const { picked } = await looked(made, { of: [first!.key, 'gone'] });
    expect(picked.files.map(({ choices }) => choices.length)).toEqual([1, 0]);
    expect(choicesIn(picked.files)[0]).toMatchObject({
      keys: [first!.key],
      fixes: [{ kind: 'setting' }],
    });
  });

  it('name every change that they bring in, in each file, from any of them', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      format: bare,
      compile: (settings) =>
        void (settings.projectSettings.replacements = [{ replace: 'xx', with: 'y' }]),
    });
    made.edit('First', 'xx', path.join(made.output, 'a.md'));
    made.edit('Bee', 'xx', path.join(made.output, 'b.md'));
    const { drift } = await looked(made);
    const keys = drift.changed.flatMap(({ changes }) => changes.map(({ key }) => key));
    expect(keys).toHaveLength(2);
    const { picked } = await looked(made, { of: [keys[1]!] });
    expect(picked.files.map(({ choices }) => choices.map((each) => each.keys))).toEqual([
      [keys],
      [],
    ]);
  });

  describe('once one is picked', () => {
    let rows: Awaited<ReturnType<typeof firstPicked>>;
    beforeAll(async () => {
      rows = await firstPicked();
    });

    it('bring the change in, with no trial of any other setting', async () => {
      const { made, drift, first, second, choice, picks } = rows;
      const picked = await pickedLook(made.given, drift, { picks });
      expect(picked.dropped).toEqual([]);
      expect(mapsIn(picked.files)).toEqual({ [first.key]: 'item', [second.key]: 'none' });
      expect(choicesIn(picked.files)).toEqual([{ ...choice, answer: picks[0]!.id }]);
    });

    it('are tried for another change that is asked of', async () => {
      const { made, drift, second, choice, picks } = rows;
      const more = await pickedLook(made.given, drift, { picks, of: [second.key] });
      expect(choicesIn(more.files)).toMatchObject([{ id: choice.id }, { keys: [second.key] }]);
    });
  });

  it('are tried for no pick of another kind', async () => {
    const made = await twoRows();
    made.edit(
      '# Alpha\n\nxx words',
      '# Omega\n\nQuite another text',
      path.join(made.output, 'a.md'),
    );
    const { drift } = await looked(made);
    const [choice] = choicesIn(drift.changed);
    const { picked } = await looked(made, {
      picks: [{ ...choice!.fixes[0]!, file: choice!.file }],
    });
    expect(picked.dropped).toEqual([]);
    expect(choicesIn(picked.files)).toMatchObject([{ id: choice!.id }]);
    expect(Object.values(mapsIn(picked.files))).toEqual(['item', 'item', 'none']);
  });

  describe('in a look with a compile that fails', () => {
    /** The compiles of a look with a fix picked, as the first test counts them. */
    const COMPILES = 12;
    let made: Made;
    let drift: Awaited<ReturnType<typeof driftOf>>;
    let picks: PickedFix[];
    beforeAll(async () => {
      made = await twoRows();
      drift = await driftOf(made);
      const [first] = drift.changed.flatMap(({ changes }) => changes);
      const { files } = await pickedLook(made.given, drift, { of: [first!.key] });
      const [choice] = choicesIn(files);
      picks = [{ ...choice!.fixes[0]!, file: choice!.file }];
    });

    /** Looks with the fix picked, where a compile fails by its number, and counts the compiles. */
    async function compilesOf(failing?: number) {
      const ordered = vi.fn<typeof SCRIVENER_ORDER_READER.ordered>(async (model, ...more) => {
        if (ordered.mock.calls.length === failing) {
          throw new Error('It can not compile.');
        }
        return await SCRIVENER_ORDER_READER.ordered(model, ...more);
      });
      const order = { ...SCRIVENER_ORDER_READER, ordered };
      await pickedLook({ ...made.given, order }, drift, { picks });
      return ordered.mock.calls.length;
    }

    it('come from so many compiles', async () => {
      expect(await compilesOf()).toBe(COMPILES);
    });

    it.each(Array.from({ length: COMPILES }, (_, at) => at + 1))(
      'stay picked where compile %i fails, which ends the look',
      async (failing) => {
        await expect(compilesOf(failing)).rejects.toThrow('It can not compile.');
      },
    );
  });
});
