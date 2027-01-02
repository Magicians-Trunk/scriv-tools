/**
 * The reference labels of the headings in a changed file, as the compile at the last commit wrote
 * them. In MultiMarkdown, the compile labels each heading that repeats the name of an earlier one,
 * and numbers the labels in order. So a heading with another name changes the labels after it, and a
 * label says nothing of the project. Each heading that is still there takes the label that it had,
 * and each link to it the name that it had.
 */
import { bestPairs } from '../compare/align.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { namedDefinition } from '../markdown/link-references.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { Range } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { MarkedFile } from './compile-files.ts';
import { nodesIn, noteNames, placeOf } from './footnote-labels.ts';
import type { NoteNames } from './footnote-labels.ts';
import { labelIn } from './heading-label-text.ts';
import { edited } from './text-steps-back.ts';
import type { TextEdit } from './text-steps-back.ts';

/** A heading of a text. */
interface LabelledHeading {
  depth: number;
  /** Its first line, without its label. */
  line: string;
  /** Its label, such as ` [ref1]`. Empty for none. */
  label: string;
  /** Where the label is, or the end of the line where there is none. */
  at: Range;
  /** The block after it. */
  beneath: string;
}

/** The headings of a text. `labelOn` finds the label on a heading's line. */
function headingsOf(text: string, labelOn: (line: Range) => Range | undefined): LabelledHeading[] {
  const blocks = markdownTree(text).children;
  return blocks.flatMap((block, index) => {
    if (block.type !== 'heading') {
      return [];
    }
    const start = block.position!.start.offset!;
    const lineEnd = text.indexOf('\n', start);
    const end = lineEnd === -1 ? text.length : lineEnd;
    const at = labelOn({ start, end }) ?? { start: end, end };
    const next = blocks[index + 1]?.position;
    return [
      {
        depth: block.depth,
        line: text.slice(start, at.start) + text.slice(at.end, end),
        label: text.slice(at.start, at.end),
        at,
        beneath: next ? text.slice(next.start.offset, next.end.offset) : '',
      },
    ];
  });
}

/** The headings of a compile, whose labels have marks. */
function compiledHeadings({ text, marks }: BoundText): LabelledHeading[] {
  const labels = marks.filter(ofKind('heading-label'));
  return headingsOf(text, ({ start, end }) =>
    labels.find((label) => start <= label.start && label.end <= end),
  );
}

/** How much each thing that two headings share says that they are one. */
const SAME_LINE = 4;
const SAME_BENEATH = 2;
const SAME_LABEL = 1;
/** Two headings of one level at one place can be one with another name. */
const SAME_DEPTH = 0.1;

/** How sure it is that two headings are one. None for two that share nothing. */
function sameness(was: LabelledHeading, now: LabelledHeading): number | undefined {
  const score =
    (was.line === now.line ? SAME_LINE : 0) +
    (was.beneath === now.beneath ? SAME_BENEATH : 0) +
    (was.label === now.label ? SAME_LABEL : 0) +
    (was.depth === now.depth ? SAME_DEPTH : 0);
  return score > SAME_LABEL ? score : undefined;
}

/** Each heading of the last compile with the one that it is now. */
const pairsOf = (
  was: readonly LabelledHeading[],
  now: readonly LabelledHeading[],
): [LabelledHeading, LabelledHeading][] =>
  bestPairs(was.length, now.length, (i, j) => sameness(was[i]!, now[j]!)).map(([i, j]) => [
    was[i]!,
    now[j]!,
  ]);

/** The edits that give each heading the label that it had, and a new heading none. */
function labelEdits(
  now: readonly LabelledHeading[],
  pairs: readonly [LabelledHeading, LabelledHeading][],
): TextEdit[] {
  const had = new Map(pairs.map(([was, heading]) => [heading, was.label]));
  return now
    .map((heading) => ({ ...heading.at, was: heading.label, text: had.get(heading) ?? '' }))
    .filter(({ was, text }) => was !== text)
    .map(({ start, end, text }) => ({ start, end, text }));
}

/** The end of a link that goes to a heading by its name or its label: `][Same]`. */
const REFERENCE = /^\]\[[^\]]*\]$/;

/** What ends each link to a heading of a compile, by the item that the link goes to. */
const linkEnds = ({ text, marks }: BoundText): (Range & { link: string; text: string })[] =>
  marks
    .filter(ofKind('link'))
    .map(({ start, end, link }) => ({ start, end, link, text: text.slice(start, end) }))
    .filter((edge) => REFERENCE.test(edge.text));

/** The edits that give each link of a checked compile the name that its heading had. */
function linkEdits(was: BoundText, now: BoundText): TextEdit[] {
  const had = new Map(linkEnds(was).map(({ link, text }) => [link, text]));
  return linkEnds(now)
    .filter(({ link, text }) => had.has(link) && had.get(link) !== text)
    .map(({ start, end, link }) => ({ start, end, text: had.get(link)! }));
}

