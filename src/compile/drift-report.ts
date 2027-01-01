/**
 * The drift report: what differs between the compiled files and the compile at the last commit,
 * and where each change maps in the project. It is the uncompile's change set, in words.
 */
import type { TieFix } from './apply-change-set.ts';
import type { ChangeSet, ItemBack, UncompiledChange } from './change-set.ts';
import type { ChangeFix, FixChoice } from './fix-choice.ts';
import type { CompiledPart } from './compiled-changes.ts';
import { commentMoveLine, commentOutLine } from './comment-out.ts';
import { reasonText } from './reason-text.ts';

/** One change to a compiled file, and where it maps. */
export interface DriftChange {
  /** The compiled file, by its path now. */
  file: string;
  /** The part of the project that it belongs to. */
  part: CompiledPart['kind'];
  /** The binder ID of the item that it belongs to, where it belongs to one. */
  item?: string;
  /** The key of the row of the project's metadata that it belongs to, where it belongs to one. */
  key?: string;
  /**
   * `item`: the change maps back to its item. `metadata`: it maps back to the project's metadata,
   * on the Metadata tab. `document`: it makes a new document. `trash`: its item moves to the Trash.
   * `exclude`: its item's Include in Compile turns off. `none`: it cannot map back.
   */
  maps: 'item' | 'metadata' | 'document' | 'trash' | 'exclude' | 'none';
  /**
   * The title of the new document that it makes, from its heading. The new document takes its
   * binder ID in the save, so the report names it by its title alone, with or without a save.
   */
  title?: string;
  /** Why it cannot map back, each in words. */
  reasons?: string[];
  /** What the project holds otherwise than the file, where the change comes in, each in words. */
  otherwise?: string[];
}

/** An item, or a row of the metadata, that the project changed too, so that its words stay. */
export interface DriftConflict {
  /** The item's binder ID. None for a row of the project's metadata. */
  item?: string;
  /** The key of the row of the project's metadata. None for an item. */
  key?: string;
  /** The parts in which the project's words stay. */
  parts: ('title' | 'text' | 'synopsis' | 'notes' | 'metadata')[];
}

/** What the drift report says of a compiled file, or a file that git shows as moved. */
export interface DriftFile {
  /** The file, by its path now, or at the last commit for one that went. */
  file: string;
  /** Where it moved from, for a file that git shows as moved. */
  from?: string;
  /** The binder IDs of its items, each with the TargetFile that it takes, where it takes one. */
  items: {
    /** The binder ID of the item. */
    item: string;
    /** The TargetFile that the item takes. None where it takes none. */
    targetFile?: string;
    /** Why the item takes none, each in words. */
    reasons?: string[];
  }[];
  /** Why it cannot map back, each in words. */
  reasons?: string[];
}

/** What differs between the compiled files and the compile at the last commit, and where it maps. */
export interface DriftReport {
  /** Each change to a compiled file, in the order of the files. */
  changes: DriftChange[];
  /** Each item, and each row of the metadata, whose change the project changed too. */
  conflicts: DriftConflict[];
  /** The files that git shows as moved or renamed. */
  moved: DriftFile[];
  /** The new Markdown files, each with the TargetFile of its items. */
  newFiles: {
    /** The path of the new file. */
    file: string;
    /** The TargetFile that its items take, so that they compile to that path. */
    targetFile: string;
  }[];
  /** The files that the repository no longer holds, whose items move to the Trash. */
  gone: DriftFile[];
  /**
   * Each item that the replace fix of a tie moves to the Trash, with the title of the new document
   * that takes its place.
   */
  trashed: {
    /** The binder ID of the item. */
    item: string;
    /** The title of the new document. */
    title: string;
  }[];
  /**
   * What a person has to check of the links that the compile writes as their words, in words: each
   * link that the project keeps where a file may have lost it, or whose place is not sure.
   */
  linksLeft?: string[];
  /** Each link that goes out of the project since its file no longer has its words, in words. */
  linksOut?: string[];
  /** Each comment that goes out of the project, with its whole text and why, in words. */
  commentsOut?: string[];
  /** Each comment that goes with its words to another item, with its whole text, in words. */
  commentsMoved?: string[];
  /**
   * Each file whose wrapped lines the uncompile joined, in words. A wrap is no change, and the compile
   * writes none.
   */
  writtenOtherwise?: string[];
  /** Each setting that a picked fix changes, in words, where one does. */
  settings?: string[];
  /** The changes that wait for the person to pick a fix, with each fix by its ID, where any do. */
  choices?: DriftChoice[];
}

