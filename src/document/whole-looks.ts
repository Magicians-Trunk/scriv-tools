/**
 * The marks of bold, italics and struck text around the whole of a run in the look, with the code and
 * the links in it. A character style writes its marks around its own text, and code takes the style of
 * code. So the marks of the text on each side join here, and go around the code too.
 */
import type { StyledLook } from '../markdown/look-styles.ts';
import type { OutputNode } from '../compile/output.ts';
import type { RunNode } from './paragraph-frames.ts';

/** Looks of text. */
export type Looks = ReadonlySet<StyledLook>;

/** What the join of a paragraph's looks reads. */
export interface LookJoin {
  /** The looks of each run that writes the marks of looks, and of each text with looks of its own. */
  looks: ReadonlyMap<OutputNode, Looks>;
  /** An empty run that writes the marks of some looks, or none where the format has no marks for them. */
  runOf: (looks: Looks) => RunNode | undefined;
}

/** A part of a paragraph's output, as the marks go around it. */
type Part =
  /** Text, with the run that writes the marks of its `own` looks, if any. Runs in it write those of the others. */
  | { kind: 'text'; looks: Looks; nodes: OutputNode[]; marks?: { run: RunNode; own: Looks } }
  /** Code in a line or text in a style of no look, such as an HTML tag, or the white space between two texts in one look. */
  | { kind: 'code' | 'space'; looks: Looks; nodes: OutputNode[] }
  /** A place that writes nothing of its own, such as an end of struck-through text. */
  | { kind: 'place'; nodes: OutputNode[] }
  | { kind: 'link'; looks: Looks; open: OutputNode; parts: Part[]; close: OutputNode };

const NO_LOOKS: Looks = new Set();

/** The looks that can share one pair of marks, the outer ones first. */
const PAIRS: readonly StyledLook[][] = [['bold', 'italic'], ['italic', 'bold'], ['strike']];

/** The looks that all of some parts have. */
function sharedLooks(parts: readonly Part[]): Looks {
  const [first = NO_LOOKS, ...others] = parts.flatMap((part) =>
    part.kind === 'place' ? [] : [part.looks],
  );
  return others.reduce((all, looks) => new Set([...all].filter((look) => looks.has(look))), first);
}

/** Whether a node is one end of a link. */
function isLinkEnd(node: OutputNode, end: 'open' | 'close'): boolean {
  if (node.kind === 'edge') {
    return node.edge === end;
  }
  return (
    node.kind === 'text' &&
    node.written === true &&
    (end === 'open' ? node.text === '[' : node.text.startsWith(']('))
  );
}

/** One node of a paragraph's output, as the parts that it is. */
function partsOfNode(node: OutputNode, join: LookJoin): Part[] {
  const { looks } = join;
  const own = looks.get(node) ?? NO_LOOKS;
  if (node.kind === 'struck-edge' || node.kind === 'line-start') {
    return [{ kind: 'place', nodes: [node] }];
  }
  if (node.kind === 'run' && (node.spaceAfter || own.size === 0)) {
    const [first, last] = [node.children[0], node.children.at(-1)];
    const isStruck = first?.kind === 'struck-edge' && last?.kind === 'struck-edge';
    const children = isStruck ? node.children.slice(1, -1) : node.children;
    const texts = children.filter(({ kind }) => kind === 'text');
    const inCode = texts.map((text): Part => ({
      kind: 'text',
      looks: looks.get(text) ?? NO_LOOKS,
      nodes: [],
    }));
    const code: Part = { kind: 'code', looks: sharedLooks(inCode), nodes: [{ ...node, children }] };
    // The marks of struck-through text go around the backticks.
    return isStruck
      ? [{ kind: 'place', nodes: [first] }, code, { kind: 'place', nodes: [last] }]
      : [code];
  }
  if (node.kind === 'run') {
    // Text in a style that writes one look can have the marks of another look inside it.
    const inner = sharedLooks(partsOf(node.children, join));
    return [
      {
        kind: 'text',
        looks: new Set([...own, ...inner]),
        nodes: [node],
        marks: { run: node, own },
      },
    ];
  }
  const isSpace = node.kind === 'text' && node.text.trim() === '';
  return [{ kind: isSpace ? 'space' : 'text', looks: isSpace ? own : NO_LOOKS, nodes: [node] }];
}

