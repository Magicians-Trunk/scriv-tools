import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { again, taken, trash, wrapped } from '../../test/ingest-again.ts';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { compiled, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { itemLines, itemTexts } from '../../test/known-edits.ts';
import { separated } from '../../test/separators-table.ts';
import { typed, TYPED_GAPS, without } from '../../test/typed-sections.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { openInMemory } from '../project/project.ts';

const FILE = 'a.md';

/** How often a line stands among some lines. */
const countIn = (lines: readonly string[], line: string) =>
  lines.filter((each) => each === line).length;

/**
 * Takes a file in, and checks that no line stands in the project more often than it did, or than in the
 * file, and that each new word is one of the file.
 */
async function checked(
  project: Blank,
  file: string,
  take: () => Promise<{ leftOut: string[] }>,
): Promise<string[]> {
  const was = (await itemLines(project)).flat();
  const { leftOut } = await take();
  const now = (await itemLines(project)).flat();
  // A person can wrap a line, so the line ends of the file don't count.
  const inFile = file.replaceAll(/\s+/g, ' ');
  const twice = now.filter(
    (line) => countIn(now, line) > Math.max(countIn(was, line), inFile.split(line).length - 1),
  );
  const known = new Set([...was.join(' ').split(' '), ...file.split(/\s+/)]);
  const foreign = now.flatMap((line) => line.split(' ')).filter((word) => !known.has(word));
  expect({ twice, foreign }).toEqual({ twice: [], foreign: [] });
  return leftOut;
}

/** What each command leaves out of a file, in words, and what else it says. */
const COMMANDS = [
  {
    command: 'item ingest',
    take: (project: Blank, now: string): Promise<string[]> =>
      checked(project, now, () => again(project, { [FILE]: now })),
  },
  {
    command: 'project uncompile',
    take: (project: Blank, now: string): Promise<string[]> =>
      checked(project, now, () => uncompiled(project, { [FILE]: now })),
  },
];

const TEXTS = ['Alpha begins.\n\nAlpha ends.', 'Beta stays.', 'Gamma begins.\n\nGamma ends.'];
const HELD = TEXTS.map((text) => text.replaceAll('\n\n', ' '));

/** Text that a format writes around the items. */
interface Marked {
  what: string;
  around: Partial<LayoutDesign>;
  separator?: string;
  /** Each place of the text in the file. */
  marks: RegExp;
  /** What a person types in its place. */
  now: string;
}

const FENCE = { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' };

const KINDS: Marked[] = [
  { what: 'a prefix', around: FENCE, marks: /::: note/g, now: '::: info' },
  { what: 'a suffix', around: FENCE, marks: /^:::(?= *$)/gm, now: '::: end' },
  {
    what: 'a prefix with a placeholder in it',
    around: { ...FENCE, prefix: '::: {name="<$title>"}\n\n' },
    marks: /\{name=/g,
    now: '{page=',
  },
  {
    what: 'a prefix below the title',
    around: { ...FENCE, titles: true, prefixAfterTitle: true },
    marks: /::: note/g,
    now: '::: info',
  },
  {
    what: 'a prefix on the line of the text',
    around: { titles: false, prefix: 'Note: ' },
    marks: /Note(?=: )/g,
    now: 'Info',
  },
  {
    what: 'a prefix of the title',
    around: { titles: true, titlePrefix: 'Part <$n>: ' },
    marks: /Part(?= \d)/g,
    now: 'Step',
  },
  {
    what: 'a suffix of the title',
    around: { titles: true, titleSuffix: ' (draft)' },
    marks: /\(draft\)/g,
    now: '(done)',
  },
  {
    what: 'a separator',
    around: {},
    separator: '\n\n* * *\n\n',
    marks: /^\* \* \*/gm,
    now: 'Meanwhile.',
  },
];

const WAYS = COMMANDS.flatMap((each) => TYPED_GAPS.map((gap) => ({ ...each, ...gap })));

/** A project whose format writes some text around its items. */
async function marked({ around, separator }: Marked, make: (typeof TYPED_GAPS)[number]['make']) {
  const project = await typed(TEXTS, around, make);
  if (separator !== undefined) {
    const opened = await openInMemory(project.dir, project.files);
    await separated(opened, { type: 'Custom', text: separator }, 'all');
  }
  return project;
}

/** A project of its own with the same files. */
const copyOf = ({ dir, files }: Blank): Blank => ({ dir, files: files.copy() });

/** The file with one place of a text changed. */
const withPlace = (file: string, { index, 0: old }: RegExpExecArray, now: string) =>
  file.slice(0, index) + now + file.slice(index + old.length);

describe.each(WAYS)(
  '$command: a line of the format, with $gap between sections',
  ({ take, make }) => {
    describe.each(KINDS)('$what', (kind) => {
      let project: Blank;
      let file: string;
      beforeAll(async () => {
        project = await marked(kind, make);
        file = (await compiled(project))[FILE]!;
      });

      it('stays out with other words, beside each item, and a line names it', async () => {
        const places = [...file.matchAll(kind.marks)];
        expect(places).toHaveLength(kind.separator === undefined ? 3 : 2);
        for (const place of places) {
          const held = copyOf(project);
          const edit = withPlace(file, place, kind.now);
          const said = await take(held, edit);
          expect(said).not.toEqual([]);
          expect(await itemTexts(held)).toEqual(HELD);
          // The file is as it was, so a second run says the same.
          expect(await take(held, edit)).toHaveLength(said.length);
          expect(await itemTexts(held)).toEqual(HELD);
        }
      });

      it('keeps no edit of another item out', async () => {
        const [place] = [...file.matchAll(kind.marks)];
        const held = copyOf(project);
        const edit = withPlace(file, place!, kind.now).replace('Gamma ends', 'Gamma soon ends');
        expect(await take(held, edit)).not.toEqual([]);
        expect(await itemTexts(held)).toEqual([HELD[0], HELD[1], 'Gamma begins. Gamma soon ends.']);
      });
    });

    it('stays out of the text where it has moved past a paragraph', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      for (const [from, to, item] of [
        ['::: note\n\nAlpha begins.', 'Alpha begins.\n\n::: note', 0],
        ['Gamma ends.\n\n:::', ':::\n\nGamma ends.', 2],
        ['Alpha ends.\n\n:::', ':::\n\nAlpha ends.', 0],
      ] as const) {
        const held = copyOf(project);
        expect(await take(held, file.replace(from, to))).not.toEqual([]);
        expect((await itemTexts(held))[item]).toBe(HELD[item]);
      }
    });

    it('is no changed line where a person wraps the line of the text that it starts', async () => {
      const project = await marked(
        { ...KINDS[4]!, around: { titles: false, prefix: 'Note: ', suffix: ' (end)' } },
        make,
      );
      const edit = (await compiled(project))[FILE]!.replace(
        'Note: Beta stays.',
        'Note: Beta\nstays here.',
      );
      await take(project, edit);
      expect((await itemTexts(project))[1]).toMatch(/^Beta\s+stays here\.$/);
    });

    it('stays out of another item that it has moved to', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      const [, last] = [...file.matchAll(/^:::(?= *$)/gm)];
      const edit = withPlace(file, last!, '').replace('Gamma begins.', 'Gamma begins.\n\n:::');
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it('keeps a paragraph that moves beside it, where its words change', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file
        .replace('\n\nGamma ends.', '')
        .replace('::: note', '::: info\n\nGamma ends.');
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it('holds no paragraph twice that moves away from it, where its words change', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file.replace(
        '::: note\n\nAlpha begins.\n\nAlpha ends.',
        '::: info\n\nAlpha ends.\n\nAlpha begins.',
      );
      expect(await take(project, edit)).not.toEqual([]);
      const [alpha] = await itemTexts(project);
      expect(alpha!.match(/Alpha begins/g)).toHaveLength(1);
      expect(alpha!.match(/Alpha ends/g)).toHaveLength(1);
    });

    it('holds no paragraph twice where two like ones stand below it, and the second has other words', async () => {
      const project = await typed(['Alpha.\n\nAlpha.', 'Beta stays.'], FENCE, make);
      const edit = (await compiled(project))[FILE]!.replace(
        '::: note\n\nAlpha.\n\nAlpha.',
        'Info.\n\nAlpha.\n\nOther.',
      );
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(['Alpha. Alpha.', 'Beta stays.']);
    });

    it('stays out of the text where the paragraph that it moved past has an edit beside it', async () => {
      const project = await marked({ ...KINDS[3]!, around: { ...KINDS[3]!.around } }, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file.replace(
        '::: note\n\nAlpha begins.',
        'Alpha begins.\n\n::: note\n\nNew Alpha begins.',
      );
      expect(await take(project, edit)).not.toEqual([]);
      expect((await itemTexts(project))[0]).not.toContain(':::');
    });

    it.each([
      {
        where: 'a paragraph that moved below it has new words above it',
        texts: ['Alpha begins.\n\nAlpha ends.', 'Beta stays.'],
        around: FENCE,
        from: 'Alpha ends.\n\n:::',
        to: 'Alpha soon ends.\n\n:::\n\nAlpha ends.',
      },
      {
        where:
          'the one paragraph stands above the first and below the last, with new words between',
        texts: ['Alpha.', 'Beta stays.'],
        around: FENCE,
        from: '::: note\n\nAlpha.\n\n:::',
        to: 'Alpha.\n\n::: note\n\nNew Alpha.\n\n:::\n\nAlpha.',
      },
      {
        where:
          'one of two like paragraphs above it is left, and the text above that has other words',
        texts: ['Yes.\n\nAlpha.\n\nAlpha.', 'Beta stays.'],
        around: FENCE,
        from: 'Yes.\n\nAlpha.\n\nAlpha.\n\n:::',
        to: 'Other.\n\nAlpha.\n\nInfo.',
      },
      {
        where: 'the text above it moved down to it, behind new words on its own line',
        texts: ['Alpha.', 'Beta stays.'],
        around: { titles: false, prefix: 'Note: ' },
        from: /Note: Alpha\.(\s+)Note: Beta/,
        to: 'Note: Fresh words.\n\nAlpha.$1Remark: Beta',
      },
    ])('stays out of the text where $where', async ({ texts, around, from, to }) => {
      const project = await typed(texts, around, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file.replace(from, to);
      expect(edit).not.toBe(file);
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(texts.map((text) => text.replaceAll('\n\n', ' ')));
    });

    it.each([
      ['a new paragraph', 'Zedtwo.', 'Zedtwo.\n\nNewpara.', 'Zed. Zedtwo. Newpara.'],
      ['a paragraph that went', '\n\nZedtwo.', '', 'Zed.'],
    ])(
      'keeps %s in an item above, where the item between has new text first',
      async (_, from, to, first) => {
        const texts = ['Zed.\n\nZedtwo.', 'Alpha.', 'Beta stays.'];
        const project = await typed(texts, { titles: false, prefix: 'Note: ' }, make);
        const file = (await compiled(project))[FILE]!;
        const edit = file
          .replace(from, to)
          .replace('Note: Alpha.', 'Note: Freshword stands.\n\nAlpha.')
          .replace('Note: Beta', 'Remark: Beta');
        expect(await take(project, edit)).not.toEqual([]);
        expect(await itemTexts(project)).toEqual([first, 'Alpha.', 'Beta stays.']);
      },
    );

    it.each([
      ['below it', '::: note\n\nBeta stays.', '::: Zmark Beta stays.'],
      ['above it', 'Beta stays.\n\n:::', 'Beta stays. ::: Zmark'],
      ['below it, as it is', '::: note\n\nBeta stays.', '::: note Beta stays.'],
    ])('stays out on one line with the text %s, and a line names it', async (_, from, to) => {
      const project = await marked(KINDS[0]!, make);
      const edit = (await compiled(project))[FILE]!.replace(from, to);
      expect((await take(project, edit)).join()).toContain(`"${to}"`);
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it.each([
      [
        'right above its text',
        'Note: Beta stays.',
        'Remark: Fresh words.\n\nNew ones.\n\nBeta stays.',
      ],
      [
        'where the text of the next item is below it too',
        /Note: Beta stays\.(\s+)Note: Gamma begins\./,
        'Remark: Beta stays. More.$1Note: Other.\n\nGamma begins.',
      ],
    ])('stays out with new text first: %s', async (_, from, to) => {
      const project = await marked({ ...KINDS[4]! }, make);
      const edit = (await compiled(project))[FILE]!.replace(from, to);
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it('stays out with new text first in the next item, which has one text twice', async () => {
      const project = await typed(['Alpha.', 'Beta.', 'Gamma.\n\nGamma.'], KINDS[4]!.around, make);
      const edit = (await compiled(project))[FILE]!.replace(
        /Note: Beta\.(\s+)Note: Gamma\.\n\nGamma\./,
        'Remark: Beta. More.$1Note: Other.\n\nGamma.',
      );
      expect(edit).toContain('Remark');
      expect(await take(project, edit)).not.toEqual([]);
      // The new text can be the first paragraph of the last item with other words.
      const [alpha, beta, gamma] = await itemTexts(project);
      expect([alpha, beta]).toEqual(['Alpha.', 'Beta.']);
      expect(['Gamma. Gamma.', 'Other. Gamma.']).toContain(gamma);
    });

    it('stays out where it has moved, and new text stands in its old place', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file
        .replace(/Alpha ends\.\n\n:::/, 'Alpha ends.\n\nFresh words.')
        .replace('::: note\n\nBeta', '::: note\n\n:::\n\nBeta');
      expect(await take(project, edit)).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it('names a paragraph that went from beside it, which stays in the item', async () => {
      const project = await marked(KINDS[0]!, make);
      const edit = (await compiled(project))[FILE]!.replace(
        '::: note\n\nAlpha begins.',
        '::: Zmark',
      );
      expect((await take(project, edit)).join()).toContain('The file lacks "Alpha begins."');
      expect(await itemTexts(project)).toEqual(HELD);
    });

    it('lets in new text right beside it, where the file has it as it was', async () => {
      const project = await marked(KINDS[0]!, make);
      const file = (await compiled(project))[FILE]!;
      const edit = file
        .replace('::: note\n\nAlpha', '::: note\n\nFresh words.\n\nAlpha')
        .replace('Gamma ends.', 'Gamma ends.\n\nLast words.');
      expect(await take(project, edit)).toEqual([]);
      expect(await itemTexts(project)).toEqual([
        `Fresh words. ${HELD[0]}`,
        HELD[1],
        `${HELD[2]} Last words.`,
      ]);
    });
  },
);

describe.each(TYPED_GAPS)(
  'a changed line of the format beside an item that the compile leaves out, with $gap',
  ({ make }) => {
    it.each(KINDS.slice(0, 7).flatMap((kind) => [0, 1, 2].map((at) => ({ ...kind, at }))))(
      'adds the text of that item to no other one: $what, item $at',
      async (kind) => {
        const project = await marked(kind, make);
        const file = (await compiled(project))[FILE]!;
        const edit = withPlace(file, [...file.matchAll(kind.marks)][kind.at]!, kind.now);
        // The other sections are under the first item, and go to the Trash with it.
        for (const leave of kind.at === 0 ? [undefined] : [undefined, trash]) {
          const held = copyOf(project);
          await without(held, [kind.at], leave);
          const { leftOut, standing } = await again(held, { [FILE]: edit });
          expect([...leftOut, ...standing]).not.toEqual([]);
          expect(await itemTexts(held)).toEqual(HELD);
        }
      },
    );
  },
);

describe.each([
  ['excluded', undefined],
  ['in the Trash', trash],
])('a line of the format on one line with the text of an item that is %s', (_, leave) => {
  it.each([
    ['before it', '::: note\n\nGamma begins.', '::: Zmark Gamma begins.'],
    ['after it', 'Gamma ends.\n\n:::', 'Gamma ends. ::: Zmark'],
  ])('stays out of the item beside it: %s', async (_where, from, to) => {
    for (const { make } of TYPED_GAPS) {
      const project = await marked(KINDS[0]!, make);
      const edit = (await compiled(project))[FILE]!.replace(from, to);
      await without(project, [2], leave);
      const { leftOut, standing } = await again(project, { [FILE]: edit });
      expect([...leftOut, ...standing]).not.toEqual([]);
      expect(await itemTexts(project)).toEqual(HELD);
    }
  });
});

it('lets in new text of an item that shares a word with one in the Trash, whose layout has its own text', async () => {
  const project = await marked(KINDS[0]!, TYPED_GAPS[1]!.make);
  await without(project, [2], trash);
  const edit = (await compiled(project))[FILE]!.replace(
    'Alpha begins.',
    'Alpha begins.\n\nGamma is a letter too.',
  );
  const { leftOut } = await again(project, { [FILE]: edit });
  expect(leftOut).toEqual([]);
  expect((await itemTexts(project))[0]).toBe('Alpha begins. Gamma is a letter too. Alpha ends.');
});

it.each([0, 1])(
  'goes on past an item with a footnote that the compile leaves out, where its text stays out: item %i',
  async (at) => {
    const notes = ['Alpha[^a].\n\n[^a]: A note.', 'Beta[^b].\n\n[^b]: More.', 'Gamma.'];
    const file = notes.map((text, nth) => `# ${'ABC'[nth]}\n\n${text}\n`).join('\n');
    const project = await taken({ [FILE]: file }, titledTexts);
    await wrapped(await openInMemory(project.dir, project.files), {
      titles: false,
      prefix: 'Note: ',
    });
    const was = await itemTexts(project);
    const edit = (await compiled(project))[FILE]!.replace(`Note: ${['Alpha', 'Beta'][at]}`, (all) =>
      all.replace('Note', 'Info'),
    );
    await without(project, [at]);
    const first = await again(project, { [FILE]: edit });
    expect([...first.leftOut, ...first.standing]).not.toEqual([]);
    expect(await itemTexts(project)).toEqual(was);
    await again(project, { [FILE]: edit });
    expect(await itemTexts(project)).toEqual(was);
  },
);

it.each([
  ['a table', '| a | b |\n| :----- | :----- |\n| c | d |', 'All new.'],
  ['a quote', '> Quoted.\n>\n> And more.', 'Other.'],
])('lets in other text in the place of %s of an item', async (_, block, now) => {
  const project = await taken({ [FILE]: `# A\n\nFirst.\n\n${block}\n\nLast.\n` }, titledTexts);
  const edit = (await compiled(project))[FILE]!.replace(block, now);
  expect((await again(project, { [FILE]: edit })).leftOut).toEqual([]);
  expect((await compiled(project))[FILE]).toBe(edit);
});

it('lets in an edit at the other end of the text beside a line of the format that went', async () => {
  const project = await marked(KINDS[0]!, TYPED_GAPS[1]!.make);
  const edit = (await compiled(project))[FILE]!.replace(
    '::: note\n\nBeta stays.',
    'Beta stays here.',
  );
  expect((await again(project, { [FILE]: edit })).leftOut).toEqual([]);
  expect(await itemTexts(project)).toEqual([HELD[0], 'Beta stays here.', HELD[2]]);
});

describe('what a command says of a line of the format with other words', () => {
  it.each([
    [
      'one line',
      '::: info',
      'The format writes "::: note" there, and the file has "::: info" in its place. That can be the text of the format with other words, or text of an item, and nothing tells which. To change what the format writes, change its section layout or its separator. To take it in as text, put it in the item in the project.',
    ],
    [
      'two lines',
      '::: info\n\nFresh words.',
      'The format writes "::: note" there, and the file has "::: info", "Fresh words." in its place. Those can be the text of the format with other words, or text of an item, and nothing tells which. To change what the format writes, change its section layout or its separator. To take them in as text, put them in the item in the project.',
    ],
  ])('names it, the text of the format and the item: %s', async (_, now, why) => {
    const project = await marked(KINDS[0]!, TYPED_GAPS[1]!.make);
    const file = (await compiled(project))[FILE]!;
    const { leftOut } = await again(project, { [FILE]: file.replace('::: note', now) });
    expect(leftOut).toEqual([
      expect.stringMatching(/^a\.md: a change beside "A" \[[^\]]+\] stays out\. /),
    ]);
    expect(leftOut[0]).toContain(why);
  });

  it('names a line that has moved', async () => {
    const project = await marked(KINDS[0]!, TYPED_GAPS[1]!.make);
    const file = (await compiled(project))[FILE]!;
    const edit = file.replace('::: note\n\nAlpha begins.', 'Alpha begins.\n\n::: note');
    const { leftOut } = await again(project, { [FILE]: edit });
    expect(leftOut).toEqual([
      expect.stringContaining(
        'The format writes "::: note" at another place than the file has it.',
      ),
    ]);
  });

  it('names both items beside a separator', async () => {
    const project = await marked(KINDS.at(-1)!, TYPED_GAPS[1]!.make);
    const file = (await compiled(project))[FILE]!;
    const { leftOut } = await again(project, { [FILE]: file.replace('* * *', 'Meanwhile.') });
    expect(leftOut).toEqual([expect.stringMatching(/beside "A" \[[^\]]+\] and "B" \[[^\]]+\]/)]);
  });
});
