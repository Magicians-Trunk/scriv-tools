/**
 * The uncompile's change set: each change to the compiled files with where it maps, the edit it
 * gives its item, the new documents, and what each file that moved, came or went does to the
 * project's items.
 */
import * as path from 'pathe';
import type { MarkedFile } from './compile-files.ts';
import type { MergedDocument } from '../compare/document-merge.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { AskedNow } from './asked-now.ts';
import type { CommentMove, CommentOut, PlacedComment, UnsureComment } from './comment-changes.ts';
import type { CompiledChange } from './compiled-changes.ts';
import type { MetadataValue } from './compile-xml.ts';
import type { ClassifiedFile, FolderClassification } from '../markdown/classify-folder.ts';
import type { FileLink } from '../markdown/block-links.ts';
import type { DocumentText } from '../document/document.ts';
import type { KeptLink } from '../markdown/kept-links.ts';
import type { UnsureHeading } from './heading-rules.ts';
import type { NewDocument } from './new-documents.ts';
import type { NewItemIds } from './new-item-ids.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { PickedSection, TrashMove } from './section-fixes.ts';
import type { UnsureLink } from './page-links.ts';
import type { ReplaceFix } from './replaced-item.ts';

/** An item of a moved file, with the TargetFile that gives it the file's new path. */
export type MovedItem =
  | {
      /** The item's binder ID. */
      item: string;
      /** Its TargetFile, in the form of its value now: the file, or the folder its title names. */
      targetFile: string;
    }
  | {
      /** The item's binder ID. */
      item: string;
      /** Why no TargetFile gives it the new path. */
      noMapBack: NoMapBack[];
    };

/** A compiled file that git shows as moved or renamed. */
export interface MovedFile {
  /** Its path at the last commit, as the compile writes it. */
  from: string;
  /** Its path now. */
  to: string;
  /**
   * Each item that the project now compiles to the file, by its TargetFile now. None in a compile
   * to one file, whose move is a change to its output path that cannot map back.
   */
  items: MovedItem[];
  /** Why the move cannot map back, in a compile to one file. */
  noMapBack?: NoMapBack[];
}

/** A Markdown file new in the output folder of a compile to many files, for the ingest. */
export interface NewFile {
  /** Its path. */
  file: string;
  /** The TargetFile of each item it comes in as: its path from the output folder. */
  targetFile: string;
  /** Its section type and the style of each construct in it, as the ingest's rules give them. */
  classified: ClassifiedFile;
  /** The binder ID that the item of each of its sections takes, in order, then that of its front matter. */
  items: string[];
  /** Its links that go to items of the project, or to those that the edit makes, where it has any. */
  links?: FileLink[];
  /**
   * Its links whose item can't be told, where it has any. The file stays out of the project until
   * the person says where each goes.
   */
  unsureLinks?: UnsureLink[];
  /** The comments whose words went into it, each with its place in the lines that its items take. */
  comments?: PlacedComment[];
  /** Why it stays out for another reason, where it does. */
  noMapBack?: NoMapBack[];
}

/**
 * A compiled file that the repository no longer holds. Its items move to the project's Trash. The
 * uncompile never deletes an item. Where it may have moved too far from its text to pair with its
 * new path, or it is the one file of a compile to one file, it cannot map back and its items stay
 * as they are.
 */
export interface GoneFile {
  /** Its path, as the compile at the last commit writes it. */
  file: string;
  /**
   * The binder IDs of the items that the project now compiles to the file, by their TargetFile,
   * which move to the Trash.
   */
  items: string[];
  /**
   * Where the items move to the Trash: their subdocuments that the project compiles to another
   * file, or to none, which move out, in order, so that they don't go to the Trash with them. Each
   * takes the place of the outermost item above it that moves to the Trash, from this file or
   * another that went.
   */
  moves?: TrashMove[];
  /** Why it cannot map back, where its items stay. None where they move to the Trash. */
  noMapBack?: NoMapBack[];
}

/** A change to a compiled file, and why it cannot map back when it cannot. */
export interface UncompiledChange extends CompiledChange {
  /** Why it cannot map back to the project. None when it maps back to its item. */
  noMapBack?: NoMapBack[];
  /** The place in the change set's `documents` of the new document that the change makes. */
  document?: number;
  /** The place in the change set's `sections` of the section that the change goes with. */
  section?: number;
  /** What the project holds otherwise than the file, where the change comes in, each in words. */
  otherwise?: string[];
}

