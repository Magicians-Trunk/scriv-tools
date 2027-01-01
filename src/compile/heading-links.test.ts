import { describe, expect, it, vi } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import {
  compile,
  layouts,
  LINKS,
  linkTo,
  mmd,
  titled,
  updated,
  withTargetFile,
} from '../../test/compile-project.ts';
import { field, fixtureProject } from '../../test/fixture.ts';
import { leadsTo } from '../../test/link-check.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle, pictureAt } from '../../test/setting-trial.ts';
import { readModel } from '../project/model.ts';
import type { CompileWarning } from './compile-contents.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';
import { compileFiles } from './compile-files.ts';
import { compileModel } from './compile.ts';
import type { CompileXml } from './compile-xml.ts';
import { settingLabel } from './register/setting-stop.ts';
import type { Replacement } from './replacements.ts';
import type { LayoutTitles } from './scrformat-layouts.ts';
import type { Scrformat } from './scrformat.ts';

/** Two documents: one links to the title of the other, by other words and by its title. */
const PAIR: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: `see ${linkTo('B', 'here')} and ${linkTo('B', 'Bee')}` },
  { id: 'B', type: 'Folder', title: 'Bee' },
];

/** What a trial changes: the titles of the folders' layout, the format, and the syntax. */
interface Given {
  titles?: LayoutTitles;
  also?: (format: Scrformat) => void;
  pandoc?: boolean;
  closing?: boolean;
}

/** A format whose folders have these titles, with no text of its layouts around the items. */
const given =
  ({ titles = {}, also, pandoc = false, closing = true }: Given) =>
  (format: Scrformat): void => {
    titled(closing)(format);
    const { heading, textSection } = layouts(format);
    delete heading.prefix;
    delete heading.suffix;
    delete textSection.prefix;
    delete textSection.suffix;
    heading.titles = titles;
    mmd(format).usePandocSyntax = pandoc;
    mmd(format).metadata = [];
    also?.(format);
  };

const run = (change: Given, items = PAIR) =>
  compile({ items, compile: LINKS, format: given(change) });

/** A compile of the items, and what it warns of. */
async function toldOf(
  change: Given,
  items: ItemSpec[],
  settings: (settings: CompileXml) => void = LINKS,
) {
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const project = await fixtureProject({ items, compile: settings, format: given(change) });
  const text = await compileModel(await readModel(project), { onWarning });
  return { text, warnings: onWarning.mock.calls.flat().map(({ message }) => message) };
}

/** Compile settings that write each document link as plain text. */
const plainLinks = () => undefined;

/** A compile of the items to many files, each file's text by its name, and what it warns of. */
async function filesOf(change: Given, items: ItemSpec[]) {
  const onWarning = vi.fn<(warning: CompileWarning) => void>();
  const project = await fixtureProject({
    items,
    compile: LINKS,
    format: given(change),
    scrivx: withTargetFile,
  });
  const { files } = await compileFiles(await readModel(project), 'targetfile', { onWarning });
  return {
    files: Object.fromEntries(files.map(({ name, text }) => [name, text])),
    warnings: onWarning.mock.calls.flat().map(({ message }) => message),
  };
}

const OUTSIDE = { hashesInside: true } as const;
const STOP = settingLabel('title-links/link-to-section');

/** A character style with text around it, on a part of the folders' titles. */
const wrapped =
  (part: 'title' | 'titlePrefix', prefix: string, suffix: string) =>
  (format: Scrformat): void => {
    format.styles!.push({ name: 'Wrap', id: 'F-WRAP', type: 'Char', prefix, suffix });
    layouts(format).heading.formatting = {
      override: true,
      [part]: { styleIds: ['F-WRAP'], document: field(inStyle('x')) },
    };
  };

/** The file `a.md` of a compile to many files, with a title prefix above each folder's heading. */
async function fileA(items: ItemSpec[]): Promise<string> {
  const project = await fixtureProject({
    items,
    format: given({ titles: { prefix: { text: 'Above\n', ...OUTSIDE } } }),
    compile: LINKS,
    scrivx: withTargetFile,
  });
  const { files } = await compileFiles(await readModel(project), 'targetfile');
  return files.find(({ name }) => name === 'a.md')!.text;
}

/** Folders whose layout writes the text and no title. */
const textAlone = (format: Scrformat) => void (layouts(format).heading.include = { text: true });