/** The parts of some output, with each link as one. */
function partsOf(nodes: readonly OutputNode[], join: LookJoin): Part[] {
  const parts: Part[] = [];
  for (let at = 0; at < nodes.length; at += 1) {
    const node = nodes[at]!;
    const end = isLinkEnd(node, 'open')
      ? nodes.findIndex((each, place) => place > at && isLinkEnd(each, 'close'))
      : -1;
    if (end === -1) {
      parts.push(...partsOfNode(node, join));
      continue;
    }
    const inner = partsOf(nodes.slice(at + 1, end), join);
    parts.push({
      kind: 'link',
      looks: sharedLooks(inner),
      open: node,
      parts: inner,
      close: nodes[end]!,
    });
    at = end;
  }
  return parts;
}

/** The output of a part. */
const nodesOf = (part: Part): OutputNode[] =>
  part.kind === 'link' ? [part.open, ...part.parts.flatMap(nodesOf), part.close] : part.nodes;

/** A part without some of its looks, whose marks go around it already. */
function without(part: Part, gone: Looks, join: LookJoin): Part[] {
  if (part.kind === 'place') {
    return [part];
  }
  const looks: Looks = new Set([...part.looks].filter((look) => !gone.has(look)));
  if (part.kind === 'link') {
    return [{ ...part, looks, parts: part.parts.flatMap((each) => without(each, gone, join)) }];
  }
  if (part.kind !== 'text' || part.marks === undefined) {
    return [{ ...part, looks }];
  }
  const inner = partsOf(part.marks.run.children, join).flatMap((each) => without(each, gone, join));
  const own: Looks = new Set([...part.marks.own].filter((look) => looks.has(look)));
  const marks = own.size === 0 ? undefined : join.runOf(own);
  if (marks === undefined) {
    return inner;
  }
  const run = { ...marks, children: inner.flatMap(nodesOf) };
  return [{ kind: 'text', looks, nodes: [run], marks: { run, own } }];
}

/** Whether marks of a look go around some parts in place of those that each part has. */
function joinsParts(parts: readonly Part[]): boolean {
  const words = parts.filter(({ kind }) => kind !== 'place');
  return words.length > 1 || words[0]?.kind === 'code' || words[0]?.kind === 'link';
}

/** Whether a part can be at an edge of the marks: no place, and no white space. */
const isWords = ({ kind }: Part) => kind !== 'place' && kind !== 'space';

/** How many more ends of struck-through text open in some parts than close. */
const openEnds = (parts: readonly Part[]): number =>
  parts
    .flatMap((part) => (part.kind === 'place' ? part.nodes : []))
    .reduce(
      (count, node) => count + (node.kind !== 'struck-edge' ? 0 : node.edge === 'open' ? 1 : -1),
      0,
    );

/** Whether a part is a code span, which writes white space after its backtick. */
const endsInSpace = (part: Part): boolean =>
  part.kind === 'code' && part.nodes.some((node) => node.kind === 'run' && node.spaceAfter);

