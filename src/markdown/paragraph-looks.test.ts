import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { latin1Text } from '../project/files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import type { ItemParagraphs } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/**
 * The check-editor fixture, Scrivener's own RTF with only its words swapped, read once; each test
 * imports into a copy of its files in memory of its own.
 */
const { dir, held } = heldFixture('check-editor.scriv');

/** An item whose headings and Attribution lines Scrivener wrote in Menlo, not their styles' Arial. */
const MENLO = '89F28B58-6B9D-4FEB-A9AB-677FB3FDBD85';
/** An item Scrivener wrote in its styles' looks: its Attribution line is in ArialMT. */
const PLAIN = '08A18D14-370A-4182-87D3-961C10E1F631';

const rtfOf = async (files: MemoryFiles, item: string) =>
  latin1Text(await files.promises.readFile(path.join(dir, 'Files', 'Data', item, 'content.rtf')));

/** The item's JSON form, as export writes it. */
async function exported(files: MemoryFiles, item: string): Promise<ItemParagraphs> {
  const project = await openInMemory(dir, files);
  const found = findItem(indexBinder(project.binder), item);
  const form = { roles: styleRoles(project) };
  return (await exportItems(await readForEditing(project), [found], form)).structured[0]!;
}

/** Imports the item's JSON form, changed, and saves what it takes. */
async function imported(files: MemoryFiles, item: string, change: (form: ItemParagraphs) => void) {
  const form = structuredClone(await exported(files, item));
  change(form);
  const project = await openInMemory(dir, files);
  const found = findItem(indexBinder(project.binder), item);
  const model = await readForEditing(project);
  const roles = { roles: styleRoles(project) };
  const content = JSON.stringify([form]);
  const taken = await importItems(model, [found], { file: 'looks.json', content }, roles);
  if (taken.edits.length > 0) {
    await saveProject(project, {
      documents: await applyEdits(project, model.documents.promises, taken.edits),
    });
  }
  return taken;
}

/** The paragraph whose words are these. */
const withWords = (form: ItemParagraphs, words: string): WrittenParagraph =>
  form.paragraphs.find(({ text }) => text.map((piece) => piece.text).join('') === words)!;

