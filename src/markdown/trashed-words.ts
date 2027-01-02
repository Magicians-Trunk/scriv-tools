/**
 * The blocks of a file that hold the text of items in the Trash, and those that hold new text. A heading
 * comes in with the new text below it, whatever else has the same words.
 */
import type { RootContent } from 'mdast';
import type { BinderItem } from '../binder/binder-item.ts';
import { withoutNumbers } from '../compile/placed-lines.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { plainOf } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { blocksByNode } from './classified-blocks.ts';
import { classifyFile } from './classify-folder.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import type { CompileWriting } from './compile-writing.ts';
import { worded, wordsOf } from './left-out-parts.ts';
import type { LeftOutPart } from './left-out-parts.ts';
import type { TextBlock } from './markdown-tree.ts';

/** An item in the Trash, by its binder ID and its title. */
type TrashedItem = Pick<BinderItem, 'id' | 'title'>;

/** What the items in the Trash hold of a file. */
export interface TrashedText {
  /** The items, each with its paragraphs as their words. */
  items: readonly { item: TrashedItem; texts: readonly string[] }[];
  /** The paragraphs of the file as the compile would write it from those items, as their words. */
  paragraphs: readonly string[];
  /** The item of each block of that compile, by the block's words with its marks. */
  blocks: ReadonlyMap<string, TrashedItem>;
}

/** Words of a file that stay out, with the item in the Trash that holds them or a part of them. */
export interface HeldWords {
  item: TrashedItem;
  words: string;
  /** Whether the same block holds other words too. */
  isPart: boolean;
}

/** Words of a file that stay out, with the paragraphs of their item that the file lacks. */
export interface StayingWords extends HeldWords {
  gone: readonly string[];
}

/** A file without the blocks that hold the text of items in the Trash. */
interface PartedFile {
  /** What comes in of the file. None where it has no new text. */
  file: ClassifiedFile | undefined;
  /** What stays out of it. */
  held: HeldWords[];
}

/** The title of a section, or one of its blocks. */
interface Unit {
  /** Its section, by its place in the file. */
  section: number;
  /** Its place among the blocks of the section. None for the title. */
  block?: number;
  /** How deep it is, where it is a title or a heading. */
  depth?: number;
  /** What an item in the Trash holds of it. None where it is new. */
  held: HeldWords | undefined;
  /** Whether it has nothing to read, such as a line between two paragraphs. */
  isBlank?: boolean;
}

/** A letter or a number. */
const READS = /[\p{L}\p{N}]/u;

/** The words of a block of Markdown as the file has it. */
export const sourceOf = (text: string, { position }: RootContent): string =>
  wordsOf(text.slice(position!.start.offset, position!.end.offset));

/** Whether a text starts or ends with another one, at the end of a word. */
const hasAtEdge = (text: string, other: string): boolean =>
  text.startsWith(`${other} `) || text.endsWith(` ${other}`);

/**
 * The item in the Trash that holds a paragraph of a file, or the start or the end of it. A number that the
 * layout writes before the text goes by the place of the item, and an item in the Trash has none.
 */
function paragraphHeld(words: string, { items, paragraphs }: TrashedText): HeldWords | undefined {
  const own = withoutNumbers(words);
  const wrote = paragraphs.filter((each) => withoutNumbers(each) === own);
  const isWhole = (text: string) =>
    text === words || wrote.some((each) => each.includes(text) && words.includes(text));
  const whole = items.find(({ texts }) => texts.some(isWhole));
  const holder = whole ?? items.find(({ texts }) => texts.some((text) => hasAtEdge(words, text)));
  return holder && { item: holder.item, words, isPart: whole === undefined };
}

/** The item in the Trash that has a heading as its title, or as a paragraph. */
function headingHeld(words: string, { items }: TrashedText): HeldWords | undefined {
  const holder = items.find(
    ({ item, texts }) => wordsOf(item.title ?? '') === words || texts.includes(words),
  );
  return holder && { item: holder.item, words, isPart: false };
}

/** The paragraphs of a block, as their words. */
const paragraphsIn = (blocks: readonly TextBlock[]): string[] => worded(blocks.map(plainOf));

/**
 * What the items in the Trash hold of a block that is no heading: each of its paragraphs, or only some.
 *
 * @param source - The words of the block with its marks, which say what a block with no text is.
 */
function blockHeld(
  words: readonly string[],
  source: string,
  trashed: TrashedText,
): HeldWords | undefined {
  const held = words.map((each) => paragraphHeld(each, trashed));
  const first = held.find((each) => each !== undefined);
  if (first !== undefined) {
    const isPart = held.some((each) => each?.isPart !== false);
    return { item: first.item, words: words.join(' '), isPart };
  }
  const item = trashed.blocks.get(source);
  return item && { item, words: source, isPart: false };
}

