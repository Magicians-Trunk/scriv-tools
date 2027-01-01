/**
 * A project in memory for the tests of what a search looks in and what a replace changes: items
 * with text, notes and synopses, a custom field of each type, and snapshots, one of them as
 * Scrivener wrote it.
 */
import * as path from 'node:path';
import { emptyMetadata, newBinderItem } from '../src/binder/binder-item.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { readDocumentText } from '../src/document/document.ts';
import { insertParagraphs } from '../src/edit/edit.ts';
import type { Inline } from '../src/edit/edit-pieces.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { createProject } from '../src/project/new-project.ts';
import { draftFolder, flatten } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import type { ItemDocumentsChange } from '../src/project/save-types.ts';
import type { CustomField } from '../src/project/scrivx.ts';
import { snapshotsFolder } from '../src/project/item-folders.ts';
import { takeSnapshot } from '../src/project/snapshots.ts';
import { heldFixture } from './held-fixture.ts';
import { MACHINE } from './written-on.ts';

/** The item whose snapshot Scrivener wrote, in the fixture. */
export const SCRIVENER_ID = '9A858B28-B1DB-469C-833D-8ACA106361DA';

/** The date of the snapshot Scrivener wrote. */
export const SCRIVENER_TAKEN = '2026-11-11 18:59:27 -0500';

/** Scrivener's snapshot of the item, as it wrote it, read once. */
const SCRIVENER_SNAPSHOTS = heldFixture(`scrivener-snapshots/${SCRIVENER_ID}.snapshots`);

/** The custom fields: one of each type. */
const FIELDS: CustomField[] = [
  { id: 'mood', type: 'Text', title: 'Mood' },
  {
    id: 'place',
    type: 'List',
    title: 'Place',
    listOptions: {
      none: 'Nowhere',
      options: [
        { id: '1', name: 'Harbour' },
        { id: '2', name: 'Mill' },
      ],
    },
  },
  { id: 'done', type: 'Checkbox', title: 'Done' },
  { id: 'due', type: 'Date', title: 'Due', absolute: true },
];

/** A paragraph: plain text, or pieces of text with what each is, such as a link. */
type Line = string | Inline[];

/** An item of the project. */
interface Made {
  title: string;
  text?: string[];
  notes?: string[];
  custom?: Record<string, string>;
  /** Snapshots of its text, each its title and the text it keeps, oldest first. */
  snapshots?: { title: string; text: Line[] }[];
}

/** The project: its items in the Draft folder, and the files in memory that hold it. */
export interface LookInProject {
  project: Project;
  files: MemoryFiles;
}

/** A document of lines of plain text. */
async function written(project: Project, lines: Line[]) {
  const document = readDocumentText('');
  await insertParagraphs(
    project,
    document,
    0,
    lines.map((text) => ({ text })),
  );
  return document;
}

/** A new binder item for an item of the project, with its custom field values, and the item. */
function binderItemFor(each: Made) {
  const item = newBinderItem('Text', each.title);
  item.metadata = { ...emptyMetadata(), custom: each.custom ?? {} };
  return { item, each };
}

/** The first snapshot's time, each one after a minute later. */
const FIRST_SNAPSHOT = Date.UTC(2026, 10, 20, 9, 0, 0);

/**
 * Makes the project in memory, each item's snapshots taken from the text each keeps, the text it
 * has last.
 *
 * @param items - The items of the Draft folder.
 * @returns The project, saved, and its files.
 */
export async function lookInProject(items: Made[]): Promise<LookInProject> {
  const files = memoryFiles();
  const project = await createProject('/work', 'Look In', MACHINE, files);
  project.customFields = FIELDS;
  const made = items.map(binderItemFor);
  draftFolder(project).children = made.map(({ item }) => item);
  const save = async (pick: (each: Made) => Line[] | undefined) => {
    const documents = new Map<string, ItemDocumentsChange>();
    for (const { item, each } of made) {
      const change: ItemDocumentsChange = {};
      const text = pick(each);
      if (text) {
        change.content = await written(project, text);
      }
      if (each.notes) {
        change.notes = await written(project, each.notes);
      }
      documents.set(item.id, change);
    }
    await saveProject(project, { documents });
  };
  const most = Math.max(0, ...items.map(({ snapshots }) => snapshots?.length ?? 0));
  for (let at = 0; at < most; at += 1) {
    await save(({ snapshots }) => snapshots?.[at]?.text);
    for (const { item, each } of made) {
      const snapshot = each.snapshots?.[at];
      if (!snapshot) {
        continue;
      }
      const when = new Date(FIRST_SNAPSHOT + at * 60_000);
      await takeSnapshot(project.dir, item.id, snapshot.title, when, files.promises);
    }
  }
  await save(({ text }) => text ?? []);
  return { project, files };
}

/**
 * Puts Scrivener's own snapshot, from the fixture, on an item of the project, which takes the
 * fixture's binder ID.
 *
 * @param made - The project.
 * @param item - The item.
 */
export async function withScrivenerSnapshot(
  { project, files }: LookInProject,
  item: BinderItem,
): Promise<void> {
  item.id = SCRIVENER_ID;
  await saveProject(project, {
    documents: new Map([
      [SCRIVENER_ID, { content: await written(project, ['Now it says other things.']) }],
    ]),
  });
  const folder = snapshotsFolder(project.dir, SCRIVENER_ID);
  for (const [file, bytes] of SCRIVENER_SNAPSHOTS.held().all()) {
    await files.writeAll([
      [path.join(folder, path.relative(SCRIVENER_SNAPSHOTS.dir, file)), bytes],
    ]);
  }
}

/**
 * An item of the project, by its title.
 *
 * @param project - The project.
 * @param title - The item's title.
 * @returns The item.
 */
export const itemTitled = (project: Project, title: string): BinderItem =>
  flatten(project.binder).find((item) => item.title === title)!;
