import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import { readNotesAsync, replaceNotes, setCustomField, setItem } from './binder-edit.ts';
import {
  addItem,
  addTopItem,
  canDrop,
  deleteItem,
  emptyTrash,
  moveItem,
  placeAt,
  trashItem,
} from './binder-place.ts';
import type { BinderZone } from './binder-place.ts';
import { projectDocuments } from '../document/document.ts';
import { EditError, readParagraphs } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import { same } from '../rtf/rich-text.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

async function opened() {
  const { dir, files } = fixtureFiles({
    items: [
      { id: 'F', title: 'Folder', type: 'Folder', children: [{ id: 'A', title: 'A' }] },
      { id: 'B', title: 'B' },
    ],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
  });
  const project = await openInMemory(dir, files);
  const item = (id: string) => findItem(indexBinder(project.binder), id);
  return { dir, files, project, item };
}

const titles = (children: { title?: string }[]) => children.map(({ title }) => title);

describe('addItem', () => {
  it('adds at a place, or last, and saves', async () => {
    const { dir, files, project, item } = await opened();
    const first = addItem(project, 'Text', 'First', { parent: item('F'), index: 0 });
    addItem(project, 'Folder', 'Last', { parent: item('F') });
    expect(titles(item('F').children)).toEqual(['First', 'A', 'Last']);
    await saveProject(project);
    expect(findItem(indexBinder((await openInMemory(dir, files)).binder), first.id).type).toBe(
      'Text',
    );
  });

  it('stops on a place that is not there', async () => {
    const { project, item } = await opened();
    expect(() => addItem(project, 'Text', 'X', { parent: item('F'), index: 5 })).toThrow(EditError);
    expect(() => addItem(project, 'Text', 'X', { parent: item('F'), index: -1 })).toThrow(
      'no place -1',
    );
  });

  it('adds at the root level, last before the Trash, or at a place there', async () => {
    const { dir, files, project } = await opened();
    const notes = addItem(project, 'Folder', 'Notes', {});
    addItem(project, 'Text', 'About', { index: 0 });
    expect(titles(project.binder)).toEqual(['About', 'Draft', 'Notes', 'Trash']);
    await saveProject(project);
    const saved = (await openInMemory(dir, files)).binder;
    expect(titles(saved)).toEqual(['About', 'Draft', 'Notes', 'Trash']);
    expect(saved[2]).toMatchObject({ id: notes.id, type: 'Folder' });
  });

  it('puts nothing at the root level after the Trash', async () => {
    const { project } = await opened();
    expect(() => addItem(project, 'Text', 'X', { index: 2 })).toThrow(
      'The binder has no place 2 at its root level.',
    );
  });

  it('adds last at the root level of a binder with no Trash', async () => {
    const project = await fixtureProject({ items: [] });
    addItem(project, 'Text', 'About', {});
    expect(titles(project.binder)).toEqual(['Draft', 'About']);
  });
});

describe('placeAt', () => {
  it('places beside an item at the root level', async () => {
    const { project, item } = await opened();
    const [draft, trash] = project.binder;
    expect(placeAt(project, draft!, 'after')).toEqual({ index: 1 });
    expect(placeAt(project, trash!, 'before', item('B'))).toEqual({ index: 1 });
    expect(placeAt(project, draft!, 'into')).toEqual({ parent: draft });
  });
});

describe('moveItem', () => {
  it('moves an item with what is under it', async () => {
    const { project, item } = await opened();
    moveItem(project, item('F'), { parent: item('B') });
    expect(titles(item('B').children)).toEqual(['Folder']);
    expect(titles(item('F').children)).toEqual(['A']);
  });

  it('stops on moving an item inside itself, or a top folder', async () => {
    const { project, item } = await opened();
    expect(() => moveItem(project, item('F'), { parent: item('A') })).toThrow('inside itself');
    expect(() => moveItem(project, project.binder[0]!, { parent: item('T') })).toThrow(
      '"Draft" cannot move.',
    );
  });

  it('moves an item out to the root level, and back in', async () => {
    const { project, item } = await opened();
    moveItem(project, item('F'), placeAt(project, project.binder[0]!, 'after'));
    expect(titles(project.binder)).toEqual(['Draft', 'Folder', 'Trash']);
    moveItem(project, item('F'), { parent: project.binder[0]! });
    expect(titles(project.binder)).toEqual(['Draft', 'Trash']);
    expect(titles(project.binder[0]!.children)).toEqual(['B', 'Folder']);
  });

  it('leaves an item where it was when its place is not there', async () => {
    const { project, item } = await opened();
    expect(() => moveItem(project, item('B'), { index: 2 })).toThrow('no place 2 at its root');
    expect(() => moveItem(project, item('B'), { parent: item('F'), index: 3 })).toThrow(
      'no place 3',
    );
    expect(titles(project.binder[0]!.children)).toEqual(['Folder', 'B']);
  });
});

