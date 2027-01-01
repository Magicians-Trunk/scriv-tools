/** The fixes that change one setting, over a project in memory under git. */
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { layouts } from '../../test/compile-project.ts';
import { field, separators } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { FILED, ITEMS } from '../../test/committed-files.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import type { FixChoice } from '../compile/fix-choice.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import { OrderError, SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { Replacement } from '../compile/replacements.ts';
import { ChangedSinceReadError } from '../project/changed-since-read.ts';
import { applyUncompile } from './apply-uncompile.ts';
import { settingChoicesOf } from './change-choices.ts';
import { folderDrift } from './folder-drift.ts';
import { readUncompile } from './read-uncompile.ts';
import { uncompileChanges, uncompileWarnings } from './uncompile-changes.ts';

type Made = Awaited<ReturnType<typeof inMemory>>;

const TRASH: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };

/** Bare sections, with a change of their layout. */
const laidOut =
  (change: (layout: ReturnType<typeof layouts>['textSection']) => void): FixtureOptions['format'] =>
  (format) => {
    bare(format);
    change(layouts(format).textSection);
  };

/** Bare sections, and rows of the project's Replacements tab. */
const replaced = (...rows: Replacement[]): Partial<FixtureOptions> => ({
  format: bare,
  compile: (settings) => void (settings.projectSettings.replacements = rows),
});

/** Bare sections below a metadata block with these rows of the project's. */
const withRows = (...rows: { key: string; value: string }[]): Partial<FixtureOptions> => ({
  format: (format) => {
    bare(format);
    format.mmd!.metadata = [{ isProjectMetadataPlaceholder: true, value: '' }];
  },
  compile: (settings) => void (settings.projectSettings.metadata!.mmd = rows),
});

/** The choices of a setting that wait. */
const settingsOf = (open: readonly FixChoice[]) =>
  open.filter(({ fixes }) => fixes.some(({ kind }) => kind === 'setting'));

/** The words of each fix of a setting that waits. */
async function offered(made: Made) {
  const { open } = await uncompileChanges(await readUncompile(made.given));
  return settingsOf(open).flatMap(({ fixes }) => fixes.map(({ words }) => words));
}

/** The ID of each fix of a setting that waits. */
async function fixIds(made: Made) {
  const { open } = await uncompileChanges(await readUncompile(made.given));
  return settingsOf(open).flatMap(({ fixes }) => fixes.map(({ id }) => id));
}

/** The IDs of the fixes for a title that the layout wrote in capitals, in a project with these items. */
async function idsWith(...more: ItemSpec[]) {
  const made = await inMemory([...FILED, ...more], {
    filed: true,
    topLevel: [TRASH],
    format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })),
  });
  made.edit('# ALPHA', '# Aleph', path.join(made.output, 'a.md'));
  return await fixIds(made);
}

/** Picks the fix of a setting that has these words, and writes the project. */
async function pick(made: Made, words: string) {
  const read = await readUncompile(made.given);
  const { open } = await uncompileChanges(read);
  const fix = settingsOf(open)
    .flatMap(({ fixes }) => fixes)
    .find((each) => each.words.startsWith(words));
  const found = await uncompileChanges(read, pickedFixes(new Set([fix!.id])));
  return { read, found, applied: await applyUncompile(read, found) };
}

/** The order of a project, whose tool fails each time that it runs again. */
const failsAgain = (
  { given: { order } }: Made,
  error: Error = new OrderError('The tool failed.'),
): typeof order => ({
  ...order,
  again: () => ({ ...order, whole: () => Promise.reject(error) }),
});

