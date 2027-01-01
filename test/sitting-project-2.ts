/**
 * Project 2 of the Scrivener sitting: a small project for the compile groups, the filters
 * and the file types. Its items show their title, their number, `<$compilegroup>` and `<$doccount>`.
 * The project holds the settings of the first compile: the format Sitting Groups, and a filter that
 * includes only the items with no label. The sitting sets each other group and filter by hand, and
 * adds the Checkbox fields, whose form no file of Scrivener's shows.
 */
import { setCustomField, setItem } from '../src/binder/binder-edit.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { addItem } from '../src/binder/binder-place.ts';
import { addFieldChoice, customFieldWithId } from '../src/binder/list-fields.ts';
import { setCompileChoices } from '../src/compile/compile-choices.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import { FILE_TYPES } from '../src/compile/file-type.ts';
import {
  assignFormatLayout,
  copyFormat,
  removeFormat,
  useFormat,
} from '../src/compile/format-changes.ts';
import { readDocumentText } from '../src/document/document.ts';
import { addCustomField, newLabel } from '../src/project/project-lists.ts';
import { NONE_ID } from '../src/project/project.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { DRAFT_SCOPE, keepSearch } from '../src/project/search-settings.ts';
import type { SearchOperator } from '../src/project/search-settings.ts';
import { annotation, link, PARA, rtfDocument } from './rtf-builder.ts';
import {
  addSittingItem,
  draftOf,
  newSittingProject,
  saveStep,
  usePlainMarkdown,
} from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { linesOf } from './sitting-text.ts';

/** The project's name, which its folder takes. */
const PROJECT_2 = 'sitting-2';

/** The compile format of the compiles by group and filter. */
export const GROUPS_FORMAT = 'Sitting Groups';

/** The compile format of the compiles by file type. */
export const TYPES_FORMAT = 'Sitting Types';

/** The layout that writes each item's title and text. */
const TITLE_AND_TEXT = 'Title and Text';

/** The plain list collection, which holds an item outside the Draft folder. */
export const PICKS_COLLECTION = 'Picks';

/** The collection of the documents that each file type compiles. */
export const TYPES_COLLECTION = 'Types';

/** The saved search, which finds an item outside the Draft folder. */
export const PICKS_SEARCH = 'Picked Search';

/** The word that the saved search finds. */
const PICKED = 'picked';

/** The saved searches whose form a file of Scrivener's shows. The sitting makes the others by hand. */
export const SEARCHES: Readonly<Record<string, { operator: SearchOperator; search: string }>> = {
  [PICKS_SEARCH]: { operator: 'Any', search: PICKED },
  'Exact Phrase': { operator: 'Exact', search: 'red apple' },
  Dot: { operator: 'Exact', search: 'p.cked' },
  Quote: { operator: 'Exact', search: "cat's" },
  Line: { operator: 'Exact', search: 'green apple' },
  Changed: { operator: 'Any', search: 'mdate:0d' },
  Made: { operator: 'Any', search: 'cdate:0d' },
};

/** The List field, with its choices. */
export const PLACE = { title: 'Place', choices: ['Home', 'Away'] } as const;

/** The label that the sitting removes, while a filter names it. */
export const GONE_LABEL = 'Gone';

/** The documents that the searches tell apart, each with its lines. */
const SEARCHED: Readonly<Record<string, readonly string[]>> = {
  Phrase: ['red apple pie'],
  Apart: ['an apple, then red'],
  Whole: ['to pick one'],
  Curly: ['the cat’s tail'],
  Broken: ['green', 'apple tart'],
};

/** The folders of front and back matter, each with the text of its page. */
export const MATTER = {
  'Back General': 'general back',
  'Back Markdown': 'markdown back',
  'Front General': 'general front',
  'Front LaTeX': 'latex front',
} as const;

/** The tab colour of the collections, Scrivener's first colour for a new one. */
const COLLECTION_COLOUR = [0.556863, 0.709804, 0.85098];

/** What each item's text shows, beside its title. */
const SHOWS = 'Number <$n>. Group <$compilegroup>. Documents <$doccount>.';

/** The text of an item: what it shows, and a line of its own. */
const textOf = (line: string) => linesOf(SHOWS, line);

/** Adds an item of text under a parent. */
function addText(
  building: Building,
  documents: SittingDocuments,
  parent: BinderItem,
  title: string,
  content: ReturnType<typeof linesOf>,
): BinderItem {
  const item = addSittingItem(building, parent, title);
  documents.set(item.id, { content });
  return item;
}

/** Adds the items of the folder that a compile takes as its group. */
function addGroup(building: Building, documents: SittingDocuments): BinderItem {
  const { project } = building;
  const folder = addSittingItem(building, draftOf(building), 'Group Folder', 'Folder');
  documents.set(folder.id, { content: textOf('The folder of the first compile.') });
  const place = addCustomField(project, PLACE.title, 'List');
  for (const choice of PLACE.choices) {
    addFieldChoice(project, place, choice);
  }
  const [home] = customFieldWithId(project, place).listOptions!.options;
  const text = textOf(`Ready is ticked. It is ${PICKED}.`);
  const [ticked] = ['Ticked', 'Ticked copy'].map((title) => {
    const item = addText(building, documents, folder, title, text);
    setCustomField(project, item, place, home!.id);
    return item;
  });
  addText(
    building,
    documents,
    folder,
    'Unticked',
    textOf('Ready was ticked and cleared. Checked is clear.'),
  );
  const { labels } = project.labelSettings;
  labels.push(newLabel(labels, GONE_LABEL));
  const never = addText(building, documents, folder, 'Never', textOf('Nobody touched the boxes.'));
  setItem(project, never, { label: GONE_LABEL });
  return ticked!;
}

