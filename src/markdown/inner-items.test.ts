import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { formsOf, made, reread, save } from '../../test/editable-project.ts';
import {
  blank,
  compiled,
  fromFolder,
  ingested,
  inUse,
  modelOf,
  put,
  ROOT,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import { compileModel } from '../compile/compile.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { blankStyles } from '../project/blank/blank-styles.ts';
import { derivedIds } from '../project/project-ids.ts';
import { draftFolder, flatten, openInMemory } from '../project/project.ts';
import { ingestMarkdown } from './ingest.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleRoles } from './style-mapping.ts';

const NESTED = {
  'a.md': '* one\n    * inner\n* two\n\nWords.\n\n1. first\n2. second\n',
};

/** The item of the file, by its ID. */
async function itemIn(project: Blank): Promise<string> {
  const { binder } = await openInMemory(project.dir, project.files);
  const items = flatten(binder).filter(({ type }) => type === 'Text');
  const found = items.filter(({ id }) => project.files.all().has(textOf(project, id)));
  return found.at(-1)!.id;
}

/** The path of an item's text. */
const textOf = ({ dir }: Blank, id: string) => path.join(dir, 'Files', 'Data', id, 'content.rtf');

/** The style of each paragraph with words in the file's item, by its words. */
async function stylesIn(project: Blank): Promise<Record<string, string | undefined>> {
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const document = await editing.documents.promises.text(await itemIn(project));
  return Object.fromEntries(
    readParagraphs(editing.project, document).map(({ style, text }) => [
      text.map((piece) => piece.text).join(''),
      style,
    ]),
  );
}

/** Puts each bulleted item in the style Bullet List, as an older ingest did. */
async function styleItems(project: Blank): Promise<void> {
  const model = await reread(project.dir, project.files);
  const item = await itemIn(project);
  const forms = await formsOf(model, [item]);
  const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
  for (const paragraph of paragraphs.filter(({ list }) => list?.ordered === false)) {
    paragraph.style = 'Bullet List';
  }
  await save(model, made(await forms.paragraphEdits([{ item, paragraphs }])));
}

describe('an inner item of a list, in an ingest', () => {
  it('takes no list style, and each outer item takes its own', async () => {
    const project = await inUse(NESTED);
    await ingested(project);
    expect(await stylesIn(project)).toMatchObject({
      one: 'Bullet List',
      inner: undefined,
      two: 'Bullet List',
      first: 'Numbered List',
      second: 'Numbered List',
    });
    expect(await compiled(project)).toEqual(NESTED);
  });

  it('takes a list style from each item of its list, where the style ends its list', async () => {
    const project = await fromFolder(NESTED);
    await ingested(project);
    expect(await stylesIn(project)).toMatchObject({ one: undefined, inner: undefined });
    expect(await compiled(project)).toEqual(NESTED);
  });

  it.each([
    ['a project in use that names the indent', inUse, SCRIVENER_STYLE],
    ['a project in use', inUse, undefined],
    ['a project from a folder that names the indent', fromFolder, SCRIVENER_STYLE],
    ['a project from a folder', fromFolder, undefined],
  ])('keeps the list style that it had, in %s', async (_, make, style) => {
    const project: Blank = { ...(await make(NESTED)), ...(style ? { style } : {}) };
    await ingested(project);
    await styleItems(project);
    const before = await stylesIn(project);
    expect(before).toMatchObject({ one: 'Bullet List', inner: 'Bullet List' });
    const { result } = await ingested(project);
    expect(result).toMatchObject({ edits: [], newItems: 0, changedItems: 0 });
    expect(await stylesIn(project)).toEqual(before);
  });

  it('takes no style from the outer items beside it, and gives them none', async () => {
    const project = await inUse(NESTED);
    await ingested(project);
    const more = { 'a.md': NESTED['a.md'].replace('* two', '    * new\n* two\n* three') };
    await put(project, more);
    await ingested(project);
    expect(await stylesIn(project)).toMatchObject({
      inner: undefined,
      new: undefined,
      two: 'Bullet List',
      three: 'Bullet List',
    });
    expect(await compiled(project)).toEqual(more);
  });
});

/** The styles of a new project. */
const roles = styleRoles({ styles: blankStyles(derivedIds('Inner items')) });

/** An item of a list. */
const item = (text: string, level: number, style?: string, ordered = false): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  list: { ordered, level },
  text: [{ text }],
});

