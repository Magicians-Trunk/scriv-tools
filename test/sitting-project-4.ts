/**
 * Project 4 of the Scrivener sitting: the cases that the first sitting left open. Each has its
 * settings filled in, so that a person only compiles it. The Draft holds the layouts, the notes and
 * the rich text. The Research folder holds the tables that a person edits by hand.
 */
import { setCustomField, setItem } from '../src/binder/binder-edit.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { setCompileChoices } from '../src/compile/compile-choices.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import {
  assignFormatLayout,
  copyFormat,
  removeFormat,
  useFormat,
} from '../src/compile/format-changes.ts';
import { setCompileSetting, setFormatSetting } from '../src/compile/register/setting-write.ts';
import type { SettingId } from '../src/compile/register/setting-id.ts';
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import type { Comment, DocumentText } from '../src/document/document.ts';
import { pictureFrom } from '../src/edit/picture-file.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { addCustomField } from '../src/project/project-lists.ts';
import {
  annotation,
  BULLET,
  LIST,
  link,
  listItem,
  PARA,
  PLAIN,
  rtfDocument,
  table,
} from './rtf-builder.ts';
import {
  addSittingItem,
  draftOf,
  newSittingProject,
  NO_CONVERSION,
  saveStep,
  usePlainMarkdown,
} from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { stripedPng } from './sitting-image.ts';
import { LAST_LINE } from './sitting-outputs.ts';
import { addLayouts } from './sitting-project-1-cases.ts';
import { PICTURE } from './sitting-project-1-text.ts';
import { formatted, line, linesOf, plain, richText } from './sitting-text.ts';

/** The project's name, which its folder takes. */
const PROJECT_4 = 'sitting-4';

/** The format whose placeholder titles take the title prefix, and whose comments take the markers of annotations. */
export const SAMPLES_FORMAT = 'Sitting Samples';

/** The same format with bare placeholder titles, and annotations in HTML. */
export const BARE_FORMAT = 'Sitting Samples Bare';

/** The folder that a compile with Convert rich text to MultiMarkdown takes alone. */
export const RICH_TEXT_FOLDER = 'Rich Text';

/** The folder of the tables that a person edits. */
export const TABLES_FOLDER = 'Table Edits';

/** How deep the numbered items go: two levels past the last that `<$aon>` has a sample for. */
export const DEEPEST = 7;

/** The words of the project's replacements: one that empties its paragraph, and one with a wildcard in Replace alone. */
export const SAMPLE_REPLACEMENTS = [
  { replace: 'vanish', with: '' },
  { replace: '<a:$@>', with: 'gone' },
];

/** The separators after a suffix that runs on into a list, each with the text of a custom one. */
export const LIST_SEPARATORS = [
  { type: 'Single', text: '' },
  { type: 'PageBreak', text: '' },
  { type: 'Custom', text: '* * *' },
] as const;

/** The layout of the document after such a suffix, by its separator. */
const after = (separator: string) => `After ${separator}`;

/** The layouts of the cases, each with a section type and an item of its name. */
const LAYOUTS = {
  numbered: 'Outline Number',
  late: 'Late Suffix',
  padded: 'Own Page Break',
  separated: 'Separator After',
  untitled: 'Untitled Prefix',
  ordinals: 'Ordinals',
  spaced: 'Suffix after a Space',
  returned: 'Suffix after Returns',
} as const;

/** The custom separator after a section, with placeholders that tell which section fills them in. */
const AFTER_SEPARATOR = '* <$title> <$n> *';

/** The blank lines at the top of the layout that starts with a page break of its own. */
const PADDED_LINES = 3;

/** 12 points, in twips. */
const SPACE_AFTER = 240;

/** How far Scrivener's Raise and Lower move a word, in half points. */
const RAISED = 2;

/** The colour of a new linked comment. */
const COMMENT_COLOUR = [1, 0.988_235, 0.439_216];