/** A title prefix in capitals, and a suffix in small letters. */
const cased = (prefix: string, suffix = ''): LayoutTitles => ({
  prefix: { text: prefix, case: 'Uppercase' },
  ...(suffix === '' ? {} : { suffix: { text: suffix, case: 'Lowercase' } }),
});

/** Title links that read as the title prefix alone. */
const only = (format: Scrformat) =>
  void (format.titleLinks = {
    updateLinksWithPrefixAndSuffix: { update: true, prefixOnly: true },
  });

describe('a link to a heading with its prefix or suffix outside its hashes', () => {
  it.each([
    [
      'a prefix that ends its line',
      { prefix: { text: 'Above\n', ...OUTSIDE } },
      { file: 'see [here][Bee] and [Bee][]\n\nAbove\n# Bee #', heading: 'Bee' },
    ],
    [
      'a prefix that is a heading itself',
      { prefix: { text: '# Above\n', ...OUTSIDE } },
      { file: 'see [here][Bee] and [Bee][]\n\n# Above\n# Bee #', heading: 'Bee' },
    ],
    [
      'a suffix on its own line',
      { suffix: { text: '\nBelow', ...OUTSIDE } },
      { file: 'see [here][Bee] and [Bee][]\n\n# Bee #\nBelow', heading: 'Bee' },
    ],
    [
      'a suffix on the line of the heading',
      { suffix: { text: ' (end)', ...OUTSIDE } },
      {
        file: 'see [here][Bee # (end)] and [Bee][Bee # (end)]\n\n# Bee # (end)',
        heading: 'Bee # (end)',
      },
    ],
  ])('leads to the heading, with %s', async (_what, titles, { file, heading }) => {
    const written = await run({ titles });
    expect(written).toBe(`# Alpha #\n\n${file}`);
    expect([leadsTo(written, 'here')?.text, leadsTo(written, 'Bee')?.text]).toEqual([
      heading,
      heading,
    ]);
    const anchored = await run({ titles, pandoc: true });
    expect([leadsTo(anchored, 'here')?.text, leadsTo(anchored, 'Bee')?.text]).toEqual([
      heading,
      heading,
    ]);
  });

  it('names the whole line of a heading that no hashes close', async () => {
    const written = await run({
      titles: { suffix: { text: ' (end)', ...OUTSIDE } },
      closing: false,
    });
    expect(written).toContain('see [here][Bee (end)] and [Bee][Bee (end)]');
    expect(leadsTo(written, 'here')?.text).toBe('Bee (end)');
  });

  it('takes the prefix and suffix into a title that it updates', async () => {
    const titles = {
      prefix: { text: 'Above\n', ...OUTSIDE },
      suffix: { text: '\nBelow', ...OUTSIDE },
    };
    const written = await run({ titles, also: updated(() => undefined) });
    expect(written).toContain('see [here][Bee] and [Above Bee Below][Bee]');
    expect(leadsTo(written, 'Above Bee Below')?.text).toBe('Bee');
  });

  it.each([false, true])(
    'is plain text with a prefix on the line of the hashes, with Pandoc %s',
    async (pandoc) => {
      const titles = { prefix: { text: 'Above ', ...OUTSIDE } };
      expect(await run({ titles, pandoc })).toContain('see here and Bee\n');
      expect(await run({ titles, pandoc, also: updated(() => undefined) })).toContain(
        'see here and Above Bee\n',
      );
    },
  );

  it('stops where a code fence before the heading takes it in', async () => {
    const items = [{ id: 'F', title: 'Fence', text: '```\\\ncode' }, ...PAIR];
    await expect(
      run({ titles: { prefix: { text: 'Above\n', ...OUTSIDE } } }, items),
    ).rejects.toThrow(
      `Unsupported: ${STOP}: a document link to "Bee" in section layout "Heading", whose heading Markdown does not read as one. Put the title on a line of its own that starts with its hashes`,
    );
  });
});

/** The warning of a style whose text a link takes. */
const told = (compiled: string) =>
  `${settingLabel('title-links/update')}: The compile writes the text of the style on the title prefix or suffix in the link "${compiled}" in "Alpha", to "Bee". No sample shows that link. To take that text out, take the style off the prefix and suffix.`;

