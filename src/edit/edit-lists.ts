/** Lists in a document: how one starts, how an item joins one, and how one numbers. */
import type { DocumentText } from '../document/document.ts';
import type { Paragraph } from './edit-markers.ts';
import { writesNumber } from '../document/grouping.ts';
import { A_CODE, ALPHABET_LETTERS } from '../document/numbering.ts';
import type { CharacterFormat, ListLevel, ParagraphFormat } from '../rtf/rich-text.ts';
import { NO_WAY_PAST, UnsupportedError } from '../project/unsupported.ts';

/** What a list item is: whether its level numbers, how deep it sits, and where its list starts. */
export interface ListShape {
  /** Whether the item's level numbers its items. */
  ordered: boolean;
  /** How deep the item sits, from 0. */
  level: number;
  /** The number of the item, where it is the first of its numbered list and its number is not 1. */
  start?: number;
}

/** Bullets Scrivener names in a list's marker, and the character each draws. */
const BULLETS: Record<string, string> = {
  disc: '•',
  circle: '◦',
  square: '▪',
  hyphen: '⁃',
  diamond: '◆',
  check: '✓',
};
/** The list table's bullet format (`\levelnfc23`). */
const BULLET_FORMAT = 23;

/** How far in each list level sits, in twips: half an inch, as Scrivener sets each level out. */
export const LEVEL_INDENT = 720;

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

function roman(number: number): string {
  let left = number;
  let written = '';
  for (const [value, letters] of ROMAN) {
    while (left >= value) {
      written += letters;
      left -= value;
    }
  }
  return written;
}

/** Letters as a list counts them: a to z, then aa, ab. */
function alphabetic(number: number): string {
  const rest = Math.floor((number - 1) / ALPHABET_LETTERS);
  const letter = String.fromCharCode(A_CODE + ((number - 1) % ALPHABET_LETTERS));
  return rest > 0 ? alphabetic(rest) + letter : letter;
}

/** Each number format this can write, by its `\levelnfc` and by the name a marker gives it. */
const NUMBERS = [
  { name: 'decimal', format: 0, write: String },
  { name: 'upper-roman', format: 1, write: (n: number) => roman(n).toUpperCase() },
  { name: 'lower-roman', format: 2, write: roman },
  { name: 'upper-alpha', format: 3, write: (n: number) => alphabetic(n).toUpperCase() },
  { name: 'lower-alpha', format: 4, write: alphabetic },
];

/** A marker as Scrivener writes one: text, `{name}`, text. */
const MARKER = /^(?<before>[^{]*)\{(?<name>[^}]+)\}(?<after>.*)$/;

/** Which kind of list a marker is, when it is one this can write. */
export function listKind(marker: string): 'bullet' | 'numbered' | undefined {
  const name = MARKER.exec(marker)?.groups?.name ?? '';
  if (BULLETS[name] !== undefined) {
    return 'bullet';
  }
  return NUMBERS.some((number) => number.name === name) ? 'numbered' : undefined;
}

/** A list level as Scrivener writes one, from its marker, for a list and a depth. */
function listLevel(marker: string, list: number, depth: number, startAt = 1): ListLevel {
  const { before = '', name = '', after = '' } = MARKER.exec(marker)?.groups ?? {};
  const bullet = BULLETS[name];
  const number = NUMBERS.find((each) => each.name === name);
  if (bullet === undefined && !number) {
    throw new UnsupportedError(`a list marked ${marker}`, NO_WAY_PAST);
  }
  const numberFormat = number?.format ?? BULLET_FORMAT;
  const middle = bullet ?? { level: depth };
  const left = LEVEL_INDENT * (depth + 1);
  return {
    numberFormat,
    numberFormatN: numberFormat,
    justification: 0,
    justificationN: 0,
    follow: 0,
    startAt,
    space: 360,
    indent: 0,
    marker,
    text: {
      templateId: (list - 1) * 100 + depth + 1,
      parts: [before, middle, after].filter((part) => part !== ''),
    },
    firstIndent: -360,
    leftIndent: left,
    lineIndent: left,
  };
}

/** A list item's marker: what its level writes for its number, between tabs. */
function itemMarker(level: ListLevel, number: number, format: CharacterFormat) {
  const write = NUMBERS.find((each) => each.format === level.numberFormat)?.write ?? String;
  const written = level.text.parts.map((part) => (typeof part === 'string' ? part : write(number)));
  return [{ text: `\t${written.join('')}\t`, format }];
}

