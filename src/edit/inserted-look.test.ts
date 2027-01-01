/**
 * A paragraph put in between two through import: Scrivener makes a new paragraph by ending the
 * one before it, so it takes the look of plain text before it, never the paragraph after's.
 */
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { findItems, parseSelector } from '../binder/selector.ts';
import { markdownItems, readItems } from '../markdown/item-forms.ts';
import { markdownEdits } from '../markdown/item-imports.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { saveProject } from '../project/save.ts';
import { readRichText } from '../rtf/rich-text-reader.ts';
import { latin1Text } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';

/** Body text in Helvetica 12, and text in Menlo 11 that no style holds. */
const BODY_THEN_MENLO = `body${PARA}\\f1\\fs22 menlo`;

/** Item A, which holds `text`, with `change` made to its Markdown and imported: each run's look. */
async function imported(text: string, change: (markdown: string) => string) {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  const model = await readForEditing(await openInMemory(dir, files));
  const found = await findItems(
    model.project,
    model.documents.promises,
    parseSelector(['id:A']).items!,
  );
  const items = await readItems(model, found);
  const roles = styleRoles(model.project);
  const compiles = { pieces: new Map([['A', ['A']]]) };
  const markdown = change(markdownItems(items, roles, compiles));
  const { edits, problems } = await markdownEdits(model, items, markdown, roles);
  expect(problems).toEqual([]);
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, edits),
  });
  const rtf = latin1Text(
    await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf')),
  );
  return readRichText(rtf).paragraphs.map(({ content }) =>
    content.map(({ text: words, format }) => [words, format.font?.name, format.size]),
  );
}

describe('a paragraph put in through import', () => {
  it('takes the look of the plain text before it, not the paragraph after', async () => {
    const looks = await imported(BODY_THEN_MENLO, (markdown) =>
      markdown.replace('body\n\nmenlo\n', 'body\n\nnew words\n\nmenlo\n'),
    );
    expect(looks).toEqual([
      [['body', 'Helvetica', 12]],
      [['new words', 'Helvetica', 12]],
      [['menlo', 'Menlo-Regular', 11]],
    ]);
  });

  it('takes the look of the text after it when there is none before it', async () => {
    const looks = await imported(`\\f1\\fs22 menlo${PARA}\\f0\\fs24 body`, (markdown) =>
      markdown.replace('menlo\n', 'new words\n\nmenlo\n'),
    );
    expect(looks[0]).toEqual([['new words', 'Menlo-Regular', 11]]);
  });
});
