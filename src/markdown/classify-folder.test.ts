import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { off, orderedAs, orderWith, toolFor, withRules } from '../../test/compile-orders.ts';
import type { CompileStep } from '../compile/compile-order.ts';
import { layoutStepId } from '../steps/scrivener-steps.ts';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureFiles, FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { assigned, layouts, titled } from '../../test/compile-project.ts';
import { codeSpan, PARA } from '../../test/rtf-builder.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { settingStop } from '../compile/register/setting-stop.ts';
import { markdownText } from './markdown-files.ts';
import { classifyFile, classifyFolder, folderReading } from './classify-folder.ts';
import { naming } from './file-naming.ts';
import type { FolderClassification } from './classify-folder.ts';
import { classifyRulesSchema } from './classify-rules.ts';
import type { ClassifyRules } from './classify-rules.ts';
import { styleRoles } from './style-mapping.ts';

/** The folder of Markdown files beside the project, in its files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'markdown');

/** A project with a folder of Markdown files in its files in memory. */
async function withFolder(held: Record<string, string>, options: Partial<FixtureOptions> = {}) {
  const project = fixtureFiles({ items: [], ...options });
  for (const [file, text] of Object.entries(held)) {
    await project.files.writeAll([[path.join(ROOT, file), textBytes(text)]]);
  }
  return project;
}

/** The project's model, with its fixture format. */
const modelOf = async ({ dir, files }: FixtureFiles) => readModel(await openInMemory(dir, files));

/** A paragraph of a style, by the style's number in the item's `styles`. */
const styled = (index: number, text: string) => `<$Scr_Ps::${index}>${text}<!$Scr_Ps::${index}>`;

/** Gives the Text Section section type As-Is, which writes the item's text alone. */
const AS_IS: Partial<FixtureOptions> = {
  compile: (settings) => {
    assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
  },
};

/**
 * Compiles a project whose one item, of the Text Section section type, goes to `one.md`, and puts
 * the file in the folder, with Markdown that a person adds after it outside the compile. Gives the
 * model and the file's text.
 */
async function compiledFolder(item: ItemSpec, options: Partial<FixtureOptions> = {}, added = '') {
  const project = fixtureFiles({
    items: [
      { id: 'A', title: 'One', section: 'T-SECTION', custom: { targetfile: 'one.md' }, ...item },
    ],
    ...options,
  });
  const model = await modelOf(project);
  const [compiled] = (await compileFiles(model, 'targetfile')).files;
  const text = compiled!.text + added;
  await project.files.writeAll([[path.join(ROOT, compiled!.name), textBytes(text)]]);
  return { model, text };
}

/** The Marked style's paragraph, with a replacement that writes `¦ ` for its `| `. */
const MARKED_REPLACED = {
  item: { text: styled(0, 'marked'), styles: [STYLES.marked] },
  options: {
    compile: (settings) => {
      AS_IS.compile!(settings);
      settings.projectSettings.replacements = [{ replace: '| ', with: '¦ ' }];
    },
  } satisfies Partial<FixtureOptions>,
};

/**
 * The folder, or one file in it, classified. Rules go into the Source step of the model's
 * order.
 */
async function classified(
  model: ScrivenerModel,
  rules: ClassifyRules = {},
  source = ROOT,
): Promise<FolderClassification> {
  if (Object.keys(rules).length > 0) {
    model.order = await orderWith(model, withRules(rules));
  }
  return await classifyFolder(model, source, styleRoles(model.project));
}

/** Each construct of a file: its kind, its Markdown, and its style. */
function constructsOf({ files }: FolderClassification, text: string, file = 'one.md') {
  const found = files.find((each) => each.file === file)!;
  return found.constructs.map(({ kind, place, style }) => [
    kind,
    text.slice(place.start, place.end),
    style,
  ]);
}

/**
 * The section type that each file's section takes, by the file's path. A file of several
 * sections gives each one's section type, and says which start is ambiguous.
 */
