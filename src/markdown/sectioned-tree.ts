/**
 * A long Markdown text read in sections, as the same tree that one read of the whole text gives.
 * The time of one read grows faster than its text, and two texts that differ in one place have all
 * their other sections in common. So each section is read once, by what it says.
 *
 * A section ends at an empty line where no block goes on. A heading or a footnote put there proves
 * it: Markdown reads it as a block of the text only where each block before it is closed. A
 * reference is one only where some place of the whole text defines it, so each section is read with
 * the definitions that it can refer to.
 */
import type { Nodes, Root, RootContent } from 'mdast';
import { normalizeIdentifier } from 'micromark-util-normalize-identifier';
import { namedDefinition } from './link-references.ts';
import type { Address } from './link-references.ts';
import { inShortRun, RunReads } from './run-reads.ts';

/** A way to read Markdown, by its name. Two ways never share a name. */
export interface MarkdownRead {
  name: string;
  read: (markdown: string) => Root;
}

/** A shorter text is read whole, since its sections would cost more than they save. */
export const SECTIONED_FROM = 16_384;

/**
 * The empty lines before a line that can start a section. Only a space, a tab and a line end are
 * empty to Markdown. A byte order mark would go at the start of what is read.
 */
const EMPTY_LINES = /\n(?:[ \t]*\n)+(?=[^ \t\n\uFEFF])/g;

/** The start of a line that starts a block whatever stands before it: a heading, or a footnote. */
const STARTS_ALWAYS = /(?:#{1,6}[ \t\n]|\[\^[^[\]\\ \t\n]{1,900}\]:)/y;

/** The start of a heading's line. */
const HEADING = '#';

/** How many characters of a line choose whether a section starts there. */
const CHOOSING = 32;

/** One line of this many, by what it says, starts a section where no heading does. */
const ONE_IN = 8;

/** A heading that proves that the blocks before it are closed. */
const PROBE = `${HEADING} x\n`;

/** What a footnote's label starts with. */
const NOTE = '^';

/** A character that has no meaning of its own, for a label that no text uses. */
const UNUSED = '\uE000';

/** The most characters that a label can have. */
const LABEL_LENGTH = 999;

/**
 * What proves at a cut that the blocks before it are closed: what starts there, a heading or a
 * footnote, since a list ends at another place before each. No text before refers to the footnote.
 */
function probeAt(text: string, cut: Cut, own: string): string {
  if (!cut.always || text[cut.at] === HEADING) {
    return PROBE;
  }
  let label = UNUSED;
  while (own.includes(`${NOTE}${label}`)) {
    label += UNUSED;
  }
  return `[${NOTE}${label}]: x\n`;
}

/** The mark of a quote. */
const QUOTE = '>';

/** What can start a definition: its label, after the marks of the quotes and lists around it. */
const DEFINES = /^[ \t>*+\-\d.)]*\[((?:\\.|[^\]\\])+)\]:/gm;

/**
 * The first word of a label after each bracket, and the marks that can be a quote's before it. A word
 * ends at a space, a tab or a line end, and each other space is a letter of it. It takes in no text,
 * so that it finds a bracket inside another label too.
 */
