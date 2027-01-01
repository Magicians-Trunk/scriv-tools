/**
 * The anchors GitHub gives a Markdown file's headings, which document links name in a format that
 * writes Pandoc's syntax: `[text](#anchor)`, and `[text](file.md#anchor)` to another file. With
 * MultiMarkdown's, links name a heading by its text or a reference label (`compile-links.ts`).
 */
import type { Heading, Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { RunReads } from '../markdown/run-reads.ts';
import { SECTIONED_FROM, sectionedTree } from '../markdown/sectioned-tree.ts';
import { firstPast } from '../rtf/mark-index.ts';

/** What GitHub drops from a heading's text for its anchor: all but letters, numbers, `_`, `-` and spaces. */
const DROPPED = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;

/**
 * GitHub's anchors, given in the order of a file's headings: a heading's text in lower case,
 * without what `DROPPED` names, and with each space a `-`. A repeat of an earlier anchor ends in
 * `-1`, `-2` and so on, counted through the file.
 */
export function anchorWriter(): (text: string) => string {
  const repeats = new Map<string, number>();
  return (text) => {
    const anchor = text.toLowerCase().replaceAll(DROPPED, '').replaceAll(' ', '-');
    let written = anchor;
    while (repeats.has(written)) {
      const count = repeats.get(anchor)! + 1;
      repeats.set(anchor, count);
      written = `${anchor}-${count}`;
    }
    repeats.set(written, 0);
    return written;
  };
}

/** A node's text as a reader sees it: its text and code, without the Markdown around them. */
function textOf(node: Nodes): string {
  if (node.type === 'text' || node.type === 'inlineCode') {
    return node.value;
  }
  return 'children' in node ? node.children.map(textOf).join('') : '';
}

/** A line of YAML that starts an entry of a mapping: a key, then a colon at the line's end or before a space. */
const YAML_KEY = /^[^\s#:][^:]*:(?: |$)/;

/** A line of YAML that carries on the entry above it: an indented one. */
const YAML_MORE = /^\s/;

/**
 * Whether lines read as the YAML of a metadata block: a mapping, whose first line starts an entry
 * and whose others start one or carry on the one above.
 *
 * @param lines - The lines between the two `---` lines.
 * @returns Whether they read as a mapping.
 */
export function isMetadataYaml([first, ...rest]: readonly string[]): boolean {
  return (
    first !== undefined &&
    YAML_KEY.test(first) &&
    rest.every((line) => YAML_KEY.test(line) || YAML_MORE.test(line))
  );
}

/**
 * Whether `node` closes a metadata block: YAML that is a mapping, between two lines of `---`,
 * which Pandoc reads as metadata anywhere in a file (Pandoc's manual, Extension:
 * yaml_metadata_block). Markdown reads the first `---` as a thematic break. It reads the YAML over
 * the second as a heading underlined with `-`, on the line right after the break. The YAML is
 * text by its own definition, so its lines are read as text.
 */
export function closesMetadata(node: Nodes, before: Nodes | undefined, text: string): boolean {
  if (node.type !== 'heading' || before?.type !== 'thematicBreak' || node.depth !== 2) {
    return false;
  }
  const { start, end } = node.position!;
  // A heading with hashes is on one line. An underlined one ends on the line of its underline.
  const underlined = end.line > start.line;
  if (!underlined || before.position!.end.line + 1 !== start.line) {
    return false;
  }
  return isMetadataYaml(text.slice(start.offset, end.offset).split('\n').slice(0, -1));
}

/**
 * Each heading in a tree of `text`, in the order of the text. With `metadata`, the end of a
 * metadata block is no heading.
 */
function headingsIn(node: Nodes, text: string, metadata: boolean): Heading[] {
  if (node.type === 'heading') {
    return [node];
  }
  if (!('children' in node)) {
    return [];
  }
  const children: Nodes[] = node.children;
  return children.flatMap((child, at) =>
    metadata && closesMetadata(child, children[at - 1], text)
      ? []
      : headingsIn(child, text, metadata),
  );
}

/** Markdown alone, with none of what the compile adds to it. */
const AS_GITHUB = { name: 'commonmark', read: (text: string) => fromMarkdown(text) };

/** A heading as Markdown reads it from a file's text. */
export interface MarkdownHeading {
  /** Where in the text it starts. */
  start: number;
  /** Where in the text it ends. */
  end: number;
  /** Its level: the number of its hashes. */
  depth: number;
  /** Its text as a reader sees it. */
  text: string;
  /** The anchor GitHub gives it. */
  anchor: string;
  /** Its text as the Markdown has it, without its hashes. */
  written: string;
  /** Where in the text `written` ends. */
  writtenEnd: number;
}

/** Where a heading is in the text. */
type HeadingPlace = Pick<MarkdownHeading, 'start' | 'end'>;

/**
 * Each heading Markdown reads in the text, in order: the sections' and those typed in their
 * text, as GitHub reads one file. With `metadata`, as in a format that writes Pandoc's syntax, a
 * metadata block anywhere in the text is no heading.
 */
export function markdownHeadings(text: string, metadata: boolean): readonly MarkdownHeading[] {
  // A long text has its sections kept, and a short one its headings.
  if (text.length >= SECTIONED_FROM) {
    return readHeadings(text, metadata);
  }
  return known.of(`${metadata}\n${text}`, () => readHeadings(text, metadata));
}

/** What each definition of a link in Markdown holds: the end of its label, and a colon. */
const DEFINES = ']:';

/** The label of each definition of a link that Markdown reads in the text, as it has it. */
export function definedLabels(text: string): string[] {
  // Most texts define none, so only one that can is read.
  return text.includes(DEFINES) ? definitionsIn(sectionedTree(text, AS_GITHUB)) : [];
}

/** The label of each definition in a tree. */
function definitionsIn(node: Nodes): string[] {
  if (node.type === 'definition') {
    return [node.label!];
  }
  return 'children' in node ? node.children.flatMap(definitionsIn) : [];
}

/** The headings of the short texts of a run, such as those of the files of a compile to many. */
const known = new RunReads<readonly MarkdownHeading[]>();

/** The headings of a text, as `markdownHeadings` gives them. */
function readHeadings(text: string, metadata: boolean): MarkdownHeading[] {
  const anchor = anchorWriter();
  return headingsIn(sectionedTree(text, AS_GITHUB), text, metadata).map((heading) => {
    const read = textOf(heading);
    const { start, end } = heading.position!;
    const { depth, children } = heading;
    const from = children[0]?.position!.start.offset ?? end.offset!;
    const writtenEnd = children.at(-1)?.position!.end.offset ?? end.offset!;
    return {
      start: start.offset!,
      end: end.offset!,
      depth,
      text: read,
      anchor: anchor(read),
      written: text.slice(from, writtenEnd),
      writtenEnd,
    };
  });
}

/**
 * The first heading that is typed in the text of each section with no heading of its own, by the
 * section's binder ID. A document link to such a section goes to that heading.
 *
 * @param text - The text, with its marks.
 * @param read - The headings of the text, as `markdownHeadings` gives them.
 */
export function openingHeadings<H extends HeadingPlace>(
  text: BoundText,
  read: readonly H[],
): Map<string, H> {
  const titled = new Set(text.marks.filter(ofKind('heading')).map(({ heading }) => heading));
  const opening = new Map<string, H>();
  const sources = text.marks.filter(ofKind('source')).toSorted((a, b) => a.start - b.start);
  for (const { item, start } of sources) {
    if (opening.has(item) || titled.has(item)) {
      continue;
    }
    const heading = read[firstPast(read.length, (at) => read[at]!.end > start)];
    if (heading !== undefined && heading.start <= start) {
      opening.set(item, heading);
    }
  }
  return opening;
}

/**
 * Where the headings start that hold a document link that the compile writes.
 *
 * @param text - The text, with its marks.
 * @param read - The headings of the text, as `markdownHeadings` gives them.
 */
export function linkingHeadings(text: BoundText, read: readonly HeadingPlace[]): Set<number> {
  const found = new Set<number>();
  for (const { start, edge, plain } of text.marks.filter(ofKind('link'))) {
    if (edge === 'close' || plain) {
      continue;
    }
    const heading = read[firstPast(read.length, (at) => read[at]!.end > start)];
    if (heading !== undefined && heading.start <= start) {
      found.add(heading.start);
    }
  }
  return found;
}

/**
 * The heading that Markdown reads on the line of each section's title, by the section's binder ID. A
 * section whose title Markdown does not read as a heading has none.
 *
 * @param text - The text, with its marks.
 * @param read - The headings of the text, as `markdownHeadings` gives them.
 */
export function titleHeadings<H extends HeadingPlace>(
  text: BoundText,
  read: readonly H[],
): Map<string, H> {
  const found = new Map<string, H>();
  for (const [id, { firstLineEnd }] of text.headings()) {
    const heading = read[firstPast(read.length, (at) => read[at]!.end >= firstLineEnd)];
    if (heading !== undefined && heading.start < firstLineEnd) {
      found.set(id, heading);
    }
  }
  return found;
}

/**
 * The heading of each section in the text, by the section's binder ID, with the anchor GitHub gives
 * it. Every heading the Markdown has counts. A section whose heading Markdown does not read as one
 * has none. A section with no heading of its own has the first heading in its text.
 */
export function sectionHeadings(text: BoundText): Map<string, MarkdownHeading> {
  // GitHub's anchors are for a format with Pandoc's syntax, which reads metadata anywhere.
  const read = markdownHeadings(text.text, true);
  return new Map([...titleHeadings(text, read), ...openingHeadings(text, read)]);
}

/** The anchor of each section's heading in the text, as `sectionHeadings` gives the headings. */
export const headingAnchors = (text: BoundText): Map<string, string> =>
  new Map([...sectionHeadings(text)].map(([id, { anchor }]) => [id, anchor]));