/** A change that waits for a fix, as the report gives it. */
export interface DriftChoice extends Omit<FixChoice, 'fixes'> {
  /** What the person can pick, each by its ID and in words. */
  fixes: Omit<ChangeFix, 'answer'>[];
}

/**
 * The drift report of a change set.
 *
 * @param set - The change set, as `uncompile` gives it.
 * @param fixes - The picked fix of each tie, by its place in the set's `ties`.
 * @param open - The choices that wait for the person.
 * @returns What differs, and where each change maps.
 */
export function driftReport(
  set: ChangeSet,
  fixes: ReadonlyMap<number, TieFix> = new Map(),
  open: readonly FixChoice[] = [],
): DriftReport {
  const shown = {
    ...set,
    documents: [...set.documents, ...set.ties.map(({ replace }) => replace.document)],
  };
  const changes = set.files.flatMap(({ file, changes: each }) =>
    madeOnce(each.map((change) => fixed(set, change, fixes))).map((change) =>
      driftChange(shown, file, change),
    ),
  );
  const moved = set.moved.map(({ from, to, items, noMapBack }) => ({
    file: to,
    from,
    items: items.map((each) =>
      'targetFile' in each
        ? { item: each.item, targetFile: each.targetFile }
        : { item: each.item, reasons: each.noMapBack.map(reasonText) },
    ),
    ...(noMapBack === undefined ? {} : { reasons: noMapBack.map(reasonText) }),
  }));
  const gone = set.gone.map(({ file, items, noMapBack }) => ({
    file,
    items: items.map((item) => ({ item })),
    ...(noMapBack === undefined ? {} : { reasons: noMapBack.map(reasonText) }),
  }));
  return {
    changes,
    conflicts: [
      ...set.items.flatMap(conflictOf),
      ...(set.metadata?.conflicts ?? []).map((key) => ({ key, parts: ['metadata' as const] })),
    ],
    moved,
    newFiles: set.newFiles.map(({ file, targetFile }) => ({ file, targetFile })),
    gone,
    trashed: [...fixes].flatMap(([tie, fix]) => {
      const { trash, document } = set.ties[tie]!.replace;
      return fix === 'replace' ? [{ item: trash, title: document.item.title! }] : [];
    }),
    ...linkLines(set, fixes),
    ...(open.length === 0 ? {} : { choices: open.map(shownChoice) }),
  };
}

/** A choice without what its fixes say to the uncompile. */
const shownChoice = ({ fixes, ...choice }: FixChoice): DriftChoice => ({
  ...choice,
  fixes: fixes.map(({ answer: _answer, ...fix }) => fix),
});

/** What the report says of the links and the comments that the files don't show, where it says something. */
function linkLines(
  { ties, wordLinks, commentsOut = [], commentMoves = [] }: ChangeSet,
  fixes: ReadonlyMap<number, TieFix>,
): Pick<DriftReport, 'linksLeft' | 'linksOut' | 'commentsOut' | 'commentsMoved'> {
  const waits = new Set(ties.flatMap(({ rename }, at) => (fixes.has(at) ? [] : [rename.item])));
  const comments = commentsOut.filter(({ item }) => !waits.has(item));
  const moved = commentMoves.filter(({ item, toItem }) => !waits.has(item) && !waits.has(toItem));
  const [left, out] = [wordLinks?.left, wordLinks?.out].map((lines = []) =>
    lines.filter(({ item }) => !waits.has(item)).map(({ line }) => line),
  );
  return {
    ...(left!.length > 0 ? { linksLeft: left! } : {}),
    ...(out!.length > 0 ? { linksOut: out! } : {}),
    ...(moved.length > 0 ? { commentsMoved: moved.map((each) => commentMoveLine(each)) } : {}),
    ...(comments.length > 0 ? { commentsOut: comments.map((each) => commentOutLine(each)) } : {}),
  };
}