describe('a link to a heading in a style that writes text', () => {
  it('names the heading as the style writes it', async () => {
    const also = wrapped('title', '{++', '++}');
    const written = await run({ also });
    expect(written).toBe(
      '# Alpha #\n\nsee [here][{++Bee++}] and [Bee][{++Bee++}]\n\n# {++Bee++} #',
    );
    expect(leadsTo(written, 'here')?.text).toBe('{++Bee++}');
    expect(leadsTo(await run({ also, pandoc: true }), 'here')?.text).toBe('{++Bee++}');
  });

  it('stops where the style writes a bracket, which ends the name in the link', async () => {
    await expect(run({ also: wrapped('title', '[', ']') })).rejects.toThrow(
      `${STOP}: a document link to "Bee" in section layout "Heading", whose heading holds a square bracket`,
    );
  });

  /** The title to update has a prefix that a style writes in. */
  const styledPrefix: Given = {
    titles: { prefix: { text: 'Nr ' } },
    also: updated(wrapped('titlePrefix', '{++', '++}')),
  };
  it('writes the text of the style into a title to update, where links are plain text, and warns', async () => {
    const { text, warnings } = await toldOf(styledPrefix, PAIR, plainLinks);
    expect(text).toBe('# Alpha #\n\nsee here and {++Nr++} Bee\n\n# {++Nr++} Bee #');
    expect(warnings).toEqual([told('{++Nr++} Bee')]);
  });

  it('writes it into a link to another file too, and warns', async () => {
    const { files, warnings } = await filesOf(styledPrefix, [
      { ...PAIR[0]!, custom: { targetfile: 'a.md' } },
      { ...PAIR[1]!, custom: { targetfile: 'b.md' } },
    ]);
    expect(files['a.md']).toBe('# Alpha #\n\nsee [here](b.md) and [{++Nr++} Bee](b.md)');
    expect(warnings).toEqual([told('{++Nr++} Bee')]);
  });

  // Scrivener 3.5.2 writes such a link so, in Links to Bare Items of the sitting's first compile.
  it.each(['titlePrefix', 'titleSuffix'] as const)(
    'leaves the text of a paragraph style on the %s out of the title, and does not warn',
    async (part) => {
      const paragraph = (format: Scrformat): void => {
        format.styles!.push({ name: 'Around', id: 'F-AROUND', type: 'Para', prefix: '[P]' });
        layouts(format).heading.formatting = {
          override: true,
          [part]: { styleIds: ['F-AROUND'], document: field(inParagraphStyle('x')) },
        };
      };
      const around: Given = {
        titles: { prefix: { text: 'Nr ' }, suffix: { text: ' end' } },
        also: updated(paragraph),
      };
      const { text, warnings } = await toldOf(around, PAIR, plainLinks);
      expect(text).toContain('see here and Nr Bee end\n');
      expect(warnings).toEqual([]);
      const inFiles = await filesOf(around, [
        { ...PAIR[0]!, custom: { targetfile: 'a.md' } },
        { ...PAIR[1]!, custom: { targetfile: 'b.md' } },
      ]);
      expect(inFiles.files['a.md']).toContain('and [Nr Bee end](b.md)');
      expect(inFiles.warnings).toEqual([]);
    },
  );

  it('stops on it in a link to the same file, and not on a link of other words', async () => {
    await expect(run(styledPrefix)).rejects.toThrow(
      `${settingLabel('title-links/update')}: a document link to a title of section layout "Heading", whose prefix or suffix has a style that writes text`,
    );
    const words = [{ ...PAIR[0]!, text: `see ${linkTo('B', 'here')}` }, PAIR[1]!];
    expect(await run(styledPrefix, words)).toContain('see [here][{++Nr++} Bee]');
  });
});

