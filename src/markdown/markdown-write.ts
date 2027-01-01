/**
 * Blocks written as a Markdown tree (mdast), which the serialiser writes: a block to a paragraph,
 * a heading, a list item, a quote, code or a table cell, and an item's comment.
 */
import { holdsSomething } from './empty-sections.ts';
import type {
  Blockquote,
  Code,
  Html,
  List,
  ListItem,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  TableCell,
  TableRow,
} from 'mdast';
import { ALERT_LINE_START } from './alert-line.ts';
import { NOTE_ADDRESS, PLACE_NAME } from './image-notes.ts';
import { fenceSaid } from './fence-words.ts';
import { itemComment } from './markdown-tree.ts';
import { numberAt } from './split-lists.ts';
import { CELL_BREAK, readCode } from './table-cells.ts';
import { treeMarkdown } from './tree-markdown.ts';
import type { Atom, Block, TextBlock } from './markdown-tree.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** The marks of a look, the outer one first where two go on the same words. */
const MARKS = [
  { look: 'strike', type: 'delete' },
  { look: 'bold', type: 'strong' },
  { look: 'italic', type: 'emphasis' },
] as const;

/** An atom's text, or what stands in its place, with none of its marks. */
function atomNode(
  { value, code, note, line, footnote, name }: Atom,
  notes: string[],
): PhrasingContent {
  if (line) {
    return { type: 'break' };
  }
  if (footnote) {
    notes.push(value);
    return { type: 'footnoteReference', identifier: String(notes.length) };
  }
  if (note) {
    return { type: 'image', url: NOTE_ADDRESS, alt: name ?? PLACE_NAME };
  }
  return { type: code ? 'inlineCode' : 'text', value };
}

/** The atoms from the first one on that hold what `holds` asks for, with no other between them. */
function runFrom(atoms: readonly Atom[], holds: (atom: Atom) => boolean): Atom[] {
  const end = atoms.findIndex((atom) => !holds(atom));
  return atoms.slice(0, end < 0 ? atoms.length : end);
}

/**
 * Atoms as nodes in their marks. Atoms side by side share a mark, and the mark of the longest run
 * goes around the others. Markdown reads the marks of two runs that touch, such as `**a**` and
 * `***b***`, as one row of stars, and two struck runs, `~~a~~~~b~~`, as tildes in the text.
 */
function markedNodes(atoms: readonly Atom[], notes: string[]): PhrasingContent[] {
  const nodes: PhrasingContent[] = [];
  let left = atoms;
  while (left.length > 0) {
    const [first] = left;
    const [outer] = MARKS.filter(({ look }) => first![look])
      .map((mark) => ({ ...mark, run: runFrom(left, (atom) => atom[mark.look] === true) }))
      .toSorted((one, other) => other.run.length - one.run.length);
    if (outer === undefined) {
      nodes.push(atomNode(first!, notes));
      left = left.slice(1);
      continue;
    }
    const { look, type, run } = outer;
    const inside = run.map(({ [look]: _shared, ...rest }) => rest);
    nodes.push({ type, children: markedNodes(inside, notes) });
    left = left.slice(run.length);
  }
  return nodes;
}

/** Atoms as nodes, with the atoms side by side that link to one address in one link. */
function phrasingNodes(atoms: readonly Atom[], notes: string[]): PhrasingContent[] {
  const nodes: PhrasingContent[] = [];
  let left = atoms;
  while (left.length > 0) {
    const { link } = left[0]!;
    const run = runFrom(left, (atom) => atom.link === link);
    const children = markedNodes(run, notes);
    nodes.push(
      ...(link === undefined ? children : [{ type: 'link' as const, url: link, children }]),
    );
    left = left.slice(run.length);
  }
  return nodes;
}

/**
 * Adds a list item under the last item at each level above it, or as far down as there are any:
 * Markdown cannot skip a level.
 */
function addListItem(
  children: RootContent[] | ListItem['children'],
  shape: Extract<BlockShape, { kind: 'list' }>,
  item: ListItem,
): void {
  const last = children.at(-1);
  const parent = last?.type === 'list' ? last.children.at(-1) : undefined;
  if (shape.level > 0 && parent) {
    addListItem(parent.children, { ...shape, level: shape.level - 1 }, item);
  } else if (last?.type === 'list' && last.ordered === shape.ordered && goesOnAt(last, shape)) {
    last.children.push(item);
  } else {
    const { ordered, start } = shape;
    children.push({
      type: 'list',
      ordered,
      ...(start === undefined ? {} : { start }),
      spread: false,
      children: [item],
    });
  }
}

/** Whether an item goes on in a list, by the number that it starts at, if it starts at one. */
const goesOnAt = (
  list: List,
  { start }: Pick<Extract<BlockShape, { kind: 'list' }>, 'start'>,
): boolean => start === undefined || start === numberAt(list, list.children.length);

/** What holds a block: the last item so many levels down, or the root where no such item is there. */
function holderOf(root: Root, level = 0): { children: RootContent[] } {
  let holder: { children: RootContent[] } = root;
  for (let depth = 0; depth < level; depth += 1) {
    const last = holder.children.at(-1);
    const item = last?.type === 'list' ? last.children.at(-1) : undefined;
    if (item === undefined) {
      return root;
    }
    holder = item;
  }
  return holder;
}