/** The tie that a change waits on, where the person picked a fix for it. */
const tieOf = ({ noMapBack }: UncompiledChange, fixes: ReadonlyMap<number, TieFix>) =>
  noMapBack?.flatMap((why) =>
    why.reason === 'renamed-or-new' && why.tie !== undefined && fixes.has(why.tie) ? [why.tie] : [],
  )[0];

/**
 * A change with the picked fix of its tie made: its item's where the fix renames the item, else the
 * new document's, which follows the change set's documents at the place of its tie.
 */
export function fixed(
  set: ChangeSet,
  change: UncompiledChange,
  fixes: ReadonlyMap<number, TieFix>,
): UncompiledChange {
  const tie = tieOf(change, fixes);
  if (tie === undefined) {
    return change;
  }
  const { noMapBack: _waited, ...mapped } = change;
  return fixes.get(tie) === 'rename' ? mapped : { ...mapped, document: set.documents.length + tie };
}

/**
 * A file's changes, with one change for each new document. The blocks of one new document, such as
 * a new heading and its text, share its place in the change set's documents, so they give one
 * entry. Each other change gives its own, though two read alike.
 */
function madeOnce(changes: UncompiledChange[]): UncompiledChange[] {
  const made = new Set<number>();
  return changes.filter(({ document }) => {
    if (document === undefined) {
      return true;
    }
    const first = !made.has(document);
    made.add(document);
    return first;
  });
}

/** A change, and where it maps. */
function driftChange(set: ChangeSet, file: string, change: UncompiledChange): DriftChange {
  const { part, noMapBack, document, section, otherwise } = change;
  const said = otherwise === undefined ? {} : { otherwise };
  const item =
    part.kind === 'metadata'
      ? { key: part.key }
      : part.item === undefined
        ? {}
        : { item: part.item };
  if (noMapBack !== undefined) {
    return { file, part: part.kind, ...item, maps: 'none', reasons: noMapBack.map(reasonText) };
  }
  if (section !== undefined) {
    return { file, part: part.kind, ...item, maps: set.sections[section]!.fix };
  }
  if (document !== undefined) {
    // A new document takes the text of its heading as its title.
    const title = set.documents[document]!.item.title!;
    // The new document of a replace fix stands for no item that stays.
    const replaced = document >= set.documents.length - set.ties.length;
    return { file, part: part.kind, ...(replaced ? {} : item), maps: 'document', title, ...said };
  }
  return {
    file,
    part: part.kind,
    ...item,
    // A line of the block that the format writes goes with the rows, where none of them is left.
    maps: part.kind === 'metadata' || part.kind === 'layout' ? 'metadata' : 'item',
    ...said,
  };
}

/** The parts of an item's edit in which the project's words stay, as one conflict, if any. */
function conflictOf({ item, title, text, synopsis, notes }: ItemBack): DriftConflict[] {
  const parts = [
    title?.conflict === undefined ? [] : ['title' as const],
    text === undefined || text.conflicts.length === 0 ? [] : ['text' as const],
    synopsis?.conflict === undefined ? [] : ['synopsis' as const],
    notes === undefined || notes.conflicts.length === 0 ? [] : ['notes' as const],
  ].flat();
  return parts.length === 0 ? [] : [{ item, parts }];
}

/**
 * Whether the report has a change that the direct edit leaves out: one that cannot map back, a
 * moved file whose items take no TargetFile, a gone file whose items stay, or a link to check.
 *
 * @param report - The drift report.
 * @returns Whether the edit leaves a change out.
 */
export function leavesOut({ changes, moved, gone, linksLeft }: DriftReport): boolean {
  return (
    linksLeft !== undefined ||
    changes.some(({ maps }) => maps === 'none') ||
    [...moved, ...gone].some(
      ({ reasons, items }) => reasons !== undefined || items.some((each) => each.reasons),
    )
  );
}

/**
 * Whether the report has any change: the files differ from the compile at the last commit.
 *
 * @param report - The drift report.
 * @returns Whether anything differs.
 */
export function drifted({ changes, moved, newFiles, gone }: DriftReport): boolean {
  return [changes, moved, newFiles, gone].some((each) => each.length > 0);
}
