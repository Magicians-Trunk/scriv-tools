/** What an uncompile takes in: the versions of a project that it compares, its files, and the answers. */
import type { ItemEdit } from '../edit/editable.ts';
import type { FileMove, UnsureFile } from '../git/file-likeness.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { NewFile, UnsureMove, UnsureWords } from './change-set.ts';
import type { HeadingAnswer } from './heading-rules.ts';
import type { LinkAnswer } from './page-links.ts';
import type { SectionAnswer } from './section-fixes.ts';
import type { StyleAnswer } from '../markdown/style-fits.ts';
import type { TieFix } from './apply-change-set.ts';
import type { CommentAnswer } from './lost-comments.ts';
import type { WordLinkAnswers } from './word-link-set.ts';

/** The three versions the uncompile compares, and the compiled files it reads. */
export interface UncompileInput extends WordLinkAnswers {
  /** The project as git last committed it. */
  committed: ScrivenerModel;
  /** The project as it is now. */
  project: ScrivenerModel;
  /** The path the compile writes to: a file, or a folder where the project has a TargetFile field. */
  output: string;
  /**
   * A compiled file's text as the repository holds it now, or none when it is not there. A read
   * that fails rejects, and the uncompile stops with what it gave.
   */
  read: (file: string) => Promise<string | undefined>;
  /**
   * The files that git shows as moved or renamed, by their paths as the compile names its files:
   * from `movedFiles`, given the output folder as the compile takes it.
   */
  moved?: readonly FileMove[];
  /**
   * The new files that can be files that went, where nobody said which. Such a file is no new file
   * of the change set, and the items of each file that it can be stay. None by default.
   */
  unsure?: readonly UnsureFile[];
  /**
   * Each compiled file's text as the whole compile of the project as committed wrote it, with each
   * tool that runs after Write, by its path as the compile names it. The uncompile diffs the files
   * against it. Without it, or for a file it gives none of, the base is Write's own text.
   */
  base?: (file: string) => string | undefined;
  /**
   * The pairs of paragraphs, of the `unsureMoves` that an earlier run gave, that the person says
   * are two changes. Each place of such a pair maps back, or stays out, on its own. None by default.
   */
  twoChanges?: readonly UnsureMove[];
  /**
   * The words, of the `unsureWords` that an earlier run gave, that the person takes as the file has
   * them. A change that holds other such words stays out. None by default.
   */
  takeWords?: readonly UnsureWords[];
  /**
   * Where each link goes, of the `unsureLinks` that an earlier run gave, as the person says. A
   * change that holds another such link stays out. None by default.
   */
  linkAnswers?: readonly LinkAnswer[];
  /**
   * What the person says of the `unsureHeadings` that an earlier run gave: the level of the place, or
   * the case of the title. None by default.
   */
  headingAnswers?: readonly HeadingAnswer[];
  /**
   * The fix that the person picks for the sections that went whole from a file, as the reasons of
   * an earlier run offered it. None by default: each such section waits for a fix.
   */
  sectionAnswers?: readonly SectionAnswer[];
  /** The style that the person picks for each text that several styles fit. None by default. */
  styleAnswers?: readonly StyleAnswer[];
  /**
   * The place that the person picks for each comment, of the `unsureComments` that an earlier run
   * gave. None by default: neither the comment nor the places of its words change.
   */
  commentAnswers?: readonly CommentAnswer[];
  /**
   * Gives the edits that the items of the new files take, by a trial that changes nothing, so that
   * a comment goes with its words into a new file. By default, no comment goes into one.
   */
  newTexts?: (files: readonly NewFile[]) => Promise<ItemEdit[]>;
  /**
   * Whether a link stays an address where the compile would write another one for its item, or where
   * it goes to a new file. No by default. It is for a caller that keeps each file as it is, and that
   * makes the items of the new files itself.
   */
  keepsAddresses?: boolean;
  /**
   * Whether a change names each place where the compile then writes more or fewer empty lines than the
   * file has. Yes by default. An ingest names these lines itself.
   */
  namesLines?: boolean;
  /**
   * The items of the `ties` that an earlier run gave whose fix the person doesn't pick, so neither
   * goes in. None by default: each tie waits for a fix.
   */
  leftTies?: readonly string[];
  /**
   * The fix that the person picks for each tie, by its item, so that each comment settles by it. A
   * tie with none counts as a rename. None by default.
   */
  tieAnswers?: readonly {
    /** The binder ID of the item. */
    item: string;
    /** Whether the item takes the new title, or a new document takes its place. */
    fix: TieFix;
  }[];
  /** The new files, by their paths, that the ingest can't take in. None by default. */
  leftFiles?: readonly string[];
  /**
   * The new files, by their paths, that the person says are none of the files that went. Each goes
   * in, also where it holds the text of one. None by default.
   */
  freshFiles?: readonly string[];
  /**
   * The Markdown files that a tool after Write makes in the output folder besides the compiled ones,
   * by their paths. None of them is a new file for the ingest. None by default.
   */
  made?: readonly string[];
  /**
   * The whole text of each compiled file whose changes the caller keeps out, by its path, where `read`
   * gives the file without them. A change whose words can be in one stays out. None by default.
   */
  leftTexts?: ReadonlyMap<string, string>;
  /** The full path of the script in Write's place, if there is one, which the reasons name. */
  writeScript?: string | undefined;
}
