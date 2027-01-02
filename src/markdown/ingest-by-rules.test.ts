import { describe, expect, it } from 'vite-plus/test';
import { markdownMeaning } from './markdown-meaning.ts';
import { SPACED_RAW } from '../../test/spaced-raw.ts';
import { listFormats } from '../compile/compile-format.ts';
import {
  blank,
  compiled,
  FIELD,
  fromFolder,
  ingested,
  inUse,
  modelOf,
  ROOT,
  titledTexts,
} from '../../test/ingested-folder.ts';
import type { Replacement } from '../compile/replacements.ts';
import { readForEditing } from '../edit/editable.ts';
import { adaptiveTitleAsync, flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { classifyFolder } from './classify-folder.ts';
import { ingestByRules } from './ingest-by-rules.ts';
import { markdownTree } from './markdown-tree.ts';
import { styleRoles } from './style-mapping.ts';

/** Files that come back byte for byte. */
const SAME: Record<string, string> = {
  'compile-labels.md': 'One[^cf1] a.\n\nTwo[^x] b.\n\n[^cf1]: *first* note\n\n[^x]: second note\n',
  'definition-then-heading.md': '[d]: x.md\n# Title\n',
  'front.md': '---\n# About\ntitle: Front\n\ntags:\n- a\n---\n\n# Front\n\nWords.\n',
  'code.md':
    '# Code\n\nRun `npm i` now.\n\n```ts\nconst a = 1;\n\nlet b;\n```\n\n```\nplain\n```\n',
  'fence-title.md': '```js title="x"\na\n```\n\nEnd.\n',
  'fence-in-code.md': '````\n```\nx\n```\n````\n',
  'lists.md': '# Lists\n\n* one\n* two\n    * inner\n\nEnd **bold** and *italic*.\n',
  'guide/links.md': 'See [the code](../code.md), [a title](a.md "Title") and ![alt](a.png).\n',
  'html.md': '# Html\n\n<div align="center">\n  <b>x</b>\n</div>\n\nText <b>x</b> here.\n\nEnd.\n',
  'comment.md': '<!-- a\n\nb -->\n\nText.\n',
  'page.mdx': "import X from './x'\n\n<X a={1} />\n\nBody {a} text.\n",
  'rule.md': 'A.\n\n---\n\nB.\n',
  'escapes.md':
    'A \\*word\\* and \\_x\\_, &lt;div&gt; and AT&amp;T.\n\n\\# no heading\n\n1\\. no list\n',
  'breaks.md': 'One  \ntwo\\\nthree\nfour\n',
  'start.md': '3. c\n4. d\n',
  'definitions.md': 'A [b](c.md) c.\n\nSecond.\n\n[unused]: d.md\n',
  'heading.md': '# Only a heading\n',
  'after-mark.md': '**a** b *c* d\n',
  'local-picture.md': 'A ![b](c.png) d.\n',
  'two-line-heading.md': 'A\nb\n===\n\nEnd.\n',
  'numbered-in-list.md': '1. a\n    1. b\n    2. c\n',
  'code-edges.md': '```\n\nx\n```\n\nA.\n\n```\n```\n\nB.\n',
  'no-text.md': '>\n\n[](a.md)\n\nEnd.\n',
  'not-front.md': '---\n\nA: [b\n\nc\n\n---\n\nEnd.\n',
};

/** Files that come back as the same Markdown, in the compile's own form. */
const ALIKE: Record<string, string> = {
  'definitions-then-underlined.md': '[d]: x.md\n[e]: y.md\nTitle\n===\n\nWords.\n',
  'table.md': '# Table\n\n| A | B |\n| --- | --- |\n| a \\| b | 2 |\n\nAfter.\n',
  'two-lists.md': '* a\n\n- b\n\n1. c\n2. d\n',
  'two-quotes.md': '> a\n\n> b\n\n> c \\* d\n\nEnd.\n',
  'sections.md': '# Top\n\nIntro.\n\n## One\n\nFirst.\n\n### Deep\n\nInner.\n\n## Two\n\nSecond.\n',
  'run-on.md': '# A\n## B\ntext\n',
  'references.md': '# A\n\nSee [b][1], [t][2].\n\n# B\n\nMore.\n\n[1]: c.md\n[2]: d.md "T"\n',
  'notes.md': '# A\n\nText[^1].\n\n# B\n\nMore[^2].\n\n[^1]: One.\n\n[^2]: Two.\n',
  'mixed-marks.md': '***both*** and **a** ***b*** **c** and ~~gone~~ and ``a`b``.\n',
  'same-fences.md': '```\na\n```\n\n```\nb\n```\n',
  'aligned.md': '| A | B |\n| --- | :-: |\n| `a\\|b` | x |\n',
  'marked.md': '\uFEFF# Marked\n\nText.\n',
  'bold-link.md': '**[a](b.md)** **c** and **[*d*](e.md)**\n',
  'no-end.md': '# A\n\nb',
  'heading-starts.md':
    '# 1. Install\n\n## - dash\n\n## ---\n\n## > quoted\n\n## 2024) year\n\n### <b>x</b> y\n\nEnd.\n',
  'heading-marks.md': 'A.\n\n# B **c** d\n\n#\n\n# E *f*\n\nEnd.\n',
  'raw-note.md': 'A[^a].\n\nB[^b]  \nc[^a].\n\n[^a]: One.\n\n[^b]: Two.\n\n[^c]: Three.\n',
  'no-empty-line.md': 'Intro.\n# A\nWords.\n## B\n* c\n# D\n',
  'front-mark.md': '\uFEFF---\ntitle: X\n---\n\n# A\n\nText.\n',
  'front-returns.md': '---\r\ntitle: X\r\n---\r\n\r\n```js\r\nx\r\ny\r\n```\r\n',
  'code-then-table.md': '```ts\nx\n```\n\n| A |\n| --- |\n| b |\n',
  'two-tables.md': '| A |\n| --- |\n| b |\n\n| C |\n| --- |\n| d |\n',
  'indented.md': 'Title\n=====\n\n    code\n    more\n\nEnd.\n',
  'returns.md': '# A\r\n\r\n<div>\r\n  x\r\n</div>\r\n\r\nText.\r\n',
  'bold-bar.md': '| A |\n| --- |\n| [`a\\|b`](c.md) |\n',
  'list-items.md': '* a\n\n  more\n* b\n\n  ```\n  x\n  ```\n',
};

/** Converts rich text to MultiMarkdown, with Markdown's punctuation in the text escaped. */
function escaping(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = { convert: true };
}

/** The item of the folder `guide`. */
const folderIn = ({ binder }: Project) => flatten(binder).find(({ title }) => title === 'guide')!;

/** Gives the project rows that replace text as it compiles. */
const replacing =
  (...rows: Replacement[]) =>
  (project: Project): void => {
    project.compileSettings!.projectSettings.replacements.push(...rows);
  };

describe('ingestByRules: replacement rows', () => {
  it("keeps text that matches a row's output as the file has it, in titles and in text", async () => {
    const texts = { 'a.md': '# A dog\n\nA dog barks.\n' };
    const project = await blank(texts, async (made) => {
      replacing({ replace: 'cat', with: 'dog' })(made);
      await titledTexts(made);
    });
    await ingested(project);
    const { binder } = await openInMemory(project.dir, project.files);
    expect(flatten(binder).map(({ title }) => title)).toContain('A dog');
    expect(await compiled(project)).toEqual(texts);
  });

  it('changes nothing again where a row changes the output of another', async () => {
    const change = replacing({ replace: '--', with: '—' }, { replace: 'cat', with: 'cats' });
    const project = await blank({ 'a.md': 'A cat -- ok — yes.\n' }, change);
    await ingested(project);
    const { result } = await ingested(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  });

  it('names each row that changes text that the file holds', async () => {
    const change = replacing({ replace: 'cat', with: 'dog' }, { replace: 'cow', with: 'ox' });
    const project = await blank({ 'a.md': 'A cat.\n', 'b.md': 'A dog.\n' }, change);
    const { classification } = await ingested(project);
    expect(classification.files.map(({ otherwise }) => otherwise)).toEqual([
      [
        'These replacements of the compile change text that the file holds: "cat" to "dog". So the compiled file has the new text.',
      ],
      undefined,
    ]);
  });
});

describe('ingestByRules: numbered lists beside each other', () => {
  it('names the new number of a list that Markdown reads as the end of another', async () => {
    const project = await blank({
      'a.md': '---\ntitle: x\n---\n\n1. a\n2. b\n\n1. c\n2. d\n',
      'b.md': '1. a\n1. b\n',
      'c.md': '3. a\n1. b\n',
    });
    const { classification } = await ingested(project);
    const [first, ...others] = classification.files.map(({ otherwise }) => otherwise);
    expect(first!.filter((line) => line.includes('side by side'))).toEqual([
      'Markdown reads two numbered lists side by side as one, so "c" is number 3 in the project, and the items after it follow on. To keep two lists, put a paragraph between them.',
    ]);
    expect(JSON.stringify(others)).not.toContain('side by side');
    expect((await compiled(project))['a.md']).toContain('1. a\n2. b\n\n3. c\n4. d\n');
  });
});

describe('ingestByRules: the raw markup style', () => {
  it('takes a name that no style of the format or the project has', async () => {
    const project = await blank({ 'a.md': '<div>x</div>\n' }, (made) => {
      made.styles.push({ ...made.styles[0]!, name: 'Raw Markup', id: 'TAKEN', type: 'Char' });
    });
    const { result } = await ingested(project);
    expect(result.rawStyle).toEqual({ style: 'Raw Markup 2', format: 'GitHub' });
    expect(await compiled(project)).toEqual({ 'a.md': '<div>x</div>\n' });
  });

  it('adds nothing where a file of the folder cannot come in', async () => {
    const project = await blank({ 'a.md': '<div>x</div>\n', 'b [NOT-AN-ITEM].md': 'Words.\n' });
    const model = await modelOf(project, 'GitHub');
    const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
    const read = { classification, model };
    const roles = styleRoles(editing.project);
    const result = await ingestByRules(editing, draft, ROOT, read, roles, FIELD);
    expect(result.problems).toEqual([expect.stringContaining('NOT-AN-ITEM')]);
    expect(result).toMatchObject({ edits: [], added: [], newItems: 0, changedItems: 0 });
    expect(result.formats).toBeUndefined();
    expect(result.rawStyle).toBeUndefined();
  });

  it.each([
    ['no such style', [], 'has no raw markup style, which'],
    [
      'one with space',
      [SPACED_RAW],
      'has no raw markup style without space around its paragraphs,',
    ],
  ])("adds none to a format that is not the project's own, which has %s", async (_, raw, why) => {
    const project = await blank({ 'a.md': '<div>\nx\n</div>\n' }, async (made) => {
      const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
      github.model.styles = [...github.model.styles!.filter(({ rawMarkup }) => !rawMarkup), ...raw];
      await saveProject(made, { formats: [github] });
    });
    const own = await modelOf(project, 'GitHub');
    const model = { ...own, format: { ...own.format, file: '/far/GitHub.scrformat' } };
    const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
    const read = { classification, model };
    const roles = styleRoles(editing.project);
    const result = await ingestByRules(editing, draft, ROOT, read, roles, FIELD);
    expect(result.problems).toEqual([expect.stringContaining(why)]);
    expect(result).toMatchObject({ edits: [], added: [] });
    expect(result.formats).toBeUndefined();
  });
});

describe('ingestByRules: a folder in, and compiled again', () => {
  it('writes each file again byte for byte', async () => {
    const project = await blank(SAME);
    await ingested(project);
    expect(await compiled(project)).toEqual(SAME);
  });

  it.each([
    ['a comment', '<!--', '-->'],
    ['a <pre>', '<pre>', '</pre>'],
    ['a <script>', '<script>', '</script>'],
    ['a <style>', '<style>', '</style>'],
  ])('makes no item from a heading in %s of an MDX file', async (_, start, end) => {
    const markup = `${start}\n\`\`\`js\na\n\nb\n\`\`\`\n\n# Old\n\n${end}`;
    const text = `${markup}\n\n# New\n\nText.\n`;
    const isMdx = true;
    const types = ['html', 'heading', 'paragraph'];
    expect(markdownTree(text, false, [], isMdx).children.map(({ type }) => type)).toEqual(types);
    const project = await blank({ 'a.mdx': text }, titledTexts);
    const { classification } = await ingested(project);
    const [file] = classification.files;
    const constructs = file!.constructs.map(({ place }) => text.slice(place.start, place.end));
    expect(constructs).toContain(markup);
    const { binder } = await openInMemory(project.dir, project.files);
    const titles = flatten(binder).map(({ title }) => title);
    expect(titles).toContain('New');
    expect(titles).not.toContain('Old');
    expect(await compiled(project)).toEqual({ 'a.mdx': text });
  });

  it.each(
    ['Script', 'Style', 'Pre', 'Textarea'].flatMap((name) => [
      [`<${name} />`, ''],
      [`<${name}>`, `\n</${name}>\n`],
      [`<${name}>`, ''],
    ]),
  )(
    'makes an item from a heading after %s in an MDX file, which ends in %j',
    async (start, end) => {
      const text = `${start}\n\nWords.\n\n# New\n\nText.\n${end}`;
      const project = await fromFolder({ 'a.mdx': text });
      await ingested(project);
      const opened = await readForEditing(await openInMemory(project.dir, project.files));
      const file = flatten(opened.project.binder).find(({ title }) => title === 'a')!;
      const titles = file.children.map((item) =>
        adaptiveTitleAsync(item, opened.documents.promises),
      );
      expect(await Promise.all(titles)).toEqual(['New']);
      expect(await compiled(project)).toEqual({ 'a.mdx': text });
    },
  );

  it('writes the same Markdown where the compile has a form of its own', async () => {
    const project = await blank(ALIKE);
    await ingested(project);
    const files = await compiled(project);
    expect(Object.keys(files).toSorted()).toEqual(Object.keys(ALIKE).toSorted());
    for (const [name, text] of Object.entries(ALIKE)) {
      expect({ name, meaning: markdownMeaning(files[name]!) }).toEqual({
        name,
        meaning: markdownMeaning(text),
      });
    }
  });

  it('keeps a quoted line apart from the link definition before it', async () => {
    const project = await inUse({ 'a.md': '[d]: x.md\n“Quoted line”\n' });
    await ingested(project);
    expect(await compiled(project)).toEqual({ 'a.md': '[d]: x.md\n\n"Quoted line"\n' });
    const { result } = await ingested(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  });

  it('writes the same Markdown where the compile escapes the text, and again', async () => {
    const texts = {
      'a.md': 'A \\*word\\* and &lt;div&gt;.\n\nB \\_x\\_ c\\.\n\n| A |\n| --- |\n| a \\| b |\n',
      'heading.md': 'A.\n\n# 1\\. Title_x\n\n1\\. no list\n\n\\- no list\n',
      'placeholder.md': 'See \\<$title>.\n',
      'underlined.md': '[d]: x.md\nTitle\n===\n',
      'picture.md': '![a][b] ![c](https://x.example/c.png)\n\n[b]: https://x.example/b.png "T"\n',
    };
    const project = await blank(texts, escaping);
    await ingested(project);
    const files = await compiled(project);
    expect(files['placeholder.md']).toBe('See \\<$title\\>.\n');
    for (const name of ['a.md', 'heading.md', 'underlined.md', 'picture.md'] as const) {
      expect(markdownMeaning(files[name]!)).toEqual(markdownMeaning(texts[name]));
    }
    const { result } = await ingested(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  });

  it('compiles no file for a folder, and leaves the box of a folder that is there as it was', async () => {
    const texts = { 'guide/a.md': 'Words.\n' };
    const project = await blank(texts);
    await ingested(project);
    expect(await compiled(project)).toEqual(texts);
    const opened = await openInMemory(project.dir, project.files);
    expect(folderIn(opened).metadata!.includeInCompile).toBe(false);
    folderIn(opened).metadata!.includeInCompile = true;
    await saveProject(opened, {});
    await ingested(project);
    const after = folderIn(await openInMemory(project.dir, project.files));
    expect(after.metadata!.includeInCompile).toBe(true);
  });

  it('changes nothing in a second ingest of the same files', async () => {
    const texts = { ...SAME, ...ALIKE };
    const project = await blank(texts);
    await ingested(project);
    const before = flatten((await openInMemory(project.dir, project.files)).binder);
    const { result } = await ingested(project);
    expect(result).toMatchObject({
      added: [],
      edits: [],
      leftOut: [],
      titles: [],
      newItems: 0,
      changedItems: 0,
    });
    expect(result.rawStyle).toBeUndefined();
    expect(flatten((await openInMemory(project.dir, project.files)).binder)).toEqual(before);
  });
});