describe('a link to a heading of a name that repeats', () => {
  const titles = { prefix: { text: 'Above\n', ...OUTSIDE } };
  const twice: ItemSpec[] = [...PAIR, { id: 'C', type: 'Folder', title: 'Bee' }];

  it('labels no heading that no link goes to', async () => {
    const written = await run({ titles }, twice);
    expect(written).not.toContain('[ref');
    expect(leadsTo(written, 'here')?.text).toBe('Bee');
  });

  it('labels the later heading, after all that its line holds', async () => {
    const second: ItemSpec[] = [
      ...twice,
      { id: 'D', title: 'Delta', text: `then ${linkTo('C', 'there')}` },
    ];
    const written = await run({ titles }, second);
    expect(written).toContain('Above\n# Bee [ref1] #\n\n# Delta #\n\nthen [there][ref1]');
    expect(leadsTo(written, 'there')?.text).toBe('Bee [ref1]');
    const suffixed = await run({ titles: { suffix: { text: ' (end)', ...OUTSIDE } } }, second);
    expect(suffixed).toContain('# Bee # (end) [ref1]');
    expect(leadsTo(suffixed, 'there')?.text).toBe('Bee # (end) [ref1]');
  });

  it('takes a number that no other label has, and labels no heading that only a file elsewhere links to', async () => {
    const items: ItemSpec[] = [
      { id: 'E', title: 'Echo', text: 'e', custom: { targetfile: 'b.md' } },
      { id: 'E2', title: 'Echo', text: 'e', custom: { targetfile: 'b.md' } },
      { id: 'E3', title: 'Echo', text: 'e', custom: { targetfile: 'a.md' } },
      ...twice.map((item) => ({ ...item, custom: { targetfile: 'a.md' } })),
      { id: 'D', title: 'D', text: linkTo('C', 'there'), custom: { targetfile: 'a.md' } },
      { id: 'F', title: 'F', text: linkTo('C', 'far'), custom: { targetfile: 'b.md' } },
    ];
    const written = await fileA(items);
    expect(written).toContain('# Echo [ref2] #');
    expect(written).toContain('Above\n# Bee [ref1] #');
    expect(leadsTo(written, 'there')?.text).toBe('Bee [ref1]');
    expect(await fileA(items.filter(({ id }) => id !== 'D'))).toContain('Above\n# Bee #\n\n');
    expect(await fileA(items.filter(({ id }) => id !== 'D'))).not.toContain('# Bee [');
  });

  it('takes a number that is the name of no image', async () => {
    const picture = pictureAt(8).replace('shot', 'ref1');
    const items: ItemSpec[] = [
      ...twice,
      { id: 'D', title: 'Delta', text: `${picture} then ${linkTo('C', 'there')}` },
    ];
    const written = await run({ titles }, items);
    expect(written).toContain('[ref1]: ref1.png');
    expect(written).toContain('# Bee [ref2] #');
    expect(leadsTo(written, 'there')?.text).toBe('Bee [ref2]');
  });

  it('writes each label at its own heading, where a later one has the first number', async () => {
    const items: ItemSpec[] = [
      ...twice,
      { id: 'E', title: 'Echo', text: 'e' },
      { id: 'E2', title: 'Echo', text: 'e' },
      { id: 'D', title: 'Delta', text: `then ${linkTo('C', 'there')}` },
    ];
    const written = await run({ titles }, items);
    expect(written).toContain(
      '# Bee [ref2] #\n\n# Echo #\n\ne\n\n# Echo [ref1] #\n\ne\n\n# Delta #\n\nthen [there][ref2]',
    );
  });

  it("goes to a heading that a run-in title's prefix starts with", async () => {
    const prefix = { text: '# Above\n', ...OUTSIDE };
    const written = await run({ titles: { prefix, runInHead: true }, pandoc: true });
    expect(leadsTo(written, 'here')?.text).toBe('Above');
  });

  it('counts no title that Markdown reads as text', async () => {
    const items: ItemSpec[] = [
      { id: 'B', type: 'Folder', title: 'Bee' },
      { id: 'C', title: 'Bee', text: `see ${linkTo('C', 'there')}` },
    ];
    const prefix = { text: 'Above ', ...OUTSIDE };
    expect(await run({ titles: { prefix } }, items)).toBe(
      'Above # Bee #\n\n# Bee #\n\nsee [there][Bee]',
    );
  });

  it('labels a plain heading after one with its prefix outside its hashes', async () => {
    const items: ItemSpec[] = [
      { id: 'B', type: 'Folder', title: 'Bee' },
      { id: 'C', title: 'Bee', text: 'own' },
      { id: 'D', title: 'Delta', text: `see ${linkTo('C', 'there')}` },
    ];
    const written = await run({ titles }, items);
    expect(written).toContain('Above\n# Bee #\n\n# Bee [ref1] #\n\nown');
    expect(leadsTo(written, 'there')?.text).toBe('Bee [ref1]');
  });
});

/** What the compile warns of a link that leads to no heading. */
const strayTo = (title: string, why: string, words = 'here', from = 'Alpha') =>
  `${STOP}: The link "${words}" in "${from}", to "${title}", leads to no heading of its own. ${why}`;