const REFERS = /\[(?=([\t\n >]*)((?:\\[^\t\n ]|\\(?=[\t\n ])|[^[\]\\\t\n ])*))/g;

/** A place where a section can start. */
interface Cut {
  at: number;
  /** Whether a block starts there whatever stands before it. */
  always: boolean;
}

/** Whether a line starts a section by what it says, the same in each text that holds it. */
function isChosen(text: string, at: number): boolean {
  let sum = 0;
  for (
    let next = at;
    next < at + CHOOSING && next < text.length && text[next] !== '\n';
    next += 1
  ) {
    sum += text.charCodeAt(next);
  }
  return sum % ONE_IN === 0;
}

/** The places where a section of a text can start, after the first. */
function cutsOf(text: string): Cut[] {
  const cuts: Cut[] = [];
  for (const { 0: lines, index } of text.matchAll(EMPTY_LINES)) {
    const at = index + lines.length;
    STARTS_ALWAYS.lastIndex = at;
    const always = STARTS_ALWAYS.test(text);
    if ((always && text[at] === HEADING) || isChosen(text, at)) {
      cuts.push({ at, always });
    }
  }
  return cuts;
}

/** The first word of a label as Markdown compares two. */
const firstWord = (label: string) => normalizeIdentifier(label).split(' ', 1)[0]!;

/** Definitions by the first words of their labels. */
type Defined = ReadonlyMap<string, readonly string[]>;

/** Definitions by the first words of their labels, each once. */
const definedBy = (labels: Iterable<string>): Defined =>
  Map.groupBy(new Set([...labels].map(normalizeIdentifier)), firstWord);

/** The labels of the definitions that a text can refer to. */
function referredIn(text: string, defined: Defined): string[] {
  const words = new Set<string>();
  for (const [, marks, word] of text.matchAll(REFERS)) {
    words.add(firstWord(word!));
    // Some of the marks can be the label's own, and not a quote's.
    for (let at = marks!.indexOf(QUOTE); at >= 0; at = marks!.indexOf(QUOTE, at + 1)) {
      words.add(firstWord(`${marks!.slice(at)}${word}`));
    }
  }
  return [...words].flatMap((word) => defined.get(word) ?? []).toSorted();
}

/** Definitions of some labels, as a text to put before a section, which no block of it goes on in. */
const definitionsOf = (labels: readonly string[]) =>
  labels.length === 0 ? '' : `${labels.map((label) => `[${label}]: x\n\n`).join('')}x\n\n`;

/** A section as read: its blocks, with their places in what was read. */
interface Section {
  blocks: RootContent[];
  /** The labels that it defines, and the address of each that is a link's. */
  labels: string[];
  addresses: [string, Address][];
  /** Whether each block in it is closed at its end. */
  closed: boolean;
}

/** Puts what a node defines, and each node in it, into a section. */
function define(node: Nodes, { labels, addresses }: Pick<Section, 'labels' | 'addresses'>): void {
  if (node.type === 'definition') {
    const { url, title, identifier } = node;
    labels.push(identifier);
    addresses.push([identifier, { url, ...(title ? { title } : {}) }]);
  }
  if (node.type === 'footnoteDefinition') {
    labels.push(`^${node.identifier}`);
  }
  if ('children' in node) {
    for (const child of node.children) {
      define(child, { labels, addresses });
    }
  }
}

/** The sections that a run read, by what was read. */
const known = new RunReads<Section>();

/** A section as `way` reads it, once in a run for each text of it. */
function sectionAs(text: string, way: MarkdownRead, before: string, probe: string): Section {
  const key = `${way.name}\n${before.length} ${probe.length}\n${before}${text}${probe}`;
  return known.of(key, () => sectionOf(text, way, before, probe));
}

/** Reads one section, after the definitions `before` it, and with the probe after it, if any. */
function sectionOf(text: string, way: MarkdownRead, before: string, proves: string): Section {
  const { children } = way.read(`${before}${text}${proves}`);
  const probe = before.length + text.length;
  const last = children.at(-1);
  const closed =
    proves === '' ||
    ((last?.type === 'heading' || last?.type === 'footnoteDefinition') &&
      last.position!.start.offset === probe);
  const blocks = children.filter(
    ({ position }) => position!.start.offset! >= before.length && position!.start.offset! < probe,
  );
  const section: Section = { blocks, labels: [], addresses: [], closed };
  for (const block of blocks) {
    define(block, section);
  }
  return section;
}

/** Whether a section can end before a cut: each block is closed, and nothing else goes on there. */
function endsAt({ blocks, closed }: Section, { always }: Cut): boolean {
  const last = blocks.at(-1)?.type;
  return closed && (always || last === 'paragraph' || last === 'heading');
}

/** A section with where it starts in its text, and the text before it that was read with it. */
interface Placed {
  section: Section;
  text: string;
  before: string;
  start: number;
}

/** The sections of a text, read with the definitions of `defined`. */
function sectionsOf(
  text: string,
  cuts: readonly Cut[],
  way: MarkdownRead,
  defined: Defined,
): Placed[] {
  const found: Placed[] = [];
  let start = 0;
  let at = 0;
  while (start < text.length) {
    // A section that goes on past a cut takes in twice as many of the next, so no text is read often.
    for (let more = 1; ; more *= 2) {
      const cut = cuts[at + more - 1];
      const own = text.slice(start, cut?.at);
      const before = definitionsOf(referredIn(own, defined));
      const probe = cut === undefined ? '' : probeAt(text, cut, own);
      const section = sectionAs(own, way, before, probe);
      if (cut === undefined || endsAt(section, cut)) {
        found.push({ section, text: own, before, start });
        start = cut?.at ?? text.length;
        at += more;
        break;
      }
    }
  }
  return found;
}

/** Whether each section was read with the definitions that the whole text has for it. */
const readWith = (sections: readonly Placed[], defined: Defined) =>
  sections.every(({ text, before }) => before === definitionsOf(referredIn(text, defined)));

/** How far the places of a section are from those of its text. */
interface Shift {
  lines: number;
  offset: number;
}

/** A copy of a node, at its place in the whole text, with the whole text's address for its reference. */
function placed<T extends Nodes>(node: T, by: Shift, addresses: ReadonlyMap<string, Address>): T {
  const { start, end } = node.position!;
  const position = {
    start: { line: start.line + by.lines, column: start.column, offset: start.offset! + by.offset },
    end: { line: end.line + by.lines, column: end.column, offset: end.offset! + by.offset },
  };
  const copy: T = { ...node, position };
  if ('children' in copy) {
    copy.children = copy.children.map((child) =>
      placed(child, by, addresses),
    ) as typeof copy.children;
  }
  const name = namedDefinition(copy);
  return name === undefined ? copy : Object.assign(copy, addresses.get(name));
}

/** How many line breaks a text has. */
function breaksIn(text: string): number {
  let count = 0;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) {
    count += 1;
  }
  return count;
}

