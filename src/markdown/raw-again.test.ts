/** Raw markup of an item whose Markdown has a form now, when its file comes in again. */
import * as path from 'pathe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import {
  compiled,
  fromFolder,
  ingested,
  inOwnStyle,
  modelOf,
  put,
  ROOT,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { markdownMeaning } from './markdown-meaning.ts';
import { nowFormatted, staysRaw } from './raw-makers.ts';
import { dateStamp } from '../xml/dates.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { textBytes } from '../project/files.ts';
import { flatten } from '../project/project.ts';

const TABLE = '| a | b |\n| :----- | :----- |\n| c | d |';

/** The lines of a comment, which holds any Markdown as raw markup. */
const OPENS = '<!--KEPT';
const CLOSES = 'KEPT-->';

/** When an ingest makes the items, and when a person changes one. */
const MADE = new Date('2026-01-01T10:00:00Z');
const LATER = new Date('2026-01-02T10:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: MADE });
});

afterEach(() => {
  vi.useRealTimers();
});

/** A project whose item holds this Markdown as raw markup, below a front matter, if any. */
async function heldRaw(
  markdown: string,
  { front = '', after = '', make = fromFolder, format = 'GitHub' } = {},
): Promise<Blank> {
  const file = (body: string) => ({ 'a.md': `${front}${body}\n${after}` });
  const project = await make(file(`${OPENS}\n${markdown}\n${CLOSES}`));
  await ingested(project, format);
  const written = [...project.files.all()].flatMap(([name, bytes]): [string, Uint8Array][] => {
    const rtf = new TextDecoder('latin1').decode(bytes);
    return rtf.includes(OPENS)
      ? [[name, textBytes(rtf.replace(`${OPENS}\\\n`, '').replace(`\\\n${CLOSES}`, ''))]]
      : [];
  });
  await project.files.writeAll(written);
  await put(project, file(markdown));
  return project;
}

/** The style of each paragraph with words in the Draft, and whether it is in a list or a table. */
async function formsIn(project: Blank): Promise<string[]> {
  const model = await modelOf(project, 'GitHub');
  const draft = model.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const texts = await Promise.all(
    flatten([draft]).map(({ id }) => model.documents.promises.text(id)),
  );
  return texts
    .flatMap((text) => readParagraphs(model.project, text))
    .filter(({ text }) => text.some((piece) => piece.text.trim() !== ''))
    .map(({ style, list, cell }) => (cell ? 'cell' : (style ?? (list ? 'list' : 'text'))));
}

/** A project whose items have a later date than when the ingest made them, with their IDs. */
async function dated() {
  const project = await heldRaw('* One\n* Two');
  const opened = await openInMemory(project.dir, project.files);
  const items = flatten(opened.binder);
  for (const item of items) {
    item.modified = dateStamp(LATER);
  }
  await saveProject(opened, {});
  return { project, ids: new Set(items.map(({ id }) => id)) };
}