/** A compiled file that differs from the compile at the last commit, and its changes. */
export interface CompiledFileChanges {
  /** The file's path now: where it moved to, for a file that moved. */
  file: string;
  /** Each change, in reading order. */
  changes: UncompiledChange[];
}

/** An item's title as the changes give it, merged with the project's. */
export interface TitleBack {
  /** The title. On a conflict, the project's, which stays. None for an untitled item. */
  title: string | undefined;
  /** The title the changes gave, when the project changed the title too, to another. */
  conflict?: string;
}

/** The edit that the changes to a compiled file give one item. */
export interface ItemBack {
  /** The item's binder ID. */
  item: string;
  /** The compiled file that the changes are in, by its path now. */
  file: string;
  /** Its title, when a change touched it. */
  title?: TitleBack;
  /**
   * Its text, when a change touched it: the changes merged with the project's text, which keeps
   * each conflict as the project has it.
   */
  text?: MergedDocument;
  /**
   * Its text as git committed it, with the changes and before the merge, where its links have
   * numbers. Only the uncompile reads it.
   */
  theirs?: DocumentText;
  /** Its synopsis, when a change touched it. */
  synopsis?: SynopsisBack;
  /**
   * Its notes, when a change touched them: the changes merged with the project's notes, which keep
   * each conflict as the project has it.
   */
  notes?: MergedDocument;
}

/** An item's synopsis as the changes give it, merged with the project's. */
export interface SynopsisBack {
  /** The synopsis. On a conflict, the project's, which stays. */
  synopsis: string;
  /** The synopsis the changes gave, when the project changed the synopsis too, to another. */
  conflict?: string;
}

/**
 * The two fixes of an item whose heading changed in place, with its text changed too. Each
 * compiles to the file, and the person picks one.
 */
export interface RenameTie {
  /** The item renamed, with the text that the changes give, merged with the project's. */
  rename: ItemBack;
  /** The item moved to the Trash, and a new document in its place. */
  replace: ReplaceFix;
}

/**
 * A paragraph that went from one place of a compiled file, and one that came at another, which
 * share most of their words, or a word that stands nowhere else, but differ. It may be one paragraph that moved and changed, or two
 * changes. Only one of the two places can change, so the person says which it is.
 */
export interface UnsureMove {
  /** The compiled file, by its path now. */
  file: string;
  /** The words of the paragraph that went. */
  was: string;
  /** The words of the paragraph that came. */
  now: string;
}

/**
 * Words of a compiled file that a person changed where a tool that runs after Write had changed them
 * too. The file does not show which words are the tool's, so the person says whether the file's
 * words count.
 */
export interface UnsureWords {
  /** The compiled file, by its path now. */
  file: string;
  /** The words as the tool wrote them. */
  tool: string;
  /** The words as the file has them now. */
  now: string;
  /** The full path of the script in Write's place, which may be the tool, if there is one. */
  script?: string;
}

/** The rows of the project's metadata as the changes give them, merged with the project's. */
export interface MetadataBack {
  /** Every row of the Metadata tab, with the changes made. */
  rows: MetadataValue[];
  /** The key of each row that the project changed too, to another, which stays as it is. */
  conflicts: string[];
}

/** What the change set says of a link that the compile writes as its words. */
export interface WordLinkLine {
  /** The binder ID of the item that held the link at the last commit. */
  item: string;
  /** What it says, in words, with the link's file. */
  line: string;
}

/**
 * What the change set does with the links that the compile writes as their words. A link's number
 * is the same in each run of the uncompile on one commit.
 */
export interface WordLinks {
  /**
   * The links that a file has as plain words beside a link of its own, by their numbers. The project
   * keeps each. To take one out, run `uncompile` again with its number in `linksTakenOut`.
   */
  kept: ReadonlyMap<number, KeptLink>;
  /**
   * The links whose words can be at more than one place, by their numbers. Each goes out of the
   * project. To say which place it goes to, run `uncompile` again with it in `linkPlaces`.
   */
  unsure: ReadonlyMap<
    number,
    {
      /** The link, as the project holds it. */
      link: KeptLink;
      /** The words of each place that it can go to. */
      places: string[];
    }
  >;
  /** The binder ID of the item that held each link at the last commit, by the link's number. */
  items: ReadonlyMap<number, string>;
  /** What a person has to check. */
  left: WordLinkLine[];
  /** Each link that goes out of the project, since its file no longer has its words. */
  out: WordLinkLine[];
}

