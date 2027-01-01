/**
 * A paragraph whose words change is written again, and keeps the formatting its RTF set again at
 * its start, as it already was from the paragraph before.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { LIST, PLAIN } from '../../test/rtf-builder.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { saveProject } from '../project/save.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';

const MARKER = String.raw`{\listtext	\uc0舦 	}`;
const AGAIN = String.raw`\cf1 \expnd0\expndtw0 \kerning0 `;

describe('a list line written again', () => {
  it('keeps the colour, spacing and kerning it set again at its start', async () => {
    const text = `${PLAIN}${AGAIN}before\\\n${LIST}\\ls1\\ilvl0 ${AGAIN}${MARKER}one\\\n${MARKER}two\\\n${PLAIN}after`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const model = await readForEditing(await openInMemory(dir, files));
    const [item] = model.project.binder[0]!.children;
    const forms = await typedForms(model, [item!]);
    const paragraphs = forms.structured[0]!.paragraphs.map((paragraph) =>
      paragraph.text[0]?.text === 'one' ? { ...paragraph, text: [{ text: 'onx' }] } : paragraph,
    );
    const { edits } = await forms.paragraphEdits([{ item: 'A', paragraphs }]);
    const before = readRichText(latin1Text(await files.promises.readFile(file)));
    await saveProject(model.project, {
      documents: await applyEdits(model.project, model.documents.promises, edits),
    });
    const rtf = latin1Text(await files.promises.readFile(file));
    const line = rtf.slice(rtf.indexOf('\\ls1\\ilvl0'), rtf.indexOf('onx'));
    for (const word of ['\\cf1 ', '\\expnd0', '\\expndtw0', '\\kerning0']) {
      expect(line).toContain(word);
    }
    const after = readRichText(rtf);
    expect(after.paragraphs[1]?.content).toEqual([
      { ...before.paragraphs[1]!.content[0]!, text: 'onx' },
    ]);
  });
});
