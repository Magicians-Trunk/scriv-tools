/**
 * The style of each Markdown construct of a file, for the classification of a folder. The prefix
 * rules come first, by the longest text that starts the construct's line. Then the format runs in
 * reverse: the text steps run back, and a style takes each line that starts with the text it
 * writes before its own. A run of text inside a paragraph takes a character style where the text
 * that the style writes before and after its own stands around it. What is left takes the style
 * its Markdown means. A construct with no place in a project, and no rule, comes in as raw markup.
 */
import { isLanguage } from './fence-languages.ts';
import { tagConstructs } from './inline-tags.ts';
import { codeShape } from './fence-words.ts';
import type { AnswerAt } from './unsure-places.ts';
import type { List, PhrasingContent, RootContent } from 'mdast';
import { textStepsBack } from '../compile/text-steps-back.ts';
import type { TextStepName } from '../compile/text-steps.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ClassifyRules } from './classify-rules.ts';
import type { Opening } from './classify-steps.ts';
import { isByIndent, meantStyle } from './block-style.ts';
import type { CompileWriting } from './compile-writing.ts';
import { typedPlaces } from './typed-places.ts';
import {
  characterConstructs,
  inlineConstructs,
  lineOf,
  lineStart,
  placeOf,
} from './inline-constructs.ts';
import { movedBack, ownRange } from './own-range.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';
import { linesOfRun, openingAt, spacesStyle, withQuoteSpace } from './style-runs.ts';
import type { LostWords } from './split-lists.ts';
import { heldPlace } from './split-lists.ts';
import type { RawReason } from './raw-reasons.ts';
import type { RunLine, StyleRuns, Words } from './style-runs.ts';
import { prefixesOf, styleByRules } from './prefix-styles.ts';
import type { BetweenSections } from './written-separators.ts';
import type { LineStyle } from './prefix-styles.ts';

/** How a construct came to its style. */
export type ConstructStyle =
  | {
      /** The prefix rules that match its line with the longest text gave it, and all agree. */
      by: 'rules';
      /** The style's name. */
      style: string;
      /** The IDs of the rules. */
      rules: string[];
    }
  | {
      /** The text that a style of the format writes before its own starts its line. */
      by: 'format';
      /** The style's name. */
      style: string;
    }
  | {
      /** The style its Markdown means: none for a paragraph or a table, or a list with no style. */
      by: 'markdown';
      /** The style's name. */
      style?: string;
    }
  | {
      /** The construct has no place in a project, and no rule matches it, so it comes in as it stands. */
      by: 'raw';
      /** The format's raw markup style, which the compile writes as it stands. None when it has none. */
      style?: string;
    }
  | {
      /** The prefix rules that match its line with the longest text give different styles. */
      by: 'rules-disagree';
      /** The IDs of the rules. */
      rules: string[];
    };

/** One Markdown construct of a file: a block, a paragraph inside one, or a run of inline text. */
export interface ClassifiedConstruct {
  /** The Markdown node's type, such as `heading`, `paragraph`, `code`, `html` or `strong`. */
  kind: RootContent['type'] | PhrasingContent['type'];
  /** Where it is in the file, by character offset. */
  place: BlockPlace;
  /** Its style, and how it came to it. */
  style: ConstructStyle;
  /**
   * Where its own text starts in the file, after the text that its prefix rule matches, or that
   * its style writes before its own. None where its style came by no such text. A code block's
   * text stands on its fence line, which holds none of the code's own text.
   */
  textFrom?: number;
  /**
   * Where its own text ends in the file, before the text that its style writes after its own. None
   * where its style came by no such text, or where its text goes on past the construct.
   */
  textTo?: number;
  /** The marks of its style's bold or italics, which its own text stands between. */
  marker?: string;
  /**
   * The paragraphs after its first, each with its style and the place of its own text, where styles
   * write the text that starts its lines.
   */
  more?: RunLine[];
  /** Whether it goes on in the run of its style that a paragraph before it started. */
  continues?: true;
  /**
   * Whether it is raw markup only so that it stays apart from the text beside it, which a project
   * would join it to, such as a second list.
   */
  apart?: boolean;
  /** Why it comes in as raw markup, where it does. */
  why?: RawReason;
  /** Whether it is the start of a list item, which comes in as raw markup without the rest of its list. */
  isItem?: true;
  /** Whether it is the definition of a picture that a layout holds, which the compile writes for it. */
  byLayout?: boolean;
}