describe('canDrop', () => {
  it('takes what the move takes', async () => {
    const { project, item } = await opened();
    expect(canDrop(project.binder, item('A'), item('F'), 'into')).toBe(true);
    expect(canDrop(project.binder, item('F'), item('B'), 'before')).toBe(true);
  });

  it('refuses itself, what is under it, and a top folder', async () => {
    const { project, item } = await opened();
    const zones: BinderZone[] = ['before', 'after', 'into'];
    for (const zone of zones) {
      expect(canDrop(project.binder, item('F'), item('F'), zone)).toBe(false);
    }
    expect(canDrop(project.binder, item('F'), item('A'), 'into')).toBe(false);
    expect(canDrop(project.binder, item('F'), item('A'), 'after')).toBe(false);
    expect(canDrop(project.binder, project.binder[0]!, item('T'), 'into')).toBe(false);
  });

  it('drops beside what sits at the root level, but never after the Trash', async () => {
    const { project, item } = await opened();
    expect(canDrop(project.binder, item('F'), project.binder[0]!, 'before')).toBe(true);
    expect(canDrop(project.binder, item('F'), item('T'), 'before')).toBe(true);
    expect(canDrop(project.binder, item('F'), item('T'), 'after')).toBe(false);
    expect(canDrop(project.binder, item('F'), project.binder[0]!, 'into')).toBe(true);
  });
});

describe('addTopItem', () => {
  it('adds a text above the Draft, which can then move and go to the Trash', async () => {
    const { project } = await opened();
    const item = addTopItem(project, 'Text', 'About');
    expect(project.binder[0]).toBe(item);
    expect(item).toMatchObject({ type: 'Text', title: 'About' });
    trashItem(project, item);
    expect(project.binder).not.toContain(item);
    expect(project.binder.at(-1)!.children).toContain(item);
  });

  it('adds a folder there when asked for one', async () => {
    const { project } = await opened();
    expect(addTopItem(project, 'Folder', 'Agents')).toMatchObject({
      type: 'Folder',
      title: 'Agents',
    });
    expect(project.binder[0]!.type).toBe('Folder');
  });
});

describe('trashItem', () => {
  it('moves the item to the Trash', async () => {
    const { project, item } = await opened();
    trashItem(project, item('A'));
    expect(titles(item('T').children)).toEqual(['A']);
    expect(item('F').children).toEqual([]);
  });

  it('refuses an item in the Trash already, leaving it where it is', async () => {
    const { project, item } = await opened();
    trashItem(project, item('F'));
    expect(() => trashItem(project, item('F'))).toThrow('"Folder" is in the Trash already.');
    expect(() => trashItem(project, item('A'))).toThrow(EditError);
    expect(titles(item('T').children)).toEqual(['Folder']);
    expect(titles(item('F').children)).toEqual(['A']);
  });

  it('stops when the project has no Trash', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A' }] });
    const project = await openInMemory(dir, files);
    expect(() => trashItem(project, project.binder[0]!.children[0]!)).toThrow('no Trash');
  });
});

describe('deleteItem', () => {
  it('deletes an item in the Trash, with what is under it, and nothing else', async () => {
    const { project, item } = await opened();
    trashItem(project, item('F'));
    project.templateFolderId = 'A';
    deleteItem(project, item('A'));
    expect(item('F').children).toEqual([]);
    expect(project.templateFolderId).toBeUndefined();
    deleteItem(project, item('F'));
    expect(item('T').children).toEqual([]);
  });

  it('refuses an item outside the Trash, and the Trash itself', async () => {
    const { project, item } = await opened();
    expect(() => deleteItem(project, item('A'))).toThrow('"A" is not in the Trash');
    expect(() => deleteItem(project, item('T'))).toThrow(EditError);
    expect(titles(item('F').children)).toEqual(['A']);
  });
});

describe('emptyTrash', () => {
  it('deletes everything in the Trash, keeping the Templates folder outside it', async () => {
    const { project, item } = await opened();
    project.templateFolderId = 'F';
    trashItem(project, item('A'));
    emptyTrash(project);
    expect(item('T').children).toEqual([]);
    expect(project.templateFolderId).toBe('F');
  });

  it('stops when the project has no Trash', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'A' }] });
    expect(() => emptyTrash(project)).toThrow('no Trash');
  });
});