const ids = derivedIds(PROJECT_4);

/** A document from RTF, with its linked comments. */
const fromRtf = (body: string, comments: Comment[] = []): DocumentText =>
  readDocumentText(rtfDocument(body), [], comments);

/** A row of plain cells. */
const cells = (...texts: string[]) => texts.map((text) => ({ text }));

/** Adds an item with its text. */
function addCase(
  building: Building,
  documents: SittingDocuments,
  parent: BinderItem,
  title: string,
  content: DocumentText,
  section?: string,
): BinderItem {
  const item = addSittingItem(building, parent, title);
  if (section !== undefined) {
    setItem(building.project, item, { section });
  }
  documents.set(item.id, { content });
  return item;
}

/** Adds the layouts of the cases, each with its section type. */
async function addCaseLayouts(building: Building) {
  const own = { titles: true, text: true };
  await addLayouts(
    building,
    [
      { name: LAYOUTS.numbered, change: own },
      {
        name: LAYOUTS.late,
        change: { ...own, suffix: 'The late suffix.', suffixAfterSubdocuments: true },
      },
      ...LIST_SEPARATORS.map(({ type, text }) => ({
        name: after(type),
        change: {
          ...own,
          ownSeparators: true,
          separatorBefore: type,
          separatorBeforeText: text,
        },
      })),
      {
        name: LAYOUTS.padded,
        change: {
          ...own,
          ownSeparators: true,
          separatorBefore: 'PageBreak',
          pagePadding: PADDED_LINES,
        },
      },
      {
        name: LAYOUTS.separated,
        change: {
          ...own,
          ownSeparators: true,
          separatorAfter: 'Custom',
          separatorAfterText: AFTER_SEPARATOR,
        },
      },
      { name: LAYOUTS.untitled, change: { ...own, titlePrefix: 'Pre ', titleSuffix: ' (end)' } },
      { name: LAYOUTS.ordinals, change: { ...own, synopsis: true, metadata: true } },
      { name: LAYOUTS.spaced, change: { ...own, suffix: ' end' } },
      { name: LAYOUTS.returned, change: { ...own, suffix: '\n\nEnd' } },
    ],
    SAMPLES_FORMAT,
  );
}

/** Adds the numbered items, each inside the one before it. */
function addNumbered(building: Building, documents: SittingDocuments, folder: BinderItem) {
  let parent = folder;
  // The folder is at the first level.
  for (let level = 2; level <= DEEPEST; level += 1) {
    const text = linesOf(`Level ${level}: <$aon>.`);
    parent = addCase(building, documents, parent, `Outline ${level}`, text, LAYOUTS.numbered);
  }
}

/** Adds each document that ends in a list with a suffix after it, and the document of the separator. */
function addLateSuffixes(building: Building, documents: SittingDocuments, folder: BinderItem) {
  // The list is the end of the document: no paragraph break is after its last item.
  const list = `${LIST}${listItem(1, 0, BULLET, 'Item one')}${listItem(1, 0, BULLET, 'Item two')}`;
  for (const { type } of LIST_SEPARATORS) {
    const text = linesOf(`The text above the list, before ${type}.`);
    const parent = addCase(building, documents, folder, `List ${type}`, text, LAYOUTS.late);
    addCase(building, documents, parent, `Ends in ${type}`, fromRtf(list.slice(0, -PARA.length)));
    const next = linesOf(`The text after ${type}.`);
    addCase(building, documents, folder, after(type), next, after(type));
  }
}

