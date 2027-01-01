/**
 * A project read to change, the typed edits a change comes to, and how the library makes them. An
 * edit reads no compile format: the stylesheet decides what each style means.
 */
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { projectDocuments } from '../document/document.ts';
import type {
  Comment,
  DocumentReads,
  DocumentText,
  ProjectDocuments,
} from '../document/document.ts';
import { dropListsLeft, listsUsed } from './edit-lists.ts';
import { alignLists, listRuns } from './list-runs.ts';
import type { ListShape } from './edit-lists.ts';
import type { DocumentStretch } from './edit-stretch.ts';
import type { TableShape } from './table-shape.ts';
import type { TableAlignments, TableLayouts } from './edit-places.ts';
import type { OpenAt } from './edit-markers.ts';
import type { Inline, NewParagraph, Styles } from './edit-pieces.ts';
import { inOneStep } from './in-one-step.ts';
import { withoutLineFeeds } from './line-feeds.ts';
import { makeEdit } from './make-edit.ts';
import type { SpaceChange } from './paragraph-spacing.ts';
import type { BlockEdge } from './style-blocks.ts';
import type { LookChange } from './edit-styles.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { ParagraphFormat } from '../rtf/rich-text.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openProject } from '../project/open-project.ts';
import type { Project } from '../project/project.ts';

/** A project to edit: its project and documents, and no compile format. */
export interface EditingModel extends Pick<ScrivenerModel, 'project'> {
  /** Where its documents come from, as promises. */
  documents: ProjectDocuments;
}

/**
 * Reads a project to edit. It reads each document from the project's files when an edit needs it.
 *
 * @param input - The project, already open, or its `.scrivx` file or `.scriv` folder,
 *   which `openProject` reads.
 * @param fileSystem - The file system to read the project from, when `input` is a path. The disk by
 *   default.
 * @returns The project and its documents, as promises.
 * @throws Error When the library cannot open the project.
 */
export async function readForEditing(
  input: string | Project,
  fileSystem?: FileCalls,
): Promise<ProjectVersion> {
  const project = typeof input === 'string' ? await openProject(input, fileSystem) : input;
  return { project, documents: projectDocuments(project.dir, project.files) };
}

/** A change to one document's paragraphs. */
export type DocumentEdit =
  /** Replaces a range of a paragraph's text, by offsets into the text `markupText` reads. */
  | {
      /** Always `replace`. */
      kind: 'replace';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** Where the range starts in the paragraph's text. */
      start: number;
      /** Where the range ends in the paragraph's text. `start` to insert. */
      end: number;
      /** The new text, plain or as pieces with their looks. */
      text: string | Inline[];
    }
  /** Adds paragraphs before the paragraph at `at`, or after the last when `at` is the count. */
  | {
      /** Always `insert`. */
      kind: 'insert';
      /** The index of the paragraph they go before. */
      at: number;
      /** The new paragraphs, in order. */
      paragraphs: NewParagraph[];
    }
  /** Replaces `count` of a paragraph's pieces, as `readParagraphs` lists them, from `first`. */
  | {
      /** Always `inlines`. */
      kind: 'inlines';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** The index of the first piece replaced. With none, the piece the new go before. */
      first: number;
      /** How many pieces it replaces. */
      count: number;
      /** The pieces that take their place. */
      text: Inline[];
    }
  /** Changes the text inside a footnote, annotation or Preserve Formatting. */
  | {
      /** Always `note`. */
      kind: 'note';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** The note's piece, as `readParagraphs` lists the paragraph's pieces. */
      piece: number;
      /** The note's new text. Only the words that differ change. */
      text: string;
    }
  /** Removes `count` paragraphs from `first`. */
  | {
      /** Always `remove`. */
      kind: 'remove';
      /** The index of the first paragraph removed. */
      first: number;
      /** How many it removes. */
      count: number;
    }
  /** A table of `count` paragraphs given this shape. With none, a new table at `first`. */
  | {
      /** Always `table`. */
      kind: 'table';
      /** The index of the table's first paragraph, or of the paragraph a new table goes before. */
      first: number;
      /** How many paragraphs the table is. 0 for a new table. */
      count: number;
      /** The table's rows and cells as they are to be. */
      rows: TableShape;
      /** The cells' layouts, by row and cell, where any is to change. */
      layouts?: TableLayouts;
      /**
       * How the lines of the cells' paragraphs line up, by row, cell and paragraph. One given none
       * stays, and a new one takes that of the cell above it.
       */
      alignments?: TableAlignments;
    }
  /** Puts a paragraph in a paragraph style, or in none, and in a list or out of one. */
  | {
      /** Always `style`. */
      kind: 'style';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** The paragraph style's name. With none, the paragraph is in no style. */
      style?: string;
      /** The list it is an item of. `null` for none, and left out to keep its list as it is. */
      list?: ListShape | null;
      /** Its HTML header level. Left out, it has its style's. */
      level?: number;
      /**
       * Its layout, such as its tab stops and indents, where another version of the document has the
       * paragraph. Left out, it takes the layout of its style, its list or the text beside it.
       */
      format?: ParagraphFormat;
      /**
       * How it stands to the paragraph before it, where both are in this style: in one block of the
       * style, or in two. Left out, it keeps its place in its block, or goes in the one beside it.
       */
      block?: BlockEdge;
    }
  /** Puts a stretch of a paragraph's text in a character style, or in none. */
  | {
      /** Always `character`. */
      kind: 'character';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** Where the stretch starts in the paragraph's text, or in the note's. */
      start: number;
      /** Where the stretch ends in the paragraph's text, or in the note's. */
      end: number;
      /** Which piece, when the stretch is in a note, by offsets into the note's text. */
      piece?: number;
      /** The character style's name. With none, the stretch is in no style. */
      style?: string;
    }
  /** Changes a look of a stretch of a paragraph's text: bold, italic, underline or strike. */
  | ({
      /** Always `look`. */
      kind: 'look';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
    } & LookChange)
  /**
   * Puts a paragraph's text back in the font and size its style gives it, or with none the
   * body's, so it has no direct look.
   */
  | {
      /** Always `font`. */
      kind: 'font';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
    }
  /** Turns Format > Paragraph > Keep with Next on or off for a paragraph. */
  | {
      /** Always `keep`. */
      kind: 'keep';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
      /** Whether it keeps with the next. */
      keep: boolean;
    }
  /**
   * Gives a paragraph its space before and after, in points. `null` gives a side its style's
   * space, or with no style, none. A side left out stays.
   */
  | ({
      /** Always `space`. */
      kind: 'space';
      /** The paragraph's index in the document, from 0. */
      paragraph: number;
    } & SpaceChange)
  /** Puts paragraphs, exactly as a stretch holds them, in place of `count` from `first`. */
  | {
      /** Always `paragraphs`. */
      kind: 'paragraphs';
      /** The index of the first paragraph replaced. */
      first: number;
      /** How many paragraphs it replaces. */
      count: number;
      /** The paragraphs that take their place, with what they need of the document's. */
      stretch: DocumentStretch;
    }
  /** Adds or changes a linked comment, or with none given, removes it. */
  | {
      /** Always `comment`. */
      kind: 'comment';
      /** The comment's ID. */
      id: string;
      /** The comment as it is to be. Left out to remove it. */
      comment?: Comment;
    };

