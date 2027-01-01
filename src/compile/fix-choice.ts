/** A choice that a change leaves to the person, with its fixes. An ID stands for one fix of one change in one file. */
import * as path from 'pathe';
import type { FileMove } from '../git/file-likeness.ts';
import type { NO_PLACE } from '../markdown/followed-links.ts';
import type { StyleAnswer } from '../markdown/style-fits.ts';
import type { TieFix } from './apply-change-set.ts';
import type { ChangeSet, UncompiledChange, UnsureMove, UnsureWords } from './change-set.ts';
import type { CommentAnswer } from './lost-comments.ts';
import type { HeadingAnswer } from './heading-rules.ts';
import { sealOf } from './item-compile.ts';
import type { LinkAnswer } from './page-links.ts';
import type { SectionAnswer, SectionFix } from './section-fixes.ts';
import type { FixedSetting } from './fixed-setting.ts';

/** What one picked fix says of the files, for the next run of the uncompile. */
export type FixAnswer =
  | {
      /** A paragraph that went and one that came are two changes, and not one move. */
      says: 'two-changes';
      /** The two paragraphs. */
      move: UnsureMove;
    }
  | {
      /** The words of the file count, where a tool after Write had changed them too. */
      says: 'file-words';
      /** The words, as the tool wrote them and as the file has them. */
      words: UnsureWords;
    }
  | {
      /** Which item a link goes to, or that it stays as written. */
      says: 'link';
      /** The link, with its item. */
      link: LinkAnswer;
    }
  | {
      /** Where the document of a new heading goes, or the case of its title. */
      says: 'heading';
      /** The heading, with its place or its case. */
      heading: HeadingAnswer;
    }
  | {
      /** What becomes of an item whose whole text went from a file. */
      says: 'section';
      /** The item, with the fix for it. */
      section: SectionAnswer;
    }
  | {
      /** Which style a text takes, where several fit it. */
      says: 'style';
      /** The text, with its style. */
      style: StyleAnswer;
    }
  | {
      /** A link that the project keeps goes out of it. */
      says: 'link-out';
      /** The link's number, as `WordLinks.kept` gives it. */
      number: number;
    }
  | {
      /** Which words a link goes on, where its own words moved. */
      says: 'link-place';
      /** The link's number, as `WordLinks.unsure` gives it. */
      number: number;
      /** Which of the link's places it is, from 0, or `NO_PLACE` where the link goes out. */
      place: number | typeof NO_PLACE;
    }
  | {
      /** Which words a comment goes on, where its own words moved. */
      says: 'comment-place';
      /** The comment, with its place. */
      comment: CommentAnswer;
    }
  | {
      /** Whether an item takes a new title, or a new document takes the item's place. */
      says: 'tie';
      /** The binder ID of the item. */
      item: string;
      /** Which of the two it is. */
      fix: TieFix;
    }
  | {
      /** A new file is one that went, under a new path. */
      says: 'moved';
      /** The old path of the file and its new one. */
      move: FileMove;
    }
  | {
      /** A new file is none of those that went. */
      says: 'new-file';
      /** The path of the new file. */
      file: string;
    }
  | {
      /** A setting of the project or of its format changes, so that a change can come in. */
      says: 'setting';
      /** The setting, with its new value. */
      change: FixedSetting;
    };

/** What a fix does. */
export type FixKind =
  | 'two-changes'
  | 'file-words'
  | 'link-item'
  | 'link-as-written'
  | 'link-out'
  | 'link-place'
  | 'comment-place'
  | 'comment-out'
  | 'heading-place'
  | 'title-case'
  | 'style'
  | 'rename'
  | 'replace'
  | 'moved'
  | 'new-file'
  | 'setting'
  | SectionFix['fix'];

/** One fix of a choice. */
export interface ChangeFix {
  /** Names the fix of this change in this file, for an answer. */
  id: string;
  /** What sort of fix it is, so that a caller can tell fixes apart with no read of the words. */
  kind: FixKind;
  /** What it does, in words. */
  words: string;
  /** What it says to the next run. */
  answer: FixAnswer;
}

/** A change that waits for the person, with the fixes to pick one of. */
export interface FixChoice {
  /** Names the choice. It stays the same while the change and the items it is about do. */
  id: string;
  /** The compiled file, by its path now. */
  file: string;
  /** The compiled files whose changes a fix brings in, where that can be more than one. */
  files?: readonly string[];
  /** What the person decides, in words, as a question. */
  question: string;
  /** What the person can pick. One fix at most settles the choice. */
  fixes: ChangeFix[];
  /** What no answer does, in words. */
  leave: string;
}

/** A change that an uncompile found, with the file that it is in. */
export interface ChangeInFile {
  /** The compiled file, by its path now. */
  file: string;
  /** The change, and where it maps in the project. */
  change: UncompiledChange;
}

/** A choice as an uncompile came to it. */
export interface OfferedChoice {
  /** The choice, with its fixes. */
  choice: FixChoice;
  /** The change set that it is of. None for a new file that can be one that went. */
  set?: ChangeSet;
  /** For a setting, the changes that it brings in. */
  brings?: readonly ChangeInFile[];
}

/** A fix before it has its ID. `of` is what it does, by what the project and the file say of it. */
export type NewFix = Omit<ChangeFix, 'id'> & { of?: unknown };

/** How many characters of a seal name a choice or a fix. */
const ID_LENGTH = 10;

/** The ID of what `data` holds. */
const idOf = (data: unknown) => sealOf(data).slice(0, ID_LENGTH);

/** A file as its ID names it: by its path from the output, so that it holds in each clone. */
export const fileIn = (output: string, file: string) => path.relative(path.dirname(output), file);

/** What a file's choice leaves out, where no answer changes the project. */
export const LEAVE_OUT = 'Leave the change out.';

/** What an ID holds beside its choice and fix: what the project and the file have now. */
export interface ActsOn {
  /** The seal of each item that the fixes act on, where the project holds it. */
  items: readonly string[];
  /** The file's side of the change. */
  text?: unknown;
}

/** A choice whose IDs hold what its fixes act on too. */
export function sealedChoice(choice: FixChoice, acts: ActsOn): FixChoice {
  const sealed = (id: string) => idOf([id, acts]);
  return {
    ...choice,
    id: sealed(choice.id),
    fixes: choice.fixes.map((fix) => ({ ...fix, id: sealed(fix.id) })),
  };
}

/** A choice, with the IDs of its fixes. `change` is what it is about, beside its file. */
export function choiceOf(
  output: string,
  { file, files, question, leave }: Omit<FixChoice, 'id' | 'fixes'>,
  change: unknown,
  fixes: readonly NewFix[],
): FixChoice {
  const id = idOf([fileIn(output, file), change]);
  return {
    id,
    file,
    ...(files === undefined ? {} : { files }),
    question,
    leave,
    fixes: fixes.map(({ of, ...fix }) => ({ id: idOf([id, fix.kind, of]), ...fix })),
  };
}