const NO_LETTER =
  "The heading's first line has no letter or number, which a link needs. Put one in the title, and take any line break off the start of the title prefix.";
const NOT_READ =
  'Markdown does not read the line of the title as a heading. Close the code fence or the HTML before it.';

/** A format whose texts have titles with nothing around them. */
const plainTitles = (format: Scrformat) => void (layouts(format).textSection.titles = {});

describe('a link to a heading with no name', () => {
  it.each(['***', '???'])('writes the link to %s as it is, and warns', async (title) => {
    const items = [
      { ...PAIR[0]!, text: `see ${linkTo('B', 'here')}` },
      { ...PAIR[1]!, title },
    ];
    expect(await toldOf({}, items)).toEqual({
      text: `# Alpha #\n\nsee [here][${title}]\n\n# ${title} #`,
      warnings: [strayTo(title, NO_LETTER)],
    });
    expect(await toldOf({ pandoc: true }, items)).toEqual({
      text: `# Alpha #\n\nsee [here](#)\n\n# ${title} #`,
      warnings: [strayTo(title, NO_LETTER)],
    });
    const { files, warnings } = await filesOf({ pandoc: true }, [
      { ...items[0]!, custom: { targetfile: 'a.md' } },
      { ...items[1]!, custom: { targetfile: 'b.md' } },
    ]);
    // The heading opens its file, so the file alone leads there.
    expect(files['a.md']).toContain('see [here](b.md)');
    expect(warnings).toEqual([]);
  });

  it.each([
    ['goes to the file alone', 'prefix', { prefix: { text: 'Above\n', ...OUTSIDE } }, 'b.md'],
    ['keeps the empty anchor', 'suffix', { suffix: { text: '\nBelow', ...OUTSIDE } }, 'b.md#'],
  ])('%s, with a %s outside the hashes, below another item', async (_goes, _part, titles, to) => {
    const { files, warnings } = await filesOf({ pandoc: true, titles }, [
      { ...PAIR[0]!, text: linkTo('B', 'here'), custom: { targetfile: 'a.md' } },
      { id: 'C', type: 'Folder', title: 'Cee', custom: { targetfile: 'b.md' } },
      { ...PAIR[1]!, title: '***', custom: { targetfile: 'b.md' } },
    ]);
    expect(files['a.md']).toContain(`[here](${to})`);
    expect(warnings).toEqual([strayTo('***', NO_LETTER)]);
  });

  it('is no warning of a document that no file holds', async () => {
    const { files, warnings } = await filesOf({ pandoc: true }, [
      { ...PAIR[0]!, custom: { targetfile: 'a.md' } },
      { ...PAIR[1]!, title: '***', text: `see ${linkTo('B', 'here')}` },
    ]);
    expect(Object.keys(files)).toEqual(['a.md']);
    expect(warnings).not.toContain(strayTo('***', NO_LETTER, 'here', '***'));
  });

  it('goes to an emoji by its name, which has no anchor', async () => {
    const items = [
      { ...PAIR[0]!, text: linkTo('B', 'here') },
      { ...PAIR[1]!, title: '🎉' },
    ];
    const named = await toldOf({}, items);
    expect(leadsTo(named.text, 'here')).toEqual({ line: 5, text: '🎉' });
    expect(named.warnings).toEqual([]);
    expect((await toldOf({ pandoc: true }, items)).warnings).toEqual([strayTo('🎉', NO_LETTER)]);
  });

  it.each([
    ['prefix outside the hashes alone', { prefix: { text: 'Above\n', ...OUTSIDE } }],
    ['line break alone', { prefix: { text: '\n' } }],
  ])('writes it as it is, with a %s, and warns', async (_what, titles) => {
    const { text, warnings } = await toldOf({ titles, also: textAlone }, PAIR);
    expect(text).toContain('see [here][] and [Bee][]');
    expect(warnings).toEqual([strayTo('Bee', NO_LETTER), strayTo('Bee', NO_LETTER, 'Bee')]);
  });

  it('goes to its label, where a heading with no text before it gives it one', async () => {
    const items: ItemSpec[] = [
      { id: 'E', type: 'Folder', title: 'E' },
      { id: 'B', type: 'Folder', title: 'B' },
      { id: 'A', title: 'A', text: `see ${linkTo('B', 'here')}` },
    ];
    const titles = { suffix: { text: '\nBelow' } };
    const { text, warnings } = await toldOf({ titles, also: textAlone }, items);
    expect(text).toContain('see [here][ref1]');
    expect(warnings).toEqual([]);
  });

  it('stops where the layout writes no title, and its prefix comes to nothing', async () => {
    const titles = { prefix: { text: '<$custom:Nothing>' } };
    await expect(run({ titles, also: textAlone })).rejects.toThrow(
      `Unsupported: ${STOP}: a document link to "Bee" in section layout "Heading", whose heading has no text that a link can name. Turn on Title in the section layout, and give the item a title`,
    );
  });

  it('warns too where the text of a document with no title starts with a heading of signs', async () => {
    const items: ItemSpec[] = [
      { ...PAIR[0]!, text: linkTo('B', 'here') },
      { id: 'B', title: '', text: '# ***' },
    ];
    const anchored = await toldOf({ pandoc: true, also: plainTitles }, items);
    expect(anchored.text).toContain('[here](#)');
    expect(anchored.warnings).toEqual([strayTo('# ***', NO_LETTER)]);
    const named = await toldOf({ also: plainTitles }, items);
    expect(named.text).toContain('[here][***]');
    expect(named.warnings).toEqual([strayTo('# ***', NO_LETTER)]);
  });
});

