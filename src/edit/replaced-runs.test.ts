/**
 * A paragraph's text replaced whole through a form: where its runs can still be told apart, each
 * keeps its own look, in its RTF and as read back.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { PLAIN } from '../../test/rtf-builder.ts';
import { applyEdits, readForEditing } from './editable.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { saveProject } from '../project/save.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';

/** A one-paragraph document given `text` in the structured form, saved: its RTF and its runs. */
async function replaced(rtf: string, text: WrittenParagraph['text']) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: `${PLAIN}${rtf}` }] });
  const model = await readForEditing(await openInMemory(dir, files));
  const forms = await typedForms(model, [model.project.binder[0]!.children[0]!]);
  const paragraphs = forms.structured[0]!.paragraphs.map((paragraph) => ({ ...paragraph, text }));
  const { edits } = await forms.paragraphEdits([{ item: 'A', paragraphs }]);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, edits),
  });
  const written = latin1Text(
    await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf')),
  );
  const runs = readRichText(written).paragraphs[0]!.content.map(({ text: words, format }) => [
    words,
    format.font?.name,
    !!format.bold,
  ]);
  return { written, runs };
}

describe('a paragraph whose words are all replaced', () => {
  it('keeps each run in its font where the form shows them as one, as long as they were', async () => {
    const { written, runs } = await replaced('\\f0 mail to \\f1 tom\\f0  at noon', [
      { text: 'note at mol in town' },
    ]);
    expect(written).toContain('\\f1 mol');
    expect(runs).toEqual([
      ['note at ', 'Helvetica', false],
      ['mol', 'Menlo-Regular', false],
      [' in town', 'Helvetica', false],
    ]);
  });

  it('keeps each run that looks apart in its own font, whatever words it now holds', async () => {
    const { runs } = await replaced('\\f0 one \\f1\\b two\\f0\\b0  three', [
      { text: 'ten ' },
      { text: 'one', bold: true },
      { text: ' twelve' },
    ]);
    expect(runs).toEqual([
      ['ten ', 'Helvetica', false],
      ['one', 'Menlo-Regular', true],
      [' twelve', 'Helvetica', false],
    ]);
  });

  it('writes text put in place of a stretch of mixed looks in the look it starts with', async () => {
    const { runs } = await replaced('\\f0 alpha \\f1 beta\\f0  gamma', [{ text: 'alphaXgamma' }]);
    expect(runs).toEqual([['alphaXgamma', 'Helvetica', false]]);
  });
});