/** What the classification reads, the same for each file. */
export interface ClassifyReading {
  model: ScrivenerModel;
  rules: ClassifyRules;
  roles: StyleRoles;
  /** The text steps that run back, in order. */
  chain: TextStepName[];
  /** The paragraph styles that run back, by their text, the longest first. */
  openings: Opening[];
  /** The character styles that run back, by their text, the longest first. */
  characters: Opening[];
  rawStyle: string | undefined;
  /** Whether the compile escapes Markdown's punctuation in the text. */
  escapes: boolean;
  /** The styles whose bold or italic look the compile writes as marks around their text. */
  looksMarked: ReadonlySet<string>;
  /** The texts that the format can write between two sections. */
  separators: string[];
  /** The texts of each separator, and those that have another text at each place. */
  between: BetweenSections;
  /** The styles that the format writes text for. */
  marked: ReadonlySet<string>;
  /** How the compile writes text. */
  writing: CompileWriting;
  /** How many empty lines the space after new plain text comes to. */
  plainLines: number;
}

/**
 * The format's raw markup style: the first that the compile writes as it stands, with no text
 * around it, and that has no Markdown meaning of its own. One with space around its paragraphs holds
 * only some raw markup, so it comes after each one with none.
 */
export function rawStyleOf({ format }: ScrivenerModel): string | undefined {
  const meanings = [format.blockQuoteStyle, format.codeBlockStyle, format.codeSpanStyle];
  const names = [...format.styles].flatMap(([name, style]) =>
    style.rawMarkup &&
    !style.characterOnly &&
    !style.deleteText &&
    style.prefix === '' &&
    style.suffix === '' &&
    style.paraPrefix === '' &&
    !meanings.includes(name)
      ? [name]
      : [],
  );
  return names.find((name) => !spacesStyle(format, name)) ?? names[0];
}

/** What one file's constructs read from. */
export interface FileReading {
  reading: ClassifyReading;
  /** The Markdown after the front matter. */
  body: string;
  /** Whether the file is MDX. */
  isMdx: boolean;
  /** Where the body starts in the file. */
  from: number;
  /** The offset of each line's start in the body. */
  lineStarts: number[];
  /** Which section of the file a place in the body is in, by its number. */
  sectionAt: (place: number) => number;
  /** Where the last definition of each link by reference starts in the body, by its identifier. */
  definitions: ReadonlyMap<string | undefined, number>;
  /** Which item of the file a place in the body is in, by the number of its section. */
  itemAt: (place: number) => number;
  /**
   * The own text of the item that a place in the body is in, by its places in the body. The text that a
   * layout writes around it can be in one block with it.
   */
  textAt: (place: number) => BlockPlace;
  /** How many lines of the file stand before the body. */
  linesBefore: number;
  /** The level at which the item of its first section lands, where it is known. */
  landsAt?: number | undefined;
  /** The reading that a person chose for a place of the file. */
  answerAt: AnswerAt;
  /**
   * Takes each list that can be paragraphs in a style too, by its start in the file: its place, and
   * the style.
   */
  lists: Map<number, { place: BlockPlace; style: string }>;
}

/** A construct, and the IDs of the prefix rules whose text starts its line, which won or not. */
export interface FoundConstruct {
  construct: ClassifiedConstruct;
  matched: string[];
  /** Why the text that gave its style stays in it, for the review. */
  note?: string;
  /** Why the text that gave its style can't be told from its own, which stops the ingest. */
  stop?: string;
  /** Why the compile writes it otherwise, for the review. */
  otherwise?: string;
  /** What a project can't hold of the words of its items, where it is a list, by place in the body. */
  lost?: LostWords;
}