const typesOf = ({ files }: FolderClassification) =>
  Object.fromEntries(
    files.map(({ file, sections }) => [
      file,
      sections.length === 1
        ? sections[0]!.sectionType
        : sections.map(({ sectionType, ambiguous }) => ({
            ...sectionType,
            ...(ambiguous ? { ambiguous } : {}),
          })),
    ]),
  );

describe('classifyFolder: files', () => {
  it('takes each Markdown file of the folder and its folders, in name order, by its path from the folder', async () => {
    const model = await modelOf(
      await withFolder({ 'b.md': 'b\n', 'a/c.md': 'c\n', 'a/skip.txt': 'no', 'd.md': 'd\n' }),
    );
    expect((await classified(model)).files.map(({ file }) => file)).toEqual([
      'a/c.md',
      'b.md',
      'd.md',
    ]);
  });

  it('takes one file, by its name', async () => {
    const model = await modelOf(await withFolder({ 'one.md': 'text\n', 'two.md': 'text\n' }));
    const { files } = await classified(model, {}, path.join(ROOT, 'two.md'));
    expect(files.map(({ file }) => file)).toEqual(['two.md']);
  });

  it('gives the same result each time for the same files and rules', async () => {
    const { model, text } = await compiledFolder(
      {
        text: `${styled(0, 'One')}${PARA}${styled(1, 'quote')}`,
        styles: [STYLES.heading, STYLES.blockQuote],
      },
      AS_IS,
    );
    expect(text).toBe('# One\n> quote');
    // A file that a person adds to the folder, which no item's TargetFile names.
    await model.project.files.writeAll([[path.join(ROOT, 'two.md'), textBytes('text\n')]]);
    const rules: ClassifyRules = { note: { match: 'prefix', text: '> ', style: 'Note' } };
    expect(await classified(model, rules)).toEqual(await classified(model, rules));
  });
});

