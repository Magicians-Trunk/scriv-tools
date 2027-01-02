/** A project of an older ingest, whose inner item of a list is in a list style, for tests. */
import * as path from 'pathe';
import { flatten, openInMemory } from '../src/project/project.ts';
import { formsOf, made, reread, save } from './editable-project.ts';
import { blank, ingested, put, ROOT } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** A file with a list in a list. */
export const NESTED = {
  'a.md': '* one\n    * inner\n* two\n\nWords.\n\n1. first\n2. second\n',
};

/** The item of the file, by its ID. */
export async function itemIn(project: Blank): Promise<string> {
  const { binder } = await openInMemory(project.dir, project.files);
  const items = flatten(binder).filter(({ type }) => type === 'Text');
  const found = items.filter(({ id }) => project.files.all().has(textOf(project, id)));
  return found.at(-1)!.id;
}

/** The path of an item's text. */
const textOf = ({ dir }: Blank, id: string) => path.join(dir, 'Files', 'Data', id, 'content.rtf');

/** Puts each bulleted item in the style Bullet List, as an older ingest did. */
export async function styleItems(project: Blank): Promise<void> {
  const model = await reread(project.dir, project.files);
  const item = await itemIn(project);
  const forms = await formsOf(model, [item]);
  const paragraphs = structuredClone(forms.structured[0]!.paragraphs);
  for (const paragraph of paragraphs.filter(({ list }) => list?.ordered === false)) {
    paragraph.style = 'Bullet List';
  }
  await save(model, made(await forms.paragraphEdits([{ item, paragraphs }])));
}

/** A project of an older ingest, whose inner item is in the list style too, and its item. */
export async function older(): Promise<{ project: Blank; item: string }> {
  const project = await blank(NESTED);
  await ingested(project);
  await styleItems(project);
  return { project, item: await itemIn(project) };
}

/** NESTED as a compile with no indent of a list writes it. */
export const FLAT = '* one\n* inner\n* two\n\nWords.\n\n1. first\n2. second\n';

/** Puts a text in the folder's file, whose name gives its item's ID from now on, and gives its path. */
export async function renamed(project: Blank, id: string, text: string): Promise<string> {
  const name = `a [${id}].md`;
  await put(project, { [name]: text });
  await project.files.promises.rm(path.join(ROOT, 'a.md'));
  return path.join(ROOT, name);
}
