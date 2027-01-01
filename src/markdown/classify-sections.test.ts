import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { off, orderedAs, orderWith, withRules as rulesOf } from '../../test/compile-orders.ts';
import { layoutStepId } from '../steps/scrivener-steps.ts';
import { field, fixtureFiles, separators, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { assigned, layouts, mmd } from '../../test/compile-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { compileFiles } from '../compile/compile-files.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { Replacement } from '../compile/replacements.ts';
import { textBytes } from '../project/files.ts';
import type { RowBack } from '../compile/text-steps-back.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { readDocumentText } from '../document/document.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { openInMemory } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import type { ClassifyRules } from './classify-rules.ts';
import { styleRoles } from './style-mapping.ts';

/** The work of a classification: the characters it runs back, and those it tests layouts on. */
const work = vi.hoisted(() => ({ ranBack: 0, tests: 0, tested: 0 }));

/** A row that counts each character that it runs back over. */
function counted(row: RowBack): RowBack {
  const pattern = new RegExp(row.pattern);
  pattern[Symbol.matchAll] = (text) => {
    work.ranBack += text.length;
    row.pattern.lastIndex = pattern.lastIndex;
    return row.pattern[Symbol.matchAll](text);
  };
  return { ...row, pattern };
}

/** Counts a test of a section against the layouts. */
function countTest(section: string) {
  work.tests += 1;
  work.tested += section.length;
}

// Counts each character that a replacement row or the text steps run back over.
vi.mock(import('../compile/text-steps-back.ts'), async (original) => {
  const real = await original();
  return {
    ...real,
    rowsBack: (...asked) => real.rowsBack(...asked).map(counted),
    textStepsBack: (text, ...asked) => {
      work.ranBack += text.length;
      return real.textStepsBack(text, ...asked);
    },
  };
});

// Counts each test of a section against the layouts, and the characters that it reads.
vi.mock(import('./layout-fit.ts'), async (original) => {
  const real = await original();
  return {
    ...real,
    layoutFit: (patterns, section) => {
      countTest(section);
      return real.layoutFit(patterns, section);
    },
    openlessFits: (patterns, section) => {
      countTest(section);
      return real.openlessFits(patterns, section);
    },
  };
});

/** The folder that the compile's files go to, in the project's files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'compiled');

/** What happens to a compiled file outside the compile, before the classification reads it. */
interface Outside {
  /** The file's name in the folder. */
  named?: (name: string) => string;
  /** The file's text in the folder, by its text and its name. */
  edited?: (text: string, name: string) => string;
  /** Changes the model before it compiles, such as the order it compiles in. */
  prepared?: (model: ScrivenerModel) => Promise<void>;
}

/**
 * Compiles a project to one file for each TargetFile, puts the files in a folder, each changed as
 * `outside` says, and classifies the folder with the same model. Gives each file's text, and each
 * of its sections' text and section type.
 */
async function roundTrip(options: Partial<FixtureOptions>, outside: Outside = {}) {
  const { named = (name: string) => name, edited = (text: string) => text } = outside;
  const { dir, files } = fixtureFiles({ items: [], ...options });
  const model = await readModel(await openInMemory(dir, files));
  await outside.prepared?.(model);
  const compiled = (await compileFiles(model, 'targetfile')).files;
  const texts = new Map(compiled.map(({ name, text }) => [named(name), edited(text, name)]));
  for (const [name, text] of texts) {
    await files.writeAll([[path.join(ROOT, name), textBytes(text)]]);
  }
  const { files: classified } = await classifyFolder(model, ROOT, styleRoles(model.project));
  const rules = classified.map(({ file, rules: matched }) => [file, matched]);
  const constructs = Object.fromEntries(
    classified.map(({ file, constructs: each }) => [
      file,
      each.map(({ kind, place, style }) => [
        kind,
        texts.get(file)!.slice(place.start, place.end),
        style,
      ]),
    ]),
  );
  const types = Object.fromEntries(
    classified.map(({ file, sections: each }) => [
      file,
      each.map(({ sectionType }) => sectionType),
    ]),
  );
  const sections = classified.map(({ file, sections: each }) => [
    file,
    each.map(({ place, sectionType, ambiguous }) => [
      texts.get(file)!.slice(place.start, place.end),
      sectionType,
      ...(ambiguous ? ['ambiguous'] : []),
    ]),
  ]);
  return { texts: Object.fromEntries(texts), sections, types, rules, constructs };
}

/** An item of a section type that holds text, titled and filed in `file`. */
const item = (id: string, section: string, file: string, text = `${id} text.`): ItemSpec => ({
  id,
  title: `${id} title`,
  section,
  custom: { targetfile: file },
  text,
});

/** The fixture's Heading layout for folders, with no prefix, and with the title and the text. */
function headingTitled(format: Scrformat) {
  const { heading, textSection } = layouts(format);
  heading.include = { titles: true, text: true };
  heading.prefix = undefined;
  heading.titles = {};
  return { heading, textSection };
}

/** The format's own Heading layout, by section type. */
const HEADING = { by: 'format', sectionType: 'T-HEADING', layout: 'L-HEADING' };

/** The format's own Text Section layout, by section type. */
const SECTION = { by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' };

/** Both section types, whose layouts compile to the same text. */
const ALIKE = {
  by: 'layouts-alike',
  sectionType: 'T-SECTION',
  isByPlace: true,
  sectionTypes: ['T-HEADING', 'T-SECTION'],
};

describe('classifyFolder: sections of a compiled file', () => {
  it('fits a layout prefix that writes front matter, and splits each item at its front matter', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'page.md'), item('B', 'T-SECTION', 'page.md')],
      format: (format) => {
        const { textSection } = layouts(format);
        textSection.include = { titles: true, text: true };
        textSection.titles = {};
        textSection.prefix = { document: field('---\\\ntitle: <$title>\\\n---\\\n\\\n') };
        textSection.suffix = undefined;
      },
    });
    expect(texts).toEqual({
      'page.md':
        '---\ntitle: A title\n---\n\n# A title\n\nA text.\n\n---\ntitle: B title\n---\n\n# B title\n\nB text.',
    });
    expect(sections).toEqual([
      [
        'page.md',
        [
          ['---\ntitle: A title\n---\n\n# A title\n\nA text.', SECTION],
          ['---\ntitle: B title\n---\n\n# B title\n\nB text.', SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("leaves a page's own front matter, which no layout writes, out of its sections", async () => {
    const own = '---\nid: intro\nsidebar_position: 2\n---\n';
    const { texts, sections } = await roundTrip(
      {
        items: [item('A', 'T-HEADING', 'intro.md'), item('B', 'T-HEADING', 'intro.md')],
        format: (format) => void headingTitled(format),
      },
      { edited: (text) => `${own}${text}` },
    );
    expect(texts).toEqual({
      'intro.md': `${own}# A title\n\nA text.\n\n# B title\n\nB text.`,
    });
    expect(sections).toEqual([
      [
        'intro.md',
        [
          ['# A title\n\nA text.', HEADING],
          ['# B title\n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('fits a title in a style, and the prefix alone where an item has no title', async () => {
    const { title: _title, ...untitled } = item('B', 'T-HEADING', 'styled.md');
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-HEADING', 'styled.md'), untitled],
      format: (format) => {
        const { heading } = headingTitled(format);
        format.styles!.push({ name: 'Q', id: 'F-Q', type: 'Char', prefix: '<q>', suffix: '</q>' });
        heading.titles = { prefix: { text: 'Nr ' } };
        heading.formatting = {
          title: { styleIds: ['F-Q'], document: field('<$Scr_Cs::0>x<!$Scr_Cs::0>') },
        };
      },
    });
    expect(texts).toEqual({ 'styled.md': '# Nr <q>A title</q>\n\nA text.\n\n# Nr \n\nB text.' });
    expect(sections).toEqual([
      [
        'styled.md',
        [
          ['# Nr <q>A title</q>\n\nA text.', HEADING],
          ['# Nr \n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('fits a run-in title, which shares its paragraph with the text', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'run.md'), item('B', 'T-HEADING', 'run.md')],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.titles = { runInHead: true, prefix: { text: '**' } };
        textSection.include = { titles: true, text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = { runInHead: true, suffix: { text: ': ' } };
      },
    });
    expect(texts).toEqual({ 'run.md': 'A title: A text.\n\n**B title B text.' });
    expect(sections).toEqual([
      [
        'run.md',
        [
          ['A title: A text.', SECTION],
          ['**B title B text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('fits a title and a prefix that the layout has in bold, which it writes with no marks', async () => {
    const bold = { document: field(String.raw`{\b x}`) };
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'bold.md'), item('B', 'T-SECTION', 'bold.md', '**B text.')],
      format: (format) => {
        const { textSection } = headingTitled(format);
        textSection.include = { titles: true, text: true };
        textSection.prefix = {
          document: field(String.raw`{\b Part one}\
{\b and two}\
`),
        };
        textSection.suffix = undefined;
        textSection.titles = { mmdHashCount: 2 };
        textSection.formatting = { override: true, title: bold };
      },
      compile: (settings) => {
        settings.projectSettings.options.convertRichTextToMmd = {
          convert: true,
          doNotEscape: true,
        };
      },
    });
    expect(texts).toEqual({
      'bold.md':
        'Part one\nand two\n## A title\n\nA text.\n\nPart one\nand two\n## B title\n\n\\*\\*B text.',
    });
    expect(sections[0]![1]!.length).toBe(2);
  });

  it('fits a title in bold over two lines, with its prefix, its suffix and a late suffix', async () => {
    const bold = { document: field(String.raw`{\b x}`) };
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'two.md'), item('B', 'T-SECTION', 'two.md')],
      format: (format) => {
        const { textSection } = headingTitled(format);
        textSection.include = { titles: true, text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = {
          mmdHashCount: 0,
          prefix: { text: 'Nr\n' },
          suffix: { text: ' end' },
        };
        textSection.suffix = { document: field(`${PARA}{\\b late}`), afterSubdocs: true };
        textSection.formatting = {
          override: true,
          titlePrefix: bold,
          title: bold,
          titleSuffix: bold,
        };
      },
      compile: (settings) => {
        settings.projectSettings.options.convertRichTextToMmd = { convert: true };
      },
    });
    expect(texts).toEqual({
      'two.md': 'Nr\nA title end\nA text.\nlate\n\nNr\nB title end\nB text.\nlate',
    });
    expect(sections[0]![1]!.length).toBe(2);
  });

  it('fits closing hashes, and a title prefix and suffix outside the hashes', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-HEADING', 'hashes.md'), item('B', 'T-SECTION', 'hashes.md')],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.titles = {
          prefix: { text: '<a id="x"></a>', hashesInside: true },
          suffix: { text: ' {#x}', hashesInside: true },
        };
        textSection.include = { titles: true, text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = { mmdHashCount: 3 };
        textSection.prefix = { document: field(''), afterTitle: true };
        mmd(format).addClosingHashesToTitles = true;
      },
    });
    expect(texts).toEqual({
      'hashes.md': '<a id="x"></a># A title # {#x}\n\nA text.\n\n### B title ###\n\nB text.',
    });
    expect(sections).toEqual([
      [
        'hashes.md',
        [
          ['<a id="x"></a># A title # {#x}\n\nA text.', ALIKE],
          ['### B title ###\n\nB text.', SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("fits a section's fixed suffix, and one that waits until after the subdocuments", async () => {
    const { texts, sections } = await roundTrip({
      items: [
        {
          ...item('A', 'T-HEADING', 'notes.md'),
          type: 'Folder',
          children: [item('B', 'T-SECTION', 'notes.md')],
        },
      ],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.suffix = { document: field('\\\n\\\n</details>'), afterSubdocs: true };
        textSection.include = { titles: true, text: true };
        textSection.titles = { mmdHashCount: 2 };
        textSection.prefix = undefined;
        textSection.suffix = { document: field('\\\n\\\n---') };
      },
    });
    expect(texts).toEqual({
      'notes.md': '# A title\n\nA text.\n\n## B title\n\nB text.\n\n---\n\n</details>',
    });
    expect(sections).toEqual([
      [
        'notes.md',
        [
          ['# A title\n\nA text.', HEADING],
          ['## B title\n\nB text.\n\n---\n\n</details>', ALIKE, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("splits at a separator that writes text, and at a single return's line break, each an ambiguous start", async () => {
    const { texts, sections } = await roundTrip({
      items: [
        item('A', 'T-SECTION', 'parts.md'),
        item('B', 'T-SECTION', 'parts.md'),
        { ...item('C', 'T-HEADING', 'parts.md'), type: 'Folder' },
        item('D', 'T-SECTION', 'parts.md'),
      ],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.prefix = { document: field('[<$title>]') };
        heading.include = { text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        format.separatorSettings.textSeparators = {
          ...separators('Double'),
          between: { type: 'Custom', text: '* * *' },
        };
        format.separatorSettings.folderSeparators = {
          ...separators('Single'),
          afterOverride: { use: true, type: 'PageBreak', text: '' },
        };
      },
    });
    expect(texts).toEqual({
      'parts.md': 'A text.\n* * *\nB text.  \n[C title]C text.\n\n----\n\nD text.',
    });
    expect(sections).toEqual([
      [
        'parts.md',
        [
          ['A text.', SECTION],
          ['B text.', SECTION, 'ambiguous'],
          ['[C title]C text.', ALIKE, 'ambiguous'],
          ['D text.', SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('reads many items of one file, and starts no section inside a code block', async () => {
    const code = ['```sh', '', '# A comment', '```'].join('\n');
    const { texts, sections } = await roundTrip({
      items: [
        item('A', 'T-HEADING', 'README.md', `Intro.${PARA}${PARA}${code.replaceAll('\n', PARA)}`),
        item('B', 'T-HEADING', 'README.md'),
        item('C', 'T-HEADING', 'README.md'),
      ],
      format: (format) => void headingTitled(format),
    });
    expect(texts).toEqual({
      'README.md': `# A title\n\nIntro.\n\n${code}\n\n# B title\n\nB text.\n\n# C title\n\nC text.`,
    });
    expect(sections).toEqual([
      [
        'README.md',
        [
          [`# A title\n\nIntro.\n\n${code}`, HEADING],
          ['# B title\n\nB text.', HEADING, 'ambiguous'],
          ['# C title\n\nC text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('says that a heading which could be the text of the item before starts an ambiguous section', async () => {
    const sub = `<$Scr_Ps::0>Sub<!$Scr_Ps::0>`;
    const { texts, sections } = await roundTrip({
      items: [
        {
          ...item('A', 'T-HEADING', 'sub.md', `Intro.${PARA}${PARA}${sub}${PARA}${PARA}More.`),
          styles: [STYLES.heading],
        },
        item('B', 'T-HEADING', 'sub.md'),
      ],
      format: (format) => {
        const { heading } = headingTitled(format);
        heading.suffix = { document: field('\\\n\\\n---') };
      },
      compile: (settings) => {
        assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
      },
    });
    expect(texts).toEqual({
      'sub.md': '# A title\n\nIntro.\n\n# Sub\n\nMore.\n\n---\n\n# B title\n\nB text.\n\n---',
    });
    expect(sections).toEqual([
      [
        'sub.md',
        [
          ['# A title\n\nIntro.', { by: 'format', sectionType: 'T-SECTION', layout: AS_IS_LAYOUT }],
          ['# Sub\n\nMore.\n\n---', ALIKE, 'ambiguous'],
          ['# B title\n\nB text.\n\n---', ALIKE, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('reads an MDX file, and gives the place of each section in the file before the replacements run back', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [item('A', 'T-SECTION', 'page.md'), item('B', 'T-SECTION', 'page.md')],
        compile: (settings) => {
          settings.projectSettings.replacements = [{ replace: ':::', with: ':::::' }];
        },
      },
      { named: (name) => `${path.parse(name).name}.mdx` },
    );
    expect(texts).toEqual({
      'page.mdx':
        '::::: {file="page.md"}\n\nA text.\n\n:::::\n\n::::: {file="page.md"}\n\nB text.\n\n:::::',
    });
    expect(sections).toEqual([
      [
        'page.mdx',
        [
          ['::::: {file="page.md"}\n\nA text.\n\n:::::', SECTION],
          ['::::: {file="page.md"}\n\nB text.\n\n:::::', SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });
});

/** Turns the layout step of a section type off in the order of the model. */
async function bypassLayout(model: ScrivenerModel, sectionType: string): Promise<void> {
  model.order = { steps: off(layoutStepId(sectionType))(await orderedAs(model)) };
}

/** Gives the Source step of the model's order these rules. */
const withRules = (rules: ClassifyRules) => async (model: ScrivenerModel) => {
  model.order = await orderWith(model, rulesOf(rules));
};

/** Folder separators that write a page break after a folder. */
const PAGE_AFTER_FOLDER = {
  ...separators('Double'),
  afterOverride: { use: true, type: 'PageBreak', text: '' },
};

/** Separators that write `Next:` between two items of a kind. */
const NEXT = { ...separators('Double'), between: { type: 'Custom', text: 'Next:' } };

/** A character style that writes bold. */
const SHOUT = { name: 'Shout', id: 'F-SHOUT', type: 'Char', prefix: '**', suffix: '**' };

/** Items nested to a depth, each a folder of the Heading section type in one file. */
function nested(depth: number): ItemSpec {
  const own = { ...item(`L${depth}`, 'T-HEADING', 'deep.md'), type: 'Folder' as const };
  return depth === 7 ? own : { ...own, children: [nested(depth + 1)] };
}

describe('classifyFolder: what a layout writes, read back', () => {
  it('fits a title suffix in the character style that the layout gives it', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-HEADING', 'loud.md')],
      format: (format) => {
        format.styles!.push(SHOUT);
        const { heading } = headingTitled(format);
        heading.titles = { suffix: { text: ' loud' } };
        heading.formatting = {
          override: true,
          titleSuffix: {
            styleIds: ['F-SHOUT'],
            document: readDocumentText(rtfDocument('<$Scr_Cs::0>Attributes<!$Scr_Cs::0>')),
          },
        };
      },
    });
    expect(texts).toEqual({ 'loud.md': '# A title **loud**\n\nA text.' });
    expect(sections).toEqual([['loud.md', [['# A title **loud**\n\nA text.', HEADING]]]]);
  });

  it('fits a title prefix and suffix in capitals or small letters, and a title with no hashes', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'case.md'), item('B', 'T-HEADING', 'case.md')],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.titles = {
          prefix: { text: 'Part <$n>: ', case: 'Uppercase' },
          suffix: { text: ' END', case: 'Lowercase' },
        };
        textSection.include = { titles: true, text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = { mmdHashCount: 0, prefix: { text: '**' }, suffix: { text: '**' } };
      },
    });
    expect(texts).toEqual({
      'case.md': '**A title**\nA text.\n\n# PART 1: B title end\n\nB text.',
    });
    expect(sections).toEqual([
      [
        'case.md',
        [
          ['**A title**\nA text.', SECTION],
          ['# PART 1: B title end\n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('fits a prefix after the title, and a heading six levels deep and more', async () => {
    const { texts, sections } = await roundTrip({
      items: [nested(1)],
      format: (format) => {
        const { heading } = headingTitled(format);
        heading.prefix = { document: field('See also:'), afterTitle: true };
      },
    });
    const written = [1, 2, 3, 4, 5, 6, 7].map(
      (level) => `${'#'.repeat(level)} L${level} title\n\nSee also:L${level} text.`,
    );
    expect(texts).toEqual({ 'deep.md': written.join('\n\n') });
    expect(sections).toEqual([
      ['deep.md', written.map((text, at) => [text, HEADING, ...(at > 0 ? ['ambiguous'] : [])])],
    ]);
  });

  it("splits at a layout's own separators, and at the one it sets after its items", async () => {
    const { texts, sections } = await roundTrip({
      items: [
        item('A', 'T-HEADING', 'own.md'),
        item('B', 'T-HEADING', 'own.md'),
        item('C', 'T-SECTION', 'own.md'),
      ],
      format: (format) => {
        const { heading } = headingTitled(format);
        heading.separators = {
          useDefault: false,
          ...separators('Double'),
          between: { type: 'Custom', text: '<!-- next -->' },
          afterOverride: { use: true, type: 'Custom', text: '<!-- after -->' },
        };
      },
    });
    const fenced = '::: {file="own.md"}\n\nC text.\n\n:::';
    expect(texts).toEqual({
      'own.md': `# A title\n\nA text.\n<!-- after -->\n# B title\n\nB text.\n<!-- after -->\n${fenced}`,
    });
    expect(sections).toEqual([
      [
        'own.md',
        [
          ['# A title\n\nA text.', HEADING],
          ['# B title\n\nB text.', HEADING, 'ambiguous'],
          [fenced, ALIKE, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('starts a section on the line after a suffix that ran on into a list', async () => {
    const bullet = listItem(1, 0, '•', 'item').slice(0, -PARA.length);
    const { texts, sections } = await roundTrip({
      items: [
        {
          ...item('A', 'T-HEADING', 'list.md'),
          type: 'Folder',
          children: [item('B', 'T-SECTION', 'list.md', `${LIST}${bullet}`)],
        },
        item('C', 'T-HEADING', 'list.md'),
      ],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.suffix = { document: field('</div>'), afterSubdocs: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.include = { titles: true, text: true };
        textSection.titles = { mmdHashCount: 2 };
      },
    });
    expect(texts).toEqual({
      'list.md': '# A title\n\nA text.\n\n## B title\n\n* item</div>\n# C title\n\nC text.</div>',
    });
    expect(sections).toEqual([
      [
        'list.md',
        [
          ['# A title\n\nA text.', ALIKE],
          ['## B title\n\n* item</div>', ALIKE, 'ambiguous'],
          ['# C title\n\nC text.</div>', ALIKE, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('takes separators only from the layouts that the section types use', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'used.md', `First.${PARA}Next:${PARA}Second.`)],
      format: (format) => {
        const { heading } = headingTitled(format);
        format.sectionLayouts.push({
          ...heading,
          id: 'L-UNUSED',
          name: 'Unused',
          separators: { useDefault: false, ...NEXT },
        });
      },
      compile: (settings) => {
        assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
      },
    });
    expect(texts).toEqual({ 'used.md': 'First.\nNext:\nSecond.' });
    // An untitled item of the Heading section type compiles to the same text.
    expect(sections).toEqual([['used.md', [['First.\nNext:\nSecond.', ALIKE]]]]);
  });

  it('fits a prefix after the title that ends at its last written paragraph when the item has no text', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-HEADING', 'alone.md', '')],
      format: (format) => {
        const { heading } = headingTitled(format);
        heading.prefix = { document: field('See also:\\\n\\\n'), afterTitle: true };
      },
    });
    expect(texts).toEqual({ 'alone.md': '# A title\n\nSee also:' });
    expect(sections).toEqual([['alone.md', [['# A title\n\nSee also:', HEADING]]]]);
  });

  it('reads a section type whose layout step is off as one with no layout, and takes none of its separators', async () => {
    const text = 'First.\nNext:\nSecond.';
    const { texts, sections } = await roundTrip(
      {
        items: [item('A', 'T-SECTION', 'off.md', `First.${PARA}Next:${PARA}Second.`)],
        format: (format) => {
          layouts(format).textSection.separators = { useDefault: false, ...NEXT };
        },
      },
      { prepared: (model) => bypassLayout(model, 'T-SECTION') },
    );
    expect(texts).toEqual({ 'off.md': text });
    expect(sections).toEqual([['off.md', [[text, { by: 'format', sectionType: 'T-SECTION' }]]]]);
  });

  it("reads a section's synopsis, notes, metadata and subtitles as its item's parts", async () => {
    const { texts, sections } = await roundTrip({
      items: [
        { ...item('A', 'T-HEADING', 'parts.md'), synopsis: 'Short.', notes: 'Noted.' },
        item('B', 'T-HEADING', 'parts.md'),
      ],
      // The metadata writes custom fields of text only.
      scrivx: (scrivx) => {
        scrivx.customFields = scrivx.customFields.filter(({ type }) => type === 'Text');
      },
      format: (format) => {
        const { heading } = headingTitled(format);
        heading.include = { titles: true, synopses: true, notes: true, text: true, metadata: true };
        format.formattingOptions!.includeSubtitles = true;
      },
    });
    const [written] = Object.values(texts);
    expect(written).toContain('**Synopsis**  \nShort.');
    expect(written).toContain('**Notes**  \nNoted.');
    expect(written).toContain('\tStatus:\tNo Status');
    expect(sections).toEqual([
      [
        'parts.md',
        [
          [expect.stringMatching(/^# A title\n\n\tCreated:/), HEADING],
          [expect.stringMatching(/^# B title\n\n\tCreated:/), HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });
});

/** What `run` gives of each count, one after another, since the runs share one record of the work. */
async function eachOf<Ran>(counts: number[], run: (count: number) => Promise<Ran>) {
  const ran: Ran[] = [];
  for (const count of counts) {
    ran.push(await run(count));
  }
  return ran;
}

/**
 * Classifies a file of `count` folders, each after a page break, the headings after the first
 * made deeper, with `end` after the last. Gives the section types of the file's sections, and the
 * work of the classification.
 */
async function deepFolders(count: number, end: string, replacements: Replacement[] = []) {
  const items = Array.from({ length: count }, (_, index) => ({
    ...item(`F${index}`, 'T-HEADING', 'deep.md'),
    type: 'Folder' as const,
  }));
  Object.assign(work, { ranBack: 0, tests: 0, tested: 0 });
  const { types } = await roundTrip(
    {
      items,
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.titles = { prefix: { text: 'Part: ' } };
        textSection.include = { text: true };
        textSection.titles = {};
        textSection.prefix = undefined;
        textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
        format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
      },
      compile: (settings) => {
        settings.projectSettings.replacements = replacements;
      },
    },
    {
      edited: (text) => `${text.replaceAll('\n# Part: ', '\n#### Part: ')}${end}`,
    },
  );
  return { found: types['deep.md']!, work: { ...work } };
}

/** The text of the B folder in `deepSections`. */
const DEEP_B = '#### Deep B\n\n<!-- end -->';

/** The text of the C folder in `deepSections`. */
const DEEP_C = '#### Deep C\n\n<!-- end -->';

/** A folder with the Text Section layout, which has no opening, and a heading four levels deep. */
const deep = (id: string): ItemSpec => ({
  ...item(id, 'T-SECTION', 'deep.md', `<$Scr_Ps::0>Deep ${id}<!$Scr_Ps::0>`),
  type: 'Folder',
  styles: [STYLES.heading],
});

/**
 * Compiles a folder A with the Heading layout to `deep.md`, with the folder B from `deep` after
 * it, and then `last`, by default the folder C from `deep`. A page break follows each folder. The
 * compile runs `replacements` over each item.
 */
async function deepSections(replacements: Replacement[], last = deep('C')) {
  return await roundTrip({
    items: [{ ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' }, deep('B'), last],
    format: (format) => {
      const { textSection } = headingTitled(format);
      // A decorated title has no untitled way, so the hashes give the only level.
      layouts(format).heading.titles = { prefix: { text: 'Part: ' } };
      textSection.include = { text: true };
      textSection.titles = {};
      textSection.prefix = undefined;
      textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
      format.styles!.find(({ name }) => name === 'Heading 1')!.prefix = '#### ';
      format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
    },
    compile: (settings) => {
      settings.projectSettings.replacements = replacements;
    },
  });
}

describe('classifyFolder: places that compile the same both ways', () => {
  it("says that a custom separator which an item's text also holds starts an ambiguous section", async () => {
    const { texts, sections } = await roundTrip({
      items: [
        item('A', 'T-HEADING', 'next.md', `First.${PARA}Next:${PARA}Second.`),
        item('B', 'T-HEADING', 'next.md'),
      ],
      format: (format) => {
        headingTitled(format);
        format.separatorSettings.textSeparators = NEXT;
      },
    });
    expect(texts).toEqual({
      'next.md': '# A title\n\nFirst.\nNext:\nSecond.\nNext:\n# B title\n\nB text.',
    });
    expect(sections).toEqual([
      [
        'next.md',
        [
          ['# A title\n\nFirst.', HEADING],
          ['Second.', HEADING, 'ambiguous'],
          ['# B title\n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('starts no section at a heading after a page break more than one level deeper than the section before', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-HEADING', 'deep.md'),
        ],
        format: (format) => {
          // A decorated title has no untitled way, so the hashes give the only level.
          headingTitled(format).heading.titles = { prefix: { text: 'Part: ' } };
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      { edited: (text) => text.replace('# Part: B title', '#### Part: B title') },
    );
    const text = '# Part: A title\n\nA text.\n\n----\n\n#### Part: B title\n\nB text.';
    expect(texts).toEqual({ 'deep.md': text });
    expect(sections).toEqual([['deep.md', [[text, HEADING]]]]);
  });

  it('says that a deeper heading after a page break starts an ambiguous section where a layout with no opening can start there', async () => {
    const sub = `<$Scr_Ps::0>Deep<!$Scr_Ps::0>`;
    const { texts, sections } = await roundTrip({
      items: [
        { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
        { ...item('C', 'T-SECTION', 'deep.md', sub), styles: [STYLES.heading] },
      ],
      format: (format) => {
        const { textSection } = headingTitled(format);
        // A decorated title has no untitled way, so the hashes give the only level.
        layouts(format).heading.titles = { prefix: { text: 'Part: ' } };
        textSection.include = { text: true };
        textSection.titles = {};
        textSection.prefix = undefined;
        textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
        format.styles!.find(({ name }) => name === 'Heading 1')!.prefix = '#### ';
        format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
      },
    });
    expect(texts).toEqual({
      'deep.md': '# Part: A title\n\nA text.\n\n----\n\n#### Deep\n\n<!-- end -->',
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          ['#### Deep\n\n<!-- end -->', SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('starts no section at a deeper heading after a page break where no layout with no opening fits the section from there', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-HEADING', 'deep.md'),
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          // A decorated title has no untitled way, so the hashes give the only level.
          heading.titles = { prefix: { text: 'Part: ' } };
          textSection.include = { text: true };
          textSection.titles = {};
          textSection.prefix = undefined;
          textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      { edited: (text) => text.replace('# Part: B title', '#### Part: B title') },
    );
    // The Text Section layout has no opening, but its end mark is missing after the page break.
    const text = '# Part: A title\n\nA text.\n\n----\n\n#### Part: B title\n\nB text.';
    expect(texts).toEqual({ 'deep.md': text });
    expect(sections).toEqual([['deep.md', [[text, HEADING]]]]);
  });

  it('takes back a start at a deeper heading after a page break once the next section shows that no layout with no opening fits it', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-HEADING', 'deep.md'),
          { ...item('D', 'T-HEADING', 'deep.md'), type: 'Folder' },
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          // A decorated title has no untitled way, so the hashes give the only level.
          heading.titles = { prefix: { text: 'Part: ' } };
          textSection.include = { text: true };
          textSection.titles = {};
          textSection.prefix = undefined;
          textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      { edited: (text) => text.replace('# Part: B title', '#### Part: B title') },
    );
    const before = '# Part: A title\n\nA text.\n\n----\n\n#### Part: B title\n\nB text.';
    expect(texts).toEqual({ 'deep.md': `${before}\n\n# Part: D title\n\nD text.` });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          [before, HEADING],
          // The text across both fits the Heading layout too.
          ['# Part: D title\n\nD text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("keeps a start at a deeper heading after a page break where a layout with no opening fits its section past a heading in the item's own text", async () => {
    const { heading } = STYLES;
    const gap = `${PARA}${PARA}`;
    const own = `<$Scr_Ps::0>Part: B title<!$Scr_Ps::0>${gap}B text.${gap}<$Scr_Ps::1>Part: X title<!$Scr_Ps::1>${gap}X text.`;
    const { texts, sections } = await roundTrip({
      items: [
        { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
        { ...item('B', 'T-SECTION', 'deep.md', own), styles: [STYLES.marked, heading] },
      ],
      format: (format) => {
        const { textSection } = headingTitled(format);
        // A decorated title has no untitled way, so the hashes give the only level.
        layouts(format).heading.titles = { prefix: { text: 'Part: ' } };
        textSection.include = { text: true };
        textSection.titles = {};
        textSection.prefix = undefined;
        textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
        const marked = format.styles!.find(({ name }) => name === 'Marked')!;
        marked.paraPrefix = undefined;
        marked.prefix = '#### ';
        format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
      },
    });
    const b = '#### Part: B title\n\nB text.\n\n# Part: X title\n\nX text.\n\n<!-- end -->';
    expect(texts).toEqual({ 'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${b}` });
    expect(sections).toEqual([
      // B's text, with its own title, fits the Heading layout too.
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [b, ALIKE, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('keeps each start at a deeper heading after a page break where a layout with no opening fits its section to the next', async () => {
    const { texts, sections } = await deepSections([]);
    expect(texts).toEqual({
      'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${DEEP_B}\n\n----\n\n${DEEP_C}`,
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [DEEP_B, SECTION, 'ambiguous'],
          [DEEP_C, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("keeps each start at a deeper heading after a page break where a row's match across the end of the section before hides the layout's end mark from the whole file run back", async () => {
    // Run back whole, the B section's end mark and the page break after it read as `<!-- end Q---`.
    const { texts, sections } = await deepSections([
      { replace: 'Q', with: '-->\n\n-', caseSensitive: true },
    ]);
    expect(texts).toEqual({
      'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${DEEP_B}\n\n----\n\n${DEEP_C}`,
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [DEEP_B, SECTION, 'ambiguous'],
          [DEEP_C, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("keeps a start at a deeper heading after a page break where a row's match across the end of its section hides the layout's only end mark from the whole file run back", async () => {
    const { texts, sections } = await deepSections(
      [{ replace: 'Q', with: '-->\n\n-', caseSensitive: true }],
      { ...item('C', 'T-HEADING', 'deep.md'), type: 'Folder' },
    );
    const c = '# Part: C title\n\nC text.';
    expect(texts).toEqual({
      'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${DEEP_B}\n\n----\n\n${c}`,
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [DEEP_B, SECTION, 'ambiguous'],
          [c, HEADING],
        ],
      ],
    ]);
  });

  it("keeps each start at a deeper heading after a page break where a row's match from the page break before it takes in its section's end mark in the whole file run back", async () => {
    // Run back whole, the B section, with the end of the page break before it, reads as `W`.
    const { texts, sections } = await deepSections([
      { replace: 'W', with: `-\n\n${DEEP_B}`, caseSensitive: true },
    ]);
    expect(texts).toEqual({
      'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${DEEP_B}\n\n----\n\n${DEEP_C}`,
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [DEEP_B, SECTION, 'ambiguous'],
          [DEEP_C, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("keeps each start at a deeper heading after a page break where one row's match crosses the page break before it, and another's the end of its section", async () => {
    // Run back whole, each page break and the heading after it read as `---R Deep`, and the B
    // section's end mark and the page break after it as `<!-- end Q--R Deep C`.
    const { texts, sections } = await deepSections([
      { replace: 'R', with: '-\n\n####', caseSensitive: true },
      { replace: 'Q', with: '-->\n\n-', caseSensitive: true },
    ]);
    expect(texts).toEqual({
      'deep.md': `# Part: A title\n\nA text.\n\n----\n\n${DEEP_B}\n\n----\n\n${DEEP_C}`,
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [DEEP_B, SECTION, 'ambiguous'],
          [DEEP_C, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('keeps each start at a deeper heading after a page break where a row that runs back first takes the end mark of the section before into a match across the page break', async () => {
    // The compile writes each end mark as `§`. The second row runs back first, so run back whole,
    // the B section's end mark and the page break after it read as `x---`, with no end mark.
    const { texts, sections } = await deepSections([
      { replace: '<!-- end -->', with: '§' },
      { replace: 'x', with: '§\n\n-', caseSensitive: true },
    ]);
    const [b, c] = [DEEP_B, DEEP_C].map((text) => text.replace('<!-- end -->', '§'));
    // The `x` of A's own text compiles to `§` and a line break too.
    const a = '# Part: A title\n\nA te§\n\n-t.';
    expect(texts).toEqual({ 'deep.md': `${a}\n\n----\n\n${b}\n\n----\n\n${c}` });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          [a, HEADING],
          [b, SECTION, 'ambiguous'],
          [c, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('starts no section at a deeper heading after a page break where the end mark stands after it, but no layout with no opening fits the section to an end', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-HEADING', 'deep.md'),
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          // A decorated title has no untitled way, so the hashes give the only level.
          heading.titles = { prefix: { text: 'Part: ' } };
          textSection.include = { text: true };
          textSection.titles = {};
          textSection.prefix = undefined;
          textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      {
        edited: (text) =>
          `${text.replace('# Part: B title', '#### Part: B title')}\n\n<!-- end -->\n\nAfter.`,
      },
    );
    // The Text Section layout's end mark stands after the page break, but text follows it.
    const text =
      '# Part: A title\n\nA text.\n\n----\n\n#### Part: B title\n\nB text.\n\n<!-- end -->\n\nAfter.';
    expect(texts).toEqual({ 'deep.md': text });
    expect(sections).toEqual([['deep.md', [[text, HEADING]]]]);
  });

  it("keeps a start at a deeper heading after a page break where late suffixes that hold a page break too run from its title to the file's end", async () => {
    const late = '\n\nA\n\n----\n\nB';
    const { sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-SECTION', 'deep.md'),
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          heading.titles = { prefix: { text: 'Part: ' } };
          heading.suffix = { document: field(late.replaceAll('\n', '\\\n')), afterSubdocs: true };
          textSection.include = { titles: true };
          textSection.titles = { mmdHashCount: 0 };
          textSection.prefix = undefined;
          textSection.suffix = undefined;
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      { edited: () => `# Part: A title\n\nA text.\n\n----\n\n#### X${late.repeat(200)}` },
    );
    // Most page breaks after the title are inside a suffix, where no section of the title ends.
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# Part: A title\n\nA text.', HEADING],
          [`#### X${late.repeat(200)}`, SECTION, 'ambiguous'],
        ],
      ],
    ]);
  });

  describe('with a page break before each of many deeper headings', () => {
    it.each([
      ['the end mark stands at the end', '\n\n<!-- end -->', [], 2],
      ['no end mark stands', '', [], 1],
      ["a row's match runs from each page break into the next heading", '', ['-\n\n#### '], 1],
      [
        "a row's match runs from the end of each section into the next heading",
        '',
        ['.\n\n----\n\n#### '],
        1,
      ],
      ["a row's match runs across the end of each section only", '', ['.\n\n-'], 1],
    ])(
      'does work that grows with the sections, not faster, where %s',
      async (_, end, texts, sections) => {
        const rows = texts.map((text) => ({ replace: 'Z', with: text, caseSensitive: true }));
        const [few, more, most] = await eachOf([100, 200, 300], (count) =>
          deepFolders(count, end, rows),
        );
        expect([few, more, most].map((ran) => ran!.found.length)).toEqual(Array(3).fill(sections));
        const added = (from: typeof few, to: typeof few) =>
          (['ranBack', 'tests', 'tested'] as const).map(
            (kind) => to!.work[kind] - from!.work[kind],
          );
        // A hundred more sections add as much of each kind of work each time.
        const first = added(few, more);
        expect(added(more, most).map((each, kind) => each <= first[kind]! * 1.05)).toEqual([
          true,
          true,
          true,
        ]);
      },
    );
  });

  it.each([
    ['short', '\nB text.'],
    ['long', '\nB text.'.repeat(200)],
  ])(
    'takes no start at a deeper heading where the layout with no opening writes a blank line that the %s section lacks',
    async (_, rest) => {
      const { sections } = await roundTrip(
        {
          items: [
            { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
            item('B', 'T-HEADING', 'deep.md'),
          ],
          format: (format) => {
            const { heading, textSection } = headingTitled(format);
            heading.titles = { prefix: { text: 'Part: ' } };
            textSection.include = { text: true };
            textSection.titles = {};
            textSection.prefix = { document: field('<$title>\\\n\\\n') };
            textSection.suffix = { document: field('\\\n\\\n<!-- end -->') };
            format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
          },
        },
        {
          edited: (text) =>
            text.replace('# Part: B title\n\nB text.', `#### Part: B title${rest}\n\n<!-- end -->`),
        },
      );
      const text = `# Part: A title\n\nA text.\n\n----\n\n#### Part: B title${rest}\n\n<!-- end -->`;
      expect(sections).toEqual([['deep.md', [[text, ALIKE]]]]);
    },
  );

  it('says that a deeper heading starts an ambiguous section where the section before also reads as an untitled item, of any level', async () => {
    const { texts, sections } = await roundTrip(
      {
        items: [
          { ...item('A', 'T-HEADING', 'deep.md'), type: 'Folder' },
          item('B', 'T-HEADING', 'deep.md'),
        ],
        format: (format) => {
          headingTitled(format);
          format.separatorSettings.folderSeparators = PAGE_AFTER_FOLDER;
        },
      },
      { edited: (text) => text.replace('# B title', '#### B title') },
    );
    expect(texts).toEqual({
      'deep.md': '# A title\n\nA text.\n\n----\n\n#### B title\n\nB text.',
    });
    expect(sections).toEqual([
      [
        'deep.md',
        [
          ['# A title\n\nA text.', HEADING],
          ['#### B title\n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it('says that a start inside a replacement that writes a line break is ambiguous, since the next item can start there', async () => {
    const options: Partial<FixtureOptions> = {
      format: (format) => void headingTitled(format),
      compile: (settings) => {
        settings.projectSettings.replacements = [{ replace: '%%', with: '\n\n# Note' }];
      },
    };
    const { texts, sections } = await roundTrip({
      ...options,
      items: [item('A', 'T-HEADING', 'note.md', 'See %% here.'), item('B', 'T-HEADING', 'note.md')],
    });
    expect(texts).toEqual({
      'note.md': '# A title\n\nSee \n\n# Note here.\n\n# B title\n\nB text.',
    });
    // An item titled 'Note here.' with no text compiles to the same file.
    const other = await roundTrip({
      ...options,
      items: [
        item('A', 'T-HEADING', 'note.md', 'See '),
        { ...item('N', 'T-HEADING', 'note.md', ''), title: 'Note here.' },
        item('B', 'T-HEADING', 'note.md'),
      ],
    });
    expect(other.texts).toEqual(texts);
    expect(sections).toEqual([
      [
        'note.md',
        [
          ['# A title\n\nSee ', HEADING],
          ['# Note here.', HEADING, 'ambiguous'],
          ['# B title\n\nB text.', HEADING, 'ambiguous'],
        ],
      ],
    ]);
  });

  it("takes no separator of the format's own when each section type's layout sets its own", async () => {
    const own = { useDefault: false, ...separators('Double') };
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-HEADING', 'own.md', `First.${PARA}Next:${PARA}Second.`)],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.separators = own;
        textSection.separators = own;
        format.separatorSettings.textSeparators = NEXT;
      },
    });
    const text = '# A title\n\nFirst.\nNext:\nSecond.';
    expect(texts).toEqual({ 'own.md': text });
    expect(sections).toEqual([['own.md', [[text, HEADING]]]]);
  });
});

describe('classifyFolder: late suffixes that a run can hold in more than one way', () => {
  it.each([
    ['two section types have one suffix', ['---', '---']],
    ['the suffixes build each other', ['-', '--']],
  ])('does work that grows with a run of dashes, not faster, where %s', async (_, late) => {
    const checks: number[] = [];
    for (const count of [500, 1000, 2000]) {
      const table = `| a |\n|${'-'.repeat(count)}|\n| b |`;
      const spied = vi.spyOn(String.prototype, 'startsWith');
      const { texts, sections } = await roundTrip({
        items: [item('A', 'T-HEADING', 'dashes.md', table.replaceAll('\n', PARA))],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          for (const [at, layout] of [heading, textSection].entries()) {
            layout.include = { titles: true, text: true };
            layout.prefix = undefined;
            layout.titles = {};
            layout.suffix = { document: field(late[at]!), afterSubdocs: true };
          }
        },
      });
      checks.push(spied.mock.calls.length);
      spied.mockRestore();
      expect(texts['dashes.md']).toContain('-'.repeat(count));
      expect(sections.map(([, found]) => found?.length)).toEqual([1]);
    }
    const [few, more, most] = checks;
    // Twice as many dashes add about twice the work. By their square, they would add four times.
    expect(most! - more!).toBeLessThan((more! - few!) * 3);
  });
});

/** Gives the Text Section section type As-Is, which writes the item's text alone. */
function asIsSection(settings: Parameters<NonNullable<FixtureOptions['compile']>>[0]): void {
  assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
}

describe('classifyFolder: section types', () => {
  it('gives each section every section type whose layout fits it, and none where no layout fits', async () => {
    const { texts, types } = await roundTrip(
      {
        items: [
          item('A', 'T-HEADING', 'heading.md'),
          item('B', 'T-SECTION', 'section.md'),
          item('C', 'T-SECTION', 'plain.md'),
        ],
      },
      // Outside the compile, a person takes the fence away from one file.
      { edited: (text, name) => (name === 'plain.md' ? 'C text.' : text) },
    );
    expect(texts['heading.md']).toBe('[A title]\nA text.');
    expect(types).toEqual({
      'heading.md': [HEADING],
      'plain.md': [{ by: 'no-fit' }],
      'section.md': [SECTION],
    });
  });

  it('gives every section type whose layout fits, where two section types take the same layout', async () => {
    const { types } = await roundTrip({
      items: [item('A', 'T-HEADING', 'one.md')],
      compile: (settings) => {
        assigned(settings)[1]!.layoutId = 'L-HEADING';
      },
    });
    expect(types).toEqual({ 'one.md': [ALIKE] });
  });

  it('fits a section with no marks to a section type with As-Is, or with no layout', async () => {
    const asIs = await roundTrip({
      items: [item('A', 'T-SECTION', 'one.md')],
      compile: asIsSection,
    });
    expect(asIs.texts).toEqual({ 'one.md': 'A text.' });
    expect(asIs.types).toEqual({
      'one.md': [{ by: 'format', sectionType: 'T-SECTION', layout: AS_IS_LAYOUT }],
    });
    const none = await roundTrip({
      items: [item('A', 'T-SECTION', 'one.md')],
      compile: (settings) => void assigned(settings).splice(1, 1),
    });
    expect(none.texts).toEqual({ 'one.md': 'A text.' });
    expect(none.types).toEqual({
      'one.md': [{ by: 'format', sectionType: 'T-SECTION' }],
    });
  });

  it('fits no section with text to a layout that writes titles alone', async () => {
    const { texts, sections } = await roundTrip({
      items: [item('A', 'T-SECTION', 'page.md')],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.include = { titles: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
      },
    });
    expect(texts).toEqual({ 'page.md': 'A text.' });
    expect(sections).toEqual([['page.md', [['A text.', SECTION]]]]);
  });

  it('gives every section type whose title fits, whatever the marks of each', async () => {
    const { texts, types } = await roundTrip({
      items: [item('A', 'T-HEADING', 'chapter.md'), item('B', 'T-SECTION', 'section.md')],
      format: (format) => {
        const { heading, textSection } = headingTitled(format);
        heading.titles = { prefix: { text: 'Chapter ' } };
        textSection.include = { titles: true, text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = {};
      },
    });
    expect(texts).toEqual({
      'chapter.md': '# Chapter A title\n\nA text.',
      'section.md': '# B title\n\nB text.',
    });
    expect(types).toEqual({
      'chapter.md': [ALIKE],
      'section.md': [{ by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' }],
    });
  });

  it("fits a title only to a heading of the layout's number of hashes, or else reads it as an untitled item's text", async () => {
    const { texts, types } = await roundTrip(
      {
        items: [
          item('A', 'T-HEADING', 'two.md'),
          item('B', 'T-HEADING', 'one.md'),
          item('C', 'T-SECTION', 'plain.md'),
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          heading.titles = { mmdHashCount: 2 };
          textSection.include = { titles: true, text: true };
          textSection.prefix = undefined;
          textSection.suffix = undefined;
          textSection.titles = { mmdHashCount: 0, prefix: { text: '[' }, suffix: { text: ']' } };
        },
      },
      // Outside the compile, a person takes a level away from one heading.
      { edited: (text) => text.replace('## B title', '# B title') },
    );
    expect(texts).toEqual({
      'one.md': '# B title\n\nB text.',
      'plain.md': '[C title]\nC text.',
      'two.md': '## A title\n\nA text.',
    });
    expect(types).toEqual({
      'one.md': [HEADING],
      'plain.md': [ALIKE],
      'two.md': [HEADING],
    });
  });

  it("reads a section's prefix before the title, or after it, and each block it writes", async () => {
    const { texts, types } = await roundTrip(
      {
        items: [
          item('A', 'T-HEADING', 'before.md'),
          item('B', 'T-SECTION', 'after.md'),
          item('C', 'T-SECTION', 'missing.md'),
        ],
        format: (format) => {
          const { heading, textSection } = headingTitled(format);
          heading.prefix = { document: field('Part\\\nOne\\\n\\\nNext\\\n\\\n') };
          textSection.include = { titles: true, text: true };
          textSection.titles = {};
          textSection.prefix = { document: field('See also'), afterTitle: true };
          textSection.suffix = undefined;
        },
      },
      // Outside the compile, a person changes the prefix in one file.
      { edited: (text, name) => (name === 'missing.md' ? text.replace('See', 'Other') : text) },
    );
    expect(texts).toEqual({
      'after.md': '# B title\n\nSee alsoB text.',
      'before.md': 'Part\nOne\n\nNext\n\n# A title\n\nA text.',
      'missing.md': '# C title\n\nOther alsoC text.',
    });
    expect(types).toEqual({
      'after.md': [SECTION],
      'before.md': [HEADING],
      'missing.md': [{ by: 'no-fit' }],
    });
  });

  it('gives each file the section type of the rules that match it, before the format', async () => {
    const fronts: Record<string, string> = {
      'guide.md': '---\nkind: guide\n---\n',
      'clash.md': '---\ntag: x\n---\n',
    };
    const code = ['```sh', 'run', '```'].join(PARA);
    const { texts, types, rules } = await roundTrip(
      {
        items: [
          item('R', 'T-HEADING', 'reference/api.md'),
          item('G', 'T-SECTION', 'guide.md', code),
          item('C', 'T-HEADING', 'clash.md'),
          item('P', 'T-SECTION', 'plain.md'),
        ],
        format: (format) => void headingTitled(format),
        compile: asIsSection,
      },
      {
        // Outside the compile, a person gives two files front matter.
        edited: (text, name) => `${fronts[name] ?? ''}${text}`,
        prepared: withRules({
          reference: { match: 'path', pattern: 'reference/*.md', sectionType: 'T-SECTION' },
          code: { match: 'shape', shape: ['code'], sectionType: 'T-HEADING' },
          heading: { match: 'shape', shape: ['h1', 'text'], sectionType: 'T-SECTION' },
          guide: { match: 'front-matter', field: 'kind', value: 'guide', sectionType: 'T-HEADING' },
          tagged: { match: 'front-matter', field: 'tag', sectionType: 'T-HEADING' },
        }),
      },
    );
    expect(texts).toEqual({
      'clash.md': '---\ntag: x\n---\n# C title\n\nC text.',
      'guide.md': '---\nkind: guide\n---\n```sh\nrun\n```',
      'plain.md': 'P text.',
      'reference/api.md': '# R title\n\nR text.',
    });
    expect(types).toEqual({
      'clash.md': [{ by: 'rules-disagree', rules: ['heading', 'tagged'] }],
      'guide.md': [{ by: 'rules', sectionType: 'T-HEADING', rules: ['code', 'guide'] }],
      'plain.md': [ALIKE],
      'reference/api.md': [
        { by: 'rules', sectionType: 'T-SECTION', rules: ['heading', 'reference'] },
      ],
    });
    expect(rules).toEqual([
      [
        'clash.md',
        [
          { rule: 'heading', won: false },
          { rule: 'tagged', won: false },
        ],
      ],
      [
        'guide.md',
        [
          { rule: 'code', won: true },
          { rule: 'guide', won: true },
        ],
      ],
      ['plain.md', []],
      [
        'reference/api.md',
        [
          { rule: 'heading', won: true },
          { rule: 'reference', won: true },
        ],
      ],
    ]);
  });

  it('lets the rules win over the format, and gives no section type or style where they disagree', async () => {
    const quoted = `<$Scr_Ps::0>quoted<!$Scr_Ps::0>`;
    const { texts, types, constructs } = await roundTrip(
      {
        items: [
          item('A', 'T-HEADING', 'heading.md'),
          { ...item('Q', 'T-SECTION', 'quote.md', quoted), styles: [STYLES.blockQuote] },
        ],
        compile: asIsSection,
      },
      {
        prepared: withRules({
          section: { match: 'path', pattern: 'heading.md', sectionType: 'T-SECTION' },
          other: { match: 'path', pattern: 'quote.md', sectionType: 'T-SECTION' },
          heading: { match: 'path', pattern: 'quote.md', sectionType: 'T-HEADING' },
          aside: { match: 'prefix', text: '> ', style: 'Aside' },
          note: { match: 'prefix', text: '> ', style: 'Note' },
        }),
      },
    );
    expect(texts).toEqual({ 'heading.md': '[A title]\nA text.', 'quote.md': '> quoted' });
    expect(types).toEqual({
      'heading.md': [{ by: 'rules', sectionType: 'T-SECTION', rules: ['section'] }],
      'quote.md': [{ by: 'rules-disagree', rules: ['heading', 'other'] }],
    });
    expect(constructs['quote.md']).toEqual([
      ['paragraph', 'quoted', { by: 'rules-disagree', rules: ['aside', 'note'] }],
    ]);
  });
});
