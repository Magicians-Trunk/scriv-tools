/** A comment that an item's text links to. */
interface CommentSpec {
  id: string;
  text: string;
  footnote?: boolean;
}

/** Binder items for test projects: each item's `.scrivx` entry and the files in its data folder. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  BinderItem,
  BinderItemType,
  ItemMetadata,
  ItemSectionType,
} from '../src/binder/binder-item.ts';
import { NEW_COMMENT_COLOR, readDocumentText, writeComments } from '../src/document/document.ts';
import type { IdSource } from '../src/project/project-ids.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { blankPdf } from './media-files.ts';
import { rtfDocument } from './rtf-builder.ts';
import type { ListKind } from './rtf-builder.ts';

export interface ItemSpec {
  /** A fixed binder ID, for links and tests that point at the item. */
  id?: string;
  title?: string;
  type?: BinderItemType;
  /** A media item's file: its extension, and what is in it. */
  file?: { extension: string; content: string };
  /** The RTF body (see `rtf-builder.ts`). */
  text?: string;
  /** The lists the text's list table defines. Bullets and numbers by default. */
  lists?: ListKind[];
  /** Style names, in the order the text's `<$Scr_…::n>` markers number them. */
  styles?: string[];
  synopsis?: string;
  /** The RTF body of the item's notes. */
  notes?: string;
  /** A comment the text links to, which Scrivener marks as a footnote with `footnote`. */
  comment?: CommentSpec | CommentSpec[];
  label?: string;
  status?: string;
  /** A section type's name, chosen by hand. */
  section?: string;
  /** The section type's name for the item's subdocuments. */
  childSection?: string;
  /** Custom metadata values, by field ID. */
  custom?: Record<string, string>;
  include?: boolean;
  /** The IDs of the item's keywords. */
  keywords?: string[];
  children?: ItemSpec[];
}

/** The project's IDs for the section type and style names items use. */
export interface ProjectIds {
  section: (name: string) => string;
  style: (name: string) => string;
  /** The ID of an item that names none, from its title. */
  item: IdSource;
}

const STAMP = '2026-10-31 01:13:04 -0400';

function sectionType(item: ItemSpec, ids: ProjectIds): ItemSectionType | undefined {
  const { section, childSection } = item;
  if (section === undefined && childSection === undefined) {
    return undefined;
  }
  const chosen: ItemSectionType = { id: section === undefined ? '' : ids.section(section) };
  if (childSection !== undefined) {
    chosen.childDefault = ids.section(childSection);
  }
  return chosen;
}

/** The files in the item's data folder, by name. */
function itemFiles(item: ItemSpec, ids: ProjectIds): [string, string][] {
  const files: [string, string][] = [];
  if (item.type === 'PDF') {
    files.push(['content.pdf', blankPdf()]);
  }
  if (item.file) {
    files.push([`content.${item.file.extension}`, item.file.content]);
  }
  if (item.text !== undefined) {
    files.push(['content.rtf', rtfDocument(item.text, item.lists)]);
  }
  if (item.styles) {
    files.push(['content.styles', item.styles.map(ids.style).join(',')]);
  }
  if (item.synopsis !== undefined) {
    files.push(['synopsis.txt', item.synopsis]);
  }
  if (item.notes !== undefined) {
    files.push(['notes.rtf', rtfDocument(item.notes)]);
  }
  if (item.comment) {
    const comments = [item.comment].flat().map(({ id, text, footnote }) => ({
      id,
      ...(footnote ? { footnote } : {}),
      collapsed: false,
      color: [...NEW_COMMENT_COLOR],
      text: readDocumentText(rtfDocument(text)),
    }));
    files.push(['content.comments', writeComments({ comments, unsupported: newUnread() })]);
  }
  return files;
}

/** Whether an item has no metadata but that the compile leaves it out, which Scrivener writes as none. */
const isPlainlyLeftOut = ({ includeInCompile, custom, ...others }: ItemMetadata) =>
  !includeInCompile && Object.keys({ ...custom, ...others }).length === 0;

/** Where a test project's builder puts each file it makes, by its path. */
export type PutFile = (file: string, bytes: Uint8Array) => void;

/** Puts a file on the disk, in a folder it makes when the folder is not there. */
const putOnDisk: PutFile = (file, bytes) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
};

/**
 * Puts the item's files, and its children's, into `project` with `put`, and returns its binder
 * item. The files go on the disk by default.
 */
export function binderItem(
  project: string,
  item: ItemSpec,
  ids: ProjectIds,
  put: PutFile = putOnDisk,
): BinderItem {
  const id = item.id ?? ids.item(item.title ?? '');
  const folder = path.join(project, 'Files', 'Data', id);
  for (const [file, content] of itemFiles(item, ids)) {
    put(path.join(folder, file), new Uint8Array(Buffer.from(content, 'latin1')));
  }
  const type = item.type ?? 'Text';
  const metadata: ItemMetadata = {
    includeInCompile: item.include !== false,
    custom: item.custom ?? {},
  };
  const chosen = sectionType(item, ids);
  if (chosen) {
    metadata.sectionType = chosen;
  }
  if (item.label !== undefined) {
    metadata.labelId = item.label;
  }
  if (item.status !== undefined) {
    metadata.statusId = item.status;
  }
  if (type === 'PDF') {
    metadata.fileExtension = 'pdf';
  }
  if (item.file) {
    metadata.fileExtension = item.file.extension;
  }
  const written: BinderItem = {
    id,
    type,
    created: STAMP,
    modified: STAMP,
    ...(isPlainlyLeftOut(metadata) ? {} : { metadata }),
    keywords: item.keywords ?? [],
    bookmarks: [],
    children: (item.children ?? []).map((descendant) => binderItem(project, descendant, ids, put)),
  };
  if (item.title !== undefined) {
    written.title = item.title;
  }
  if (type === 'PDF') {
    written.mediaSettings = { currentPdfPage: 0 };
  }
  if (type === 'Text') {
    written.textSettings = { textSelection: [0, 0] };
  }
  return written;
}