/** The style of each item after an edit of the Markdown. */
const stylesAfter = (paragraphs: WrittenParagraph[], change: (markdown: string) => string) =>
  markdownParagraphs(
    readMarkdown(change(paragraphsMarkdown(paragraphs, roles))),
    paragraphs,
    roles,
  ).map(({ style }) => style);

/** A file before an edit and after it. */
const EDITS: [was: string, now: string][] = [
  ['* a\n* b\n', '* a\n* b\n    * c\n'],
  ['* a\n    * b\n', '* a\n    * b\n    * c\n'],
  ['* a\n    * b\n', '* a\n    * b\n* c\n'],
  ['* a\n* b\n', '* a\n    * b\n'],
  ['* a\n* b\n    * c\n', '* a\n* b\n'],
  ['* a\n* b\n\ntext\n', '* a\n* b\n    * c\n'],
  ['text\n', 'text\n\n* a\n    * b\n'],
  ['* a\n* b\n\ntext\n', '* a\n    * c\n* b\n\ntext\n'],
];

/** A project of an older ingest, whose inner item is in the list style too, and its item. */
async function older(): Promise<{ project: Blank; item: string }> {
  const project = await blank(NESTED);
  await ingested(project);
  await styleItems(project);
  return { project, item: await itemIn(project) };
}

/** NESTED as a compile with no indent of a list writes it. */
const FLAT = '* one\n* inner\n* two\n\nWords.\n\n1. first\n2. second\n';

/** Puts a text in the folder's file, whose name gives its item's ID from now on, and gives its path. */
async function renamed(project: Blank, id: string, text: string): Promise<string> {
  const name = `a [${id}].md`;
  await put(project, { [name]: text });
  await project.files.promises.rm(path.join(ROOT, 'a.md'));
  return path.join(ROOT, name);
}

describe('a project of an older ingest, whose inner item is in a list style', () => {
  it('compiles with no indent, and the compile warns of it once', async () => {
    const { project } = await older();
    const warnings: CompileWarning[] = [];
    const model = await modelOf(project, 'GitHub');
    await compileModel(model, { onWarning: (warning) => warnings.push(warning) });
    expect(warnings.map(({ setting }) => setting?.id)).toEqual([
      'text-to-markdown/inner-list-item',
    ]);
    expect(warnings[0]!.message).toContain('--list-indent 4');
  });

  it('gets no warning where the compile names an indent', async () => {
    const { project } = await older();
    const warnings: CompileWarning[] = [];
    const model = await modelOf({ ...project, style: SCRIVENER_STYLE }, 'GitHub');
    await compileModel(model, { onWarning: (warning) => warnings.push(warning) });
    expect(warnings).toEqual([]);
  });

  it('refuses a file with the indents in an uncompile, and says why', async () => {
    const { project } = await older();
    const now = { 'a.md': NESTED['a.md'].replace('two', 'two more') };
    const { leftOut } = await uncompiled(project, now);
    expect(leftOut).toEqual([expect.stringContaining('--list-indent 4')]);
  });

  it.each([
    ['as the compile writes it', FLAT, 1],
    ['with an edit', FLAT.replace('Words', 'More words'), 0],
  ])('takes in its item by its ID %s', async (_name, text, level) => {
    const { project, item: id } = await older();
    const model = await reread(project.dir, project.files);
    const file = `/in/a [${id}].md`;
    await project.files.promises.mkdir('/in', { recursive: true });
    await project.files.promises.writeFile(file, new TextEncoder().encode(text));
    const taken = await ingestMarkdown(
      model,
      draftFolder(model.project),
      file,
      styleRoles(model.project),
    );
    await save(model, taken.edits);
    const forms = await formsOf(await reread(project.dir, project.files), [id]);
    const inner = forms.structured[0]!.paragraphs[1]!;
    expect([inner.list?.level, inner.style]).toEqual([level, 'Bullet List']);
  });

  it('keeps the level of the inner item by the rules, for its file by its ID as the compile writes it', async () => {
    const { project, item: id } = await older();
    await renamed(project, id, FLAT);
    await ingested(project);
    const forms = await formsOf(await reread(project.dir, project.files), [id]);
    expect(forms.structured[0]!.paragraphs[1]!.list?.level).toBe(1);
  });

  it('gives the text to new items by the rules, where they split its file as the compile writes it', async () => {
    const project = await fromFolder({ 'a.md': 'Words.\n' });
    await ingested(project);
    const id = await itemIn(project);
    const model = await reread(project.dir, project.files);
    const file = await renamed(project, id, 'One.\n\n## Two\n\nx\n');
    const inOne = styleRoles(model.project);
    const taken = await ingestMarkdown(model, draftFolder(model.project), file, inOne);
    await save(model, taken.edits);
    await ingested(project);
    const forms = await formsOf(await reread(project.dir, project.files), [id]);
    expect(forms.structured[0]!.paragraphs.map(({ text }) => text[0]?.text)).toEqual(['One.']);
    expect(Object.values(await compiled(project))).toEqual(['One.\n', '## Two\n\nx\n']);
  });
});