/** The words of a heading with hashes. */
const wordsOf = (line: string): string =>
  line.replace(/^#+[ \t]*/, '').replace(/[ \t]+#*[ \t]*$/, '');

/** The name that links go by to a heading: its label, or its words. */
const nameOf = ({ label, line }: LabelledHeading): string =>
  label === '' ? wordsOf(line) : label.slice(' ['.length, -']'.length);

/** What starts the address that a renamed heading has while a text is read, before its number. */
const HEADING_ADDRESS = 'renamed-heading:';

/**
 * The links in a text to some headings by their names, each with the index of its heading. Markdown
 * reads a name as a link only where the text defines it, so the text is read with a definition of
 * each one. A name that the text defines itself is no heading's.
 */
function headingLinks(text: string, names: readonly string[]): (Range & { heading: number })[] {
  const defined = names.map((name, index) => `[${name}]: <${HEADING_ADDRESS}${index}>`);
  const nodes = nodesIn(markdownTree([text, ...defined].join('\n\n')));
  const own = new Set(
    nodes
      .filter((node) => node.type === 'definition')
      .filter(({ url }) => !url.startsWith(HEADING_ADDRESS))
      .map(({ identifier }) => identifier),
  );
  return nodes.flatMap((node) => {
    const words = node.type === 'link' ? node.children.at(-1) : undefined;
    if (node.type !== 'link' || words === undefined || !node.url.startsWith(HEADING_ADDRESS)) {
      return [];
    }
    const [{ end: start }, { end }] = [placeOf(words), placeOf(node)];
    const isByName = REFERENCE.test(text.slice(start, end)) && !own.has(namedDefinition(node)!);
    const heading = Number(node.url.slice(HEADING_ADDRESS.length));
    return isByName ? [{ start, end, heading }] : [];
  });
}

/**
 * A file with each link to a renamed heading by its new name changed to the name that it had. A name
 * that the last compile has already, as a heading's or in the text of an item, is no new one.
 */
function withOldNames(
  text: string,
  compiled: string,
  was: readonly LabelledHeading[],
  pairs: readonly [LabelledHeading, LabelledHeading][],
): string {
  const known = new Set(was.map(nameOf));
  const renamed = pairs
    .map(([old, now]) => ({ now: wordsOf(now.line), old: nameOf(old) }))
    .filter(({ now, old }) => now !== old && now !== '' && !known.has(now));
  const names = renamed.map(({ now }) => now);
  const typed = new Set(headingLinks(compiled, names).map(({ heading }) => heading));
  return edited(
    text,
    headingLinks(text, names)
      .filter(({ heading }) => !typed.has(heading))
      .map(({ start, end, heading }) => ({ start, end, text: `][${renamed[heading]!.old}]` })),
  );
}

/**
 * What names the footnotes, the labels and the links to headings of a file, and of each compile that
 * is checked against it, as the compile at the last commit named them.
 *
 * @param file - The file as the compile at the last commit wrote it, with its marks.
 * @param markdown - The file now.
 * @returns What `noteNames` gives, for texts whose headings have their old labels.
 */
export function fileNames(file: MarkedFile, markdown: string): NoteNames {
  const { marked: compiled } = file;
  const marked = compiled.marks.filter(ofKind('heading-label'));
  const labels = new Set(marked.map(({ start, end }) => compiled.text.slice(start, end)));
  const isLinked = linkEnds(compiled).length > 0;
  const was = labels.size > 0 || isLinked ? compiledHeadings(compiled) : [];
  /** Finds the label of a heading in the file: one that the last compile wrote. */
  const oldLabel =
    (text: string) =>
    ({ start: from, end: to }: Range): Range | undefined => {
      const found = labelIn(text.slice(from, to));
      const at = found && { start: from + found.start, end: from + found.end };
      return at && labels.has(text.slice(at.start, at.end)) ? at : undefined;
    };
  const named = (text: string) => {
    if (was.length === 0) {
      return text;
    }
    const now = headingsOf(text, oldLabel(text));
    const pairs = pairsOf(was, now);
    const labelled = edited(text, labelEdits(now, pairs));
    return isLinked ? withOldNames(labelled, compiled.text, was, pairs) : labelled;
  };
  const again = (now: BoundText) => {
    const linked = now.edit(linkEdits(compiled, now));
    if (labels.size === 0 && !linked.marks.some(ofKind('heading-label'))) {
      return linked;
    }
    const headings = compiledHeadings(linked);
    return linked.edit(labelEdits(headings, pairsOf(was, headings)));
  };
  const notes = noteNames(file, named(markdown));
  return {
    ...notes,
    named: (text) => notes.named(named(text)),
    again: (text) => notes.again(again(text)),
  };
}
