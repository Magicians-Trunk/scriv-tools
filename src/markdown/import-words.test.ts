import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { latin1Text } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

/** The check-editor fixture is Scrivener's own RTF, with only its words swapped. */
const ITEM = '14C845C3-2D6C-4AC5-9AF3-86D7AD6AF027';

/** The check-editor fixture, read once, and its item's RTF file. */
const { dir, held } = heldFixture('check-editor.scriv');
const RTF = path.join(dir, 'Files', 'Data', ITEM, 'content.rtf');

/** A copy of the check-editor fixture's files in memory, and its item's RTF as it reads now. */
function copied() {
  const files = held();
  return { files, rtf: async () => latin1Text(await files.promises.readFile(RTF)) };
}

/** Exports the item as Markdown, changes it, and imports and saves it. */
async function importChanged(files: MemoryFiles, change: (markdown: string) => string) {
  const project = await openInMemory(dir, files);
  const item = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const { markdown } = await exportItems(await readForEditing(project), [item], form);
  const model = await readForEditing(project);
  const content = change(markdown);
  const taken = await importItems(model, [item], { file: 'words.md', content }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
}

describe('an import that changes words in Scrivener’s RTF', () => {
  it('changes only those words’ bytes, and keeps every control word as written', async () => {
    const { files, rtf } = copied();
    const before = await rtf();
    // A paragraph of plain text between code spans, whose control words macOS writes in
    // another order and spacing than Scrivener did.
    expect(before).toContain('\\f0\\fs24 \\cf2 \\expnd0\\expndtw0\\kerning0\n<!$Scr_Cs::4>');
    expect(before.match(/Varius la DIGN/g)).toHaveLength(1);
    await importChanged(files, (markdown) => markdown.replace('Varius la DIGN', 'Varius lo DIGN'));
    expect(await rtf()).toBe(before.replace('Varius la DIGN', 'Varius lo DIGN'));
  });

  it('changes a word inside a code span, and words in two runs, and nothing else', async () => {
    const { files, rtf } = copied();
    const before = await rtf();
    await importChanged(files, (markdown) =>
      markdown.replace('`velitfe.duissint.odi`, par done', '`velitfe.changed.odi`, par dine'),
    );
    const after = before
      .replace('velitfe.duissint.odi\n', 'velitfe.changed.odi\n')
      .replace(', par done nami', ', par dine nami');
    expect(await rtf()).toBe(after);
  });
});

describe('an import that changes formatting or puts in paragraphs in Scrivener’s RTF', () => {
  it('changes only the bytes of a word made bold, its words and text', async () => {
    const { files, rtf } = copied();
    const before = await rtf();
    await importChanged(files, (markdown) =>
      markdown.replace('of a single ING', 'of a **single** ING'),
    );
    // In the bold face, the font table's fifth, then back to the list's own font.
    const bold = 'of a \n\\f4\\b single\n\\f3\\b0  ING';
    expect(await rtf()).toBe(before.replace('of a single ING', bold));
  });

  it('keeps an edited item’s RTF when a new item is put in just before it', async () => {
    const { files, rtf } = copied();
    const before = await rtf();
    const item = '* Iru par PROJECT';
    await importChanged(files, (markdown) =>
      markdown
        .replace(item, `* Nova sedo par PROJECT namsa tin quistel.\n${item}`)
        .replace('dophase', 'dephase'),
    );
    // The new item written as macOS writes it, under the marker it starts with, and the
    // source's formatting set again for the edited item after it, which keeps its bytes.
    const marker = '{\\listtext\t\\uc0\\u8226 \t}';
    const written =
      `${marker}\n\\plain \\f3\\b0\\fs29\\fsmilli14700 \\cf3 ` +
      `Nova sedo par PROJECT namsa tin quistel.\\\n\\kerning1\\expnd0\\expndtw0 `;
    const after = before
      .replace(`${marker}Iru par PROJECT`, `${written}${marker}Iru par PROJECT`)
      .replace('dophase', 'dephase');
    expect(await rtf()).toBe(after);
  });
});