const CASES: [string, string, ItemSpec[], Partial<FixtureOptions>, [string, string]][] = [
  [
    'a row that finds the new words',
    'Turn off replacement 1 of ',
    ITEMS,
    replaced({ replace: 'cat', with: 'dog' }),
    ['First words', 'First cat'],
  ],
  [
    'a row that finds the words in any case',
    'Turn on Case-Sensitive for replacement 1 of ',
    ITEMS,
    replaced({ replace: 'Cat', with: 'Dog' }),
    ['First words', 'First cat'],
  ],
  [
    'a row that takes the new words out',
    'Turn off replacement 1 of ',
    ITEMS,
    replaced({ replace: 'cat ', with: '' }),
    ['First words', 'First cat words'],
  ],
  [
    'an option that leaves footnotes out',
    'Turn off Remove footnotes on the Options tab.',
    ITEMS,
    { format: bare },
    ['Bee words', 'Bee words[^cf1]\n\n[^cf1]: A note'],
  ],
  [
    'punctuation that the format writes plain',
    'Turn off Convert "Smart" punctuation',
    ITEMS,
    {
      format: (format) => {
        bare(format);
        format.transformations!.removeSmartPunctuation = true;
      },
    },
    ['First words', 'First “words”'],
  ],
  [
    'a title that the layout writes in capitals',
    'Set Title Case to Normal for the layout "Text Section".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })) },
    ['# ALPHA', '# Aleph'],
  ],
  [
    'the first words that the layout writes in capitals',
    'Set Number of opening words to make uppercase to 0 for the layout "Text Section".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.uppercasedFirstWords = 1)) },
    ['FIRST', 'Second'],
  ],
  [
    'a title that went',
    'Turn off Title for the layout "Text Section".',
    [ITEMS[0]!],
    { format: bare },
    ['# Alpha\n\n', ''],
  ],
  [
    "a row of the format's own list",
    'Turn off replacement 1 of ',
    ITEMS,
    {
      format: (format) => {
        bare(format);
        format.replacements = [{ replace: 'cat', with: 'dog' }];
      },
    },
    ['First words', 'First cat'],
  ],
  [
    'a line that the layout writes for an empty one',
    'Clear the Blank line separator of the layout "Text Section".',
    ITEMS,
    { format: laidOut((layout) => void (layout.blankLineSeparator = { text: '~' })) },
    ['First words', 'First words\n~\nMore'],
  ],
  [
    'new text in a layout that puts text in a style',
    'Turn off Override text and notes formatting for the layout "Text Section".',
    [ITEMS[0]!],
    {
      format: laidOut((layout) => {
        layout.formatting = {
          override: true,
          text: {
            document: field('<$Scr_Ps::0>x<!$Scr_Ps::0>'),
            styleIds: ['F-QUOTE'],
          },
        };
      }),
    },
    ['> First words', '> First words\n\n> New'],
  ],
  [
    'a title that the layout leaves out',
    'Turn on Title for the layout "Text Section".',
    [ITEMS[0]!],
    {
      format: laidOut((layout) => {
        layout.include = { text: true };
        layout.titles = { prefix: { text: 'Part ' } };
      }),
    },
    ['# Part', '# Part One'],
  ],
  [
    'a subtitle that went',
    'Turn off Insert subtitles between text elements in the format.',
    [{ ...ITEMS[0]!, synopsis: 'In brief' }],
    {
      format: (format) => {
        bare(format);
        layouts(format).textSection.include = {
          titles: true,
          synopses: true,
          text: true,
        };
        format.formattingOptions!.includeSubtitles = true;
      },
    },
    ['**Synopsis**  \nIn brief\n\n**Text**  \nFirst', 'In brief\n\nFirst'],
  ],
  [
    'new text in a style that the compile leaves out',
    'Turn off Delete text of this style for the style "Code Block".',
    ITEMS,
    {
      format: (format) => {
        bare(format);
        const code = format.styles!.find(({ name }) => name === 'Code Block')!;
        Object.assign(code, { prefix: '```\n', suffix: '\n```', deleteText: true });
      },
    },
    ['First words', 'First words\n\n```\nlet one\n```'],
  ],
];

/** Sections with a separator of the format's between them. */
const separatedBy =
  (text: string): FixtureOptions['format'] =>
  (format) => {
    bare(format);
    const own = { type: 'Custom', text };
    const chosen = { ...separators('Custom'), before: own, between: own };
    format.separatorSettings = { folderSeparators: chosen, textSeparators: chosen };
  };

/** Changes to a text that a setting holds, each with the fix, on a project of one compiled file. */
const TEXT_CASES: typeof CASES = [
  [
    "a layout's title prefix",
    'Change the Title Prefix of the layout "Text Section" from "Part: " to "Chapter: ".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Part: ' } })) },
    ['# Part: ', '# Chapter: '],
  ],
  [
    "a layout's title prefix that goes, with the space after it",
    'Clear the Title Prefix of the layout "Text Section", which is "Part: ".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Part: ' } })) },
    ['# Part: ', '# '],
  ],
  [
    "a layout's title suffix that goes, with the space before it",
    'Clear the Title Suffix of the layout "Text Section", which is " (end)".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { suffix: { text: ' (end)' } })) },
    [' (end)', ''],
  ],
  [
    'the With column of a row that goes, with the space after it',
    'Clear the With column of replacement 1 of the Replacements tab, which is "Part ".',
    [ITEMS[0]!],
    {
      ...replaced({ replace: 'Pt ', with: 'Part ' }),
      format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Pt one: ' } })),
    },
    ['Part one', 'one'],
  ],
  [
    'the words beside a placeholder of a title prefix',
    'Change the Title Prefix of the layout "Text Section" from "Part <$n>: " to "Chapter <$n>: ".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Part <$n>: ' } })) },
    ['# Part 1', '# Chapter 1'],
  ],
  [
    "a layout's title suffix",
    'Change the Title Suffix of the layout "Text Section" from " (end)" to " (stop)".',
    [ITEMS[0]!],
    { format: laidOut((layout) => void (layout.titles = { suffix: { text: ' (end)' } })) },
    ['(end)', '(stop)'],
  ],
  [
    "a layout's prefix, with a line end",
    'Change the Prefix of the layout "Text Section" from "Before↵↵" to "Ahead↵↵".',
    [ITEMS[0]!],
    {
      format: laidOut((layout) => void (layout.prefix = { document: field('Before\\\n\\\n') })),
    },
    ['Before', 'Ahead'],
  ],
  [
    "a layout's suffix",
    'Change the Suffix of the layout "Text Section" from "↵↵After" to "↵↵Behind".',
    [ITEMS[0]!],
    {
      format: laidOut((layout) => void (layout.suffix = { document: field('\\\n\\\nAfter') })),
    },
    ['After', 'Behind'],
  ],
  [
    "a layout's suffix that goes",
    'Clear the Suffix of the layout "Text Section", which is "↵↵After".',
    [ITEMS[0]!],
    {
      format: laidOut((layout) => void (layout.suffix = { document: field('\\\n\\\nAfter') })),
    },
    ['\n\nAfter', ''],
  ],
  [
    "a separator of the format's",
    'Change the Separator between sections of the documents in the format from "↵↵~ ~↵↵" to "↵↵= =↵↵".',
    ITEMS,
    { format: separatedBy('\n\n~ ~\n\n') },
    ['~ ~', '= ='],
  ],
  [
    "a separator of a layout's own",
    'Change the Separator between sections of the layout "Text Section" from "↵↵~ ~↵↵" to "↵↵= =↵↵".',
    ITEMS,
    {
      format: laidOut((layout) => {
        const own = { type: 'Custom', text: '\n\n~ ~\n\n' };
        layout.separators = { ...separators('Custom'), before: own, between: own };
      }),
    },
    ['~ ~', '= ='],
  ],
  [
    'the Document suffix',
    'Change the Document suffix in the format from "↵↵The end" to "↵↵The last".',
    ITEMS,
    {
      format: (format) => {
        bare(format);
        format.pageLayout = { ...format.pageLayout, documentSuffix: '\n\nThe end' };
      },
    },
    ['The end', 'The last'],
  ],
  [
    'the With column of a row that writes in a layout',
    'Change the With column of replacement 1 of the Replacements tab from "Part" to "Chapter".',
    [ITEMS[0]!],
    {
      ...replaced({ replace: 'Pt', with: 'Part' }),
      format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Pt: ' } })),
    },
    ['# Part', '# Chapter'],
  ],
  [
    "the With column of a row of the format's own list",
    'Change the With column of replacement 1 of the format\'s Replacements pane from "Part" to "Chapter".',
    [ITEMS[0]!],
    {
      format: (format) => {
        laidOut((layout) => void (layout.titles = { prefix: { text: 'Pt: ' } }))!(format);
        format.replacements = [{ replace: 'Pt', with: 'Part' }];
      },
    },
    ['# Part', '# Chapter'],
  ],
  [
    "a value of the format's metadata",
    'Change the value of "Css" in the format\'s Metadata pane from "a.css" to "b.css".',
    ITEMS,
    {
      format: (format) => {
        bare(format);
        format.mmd!.metadata = [{ key: 'Css', value: 'a.css' }];
      },
    },
    ['a.css', 'b.css'],
  ],
  [
    'the title that a placeholder reads',
    'Change the Title on the Metadata tab from "Fixture" to "Fiction".',
    ITEMS,
    withRows({ key: 'Series', value: 'The <$projecttitle> books' }),
    ['The Fixture', 'The Fiction'],
  ],
];

