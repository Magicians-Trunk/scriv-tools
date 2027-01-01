import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { unreadFiles } from '../../test/unread-project.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import { textBytes } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { PlainLooks } from './plain-look.ts';

/** The project's settings, with a look of its own in 20 points, used for new documents or not. */
const preferences = (use: 'Yes' | 'No') =>
  `<ProjectPreferences Version="1.0"><UseProjectPreferences>${use}</UseProjectPreferences><TextFormatRTFData><![CDATA[${rtfDocument('\\fs40 stored')}]]></TextFormatRTFData></ProjectPreferences>`;

/** The look of plain text in item A, read as promises, with the documents that it read. */
async function lookOf(text: string, use: 'Yes' | 'No') {
  const { dir, files: whole } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  await whole.writeAll([
    [path.join(dir, 'Settings', 'projectpreferences.xml'), textBytes(preferences(use))],
  ]);
  const { files, asked } = unreadFiles({ dir, files: whole });
  const project = await openInMemory(dir, files);
  const look = await new PlainLooks(project, projectDocuments(dir, files).promises).of('A');
  return { look, read: asked.filter((file) => file.endsWith('content.rtf')).length };
}

describe('the look of plain text, read as promises', () => {
  it("is the project's own where it overrides the app's, with no document read", async () => {
    const { look, read } = await lookOf('\\fs30 words', 'Yes');
    expect(look).toMatchObject({ character: { size: 20 } });
    expect(read).toBe(0);
  });

  it('is that of the nearest plain text where it does not', async () => {
    const { look, read } = await lookOf('\\fs30 words', 'No');
    expect(look).toMatchObject({ character: { size: 15 } });
    expect(read).toBe(1);
  });

  it('is the one that the project stores where the binder holds no plain text', async () => {
    const { look } = await lookOf('', 'No');
    expect(look).toMatchObject({ character: { size: 20 } });
  });
});

/**
 * The looks of a project's items in binder order, where `sizes` gives the size of each one's plain
 * text, or none for an item with no text. `read` lists the items whose text a look read.
 */
async function looksOver(sizes: Record<string, number | undefined>) {
  const { dir, files } = fixtureFiles({ items: Object.keys(sizes).map((id) => ({ id })) });
  const project = await openInMemory(dir, files);
  const read: string[] = [];
  const looks = new PlainLooks(project, {
    async text(id) {
      read.push(id);
      const size = sizes[id];
      return readDocumentText(size === undefined ? '' : rtfDocument(`\\fs${size * 2} words`));
    },
  });
  return {
    project,
    read,
    looks,
    sizeIn: async (item: string) => (await looks.of(item))?.character.size,
  };
}

describe('the looks of plain text in many items', () => {
  it('come from the nearest plain text, and of two as near from the one before', async () => {
    const { sizeIn } = await looksOver({ A: 11, B: undefined, C: 13, D: undefined, E: undefined });
    expect(await sizeIn('B')).toBe(11);
    expect(await sizeIn('C')).toBe(13);
    expect(await sizeIn('D')).toBe(13);
    expect(await sizeIn('E')).toBe(13);
    expect(await sizeIn('NOT-IN-BINDER')).toBe(11);
  });

  it('read each text once, however many items ask', async () => {
    const ids = Array.from({ length: 20 }, (_, at) => `N${at}`);
    const { read, sizeIn } = await looksOver(Object.fromEntries(ids.map((id) => [id, undefined])));
    for (const id of [...ids, ...ids]) {
      expect(await sizeIn(id)).toBeUndefined();
    }
    const texts = read.filter((id) => ids.includes(id));
    expect(texts.toSorted()).toEqual(ids.toSorted());
  });

  it('read a text again once it changed, whether it held plain text or not', async () => {
    const sizes: Record<string, number | undefined> = { A: 11, B: undefined };
    const { read, looks, sizeIn } = await looksOver(sizes);
    expect(await sizeIn('B')).toBe(11);
    sizes.B = 14;
    looks.changed('B');
    expect(await sizeIn('B')).toBe(14);
    sizes.A = 12;
    looks.changed('A');
    looks.changed('NOT-IN-BINDER');
    expect(await sizeIn('A')).toBe(12);
    expect(read).toEqual(['B', 'A', 'B', 'A']);
  });

  it('go by the places of the items once the binder changed', async () => {
    const { project, looks, sizeIn } = await looksOver({ A: 11, B: undefined, C: 13 });
    expect(await sizeIn('B')).toBe(11);
    const draft = project.binder.find(({ type }) => type === 'DraftFolder')!;
    draft.children.splice(1, 0, newBinderItem('Text', 'New'));
    looks.moved();
    expect(await sizeIn('B')).toBe(13);
  });

  it('give each caller a copy', async () => {
    const { looks } = await looksOver({ A: 11 });
    const first = await looks.of('A');
    expect(await looks.of('A')).toEqual(first);
    expect(await looks.of('A')).not.toBe(first);
  });
});
