/**
 * Every fixture document read and written back with nothing changed: each form of it gives back no
 * edit, and a save of all of it writes no file. `headings.scriv` holds Scrivener's heading tags in
 * its documents' text.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import type { HeldFolder } from '../../test/held-fixture.ts';
import { readNotesAsync } from '../binder/binder-edit.ts';
import { keptDocuments } from '../document/kept-documents.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { shownParagraphs } from './item-forms.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import { retypedParagraphs } from '../edit/paragraph-retype.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { styleRoles } from './style-mapping.ts';
import { isThere } from '../project/file-reads.ts';

const fixtures = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');
const names = fs.readdirSync(fixtures).filter((name) => name.endsWith('.scriv'));

/** A copy of a fixture's files in memory, so a save of it changes nothing on disk. */
async function held({ dir, held: copy }: HeldFolder) {
  const files = copy();
  const project = await openInMemory(dir, files);
  return { project, files, documents: keptDocuments(dir, files) };
}

/** Reads each document of a project in every form, and names each form that gives an edit. */
async function editsOfForms({ project, documents }: Awaited<ReturnType<typeof held>>) {
  const roles = styleRoles(project);
  const changed: string[] = [];
  for (const { id } of flatten(project.binder)) {
    const read = readParagraphs(project, await documents.promises.text(id), {
      placeholders: true,
    });
    const shown = shownParagraphs(read, roles);
    const markdown = markdownParagraphs(
      readMarkdown(paragraphsMarkdown(shown, roles)),
      shown,
      roles,
    );
    const notes = readParagraphs(project, await documents.promises.text(id, 'notes'));
    const lines = await readNotesAsync(project, documents.promises, id);
    const retyped = retypedParagraphs(notes, lines === '' ? [] : lines.split('\n'));
    if (paragraphEdits(id, read, shown, roles).length > 0) {
      changed.push(`${id} as read`);
    }
    if (paragraphEdits(id, read, markdown, roles).length > 0) {
      changed.push(`${id} as Markdown`);
    }
    if (paragraphEdits(id, notes, retyped).length > 0) {
      changed.push(`${id} notes as lines`);
    }
  }
  return changed;
}

describe.each(names)('%s read and rewritten', (name) => {
  const fixture = heldFixture(name);
  /** The project that every form was read from, so that the save sees a document that a read changed. */
  let read: Awaited<ReturnType<typeof held>>;
  let changed: string[];
  beforeAll(async () => {
    read = await held(fixture);
    changed = await editsOfForms(read);
  });

  it('gives no edit from any form of a document', () => {
    expect(changed).toEqual([]);
  });

  it('saves no file for the documents that were read', async () => {
    const { project, files, documents } = read;
    const changes = new Map();
    for (const { id } of flatten(project.binder)) {
      const has = (file: string) =>
        isThere(files.promises, path.join(project.dir, 'Files', 'Data', id, file));
      const change = {
        ...((await has('content.rtf')) ? { content: await documents.promises.text(id) } : {}),
        ...((await has('notes.rtf')) ? { notes: await documents.promises.text(id, 'notes') } : {}),
        ...((await has('synopsis.txt')) ? { synopsis: await documents.promises.synopsis(id) } : {}),
      };
      if (Object.keys(change).length > 0) {
        changes.set(id, change);
      }
    }
    files.takeChanges();
    expect(await saveProject(project, { documents: changes })).toMatchObject({
      written: [],
      removed: [],
    });
  });
});

describe('headings.scriv', () => {
  const fixture = heldFixture('headings.scriv');
  it("reads each heading's level from its text", async () => {
    const { project, documents } = await held(fixture);
    const texts = await Promise.all(
      flatten(project.binder).map(({ id }) => documents.promises.text(id)),
    );
    const levels = texts.flatMap((text) =>
      readParagraphs(project, text).flatMap(({ level }) => (level === undefined ? [] : [level])),
    );
    expect(levels).toEqual([1, 1, 1]);
  });
});