describe('a fix of one setting', () => {
  it.each([...CASES, ...TEXT_CASES])(
    'brings back %s',
    async (_, words, items, fixture, [piece, put]) => {
      const made = await inMemory(items, { ...fixture, topLevel: [TRASH] });
      made.edit(piece, put);
      expect(await offered(made)).toContainEqual(expect.stringContaining(words));
      const { found, applied } = await pick(made, words);
      expect(found.report.settings).toEqual([expect.stringContaining(words)]);
      expect(found.lines[0]).toContain(words);
      expect(applied.isWhole).toBe(true);
      expect((await made.texts())['out.md']).toBe(made.text(made.output));
      // The project holds the change now, so a second read before a commit has nothing to do.
      const again = await uncompileChanges(await readUncompile(made.given));
      expect(again).toMatchObject({ open: [], lines: [] });
    },
  );

  it('counts the other files that it changes, names the first, and leaves them', async () => {
    const items = [
      ...FILED,
      { ...FILED[0]!, id: 'C', title: 'Gamma', custom: { targetfile: 'c.md' } },
    ];
    const made = await inMemory(items, {
      filed: true,
      topLevel: [TRASH],
      format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })),
    });
    const file = path.join(made.output, 'a.md');
    made.edit('# ALPHA', '# Aleph', file);
    const before = made.text(path.join(made.output, 'b.md'));
    const others = (name: string) => path.join(made.output, name);
    expect(await offered(made)).toEqual([
      `Set Title Case to Normal for the layout "Text Section". It changes 2 other compiled files, and the first is ${others('b.md')}.`,
    ]);
    const { read, found, applied } = await pick(made, 'Set Title Case');
    expect(await uncompileWarnings(read, found)).toEqual([]);
    expect(applied.isWhole).toBe(true);
    expect((await made.texts())['docs/a.md']).toBe(made.text(file));
    expect(made.text(path.join(made.output, 'b.md'))).toBe(before);
    expect(applied.saved.written).toContainEqual(expect.stringContaining('Fixture-Format'));
  });

  it('names each other file that a new text of a row changes', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      ...replaced({ replace: 'Pt', with: 'Part' }),
      format: laidOut((layout) => void (layout.titles = { prefix: { text: 'Pt: ' } })),
    });
    made.edit('# Part', '# Chapter', path.join(made.output, 'a.md'));
    expect(await offered(made)).toEqual([
      `Change the With column of replacement 1 of the Replacements tab from "Part" to "Chapter". It changes another compiled file: ${path.join(made.output, 'b.md')}.`,
    ]);
  });

  it('has another ID where it changes other files', async () => {
    const third = { ...FILED[0]!, id: 'C', title: 'Gamma', custom: { targetfile: 'c.md' } };
    const [one] = await idsWith();
    const [other] = await idsWith(third);
    expect(one).toBeDefined();
    expect(other).not.toBe(one);
  });

  it('is one choice for all the files that it brings back', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      ...replaced({ replace: 'cat', with: 'dog' }),
      topLevel: [TRASH],
    });
    const files = ['a.md', 'b.md'].map((name) => path.join(made.output, name));
    made.edit('First words', 'First cat', files[0]);
    made.edit('Bee words', 'Bee cat', files[1]);
    const { open } = await uncompileChanges(await readUncompile(made.given));
    const [choice, ...more] = settingsOf(open);
    expect(more).toEqual([]);
    expect(choice).toMatchObject({ files, fixes: [{ kind: 'setting' }] });
    expect(choice!.question).toContain(`${files[0]} and ${files[1]}: `);
    const { found, applied } = await pick(made, 'Turn off replacement 1 of ');
    expect(found.report.settings).toHaveLength(1);
    expect(applied.isWhole).toBe(true);
    for (const file of files) {
      expect((await made.texts())[path.relative(made.folder, file)]).toBe(made.text(file));
    }
  });

  it('takes the IDs of two settings, each for a change of its own', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      ...replaced({ replace: 'cat', with: 'dog' }, { replace: 'hen', with: 'cow' }),
      topLevel: [TRASH],
    });
    made.edit('First words', 'First cat', path.join(made.output, 'a.md'));
    made.edit('Bee words', 'Bee hen', path.join(made.output, 'b.md'));
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read, pickedFixes(new Set(await fixIds(made))));
    expect(found.report.settings).toEqual([
      expect.stringContaining('Turn off replacement 1'),
      expect.stringContaining('Turn off replacement 2'),
    ]);
    expect(found.open).toEqual([]);
    expect((await applyUncompile(read, found)).isWhole).toBe(true);
    expect(Object.values(await made.texts())).toEqual([
      made.text(path.join(made.output, 'a.md')),
      made.text(path.join(made.output, 'b.md')),
    ]);
  });

  it('counts an ID as used where the setting of another one brought its change in', async () => {
    const made = await inMemory(FILED, {
      filed: true,
      ...replaced({ replace: 'Cat', with: 'dog' }),
      topLevel: [TRASH],
    });
    made.edit('First words', 'First cat', path.join(made.output, 'a.md'));
    made.edit('Bee words', 'Bee Cat', path.join(made.output, 'b.md'));
    const words = (await offered(made)).map((each) => each.split(' of ')[0]);
    expect(words).toEqual(['Turn off replacement 1', 'Turn on Case-Sensitive for replacement 1']);
    const read = await readUncompile(made.given);
    const found = await uncompileChanges(read, pickedFixes(new Set(await fixIds(made))));
    expect(found.report.settings).toEqual([expect.stringContaining('Turn off replacement 1')]);
    expect((await applyUncompile(read, found)).isWhole).toBe(true);
    expect((await made.texts())['docs/a.md']).toContain('First cat');
    expect((await made.texts())['docs/b.md']).toContain('Bee Cat');
  });

  it('is tried with the fixes that came by their IDs', async () => {
    const made = await inMemory(
      ['a.md', 'b.md', 'c.md'].map((targetfile, at) => ({
        id: 'ABC'[at]!,
        title: at < 2 ? 'Same' : 'Gamma',
        text: at < 2 ? 'Same words' : 'Other words',
        custom: { targetfile },
      })),
      { filed: true, topLevel: [TRASH], ...replaced({ replace: 'cat', with: 'dog' }) },
    );
    made.edit('Other words', 'Other cat', path.join(made.output, 'c.md'));
    await made.move('docs/a.md', 'docs/x.md');
    await made.move('docs/b.md', 'docs/y.md');
    const read = await readUncompile(made.given);
    const [x, y] = (await uncompileChanges(read)).open;
    // Each moved file is the other one: a trial without both fixes changes more than this file.
    const ids = new Set([x!.fixes[0]!.id, y!.fixes[1]!.id]);
    const byId = await uncompileChanges(read, pickedFixes(ids));
    const asked = pickedFixes(new Set(), async ({ fixes }) => fixes.find(({ id }) => ids.has(id)));
    const byAnswer = await uncompileChanges(read, asked);
    expect(settingsOf(byId.open)).toHaveLength(1);
    expect(settingsOf(byId.open)).toEqual(settingsOf(byAnswer.open));
  });

  it('goes into the save with the format that it changes', async () => {
    const made = await inMemory([ITEMS[0]!], {
      topLevel: [TRASH],
      format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })),
    });
    made.edit('# ALPHA', '# Aleph');
    const own = path.join(made.dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const { applied } = await pick(made, 'Set Title Case');
    expect(applied.saved.written).toContain(own);
    expect(made.text(own)).not.toContain('<TitleCase>');
  });

  it('writes no format where the file changed after the read', async () => {
    const made = await inMemory([ITEMS[0]!], {
      topLevel: [TRASH],
      format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })),
    });
    made.edit('# ALPHA', '# Aleph');
    const own = path.join(made.dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const read = await readUncompile(made.given);
    const [id] = await fixIds(made);
    const found = await uncompileChanges(read, pickedFixes(new Set([id!])));
    made.write(own, `${made.text(own)}\n`);
    const before = made.text(own);
    await expect(applyUncompile(read, found)).rejects.toThrow(ChangedSinceReadError);
    expect(made.text(own)).toBe(before);
  });

  it('is not offered where the setting changes other text of the same file', async () => {
    const made = await inMemory(ITEMS, {
      topLevel: [TRASH],
      format: laidOut((layout) => void (layout.titles = { titleCase: 'Uppercase' })),
    });
    made.edit('# ALPHA', '# Aleph');
    expect(await offered(made)).toEqual([]);
  });

  it('is not offered where the file does not come back with it', async () => {
    const made = await inMemory(
      ITEMS,
      replaced({ replace: 'cat', with: 'dog' }, { replace: 'cat', with: 'cow' }),
    );
    made.edit('First words', 'First cat');
    expect(await offered(made)).toEqual([]);
  });

  it.each<[string, Partial<FixtureOptions>]>([
    ["the project's", replaced({ replace: 'cat', with: 'dog' }, { replace: 'cat', with: 'dog' })],
    [
      "the format's",
      {
        format: (format) => {
          bare(format);
          format.replacements = [
            { replace: 'cat', with: 'dog' },
            { replace: 'cat', with: 'dog' },
          ];
        },
      },
    ],
  ])('is not offered for a row that %s list holds twice', async (_, fixture) => {
    const made = await inMemory(ITEMS, fixture);
    made.edit('First words', 'First cat');
    expect(await offered(made)).toEqual([]);
  });

  it('is not offered where a tool fails in its compile, and the change keeps its reason', async () => {
    const made = await inMemory(ITEMS, replaced({ replace: 'cat', with: 'dog' }));
    made.edit('First words', 'First cat');
    made.given.order = failsAgain(made);
    const found = await uncompileChanges(await readUncompile(made.given));
    expect(settingsOf(found.open)).toEqual([]);
    expect(found.lines).toContainEqual(expect.stringContaining('cannot map back'));
  });

  it('lets a fault of the code out of its trial', async () => {
    const made = await inMemory(ITEMS, replaced({ replace: 'cat', with: 'dog' }));
    made.edit('First words', 'First cat');
    made.given.order = failsAgain(made, new TypeError('A fault.'));
    const read = await readUncompile(made.given);
    await expect(uncompileChanges(read)).rejects.toThrow('A fault.');
  });

  it('stops on the error of a tool that fails once the fix is picked', async () => {
    const made = await inMemory(ITEMS, replaced({ replace: 'cat', with: 'dog' }));
    made.edit('First words', 'First cat');
    const { order } = made.given;
    let isPicked = false;
    made.given.order = {
      ...order,
      again: (asked) => (isPicked ? failsAgain(made).again!(asked) : order),
    };
    const picks = pickedFixes(new Set(), async ({ fixes }) => {
      isPicked = true;
      return fixes[0];
    });
    const read = await readUncompile(made.given);
    await expect(uncompileChanges(read, picks)).rejects.toThrow('The tool failed.');
  });

  it('stops where a person stops the tools of its compile', async () => {
    const made = await inMemory(ITEMS, replaced({ replace: 'cat', with: 'dog' }));
    made.edit('First words', 'First cat');
    made.given.order = { ...failsAgain(made), stop: AbortSignal.abort() };
    const read = await readUncompile(made.given);
    await expect(uncompileChanges(read)).rejects.toThrow('The tool failed.');
  });

  it('is offered beside another change that stays out', async () => {
    const made = await inMemory(ITEMS, {
      ...replaced({ replace: 'cat', with: 'dog' }),
      topLevel: [TRASH],
    });
    made.edit('# Alpha\n\n', '');
    made.edit('Bee words', 'Bee cat');
    const words = 'Turn off replacement 1 of ';
    expect(await offered(made)).toContainEqual(expect.stringContaining(words));
    expect((await pick(made, words)).applied.isWhole).toBe(false);
    expect((await made.texts())['out.md']).toContain('Bee cat');
  });

  it('takes a second setting after the first, and asks nothing twice', async () => {
    const made = await inMemory(
      ITEMS,
      replaced({ replace: 'cat', with: 'dog' }, { replace: 'hen', with: 'cow' }),
    );
    made.edit('First words', 'First cat');
    made.edit('Bee words', 'Bee hen');
    const read = await readUncompile(made.given);
    const asked: string[] = [];
    const picks = pickedFixes(new Set(), async (choice) => {
      asked.push(choice.id);
      return choice.fixes.find(({ words }) => words.startsWith('Turn off'));
    });
    const found = await uncompileChanges(read, picks);
    expect(found.report.settings).toHaveLength(2);
    expect(new Set(asked).size).toBe(asked.length);
    expect((await applyUncompile(read, found)).isWhole).toBe(true);
    expect((await made.texts())['out.md']).toBe(made.text(made.output));
  });

  it('keeps a change of its own that the project has', async () => {
    const made = await inMemory(ITEMS, replaced({ replace: 'cat', with: 'dog' }));
    made.edit('First words', 'First cat');
    const own = path.join(made.dir, 'Files', 'Data', 'B', 'content.rtf');
    made.write(own, made.text(own).replace('Bee words', 'Bee sentences'));
    await pick(made, 'Turn off replacement');
    expect((await made.texts())['out.md']).toContain('Bee sentences');
    expect((await made.texts())['out.md']).toContain('First cat');
  });
});