describe('classifyFolder: styles', () => {
  // Markdown that a person writes after the compiled text, which no style writes.
  const foreign = [
    '',
    '',
    'Plain with `code`, **bold** and *italic*.',
    '',
    '* item',
    '  * nested',
    '',
    '1. first',
    '',
    '```ts',
    'let x;',
    '```',
    '',
    'Then.',
    '',
    '| a | b |',
    '| - | - |',
    '| 1 | 2 |',
    '',
    '<div>raw</div>',
    '',
    '***',
    '',
  ].join('\n');

  it('gives each construct the style whose text starts its line, else the one its Markdown means', async () => {
    const { model, text } = await compiledFolder(
      {
        text: [styled(0, 'Title'), styled(1, 'quoted'), styled(2, 'marked')].join(PARA + PARA),
        styles: [STYLES.heading, STYLES.blockQuote, STYLES.marked],
      },
      AS_IS,
      foreign,
    );
    expect(text.startsWith('# Title\n\n> quoted\n\n| marked\n\nPlain')).toBe(true);
    expect(constructsOf(await classified(model), text)).toEqual([
      ['heading', '# Title', { by: 'format', style: 'Heading 1' }],
      ['paragraph', 'quoted', { by: 'format', style: 'Block Quote' }],
      ['paragraph', '| marked', { by: 'format', style: 'Marked' }],
      ['paragraph', 'Plain with `code`, **bold** and *italic*.', { by: 'markdown' }],
      ['inlineCode', '`code`', { by: 'markdown', style: 'Code Span' }],
      ['strong', '**bold**', { by: 'markdown' }],
      ['emphasis', '*italic*', { by: 'markdown' }],
      ['paragraph', 'item', { by: 'markdown' }],
      ['paragraph', 'nested', { by: 'markdown' }],
      ['paragraph', 'first', { by: 'markdown' }],
      ['code', '```ts\nlet x;\n```', { by: 'markdown', style: 'Code Block ts' }],
      ['paragraph', 'Then.', { by: 'markdown' }],
      ['table', '| a | b |\n| - | - |\n| 1 | 2 |', { by: 'markdown' }],
      ['html', '<div>raw</div>', { by: 'raw' }],
      ['thematicBreak', '***', { by: 'raw' }],
    ]);
  });

  it('gives a code fence with no language the code style', async () => {
    // The fixture's Code Block style writes no fence, so a fence is Markdown that no compile wrote.
    const fence = '```\nlet x;\n```\n';
    const model = await modelOf(await withFolder({ 'one.md': fence }));
    expect(constructsOf(await classified(model), fence)).toEqual([
      ['code', '```\nlet x;\n```', { by: 'markdown', style: 'Code Block' }],
    ]);
  });

  it("gives a construct with no place in a project the format's raw markup style", async () => {
    const model = await modelOf(
      await withFolder(
        { 'one.md': '<div>raw</div>\n' },
        {
          format: (format) => {
            format.styles!.push(
              { name: 'Fenced', id: 'F-FENCED', type: 'Para', rawMarkup: true, prefix: '~' },
              { name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true },
            );
          },
        },
      ),
    );
    const result = await classified(model);
    expect(result.rawStyle).toBe('Raw');
    expect(constructsOf(result, '<div>raw</div>\n')).toEqual([
      ['html', '<div>raw</div>', { by: 'raw', style: 'Raw' }],
    ]);
  });

  it('gives a style by the prefix rule with the longest text, before the format, and lists the rules', async () => {
    const note = '> **Note:** read this\n\n> **Note** plain\n\n<aside>side</aside>\n';
    const model = await modelOf(await withFolder({ 'one.md': note }));
    const result = await classified(model, {
      quote: { match: 'prefix', text: '> ', style: 'Aside' },
      note: { match: 'prefix', text: '> **Note:** ', style: 'Note' },
      aside: { match: 'prefix', text: '<aside>', style: 'Aside' },
      lost: { match: 'prefix', text: '> **Note:', style: 'Aside' },
      unused: { match: 'prefix', text: '%%', style: 'Aside' },
    });
    expect(constructsOf(result, note)).toEqual([
      ['paragraph', '**Note:** read this', { by: 'rules', style: 'Note', rules: ['note'] }],
      ['strong', '**Note:**', { by: 'markdown' }],
      ['paragraph', '**Note** plain', { by: 'rules', style: 'Aside', rules: ['quote'] }],
      ['strong', '**Note**', { by: 'markdown' }],
      ['html', '<aside>side</aside>', { by: 'rules', style: 'Aside', rules: ['aside'] }],
    ]);
    expect(result.files[0]!.rules).toEqual([
      { rule: 'aside', won: true },
      { rule: 'lost', won: false },
      { rule: 'note', won: true },
      { rule: 'quote', won: true },
    ]);
  });

  it('gives no style where the prefix rules with the longest text disagree', async () => {
    const model = await modelOf(await withFolder({ 'one.md': '!! text\n' }));
    const result = await classified(model, {
      one: { match: 'prefix', text: '!! ', style: 'Warning' },
      two: { match: 'prefix', text: '!! ', style: 'Danger' },
    });
    expect(constructsOf(result, '!! text\n')).toEqual([
      ['paragraph', '!! text', { by: 'rules-disagree', rules: ['one', 'two'] }],
    ]);
    expect(result.files[0]!.rules).toEqual([
      { rule: 'one', won: false },
      { rule: 'two', won: false },
    ]);
  });

  it('gives a run of text the character style whose text stands around it, the replacements run back', async () => {
    const options: Partial<FixtureOptions> = {
      ...AS_IS,
      format: (format) => {
        format.styles!.push(
          { name: 'Key', id: 'F-KEY', type: 'Char', prefix: '<<', suffix: '>>' },
          { name: 'Open', id: 'F-OPEN', type: 'Char', prefix: '~' },
        );
      },
      compile: (settings) => {
        AS_IS.compile!(settings);
        settings.projectSettings.replacements = [{ replace: '<<', with: '%%' }];
      },
    };
    const { model, text } = await compiledFolder(
      { text: 'Hold %%Ctrl>> and ~C then <<C' },
      options,
    );
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', 'Hold %%Ctrl>> and ~C then %%C', { by: 'markdown' }],
      ['text', '%%Ctrl>>', { by: 'format', style: 'Key' }],
    ]);
  });

  it('leaves out a run of a character style whose edge falls inside a replacement', async () => {
    const options: Partial<FixtureOptions> = {
      ...AS_IS,
      format: (format) => {
        format.styles!.push({ name: 'Key', id: 'F-KEY', type: 'Char', prefix: '<<', suffix: '>>' });
      },
      compile: (settings) => {
        AS_IS.compile!(settings);
        settings.projectSettings.replacements = [{ replace: '>> ', with: '}} ' }];
      },
    };
    const { model, text } = await compiledFolder({ text: 'Hold <<Ctrl>> now' }, options);
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', 'Hold <<Ctrl}} now', { by: 'markdown' }],
    ]);
  });

  it('runs the replacements back before it reads the text that a style writes', async () => {
    const { model, text } = await compiledFolder(MARKED_REPLACED.item, MARKED_REPLACED.options);
    expect(text).toBe('¦ marked');
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', '¦ marked', { by: 'format', style: 'Marked' }],
    ]);
  });

  it('says where the own text of a construct starts, after the text that gave its style', async () => {
    const { model, text } = await compiledFolder(MARKED_REPLACED.item, MARKED_REPLACED.options);
    const [replaced] = (await classified(model)).files[0]!.constructs;
    expect(text.slice(replaced!.textFrom)).toBe('marked');
    const note = '| read this\n\n<aside>side</aside>\n\n```\nx\n```\n\nplain\n';
    const ruled = await modelOf(await withFolder({ 'one.md': note }));
    const { constructs, problems } = (
      await classified(ruled, {
        mark: { match: 'prefix', text: '| ', style: 'Marked' },
        aside: { match: 'prefix', text: '<aside>', style: 'Marked' },
        code: { match: 'prefix', text: '```', style: 'Marked' },
      })
    ).files[0]!;
    expect(
      constructs.map(({ kind, textFrom }) => [kind, textFrom && note.slice(textFrom)]),
    ).toEqual([
      ['paragraph', 'read this\n\n<aside>side</aside>\n\n```\nx\n```\n\nplain\n'],
      ['html', undefined],
      ['code', undefined],
      ['paragraph', undefined],
    ]);
    // The Marked style writes "| ", so a rule's other text stays, and the review says so.
    expect(problems).toEqual([
      'The prefix rule aside gives the style Marked, which writes "| " before its text, not "<aside>". So "<aside>" stays in the text.',
    ]);
  });

  it('stops the ingest where a replacement runs across the end of the text that a style writes', async () => {
    const { model } = await compiledFolder(
      { text: styled(0, 'marked'), styles: [STYLES.marked] },
      {
        compile: (settings) => {
          settings.projectSettings.replacements = [{ replace: '| m', with: 'Q' }];
        },
      },
    );
    expect((await classified(model)).files[0]!.stops).toEqual([
      'A replacement runs across the end of "| ", which the style Marked writes, in "Qarked". So the ingest can\'t tell that text from the paragraph\'s own.',
    ]);
  });

  it("stops the ingest where a replacement runs across an edge of a layout's text", async () => {
    const { model } = await compiledFolder(
      { text: 'Body.' },
      {
        compile: (settings) => {
          settings.projectSettings.replacements = [{ replace: '\n\nB', with: 'Z' }];
        },
      },
    );
    const [file] = (await classified(model)).files;
    expect(file!.sections[0]!.text).toBeUndefined();
    expect(file!.stops).toEqual([
      "A replacement runs across an edge of the text that the layout writes in section 1 of one.md. So the ingest can't tell that text from the item's own.",
    ]);
  });

  it('takes the title run back where a replacement runs across its edge', async () => {
    const { model, text } = await compiledFolder(
      { section: 'T-HEADING', text: 'Body.' },
      {
        compile: (settings) => {
          settings.projectSettings.replacements = [{ replace: '# O', with: 'Q' }];
        },
        format: (format) => {
          const { heading } = layouts(format);
          heading.include = { titles: true, text: true };
          heading.prefix = undefined;
        },
      },
    );
    expect(text).toMatch(/^Qne/);
    expect((await classified(model)).files[0]!.sections[0]!.title).toBe('One');
  });

  it('takes one section type where more than one fits alike, with the title that its layout writes', async () => {
    const model = await modelOf(
      await withFolder(
        { 'one.md': '# One\n\nBody.\n' },
        {
          ...AS_IS,
          format: (format) => {
            const { heading } = layouts(format);
            heading.include = { titles: true, text: true };
            heading.prefix = undefined;
          },
        },
      ),
    );
    const { levels } = model.project.sectionTypes;
    levels.files = ['T-HEADING'];
    levels.containers = ['T-HEADING'];
    const [alike] = (await classified(model)).files[0]!.sections;
    const type = { by: 'layouts-alike', sectionType: 'T-HEADING' };
    expect(alike).toMatchObject({ sectionType: { ...type, isByPlace: true }, title: 'One' });
    levels.containers = ['T-SECTION'];
    const [apart] = (await classified(model)).files[0]!.sections;
    expect(apart).toMatchObject({ sectionType: { ...type, isByPlace: false }, title: 'One' });
    levels.files = ['T-GONE'];
    levels.containers = ['T-GONE'];
    const [first] = (await classified(model)).files[0]!.sections;
    expect(first).toMatchObject({ sectionType: { ...type, isByPlace: false }, title: 'One' });
  });

  it('takes a title where the rules disagree only if each layout that the item can take gives it', async () => {
    const text = '# One\n\nBody.\n';
    const model = await modelOf(
      await withFolder(
        { 'one.md': text },
        {
          ...AS_IS,
          format: (format) => {
            const { heading } = layouts(format);
            heading.include = { titles: true, text: true };
            heading.prefix = undefined;
          },
        },
      ),
    );
    const { levels } = model.project.sectionTypes;
    const rule = { match: 'path', pattern: '*.md' } as const;
    const rules: ClassifyRules = {
      a: { ...rule, sectionType: 'T-HEADING' },
      b: { ...rule, sectionType: 'T-SECTION' },
    };
    levels.files = ['T-HEADING'];
    levels.containers = ['T-HEADING'];
    const [alike] = (await classified(model, rules)).files[0]!.sections;
    expect(alike).toMatchObject({ sectionType: { by: 'rules-disagree' }, title: 'One' });
    levels.containers = ['T-SECTION'];
    const [apart] = (await classified(model, rules)).files[0]!.sections;
    expect(apart).toMatchObject({ text: { start: 0, end: apart!.place.end } });
    expect(apart).not.toHaveProperty('title');
  });

  it('gives no character style to text that only code holds', async () => {
    const markdown = 'Press `<<Ctrl>>` or <<Alt>>';
    const model = await modelOf(
      await withFolder(
        { 'one.md': markdown },
        {
          format: (format) => {
            format.styles!.push({
              name: 'Key',
              id: 'F-KEY',
              type: 'Char',
              prefix: '<<',
              suffix: '>>',
            });
          },
        },
      ),
    );
    const runs = constructsOf(await classified(model), markdown).filter(
      ([kind]) => kind === 'text',
    );
    expect(runs).toEqual([['text', '<<Alt>>', { by: 'format', style: 'Key' }]]);
  });

  it('runs back no replacement of a step that is off', async () => {
    const { model, text } = await compiledFolder(MARKED_REPLACED.item, MARKED_REPLACED.options);
    model.order = { steps: off('project-replacements')(await orderedAs(model)) };
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', '¦ marked', { by: 'markdown' }],
    ]);
  });

  it('gives the places in the file, after its front matter', async () => {
    const { model, text } = await compiledFolder(
      { text: styled(0, 'One'), styles: [STYLES.heading] },
      AS_IS,
    );
    // Front matter that a person adds before the compiled text.
    const markdown = `---\ntitle: One\n---\n${text}`;
    await model.project.files.writeAll([[path.join(ROOT, 'one.md'), textBytes(markdown)]]);
    expect(constructsOf(await classified(model), markdown)).toEqual([
      ['heading', '# One', { by: 'format', style: 'Heading 1' }],
    ]);
  });

  it('gives each place in the text with no byte-order mark, and with line feeds alone', async () => {
    const { model, text } = await compiledFolder(
      { text: styled(0, 'One'), styles: [STYLES.heading] },
      AS_IS,
    );
    const markdown = `\uFEFF${text}\r\n\r\nText.`;
    await model.project.files.writeAll([[path.join(ROOT, 'one.md'), textBytes(markdown)]]);
    expect(constructsOf(await classified(model), markdownText(markdown))).toEqual([
      ['heading', '# One', { by: 'format', style: 'Heading 1' }],
      ['paragraph', 'Text.', { by: 'markdown' }],
    ]);
  });
});

