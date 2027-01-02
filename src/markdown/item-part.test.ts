import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { findItems, findText } from '../binder/selector.ts';
import { readForEditing } from '../edit/editable.ts';
import { exportItems } from './item-forms.ts';
import { importItems } from './item-imports.ts';
import { partComment, partOf, readPartComment, selectorLine } from './item-part.ts';
import { styleRoles } from './style-mapping.ts';

describe('the mark of a part of an item', () => {
  it('comes back from its comment, also where the selector could end the comment', () => {
    const part = partOf([], { first: 0, count: 0 }, ['id:A', 'text:a --> "b" <c>']);
    const comment = partComment('A', part);
    expect(comment.indexOf('-->')).toBe(comment.length - '-->'.length);
    expect(readPartComment('A', comment)).toEqual(part);
  });

  it('names the selector as a shell takes it', () => {
    expect(selectorLine(['path:Draft/Chapter 1', "text:it's"])).toBe(
      String.raw`'path:Draft/Chapter 1' 'text:it'\''s'`,
    );
  });

  it('has no selector where the caller gives none, and the refusal names none', async () => {
    const model = await readForEditing(
      await fixtureProject({ items: [{ id: 'A', title: 'A', text: `mid${PARA}tail` }] }),
    );
    const { promises } = model.documents;
    const items = await findItems(model.project, promises, { kind: 'id', id: 'A' });
    const places = await findText(items, promises, { kind: 'text', text: 'mid' });
    const roles = styleRoles(model.project);
    const { markdown } = await exportItems(model, items, { places, roles });
    const content = markdown.replace('mid', 'mid, new');
    const file = { file: 'a.md', content };
    const { edits, refused } = await importItems(model, items, file, { roles }, { force: true });
    expect({ edits, refused }).toEqual({
      edits: [],
      refused: [
        {
          item: 'A',
          reason:
            'The file holds only a part of it. Import the file with the selector of its export.',
        },
      ],
    });
  });
});