describe('setCustomField', () => {
  it('sets and clears a field the project has', async () => {
    const { project, item } = await opened();
    project.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    setCustomField(project, item('A'), 'place', 'sea');
    expect(item('A').metadata?.custom).toEqual({ place: 'sea' });
    setCustomField(project, item('A'), 'place', undefined);
    expect(item('A').metadata?.custom).toEqual({});
  });

  it('takes the metadata off an item with the last thing that it held', async () => {
    const { project, item } = await opened();
    project.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    item('A').metadata = { includeInCompile: false, custom: { place: 'sea' } };
    setCustomField(project, item('A'), 'place', undefined);
    expect(item('A')).not.toHaveProperty('metadata');
  });

  it('stops on a field the project does not have', async () => {
    const { project, item } = await opened();
    expect(() => setCustomField(project, item('A'), 'nope', 'x')).toThrow(
      'That custom field is no longer in the project.',
    );
  });
});

describe('setItem', () => {
  it('changes an item by name, and saves', async () => {
    const { dir, files, project, item } = await opened();
    const change = {
      title: 'New',
      label: 'Blue',
      status: 'Done',
      section: 'Heading',
      include: false,
    };
    setItem(project, item('B'), change);
    await saveProject(project);
    const saved = findItem(indexBinder((await openInMemory(dir, files)).binder), 'B');
    expect(saved.title).toBe('New');
    expect(saved.metadata).toMatchObject({
      labelId: '1',
      statusId: '2',
      sectionType: { id: 'T-HEADING' },
      includeInCompile: false,
    });
  });

  it('clears a label, status and section, and leaves what is not given', async () => {
    const { project, item } = await opened();
    setItem(project, item('B'), { label: 'Blue', status: 'Done', section: 'Heading' });
    setItem(project, item('B'), { label: '', status: '', section: '' });
    expect(item('B').title).toBe('B');
    expect(item('B').metadata?.labelId).toBeUndefined();
    expect(item('B').metadata?.statusId).toBeUndefined();
    expect(item('B').metadata?.sectionType?.id).toBe('');
  });

  it('takes the metadata off an item that a change leaves with none, as Scrivener does', async () => {
    const { project, item } = await opened();
    item('B').metadata = { includeInCompile: true, custom: {} };
    setItem(project, item('B'), { include: false });
    expect(item('B').metadata).toBeUndefined();
  });

  it('leaves an item as it was when it is given what it has, its metadata too', async () => {
    const { project, item } = await opened();
    const folder = item('F');
    const before = structuredClone(folder.metadata);
    setItem(project, folder, { section: '' });
    expect(folder.metadata).toEqual(before);
    delete item('B').metadata;
    setItem(project, item('B'), { label: '', status: '', section: '' });
    expect(item('B').metadata).toBeUndefined();
  });

  it("sets and clears the type a folder's subdocuments take, and keeps its own", async () => {
    const { dir, files, project, item } = await opened();
    setItem(project, item('F'), { section: 'Heading', subdocumentSection: 'Heading' });
    await saveProject(project);
    const saved = findItem(indexBinder((await openInMemory(dir, files)).binder), 'F');
    expect(saved.metadata?.sectionType).toEqual({ id: 'T-HEADING', childDefault: 'T-HEADING' });
    setItem(project, item('F'), { subdocumentSection: '' });
    expect(item('F').metadata?.sectionType).toEqual({ id: 'T-HEADING' });
  });

  it('gives an item with no metadata a type for its subdocuments, and takes it away', async () => {
    const { project, item } = await opened();
    delete item('B').metadata;
    setItem(project, item('B'), { subdocumentSection: 'Heading' });
    expect(item('B').metadata?.sectionType).toEqual({ id: '', childDefault: 'T-HEADING' });
    setItem(project, item('B'), { subdocumentSection: 'Heading' });
    expect(item('B').metadata?.sectionType).toEqual({ id: '', childDefault: 'T-HEADING' });
    setItem(project, item('B'), { subdocumentSection: '' });
    expect(item('B').metadata?.sectionType).toEqual({ id: '' });
    delete item('B').metadata;
    setItem(project, item('B'), { subdocumentSection: '' });
    expect(item('B').metadata).toBeUndefined();
  });

  it('gives an item one of two section types with one name by its ID, and clears it', async () => {
    const { dir, files, project, item } = await opened();
    const { definitions } = project.sectionTypes;
    definitions.push({ ...definitions.find(({ id }) => id === 'T-HEADING')!, id: 'T-SECOND' });
    setItem(project, item('B'), { sectionId: 'T-SECOND' });
    expect(item('B').metadata?.sectionType?.id).toBe('T-SECOND');
    setItem(project, item('B'), { section: '', sectionId: 'T-SECOND' });
    expect(item('B').metadata?.sectionType?.id).toBe('T-SECOND');
    await saveProject(project);
    const saved = findItem(indexBinder((await openInMemory(dir, files)).binder), 'B');
    expect(saved.metadata?.sectionType?.id).toBe('T-SECOND');
    setItem(project, item('B'), { sectionId: '' });
    expect(item('B').metadata?.sectionType?.id).toBe('');
    expect(() => setItem(project, item('B'), { sectionId: 'T-GONE' })).toThrow(
      'The project has no section type with the ID "T-GONE".',
    );
  });

  it('stops on a name the project does not have', async () => {
    const { project, item } = await opened();
    expect(() => setItem(project, item('B'), { subdocumentSection: 'Red' })).toThrow(
      'no section type',
    );
    expect(() => setItem(project, item('B'), { label: 'Red' })).toThrow('no label "Red"');
    expect(() => setItem(project, item('B'), { status: 'Red' })).toThrow('no status');
    expect(() => setItem(project, item('B'), { section: 'Red' })).toThrow('no section type');
  });
});

