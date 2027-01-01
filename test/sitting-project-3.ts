/**
 * Project 3 of the Scrivener sitting: the section types that the binder's structure gives by
 * level. Each type's layout writes the type's name before the title, so a compile shows which level
 * Scrivener went by.
 */
import type { BinderItem } from '../src/binder/binder-item.ts';
import { addItem } from '../src/binder/binder-place.ts';
import { copyFormat, removeFormat, useFormat } from '../src/compile/format-changes.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import {
  addSittingItem,
  draftOf,
  newSittingProject,
  saveStep,
  usePlainMarkdown,
} from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { addLayouts } from './sitting-project-1-cases.ts';
import { linesOf } from './sitting-text.ts';

/** The project's name, which its folder takes. */
const PROJECT_3 = 'sitting-3';

/** The compile format, whose layouts write the name of their section type. */
export const LEVELS_FORMAT = 'Sitting Levels';

/** The section types of the folders and of the documents, by level from the top. */
export const FOLDER_TYPES = ['F1', 'F2', 'F3', 'F4'] as const;
export const DOCUMENT_TYPES = ['D1', 'D2', 'D3', 'D4'] as const;

/** The collection that a compile takes as its group. */
export const LEVELS_COLLECTION = 'Levels';

/** The tab colour of the collection, Scrivener's first colour for a new one. */
const COLLECTION_COLOUR = [0.556863, 0.709804, 0.85098];

/** A folder of the binder, with a document and the folders in it. */
interface Nested {
  [title: string]: Nested;
}

/** The folders of the Draft. Front Inner and Back Inner are the matter of a compile. */
const FOLDERS: Nested = {
  Front: { 'Front Inner': { 'Front Deep': {} } },
  Part: { Chapter: { Scene: {} } },
  Back: { 'Back Inner': { 'Back Deep': {} } },
};

/** The folders of front and back matter that each hold a folder of the compile group's name. */
export const GROUP_MATTER = ['Works Front', 'Works Back'] as const;

/** Adds the folders under a parent, each with a document of its own. */
function addFolders(
  building: Building,
  documents: SittingDocuments,
  parent: BinderItem,
  folders: Nested,
) {
  for (const [title, inner] of Object.entries(folders)) {
    const folder = addSittingItem(building, parent, title, 'Folder');
    const page = addSittingItem(building, folder, `${title} Page`);
    documents.set(page.id, { content: linesOf(`The text of ${title} Page.`, 'Words: <$wc>.') });
    addFolders(building, documents, folder, inner);
  }
}

/** Adds the types with their layouts, and gives each level of the binder its own. */
async function addLevels(building: Building) {
  const names = [...FOLDER_TYPES, ...DOCUMENT_TYPES];
  const layouts = names.map((name) => ({
    name,
    change: { titles: true, text: true, titlePrefix: `${name} ` },
  }));
  await addLayouts(building, layouts, LEVELS_FORMAT);
  const { definitions, levels } = building.project.sectionTypes;
  const idsOf = (types: readonly string[]) =>
    types.map((name) => definitions.find((type) => type.name === name)!.id);
  levels.folders = idsOf(FOLDER_TYPES);
  levels.files = idsOf(DOCUMENT_TYPES);
  await saveStep(building);
}

/**
 * Builds project 3 of the sitting, in files in memory.
 *
 * @returns The project, as its last save left it.
 */
export async function buildProject3(): Promise<Building> {
  const building = await newSittingProject(PROJECT_3);
  await saveStep(building, await copyFormat(building.project, LEVELS_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, LEVELS_FORMAT);
  await addLevels(building);
  const documents: SittingDocuments = new Map();
  const draft = draftOf(building);
  documents.set(draft.children[0]!.id, { content: linesOf('The opening.') });
  addFolders(building, documents, draft, FOLDERS);
  for (const title of GROUP_MATTER) {
    const folder = addItem(building.project, 'Folder', title, {});
    const page = addSittingItem(building, folder, `${title} Page`);
    documents.set(page.id, { content: linesOf(`The text of ${title} Page.`) });
    const own = addSittingItem(building, folder, 'Part', 'Folder');
    const ownPage = addSittingItem(building, own, `${title} of Part`);
    documents.set(ownPage.id, { content: linesOf(`The text of ${title} of Part.`) });
  }
  const part = draft.children.find(({ title }) => title === 'Part')!;
  const chapter = part.children.find(({ title }) => title === 'Chapter')!;
  building.project.collections.push({
    type: 'Arbitrary',
    id: derivedIds(PROJECT_3)(LEVELS_COLLECTION),
    color: COLLECTION_COLOUR,
    title: LEVELS_COLLECTION,
    binderIds: [part, chapter, ...chapter.children].map(({ id }) => id),
  });
  await saveStep(building, { documents });
  await saveStep(building, await useFormat(building.project, LEVELS_FORMAT));
  await saveStep(building, await removeFormat(building.project, 'GitHub'));
  return building;
}
