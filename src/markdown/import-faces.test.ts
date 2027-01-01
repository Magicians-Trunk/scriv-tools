import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { latin1Text } from '../project/files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { isSealedMarkdown } from './items-markdown.ts';
import { styleRoles } from './style-mapping.ts';

/** An export but for its first line, which names the version of the item exported, and its seal. */
const body = (text: string) => text.slice(text.indexOf('\n'), text.lastIndexOf('\n<!-- exported '));

/**
 * The check-editor fixture, Scrivener's own RTF with only its words swapped, read once. Each test
 * imports into a copy of its files in memory of its own.
 */
const { dir, held } = heldFixture('check-editor.scriv');

/**
 * Exports the item as Markdown, changes it, imports and saves it, and gives its RTF before and
 * after.
 */
async function importChanged(item: string, from: string, to: string) {
  const files = held();
  const rtf = path.join(dir, 'Files', 'Data', item, 'content.rtf');
  const before = latin1Text(await files.promises.readFile(rtf));
  const project = await openInMemory(dir, files);
  const found = findItem(indexBinder(project.binder), item);
  const form = { roles: styleRoles(project) };
  const { markdown } = await exportItems(await readForEditing(project), [found], form);
  expect(markdown).toContain(from);
  const model = await readForEditing(project);
  const content = markdown.replace(from, to);
  const taken = await importItems(model, [found], { file: 'faces.md', content }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
  // It reads back as imported, the same words in bold, after the line that names its new version.
  const again = (
    await exportItems(await readForEditing(await openInMemory(dir, files)), [found], form)
  ).markdown;
  expect(isSealedMarkdown(again)).toBe(true);
  expect(body(again)).toBe(body(content));
  return { before, after: latin1Text(await files.promises.readFile(rtf)) };
}

describe('bold imported into Scrivener’s RTF', () => {
  it('is in Arial’s bold face, as Scrivener writes the bold around it', async () => {
    const { before, after } = await importChanged(
      '8C3996E4-5C1D-4490-96C9-F838186926CF',
      ': Viverrae Amettrist',
      ': **Viverrae** Amettrist',
    );
    // Scrivener's own bold in the list: Arial-BoldMT, `\f1`, and `\b`, then ArialMT again.
    expect(before).toContain(
      '\\f1\\fswiss\\fcharset0 Arial-BoldMT;\\f2\\fswiss\\fcharset0 ArialMT;',
    );
    expect(before).toContain('\n\\f1\\b {\\listtext\t\\uc0\\u8226 \t}Magnao\n\\f2\\b0 : Esselu');
    expect(after).toBe(
      before.replace(
        '\\f2\\b0 : Viverrae Amettrist\\\n',
        '\\f2\\b0 : \n\\f1\\b Viverrae\n\\f2\\b0  Amettrist\\\n',
      ),
    );
  });

  it('is in Menlo’s bold face, which the table lists already', async () => {
    const { before, after } = await importChanged(
      '14C845C3-2D6C-4AC5-9AF3-86D7AD6AF027',
      'inla rutrumd a ADIPISI',
      'inla **rutrumd** a ADIPISI',
    );
    // Scrivener's own bold Menlo, `\f1`, in the heading.
    expect(before).toContain(
      '\\f1\\fnil\\fcharset0 Menlo-Bold;\\f2\\fnil\\fcharset0 Menlo-Regular;',
    );
    expect(before).toContain('\n\\f1\\b\\fs36 Accu Adipisi\\\n');
    expect(after).toBe(
      before.replace(
        '\\f2 Nostrudcur inla rutrumd a ADIPISI',
        '\\f2 Nostrudcur inla \n\\f1\\b rutrumd\n\\f2\\b0  a ADIPISI',
      ),
    );
  });
});