/** The link and its folder, after a document with this text. */
const fenced = (text: string): ItemSpec[] => [
  { id: 'F', title: 'Fence', text },
  { ...PAIR[0]!, text: linkTo('B', 'here') },
  PAIR[1]!,
];

describe('a link to a title that Markdown reads as text', () => {
  it.each(['```\\\ncode', '<!-- open'])(
    'is written as before, and warns, after %s',
    async (open) => {
      const { text, warnings } = await toldOf({}, fenced(open));
      expect(text).toContain('[here][Bee]');
      expect(warnings).toEqual([strayTo('Bee', NOT_READ)]);
    },
  );

  it('goes to its file alone from another file, and warns', async () => {
    const items = fenced('```\\\ncode').map((item) => ({
      ...item,
      custom: { targetfile: item.id === 'A' ? 'a.md' : 'b.md' },
    }));
    const { files, warnings } = await filesOf({ pandoc: true }, items);
    expect(files['a.md']).toContain('[here](b.md)');
    expect(warnings).toEqual([strayTo('Bee', NOT_READ)]);
  });
});

/** A folder with this title. */
const bee = (id: string, title = 'Bee'): ItemSpec => ({ id, type: 'Folder', title });

/** A document with this text before the folder. */
const typed = (text: string): ItemSpec => ({ id: 'T', title: 'Tee', text });

/** A link to the folder in the suffix after its subdocuments. */
function linkedAfter(format: Scrformat): void {
  const document = field(`${linkTo('B', 'here')}${PARA}`);
  layouts(format).heading.suffix = { afterSubdocs: true, document };
}