/** The titles and the blocks of a file's sections, in order. */
function unitsOf(
  text: string,
  classified: ClassifiedFile,
  trashed: TrashedText,
  writing: CompileWriting,
): Unit[] {
  return classified.sections.flatMap(({ title, level, heading, text: own }, section) => {
    const { nodes, blocks } = blocksByNode(text, classified, own!, writing);
    const body = text.slice(own!.start, own!.end);
    const units = nodes.map((node, block): Unit => {
      const words = paragraphsIn(blocks[block]!);
      if (node.type === 'heading') {
        const held = headingHeld(words.join(' '), trashed);
        return { section, block, depth: node.depth, held };
      }
      const source = sourceOf(body, node);
      const held = blockHeld(words, source, trashed);
      return { section, block, held, isBlank: !READS.test(source) };
    });
    // A layout can write a title with no hashes.
    const depth = level ?? heading ?? 1;
    return title
      ? [{ section, depth, held: headingHeld(wordsOf(title), trashed) }, ...units]
      : units;
  });
}

/** The units with new text, and the headings above them. */
function newUnits(units: readonly Unit[]): Set<Unit> {
  const found = new Set<Unit>();
  // How deep the next new unit is. Each heading above it that is less deep holds it.
  let next = 0;
  for (const unit of units.toReversed()) {
    const { depth = Infinity, held, isBlank } = unit;
    const isNew = held === undefined && !isBlank;
    if (isNew || (unit.depth !== undefined && depth < next)) {
      found.add(unit);
      next = depth;
    }
  }
  return found;
}

/**
 * Takes the blocks out of a file that hold the text of items in the Trash.
 *
 * @param text - The file's text.
 * @param classified - The file's classification.
 * @param trashed - What the items in the Trash hold of the file.
 * @param writing - How the compile writes text.
 */
export function partedFile(
  text: string,
  classified: ClassifiedFile,
  trashed: TrashedText,
  writing: CompileWriting,
): PartedFile {
  const units = unitsOf(text, classified, trashed, writing);
  const comes = newUnits(units);
  const out = units.filter((unit) => unit.held !== undefined && !comes.has(unit));
  if (out.length === 0) {
    return { file: classified, held: [] };
  }
  const sections = classified.sections.flatMap((section, at) => {
    const own = out.filter((unit) => unit.section === at).flatMap(({ block }) => block ?? []);
    const isIn = [...comes].some((unit) => unit.section === at);
    return isIn ? [{ ...section, out: new Set(own) }] : [];
  });
  return {
    file: sections.length === 0 ? undefined : { ...classified, sections },
    held: out.map(({ held }) => held!),
  };
}

/** A block of a file that holds the text of an item in the Trash, with its place in the file. */
export interface HeldBlock extends BlockPlace {
  held: HeldWords;
  /** Its paragraphs, as their words. */
  paragraphs: string[];
}

/** The blocks of a file, but for its headings, that hold the text of items in the Trash. */
export function heldBlocks(
  { reading, writing }: HeldReading,
  file: string,
  text: string,
  trashed: TrashedText,
): HeldBlock[] {
  const classified = classifyFile(reading, file, text, { notesAnywhere: true });
  const whole = { start: 0, end: text.length };
  const { nodes, blocks } = blocksByNode(text, classified, whole, writing);
  return nodes.flatMap((node, at) => {
    const paragraphs = paragraphsIn(blocks[at]!);
    const held =
      node.type === 'heading' ? undefined : blockHeld(paragraphs, sourceOf(text, node), trashed);
    const { start, end } = node.position!;
    return held ? [{ start: start.offset!, end: end.offset!, held, paragraphs }] : [];
  });
}

/** The words of an item in the Trash that the paragraphs of a file lack. */
const goneFrom = (now: readonly string[], texts: readonly string[]): string[] =>
  texts.filter((text) => !now.some((words) => ` ${words} `.includes(` ${text} `)));

/** What stays out of a file, with what the file lacks of each item. */
export const withGone = (
  held: readonly HeldWords[],
  now: readonly string[],
  { items }: TrashedText,
): StayingWords[] =>
  held.map((each) => ({
    ...each,
    gone: goneFrom(now, items.find(({ item }) => item === each.item)!.texts),
  }));

/**
 * The paragraphs of a file that no item in the Trash holds as they are, and those of the items that the
 * file lacks.
 */
export function besideTrashed(
  now: readonly string[],
  trashed: TrashedText,
): Pick<LeftOutPart, 'other' | 'gone'> {
  const isHeld = (words: string) =>
    trashed.paragraphs.includes(words) ||
    headingHeld(words, trashed) !== undefined ||
    paragraphHeld(words, trashed)?.isPart === false;
  const isThere = (text: string) => now.some((words) => words === text || hasAtEdge(words, text));
  return {
    other: now.filter((words) => !isHeld(words)),
    gone: trashed.items.flatMap(({ texts }) => texts).filter((text) => !isThere(text)),
  };
}