/** Adds the cases of the layouts. */
function addLayoutCases(building: Building, documents: SittingDocuments) {
  const { project } = building;
  const folder = addSittingItem(building, draftOf(building), 'Layouts', 'Folder');
  addNumbered(building, documents, folder);
  addLateSuffixes(building, documents, folder);
  for (const name of [LAYOUTS.padded, LAYOUTS.separated]) {
    addCase(building, documents, folder, name, linesOf(`The text of ${name}.`), name);
  }
  const untitled = linesOf('An item with no title.');
  delete addCase(building, documents, folder, '', untitled, LAYOUTS.untitled).title;
  const ordinals = addCase(
    building,
    documents,
    folder,
    'The 1st Day',
    linesOf('The 4th of the text.'),
    LAYOUTS.ordinals,
  );
  documents.set(ordinals.id, {
    ...documents.get(ordinals.id),
    synopsis: 'The 2nd of the synopsis.',
  });
  setCustomField(project, ordinals, addCustomField(project, 'Place'), 'The 3rd of the metadata');
  for (const name of [LAYOUTS.spaced, LAYOUTS.returned]) {
    const spaced = richText([
      { runs: [plain(`The text of ${name}.`)], format: { spaceAfter: SPACE_AFTER } },
    ]);
    addCase(building, documents, folder, name, spaced, name);
  }
  addCase(building, documents, folder, 'Wildcard', linesOf('A mark <a:value> in a line.'));
}

/** Adds the comment and the annotations. */
function addNoteCases(building: Building, documents: SittingDocuments) {
  const folder = addSittingItem(building, draftOf(building), 'Notes', 'Folder');
  const id = ids('comment');
  const comment = { id, color: COMMENT_COLOUR, text: plainDocument('A kept comment.') };
  const commented = link(`scrivcmt://${id}`, 'commented');
  const across = annotation(['starts here', 'and ends here'].join(PARA));
  const cases: Readonly<Record<string, DocumentText>> = {
    'Kept Comment': fromRtf(`A ${commented} word.`, [comment]),
    'Annotation over Paragraphs': fromRtf(`An annotation ${across} beside other text.`),
    'Annotation in a Cell': fromRtf(
      `${table([cells('A', 'B'), cells(`a ${annotation('in a cell')} b`, 'c')])}${PLAIN}After.`,
    ),
  };
  for (const [title, content] of Object.entries(cases)) {
    addCase(building, documents, folder, title, content);
  }
}

/** Adds the text that Convert rich text and Remove trailing whitespace change. */
async function addRichText(building: Building, documents: SittingDocuments) {
  const folder = addSittingItem(building, draftOf(building), RICH_TEXT_FOLDER, 'Folder');
  const data = Buffer.from(stripedPng(PICTURE.width, PICTURE.height)).toString('base64');
  const { rtf: picture } = await pictureFrom(building.files, 'striped.png', undefined, data);
  const cases: Readonly<Record<string, DocumentText>> = {
    'Marked Words': richText([
      {
        runs: [
          formatted('struck', { strike: { style: 'strike' } }),
          plain(', '),
          formatted('raised', { baseline: RAISED }),
          plain(', '),
          formatted('lowered', { baseline: -RAISED }),
          plain(' and '),
          formatted('underlined', { underline: { style: 'ul' } }),
          plain(' words.'),
        ],
      },
      line('A person makes these two: superscript and subscript.'),
    ]),
    'Emptied Paragraph': linesOf('Before the emptied one.', 'vanish', 'After the emptied one.'),
    'Picture between Paragraphs': fromRtf(
      ['Before the picture.', picture, 'After the picture.'].join(PARA),
    ),
    'Table to Include': fromRtf(table([cells('Included', 'table'), cells('a', 'b')])),
    'Table Included': linesOf('<$include:Table to Include> and text after it.', 'The end.'),
  };
  for (const [title, content] of Object.entries(cases)) {
    addCase(building, documents, folder, title, content);
  }
}

