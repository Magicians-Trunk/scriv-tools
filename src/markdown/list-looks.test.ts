import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { latin1Text } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/**
 * Scrivener's own list in the check-editor fixture: items in its Bullet List style, a
 * Paragraph+Character style, each of which starts with a bold run, as Scrivener wrote them.
 */
const ITEM = '8C3996E4-5C1D-4490-96C9-F838186926CF';

/** The check-editor fixture, read once. A copy of its files in memory for each test to change. */
const { dir, held: copied } = heldFixture('check-editor.scriv');

/** The item as Markdown export writes it. */
async function exported(files: MemoryFiles): Promise<string> {
  const project = await openInMemory(dir, files);
  const item = findItem(indexBinder(project.binder), ITEM);
  return (await exportItems(await readForEditing(project), [item], { roles: styleRoles(project) }))
    .markdown;
}

/** The item as Markdown export writes it from the fixture as Scrivener wrote it, exported once. */
let fresh: string;

beforeAll(async () => {
  fresh = await exported(copied());
});

/** The copies that an import has changed, whose export is not the fixture's. */
const imported = new WeakSet<MemoryFiles>();

/** Imports the item's Markdown, changed, and saves it. Fails on anything refused. */
async function importChanged(
  files: MemoryFiles,
  change: (markdown: string) => string,
): Promise<void> {
  const project = await openInMemory(dir, files);
  const item = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const model = await readForEditing(project);
  // A copy no import has changed exports as the fixture does, which every test starts from.
  const markdown = imported.has(files) ? await exported(files) : fresh;
  const content = change(markdown);
  const taken = await importItems(model, [item], { file: 'list.md', content }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  imported.add(files);
}

/** The paragraph that starts with these words, as the item now reads. */
async function paragraphOf(files: MemoryFiles, start: string) {
  const project = await openInMemory(dir, files);
  const { documents } = await readForEditing(project);
  const read = readParagraphs(project, await documents.promises.text(ITEM));
  return read.find(({ text }) =>
    text
      .map((piece) => piece.text)
      .join('')
      .startsWith(start),
  );
}

const EGETI = '* **Egeti**: Quiame eanu ultricesimp velitfaci-style\n';

describe('bold in a list item, as Scrivener holds it', () => {
  it('takes a new item with a bold run', async () => {
    const files = copied();
    await importChanged(files, (markdown) =>
      markdown.replace(EGETI, `${EGETI}* **Nova**: lorem\n`),
    );
    expect(await exported(files)).toContain(`${EGETI}* **Nova**: lorem\n`);
    expect(await paragraphOf(files, 'Nova')).toMatchObject({
      style: 'Bullet List',
      text: [{ text: 'Nova', bold: true }, { text: ': lorem' }],
      list: { ordered: false, level: 0 },
    });
  });

  it('writes a new item’s list and level as Scrivener writes the items around it', async () => {
    const files = copied();
    const rtf = path.join(dir, 'Files', 'Data', ITEM, 'content.rtf');
    // An item's RTF from the paragraph mark before it to its marker.
    const lead = async (word: string) => {
      const written = latin1Text(await files.promises.readFile(rtf));
      const at = written.lastIndexOf('{\\listtext', written.indexOf(word));
      return written.slice(written.lastIndexOf('\\\n', at) + 2, at);
    };
    // Scrivener names the list and level again where an item's marker turns bold on, after an
    // item ended in the regular face, and not where the marker goes on as the item before.
    expect(await lead('Magnao')).toBe('\\ls2\\ilvl0\n\\f1\\b ');
    expect(await lead('Egeti')).toBe('\\ls2\\ilvl0\n\\f1\\b ');
    expect(await lead("\\'93Maecenasvi")).toBe('');
    await importChanged(files, (markdown) =>
      markdown
        .replace(EGETI, `${EGETI}* **Nova**: lorem\n`)
        .replace('* “Maecenasvi” crasinte\n', '* “Maecenasvi” crasinte\n* Plain new\n'),
    );
    expect(await lead('Nova')).toMatch(/^\\ls2\\ilvl0\n\\f1\\b $/);
    expect(await lead('Plain new')).toBe('');
    expect(await lead('Egeti')).toBe('\\ls2\\ilvl0\n\\f1\\b ');
  });

  it('takes a paragraph typed over as an item with a bold run', async () => {
    const files = copied();
    await importChanged(files, (markdown) =>
      markdown.replace('## Pulvinarv\n\n', '* **Nova**: lorem\n'),
    );
    expect(await exported(files)).toContain('* **Nova**: lorem\n* Orciali-style');
    expect(await paragraphOf(files, 'Nova')).toMatchObject({
      style: 'Bullet List',
      text: [{ text: 'Nova', bold: true }, { text: ': lorem' }],
    });
  });

  describe('an item that leaves the list', () => {
    const plain = EGETI.slice(2);
    let taken: MemoryFiles;
    beforeAll(async () => {
      taken = copied();
      await importChanged(taken, (markdown) => markdown.replace(EGETI, `\n${plain}\n`));
    });

    it('keeps its bold', async () => {
      const left = await paragraphOf(taken, 'Egeti');
      expect(left).toMatchObject({
        text: [
          { text: 'Egeti', bold: true },
          { text: ': Quiame eanu ultricesimp velitfaci-style' },
        ],
      });
      expect(left?.list).toBeUndefined();
    });

    it('keeps its bold when it comes back into it', async () => {
      const files = taken.copy();
      imported.add(files);
      await importChanged(files, (markdown) => markdown.replace(`\n${plain}`, EGETI));
      expect(await paragraphOf(files, 'Egeti')).toMatchObject({
        style: 'Bullet List',
        text: [
          { text: 'Egeti', bold: true },
          { text: ': Quiame eanu ultricesimp velitfaci-style' },
        ],
      });
      expect(await exported(files)).toContain(EGETI);
    });
  });
});

/** The item's RTF in a copy of the fixture's files. */
const rtfOf = async (files: MemoryFiles) =>
  latin1Text(await files.promises.readFile(path.join(dir, 'Files', 'Data', ITEM, 'content.rtf')));

/** Scrivener's bold `Magnao` in Arial-BoldMT, and its regular text after in ArialMT. */
const MAGNAO = '\\f1\\b {\\listtext\t\\uc0\\u8226 \t}Magnao\n\\f2\\b0 : Esselu';

/** The same item with `Magnao` no longer bold: in ArialMT, as Scrivener writes the text after. */
const UNBOLD = '\\f1\\b {\\listtext\t\\uc0\\u8226 \t}\n\\f2\\b0 Magnao: Esselu';

describe('bold taken off text in a bold face, as Scrivener writes text that is not bold', () => {
  it('goes back to the regular face when an import takes the bold off', async () => {
    const files = copied();
    const before = await rtfOf(files);
    expect(before).toContain(MAGNAO);
    await importChanged(files, (markdown) => markdown.replace('**Magnao**', 'Magnao'));
    expect(await rtfOf(files)).toBe(before.replace(MAGNAO, UNBOLD));
    expect((await paragraphOf(files, 'Magnao'))?.text).toEqual([
      { text: 'Magnao: Esselu Dictumph, crasinte ar sedtem doir amettrist' },
    ]);
  });

  it('goes back to the regular face when a look edit takes the bold off', async () => {
    const files = copied();
    const before = await rtfOf(files);
    const { paragraph } = (await paragraphOf(files, 'Magnao'))!;
    const project = await openInMemory(dir, files);
    const { documents } = await readForEditing(project);
    const edit = { kind: 'look', paragraph, start: 0, end: 6, bold: false } as const;
    await saveProject(project, {
      documents: await applyEdits(project, documents.promises, [{ item: ITEM, edit }]),
    });
    expect(await rtfOf(files)).toBe(before.replace(MAGNAO, UNBOLD));
  });
});

describe('a new item, written as Scrivener writes the items around it', () => {
  it('goes on in the look of a plain item before it, with nothing set again', async () => {
    const files = copied();
    const before = await rtfOf(files);
    // Scrivener's own item in that look: its marker and text with no words (line 43).
    const maecenas = "{\\listtext\t\\uc0\\u8226 \t}\\'93Maecenasvi\\'94 crasinte\\\n";
    expect(before).toContain(maecenas);
    await importChanged(files, (markdown) =>
      markdown.replace('* “Maecenasvi” crasinte\n', '* “Maecenasvi” crasinte\n* Plain new\n'),
    );
    const added = `${maecenas}{\\listtext\t\\uc0\\u8226 \t}Plain new\\\n`;
    expect(await rtfOf(files)).toBe(before.replace(maecenas, added));
    expect((await paragraphOf(files, 'Plain new'))?.text).toEqual([{ text: 'Plain new' }]);
  });

  it('turns its bold off with `\\b0` in the regular face, as Scrivener does', async () => {
    const files = copied();
    const before = await rtfOf(files);
    // Scrivener's own item with a bold run (lines 29-31).
    const egeti = '\\f2\\b0 : Quiame eanu ultricesimp velitfaci-style\\\n';
    expect(before).toContain(`\\ls2\\ilvl0\n\\f1\\b {\\listtext\t\\uc0\\u8226 \t}Egeti\n${egeti}`);
    await importChanged(files, (markdown) =>
      markdown.replace(EGETI, `${EGETI}* **Nova**: lorem\n`),
    );
    const nova = '\\ls2\\ilvl0\n\\f1\\b {\\listtext\t\\uc0\\u8226 \t}Nova\n\\f2\\b0 : lorem\\\n';
    expect(await rtfOf(files)).toBe(before.replace(egeti, `${egeti}${nova}`));
  });
});
