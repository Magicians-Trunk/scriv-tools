/**
 * The lines of raw markup. Scrivener writes an empty line in a style as an empty paragraph of it, as
 * `check-editor.scriv` holds the code of its item 07282F0D, and never as a line feed.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf, taken } from '../../test/ingest-again.ts';
import { compiled, modelOf } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { spaced } from '../../test/round-trip.ts';
import { SPACED_RAW } from '../../test/spaced-raw.ts';
import { plainText } from '../compare/text-compare.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

/** The RTF of the last item of `a.md`. */
async function rtfOf(project: Blank): Promise<string> {
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const file = path.join(project.dir, 'Files', 'Data', id, 'content.rtf');
  return latin1Text(await project.files.promises.readFile(file));
}

/** A format whose one raw markup style is `SPACED_RAW`. */
const spacedRaw: FixtureOptions['format'] = (format) => {
  spaced(format);
  format.styles!.push(SPACED_RAW);
};

/** Gives the GitHub format of a project `SPACED_RAW` as its one raw markup style. */
async function withSpacedRaw(project: Project): Promise<void> {
  const github = (await listFormats(project)).find(({ name }) => name === 'GitHub')!;
  github.model.styles = [...github.model.styles!.filter(({ rawMarkup }) => !rawMarkup), SPACED_RAW];
  await saveProject(project, { formats: [github] });
}

/** The names of the raw markup styles of the GitHub format. */
const rawStyles = async (project: Blank) =>
  [...(await modelOf(project, 'GitHub')).format.styles]
    .filter(([, { rawMarkup }]) => rawMarkup)
    .map(([name]) => name);

/** The style of each paragraph of the items of `a.md`, with its text. */
async function stylesOf(project: Blank) {
  const model = await modelOf(project, 'GitHub');
  const items = await itemsOf(project, 'a.md');
  const texts = await Promise.all(items.map(({ id }) => model.documents.promises.text(id)));
  return texts.flatMap((text) =>
    readParagraphs(model.project, text).map(({ style, text: words }) => [style, plainText(words)]),
  );
}

describe('the empty lines of raw markup', () => {
  it.each([
    ['in it and after it', '<!-- a\n\n\nb -->\n\nEnd.\n', '<!-- a\\\n\\\n\\\nb -->\\\n\\\n'],
    ['after a link definition', '[b]: https://e.example\n\nEnd.\n', 'https://e.example\\\n\\\n'],
    ['after its end', 'One.\n\n<div>x</div>\n', '<div>x</div>\\\n'],
    ['after its end, two of them', '<div>x</div>\n\n', '<div>x</div>\\\n\\\n'],
    [
      'before a table',
      '[x](https://e.example "t")\n\n| a |\n| :----- |\n| b |\n',
      '[x](https://e.example "t")\\\n',
    ],
  ])('come in as empty paragraphs %s', async (_, file, rtf) => {
    const project = await taken({ 'a.md': file });
    expect(await rtfOf(project)).toContain(rtf);
    expect(await rtfOf(project)).not.toContain('\\u10 ');
    expect(await compiled(project)).toEqual({ 'a.md': file });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('stay where a later ingest changes the words beside them', async () => {
    const project = await taken({ 'a.md': 'One.\n\n<!-- a\n\nb -->\n\nEnd.\n' });
    const now = 'One two.\n\n<!-- a\n\nb -->\n\nLast end.\n';
    expect(await again(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      files: { 'a.md': now },
    });
    expect(await rtfOf(project)).not.toContain('\\u10 ');
  });

  it('end the last line of an item, which takes words after it', async () => {
    const project = await taken({ 'a.md': 'One.\n\n<div>x</div>\n' });
    const now = 'One.\n\n<div>x</div>\n\nNew.\n';
    expect((await again(project, { 'a.md': now })).files).toEqual({ 'a.md': now });
  });
});

describe('raw markup in a style that the compile writes with empty lines around each paragraph', () => {
  it('is a paragraph where the text has those empty lines', async () => {
    const text = '# Alpha\n\none\n\n<div>\n\nx\n\n</div>\n\ntwo';
    const trip = await ingestTrip(spacedRaw, text);
    expect(trip.items).toEqual([['Alpha', 'one', '<div>', 'x', '</div>', 'two']]);
    expect(trip.again).toBe(trip.file);
  });

  it('keeps the format as it is, where the style holds it all', async () => {
    const files = { 'a.md': 'One.\n\n<!-- a\n\nb -->\n\nEnd.\n' };
    const project = await taken(files, withSpacedRaw);
    expect(await rawStyles(project)).toEqual(['Raw']);
    expect(await stylesOf(project)).toEqual([
      [undefined, 'One.'],
      ['Raw', '<!-- a'],
      ['Raw', 'b -->'],
      [undefined, 'End.'],
    ]);
    expect(await compiled(project)).toEqual(files);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each([
    ['lines side by side', 'One.\n\n<div>\nx\n</div>\n\nEnd.\n'],
    ['front matter', '---\na: b\n---\n\nOne.\n'],
  ])('takes a style with no space that the ingest adds, for %s', async (_, file) => {
    const project = await taken({ 'a.md': file }, withSpacedRaw);
    expect(await rawStyles(project)).toEqual(['Raw', 'Raw Markup']);
    expect(await compiled(project)).toEqual({ 'a.md': file });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    expect(await rtfOf(project)).not.toContain('\\u10 ');
    await again(project, { 'b.md': file });
    expect(await rawStyles(project)).toEqual(['Raw', 'Raw Markup']);
  });

  it('keeps a page as it is, where the ingest adds a style for another one', async () => {
    const [held, fresh] = ['One.\n\n<!-- a\n\nb -->\n', 'One.\n\n<div>\nx\n</div>\n'];
    const project = await taken({ 'a.md': held }, withSpacedRaw);
    const both = { 'a.md': held, 'b.md': fresh };
    expect(await again(project, both)).toMatchObject({ leftOut: [], changedItems: 0, files: both });
    expect(await rawStyles(project)).toEqual(['Raw', 'Raw Markup']);
    expect(await again(project, both)).toMatchObject({ leftOut: [], changedItems: 0, files: both });
  });

  it('takes in an edit that the style holds, and names one that it does not', async () => {
    const file = 'One.\n\n<!-- a\n\nb -->\n\nEnd.\n';
    const project = await taken({ 'a.md': file }, withSpacedRaw);
    const held = file.replace('b', 'c');
    expect(await again(project, { 'a.md': held })).toMatchObject({
      leftOut: [],
      files: { 'a.md': held },
    });
    const out = await again(project, { 'a.md': held.replace('c', 'c\nd') });
    expect(out.files).toEqual({ 'a.md': held });
    expect(out.leftOut).toEqual([expect.stringContaining('space around each paragraph')]);
    expect(await rawStyles(project)).toEqual(['Raw']);
  });

  it('names an edit of front matter that the style does not hold', async () => {
    const file = '---\na: b\n---\n';
    const project = await taken({ 'a.md': file });
    await withSpacedRaw(await openInMemory(project.dir, project.files));
    expect(await compiled(project)).toEqual({ 'a.md': file });
    const result = await again(project, { 'a.md': file.replace('b', 'b\nc: d') });
    expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': file } });
    expect(result.leftOut).toEqual([expect.stringContaining('space around each paragraph')]);
  });
});
