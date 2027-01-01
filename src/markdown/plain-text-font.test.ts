/**
 * Text put in beside a new code span, in a document with no plain paragraph to take its look from:
 * check-editor's AGENTS document (3CB2C715), as Scrivener wrote it, holds only headings and items
 * in its Bullet List style, which sets the size and leaves the face to the text.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { latin1Text } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { styleRoles } from './style-mapping.ts';

const ITEM = '3CB2C715-310E-45A0-AE61-F79F5373DCE9';

/** The check-editor fixture, read once. A copy of its files in memory for each test to change. */
const { dir, held: copied } = heldFixture('check-editor.scriv');

const rtfOf = async (files: MemoryFiles) =>
  latin1Text(await files.promises.readFile(path.join(dir, 'Files', 'Data', ITEM, 'content.rtf')));

/** Imports the item's Markdown, changed, and saves it. Fails on anything refused. */
async function importChanged(
  files: MemoryFiles,
  change: (markdown: string) => string,
): Promise<void> {
  const project = await openInMemory(dir, files);
  const item = findItem(indexBinder(project.binder), ITEM);
  const form = { roles: styleRoles(project) };
  const model = await readForEditing(project);
  const { markdown } = await exportItems(model, [item], form);
  const content = change(markdown);
  const taken = await importItems(model, [item], { file: 'agents.md', content }, form);
  expect([...taken.problems, ...taken.refused]).toEqual([]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, taken.edits),
  });
}

/** Scrivener's own text after the item's code span `cd`, in ArialMT at 14.7 points. */
const SCRIVENERS = "\\f2\\fs29\\fsmilli14700  porta'q";

describe('text put in after a new code span, where no plain paragraph gives a look', () => {
  it('keeps its font, written as Scrivener writes text after a code span', async () => {
    const files = copied();
    expect(await rtfOf(files)).toContain(`\n${SCRIVENERS}`);
    await importChanged(files, (markdown) =>
      markdown.replace("nuncfa, `fc` porta'q", "nuncfa, `pwd`, `fc` porta'q"),
    );
    const rtf = await rtfOf(files);
    // Without its font the text was written after `\plain`, which puts it in Helvetica, `\f0`.
    expect(rtf).not.toContain('\\plain');
    expect(rtf).toContain('\n\\f3\\fs22 pwd\n\\f2\\fs29\\fsmilli14700 \\cf2 <!$Scr_Cs::3>, ');
    const item = readRichText(rtf).paragraphs.find(({ content }) =>
      content.some(({ text }) => text === 'pwd'),
    );
    const fonts = item?.content.map(({ text, format }) => [text, format.font?.name]);
    expect(fonts).toContainEqual(['<!$Scr_Cs::3>, <$Scr_Cs::3>', 'ArialMT']);
    expect(fonts?.filter(([, font]) => font === undefined)).toEqual([]);
  });
});