/** Adds the documents that the searches tell apart. */
function addSearched(building: Building, documents: SittingDocuments) {
  const draft = draftOf(building);
  for (const [title, lines] of Object.entries(SEARCHED)) {
    addText(building, documents, draft, title, linesOf(...lines));
  }
  const leftOut = addText(building, documents, draft, 'Left Out', linesOf(PICKED));
  setItem(building.project, leftOut, { include: false });
}

/** A document of this RTF. */
const rtf = (body: string) => readDocumentText(rtfDocument(body));

/** Adds the three documents that each file type compiles. */
function addTypeItems(building: Building, documents: SittingDocuments): BinderItem[] {
  const draft = draftOf(building);
  const one = addText(building, documents, draft, 'Type One', linesOf('one'));
  const lines = ['two', '', annotation('an aside'), '', `a ${annotation('remark')}`];
  const two = addText(building, documents, draft, 'Type Two', rtf(lines.join(PARA)));
  const words = rtf(link(`scrivlnk://${one.id}`, 'three'));
  return [one, two, addText(building, documents, draft, 'Type Three', words)];
}

/** Adds a collection of these items. */
function addCollection({ project }: Building, title: string, items: BinderItem[]) {
  project.collections.push({
    type: 'Arbitrary',
    id: derivedIds(PROJECT_2)(title),
    color: COLLECTION_COLOUR,
    title,
    binderIds: items.map(({ id }) => id),
  });
}

/** Adds the items, the fields, the collections and the saved searches, with each item's text. */
function addContents(building: Building): SittingDocuments {
  const { project } = building;
  const draft = draftOf(building);
  const documents: SittingDocuments = new Map();
  const opening = draft.children[0]!;
  setItem(project, opening, { title: 'Opening' });
  documents.set(opening.id, { content: textOf('An item with no label and no status.') });
  const ticked = addGroup(building, documents);
  const red = textOf('An item with a label and a status.');
  setItem(project, addText(building, documents, draft, 'Red Draft', red), {
    label: 'Red',
    status: 'First Draft',
  });
  const status = textOf('An item with a status and no label.');
  setItem(project, addText(building, documents, draft, 'Status Only', status), { status: 'Done' });
  addSearched(building, documents);
  const types = addTypeItems(building, documents);

  const research = project.binder.find(({ type }) => type === 'ResearchFolder')!;
  const words = textOf(`An item outside the Draft. It is ${PICKED}.`);
  const outside = addText(building, documents, research, 'Outside Note', words);
  for (const [title, text] of Object.entries(MATTER)) {
    const folder = addItem(project, 'Folder', title, {});
    addText(building, documents, folder, `${title} Page`, linesOf(text));
  }

  addCollection(building, PICKS_COLLECTION, [ticked, outside]);
  addCollection(building, TYPES_COLLECTION, types);
  for (const [title, { operator, search }] of Object.entries(SEARCHES)) {
    keepSearch(project, title, {
      operator,
      type: 'Text',
      ...(title === PICKS_SEARCH ? {} : { scope: DRAFT_SCOPE }),
      caseSensitive: false,
      ignoreDiacritics: false,
      search,
    });
  }
  return documents;
}

/** Makes the format of the compiles by file type: every type of Markdown, and a page break before each file. */
async function addTypesFormat(building: Building) {
  await saveStep(building, await copyFormat(building.project, TYPES_FORMAT, GROUPS_FORMAT));
  const found = await findFormatFile(building.project, TYPES_FORMAT);
  found.model.supportedTypes = [...FILE_TYPES];
  const { textSeparators } = found.model.separatorSettings;
  textSeparators.before = { type: 'PageBreak', text: '' };
  textSeparators.between = { type: 'PageBreak', text: '' };
  await saveStep(building, { formats: [found] });
}

/**
 * Builds project 2 of the sitting, in files in memory.
 *
 * @returns The project, as its last save left it.
 */
export async function buildProject2(): Promise<Building> {
  const building = await newSittingProject(PROJECT_2);
  await saveStep(building, { documents: addContents(building) });
  await saveStep(building, await copyFormat(building.project, GROUPS_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, GROUPS_FORMAT);
  // The compile of the lock of the back matter goes to Plain Text, which shows only the formats of its type.
  const groups = await findFormatFile(building.project, GROUPS_FORMAT);
  groups.model.supportedTypes.push('txt');
  await saveStep(building, { formats: [groups] });
  for (const type of ['Heading', 'Section']) {
    await saveStep(building, await assignFormatLayout(building.project, type, TITLE_AND_TEXT));
  }
  await addTypesFormat(building);
  await saveStep(building, await useFormat(building.project, GROUPS_FORMAT));
  await saveStep(building, await removeFormat(building.project, 'GitHub'));
  await setCompileChoices(building.project, {
    metadata: [{ key: 'Subject', value: 'Types' }],
    removeAnnotations: false,
    filter: { field: 'label', value: NONE_ID, keep: true },
  });
  await saveStep(building);
  return building;
}