/** A construct of a block that the rules may style, and the prefix rules that match its line. */
export function found(read: FileReading, node: RootContent, line: LineStyle): FoundConstruct {
  const matched = prefixesOf(read.reading.rules, lineOf(read, node)).map(({ id }) => id);
  const { style, taken, ends, marker, note, stop } = line;
  const construct: ClassifiedConstruct = {
    kind: node.type,
    place: placeOf(node, read.from),
    style,
  };
  // A code block's text stands on the lines after its fence, so its fence line takes nothing off.
  if (node.type === 'code') {
    return { construct, matched };
  }
  const start = lineStart(read, node);
  return {
    construct: {
      ...construct,
      ...(taken === undefined ? {} : { textFrom: start + taken }),
      ...(ends === undefined ? {} : { textTo: start + ends }),
      ...(marker === undefined ? {} : { marker }),
    },
    matched,
    ...(note === undefined ? {} : { note }),
    ...(stop === undefined ? {} : { stop }),
  };
}

/** The style of one paragraph, heading or code block: by the rules, the format, or its Markdown. */
function blockStyle(
  reading: ClassifyReading,
  line: string,
  shape: BlockShape,
  inRun?: Opening,
): LineStyle {
  const byRules = styleByRules(reading, line);
  if (byRules) {
    return byRules;
  }
  const spaced = shape.kind === 'quote' ? withQuoteSpace(line) : line;
  const opening = inRun ?? openingAt(reading, textStepsBack(spaced, reading.chain, reading.model));
  if (opening && !isByIndent(shape, opening.style, reading.roles)) {
    const style: ConstructStyle = { by: 'format', style: opening.style };
    const range = movedBack(ownRange(reading, spaced, opening), spaced.length - line.length);
    return range.taken === undefined
      ? {
          style,
          stop: `A replacement runs across the end of "${opening.text}", which the style ${opening.style} writes, in "${line}". So the ingest can't tell that text from the paragraph's own.`,
        }
      : { style, ...range, ...(opening.marker === undefined ? {} : { marker: opening.marker }) };
  }
  return meantLine(reading, shape);
}

/** The style that a shape of Markdown means. */
function meantLine({ roles }: ClassifyReading, shape: BlockShape): LineStyle {
  const style = meantStyle(shape, roles);
  return { style: { by: 'markdown', ...(style === undefined ? {} : { style }) } };
}

/**
 * The paragraphs after the first in one paragraph of Markdown, where the format gives its style by
 * text that has no marks of bold or italics.
 */
function withLines(
  read: FileReading,
  node: Words,
  construct: ClassifiedConstruct,
): ClassifiedConstruct {
  const { style, place, textFrom } = construct;
  if (textFrom === undefined || !('style' in style)) {
    return construct;
  }
  // The style writes text before its own, since that text went.
  const opening = read.reading.openings.find((each) => each.style === style.style)!;
  if (opening.marker !== undefined) {
    return construct;
  }
  const { end, more } = linesOfRun(read, node, opening, { start: textFrom, end: place.end });
  return more.length === 0 ? construct : { ...construct, textTo: end, more };
}

/**
 * A paragraph or heading of a shape, and the inline constructs in it. Without runs, no text of a
 * style in the format counts, and only a prefix rule gives it another style than its shape means.
 */