/** Adds the tables that a person edits, and the document that takes a new comment. */
function addTables(building: Building, documents: SittingDocuments) {
  const research = building.project.binder.find(({ type }) => type === 'ResearchFolder')!;
  const folder = addSittingItem(building, research, TABLES_FOLDER, 'Folder');
  const cases: Readonly<Record<string, DocumentText>> = {
    'Merged Cells': fromRtf(
      `${table([
        [{ text: 'Merged down', merge: 'top' }, { text: 'one' }],
        [{ text: '', merge: 'below' }, { text: 'two' }],
        cells('three', 'four'),
      ])}${PLAIN}After.`,
    ),
    'Styled Cells': fromRtf(
      `${table([cells('quote', 'list'), cells('heading', 'b')])}${PLAIN}After.`,
    ),
    'Nested Table': fromRtf(`${table([cells('A', 'nest here'), cells('a', 'b')])}${PLAIN}After.`),
    'Note into a Table': fromRtf(
      `The note starts here.${PARA}${table([cells('ends here', 'B'), cells('a', 'b')])}${PLAIN}After.`,
    ),
    'New Comment': linesOf('A word to comment on.'),
  };
  for (const [title, content] of Object.entries(cases)) {
    addCase(building, documents, folder, title, content);
  }
}

/** Makes the two formats: they differ in the placeholder titles and in the comments alone. */
async function addFormats(building: Building) {
  const comments = 'CompileFormat/FootnotesAndComments/Comments';
  const formatting = 'CompileFormat/FormattingOptions';
  const shared = await findFormatFile(building.project, SAMPLES_FORMAT);
  const set = (found: typeof shared, id: SettingId, at: string, value = 'Yes') =>
    setFormatSetting(found, { id, at }, value);
  set(shared, 'section-layouts/placeholder-titles', `${formatting}/IncludePlaceholderTitles`);
  await saveStep(building, { formats: [shared] });
  await saveStep(building, await copyFormat(building.project, BARE_FORMAT, SAMPLES_FORMAT));
  const bare = await findFormatFile(building.project, BARE_FORMAT);
  set(
    bare,
    'section-layouts/placeholder-titles-plain',
    `${formatting}/PlaceholderTitlesOmitPrefixAndSuffix`,
  );
  set(bare, 'footnotes-comments/html-annotations', `${comments}/ConvertMMDAnnotationsToHTML`);
  const samples = await findFormatFile(building.project, SAMPLES_FORMAT);
  set(
    samples,
    'transformations/superscript-ordinals',
    'CompileFormat/Transformations/SuperscriptPlainOrdinals',
  );
  set(
    samples,
    'footnotes-comments/comments-as-annotations',
    `${comments}/CommentFormatString@Use`,
    'No',
  );
  await saveStep(building, { formats: [samples, bare] });
}

/**
 * Builds project 4 of the sitting, in files in memory.
 *
 * @returns The project, as its last save left it.
 */
export async function buildProject4(): Promise<Building> {
  const building = await newSittingProject(PROJECT_4);
  await saveStep(building, await copyFormat(building.project, SAMPLES_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, SAMPLES_FORMAT);
  await addCaseLayouts(building);
  for (const type of ['Heading', 'Section']) {
    await saveStep(
      building,
      await assignFormatLayout(building.project, type, 'Title and Text', SAMPLES_FORMAT),
    );
  }
  const documents: SittingDocuments = new Map();
  documents.set(draftOf(building).children[0]!.id, { content: linesOf('The opening.') });
  addLayoutCases(building, documents);
  addNoteCases(building, documents);
  await addRichText(building, documents);
  addTables(building, documents);
  const last = draftOf(building);
  addCase(building, documents, last, 'Last', linesOf(LAST_LINE));
  await saveStep(building, { documents });
  await addFormats(building);
  await saveStep(building, await useFormat(building.project, SAMPLES_FORMAT));
  await saveStep(building, await removeFormat(building.project, 'GitHub'));
  await setCompileChoices(building.project, {
    removeAnnotations: false,
    removeComments: false,
    replacements: SAMPLE_REPLACEMENTS,
  });
  setCompileSetting(building.project, NO_CONVERSION, 'No');
  await saveStep(building);
  return building;
}