/** Adds a table cell's paragraph: to the cell before, the row before, or a new row or table. */
function addCell(
  root: Root,
  { row, column, part }: Extract<BlockShape, { kind: 'cell' }>,
  alignment: TextBlock['alignment'],
  children: PhrasingContent[],
): void {
  const last = root.children.at(-1);
  if (part > 0 && last?.type === 'table') {
    const open = last.children.at(-1)?.children.at(-1);
    open?.children.push({ type: 'html', value: CELL_BREAK }, ...children);
    // The last paragraph of a cell in the first row says how the column lines up.
    if (row === 0) {
      last.align![column] = alignment ?? null;
    }
    return;
  }
  const cell: TableCell = { type: 'tableCell', children };
  const starts = row === 0 && column === 0;
  if (last?.type !== 'table' || starts) {
    const heading: TableRow = { type: 'tableRow', children: [cell] };
    root.children.push({ type: 'table', align: [alignment ?? null], children: [heading] });
  } else if (column === 0) {
    last.children.push({ type: 'tableRow', children: [cell] });
  } else {
    last.children.at(-1)?.children.push(cell);
    if (row === 0) {
      last.align![column] = alignment ?? null;
    }
  }
}

/** An atom of a cell, where Markdown writes the backslash of a bar in code. */
const cellAtom = (atom: Atom): Atom =>
  atom.code ? { ...atom, value: readCode(atom.value) } : atom;

/** How many lines of code stand under the first line of each block whose first line is its fence's. */
const linesUnder = new WeakMap<Code, number>();

/** Whether a quote is an alert that `addBlock` wrote, which no other paragraph goes in. */
const isAlertQuote = ({ children: [first] }: Blockquote): boolean =>
  first?.type === 'paragraph' &&
  first.children[0]?.type === 'html' &&
  ALERT_LINE_START.test(first.children[0].value);

/** Adds a block to the tree: lists, quotes and code run on from the same just before. */
function addBlock(root: Root, block: Block, notes: string[]): void {
  const phrasing = (atoms: Atom[]) => phrasingNodes(atoms, notes);
  const paragraphOf = (atoms: Atom[]): Paragraph => ({
    type: 'paragraph',
    children: phrasing(atoms),
  });
  if (block.kind === 'item') {
    const comment: Html = { type: 'html', value: itemComment(block.item, block.seal) };
    root.children.push(comment);
    return;
  }
  const { shape, atoms } = block;
  if (shape.kind === 'quote' && shape.alert !== undefined && !atoms.some(holdsSomething)) {
    // Markdown shows no empty paragraph, and an alert's first line alone would read as its text.
    return;
  }
  const text = atoms.map(({ value }) => value).join('');
  const { children } = holderOf(root, 'inList' in shape ? shape.inList : undefined);
  const last = children.at(-1);
  if (shape.kind === 'heading') {
    root.children.push({ type: 'heading', depth: shape.depth, children: phrasing(atoms) });
  } else if (shape.kind === 'cell') {
    addCell(root, shape, block.alignment, phrasing(atoms.map(cellAtom)));
  } else if (shape.kind === 'code') {
    // Code in one language runs on. In another, it has a fence of its own.
    const { language, fenceLine } = shape;
    const fence = last?.type === 'code' ? linesUnder.get(last) : undefined;
    if (last?.type === 'code' && fenceLine && fence !== undefined) {
      last.value = fence === 0 ? text : `${last.value}\n${text}`;
      linesUnder.set(last, fence + 1);
    } else if (fenceLine) {
      const code: Code = { type: 'code', ...fenceSaid(text), value: '' };
      linesUnder.set(code, 0);
      children.push(code);
    } else if (
      last?.type === 'code' &&
      fence === undefined &&
      (last.lang ?? undefined) === language
    ) {
      last.value += `\n${text}`;
    } else {
      children.push({ type: 'code', ...(language ? { lang: language } : {}), value: text });
    }
  } else if (shape.kind === 'quote') {
    // An alert is a quote of its own, whose first line names its kind.
    if (shape.alert !== undefined) {
      const words = paragraphOf(atoms);
      const line: Html = { type: 'html', value: `[!${shape.alert}]\n` };
      root.children.push({
        type: 'blockquote',
        children: [{ ...words, children: [line, ...words.children] }],
      });
    } else if (
      last?.type === 'blockquote' &&
      !isAlertQuote(last) &&
      // The compile writes each paragraph in a list item as a quote of its own.
      shape.inList === undefined
    ) {
      last.children.push(paragraphOf(atoms));
    } else {
      children.push({ type: 'blockquote', children: [paragraphOf(atoms)] });
    }
  } else if (shape.kind === 'list') {
    addListItem(root.children, shape, {
      type: 'listItem',
      spread: false,
      children: [paragraphOf(atoms)],
    });
  } else {
    children.push(paragraphOf(atoms));
  }
}

/** Blocks as Markdown, which the serialiser writes, with a mark for bulleted items. */
export const writeMarkdown = (
  blocks: readonly Block[],
  listMark?: StyleRoles['listMark'],
): string => treeMarkdown(markdownRoot([{ blocks, after: [] }]), listMark);

/** Runs of blocks, each followed by nodes of its own, as a tree, with the footnotes at its end. */
export function markdownRoot(
  runs: readonly { blocks: readonly Block[]; after: RootContent[] }[],
): Root {
  const root: Root = { type: 'root', children: [] };
  const notes: string[] = [];
  for (const { blocks, after } of runs) {
    for (const block of blocks) {
      addBlock(root, block, notes);
    }
    root.children.push(...after);
  }
  notes.forEach((value, index) => {
    root.children.push({
      type: 'footnoteDefinition',
      identifier: String(index + 1),
      children: [{ type: 'paragraph', children: [{ type: 'text', value }] }],
    });
  });
  return root;
}
