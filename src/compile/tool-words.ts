/**
 * A person's words in files that a tool rewrote after Write. The base of the uncompile is a file as
 * the whole compile wrote it, so the file can hold a tool's words and a person's. The stretches
 * that the person changed go on their own into Write's text, and the tool's stay out. Where the
 * person changed the tool's own words, the two can't be told apart, so the person says whether the
 * file's words count. A stretch that stays out keeps the other half of a move out too.
 */
import type { WordHunk } from '../compare/align.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { UnsureWords } from './change-set.ts';
import { blockPlace, compiledChanges } from './compiled-changes.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { toolStretches, withoutToolWords } from './copied-words.ts';
import type { ToolStretch } from './copied-words.ts';
import type { NoMapBack } from './no-map-back.ts';
import { placeSaid } from './recompile.ts';
import { compiledBlocks } from './styles-back.ts';
import type { StylesBack } from './styles-back.ts';
import { saysTheSame, withMarks, writtenMarks } from './tool-marks.ts';
import {
  clustersOf,
  isApart,
  joinedHunks,
  mayBeMoved,
  placeIn,
  sharePairs,
  soleWords,
  textHunks,
  touch,
  wordLists,
} from './word-merge.ts';
import type { Cluster } from './word-merge.ts';

/** Words that can't be told apart. */
type Words = Pick<UnsureWords, 'tool' | 'now'>;

/** A compiled file to take the tools' words out of. */
export interface ToolFile {
  /** Write's output, with its marks. */
  marked: BoundText;
  /** The file as the whole compile wrote it. */
  piped: string;
  /** The file now. */
  markdown: string;
  /** Whether the person says that the file's words count, where they changed a tool's words. */
  takes: (words: Words) => boolean;
}

/** A change left out of a file's text, with why. */
export interface LeftChange {
  /** The change, as the file has it. */
  change: CompiledChange;
  /** The words that can't be told apart, or that the other half of a move holds such words. */
  reasons: Extract<NoMapBack, { reason: 'tool-words' | 'tool-words-half' }>[];
}

/** A file's text without the words of the tools, and each change that it leaves out. */
export interface OwnText {
  /** Write's text with the changes of the person's. */
  markdown: string;
  /** The text with the changes that stay out in it too, where their places are. */
  whole: string;
  /** The changes that stay out. */
  left: LeftChange[];
}

/** A stretch of Write's text that the person changed. */
interface Edit {
  /** Where it is in Write's text. */
  at: BlockPlace;
  /** What goes there. */
  put: string;
  /** The words that the person took out, and those that they put in. */
  went: string[][];
  came: string[][];
  /** The blocks of Write's text that it changes, by their places in order. */
  blocks: number[];
  /** The words that can't be told apart, where the person didn't take them. */
  unsure?: Words;
  /** The tools' changes that the person's words stand for. */
  over: readonly WordHunk[];
}

/** A file, with its changes over the base. */
interface Merge {
  file: ToolFile;
  piped: string;
  now: string;
  own: WordHunk[];
  tool: WordHunk[];
  clusters: Cluster[];
  /** The blocks of the base, and of Write's text. */
  pipedBlocks: BlockPlace[];
  blocks: BlockPlace[];
}

/** Lines the base up with the file, and with Write's text. */
function mergeOf(file: ToolFile, styles: StylesBack): Merge {
  const written = file.marked.text;
  const marks = writtenMarks(file.piped, written, textHunks(file.piped, written), styles);
  const [piped, now] = [file.piped, file.markdown].map((text) => withMarks(text, marks, styles));
  const tool = joinedHunks(piped!, written);
  const own = joinedHunks(piped!, now!, tool);
  return {
    file,
    piped: piped!,
    now: now!,
    own,
    tool,
    clusters: clustersOf(now!, own, tool),
    pipedBlocks: compiledBlocks(piped!, styles).map(blockPlace),
    blocks: compiledBlocks(written, styles).map(blockPlace),
  };
}

const slice = (text: string, { start, end }: BlockPlace) => text.slice(start, end);