describe('a link to a heading, where another heading has its name', () => {
  const from: ItemSpec = { id: 'Z', title: 'Zed', text: `go ${linkTo('B', 'here')}` };
  const above = { prefix: { text: 'Above\n', ...OUTSIDE } };

  it.each([
    ['typed in a text before it', [typed('x\\\n\\\n# Bee'), bee('B')], undefined],
    ['underlined in a text before it', [typed('Bee\\\n==='), bee('B')], undefined],
    ['in a list before it', [typed('* a\\\n\\\n  # Bee'), bee('B')], undefined],
    ['in other capitals', [bee('B1', 'bee'), bee('B')], undefined],
    ['with other punctuation', [bee('B1', 'Bee!'), bee('B')], undefined],
    ['that its own prefix writes', [bee('B')], { prefix: { text: '# Bee\n', ...OUTSIDE } }],
  ])('goes to its own, with one %s', async (_what, before, titles) => {
    for (const each of titles === undefined ? [{}, above] : [titles]) {
      const { text, warnings } = await toldOf({ titles: each }, [...before, from]);
      const own = text.split('\n').findIndex((line) => line === '# Bee [ref1] #') + 1;
      expect(leadsTo(text, 'here')).toEqual({ line: own, text: 'Bee [ref1]' });
      expect(warnings).toEqual([]);
    }
  });

  it('keeps the name of the first of the two, as Scrivener does', async () => {
    const { text } = await toldOf({}, [bee('B'), typed('# Bee'), from]);
    expect(text).not.toContain('[ref');
    expect(leadsTo(text, 'here')).toEqual({ line: 1, text: 'Bee' });
  });

  it('takes no label that is the name of a heading', async () => {
    for (const titles of [{}, above]) {
      const { text } = await toldOf({ titles }, [bee('R', 'ref1'), bee('B1'), bee('B'), from]);
      const own = text.split('\n').findIndex((line) => line === '# Bee [ref2] #') + 1;
      expect(leadsTo(text, 'here')).toEqual({ line: own, text: 'Bee [ref2]' });
    }
  });

  it('takes no label that a text defines a link for', async () => {
    for (const titles of [{}, above]) {
      const items = [typed('[ref1]: x'), bee('B1'), bee('B'), from];
      const { text, warnings } = await toldOf({ titles }, items);
      const own = text.split('\n').findIndex((line) => line === '# Bee [ref2] #') + 1;
      expect(leadsTo(text, 'here')).toEqual({ line: own, text: 'Bee [ref2]' });
      expect(warnings).toEqual([]);
    }
  });

  it('gives a label to a heading whose name a text defines a link for', async () => {
    const { text } = await toldOf({}, [bee('B'), typed('* a\\\n\\\n  [bee]: x'), from]);
    expect(leadsTo(text, 'here')).toEqual({ line: 1, text: 'Bee [ref1]' });
  });

  it('warns where the heading holds a document link', async () => {
    const items = [{ id: 'B', title: '', text: `# Bee ${linkTo('Z', 'on')}` }, from];
    const { text, warnings } = await toldOf({}, items);
    expect(leadsTo(text, 'here')).toBeUndefined();
    expect(warnings).toEqual([
      strayTo(
        '# Bee on',
        'The heading holds a document link, which MultiMarkdown takes into its name. Take the document link out of the heading.',
        'here',
        'Zed',
      ),
    ]);
  });

  it('names the document whose suffix after the subdocuments holds the link', async () => {
    const { warnings } = await toldOf({ also: linkedAfter }, [
      { ...bee('B', 'Bee [x]'), children: [typed('x')] },
    ]);
    expect(warnings).toEqual([
      expect.stringContaining('The link "here" in "Bee [x]", to "Bee [x]", leads to no heading'),
    ]);
  });

  it('warns once of a link that a text holds twice', async () => {
    const twice = { ...from, text: `${from.text} ${linkTo('B', 'here')}` };
    const { warnings } = await toldOf({}, [bee('B', 'Bee [x]'), twice]);
    expect(warnings).toHaveLength(1);
  });

  it('counts a heading in no code fence, and one alone by the label that it has', async () => {
    const { text } = await toldOf({}, [
      typed('```\\\n# Bee\\\n```\\\n\\\n# Bee [x]'),
      bee('B'),
      from,
    ]);
    expect(text).not.toContain('[ref');
    expect(leadsTo(text, 'here')?.text).toBe('Bee');
  });

  it('warns where a title ends in brackets, which MultiMarkdown takes as its label', async () => {
    const { text, warnings } = await toldOf({}, [bee('B', 'Bee [x]'), from]);
    expect(text).toContain('[here][Bee [x]]');
    expect(leadsTo(text, 'here')).toBeUndefined();
    expect(warnings).toEqual([
      strayTo(
        'Bee [x]',
        'MultiMarkdown reads another name in the heading. Take the brackets off the end of the title.',
        'here',
        'Zed',
      ),
    ]);
  });

  it('has a label where the text of a document with no title starts with that name', async () => {
    const items = [bee('B1'), { id: 'B', title: '', text: '# Bee' }, from];
    const { text, warnings } = await toldOf({}, items);
    expect(text).toContain('# Bee [ref1]');
    expect(text).toContain('[here][ref1]');
    expect(warnings).toEqual([]);
  });
});

