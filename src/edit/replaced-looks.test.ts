/**
 * Words replaced in text whose look differs from its paragraph style's: the new words are written
 * as the text they replace is, in its RTF and as read back.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { readDocumentText } from '../document/document.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { ItemEdit } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { createProject } from '../project/new-project.ts';
import { saveProject } from '../project/save.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { MACHINE } from '../../test/written-on.ts';

/** A new project's one document, written and edited through the structured form. */
async function document() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Docs', MACHINE, files, {
    now: new Date(2026, 10, 12),
  });
  const item = project.binder[0]!.children[0]!;
  const file = path.join(project.dir, 'Files/Data', item.id, 'content.rtf');
  const save = async (edits: ItemEdit[]) => {
    const model = await readForEditing(project);
    await saveProject(project, {
      documents: await applyEdits(project, model.documents.promises, edits),
    });
  };
  const write = async (change: (paragraphs: WrittenParagraph[]) => WrittenParagraph[]) => {
    const forms = await typedForms(await readForEditing(project), [item]);
    const paragraphs = change(structuredClone(forms.structured[0]!.paragraphs));
    const { edits, problems, refused } = await forms.paragraphEdits([
      { item: item.id, paragraphs },
    ]);
    expect([problems, refused]).toEqual([[], []]);
    await save(edits);
  };
  const rtf = async () => new TextDecoder().decode(await files.promises.readFile(file));
  /** Each run's text with whether it is bold and italic, as the RTF reads. */
  const looks = async () =>
    readRichText(await rtf()).paragraphs.flatMap(({ content }) =>
      content.map(({ text, format }) => [text, !!format.bold, !!format.italic]),
    );
  return { project, item, save, write, rtf, looks };
}

/** The pieces of the first paragraph with one word's text changed. */
const reworded =
  (was: string, now: string) =>
  ([first, ...rest]: WrittenParagraph[]): WrittenParagraph[] => [
    {
      ...first!,
      text: first!.text.map((piece) => ({ ...piece, text: piece.text.replace(was, now) })),
    },
    ...rest,
  ];

describe('words replaced in a different look from their paragraph style', () => {
  it('stay unbold in a code span inside a bold heading', async () => {
    const { write, looks } = await document();
    const code = { text: 'abc', style: 'Code Span' };
    await write(() => [{ style: 'Heading 1', level: 1, text: [code, { text: ' title' }] }]);
    expect(await looks()).toContainEqual(['abc', false, false]);
    await write(reworded('abc', 'abd'));
    expect(await looks()).toContainEqual(['abd', false, false]);
    expect((await looks()).find(([text]) => String(text).includes(' title'))?.[1]).toBe(true);
  });

  it('keep a bold or italic look as a look, not the style it is written in', async () => {
    const { item, save, write, rtf, looks } = await document();
    await write(() => [{ text: [{ text: 'one two three' }] }]);
    const bold = { kind: 'look', paragraph: 0, start: 0, end: 3, bold: true } as const;
    const italic = { kind: 'look', paragraph: 0, start: 4, end: 7, italic: true } as const;
    await save([bold, italic].map((edit) => ({ item: item.id, edit })));
    await write((paragraphs) => reworded('one', 'ono')(reworded('two', 'tuo')(paragraphs)));
    expect(await rtf()).not.toContain('<$Scr_Cs::');
    expect(await looks()).toEqual([
      ['ono', true, false],
      [' ', false, false],
      ['tuo', false, true],
      [' three', false, false],
    ]);
  });

  it("keep their italics where a paragraph style's sample is italic but gives none", async () => {
    const { project, item, save, write, looks } = await document();
    const quote = project.styles.find(({ name }) => name === 'Block Quote')!;
    const sample = '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;}\\pard\\f0\\i\\fs26 Attributes}';
    Object.assign(quote, { format: readDocumentText(sample) } satisfies Partial<typeof quote>);
    await write(() => [{ style: 'Block Quote', text: [{ text: 'one two three' }] }]);
    const italic = { kind: 'look', paragraph: 0, start: 4, end: 7, italic: true } as const;
    await save([{ item: item.id, edit: italic }]);
    expect(
      (await typedForms(await readForEditing(project), [item])).structured[0]?.paragraphs,
    ).toEqual([
      {
        style: 'Block Quote',
        text: [{ text: 'one ' }, { text: 'two', italic: true }, { text: ' three' }],
      },
    ]);
    await write(reworded('two', 'tuo'));
    expect(await looks()).toContainEqual(['tuo', false, true]);
  });
});