/** The blocks that a stretch of Write's text changes. */
function blocksAt(blocks: readonly BlockPlace[], at: BlockPlace, put: string): number[] {
  if (at.start === at.end && isApart(put)) {
    return [];
  }
  return blocks.flatMap((block, index) => (touch(block, at) ? [index] : []));
}

/** What a cluster with a change of the person's becomes, or none where it changes nothing. */
function editOf(
  merge: Merge,
  cluster: Cluster,
  stretches: readonly ToolStretch[],
  styles: StylesBack,
): Edit | undefined {
  const { file, piped, now, own, tool, pipedBlocks, blocks } = merge;
  const at = placeIn(cluster, tool, cluster.tool);
  const said = slice(now, placeIn(cluster, own, cluster.own));
  const written = slice(file.marked.text, at);
  const [only] = cluster.own;
  const isCut =
    said === '' &&
    only!.start === cluster.start &&
    only!.end === cluster.end &&
    cluster.tool.every(({ start, end }) => start < end || (only!.start < start && end < only!.end));
  const edit = {
    at,
    put: said,
    went: wordLists(cluster.own.map((hunk) => slice(piped, hunk))),
    came: wordLists(cluster.own.map(({ nowStart, nowEnd }) => now.slice(nowStart, nowEnd))),
    blocks: blocksAt(blocks, at, said),
    over: [],
  };
  const asked = (words: Words): Edit =>
    file.takes(words) ? { ...edit, over: cluster.tool } : { ...edit, unsure: words };
  const withWritten = () => {
    const { text, tool: may } = withoutToolWords(said, stretches);
    return may === undefined ? { ...edit, put: text } : asked({ tool: may, now: said.trim() });
  };
  if (cluster.tool.length === 0) {
    return withWritten();
  }
  if (isCut) {
    return { ...edit, over: cluster.tool };
  }
  if (said === written || saysTheSame(piped, pipedBlocks, cluster, said, styles)) {
    return undefined;
  }
  const wrote = slice(piped, cluster);
  return saysTheSame(file.marked.text, blocks, at, wrote, styles)
    ? withWritten()
    : asked({ tool: wrote.trim(), now: said.trim() });
}

/** Whether an edit must stay out where another does: in one block, or as the other half of a move. */
const goesWith = (edit: Edit, out: Edit, isSameFile: boolean, sole: ReadonlySet<string>) =>
  (isSameFile && edit.blocks.some((block) => out.blocks.includes(block))) ||
  mayBeMoved(edit.went, out.came, sole) ||
  mayBeMoved(out.went, edit.came, sole);

/** The edits of every file that stay out: those with words that can't be told apart, and halves. */
function leftOut(edits: readonly Edit[][], merges: readonly Merge[]): Set<Edit> {
  const out = new Set(edits.flat().filter(({ unsure }) => unsure !== undefined));
  if (out.size === 0) {
    return out;
  }
  const sole = new Set([
    ...soleWords(merges.map(({ file }) => file.marked.text)),
    ...soleWords(merges.map(({ piped }) => piped)),
  ]);
  // A set gives each edit that it takes while the loop runs, so the halves of a half stay out too.
  for (const each of out) {
    for (const ofFile of edits) {
      for (const edit of ofFile) {
        if (!out.has(edit) && goesWith(edit, each, ofFile.includes(each), sole)) {
          out.add(edit);
        }
      }
    }
  }
  return out;
}

/**
 * The tools' own changes that must stand with an edit over a tool's change. Where the tool moved
 * the words that the person then changed or took out, the words at their old place go too.
 */
function movedByTool({ file, piped, tool, clusters }: Merge, edits: readonly Edit[]): Edit[] {
  const wordsOf = (hunks: readonly WordHunk[]) => ({
    was: wordLists(hunks.map(({ nowStart, nowEnd }) => file.marked.text.slice(nowStart, nowEnd))),
    wrote: wordLists(hunks.map((hunk) => slice(piped, hunk))),
  });
  const over = edits.map((edit) => wordsOf(edit.over));
  const isMoved = (cluster: Cluster) => {
    const { was, wrote } = wordsOf(cluster.tool);
    return over.some((each) => sharePairs(each.wrote, was) || sharePairs(each.was, wrote));
  };
  return clusters
    .filter((cluster) => cluster.own.length === 0 && isMoved(cluster))
    .map((cluster) => ({
      at: placeIn(cluster, tool, cluster.tool),
      put: slice(piped, cluster),
      went: [],
      came: [],
      blocks: [],
      over: [],
    }));
}

