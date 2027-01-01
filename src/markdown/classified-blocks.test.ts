import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { spaced } from '../../test/round-trip.ts';
import { SPACED_RAW } from '../../test/spaced-raw.ts';
import { orderWith, withRules } from '../../test/compile-orders.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureFiles, FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { assigned, withTargetFile } from '../../test/compile-project.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { compileWriting } from './compile-writing.ts';
import { classifyFolder, folderReading } from './classify-folder.ts';
import { heldChange } from './held-changes.ts';
import { emptyLinesLeft, endsOf } from './held-lines.ts';
import type { ClassifyRules } from './classify-rules.ts';
import { ingestMarkdown } from './ingest.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { plainText } from '../compare/text-compare.ts';
import { styleRoles } from './style-mapping.ts';
import { NO_HTML } from './markdown-refusals.ts';

/** The folder of Markdown files beside the project, in its files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'markdown');

/** A format style that the compile writes as it stands: the raw markup style. */
const RAW = { name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true };

/**
 * A project with a TargetFile field and no item yet, whose Text Section section type takes As-Is,
 * with `one.md` in the folder beside it.
 */
async function withFile(
  markdown: string,
  options: Partial<FixtureOptions> = {},
): Promise<FixtureFiles> {
  const project = fixtureFiles({
    items: [],
    scrivx: withTargetFile,
    compile: (settings) => {
      assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
    },
    ...options,
  });
  await project.files.writeAll([[path.join(ROOT, 'one.md'), textBytes(markdown)]]);
  return project;
}

/** The project as its files hold it now, with its fixture format. */
const modelOf = async ({ dir, files }: FixtureFiles) => readModel(await openInMemory(dir, files));

/**
 * Classifies the folder with the rules, and takes it in under the Draft by the TargetFile field
 * with the classification. Gives the ingest's problems.
 */
async function ingested(project: FixtureFiles, rules: ClassifyRules = {}): Promise<string[]> {
  const model = await modelOf(project);
  if (Object.keys(rules).length > 0) {
    model.order = await orderWith(model, withRules(rules));
  }
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const draft = findItem(indexBinder(editing.project.binder), 'DRAFT');
  const roles = styleRoles(editing.project);
  const result = await ingestMarkdown(editing, draft, ROOT, roles, 'targetfile', {
    classification,
    model,
  });
  if (result.problems.length === 0) {
    await saveProject(editing.project, {
      documents: await applyEdits(editing.project, editing.documents.promises, result.edits),
    });
  }
  return result.problems;
}

/** The style and text of each paragraph of the Draft's first item. */
async function paragraphsOf({ dir, files }: FixtureFiles) {
  const { project, documents } = await readForEditing(await openInMemory(dir, files));
  const [item] = findItem(indexBinder(project.binder), 'DRAFT').children;
  return readParagraphs(project, await documents.promises.text(item!.id)).map(({ style, text }) => [
    style,
    plainText(text),
  ]);
}

/** The text that the compile writes to `one.md`. */
const compiledOne = async (project: FixtureFiles) =>
  (await compileFiles(await modelOf(project), 'targetfile')).files[0]!.text;

