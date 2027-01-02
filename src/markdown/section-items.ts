/**
 * The items that one classified Markdown file comes in to: one for each of its sections, and one
 * before them for its own front matter. Scrivener's Import and Split makes a document of each part
 * of a Markdown file in the same way: each heading starts one, nested by its depth, and the
 * metadata block becomes the first document. Here the compile's own layouts and separators find the
 * parts, as the classification gives them, so the compile writes the file again as it stands.
 *
 * This is the first intake of a file, which no item that the compile writes holds yet. The first
 * section goes to the file's item, and each later one to a new item. The new item nests by its
 * level, as Import and Split nests by heading depth. A file that items already hold comes in again
 * through the uncompile, which matches its sections to their items as the compile wrote them.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { newBinderItem } from '../binder/binder-item.ts';
import type { ClassifiedFile, ClassifiedSection } from './classify-folder.ts';
import { noLines, rawParagraphs } from './raw-lines.ts';
import type { CompileWriting } from './compile-writing.ts';
import { notesWithNoPlace } from './end-notes.ts';
import { classifiedBlocks } from './kept-returns.ts';
import type { TextBlock } from './markdown-tree.ts';
import { nestedSections, nestingLevels } from './section-levels.ts';

/** Where an item that the intake makes goes, once nothing stops the intake. */
export type Placement =
  | {
      /** The item. */
      item: BinderItem;
      /** The item it goes under, last. */
      parent: BinderItem;
    }
  | {
      /** The item. */
      item: BinderItem;
      /** The item it goes beside. */
      beside: BinderItem;
      /** Which side of it. */
      zone: 'before' | 'after';
    };

/** A change to an item, once nothing stops the intake. */
export interface Change {
  item: BinderItem;
  /** Its new title, `''` for none. */
  title?: string;
  /** The ID of its new section type. */
  sectionType?: string;
}

/** What one file comes to. */
export interface FileItems {
  /** Each item's own Markdown, as blocks. */
  groups: { item: string; blocks: TextBlock[] }[];
  /** The items to make. */
  made: Placement[];
  /** The changes to items the binder holds. */
  changes: Change[];
  /** Why the file can't come in, each with the file's path. */
  problems: string[];
  /** What does not come in of a file that does, each with the file's path. */
  left: string[];
}

/** What the split of one file reads. */
export interface FileSplit {
  /** The file's text. */
  text: string;
  /** Its classification. */
  classified: ClassifiedFile;
  /** The item that the file belongs to. */
  item: BinderItem;
  /** Whether the project had the item before, so that only a rule gives it a section type. */
  isHeld: boolean;
  /** The custom field that holds each file's path, if one does. */
  field: string | undefined;
  /**
   * The binder ID that the item of each section takes, in order, then that of the front matter. An item
   * past them takes a new one.
   */
  ids: readonly string[];
  /** The format's raw markup style, if it has one. */
  rawStyle: string | undefined;
  /** How the compile writes text. */
  writing: CompileWriting;
  /** Ties an item that the intake makes to the file, with the title it takes, if any. */
  tie: (item: BinderItem, title: string | undefined) => void;
}

/** A new item with a binder ID that the caller gives, or with its own. */
export const withId = (item: BinderItem, id = item.id): BinderItem => ({ ...item, id });

/**
 * What a section gives its item: its title, where the layout writes one, and its section type. The
 * title comes after the one that a file's name gives, so it is the one the item keeps. An item that
 * the project had before takes the section type of a rule alone.
 */
function sectionChange(
  item: BinderItem,
  { title, sectionType }: ClassifiedSection,
  isHeld: boolean,
): Change {
  const isNew =
    sectionType.by === 'format' || (sectionType.by === 'layouts-alike' && !sectionType.isByPlace);
  const takes = sectionType.by === 'rules' || (isNew && !isHeld);
  return {
    item,
    ...(title === undefined ? {} : { title }),
    ...(takes ? { sectionType: sectionType.sectionType } : {}),
  };
}

/**
 * The line breaks after a section's own text that neither its layout nor the separator writes, where
 * the project can hold them. An empty paragraph holds one, but the compile can take it off the end of
 * a document. The space of the last paragraph holds them too. A section with none before the next one
 * keeps the usual space, so that a paragraph typed at its end stays apart from its text. Where a single
 * return goes between two sections, an empty line parts them, and the section holds its first line break.
 * Where the layout or the separator writes text after the section, it keeps the usual space too.
 */