function paragraphConstructs(
  read: FileReading,
  node: Words,
  shape: BlockShape,
  runs?: StyleRuns,
): FoundConstruct[] {
  const part = runs?.get(node);
  const text = lineOf(read, node);
  const line = runs
    ? blockStyle(read.reading, text, shape, part?.opening)
    : (styleByRules(read.reading, text) ?? meantLine(read.reading, shape));
  const styled = found(read, node, line);
  // Text that covers only a part of a list item's mark is no style's: Markdown reads the mark.
  const isMark =
    shape.kind === 'list' && (styled.construct.textFrom ?? Infinity) < styled.construct.place.start;
  const own = isMark ? found(read, node, meantLine(read.reading, shape)) : styled;
  const { textFrom = 0 } = own.construct;
  // Bold or italics that start in the text before the paragraph's own are its style's.
  const isStyles = ({ construct: { place } }: FoundConstruct) =>
    place.start < textFrom && place.end > textFrom;
  const construct = {
    ...withLines(read, node, own.construct),
    ...(part?.continues ? { continues: true as const } : {}),
  };
  const inStyles = characterConstructs(read, node);
  const places = inStyles.map(({ construct: { place } }) => ({
    start: place.start - read.from,
    end: place.end - read.from,
  }));
  const characters = [...inStyles, ...tagConstructs(read, node.children, places)].toSorted(
    (a, b) => a.construct.place.start - b.construct.place.start,
  );
  // The marks in text that a style keeps as typed mean nothing there.
  const typed = typedPlaces(
    [construct, ...characters.map((each) => each.construct)],
    read.reading.writing,
    'own',
  );
  const isTyped = ({ construct: { place } }: FoundConstruct) =>
    typed.some((each) => place.start >= each.start && place.end <= each.end);
  return [
    { ...own, construct },
    ...inlineConstructs(read, node.children).filter((each) => !isStyles(each) && !isTyped(each)),
    ...characters,
  ];
}

/** The paragraphs of a list, each at its level, and those of the lists inside it. */
function listConstructs(
  read: FileReading,
  list: List,
  level: number,
  runs?: StyleRuns,
): FoundConstruct[] {
  const shape: BlockShape = { kind: 'list', ordered: list.ordered === true, level };
  const constructs: FoundConstruct[] = [];
  // An import reads only paragraphs and lists in a list item, so nothing else is here.
  for (const child of list.children.flatMap(({ children }) => children)) {
    switch (child.type) {
      case 'list':
        constructs.push(...listConstructs(read, child, level + 1, runs));
        break;
      case 'paragraph':
        constructs.push(...paragraphConstructs(read, child, shape, runs));
        break;
    }
  }
  return constructs;
}

/**
 * The constructs of a list whose marks are Markdown's own, whatever the styles of the format write. A
 * list with no text has no paragraph, so it is one construct in the style of its items.
 */
export function plainListConstructs(read: FileReading, list: List): FoundConstruct[] {
  const constructs = listConstructs(read, list, 0);
  const shape: BlockShape = { kind: 'list', ordered: list.ordered === true, level: 0 };
  return constructs.length > 0 ? constructs : [found(read, list, meantLine(read.reading, shape))];
}

/** The constructs of a top-level block that has a place in a project. */
export function blockConstructs(
  read: FileReading,
  node: RootContent,
  runs: StyleRuns,
): FoundConstruct[] {
  const held = heldPlace(node);
  const inList = held === undefined ? {} : { inList: held.level };
  switch (node.type) {
    case 'heading':
      return paragraphConstructs(read, node, { kind: 'heading', depth: node.depth }, runs);
    case 'paragraph':
      return paragraphConstructs(read, node, { kind: 'paragraph', ...inList }, runs);
    case 'blockquote':
      // An import reads only paragraphs in a quote, so nothing else is here.
      return node.children
        .filter((child) => child.type === 'paragraph')
        .flatMap((child) => paragraphConstructs(read, child, { kind: 'quote', ...inList }, runs));
    case 'list':
      return listConstructs(read, node, 0, runs);
    case 'code': {
      const shape = { ...codeShape(node, isLanguage), ...inList };
      return [found(read, node, blockStyle(read.reading, lineOf(read, node), shape))];
    }
    case 'table':
      return [
        {
          construct: {
            kind: node.type,
            place: placeOf(node, read.from),
            style: { by: 'markdown' },
          },
          matched: [],
        },
        ...tagConstructs(read, node.children),
      ];
    default:
      return [];
  }
}