/** Adds a new list to the document, with no level, and gives the override that names it. */
function addList(document: DocumentText): number {
  const id = Math.max(0, ...document.lists.map((list) => list.id)) + 1;
  const override = Math.max(0, ...document.listOverrides.map((entry) => entry.override)) + 1;
  document.lists.push({ id, templateId: id, hybrid: true, name: '', levels: [] });
  document.listOverrides.push({ listId: id, count: 0, override });
  return override;
}

/** The list an override names, where the document has it. */
function listNamed(document: DocumentText, override: number) {
  const entry = document.listOverrides.find((each) => each.override === override);
  return document.lists.find(({ id }) => id === entry?.listId);
}

/** The number that a level of a list starts at, 1 where it says none. */
const startOf = ({ startAt = 1 }: ListLevel): number => startAt;

/**
 * The number that each item takes which starts a numbered list, where it is not 1: the first item at
 * its level of a list, and the first after an item above it.
 */
export function listStarts(document: DocumentText): ReadonlyMap<Paragraph, number> {
  const starts = new Map<Paragraph, number>();
  /** The levels of each list that have an item, from the outer one. */
  const counted = new Map<number, boolean[]>();
  for (const item of document.paragraphs) {
    const { list } = item.format;
    if (!list || !item.marker) {
      continue;
    }
    const levels = counted.get(list.override) ?? [];
    levels.length = Math.min(levels.length, list.level + 1);
    const level = listNamed(document, list.override)?.levels[list.level];
    if (!levels[list.level] && level && writesNumber(level) && startOf(level) !== 1) {
      starts.set(item, startOf(level));
    }
    levels[list.level] = true;
    counted.set(list.override, levels);
  }
  return starts;
}

/** What a paragraph is as a list item, when it is one its document's lists define. */
export function listShape(
  document: DocumentText,
  paragraph: Paragraph,
  starts: ReadonlyMap<Paragraph, number> = listStarts(document),
): ListShape | undefined {
  const { list } = paragraph.format;
  const levels = list && listNamed(document, list.override)?.levels;
  const top = levels?.[0];
  if (!list || !top) {
    return undefined;
  }
  const start = starts.get(paragraph);
  return {
    ordered: writesNumber(levels[list.level] ?? top),
    level: list.level,
    ...(start === undefined ? {} : { start }),
  };
}

/** A list of a document, by its override. */
interface ListOfDocument {
  document: DocumentText;
  override: number;
}

/** Whether two lists count their items alike: each level that both have numbers in both, from one start. */
export function countAlike(one: ListOfDocument, other: ListOfDocument): boolean {
  const levels = listNamed(one.document, one.override)?.levels ?? [];
  const others = listNamed(other.document, other.override)?.levels ?? [];
  return levels.slice(0, others.length).every((level, at) => {
    const beside = others[at]!;
    const [numbers, besideNumbers] = [writesNumber(level), writesNumber(beside)];
    return numbers === besideNumbers && (!numbers || startOf(level) === startOf(beside));
  });
}

/** The markers of a level that no style names: a number, or a bullet as Scrivener's editor adds one. */
const LEVEL_MARKERS = { numbered: '{decimal}.', bullet: '{hyphen}' } as const;

/**
 * Whether an item joins the list of the one beside it: that list has its level in the same kind, or no
 * level so deep, and the item starts no list of its own.
 */
export function joinsList(
  document: DocumentText,
  beside: Paragraph,
  { ordered, level, start }: ListShape,
): boolean {
  const { list } = beside.format;
  const levels = list && listNamed(document, list.override)?.levels;
  if (!levels) {
    return false;
  }
  const own = levels[level];
  if (own === undefined) {
    return true;
  }
  // The first item under another one starts where its level does, and each later one goes on.
  const isFirst = level > list.level;
  return (
    writesNumber(own) === ordered && (isFirst ? startOf(own) === (start ?? 1) : start === undefined)
  );
}

/**
 * Whether the list of the item after a new one starts at the new one's number, or at 1 where that names
 * none, so that the new one can start it.
 */
export function startsAlike(
  document: DocumentText,
  { format }: Paragraph,
  { ordered, level, start = 1 }: ListShape,
): boolean {
  const own = format.list && listNamed(document, format.list.override)?.levels[level];
  return !ordered || (own ? startOf(own) : 1) === start;
}