/** Some parts in one look, in one pair of its marks. */
function inMarks(parts: readonly Part[], pair: readonly StyledLook[], join: LookJoin): Part[] {
  const from = parts.findIndex(isWords);
  let to = parts.findLastIndex(isWords) + 1;
  // Struck-through text that starts inside the marks ends inside them.
  while (to > 0 && to < parts.length && openEnds(parts.slice(from, to)) > 0) {
    to += 1;
  }
  const inside = parts.slice(Math.max(from, 0), to);
  const shared = sharedLooks(inside);
  const looks: Looks = new Set(pair.filter((look) => shared.has(look)));
  const run = joinsParts(inside) ? join.runOf(looks) : undefined;
  if (run === undefined) {
    return [...parts];
  }
  const inner = inside.flatMap((part) => without(part, looks, join));
  const whole: RunNode = {
    ...run,
    children: written(inner, join),
    // The white space that a code span writes after its backtick goes after the marks too.
    ...(endsInSpace(inside.at(-1)!) ? { spaceAfter: true } : {}),
  };
  return [
    ...parts.slice(0, from),
    { kind: 'text', looks, nodes: [whole], marks: { run: whole, own: looks } },
    ...parts.slice(to),
  ];
}

/** A character that marks beside a bracket can't stand against: no white space and no punctuation. */
const [LETTER_FIRST, LETTER_LAST] = [/^[^\s\p{P}\p{S}]/u, /[^\s\p{P}\p{S}]$/u];

/** What stands for a footnote or a picture, whose Markdown starts and ends with a bracket or the like. */
const NO_LETTER = ']';

/** The text that some output writes. */
const textOf = (nodes: readonly OutputNode[]): string =>
  nodes
    .map((node) =>
      node.kind === 'run'
        ? `${node.open}${textOf(node.children)}${node.close}`
        : 'text' in node
          ? node.text
          : NO_LETTER,
    )
    .join('');

/**
 * A stretch in one look, in one pair of its marks. Markdown reads no marks between a letter and a
 * bracket, so a link at an edge of the stretch keeps its marks inside where a letter stands beside it.
 */
function stretchInMarks(
  stretch: readonly Part[],
  [before, after]: readonly [before: readonly Part[], after: readonly Part[]],
  pair: readonly StyledLook[],
  join: LookJoin,
): Part[] {
  const first = stretch.findIndex(({ kind }) => kind !== 'place');
  const last = stretch.findLastIndex(({ kind }) => kind !== 'place');
  const isAfterLetter =
    stretch[first]?.kind === 'link' && LETTER_LAST.test(textOf(before.flatMap(nodesOf)));
  const isBeforeLetter =
    stretch[last]?.kind === 'link' && LETTER_FIRST.test(textOf(after.flatMap(nodesOf)));
  const from = isAfterLetter ? first + 1 : 0;
  const to = isBeforeLetter ? Math.max(last, from) : stretch.length;
  return [
    ...stretch.slice(0, from),
    ...inMarks(stretch.slice(from, to), pair, join),
    ...stretch.slice(to),
  ];
}

/** The parts, with each stretch in the first look of a pair in one pair of marks. */
function joinedIn(parts: readonly Part[], pair: readonly StyledLook[], join: LookJoin): Part[] {
  const [look] = pair;
  const done: Part[] = [];
  let stretch: Part[] = [];
  const end = (after: readonly Part[]) => {
    done.push(...stretchInMarks(stretch, [done, after], pair, join));
    stretch = [];
  };
  for (const [at, part] of parts.entries()) {
    if (part.kind === 'place' || part.looks.has(look!)) {
      stretch.push(part);
    } else {
      end(parts.slice(at));
      done.push(part);
    }
  }
  end([]);
  return done;
}

/** The output of some parts, with the marks of each look around the whole of its text. */
function written(parts: readonly Part[], join: LookJoin): OutputNode[] {
  const joined = PAIRS.reduce<readonly Part[]>((all, pair) => joinedIn(all, pair, join), parts);
  return joined.flatMap((part) =>
    part.kind === 'link' ? [part.open, ...written(part.parts, join), part.close] : part.nodes,
  );
}

/** A paragraph's output, with the marks of each look around the whole of its text, and the code in it. */
export const wholeLooks = (nodes: readonly OutputNode[], join: LookJoin): OutputNode[] =>
  written(partsOf(nodes, join), join);
