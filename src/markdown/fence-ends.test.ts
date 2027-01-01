/** An empty line of code at a fence's end, from a project, read back as it stands. */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { createProject } from '../project/new-project.ts';
import { saveProject } from '../project/save.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { MACHINE } from '../../test/written-on.ts';

const CODE = 'Code Block';

describe('an empty line of code at the end of its fence', () => {
  it('reads back from unchanged Markdown with no edit, its style ending where it did', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Docs', MACHINE, files, {
      now: new Date(2026, 10, 12),
    });
    const [item] = project.binder[0]!.children;
    const model = await readForEditing(project);
    const paragraphs = [
      { style: CODE, text: [{ text: 'one' }] },
      { style: CODE, text: [] },
      { text: [{ text: 'after' }] },
    ];
    const { edits } = await (
      await typedForms(model, [item!])
    ).paragraphEdits([{ item: item!.id, paragraphs }]);
    await saveProject(project, {
      documents: await applyEdits(project, model.documents.promises, edits),
    });
    const file = path.join(project.dir, 'Files/Data', item!.id, 'content.rtf');
    const rtf = new TextDecoder().decode(await files.promises.readFile(file));
    // The style ends where the paragraph after the empty line starts.
    expect(rtf).toContain('<$Scr_Ps::0>one\\\n\\\n\\pard');
    expect(rtf).toContain('\\fs26 <!$Scr_Ps::0>after}');
    const again = await typedForms(await readForEditing(project), [item!]);
    expect(again.markdown).toContain('```\none\n\n```\n\nafter\n');
    const { edits: none } = await again.markdownEdits(again.markdown);
    expect(none).toEqual([]);
  });

  it('is not made from an empty line new Markdown puts at a fence end', async () => {
    const files = memoryFiles();
    const project = await createProject('/work', 'Docs', MACHINE, files, {
      now: new Date(2026, 10, 12),
    });
    const [item] = project.binder[0]!.children;
    const model = await readForEditing(project);
    const forms = await typedForms(model, [item!]);
    const { edits } = await forms.itemEdits(item!.id, '```\n\none\n\n```\n\nafter\n');
    await saveProject(project, {
      documents: await applyEdits(project, model.documents.promises, edits),
    });
    const again = await typedForms(await readForEditing(project), [item!]);
    expect(again.structured[0]?.paragraphs.map(({ style }) => style)).toEqual([CODE, undefined]);
  });
});