/**
 * A Markdown text as its tree, read in sections.
 *
 * @param text - The text.
 * @param way - The way to read it.
 * @returns The tree that `way` gives for the whole text. The caller can change it.
 */
export function sectionedTree(text: string, way: MarkdownRead): Root {
  if (text.length < SECTIONED_FROM || text.includes('\r') || text.startsWith('\uFEFF')) {
    return way.read(text);
  }
  return inShortRun(() => treeOf(text, way) ?? way.read(text));
}

/** A long text as its tree, or none where a label is longer in capitals than a label can be. */
function treeOf(text: string, way: MarkdownRead): Root | undefined {
  const cuts = cutsOf(text);
  // The guess is the lines that look like a definition. Code can hold such a line too.
  let defined = definedBy([...text.matchAll(DEFINES)].map(([, label]) => label!));
  let sections = sectionsOf(text, cuts, way, defined);
  defined = definedBy(sections.flatMap(({ section }) => section.labels));
  if (!readWith(sections, defined)) {
    sections = sectionsOf(text, cuts, way, defined);
  }
  if ([...defined.values()].flat().some(({ length }) => length > LABEL_LENGTH)) {
    return undefined;
  }
  const addresses = new Map(sections.flatMap(({ section }) => section.addresses));
  const children: RootContent[] = [];
  let lines = 0;
  for (const { section, text: own, before, start } of sections) {
    const by = { lines: lines - breaksIn(before), offset: start - before.length };
    for (const block of section.blocks) {
      children.push(placed(block, by, addresses));
    }
    lines += breaksIn(own);
  }
  const end = {
    line: lines + 1,
    column: text.length - text.lastIndexOf('\n'),
    offset: text.length,
  };
  return {
    type: 'root',
    children,
    position: { start: { line: 1, column: 1, offset: 0 }, end },
  };
}