/** Titles as headings by the item's level, and no prefix or suffix of the Text Section layout. */
const HEADINGS: Partial<FixtureOptions> = {
  format: (format) => {
    titled(false)(format);
    const { textSection } = layouts(format);
    textSection.prefix = undefined;
    textSection.suffix = undefined;
  },
};

/** Each section of a file: its section type, title and level, and its item's own text. */
function sectionsOf({ files }: FolderClassification, text: string) {
  return files[0]!.sections.map(({ sectionType, title, level, text: own }) => ({
    sectionType,
    title,
    level,
    own: own && text.slice(own.start, own.end),
  }));
}

describe('classifyFolder: what each section gives its item', () => {
  it("gives each section the title and level that its layout writes, and the item's own text", async () => {
    const text = '# Alpha\n\nFirst.\n\n## Beta\n\nSecond.';
    const model = await modelOf(await withFolder({ 'one.md': text }, HEADINGS));
    const type = { by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' };
    expect(sectionsOf(await classified(model), text)).toEqual([
      { sectionType: type, title: 'Alpha', level: 1, own: 'First.' },
      { sectionType: type, title: 'Beta', level: 2, own: 'Second.' },
    ]);
  });

  it("reads the title by a layout that fits where the rules' section type's layout does not", async () => {
    const text = '# Alpha\n\nFirst.';
    const model = await modelOf(await withFolder({ 'one.md': text }, HEADINGS));
    const rules: ClassifyRules = {
      all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' },
    };
    expect(sectionsOf(await classified(model, rules), text)).toEqual([
      {
        sectionType: { by: 'rules', sectionType: 'T-HEADING', rules: ['all'] },
        title: 'Alpha',
        level: 1,
        own: 'First.',
      },
    ]);
  });

  it("gives the file's own front matter the section type whose layout writes it as it stands", async () => {
    const text = '---\ntitle: One\n---\n\nFirst.';
    const model = await modelOf(await withFolder({ 'one.md': text }, AS_IS));
    const [file] = (await classified(model)).files;
    expect(file!.frontMatter).toEqual({ place: { start: 0, end: 19 }, sectionType: 'T-SECTION' });
    expect(file!.sections.map(({ place }) => text.slice(place.start, place.end))).toEqual([
      'First.',
    ]);
  });
});

describe('classifyFolder: section types by rules', () => {
  it('matches a front matter field that holds a list by its key, and lists front matter that is not YAML', async () => {
    const model = await modelOf(
      await withFolder({
        'tagged.md': '---\ntags:\n  - api\n---\ntext\n',
        'broken.md': '---\ntags: [open\n---\ntext\n',
      }),
    );
    const result = await classified(model, {
      tagged: { match: 'front-matter', field: 'tags', sectionType: 'T-SECTION' },
      api: { match: 'front-matter', field: 'tags', value: 'api', sectionType: 'T-HEADING' },
    });
    expect(typesOf(result)).toEqual({
      'broken.md': { by: 'no-fit' },
      'tagged.md': { by: 'rules', sectionType: 'T-SECTION', rules: ['tagged'] },
    });
    const problems = Object.fromEntries(
      result.files.map(({ file, problems: each }) => [file, each]),
    );
    expect(problems['tagged.md']).toEqual([]);
    expect(problems['broken.md']).toEqual([
      'Flow sequence in block collection must be sufficiently indented and end with a ] at line 2, column 12:\n\ntags: [open\n           ^\n',
    ]);
  });

  it('reads a run of text blocks as one part of the shape, and leaves out definitions', async () => {
    const markdown = '# One\n\nText.\n\n> Quote\n\n[a]: https://example.com\n\n* list\n';
    const model = await modelOf(await withFolder({ 'one.md': markdown }));
    const result = await classified(model, {
      shape: { match: 'shape', shape: ['h1', 'text'], sectionType: 'T-SECTION' },
    });
    expect(typesOf(result)['one.md']).toEqual({
      by: 'rules',
      sectionType: 'T-SECTION',
      rules: ['shape'],
    });
  });
});

/** Gives the model Scrivener's order with a change to its steps. */
async function changeOrder(
  model: ScrivenerModel,
  change: (steps: CompileStep[]) => CompileStep[],
): Promise<void> {
  model.order = { steps: change(await orderedAs(model)) };
}

/** A project whose Draft holds an item of T-SECTION, so its order has that layout's step. */
const IN_USE: Partial<FixtureOptions> = { items: [{ id: 'A', title: 'one', text: 'x' }] };

describe('classifyFolder: what runs back', () => {
  it.each([
    ['turns off', off('styles')],
    ['puts a tool in place of', toolFor('styles')],
  ])('reads no style by its text when the order %s the styles', async (_, change) => {
    const { model, text } = await compiledFolder(
      { text: styled(0, 'marked'), styles: [STYLES.marked] },
      AS_IS,
    );
    await changeOrder(model, change);
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', '| marked', { by: 'markdown' }],
    ]);
  });

  it("reads no marks of a section type's layout when a tool stands in for its step", async () => {
    // What the tool wrote, which no compile setting gives.
    const model = await modelOf(
      await withFolder({ 'one.md': '::: {file="one.md"}\n\nText.\n' }, IN_USE),
    );
    await changeOrder(model, toolFor(layoutStepId('T-SECTION')));
    expect(typesOf(await classified(model))).toEqual({
      'one.md': { by: 'format', sectionType: 'T-SECTION' },
    });
  });

  it('runs back no replacement of a step that a tool stands in for', async () => {
    const { model, text } = await compiledFolder(MARKED_REPLACED.item, MARKED_REPLACED.options);
    await changeOrder(model, toolFor('project-replacements'));
    expect(constructsOf(await classified(model), text)).toEqual([
      ['paragraph', '¦ marked', { by: 'markdown' }],
    ]);
  });

  it('reads no style whose text a character style writes too', async () => {
    const { model, text: line } = await compiledFolder(
      { text: `${codeSpan(0, 'code')} after`, styles: [STYLES.codeSpan] },
      {
        ...AS_IS,
        format: (format) => {
          format.styles!.push({ name: 'Tick', id: 'F-TICK', type: 'Para', prefix: '`' });
        },
      },
    );
    expect(line).toBe('`code` after');
    expect(constructsOf(await classified(model), line)[0]).toEqual([
      'paragraph',
      '`code` after',
      { by: 'markdown' },
    ]);
  });

  it('refuses a layout that the format lacks where an item takes it, as the compile does', async () => {
    const { model } = await compiledFolder({ text: 'Text.' });
    model.assignment.layouts.set('T-SECTION', 'L-GONE');
    const refused = settingStop(
      'section-types/layout',
      'the section layout L-GONE, which the format does not hold',
      "Give the section type one of the format's own layouts, with `scriv-tools format assign`",
    );
    await expect(() => compileFiles(model, 'targetfile')).rejects.toThrow(refused);
    await expect(classified(model)).rejects.toThrow(refused);
  });

  it('leaves out a section type that no item takes, whose layout the format lacks', async () => {
    const { model, text } = await compiledFolder({ text: 'Text.' });
    model.assignment.layouts.set('T-HEADING', 'L-GONE');
    expect((await compileFiles(model, 'targetfile')).files[0]!.text).toBe(text);
    expect(typesOf(await classified(model))).toEqual({
      'one.md': { by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' },
    });
  });

  it('reads a thematic break and a heading at the top as Markdown, not front matter', async () => {
    const text = '---\n\nIntro\n---\n';
    const model = await modelOf(await withFolder({ 'one.md': text }));
    const result = await classified(model);
    expect(constructsOf(result, text)).toEqual([
      ['thematicBreak', '---', { by: 'raw' }],
      ['heading', 'Intro\n---', { by: 'markdown', style: 'Heading 2' }],
    ]);
    expect(result.files[0]!.problems).toEqual([]);
  });
});