/** An edit to one binder item's document. */
export interface ItemEdit {
  /** The binder ID of the item whose document it changes. */
  item: string;
  /** The edit. */
  edit: DocumentEdit;
}

/** What an edit reads of the project. */
export type Editing = Pick<Project, 'styles' | 'binder' | 'dir' | 'files'>;

/** Where an edit acts, so the library can make edits from a document's end, and after others. */
function position(edit: DocumentEdit): number {
  if (edit.kind === 'comment') {
    return -1;
  }
  if (edit.kind === 'insert') {
    return edit.at * 2;
  }
  if (edit.kind === 'table' || edit.kind === 'paragraphs') {
    return edit.first * 2 + (edit.count > 0 ? 1 : 0);
  }
  return (edit.kind === 'remove' ? edit.first : edit.paragraph) * 2 + 1;
}

/** An edit to a stretch of a paragraph's text. */
type RangeEdit = Extract<DocumentEdit, { start: number }>;

/** A stretch of a note goes by the note's text, so it moves nothing in the paragraph's. */
const isRange = (edit: DocumentEdit): edit is RangeEdit =>
  'start' in edit && !(edit.kind === 'character' && edit.piece !== undefined);

/**
 * Edits in the order that makes them, all of whose places are in the document as it stands before
 * the first. The order runs from the end of the document back, and within a paragraph, from the
 * end of its text back, so no edit moves what a later one names. Other edits in a paragraph keep
 * their turn.
 */
export function inMakingOrder(edits: readonly DocumentEdit[]): DocumentEdit[] {
  const sorted = edits.toSorted((a, b) => position(b) - position(a));
  const ranges = Map.groupBy(sorted.filter(isRange), ({ paragraph }) => paragraph);
  for (const held of ranges.values()) {
    held.sort((a, b) => b.start - a.start);
  }
  return sorted.map((edit) => (isRange(edit) ? ranges.get(edit.paragraph)!.shift()! : edit));
}

/**
 * Makes edits in a document as it goes, one after another, in the order that makes them. All of
 * their places are in the document as it stands. One that stops leaves the edits before it, so only
 * a caller that drops the document then, or puts it back, calls this. Given `opens`, each edit takes
 * what is open where a paragraph starts from that, and reads none of the paragraphs before it.
 */
export async function makeEach(
  project: Styles,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  plain?: PlainLook,
  opens?: OpenAt,
): Promise<void> {
  for (const edit of inMakingOrder(edits)) {
    await makeEdit(project, edit, document, plain, opens);
  }
}