/** Two items, the second in a file that its title names in the folder `guide`. */
const IN_FOLDER: ItemSpec[] = [
  { ...ITEMS[0]!, custom: { targetfile: 'a.md' } },
  { ...ITEMS[1]!, custom: { targetfile: 'guide' } },
];

describe('a format that other projects share', () => {
  it('is not changed, and its rows get no fix', async () => {
    const made = await inMemory(ITEMS, {
      topLevel: [TRASH],
      format: (format) => {
        bare(format);
        format.replacements = [{ replace: 'cat', with: 'dog' }];
      },
    });
    const own = path.join(made.dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    const shared = path.join(made.folder, 'Shared.scrformat');
    made.write(shared, made.text(own));
    made.edit('First words', 'First cat');
    const given = { ...made.given, asked: { format: shared } };
    const { open } = await uncompileChanges(await readUncompile(given));
    expect(settingsOf(open)).toEqual([]);
  });
});

describe('the TargetFile of a file', () => {
  it.each([
    ['moved', 'guide/start.md', undefined],
    ['has another title', 'guide/beta.md', ['# Beta', '# Better']],
  ] as const)('takes the path of a file in a folder that %s', async (_, name, edit) => {
    const made = await inMemory(IN_FOLDER, { filed: true, format: bare, topLevel: [TRASH] });
    const to = path.join(made.output, name);
    if (edit === undefined) {
      await made.move('docs/guide/beta.md', path.join('docs', name));
    } else {
      made.edit(edit[0], edit[1], to);
    }
    const words = `Set the TargetFile of the file's items to "${name}".`;
    expect(await offered(made)).toEqual([words]);
    expect((await pick(made, words)).applied.isWhole).toBe(true);
    expect((await made.texts())[path.join('docs', name)]).toBe(made.text(to));
    const again = await uncompileChanges(await readUncompile(made.given));
    expect(again).toMatchObject({ open: [], lines: [] });
  });

  it('goes to the one new file where a file went', async () => {
    const made = await inMemory(FILED, { filed: true, format: bare, topLevel: [TRASH] });
    made.remove(path.join(made.output, 'b.md'));
    made.write(
      path.join(made.output, 'c.md'),
      '# Beta\n\nThe hall was quiet and the lamps burned low',
    );
    expect(await offered(made)).toEqual([`Set the TargetFile of the file's items to "c.md".`]);
    const { applied } = await pick(made, 'Set the TargetFile');
    expect(applied.isWhole).toBe(true);
    expect((await made.texts())['docs/c.md']).toBe(made.text(path.join(made.output, 'c.md')));
  });

  it('stays as it is where two new files came', async () => {
    const made = await inMemory(FILED, { filed: true, format: bare, topLevel: [TRASH] });
    made.remove(path.join(made.output, 'b.md'));
    made.write(path.join(made.output, 'c.md'), '# Other\n\nNew words');
    made.write(path.join(made.output, 'd.md'), '# Fourth\n\nMore words');
    expect(await offered(made)).toEqual([]);
  });
});

/** The changes of a look, and how many times it put a project in the order of its compile. */
async function looked(made: Made) {
  const ordered = vi.fn<typeof SCRIVENER_ORDER_READER.ordered>(SCRIVENER_ORDER_READER.ordered);
  const order = { ...SCRIVENER_ORDER_READER, ordered };
  const drift = await folderDrift({ ...made.given, order });
  const changed = drift.state === 'compared' ? drift.changed : [];
  return { changes: changed.flatMap(({ changes }) => changes), runs: ordered.mock.calls.length };
}

/** A project whose rows put `y` in the place of three words, each in a file that has the word. */
async function threeRows() {
  const items = ['A', 'B', 'C', 'D'].map((id) => ({
    id,
    title: `Item ${id}`,
    text: `Words of ${id}`,
    custom: { targetfile: `${id}.md` },
  }));
  const rows = ['xx', 'qq', 'zz'].map((replace) => ({ replace, with: 'y' }));
  const made = await inMemory(items, { filed: true, ...replaced(...rows) });
  for (const [at, word] of ['xx', 'qq', 'zz', 'other'].entries()) {
    made.edit('Words', word, path.join(made.output, `${items[at]!.id}.md`));
  }
  return made;
}

describe('the choices of one change', () => {
  describe('of three rows, each for a change of its own', () => {
    let changes: Awaited<ReturnType<typeof looked>>['changes'];
    let read: Awaited<ReturnType<typeof readUncompile>>;
    let all: ReturnType<typeof settingsOf>;
    beforeAll(async () => {
      const made = await threeRows();
      ({ changes } = await looked(made));
      read = await readUncompile(made.given);
      all = settingsOf((await uncompileChanges(read)).open);
    });

    it('are one for each row, of four changes', () => {
      expect(all).toHaveLength(3);
      expect(changes).toHaveLength(4);
    });

    it.each([0, 1, 2])(
      'are those that the whole uncompile gives of it, for change %i',
      async (at) => {
        expect(await settingChoicesOf(read, changes[at]!.key)).toEqual([all[at]]);
      },
    );

    it('are none for a change that no row asks for, and for one that is gone', async () => {
      expect(await settingChoicesOf(read, changes[3]!.key)).toEqual([]);
      expect(await settingChoicesOf(read, 'gone')).toEqual([]);
    });
  });

  it('are tried by no look', async () => {
    const one = await inMemory(FILED, { filed: true, ...replaced({ replace: 'xx', with: 'y' }) });
    one.edit('First words', 'First xx', path.join(one.output, 'a.md'));
    expect((await looked(await threeRows())).runs).toBe((await looked(one)).runs);
  });
});

/** Files whose sections all start with a title prefix. */
const PREFIXED = [
  ...FILED,
  { ...FILED[0]!, id: 'C', title: 'Gamma', custom: { targetfile: 'c.md' } },
];

/** A title prefix of the sections' layout. */
const prefixed = (text: string) =>
  laidOut((layout) => void (layout.titles = { prefix: { text }, suffix: { text: ' (end)' } }));

describe('a fix that needs a new text', () => {
  it.each<[string, Partial<FixtureOptions>, [string, string], string[]]>([
    ['what a placeholder wrote', { format: prefixed('Part <$n>: ') }, ['Part 1', 'Part 7'], []],
    [
      'what a row wrote in the text of a layout',
      { ...replaced({ replace: 'Pt', with: 'Part' }), format: prefixed('Pt one: ') },
      ['Part one', 'Chapter one'],
      ['Change the With column of replacement 1 of the Replacements tab from "Part" to "Chapter".'],
    ],
    [
      'the text of a row that takes groups of its match',
      {
        ...replaced({ replace: '(P)t', with: '$1art', regex: true }),
        format: prefixed('Pt one: '),
      },
      ['Part one', 'Chapter one'],
      [],
    ],
    [
      'less than the file takes out, which is a space of the layout too',
      { ...replaced({ replace: 'Pt', with: 'Part' }), format: prefixed('Pt one: ') },
      ['Part one', 'one'],
      [],
    ],
    [
      'nothing for a text that goes with words beside it',
      { format: prefixed('Part: ') },
      ['Part: Alpha', ''],
      [],
    ],
    [
      'words that go over the end of a text',
      { format: prefixed('Part') },
      ['PartAlpha', 'ChapterBeta'],
      [],
    ],
  ])('never holds %s', async (_, fixture, [from, to], words) => {
    const made = await inMemory([ITEMS[0]!], { ...fixture, topLevel: [TRASH] });
    made.edit(from, to);
    expect(await offered(made)).toEqual(words);
  });

  it('is not offered where another section of the file has the old text', async () => {
    const made = await inMemory(ITEMS, { format: prefixed('Part: '), topLevel: [TRASH] });
    made.edit('# Part: Alpha', '# Chapter: Alpha');
    expect(await offered(made)).toEqual([]);
  });

  it('is not offered where the text has looks that a new one would lose', async () => {
    const made = await inMemory([ITEMS[0]!], {
      topLevel: [TRASH],
      format: laidOut(
        (layout) => void (layout.prefix = { document: field('Be{\\b fore}\\\n\\\n') }),
      ),
    });
    made.edit('Before', 'Ahead');
    expect(await offered(made)).toEqual([]);
  });

  it('names each other file that changes', async () => {
    const made = await inMemory(PREFIXED, {
      filed: true,
      topLevel: [TRASH],
      format: prefixed('Part: '),
    });
    const [a, b, c] = ['a.md', 'b.md', 'c.md'].map((name) => path.join(made.output, name));
    made.edit('Part: ', 'Chapter: ', a);
    const change =
      'Change the Title Prefix of the layout "Text Section" from "Part: " to "Chapter: ".';
    expect(await offered(made)).toEqual([
      `${change} It changes other compiled files: ${b} and ${c}.`,
    ]);
    made.edit('Part: ', 'Chapter: ', b);
    expect(await offered(made)).toEqual([`${change} It changes another compiled file: ${c}.`]);
  });

  it.each<[string, [string, string], string]>([
    ['the title', ['Beta', 'Bee'], '# Chapter: Bee (end)'],
    ['the text', ['Bee words', 'Other words'], '# Chapter: Beta (end)\n\nOther words'],
  ])('keeps an edit of %s in another file, and names the file', async (_, edit, compiled) => {
    const made = await inMemory(PREFIXED, {
      filed: true,
      topLevel: [TRASH],
      format: prefixed('Part: '),
    });
    const [a, b, c] = ['a.md', 'b.md', 'c.md'].map((name) => path.join(made.output, name));
    made.edit('Part: ', 'Chapter: ', a);
    made.edit(...edit, b);
    const change =
      'Change the Title Prefix of the layout "Text Section" from "Part: " to "Chapter: ".';
    expect(await offered(made)).toEqual([
      `${change} It changes other compiled files: ${b} and ${c}.`,
    ]);
    const { found, applied } = await pick(made, change);
    expect(found.open).toEqual([]);
    expect(applied.isWhole).toBe(true);
    expect((await made.texts())[path.relative(made.folder, b!)]).toContain(compiled);
  });

  it.each<[string, [string, string][], string]>([
    ['a change', [['Beta', 'Bee']], 'The change to the title of "Beta" [B]'],
    [
      'a change beside one that comes in',
      [
        ['Beta', 'Bee'],
        ['Bee words', 'Bee words here'],
      ],
      'The change to the title of "Beta" [B]',
    ],
    [
      'a change beside one that stays out without it too',
      [['Bee words', 'Bee <b>words</b>\n\n## New\n\nMore']],
      'The change to the text of "Beta" [B]',
    ],
    [
      'a new document',
      [['Bee words', 'Bee words\n\n## New\n\nMore']],
      'The change to the text of "Beta" [B]',
    ],
    [
      'each change',
      [
        ['Beta', 'Bee'],
        ['Bee words', 'Bee words\n\n## New\n\nMore'],
      ],
      'The changes to the title of "Beta" [B] and the text of "Beta" [B]',
    ],
  ])('names %s that the fix would keep out of another file', async (_, edits, change) => {
    const made = await inMemory(FILED, { filed: true, topLevel: [TRASH], format: bare });
    const [a, b] = ['a.md', 'b.md'].map((name) => path.join(made.output, name));
    made.edit('# Alpha\n\n', '', a);
    for (const edit of edits) {
      made.edit(...edit, b);
    }
    expect(await offered(made)).toEqual([
      `Turn off Title for the layout "Text Section". It changes 1 other compiled file: ${b}. ${change} in ${b} would stay out.`,
    ]);
    const { applied } = await pick(made, 'Turn off Title');
    expect(applied.isWhole).toBe(false);
    expect((await made.texts())[path.relative(made.folder, b!)]).not.toContain('Bee\n');
  });

  it('names no file that went', async () => {
    const made = await inMemory(PREFIXED, {
      filed: true,
      topLevel: [TRASH],
      format: prefixed('Part: '),
    });
    const [a, b, c] = ['a.md', 'b.md', 'c.md'].map((name) => path.join(made.output, name));
    made.edit('Part: ', 'Chapter: ', a);
    made.remove(b!);
    expect(await offered(made)).toEqual([expect.stringContaining(`another compiled file: ${c}.`)]);
  });

  it('asks of an edit of the same layout in another file, as without the fix', async () => {
    const made = await inMemory(PREFIXED, {
      filed: true,
      topLevel: [TRASH],
      format: prefixed('Part: '),
    });
    const [a, b] = ['a.md', 'b.md'].map((name) => path.join(made.output, name));
    made.edit('Part: ', 'Chapter: ', a);
    made.edit('(end)', '(stop)', b);
    expect(await offered(made)).toHaveLength(2);
    const { found } = await pick(made, 'Change the Title Prefix');
    expect(settingsOf(found.open).flatMap(({ fixes }) => fixes.map(({ words }) => words))).toEqual([
      expect.stringContaining('Change the Title Suffix of the layout "Text Section"'),
    ]);
  });

  it('is not offered where one new text brings only a part of the change back', async () => {
    const made = await inMemory([ITEMS[0]!], { topLevel: [TRASH], format: prefixed('Part: ') });
    made.edit('Part: Alpha (end)', 'Chapter: Alpha (stop)');
    expect(await offered(made)).toEqual([]);
  });

  it('comes in with another new text of the same layout', async () => {
    const around = laidOut((layout) => {
      layout.prefix = { document: field('Before\\\n\\\n') };
      layout.suffix = { document: field('\\\n\\\nAfter') };
    });
    const made = await inMemory([ITEMS[0]!], { topLevel: [TRASH], format: around });
    made.edit('Before', 'Ahead');
    made.edit('After', 'Behind');
    const read = await readUncompile(made.given);
    const ids = await fixIds(made);
    expect(ids).toHaveLength(2);
    const found = await uncompileChanges(read, pickedFixes(new Set(ids)));
    expect(found.open).toEqual([]);
    expect((await applyUncompile(read, found)).isWhole).toBe(true);
    expect((await made.texts())['out.md']).toBe(made.text(made.output));
  });

  it.each<[string, Partial<FixtureOptions>, [string, string], [string, string]]>([
    ['the layout', { format: prefixed('Part: ') }, ['Part: ', 'Chapter: '], ['Part: ', 'Teil: ']],
    ['the separators', { format: separatedBy('\n\n~ ~\n\n') }, ['~ ~', '= ='], ['~ ~', '+ +']],
    [
      'the metadata',
      {
        format: (format) => {
          bare(format);
          format.mmd!.metadata = [{ key: 'Css', value: 'a.css' }];
        },
      },
      ['a.css', 'b.css'],
      ['a.css', 'c.css'],
    ],
    [
      'the Document suffix',
      {
        format: (format) => {
          bare(format);
          format.pageLayout = { ...format.pageLayout, documentSuffix: '\n\nThe end' };
        },
      },
      ['The end', 'The last'],
      ['The end', 'All of it'],
    ],
  ])(
    'is not offered where %s of the project has another text now',
    async (_, fixture, [from, to], [held, own]) => {
      const made = await inMemory(ITEMS.slice(0, 2), { ...fixture, topLevel: [TRASH] });
      const file = path.join(made.dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
      made.write(file, made.text(file).replaceAll(held, own));
      made.write(made.output, made.text(made.output).replaceAll(from, to));
      expect(await offered(made)).toEqual([]);
    },
  );

  it('is not offered where the Metadata tab has another title now', async () => {
    const made = await inMemory(ITEMS, {
      ...withRows({ key: 'Series', value: 'The <$projecttitle> books' }),
      topLevel: [TRASH],
    });
    const file = path.join(made.dir, 'Settings', 'compile.xml');
    made.write(file, made.text(file).replaceAll('Fixture<', 'Other<'));
    made.edit('The Fixture', 'The Fiction');
    expect(await offered(made)).toEqual([]);
  });
});
