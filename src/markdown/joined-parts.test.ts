import { describe, expect, it } from 'vite-plus/test';
import { again, exclude, itemsOf, taken, wrapped } from '../../test/ingest-again.ts';
import { compiled, fromFolder, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { plainDocument } from '../document/document.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

/** A project whose items hold these texts, with no space after a paragraph and no title in the file. */
async function typed(texts: readonly string[], prefix = ''): Promise<Blank> {
  const file = texts.map((_, at) => `# ${at}\n\nText.\n`).join('\n');
  const project = await taken({ 'a.md': file }, titledTexts, fromFolder);
  await wrapped(await openInMemory(project.dir, project.files), { titles: false, prefix });
  const items = await itemsOf(project, 'a.md');
  const documents = new Map(
    items.map(({ id }, at) => [id, { content: plainDocument(texts[at]!) }] as const),
  );
  await saveProject(await openInMemory(project.dir, project.files), { documents });
  return project;
}

/** Takes the items at some places out of the compile, and gives the file that it writes then. */
async function without(project: Blank, places: readonly number[]): Promise<string> {
  const items = await itemsOf(project, 'a.md');
  const opened = await openInMemory(project.dir, project.files);
  const ids = new Set(places.map((at) => items[at]!.id));
  flatten(opened.binder)
    .filter(({ id }) => ids.has(id))
    .forEach(exclude);
  await saveProject(opened, {});
  return (await compiled(project))['a.md']!;
}

const THREE = ['First.', 'Second.', 'Third.'];

describe('an item that the compile leaves out, which a line break joins to the text beside it', () => {
  it.each<[string, string[], number[], string]>([
    ['the last one', ['First.', 'Second.'], [1], 'First.'],
    ['one between two', THREE, [1], 'First.  \nThird.'],
    ['the first one', THREE, [0], 'Second.  \nThird.'],
    ['two side by side', THREE, [0, 1], 'Third.'],
    ['each one but the one between', THREE, [0, 2], 'Second.'],
    ['one of two lines', ['First.', 'a\nb', 'Third.'], [1], 'First.  \nThird.'],
    ['one of two paragraphs', ['First.', 'a\n\nb', 'Third.'], [1], 'First.  \nThird.'],
    ['one of three paragraphs', ['First.', 'a\n\nb\n\nc', 'Third.'], [1], 'First.  \nThird.'],
  ])('is not added again: %s', async (_, texts, out, now) => {
    const project = await typed(texts);
    const full = (await compiled(project))['a.md']!;
    expect(full).toContain('  \n');
    expect(await without(project, out)).toBe(now);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': now }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(out.length);
    expect(result.standing.join()).toContain('is excluded from the compile');
  });

  it('stays out beside an edit, which comes in', async () => {
    const project = await typed(THREE);
    const full = (await compiled(project))['a.md']!;
    await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace('First', 'Other') });
    const files = { 'a.md': 'Other.  \nThird.' };
    expect(result).toMatchObject({ files, leftOut: [], changedItems: 1 });
    expect(result.standing).toHaveLength(1);
    expect(await again(project)).toMatchObject({ files, leftOut: [], changedItems: 0 });
  });

  it('stays out beside edits on both sides of it', async () => {
    const project = await typed(THREE);
    const full = (await compiled(project))['a.md']!;
    await without(project, [1]);
    const now = full.replace('First', 'Other').replace('Third', 'Last');
    const result = await again(project, { 'a.md': now });
    expect(result.files).toEqual({ 'a.md': 'Other.  \nLast.' });
    expect(result.standing).toHaveLength(1);
  });

  it.each([
    ['the last paragraph', 'b', 'a'],
    ['the first paragraph', 'a', 'b'],
  ])('keeps the changes of the file out where it lacks %s of the item', async (_, gone, held) => {
    const project = await typed(['First.', 'a\n\nb', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    const was = await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace(gone, 'New.') });
    expect(result).toMatchObject({ files: { 'a.md': was }, changedItems: 0, standing: [] });
    expect(result.leftOut).toEqual([
      `a.md: its changes stay out, since a project can't keep "${held}" apart from the text that they put beside it.`,
    ]);
  });

  it('keeps the changes of the file out where it ends before the last paragraph of the item', async () => {
    const project = await typed(['First.', 'a\n\nb']);
    expect(await compiled(project)).toEqual({ 'a.md': 'First.  \na\n\nb' });
    await without(project, [1]);
    const result = await again(project, { 'a.md': 'First.  \na' });
    expect(result).toMatchObject({ files: { 'a.md': 'First.' }, changedItems: 0 });
    expect(result.leftOut).toEqual([expect.stringContaining(`can't keep "a" apart`)]);
  });

  it.each([
    ['in another line', (file: string) => file.replace('Third', 'Last')],
    ['in the line above', (file: string) => file.replace('Hi', 'Hey')],
  ])('keeps the same words of another item, with an edit %s', async (_, edit) => {
    const project = await typed(['Hi.  \nYes.', 'Yes.', 'Third.']);
    const was = await without(project, [1]);
    const now = edit(was);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ files: { 'a.md': now }, leftOut: [], standing: [] });
  });

  it('takes the words of the item out, and not the same words of another item', async () => {
    const project = await typed(['Hi.  \nYes.', 'Yes.', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    const was = await without(project, [1]);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': was }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(1);
  });

  it('takes the words out where the item had them, after the same words of another item', async () => {
    const project = await typed(['Hi.  \nYes.', 'Third.', 'Yes.']);
    const full = (await compiled(project))['a.md']!;
    expect(full).toBe('Hi.  \nYes.  \nThird.  \nYes.');
    const was = await without(project, [2]);
    const result = await again(project, { 'a.md': full });
    expect(result).toMatchObject({ files: { 'a.md': was }, leftOut: [], changedItems: 0 });
    expect(result.standing).toHaveLength(1);
  });

  it('says nothing of an item with no words', async () => {
    const project = await typed(['First.  \nmore', '', 'Third.']);
    const full = (await compiled(project))['a.md']!;
    expect(await without(project, [1])).toBe(full);
    const now = full.replace('First', 'Other');
    expect(await again(project, { 'a.md': now })).toMatchObject({
      files: { 'a.md': now },
      leftOut: [],
      standing: [],
    });
  });

  it('is not added again between two whose layout writes words before the text', async () => {
    const project = await typed(THREE, 'Note: ');
    const full = (await compiled(project))['a.md']!;
    expect(full).toBe('Note: First.  \nNote: Second.  \nNote: Third.');
    await without(project, [1]);
    const result = await again(project, { 'a.md': full.replace('First', 'Other') });
    const files = { 'a.md': 'Note: Other.  \nNote: Third.' };
    expect(result).toMatchObject({ files, leftOut: [], changedItems: 1 });
    expect(result.standing).toHaveLength(1);
  });

  it('keeps a new section of a layout out of the item above it', async () => {
    const project = await typed(['First.'], 'Note: ');
    const result = await again(project, { 'a.md': 'Note: First.  \nNote: New.' });
    expect(result).toMatchObject({ files: { 'a.md': 'Note: First.' }, changedItems: 0 });
    expect(result.leftOut).toEqual([expect.stringContaining(`can't keep "Note: New." apart`)]);
  });
});