function breaksAfter(
  { text, classified, writing }: FileSplit,
  { text: own, place }: ClassifiedSection,
  at: number,
): string | undefined {
  const after = text.slice(own!.end, place.end);
  if (/[^\n]/.test(after)) {
    return undefined;
  }
  const next = classified.sections[at + 1];
  const isLast = next === undefined;
  if (!isLast && writing.returnsAfterSpace && next.title === undefined) {
    return `${after}\n`;
  }
  const isHeld = writing.keepsReturns ? !isLast || !writing.trims : isLast || after !== '';
  return isHeld ? after : undefined;
}

/** The front matter that comes in: its text, and whether the first section takes it in. */
interface FrontText {
  text: string;
  isTaken: boolean;
}

/**
 * The front matter of a file as the project holds it. The first section takes it in, with each empty
 * line after it, so that the file is one page. Where a layout writes the title of that section, the
 * title would stand above the front matter, so an item of its own holds it. The separator after that
 * item writes the line break that ends the front matter.
 */
function frontText({ text, classified }: FileSplit): FrontText {
  const { end } = classified.frontMatter!.place;
  if (classified.sections[0]!.title) {
    return { text: text.slice(0, end).replace(/\n$/, ''), isTaken: false };
  }
  const after = text.slice(end);
  if (after.trim() === '') {
    // With no text after it, the front matter ends the file. The compile cuts the spaces of a line.
    return { text: text.slice(0, end) + '\n'.repeat(after.split('\n').length - 1), isTaken: true };
  }
  const { length } = /^\n*/.exec(after)![0];
  return { text: text.slice(0, end + length - 1), isTaken: true };
}

/** Why the label of a section's heading does not come in, where it has one that a link alone gives. */
const labelLeft = ({ label, title }: ClassifiedSection): string[] =>
  label === undefined
    ? []
    : [
        `The label [${label}] of the heading "${title}" does not come in, since the compile writes it for a document link alone. Link to its item with a document link.`,
      ];

/** The file's items, each section's and its front matter's, with each one's blocks. */
export function sectionItems(split: FileSplit): FileItems {
  const { text, classified, item, field } = split;
  const { sections, frontMatter } = classified;
  const inFile = (problem: string) => `${classified.file}: ${problem}`;
  const stops = [...classified.stops, ...notesWithNoPlace(text, classified.constructs)];
  const problems = stops.map(inFile);
  const result: FileItems = { groups: [], made: [], changes: [], problems, left: [] };
  if (result.problems.length > 0) {
    return result;
  }
  if (field === undefined && (sections.length > 1 || frontMatter !== undefined)) {
    result.problems.push(
      `${classified.file} holds more than one item's text. Give the custom field that holds each file's path, which ties each of its items to it.`,
    );
    return result;
  }
  // The front matter that the first section takes in, over its own text.
  const above: TextBlock[] = [];
  if (frontMatter !== undefined) {
    const style = split.rawStyle;
    if (style === undefined) {
      result.problems.push(
        `${classified.file}: its front matter can't come in, since the format has no raw markup style to write it as it stands.`,
      );
      return result;
    }
    const front = frontText(split);
    const blocks = rawParagraphs(front.text, style, split.writing);
    if (blocks === undefined) {
      result.problems.push(inFile(noLines(style)));
      return result;
    }
    if (front.isTaken) {
      above.push(...blocks);
    } else {
      const holder = withId(newBinderItem('Text'), split.ids[sections.length]);
      split.tie(holder, undefined);
      result.made.push({ item: holder, beside: item, zone: 'before' });
      const { sectionType } = frontMatter;
      if (sectionType !== undefined) {
        result.changes.push({ item: holder, sectionType });
      }
      result.groups.push({ item: holder.id, blocks });
    }
  }
  const nested = nestedSections(nestingLevels(sections), classified.landsAt);
  const holders: BinderItem[] = [];
  let last = item;
  for (const [at, section] of sections.entries()) {
    let holder = item;
    if (at > 0) {
      holder = withId(newBinderItem('Text'), split.ids[at]);
      split.tie(holder, section.title);
      const { under } = nested[at]!;
      if (under === undefined) {
        result.made.push({ item: holder, beside: last, zone: 'after' });
        last = holder;
      } else {
        result.made.push({ item: holder, parent: holders[under]! });
      }
    }
    holders.push(holder);
    result.changes.push(sectionChange(holder, section, at === 0 && split.isHeld));
    // A file with no stops has the place of each section's own text.
    const own = {
      place: section.text!,
      after: breaksAfter(split, section, at),
      out: section.out,
      isHeld: at === 0 && split.isHeld,
    };
    const read = classifiedBlocks(text, classified, own, split.writing);
    result.problems.push(...read.problems.map(inFile));
    result.left.push(...[...labelLeft(section), ...read.left].map(inFile));
    result.groups.push({
      item: holder.id,
      blocks: at === 0 ? [...above, ...read.blocks] : read.blocks,
    });
  }
  return result;
}