describe('ingestMarkdown with a classification', () => {
  it("gives each paragraph its format's style, without the text that the style writes", async () => {
    const project = await withFile('| marked\n\n> quoted\n\nplain');
    expect(await ingested(project)).toEqual([]);
    // The fixture's format writes each paragraph on a line of its own.
    expect(await compiledOne(project)).toBe('| marked\n> quoted\nplain');
  });

  it('gives a run of text its character style, without the text that the style writes', async () => {
    const project = await withFile(
      'Hold <<Ctrl>> now\n\n| Press [<<Alt>>](https://example.com) then',
      {
        styles: [{ name: 'Key', id: 'S-KEY', type: 'Char' }],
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
    );
    expect(await ingested(project)).toEqual([]);
    const { dir, files } = project;
    const { project: read, documents } = await readForEditing(await openInMemory(dir, files));
    const [item] = findItem(indexBinder(read.binder), 'DRAFT').children;
    const keys = readParagraphs(read, await documents.promises.text(item!.id)).flatMap(({ text }) =>
      text.filter((piece) => piece.style === 'Key').map((piece) => piece.text),
    );
    expect(keys).toEqual(['Ctrl', 'Alt']);
    // The fixture's format writes plain text, so the link's address goes.
    expect(await compiledOne(project)).toBe('Hold <<Ctrl>> now\n| Press <<Alt>> then');
  });

  it("gives each line of a code block the code block's style", async () => {
    const project = await withFile('```\nx\ny\n```');
    expect(await ingested(project)).toEqual([]);
    expect(await paragraphsOf(project)).toEqual([
      ['Code Block', 'x'],
      ['Code Block', 'y'],
    ]);
  });

  it.each([
    ['> **Note:** ', '> **Note:** read this'],
    ['!! **Wa', '!! **Warn** then'],
    ['%% `co', '%% `code` here'],
    ['## Mark ', '## Mark heading'],
    ['&amp; ', '&amp; tail'],
    ['\\* ', '\\* star'],
  ])(
    "takes a prefix rule's text %j off where its style writes it back, so the compile keeps the file",
    async (prefix, line) => {
      const project = await withFile(line, {
        format: (format) => {
          format.styles!.find(({ name }) => name === 'Marked')!.paraPrefix = prefix;
        },
      });
      const rules: ClassifyRules = { mark: { match: 'prefix', text: prefix, style: 'Marked' } };
      expect(await ingested(project, rules)).toEqual([]);
      expect(await compiledOne(project)).toBe(line);
    },
  );

  it("takes each item of a list as a paragraph of a prefix rule's style", async () => {
    const text = '+ one\n+ two';
    const project = await withFile(text, {
      format: (format) => {
        format.styles!.find(({ name }) => name === 'Marked')!.paraPrefix = '+ ';
      },
    });
    const rules: ClassifyRules = { mark: { match: 'prefix', text: '+ ', style: 'Marked' } };
    expect(await ingested(project, rules)).toEqual([]);
    expect(await paragraphsOf(project)).toEqual([
      ['Marked', 'one'],
      ['Marked', 'two'],
    ]);
    expect(await compiledOne(project)).toBe(text);
  });

  it.each([
    ['|     x', [['Marked', 'x']]],
    ['| \nmore', [['Marked', 'more']]],
    // A style's text alone gives no paragraph, so nothing of it comes in.
    ['| \n\nnext', [[undefined, 'next']]],
  ])(
    "takes off the spaces after a style's text in %j, and keeps what follows",
    async (text, own) => {
      const project = await withFile(text);
      expect(await ingested(project)).toEqual([]);
      expect(await paragraphsOf(project)).toEqual(own);
    },
  );

  it('keeps the Markdown meaning, and the text, where the prefix rules disagree', async () => {
    const project = await withFile('!! text');
    const rules: ClassifyRules = {
      one: { match: 'prefix', text: '!! ', style: 'Marked' },
      two: { match: 'prefix', text: '!! ', style: 'Block Quote' },
    };
    expect(await ingested(project, rules)).toEqual([]);
    expect(await compiledOne(project)).toBe('!! text');
  });

  it('takes a construct with no place in as it stands, in the raw markup style', async () => {
    const project = await withFile('<div>\n<p>raw</p>\n</div>\n\n***\n\nplain', {
      format: (format) => {
        format.styles!.push(RAW);
      },
    });
    expect(await ingested(project)).toEqual([]);
    expect(await compiledOne(project)).toBe('<div>\n<p>raw</p>\n</div>\n***\nplain');
    expect((await modelOf(project)).project.styles.map(({ name }) => name)).toContain('Raw');
  });

  it("keeps a prefix rule's text where its style writes other text, in the rule's style", async () => {
    const project = await withFile('<aside>side</aside>');
    const rules: ClassifyRules = { aside: { match: 'prefix', text: '<aside>', style: 'Marked' } };
    expect(await ingested(project, rules)).toEqual([]);
    expect(await compiledOne(project)).toBe('| <aside>side</aside>');
  });

  it('finds a run of text past an escape and a character reference, where the compile escapes', async () => {
    const project = await withFile('\\*a\\* \\<\\<Ctrl\\>\\>\n\n\\| &copy; \\<\\<Alt\\>\\>', {
      styles: [{ name: 'Key', id: 'S-KEY', type: 'Char' }],
      format: (format) => {
        format.styles!.push({ name: 'Key', id: 'F-KEY', type: 'Char', prefix: '<<', suffix: '>>' });
      },
      compile: (settings) => {
        assigned(settings)[1]!.layoutId = AS_IS_LAYOUT;
        settings.projectSettings.options.convertRichTextToMmd = { convert: true };
      },
    });
    expect(await ingested(project)).toEqual([]);
    const paragraphs = await paragraphsOf(project);
    expect(paragraphs.map(([, text]) => text)).toEqual(['*a* Ctrl', '© Alt']);
  });

  it('takes in a block that a prefix rule covers whole, as an empty paragraph of its style', async () => {
    const project = await withFile('<hr>\n\nplain', {
      format: (format) => {
        format.styles!.find(({ name }) => name === 'Marked')!.paraPrefix = '<hr>';
      },
    });
    const rules: ClassifyRules = { line: { match: 'prefix', text: '<hr>', style: 'Marked' } };
    expect(await ingested(project, rules)).toEqual([]);
    expect(await compiledOne(project)).not.toContain('undefined');
  });

  it('takes nothing in where a construct has no place and the format has no raw markup style', async () => {
    const project = await withFile('<div>raw</div>');
    expect(await ingested(project)).toEqual([`one.md: "<div>raw</div>" has no place. ${NO_HTML}`]);
  });

  it("takes nothing in where a rule's style would put empty lines in the markup", async () => {
    const project = await withFile('<aside>\nside\n</aside>', {
      format: (format) => {
        spaced(format);
        format.styles!.push({ ...SPACED_RAW });
      },
    });
    const rules: ClassifyRules = { aside: { match: 'prefix', text: '<aside>', style: 'Raw' } };
    expect(await ingested(project, rules)).toEqual([
      expect.stringContaining('space around each paragraph'),
    ]);
  });
});

/** The character styles that write the marks of a look, and the marks. */
const LOOK_MARKS = [
  ['Strong', '**'],
  ['Emphasis', '*'],
  ['Strong Emphasis', '***'],
] as const;

/** A project with a character style whose text stands around each run in it. */
const withKey = (text: string, prefix: string, suffix: string) =>
  withFile(text, {
    styles: [{ name: 'Key', id: 'S-KEY', type: 'Char' }],
    format: (format) => {
      format.styles!.push({ name: 'Key', id: 'F-KEY', type: 'Char', prefix, suffix });
    },
  });

/** The compiled file, and what a second ingest takes of the file's text `now`. */
async function changeOf(project: FixtureFiles, now: string) {
  expect(await ingested(project)).toEqual([]);
  const model = await modelOf(project);
  const { reading } = await folderReading(model, styleRoles(model.project));
  const was = await compiledOne(project);
  const held = { reading, writing: compileWriting(model) };
  return { was, text: heldChange(held, 'one.md', was, now, []).text };
}

/** A project with raw markup, whose character styles write the marks of bold, italics and both. */
const withLooks = (text: string) =>
  withFile(text, {
    styles: LOOK_MARKS.map(([name]) => ({ name, id: `S-${name}`, type: 'Char' as const })),
    format: (format) => {
      format.styles!.push(
        RAW,
        ...LOOK_MARKS.map(([name, marks]) => ({
          name,
          id: `F-${name}`,
          type: 'Char' as const,
          prefix: marks,
          suffix: marks,
        })),
      );
    },
  });

describe('ingestMarkdown: bold and italics at once', () => {
  it('takes them in the style that writes the marks of both', async () => {
    const text = 'One ***two words*** and ***three***.';
    const project = await withLooks(text);
    expect(await ingested(project)).toEqual([]);
    expect(await paragraphsOf(project)).toEqual([[undefined, 'One two words and three.']]);
    expect(await compiledOne(project)).toBe(text);
  });

  it.each([
    ['*__one__*', '***one***'],
    ['***one** two*', '***one*** *two*'],
    ['**one *two***', '**one** ***two***'],
  ])('takes %s as text, and compiles it as %s', async (marked, now) => {
    const project = await withLooks(`A ${marked} b.`);
    expect(await ingested(project)).toEqual([]);
    const words = marked.replace(/[*_`]/g, '');
    expect(await paragraphsOf(project)).toEqual([[undefined, `A ${words} b.`]]);
    expect(await compiledOne(project)).toBe(`A ${now} b.`);
  });
});

describe('heldChange: text in a character style', () => {
  it('finds no change in a run in the style, and takes a changed word of one', async () => {
    const text = 'Hold <<Ctrl>> *now*.';
    const same = await changeOf(await withKey(text, '<<', '>>'), text);
    expect(same.text).toBe(same.was);
    const other = await changeOf(await withKey(text, '<<', '>>'), text.replace('Ctrl', 'Alt'));
    expect(other.text).toBe(other.was.replace('Ctrl', 'Alt'));
  });

  it('takes the whole file where a paragraph is the text of the style alone', async () => {
    const text = 'A.\n\n<<>>\n\nB.';
    const change = await changeOf(await withKey(text, '<<', '>>'), `${text}\n\nC.`);
    expect(change.text).toBe(`${text}\n\nC.`);
  });

  it('counts no empty line of such a file, and ends no HTML in it', async () => {
    const model = await modelOf(await withKey('A.', '<<', '>>'));
    const { reading } = await folderReading(model, styleRoles(model.project));
    const held = { reading, writing: compileWriting(model) };
    expect(held.writing.ownLines(undefined)).toBe(true);
    const text = 'A.\n\n<<>>\n\nB.';
    expect(emptyLinesLeft(held, 'one.md', 'A.\nB.', text)).toEqual({
      paragraphs: 0,
      html: 0,
      raw: 0,
    });
    const compiled = '<div>\nx\n</div>\nB.';
    const end = compiled.indexOf('\nB.');
    const ends = [{ end, isHtml: true, isByFile: true }];
    expect(endsOf(held, 'one.md', compiled, text, ends)).toEqual([]);
  });
});

describe('ingestMarkdown: text that a prefix rule leaves', () => {
  it('keeps each line as text where the rest of a block reads as a table', async () => {
    const project = await withFile('a | b |\n|---|', {
      format: (format) => {
        format.styles!.find(({ name }) => name === 'Marked')!.paraPrefix = 'a | ';
      },
    });
    const rules: ClassifyRules = { cut: { match: 'prefix', text: 'a | ', style: 'Marked' } };
    expect(await ingested(project, rules)).toEqual([]);
    expect(await paragraphsOf(project)).toEqual([
      ['Marked', 'b |'],
      ['Marked', '|---|'],
    ]);
  });
});