/** How a list item at a depth lays out, as Scrivener sets each level out. */
function levelFormat(level: number): ParagraphFormat {
  const left = LEVEL_INDENT * (level + 1);
  return {
    tabs: [{ position: left - 500 }, { position: left }],
    defaultTab: 720,
    leftIndent: left,
    firstIndent: -left,
    naturalDirection: true,
    tightenFactor: 0,
  };
}

/**
 * Makes a paragraph a list item: of the list beside it when there is one, else of a new list. A level
 * of the item that the list does not have yet numbers where the item does. A level above it numbers where
 * the list numbers, else it is a hyphen, as Scrivener's editor adds one.
 */
export function makeListItem(
  document: DocumentText,
  paragraph: Paragraph,
  marker: string,
  beside: Paragraph | undefined,
  character: CharacterFormat,
  { level, ordered, start }: Partial<ListShape> & Pick<ListShape, 'level'>,
): void {
  const override = beside?.format.list?.override ?? addList(document);
  const list = listNamed(document, override)!;
  const above = listKind(marker) === 'numbered' ? marker : LEVEL_MARKERS.bullet;
  while (list.levels.length <= level) {
    const depth = list.levels.length;
    const isOwn = depth === level;
    const own = ordered ? LEVEL_MARKERS.numbered : LEVEL_MARKERS.bullet;
    const inner = isOwn ? own : above;
    const written = isOwn && depth === 0 ? marker : inner;
    list.levels.push(listLevel(written, list.id, depth, isOwn ? start : 1));
  }
  // An item at the level of the one beside it takes that one's layout, and its marker too. Any
  // other takes the layout that Scrivener gives its level.
  const alike = beside?.format.list?.level === level ? beside : undefined;
  paragraph.format = alike
    ? structuredClone(alike.format)
    : { ...paragraph.format, ...levelFormat(level), list: { override, level } };
  const [lead] = alike?.marker ?? [];
  paragraph.marker = itemMarker(list.levels[level]!, 1, lead?.format ?? character);
  if (alike?.form?.bytes) {
    paragraph.form = { bytes: true };
  }
}

/**
 * Numbers a list in order: each level counts on, and starts over under the level above. An item
 * of `drawn` takes its marker as the list draws its level, numbered or not.
 */
function renumber(document: DocumentText, override: number, drawn: Set<Paragraph>): void {
  const { levels } = listNamed(document, override)!;
  const counts: number[] = [];
  for (const item of document.paragraphs) {
    const [first] = item.marker ?? [];
    const { list } = item.format;
    if (!first || list?.override !== override) {
      continue;
    }
    const level = levels[list.level];
    if (!level) {
      continue;
    }
    counts.length = list.level + 1;
    const count = (counts[list.level] ?? (level.startAt ?? 1) - 1) + 1;
    counts[list.level] = count;
    if (writesNumber(level) || drawn.has(item)) {
      item.marker = itemMarker(level, count, first.format);
    }
  }
}

/**
 * Numbers again the lists these paragraphs are in, which an add or a remove of them changed.
 *
 * @param document - The document.
 * @param paragraphs - The paragraphs added or removed.
 * @param drawn - Items that came from another version of a list, which take their markers as the
 *   document's list draws them.
 */
export function renumberLists(
  document: DocumentText,
  paragraphs: Paragraph[],
  drawn = new Set<Paragraph>(),
): void {
  const overrides = new Set(paragraphs.map(({ format }) => format.list?.override));
  for (const override of overrides) {
    if (override !== undefined) {
      renumber(document, override, drawn);
    }
  }
}

/** The list overrides a document's paragraphs name. */
export const listsUsed = (document: DocumentText) =>
  new Set(document.paragraphs.flatMap(({ format }) => format.list?.override ?? []));

/**
 * Takes out of the document's header the lists an edit left with no item: each override of `used`
 * no paragraph names any more, and the list it named, once no override names it any more.
 */
export function dropListsLeft(document: DocumentText, used: Set<number>): void {
  const now = listsUsed(document);
  const gone = document.listOverrides.filter(
    ({ override }) => used.has(override) && !now.has(override),
  );
  if (gone.length === 0) {
    return;
  }
  document.listOverrides = document.listOverrides.filter((entry) => !gone.includes(entry));
  const named = new Set(document.listOverrides.map(({ listId }) => listId));
  const left = new Set(gone.flatMap(({ listId }) => (named.has(listId) ? [] : [listId])));
  document.lists = document.lists.filter(({ id }) => !left.has(id));
}