describe('the end of a file whose list has numbers and bullets', () => {
  it.each(['', '\n', '\n\n'])('stays as it is with %j, in a project from a folder', async (end) => {
    const texts = { 'a.md': `1. a\n    * b${end}` };
    const project = await fromFolder(texts);
    await ingested(project);
    expect(await compiled(project)).toEqual(texts);
  });
});

describe('an inner item of a list, in an uncompile', () => {
  it.each(EDITS)('comes back in %j as %j', async (was, now) => {
    for (const make of [inUse, fromFolder]) {
      const project = await make({ 'a.md': was });
      await ingested(project);
      const { files, leftOut } = await uncompiled(project, { 'a.md': now });
      expect({ text: files['a.md'], leftOut }).toEqual({ text: now, leftOut: [] });
    }
  });
});

describe('a section after a list with an inner item at its end', () => {
  it('keeps the empty line before it', async () => {
    const texts = { 'a.md': '# A\n\n* a\n    * b\n\n# B\n\ny\n' };
    for (const make of [inUse, fromFolder]) {
      const project = await make(texts);
      await ingested(project);
      expect(await compiled(project)).toEqual(texts);
    }
  });
});

describe('an inner item of a list, in an edit of its Markdown', () => {
  it('leaves the list style when it goes in a level', () => {
    const list = [item('a', 0, 'Bullet List'), item('b', 0, 'Bullet List')];
    expect(stylesAfter(list, (text) => text.replace('* b', '    * b'))).toEqual([
      'Bullet List',
      undefined,
    ]);
    const own = [item('a', 0, 'Bullet List'), item('b', 0, 'Own')];
    expect(stylesAfter(own, (text) => text.replace('* b', '    * b'))[1]).toBe('Own');
  });

  it('leaves the style of its old kind of list', () => {
    const list = [item('a', 0, 'Bullet List'), item('b', 1, 'Bullet List')];
    expect(stylesAfter(list, (text) => text.replace('* b', '1. b'))).toEqual([
      'Bullet List',
      undefined,
    ]);
  });

  it('takes nothing from an outer item where it is new', () => {
    const list = [item('a', 0, 'Bullet List')];
    expect(stylesAfter(list, (text) => text.replace('* a', '* a\n    * b'))).toEqual([
      'Bullet List',
      undefined,
    ]);
  });

  it('takes the style of the inner item beside it where it is new', () => {
    const list = [item('a', 0, 'Bullet List'), item('b', 1, 'Own')];
    expect(stylesAfter(list, (text) => text.replace('* b', '* b\n    * c'))[2]).toBe('Own');
  });
});
