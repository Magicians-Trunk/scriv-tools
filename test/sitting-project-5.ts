/**
 * Project 5 of the Scrivener sitting: the counts and the contents of an ebook. Each folder of the
 * counts holds one document, with one kind of text and the placeholders of the counts. So a compile
 * of the folder tells how Scrivener counts that kind alone. The book has chapters with scenes in
 * them, and a file for each, so its table of contents has two levels.
 */
import { setItem } from '../src/binder/binder-edit.ts';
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
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import type { Comment, DocumentText } from '../src/document/document.ts';
import { pictureFrom } from '../src/edit/picture-file.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import {
  annotation,
  BULLET,
  footnote,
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
import { COUNTED } from './sitting-outputs.ts';
import { addLayouts } from './sitting-project-1-cases.ts';
import { PICTURE } from './sitting-project-1-text.ts';
import { linesOf } from './sitting-text.ts';

/** The project's name, which its folder takes. */
const PROJECT_5 = 'sitting-5';

/** The format that counts all text, and the one that counts the main text alone. */
export const ALL_TEXT_FORMAT = 'Sitting All Text';
export const MAIN_TEXT_FORMAT = 'Sitting Main Text';

/** The format of the ebook. */
export const CONTENTS_FORMAT = 'Sitting Contents';

/** The folder of the ebook. */
export const BOOK = 'Book';

/** The layout that writes a text alone, the one with the metadata too, and the one that no contents list. */
const TEXT_ALONE = 'Text Alone';
const WITH_METADATA = 'Metadata and Text';
const HIDDEN = 'Hidden Entry';

/** The line that shows the counts, the same in each document. */
const COUNTS = 'Words: <$wc>. Characters: <$cc>.';

/** The chapters of the book, each with its scenes. */
const CHAPTERS = {
  'Chapter One': ['Scene One', 'Scene Two'],
  'Chapter Two': ['Scene Three', HIDDEN],
} as const;

/** The colour of a new linked comment. */
const COMMENT_COLOUR = [1, 0.988_235, 0.439_216];

/** A document of these RTF paragraphs, with its linked comments. */
const fromRtf = (body: string, comments: Comment[] = []): DocumentText =>
  readDocumentText(rtfDocument(`${body}${COUNTS}`), [], comments);

/** A row of plain cells. */
const cells = (...texts: string[]) => texts.map((text) => ({ text }));