describe('a paragraph’s direct look in the JSON form', () => {
  it('is shown where Scrivener wrote the text in another font than its style’s', async () => {
    const form = await exported(held(), MENLO);
    expect(withWords(form, 'faucibus.dov')).toMatchObject({
      style: 'Attribution',
      look: { font: 'Menlo-Regular', size: 12.7 },
    });
    // Menlo-Bold is Menlo in bold: the face is the piece's bold, the font its family.
    expect(withWords(form, 'TortORT')).toMatchObject({
      style: 'Heading 2',
      look: { font: 'Menlo-Regular', size: 14.7 },
    });
  });

  it('is left out where the text is in its style’s look, or the body’s', async () => {
    const form = await exported(held(), PLAIN);
    expect(form.paragraphs.every((paragraph) => !('look' in paragraph))).toBe(true);
    // Its Code Span is in Menlo, as the character style gives it: no look of the paragraph's.
    const spanned = form.paragraphs.find(({ text }) => text.some((piece) => piece.style));
    expect(spanned).toBeDefined();
    const body = (await exported(held(), MENLO)).paragraphs.find(({ text }) =>
      text[0]?.text.startsWith('Arcufr a ADIPISI'),
    );
    expect(body).toMatchObject({ text: expect.any(Array) });
    expect(body).not.toHaveProperty('look');
  });

  it('as null, puts the text in its style’s font, as Scrivener writes an Attribution', async () => {
    const files = held();
    const before = await rtfOf(files, MENLO);
    // Scrivener's own Attribution lines, in ArialMT at its style's size, the mark after one in
    // the body's size, ArialMT not named again.
    expect(await rtfOf(files, PLAIN)).toContain('\n\\f2\\fs25\\fsmilli12700 voluptate.ru\\\n');
    expect(await rtfOf(files, 'A15FA3A8-3609-4540-92AE-8FFBFE12E81E')).toContain(
      '\n\\f2\\fs25\\fsmilli12700 qo.nihi.odi\n\\fs29\\fsmilli14700 \\cf0 \\kerning1\\expnd0\\expndtw0 \\\n',
    );
    expect(before).toContain('\\f2\\fswiss\\fcharset0 ArialMT;');
    const taken = await imported(files, MENLO, (form) => {
      withWords(form, 'faucibus.dov').look = null;
    });
    expect([...taken.problems, ...taken.refused]).toEqual([]);
    expect(await rtfOf(files, MENLO)).toBe(
      before.replace(
        '\\f3\\fs25\\fsmilli12700 faucibus.dov\n\\f2\\fs29',
        '\\f2\\fs25\\fsmilli12700 faucibus.dov\n\\fs29',
      ),
    );
    const again = await exported(files, MENLO);
    expect(withWords(again, 'faucibus.dov')).not.toHaveProperty('look');
    expect(withWords(again, 'TortORT')).toHaveProperty('look');
  });

  it('as null on a heading, puts it in its family’s bold face', async () => {
    const files = held();
    const taken = await imported(files, MENLO, (form) => {
      withWords(form, 'TortORT').look = null;
    });
    expect([...taken.problems, ...taken.refused]).toEqual([]);
    expect(withWords(await exported(files, MENLO), 'TortORT')).not.toHaveProperty('look');
    expect(await rtfOf(files, MENLO)).toContain(' Arial-BoldMT;');
  });

  it('as null with a new style, puts the text in the new style’s look', async () => {
    const files = held();
    const taken = await imported(files, MENLO, (form) => {
      const paragraph = withWords(form, 'faucibus.dov');
      paragraph.style = 'Caption';
      paragraph.look = null;
    });
    expect([...taken.problems, ...taken.refused]).toEqual([]);
    const again = withWords(await exported(files, MENLO), 'faucibus.dov');
    expect(again).toMatchObject({ style: 'Caption' });
    expect(again).not.toHaveProperty('look');
  });

  it('unchanged, or null where there is none, changes nothing', async () => {
    const files = held();
    const before = await rtfOf(files, MENLO);
    const taken = await imported(files, MENLO, (form) => {
      withWords(form, '').look = null;
    });
    expect(taken).toMatchObject({ edits: [], problems: [], refused: [] });
    expect(await rtfOf(files, MENLO)).toBe(before);
  });

  it('unchanged, keeps the text’s font while its words change', async () => {
    const files = held();
    const taken = await imported(files, MENLO, (form) => {
      withWords(form, 'faucibus.dov').text = [{ text: 'faucibus.est' }];
    });
    expect([...taken.problems, ...taken.refused]).toEqual([]);
    expect(await rtfOf(files, MENLO)).toContain('\\f3\\fs25\\fsmilli12700 faucibus.est');
    expect(withWords(await exported(files, MENLO), 'faucibus.est')).toHaveProperty('look');
  });

  it('set to another look is refused, and nothing is written', async () => {
    const files = held();
    const before = await rtfOf(files, MENLO);
    const taken = await imported(files, MENLO, (form) => {
      withWords(form, 'faucibus.dov').look = { font: 'Courier', size: 12 };
    });
    expect(taken.edits).toEqual([]);
    expect(taken.refused).toEqual([
      {
        item: MENLO,
        reason:
          "It sets a paragraph's \"look\", and an edit takes only null there. null puts its text in its style's font and size, or the body's.",
      },
    ]);
    expect(await rtfOf(files, MENLO)).toBe(before);
  });

  it('given a new paragraph is refused', async () => {
    const files = held();
    const taken = await imported(files, MENLO, (form) => {
      form.paragraphs.push({ text: [{ text: 'New' }], look: { font: 'Menlo-Regular', size: 11 } });
    });
    expect(taken.refused.map(({ item }) => item)).toEqual([MENLO]);
    expect(taken.edits).toEqual([]);
  });
});