describe('raw markup that has a form now', () => {
  it.each([
    [
      'a list above a table',
      `* One **b** \`c\`\n* Two\n\n${TABLE}`,
      ['Bullet List', 'Bullet List'],
    ],
    [
      'a numbered list above a table',
      `1. One\n2. Two\n\n${TABLE}`,
      ['Numbered List', 'Numbered List'],
    ],
    ['code above a table', `\`\`\`js\nlet x\n\`\`\`\n\n${TABLE}`, ['Code Block js']],
  ])('takes it, and compiles as it did: %s', async (_, markdown, forms) => {
    const project = await heldRaw(markdown);
    expect(await formsIn(project)).toContain('Raw Markup');
    const before = await compiled(project);
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: before });
    const cells = Array.from({ length: 4 }, () => 'cell');
    expect(await formsIn(project)).toEqual([...forms, ...cells]);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, files: before });
  });

  it.each([
    ['a second paragraph in an item', '* One\n\n  More\n* Two', ['Bullet List', 'Bullet List']],
    ['two blocks of code', '```js\na\n```\n\n```js\nb\n```', ['Code Block js', 'Code Block js']],
  ])('takes it where the file then means the same: %s', async (_, markdown, forms) => {
    const project = await heldRaw(markdown);
    const result = await again(project);
    expect(result).toMatchObject({
      leftOut: [],
      changedItems: 1,
      standing: [nowFormatted('a.md', { title: 'a' })],
    });
    expect(await formsIn(project)).toEqual(forms);
    expect(markdownMeaning(result.files['a.md']!)).toEqual(markdownMeaning(markdown));
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, standing: [] });
  });

  it('takes bold code where its marks go around code, and stays raw markup elsewhere', async () => {
    const text = '* **`name`:** text\n* Two';
    const project = await heldRaw(text);
    const before = await compiled(project);
    expect(await again(project)).toMatchObject({ changedItems: 0, standing: [], files: before });
    const around = { ...project, style: { looksAroundCode: true } };
    expect(await again(around)).toMatchObject({
      leftOut: [],
      changedItems: 1,
      standing: [nowFormatted('a.md', { title: 'a' })],
      files: before,
    });
    expect(await formsIn(project)).toEqual(['Bullet List', 'Bullet List']);
  });

  it('takes the raw markup of an item that the record proves an ingest made, whatever its dates', async () => {
    const { project, ids } = await dated();
    await ingested(project, 'GitHub', undefined, undefined, undefined, ids);
    expect(await formsIn(project)).toEqual(['Bullet List', 'Bullet List']);
  });

  it('leaves the raw markup of an item that changed since, and says what to do', async () => {
    const { project: typed } = await dated();
    const before = await compiled(typed);
    const result = await again(typed);
    expect(result).toMatchObject({
      leftOut: [],
      changedItems: 0,
      files: before,
      standing: [staysRaw('a.md', { title: 'a' })],
    });
    expect(await formsIn(typed)).toEqual(['Raw Markup', 'Raw Markup']);
  });

  it('keeps the empty lines of a list that ends a section', async () => {
    const project = await heldRaw('* One\n* Two', { after: '\n# B\n\nEnd.\n' });
    const before = await compiled(project);
    const { files, changedItems } = await again(project);
    expect({ files, changedItems }).toEqual({ files: before, changedItems: 1 });
  });

  it('takes it in one round with an edit of the file', async () => {
    const project = await heldRaw(`* One\n* Two\n\n${TABLE}`, { after: '\nEnd.\n' });
    const now = (await compiled(project))['a.md']!.replace('One', 'New').replace('End', 'Last');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
    expect(await formsIn(project)).not.toContain('Raw Markup');
  });

  it('takes code in a language that the format lacks, in a project in the style of its files', async () => {
    const project = await heldRaw(`\`\`\`js\nlet x\n\`\`\`\n\n${TABLE}`, { make: inOwnStyle });
    const before = await compiled(project);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 1, files: before });
    expect(await formsIn(project)).toContain('Code Block js');
  });

  it('stays below front matter, which stays raw markup', async () => {
    const project = await heldRaw(`* One\n\n${TABLE}`, { front: '---\nt: 1\n---\n\n' });
    const before = await compiled(project);
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: before });
    expect(await formsIn(project)).toEqual(expect.arrayContaining(['Raw Markup', 'Bullet List']));
  });

  it('stays raw markup beside HTML, which has no form', async () => {
    const project = await heldRaw(`<b>x</b>\n\n* One\n\n${TABLE}`);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(await formsIn(project)).toEqual(['Raw Markup', 'Bullet List', ...Array(4).fill('cell')]);
  });

  it('takes it in a folder that no longer holds another file of the project', async () => {
    const project = await heldRaw(`* One\n\n${TABLE}`);
    await put(project, { 'b.md': 'Other.\n' });
    await ingested(project);
    await project.files.promises.rm(path.join(ROOT, 'b.md'));
    expect(await again(project)).toMatchObject({ changedItems: 0, leftOut: [] });
    expect(await formsIn(project)).not.toContain('Raw Markup');
  });

  it('stays raw markup where the format writes no marks for its bold text', async () => {
    const project = await heldRaw('* One **b**\n* Two', { format: 'MultiMarkdown' });
    const before = await compiled(project, 'MultiMarkdown');
    const { result } = await ingested(project, 'MultiMarkdown');
    expect(result).toMatchObject({ leftOut: [], changedItems: 0 });
    expect(await compiled(project, 'MultiMarkdown')).toEqual(before);
    expect(before['a.md']).toContain('**b**');
  });

  it('changes nothing where the Markdown still has no form', async () => {
    const project = await heldRaw('3. One\n4. Two');
    const before = await compiled(project);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, files: before });
    expect(await formsIn(project)).toContain('Raw Markup');
  });
});