/** The text of each kind that a compile counts, by the title of its folder. */
async function countedKinds({
  files,
}: Building): Promise<Readonly<Record<(typeof COUNTED)[number], DocumentText>>> {
  const id = derivedIds(PROJECT_5)('comment');
  const comment = { id, color: COMMENT_COLOUR, text: plainDocument('Three commented words.') };
  const data = Buffer.from(stripedPng(PICTURE.width, PICTURE.height)).toString('base64');
  const { rtf: picture } = await pictureFrom(files, 'striped.png', undefined, data);
  return {
    Plain: linesOf('One two three.', 'Four five.', COUNTS),
    Footnote: fromRtf(`One${footnote('Two noted words.')}.${PARA}`),
    Comment: fromRtf(`${link(`scrivcmt://${id}`, 'One')}.${PARA}`, [comment]),
    Annotation: fromRtf(`One ${annotation('two annotated words')}.${PARA}`),
    List: fromRtf(
      `${LIST}${listItem(1, 0, BULLET, 'One two')}${listItem(1, 0, BULLET, 'Three')}${PLAIN}`,
    ),
    Table: fromRtf(`${table([cells('One', 'Two'), cells('Three four', 'Five')])}${PLAIN}`),
    Image: fromRtf(`${picture}${PARA}`),
    Metadata: linesOf(COUNTS),
    Placeholder: linesOf('One <$projecttitle> <$compilegroup>.', COUNTS),
  };
}

/** Adds a folder with one document for each kind of text. */
async function addCounts(building: Building, documents: SittingDocuments) {
  const texts = await countedKinds(building);
  for (const kind of COUNTED) {
    const folder = addSittingItem(building, draftOf(building), kind, 'Folder');
    const item = addSittingItem(building, folder, `${kind} Text`);
    const isMetadata = kind === 'Metadata';
    setItem(building.project, item, {
      section: isMetadata ? WITH_METADATA : TEXT_ALONE,
      ...(isMetadata ? { label: 'Red', status: 'To Do' } : {}),
    });
    documents.set(item.id, { content: texts[kind] });
  }
}

/** Adds the book. */
function addBook(building: Building, documents: SittingDocuments) {
  const book = addSittingItem(building, draftOf(building), BOOK, 'Folder');
  const add = (parent: BinderItem, title: string, type?: 'Folder') => {
    const item = addSittingItem(building, parent, title, type);
    documents.set(item.id, { content: linesOf(`The text of ${title}.`) });
    return item;
  };
  for (const [title, scenes] of Object.entries(CHAPTERS)) {
    const chapter = add(book, title, 'Folder');
    for (const scene of scenes) {
      const item = add(chapter, scene);
      if (scene === HIDDEN) {
        setItem(building.project, item, { section: HIDDEN });
      }
    }
  }
}

/** Makes the format of the ebook, with a page break before each section. */
async function addContentsFormat(building: Building) {
  await saveStep(building, await copyFormat(building.project, CONTENTS_FORMAT, ALL_TEXT_FORMAT));
  const found = await findFormatFile(building.project, CONTENTS_FORMAT);
  found.model.supportedTypes = ['epub3'];
  const { folderSeparators, textSeparators } = found.model.separatorSettings;
  for (const separators of [folderSeparators, textSeparators]) {
    separators.before = { type: 'PageBreak', text: '' };
    separators.between = { type: 'PageBreak', text: '' };
  }
  await saveStep(building, { formats: [found] });
}

/** Makes the two formats of the counts, whose Statistics alone differ. */
async function addCountFormats(building: Building) {
  await saveStep(building, await copyFormat(building.project, MAIN_TEXT_FORMAT, ALL_TEXT_FORMAT));
  const all = await findFormatFile(building.project, ALL_TEXT_FORMAT);
  const main = await findFormatFile(building.project, MAIN_TEXT_FORMAT);
  const statistics = 'CompileFormat/Statistics';
  delete main.model.statistics!.countAllText;
  setFormatSetting(all, { id: 'statistics/all-text', at: `${statistics}/CountAllText` }, 'Yes');
  setFormatSetting(main, { id: 'statistics/main-text', at: `${statistics}/CountMainText` }, 'Yes');
  for (const found of [all, main]) {
    setFormatSetting(
      found,
      { id: 'statistics/footnotes', at: `${statistics}/IncludeFootnotes` },
      'Yes',
    );
    setFormatSetting(
      found,
      { id: 'statistics/annotations', at: `${statistics}/IncludeAnnotations` },
      'Yes',
    );
  }
  await saveStep(building, { formats: [all, main] });
}

/**
 * Builds project 5 of the sitting, in files in memory.
 *
 * @returns The project, as its last save left it.
 */
export async function buildProject5(): Promise<Building> {
  const building = await newSittingProject(PROJECT_5);
  await saveStep(building, await copyFormat(building.project, ALL_TEXT_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, ALL_TEXT_FORMAT);
  await addLayouts(
    building,
    [
      { name: TEXT_ALONE, change: { titles: false, text: true } },
      { name: WITH_METADATA, change: { titles: false, metadata: true, text: true } },
      { name: HIDDEN, change: { titles: true, text: true, hideInContents: true } },
    ],
    ALL_TEXT_FORMAT,
  );
  for (const type of ['Heading', 'Section']) {
    await saveStep(
      building,
      await assignFormatLayout(building.project, type, 'Title and Text', ALL_TEXT_FORMAT),
    );
  }
  const documents: SittingDocuments = new Map();
  await addCounts(building, documents);
  addBook(building, documents);
  await saveStep(building, { documents });
  await addContentsFormat(building);
  await addCountFormats(building);
  await saveStep(building, await useFormat(building.project, ALL_TEXT_FORMAT));
  await saveStep(building, await removeFormat(building.project, 'GitHub'));
  await setCompileChoices(building.project, { removeAnnotations: false, removeComments: false });
  const contents = 'CompileSettings/ProjectSettings/Options/Ebook/TOC/HTML';
  setCompileSetting(
    building.project,
    { id: 'table-of-contents/bold-top-level', at: `${contents}@BoldTopLevel` },
    'Yes',
  );
  setCompileSetting(building.project, NO_CONVERSION, 'No');
  await saveStep(building);
  return building;
}