/** What the uncompile brings back from a project's compiled files. */
export interface ChangeSet {
  /**
   * The compiled files that the changes are to, which the places before each change are in. They are the
   * compile of the last commit, with the changes in it that the project and the files both have already.
   */
  was: readonly MarkedFile[];
  /** Each compiled file that differs from the compile at the last commit. */
  files: CompiledFileChanges[];
  /** The edit to each item that the changes map back to, in the order of the files. */
  items: ItemBack[];
  /** The project's metadata, when a change to the metadata block maps back to it. */
  metadata?: MetadataBack;
  /** Each new document that a new heading makes, in the order of the files. */
  documents: NewDocument[];
  /** The fixes of each item whose heading changed in place with its text, in the order of the files. */
  ties: RenameTie[];
  /** The sections that went, each with the fix that the person picked, in the order of the files. */
  sections: PickedSection[];
  /**
   * The pairs of paragraphs that may be one move, in the order of the files. Neither place of a
   * pair changes. For two changes, run `uncompile` again with the pair in its `twoChanges`.
   */
  unsureMoves: UnsureMove[];
  /**
   * The words that a tool and the person both changed, in the order of the files. The change that
   * holds them stays out. To take the file's words, run `uncompile` again with them in its
   * `takeWords`.
   */
  unsureWords: UnsureWords[];
  /**
   * The links whose item can't be told, in the order of the files, each once. The change that holds
   * one stays out. To say where one goes, run `uncompile` again with it in its `linkAnswers`.
   */
  unsureLinks: UnsureLink[];
  /**
   * The new headings whose place in the binder, or the case of whose title, can't be told, in the
   * order of the files. Each stays out. An answer to one can change the places of those after it. So
   * answer the first, and run `uncompile` again with it in its `headingAnswers`.
   */
  unsureHeadings: UnsureHeading[];
  /**
   * The links that the compile writes as their words, where a person has to know of one and the
   * project has Convert links off.
   */
  wordLinks?: WordLinks;
  /** Each comment that goes out of the project, since no file has its words, with its whole text. */
  commentsOut?: CommentOut[];
  /** Each comment that goes to another item. Where that is in another file, both files go in, or neither. */
  commentMoves?: CommentMove[];
  /**
   * The comments whose words can be at more than one place. To say where one goes, run `uncompile`
   * again with it in its `commentAnswers`.
   */
  unsureComments: UnsureComment[];
  /** What the project and the files have now of what the choices are about, which their IDs hold. */
  now: AskedNow;
  /** The compiled files that git shows as moved or renamed. */
  moved: MovedFile[];
  /** The Markdown files that are new in the output folder, which come in through the ingest. */
  newFiles: NewFile[];
  /** The files that the compile at the last commit writes, but the repository does not hold. */
  gone: GoneFile[];
}

/** The items whose sections a compiled file holds, in order, each once. */
export function heldItems(marked: BoundText): string[] {
  return [...new Set(marked.marks.filter(ofKind('section')).map(({ item }) => item))];
}

/**
 * The new Markdown files of the output folder of a compile to many files. Each has its path from the
 * output folder as its TargetFile.
 *
 * @param texts - The text of each file, in the order of the files.
 */
export const newFilesOf = (
  output: string,
  { files }: Pick<FolderClassification, 'files'>,
  texts: readonly string[],
  newIds: NewItemIds,
): NewFile[] =>
  files.map((classified, at) => ({
    file: path.join(output, classified.file),
    targetFile: classified.file,
    classified,
    items: sectionIds(classified, texts[at]!, newIds),
  }));

/** The binder IDs of the items of a new file: each section's, in order, then its front matter's. */
function sectionIds(
  { file, sections, frontMatter }: ClassifiedFile,
  text: string,
  newIds: NewItemIds,
): string[] {
  const parts = [...sections, ...(frontMatter === undefined ? [] : [frontMatter])];
  const own = parts.map(({ place }) => text.slice(place.start, place.end));
  return own.map((part, at) => newIds(file, part, own.slice(0, at)));
}

/** A change set with nothing in it. */
export const emptySet = (): ChangeSet => ({
  was: [],
  files: [],
  items: [],
  documents: [],
  ties: [],
  sections: [],
  unsureMoves: [],
  unsureWords: [],
  unsureLinks: [],
  unsureHeadings: [],
  unsureComments: [],
  moved: [],
  newFiles: [],
  gone: [],
  now: { items: new Map(), texts: new Map(), compiled: new Map() },
});