/** Pieces with the same look as one, however the RTF splits them. */
const joined = (text: Inline[]) =>
  text.reduce((all: Inline[], piece) => {
    const last = all.at(-1);
    if (last && !last.note && same({ ...last, text: '' }, { ...piece, text: '' })) {
      last.text += piece.text;
    } else {
      all.push({ ...piece });
    }
    return all;
  }, []);

describe('replaceNotes', () => {
  it('takes no list from the plain text nearest it', async () => {
    const list = String.raw`{\*\listtable{\list\listhybrid{\listlevel\levelnfc23{\leveltext\'01\uc0\u8226 ;}{\levelnumbers;}}\listid1}}{\*\listoverridetable{\listoverride\listid1\listoverridecount0\ls1}}\ls1\ilvl0 {\listtext \uc0\u8226 }item`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: list }] });
    const project = await openInMemory(dir, files);
    const item = findItem(indexBinder(project.binder), 'A');
    const notes = await replaceNotes(project, projectDocuments(dir, files).promises, item, 'plain');
    expect(notes.paragraphs[0]?.format.list).toBeUndefined();
  });

  it('keeps the formatting of what the lines leave alone', async () => {
    const notes = String.raw`{\b Bold} words and {\field{\*\fldinst{HYPERLINK "https://example.com"}}{\fldrslt a link}}\
{\i kept}`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', notes }] });
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    const item = findItem(indexBinder(project.binder), 'A');
    const changed = await replaceNotes(
      project,
      documents.promises,
      item,
      'Bold words, and a link here\nkept\nnew',
    );
    const read = readParagraphs(project, changed).map(({ text }) => joined(text));
    expect(read).toEqual([
      [
        { text: 'Bold', bold: true },
        { text: ' words, and ' },
        { text: 'a link', link: { kind: 'address', address: 'https://example.com' } },
        { text: ' here' },
      ],
      [{ text: 'kept', italic: true }],
      [{ text: 'new' }],
    ]);
    const again = await replaceNotes(
      project,
      projectDocuments(dir, files).promises,
      item,
      await readNotesAsync(project, documents.promises, 'A'),
    );
    expect(again.source).toBe((await documents.promises.text('A', 'notes')).source);
  });

  it('keeps the looks of the words that stay in a line that changes in part', async () => {
    const notes = String.raw`{\b Bold words} and more`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', notes }] });
    const project = await openInMemory(dir, files);
    const changed = await replaceNotes(
      project,
      projectDocuments(dir, files).promises,
      findItem(indexBinder(project.binder), 'A'),
      'Bold words and less',
    );
    expect(readParagraphs(project, changed).map(({ text }) => joined(text))).toEqual([
      [{ text: 'Bold words', bold: true }, { text: ' and less' }],
    ]);
  });

  it('keeps a note where it was, and types at the start in the look after it', async () => {
    const notes = String.raw`{\b one}\{\\Scrv_fn=note\\end_Scrv_fn\} two`;
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', notes }] });
    const project = await openInMemory(dir, files);
    const documents = projectDocuments(dir, files);
    const item = findItem(indexBinder(project.binder), 'A');
    const before = readParagraphs(project, await documents.promises.text('A', 'notes'));
    const changed = await replaceNotes(project, documents.promises, item, 'so one two');
    const read = joined(readParagraphs(project, changed)[0]!.text);
    expect(read[0]).toEqual({ text: 'so one', bold: true });
    expect(read.slice(1, -1)).toEqual(before[0]!.text.slice(1, -1));
    expect(read.at(-1)).toEqual({ text: ' two' });
  });

  it("writes an item's notes, a paragraph to a line, and clears them", async () => {
    const { dir, files, project, item } = await opened();
    const documents = projectDocuments(dir, files);
    const notes = await replaceNotes(project, documents.promises, item('B'), 'one\ntwo');
    await saveProject(project, { documents: new Map([['B', { notes }]]) });
    expect((await documents.promises.text('B', 'notes')).paragraphs).toHaveLength(2);
    const cleared = await replaceNotes(project, documents.promises, item('B'), '');
    expect(cleared.paragraphs).toHaveLength(0);
  });
});
