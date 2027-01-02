import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf, taken, trash, wrapped } from '../../test/ingest-again.ts';
import type { Leaves } from '../../test/ingest-again.ts';
import { compiled, inUse, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { separated } from '../../test/separators-table.ts';
import { typed, TYPED_GAPS, without } from '../../test/typed-sections.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

const FILE = 'a.md';

/** What a command does with a file, and all that it says. */
interface Taken {
  files: Record<string, string>;
  said: string[];
}

const COMMANDS = [
  {
    command: 'item ingest',
    take: async (project: Blank, now: string): Promise<Taken> => {
      const { files, leftOut, standing, writtenOtherwise } = await again(project, { [FILE]: now });
      return { files, said: [...leftOut, ...standing, ...writtenOtherwise] };
    },
  },
  {
    command: 'project uncompile',
    take: async (project: Blank, now: string): Promise<Taken> => {
      const { files, leftOut, standing, otherwise } = await uncompiled(project, { [FILE]: now });
      return { files, said: [...leftOut, ...standing, ...otherwise] };
    },
  },
];

const WAYS = COMMANDS.flatMap((command) => TYPED_GAPS.map((gap) => ({ ...command, ...gap })));

/** A file with two of its texts in each other's place. */
const swapped = (file: string, one: string, other: string) =>
  file.replace(one, '\0').replace(other, one).replace('\0', other);

describe.each(WAYS)('$command: an edit in one item, with $gap between sections', (way) => {
  const { take, make } = way;
  const ALPHA = ['Alpha begins.', 'The boat left at dawn. Nobody waved.'];
  const GAMMA = ['Gamma begins here. The crew slept.', 'Gamma ends.'];
  const TEXTS = [ALPHA.join('\n\n'), 'Beta is a note.', GAMMA.join('\n\n')];

  it.each<[string, (file: string) => string, string[], string[]]>([
    [
      'the last paragraph above it in two',
      (file) => file.replace('dawn. ', 'dawn.\n\n'),
      ['Alpha begins.', 'The boat left at dawn.', 'Nobody waved.'],
      GAMMA,
    ],
    [
      'the first paragraph below it in two',
      (file) => file.replace('here. ', 'here.\n\n'),
      ALPHA,
      ['Gamma begins here.', 'The crew slept.', 'Gamma ends.'],
    ],
    [
      'two paragraphs in the place of each other',
      (file) => swapped(file, ALPHA[0]!, ALPHA[1]!),
      ALPHA.toReversed(),
      GAMMA,
    ],
    [
      'a paragraph made a list',
      (file) => file.replace(ALPHA[1]!, '* The boat left at dawn.\n* Nobody waved.'),
      ['Alpha begins.', 'The boat left at dawn.', 'Nobody waved.'],
      GAMMA,
    ],
    [
      'a paragraph at the end of another item',
      (file) => `${file.replace(`\n\n${ALPHA[1]}`, '').trimEnd()}\n\n${ALPHA[1]}\n`,
      ['Alpha begins.'],
      [...GAMMA, ALPHA[1]!],
    ],
  ])('loses no words beside an item that is left out: %s', async (_, edit, above, below) => {
    for (const leave of [undefined, trash] as (Leaves | undefined)[]) {
      const project = await typed(TEXTS, {}, make);
      const was = await without(project, [1], leave);
      await take(project, edit(was));
      const now = [above.join(' '), TEXTS[1], below.join(' ')];
      expect(await itemTexts(project)).toEqual(now);
    }
  });

  it.each([
    ['two paragraphs', 'Apples grow.\n\nPears fall.', 'Pears fall. Apples grow.'],
    [
      'three paragraphs',
      'Apples grow.\n\nPlums rot.\n\nPears fall.',
      'Pears fall. Plums rot. Apples grow.',
    ],
  ])('keeps the last of %s that goes to the top in its item', async (_, text, now) => {
    const project = await typed(['Alpha.', text, 'Gamma.'], {}, make);
    const edit = swapped((await compiled(project))[FILE]!, 'Apples grow.', 'Pears fall.');
    expect(await take(project, edit)).toEqual({ files: { [FILE]: edit }, said: [] });
    expect(await itemTexts(project)).toEqual(['Alpha.', now, 'Gamma.']);
  });

  it.each(['one', 'two', 'three', 'four'])(
    'goes to its own footnote, beside an edit of another item: note %s',
    async (note) => {
      const text =
        '# A\n\nOne[^1], two[^2] and three[^3].\n\n[^1]: Note one.\n\n[^2]: Note two.\n\n[^3]: Note three.\n\n# B\n\nFour[^4].\n\n[^4]: Note four.\n\n# C\n\nThird item.\n';
      const project = await taken({ [FILE]: text }, titledTexts, make);
      const was = (await compiled(project))[FILE]!;
      const edit = was.replace(`Note ${note}.`, `Note ${note}, longer.`).replace('Third', 'Last');
      expect(await take(project, edit)).toEqual({ files: { [FILE]: edit }, said: [] });
    },
  );

  it.each(['<$n>. ', '* ', '- ', 'Entry: '])(
    'keeps the first word of a paragraph below the layout text %s',
    async (prefix) => {
      const texts = ['First words here.', 'Second words here.', 'Third words here.'];
      const project = await typed(texts, { prefix }, make);
      const was = (await compiled(project))[FILE]!;
      const edit = was
        .replace('Second words here.', 'Second words here.\n![A map](https://example.com/map.png)')
        .replace('Third words', 'The third words');
      const { said } = await take(project, edit);
      const [, second, third] = await itemTexts(project);
      expect(third).toMatch(/^T/);
      expect(said.length > 0 || second !== texts[1]).toBe(true);
    },
  );

  it.each(['in the Trash', 'excluded'])(
    'comes in beside an item %s that the file lacks',
    async (where) => {
      const texts = ['One.', 'Two.', 'Three.', 'Four.'];
      for (const at of [0, 1, 3]) {
        const project = await typed(texts, {}, make);
        const was = await without(project, [2], where === 'excluded' ? undefined : trash);
        const edit = was.replace(texts[at]!, `${texts[at]}\n\nA new remark.`);
        const { files, said } = await take(project, edit);
        expect(files).toEqual({ [FILE]: edit });
        expect((await itemTexts(project))[at]).toBe(`${texts[at]} A new remark.`);
        expect(said.every((line) => line.includes('"A new remark." c'))).toBe(true);
      }
    },
  );

  it('above the first paragraph of an item comes in', async () => {
    const project = await typed(['Alpha.', 'Beta.\n\nMore.', 'Gamma.'], {}, make);
    const edit = (await compiled(project))[FILE]!.replace('Beta.', 'Fresh remark.\n\nBeta.');
    expect((await take(project, edit)).files).toEqual({ [FILE]: edit });
  });
});

describe.each(TYPED_GAPS)(
  'an item in the Trash whose layout has its number, with $gap',
  ({ make }) => {
    it.each(['Part <$n>: ', '<$n>. '])('keeps an edit of its text out: %s', async (prefix) => {
      const texts = ['First words.', 'Second words.', 'Third begins here.'];
      const project = await typed(texts, { titles: false, prefix }, make);
      const edit = (await compiled(project))[FILE]!.replace('begins here', 'begins right here');
      await without(project, [2], trash);
      const { leftOut } = await again(project, { [FILE]: edit });
      expect(leftOut).toEqual([expect.stringMatching(/the text of "C" .*which is in the Trash/)]);
      expect(await itemTexts(project)).toEqual(texts.slice(0, 2).concat('Third begins here.'));
    });
  },
);

describe('a new paragraph beside a separator that has text', () => {
  it.each(COMMANDS)('goes to its own item, by $command', async ({ take }) => {
    const project = await typed(['First.', 'Second.']);
    const opened = await openInMemory(project.dir, project.files);
    await separated(opened, { type: 'Custom', text: '\n\n* * *\n\n' }, 'all');
    const was = (await compiled(project))[FILE]!;
    const edit = was.replace('First.', 'First.\n\nNew.');
    expect(await take(project, edit)).toEqual({ files: { [FILE]: edit }, said: [] });
    expect(await itemTexts(project)).toEqual(['First. New.', 'Second.']);
  });
});

describe('a new paragraph between two sections with no heading', () => {
  it.each(COMMANDS)('is named with both items, by $command', async ({ take }) => {
    const project = await typed(['Alpha.', 'Beta.'], {}, inUse);
    const { said } = await take(project, 'Alpha.\n\nFresh remark.\n\nBeta.');
    expect(said).toEqual([
      expect.stringMatching(
        /"Fresh remark\." can be the end of "A" \[.*\] or the start of "B" \[.*\], and nothing there tells which\. If it is in the wrong one, move it in the project\.$/,
      ),
    ]);
  });

  it.each(COMMANDS)('is named beside an item with no title, by $command', async ({ take }) => {
    const project = await typed(['Alpha.', 'Beta.'], {}, inUse);
    const [first] = await itemsOf(project, FILE);
    const opened = await openInMemory(project.dir, project.files);
    delete findItem(indexBinder(opened.binder), first!.id).title;
    await saveProject(opened, {});
    const { said } = await take(project, 'Alpha.\n\nFresh remark.\n\nBeta.');
    expect(said).toEqual([expect.stringMatching(/the end of "" \[.*\] or the start of "B" \[/)]);
  });

  it.each(COMMANDS)('quotes each of two, by $command', async ({ take }) => {
    const project = await typed(['Alpha.', 'Beta.'], {}, inUse);
    const { said } = await take(project, 'Alpha.\n\nOne.\n\nTwo.\n\nBeta.');
    expect(said).toEqual([
      expect.stringMatching(
        /"One\.", "Two\." can be .* If they are in the wrong one, move them in/,
      ),
    ]);
  });

  it.each(
    COMMANDS.flatMap(({ command, take }) =>
      ['first', 'last'].map((which) => ({ command, take, which })),
    ),
  )(
    'is named in the place of the $which of two lines alike, by $command',
    async ({ take, which }) => {
      const project = await typed(['Alpha.\n\nYes.', 'Yes.\n\nBeta.'], {}, inUse);
      const lines = which === 'first' ? ['New.', 'Yes.'] : ['Yes.', 'New.'];
      const now = ['Alpha.', ...lines, 'Beta.'].join('\n\n');
      const { files, said } = await take(project, now);
      expect(files).toEqual({ [FILE]: now });
      expect(said).toEqual([expect.stringContaining('"New." can be the end of "A"')]);
    },
  );
});

/** A project of these sections, with no title in the file. */
async function untitled(texts: readonly string[]): Promise<Blank> {
  const file = texts.map((text, at) => `# ${'ABCD'[at]}\n\n${text}\n`).join('\n');
  const project = await taken({ [FILE]: file }, titledTexts, inUse);
  await wrapped(await openInMemory(project.dir, project.files), { titles: false });
  return project;
}

describe.each(COMMANDS)('text in the place of more than one item, by $command', ({ take }) => {
  it.each([
    [
      'the last paragraphs of one and the whole next one',
      ['Alpha.\n\nOne.\n\nTwo.', 'Second.', 'Third.'],
      (file: string) => file.replace(/One[^]*Second\./, 'New.'),
    ],
    [
      'a list beside one that goes on in the next item',
      ['Text.', '* a\n* b', '* a\n* b\n\n1. a\n2. b'],
      (file: string) => file.replace('* a\n* b', 'Other.'),
    ],
  ])('takes no words out of an item, and is named: %s', async (_, texts, edit) => {
    const project = await untitled(texts);
    const before = await itemTexts(project);
    const { said } = await take(project, edit((await compiled(project))[FILE]!));
    expect(await itemTexts(project)).toEqual(before);
    expect(said).not.toEqual([]);
  });
});

describe('an edit of the text of a left-out item', () => {
  it('stays out at the start and at the end of a file', async () => {
    const texts = ['Two words stand here.', 'Second.', 'Four words stand here too.'];
    const project = await typed(texts, {}, inUse);
    await without(project, [0, 2]);
    const now = 'Two words stand there.\n\nSecond. More.\n\nFour words stand there too.';
    const { leftOut } = await again(project, { [FILE]: now });
    expect(leftOut).toEqual([
      expect.stringContaining('"Two words stand there."'),
      expect.stringContaining('"Four words stand there too."'),
    ]);
    expect(await itemTexts(project)).toEqual([texts[0], 'Second. More.', texts[2]]);
  });

  it('stays out in the place of the item above it, which keeps its words', async () => {
    const texts = ['First.', 'Two words stand here.', 'Third.'];
    const project = await typed(texts, {}, inUse);
    await without(project, [1]);
    const { leftOut } = await again(project, { [FILE]: 'Two words stand there.\n\nThird.' });
    expect(leftOut.join()).toContain('"Two words stand there."');
    expect(await itemTexts(project)).toEqual(texts);
  });
});

describe('a file that the project compiles no more', () => {
  it('gives its edit to the item, by project uncompile', async () => {
    const project = await typed(['Alpha.']);
    const committed = { ...project, files: project.files.copy() };
    await without(project, [0]);
    const edit = { [FILE]: 'Alpha. More.' };
    await uncompiled(project, edit, undefined, undefined, committed);
    expect(await itemTexts(project)).toEqual(['Alpha. More.']);
  });
});

describe('new text with two empty lines between it and the text of a left-out item', () => {
  it('goes to the item above it', async () => {
    const project = await typed(['First.', 'Second.', 'Third.'], {}, inUse);
    await without(project, [1]);
    const now = 'First.\n\nNew.\n\n\nSecond.\n\nThird.';
    const { leftOut, standing } = await again(project, { [FILE]: now });
    expect(leftOut).toEqual([]);
    expect(standing).toEqual([expect.stringContaining('the text of "B"')]);
    expect(await itemTexts(project)).toEqual(['First. New.', 'Second.', 'Third.']);
  });
});

describe('the first line of a file that two items have side by side', () => {
  it('stays in both items where the file has it once', async () => {
    const project = await typed(['Yes.', 'Yes.\n\nBeta.'], {}, inUse);
    const { leftOut } = await again(project, { [FILE]: 'Yes.\n\nBeta.' });
    expect(leftOut).toEqual([expect.stringContaining('"Yes." went from the file, and "A"')]);
    expect(await itemTexts(project)).toEqual(['Yes.', 'Yes. Beta.']);
  });
});