/** Write's text with some edits in it. */
const applied = (written: string, edits: readonly Edit[]) =>
  edits
    .toSorted((one, other) => other.at.start + other.at.end - one.at.start - one.at.end)
    .reduce(
      (text, { at, put }) => `${text.slice(0, at.start)}${put}${text.slice(at.end)}`,
      written,
    );

/** A stretch of a text with the empty lines and spaces around it. */
function widened(text: string, { start, end }: BlockPlace): BlockPlace {
  return {
    start: text.slice(0, start).trimEnd().length,
    end: text.length - text.slice(end).trimStart().length,
  };
}

/** The changes that a file's text leaves out, each with why. */
function leftChanges(
  { file }: Merge,
  markdown: string,
  whole: string,
  out: readonly Edit[],
  styles: StylesBack,
): LeftChange[] {
  if (out.length === 0) {
    return [];
  }
  const written = file.marked.text;
  const changesTo = (text: string) => compiledChanges(file.marked, text, { first: true }, styles);
  const kept = new Set(changesTo(markdown).map((change) => placeSaid(markdown, change, styles)));
  const changes = changesTo(whole).filter((change) => !kept.has(placeSaid(whole, change, styles)));
  const places = changes.map(({ was, at }) => widened(written, was ?? { start: at!, end: at! }));
  const unsure = out.filter((edit) => edit.unsure !== undefined);
  // The change that each edit is in, or the first where the edit is in none.
  const holders = unsure.map(({ at }) =>
    Math.max(
      0,
      places.findIndex((place) => touch(widened(written, at), place)),
    ),
  );
  return changes.map((change, index) => {
    const held = unsure.filter((_, edit) => holders[edit] === index);
    return {
      change,
      reasons:
        held.length === 0
          ? [{ reason: 'tool-words-half' }]
          : held.map((edit) => ({ reason: 'tool-words', ...edit.unsure! })),
    };
  });
}

/**
 * The text of each compiled file without the words of the tools that run after Write. A stretch
 * where the person changed a tool's words stays out, unless `takes` says that the file's words
 * count. With it stay out the other changes of its block, and each change of any file that may be
 * the other half of a move.
 *
 * @param files - The files that are there now.
 * @param styles - The format's styles that run back.
 * @returns For each file, its text and the changes that it leaves out.
 */
export function ownTexts(files: readonly ToolFile[], styles: StylesBack): OwnText[] {
  if (files.every(({ marked, piped }) => piped === marked.text)) {
    return files.map(({ markdown }) => ({ markdown, whole: markdown, left: [] }));
  }
  const merges = files.map((file) => mergeOf(file, styles));
  const stretches = merges.flatMap(({ file, piped, own, tool, pipedBlocks }) =>
    toolStretches({ piped, written: file.marked.text, own, tool }, pipedBlocks),
  );
  const edits = merges.map((merge) =>
    merge.clusters
      .filter(({ own }) => own.length > 0)
      .flatMap((cluster) => editOf(merge, cluster, stretches, styles) ?? []),
  );
  const out = leftOut(edits, merges);
  return merges.map((merge, index) => {
    const written = merge.file.marked.text;
    const [stay, go] = [true, false].map((isOut) =>
      edits[index]!.filter((edit) => out.has(edit) === isOut),
    );
    const textWith = (some: readonly Edit[]) =>
      applied(written, [...some, ...movedByTool(merge, some)]);
    const markdown = textWith(go!);
    const whole = applied(written, edits[index]!);
    return { markdown, whole, left: leftChanges(merge, markdown, whole, stay!, styles) };
  });
}
