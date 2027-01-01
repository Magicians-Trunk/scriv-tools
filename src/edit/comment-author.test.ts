import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import type { Comment } from '../document/document.ts';
import { saveProject } from '../project/save.ts';
import { applyEdits, readForEditing } from './editable.ts';
import { textBytes } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';

/** A project whose item `A` holds a comment `C` by Bo, read to edit. */
async function commented() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  await files.writeAll([
    [
      path.join(dir, 'Files', 'Data', 'A', 'content.comments'),
      textBytes(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Comments>\n    <Comment ID="C" Author="Bo" Color="0.1 0.2 0.3"><![CDATA[${rtfDocument('was')}]]></Comment>\n</Comments>`,
      ),
    ],
  ]);
  return await readForEditing(await openInMemory(dir, files));
}

/** A comment's ID, with an author of its own if one is named. */
const comment = (id: string, author?: string) => ({ id, ...(author ? { author } : {}) });

/** Saves comment edits with an author given, and reads the item's comments back. */
async function saved(comments: Pick<Comment, 'id' | 'author'>[], author?: string) {
  const model = await commented();
  const { text } = (await model.documents.promises.text('A')).comments[0]!;
  const edits = comments.map((each) => ({
    item: 'A',
    edit: { kind: 'comment' as const, id: each.id, comment: { ...each, color: [1, 1, 0], text } },
  }));
  const documents = await applyEdits(model.project, model.documents.promises, edits, { author });
  await saveProject(model.project, { documents });
  const { dir, files } = model.project;
  return (await projectDocuments(dir, files).promises.text('A')).comments;
}

const authors = (comments: Comment[]) => comments.map(({ id, author }) => [id, author]);

describe('comments scriv-tools writes', () => {
  it('carry the author given, as a new comment in Scrivener takes Author Information', async () => {
    expect(authors(await saved([comment('N')], 'Ann'))).toEqual([
      ['C', 'Bo'],
      ['N', 'Ann'],
    ]);
  });

  it('name no author when none is given', async () => {
    expect(authors(await saved([comment('N')]))).toEqual([
      ['C', 'Bo'],
      ['N', undefined],
    ]);
  });

  it("keep a new comment's own author, and a changed comment's author it had", async () => {
    const comments = [comment('N', 'Cy'), comment('C')];
    expect(authors(await saved(comments, 'Ann'))).toEqual([
      ['N', 'Cy'],
      ['C', 'Bo'],
    ]);
  });
});