/** Makes a document's edits as `makeEach` does, and drops the lists that they leave. */
async function makeAll(
  project: Editing,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  plain: PlainLook | undefined,
): Promise<void> {
  const used = listsUsed(document);
  const runs = listRuns(document);
  await makeEach(project, document, edits, plain);
  alignLists(document, runs);
  dropListsLeft(document, used);
}

/**
 * Makes a document's edits, in the order that makes them. It reads the look of the body first, and
 * changes the document in one step once every edit is made, so one that stops leaves it as it was.
 * The look is the text's as it was, so an edit to the document's first plain paragraph does not
 * change it for the edits after. A caller that edits many items gives the `looks` that they share.
 */
export async function editDocumentAsync(
  project: Editing,
  documents: Pick<DocumentReads, 'text'>,
  item: string,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  looks: PlainLooks = new PlainLooks(project, documents),
): Promise<void> {
  const plain = await looks.of(item);
  await inOneStep(document, (copy) => makeAll(project, copy, edits, plain));
}

/** What the library takes to make edits, besides the edits. */
export interface EditOptions {
  /**
   * Your name, as Scrivener's Author Information gives it: a comment the edits add that names no
   * author of its own takes it, as a new comment does in Scrivener. With none, such a comment names
   * no author.
   */
  author?: string;
}

/**
 * A comment edit with its comment's author. A new one has its own, or else the author given. A
 * changed one has its own, or else the one it had.
 */
function authored(edit: DocumentEdit, document: DocumentText, author?: string): DocumentEdit {
  if (edit.kind !== 'comment' || !edit.comment || edit.comment.author !== undefined) {
    return edit;
  }
  const had = document.comments.find(({ id }) => id === edit.id);
  const named = had ? had.author : author;
  return named === undefined ? edit : { ...edit, comment: { ...edit.comment, author: named } };
}

/** What a text's edits need: the text, a copy to change, and its edits. */
interface ReadEdits {
  content: DocumentText;
  copy: DocumentText;
  held: ItemEdit[];
}

/**
 * Makes edits to items' texts. It reads each text, one item after another, and then makes the edits
 * in a copy of each. It reads the look of plain text in an item as it comes to the item's edits, and
 * each picture's file when an edit comes to it. The texts change in one step at the end, so an edit
 * or a read that stops changes none. Text that comes as a new paragraph is a paragraph for each of its
 * lines, and a line feed inside a paragraph or a note is a line break.
 *
 * @param project - The project, which stays as it is.
 * @param documents - Its documents as promises, which no one else holds: the edits change each text
 *   where it stands.
 * @param edits - The edits. Those of one item all name places in its text as it was.
 * @param options - Who makes the edits.
 * @returns The texts changed, by binder ID, as `saveProject` takes them.
 * @throws {@link EditError} When a text cannot take one of its edits.
 * @throws Error What stopped a read of a file.
 */
export async function applyEdits(
  project: Editing,
  documents: Pick<DocumentReads, 'text'>,
  edits: ItemEdit[],
  options: EditOptions = {},
): Promise<
  Map<
    string,
    {
      /** The document, its edits made. */
      content: DocumentText;
    }
  >
> {
  return await editedTexts(project, documents, await typedByPerson(documents, edits), options);
}

/** Edits as a person types them, whose text holds no line feed, as `withoutLineFeeds` gives them. */
export async function typedByPerson(
  documents: Pick<DocumentReads, 'text'>,
  edits: readonly ItemEdit[],
): Promise<ItemEdit[]> {
  const typed: ItemEdit[] = [];
  for (const { item, edit } of edits) {
    typed.push({ item, edit: withoutLineFeeds(edit, await documents.text(item)) });
  }
  return typed;
}

/** Makes edits as `applyEdits` does, with each line feed in the text of an edit as it stands. */
export async function editedTexts(
  project: Editing,
  documents: Pick<DocumentReads, 'text'>,
  edits: ItemEdit[],
  { author }: EditOptions = {},
): ReturnType<typeof applyEdits> {
  const read = new Map<string, ReadEdits>();
  const copies = new Map<DocumentText, DocumentText>();
  // A look that comes from a text with edits of its own comes from that text's copy.
  const edited: Pick<DocumentReads, 'text'> = {
    async text(id, part) {
      const text = await documents.text(id, part);
      return copies.get(text) ?? text;
    },
  };
  for (const [item, held] of Map.groupBy(edits, (each) => each.item)) {
    const content = await documents.text(item);
    const copy = structuredClone(content);
    copies.set(content, copy);
    read.set(item, { content, copy, held });
  }
  const looks = new PlainLooks(project, edited);
  for (const [item, { copy, held }] of read) {
    const plain = await looks.of(item);
    const authoredEdits = held.map(({ edit }) => authored(edit, copy, author));
    await makeAll(project, copy, authoredEdits, plain);
    // The items after this one may take their look from the text that its edits leave.
    looks.changed(item);
  }
  const changed = new Map<string, { content: DocumentText }>();
  for (const [item, { content, copy }] of read) {
    Object.assign(content, copy);
    changed.set(item, { content });
  }
  return changed;
}
