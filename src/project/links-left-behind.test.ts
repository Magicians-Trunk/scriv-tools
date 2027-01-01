import { describe, expect, it } from 'vite-plus/test';
import { addItem } from '../binder/binder-place.ts';
import { projectDocuments } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { link, rtfDocument } from '../../test/rtf-builder.ts';
import { MACHINE } from '../../test/written-on.ts';
import { copyItems } from './copy-items.ts';
import { textBytes } from './files.ts';
import { linksLeftBehind, withoutLinksOut } from './links-left-behind.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { draftFolder } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';

/** Writes one of an item's files. */
const put = ({ dir, files }: Project, id: string, file: string, text: string) =>
  files.writeAll([[`${dir}/Files/Data/${id}/${file}`, textBytes(text)]]);

/** A project in memory whose Draft holds Linking, which links to Kept twice, and Kept. */
async function source() {
  const made = await createProject('/work', 'Source', MACHINE, memoryFiles());
  const draft = draftFolder(made);
  const linking = addItem(made, 'Text', 'Linking', { parent: draft });
  const kept = addItem(made, 'Text', 'Kept', { parent: draft });
  await put(
    made,
    linking.id,
    'content.rtf',
    rtfDocument(`See ${link(`scrivlnk://${kept.id}`, 'kept')}.`),
  );
  await put(
    made,
    linking.id,
    'notes.rtf',
    rtfDocument(`Also ${link(`scrivlnk://${kept.id}`, 'it')}.`),
  );
  await put(made, kept.id, 'content.rtf', rtfDocument('Kept words.'));
  await saveProject(made);
  return { made, linking, kept };
}

describe('linksLeftBehind', () => {
  it('names each copied item that links to items left behind, and how many times', async () => {
    const { made, linking, kept } = await source();
    expect(await linksLeftBehind(await copyItems(made, [linking.id]))).toEqual([
      { id: linking.id, title: 'Linking', links: 2, words: ['kept', 'it'] },
    ]);
    expect(await linksLeftBehind(await copyItems(made, [linking.id, kept.id]))).toEqual([]);
  });
});

describe('withoutLinksOut', () => {
  it('takes out each link to an item left behind, keeps its words, and counts it', async () => {
    const { made, linking } = await source();
    const document = await projectDocuments(made.dir, made.files).promises.text(
      linking.id,
      'content',
    );
    let out = 0;
    const taken = withoutLinksOut(document, new Set([linking.id]), () => (out += 1));
    expect(out).toBe(1);
    const [paragraph] = taken.paragraphs;
    expect(markupText(paragraph!.content)).toBe('See kept.');
    expect(paragraph!.content.some(({ kind }) => kind === 'link')).toBe(false);
  });
});