describe('classifyRulesSchema', () => {
  it('refuses a rule ID that looks like a whole number, which would change the order of the rules', () => {
    const rule = { match: 'path', pattern: '*.md', sectionType: 'T-SECTION' };
    expect(classifyRulesSchema.safeParse({ guide: rule }).success).toBe(true);
    expect(classifyRulesSchema.safeParse({ '12': rule }).success).toBe(false);
  });
});

const STOP = new Error('It does not read.');

/** Work on a file that stops. */
function stops(): never {
  throw STOP;
}

/** Work on a file that stops with no error, as a library can. */
function throwsWords(): never {
  // oxlint-disable-next-line typescript/only-throw-error -- a library can throw any value.
  throw 'words';
}

describe('naming', () => {
  it('names the file in what stops the work on it', () => {
    const named = new Error('a.md: It does not read.', { cause: STOP });
    expect(() => naming('a.md', stops)).toThrow(named);
    expect(() => naming('a.md', throwsWords)).toThrow('a.md: words');
  });
});

describe('classifyFolder: footnotes', () => {
  const rules: ClassifyRules = { mark: { match: 'prefix', text: '!! ', style: 'Marked' } };
  const stylesOf = async (text: string) => {
    const model = await modelOf(await withFolder({ 'one.md': text }));
    const { reading } = await folderReading(model, styleRoles(model.project));
    return classifyFile({ ...reading, rules }, 'one.md', text).constructs.flatMap(
      ({ kind, style }) => (kind === 'footnoteReference' ? [] : [style.by]),
    );
  };

  it("keeps a block in a rule's style where the project keeps its footnote", async () => {
    expect(await stylesOf('!! a[^n]  \nb\n\n[^n]: Note.\n')).toEqual(['rules']);
  });

  it('takes a footnote in raw, with each block that refers to it, where one of them is raw', async () => {
    const text = '!! a[^n]  \nb\n\nc[^n]  \nd\n\ne[^n]\n\n[^n]: Note.\n';
    expect(await stylesOf(text)).toEqual(['raw', 'raw', 'raw', 'raw']);
  });
});