describe('a title to update in a link, in the case of its layout', () => {
  const also = updated(() => undefined);

  it('has the values of the placeholders as they are, in the order of the text', async () => {
    const written = await run({
      titles: cased('Nr <$w>, <$title> <$w>: ', ' by <$author>'),
      also,
    });
    expect(written).toContain('# NR ONE, BEE TWO: Bee by ada #');
    expect(written).toContain('and [Nr one, Bee two: Bee by Ada][NR ONE, BEE TWO: Bee by ada]');
  });

  it('keeps an escaped placeholder, and one that the compile leaves as written', async () => {
    const written = await run({
      titles: cased(String.raw`N\<$n> <$nope> <$nope:<$title>> `),
      also,
    });
    expect(written).toContain('and [N<$n> <$nope> <$nope:BEE> Bee][');
  });

  /** The first two lines of a compile whose project has these replacements. */
  const replaced = async (titles: LayoutTitles, ...replacements: Replacement[]) =>
    await compile({
      items: PAIR,
      format: given({ titles, also }),
      compile: (settings) => {
        LINKS(settings);
        settings.projectSettings.replacements = replacements;
      },
    });

  it.each([
    ['ch <$n>: ', { replace: 'ch', with: 'part' }, '[part 1: Bee][PART 1: Bee]'],
    ['ch: ', { replace: 'ch', with: 'part' }, '[part: Bee][PART: Bee]'],
    ['CH: ', { replace: 'ch', with: 'part' }, '[PART: Bee][]'],
    ['ch: ', { replace: 'ch', with: 'part', caseSensitive: true }, '[ch: Bee][CH: Bee]'],
    ['ch <$w>: ', { replace: 'one', with: 'uno' }, '[ch one: Bee][CH ONE: Bee]'],
    ['nr <$n> ', { replace: '<$n>', with: 'x' }, '[nr x Bee][NR x Bee]'],
    ['ch: ', { replace: '(C)H', with: '$1x', regex: true }, '[cx: Bee][Cx: Bee]'],
    ['straße: ', { replace: 'zz', with: '' }, '[straße: Bee][STRASSE: Bee]'],
    ['straße: ', { replace: 'str', with: 'x' }, '[xaße: Bee][XASSE: Bee]'],
  ])('has the prefix %s after the replacement %o', async (prefix, replacement, link) => {
    expect(await replaced(cased(prefix), replacement)).toContain(`and ${link}`);
  });

  it('has a prefix whose small letters go by their place in the word', async () => {
    const titles: LayoutTitles = { prefix: { text: 'ΟΔΟΣ: ', case: 'Lowercase' } };
    expect(await run({ titles, also })).toContain('and [ΟΔΟΣ: Bee][οδος: Bee]');
  });

  it('has no text of a style on a prefix in a case, as before', async () => {
    const { text } = await toldOf(
      { titles: cased('nr '), also: updated(wrapped('titlePrefix', '{++', '++}')) },
      PAIR,
      plainLinks,
    );
    expect(text).toBe('# Alpha #\n\nsee here and nr Bee\n\n# {++NR++} Bee #');
  });
});

describe('a link with Links use title prefixes only', () => {
  it('keeps the title that it links to, where the layout has no prefix and no suffix', async () => {
    expect(await run({ also: only })).toContain('see [here][Bee] and [Bee][]');
  });

  it('has the title and its suffix where the title has no prefix, or one that comes to nothing', async () => {
    expect(await run({ titles: { suffix: { text: ' end' } }, also: only })).toContain(
      'see [here][Bee end] and [Bee end][]',
    );
    expect(await run({ titles: { prefix: { text: '<$custom:Nothing>' } }, also: only })).toContain(
      'see [here][Bee] and [Bee][]',
    );
  });
});

describe('a link to an item whose text starts with a heading', () => {
  const items: ItemSpec[] = [
    { id: 'S', text: '# Services\\\nWhat runs.' },
    { id: 'A', title: 'Alpha', text: `see ${linkTo('S', 'here')}` },
  ];

  it('names the heading whose hashes the conversion escapes, and says that it leads nowhere', async () => {
    const { text, warnings } = await toldOf({ closing: false }, items, (settings) => {
      LINKS(settings);
      settings.projectSettings.options.convertRichTextToMmd = { convert: true };
    });
    expect(text).toContain('\\# Services\n\nWhat runs.');
    expect(text).toContain('see [here][Services]');
    expect(warnings).toEqual([
      expect.stringContaining('puts a backslash before the hashes of the heading'),
    ]);
  });

  it('names it where the section type of the item has no layout', async () => {
    const { text, warnings } = await toldOf({}, items, (settings) => {
      LINKS(settings);
      for (const choice of settings.formats.flatMap(({ sectionLayouts }) => sectionLayouts)) {
        choice.layoutId = AS_IS_LAYOUT;
      }
    });
    expect(text).toContain('see [here][Services]');
    expect(warnings).toEqual([]);
  });
});
