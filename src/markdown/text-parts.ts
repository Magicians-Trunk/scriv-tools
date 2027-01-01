/**
 * Texts that a compile writes around what is not known, such as an item's title, as typed parts, and
 * the places in a text where a row of parts stands. A table says of each part and place, once,
 * whether the rest stands from there. So the work grows with the parts and the text, however many
 * ways the parts could share the text between them.
 */

/** One part of a text. */
export type TextPart =
  /** Text as it stands. */
  | { kind: 'text'; text: string; name?: string }
  /** Any text on its line, as short as it can be. */
  | { kind: 'line'; name?: string }
  /** Some characters of a kind, as many as there can be. */
  | { kind: 'some'; of: CharacterKind; name?: string }
  /** The first of some ways that stands. */
  | { kind: 'either'; ways: readonly (readonly TextPart[])[] };

/** Which characters a run holds. */
type CharacterKind = 'hashes' | 'digits' | 'name';

/** Whether a character is of each kind. A name in brackets holds any but the one that closes it. */
const IS_OF: Record<CharacterKind, (char: string) => boolean> = {
  hashes: (char) => char === '#',
  digits: (char) => char >= '0' && char <= '9',
  name: (char) => char !== ']' && char !== '\n',
};

/** A place in a text, from its start to its end. */
export interface PartPlace {
  start: number;
  end: number;
}

/** Whether some parts may end at a place. */
export type CanEnd = (at: number) => boolean;

/** A part in a table, with the steps that can come after it. */
interface Step {
  part: Exclude<TextPart, { kind: 'either' }> | undefined;
  /** The steps after it, the first choice first. A step with no part goes on to one of them. */
  next: readonly number[];
}

/** Parts as steps, each after all the steps that can follow it. The last is the first of the parts. */
export interface Steps {
  steps: readonly Step[];
  parts: readonly TextPart[];
}

/** The step where the parts end. */
const END = 0;

/** Puts parts before a step, and gives the first step of them. */
function putBefore(steps: Step[], parts: readonly TextPart[], after: number): number {
  let next = after;
  for (const part of parts.toReversed()) {
    const step: Step =
      part.kind === 'either'
        ? { part: undefined, next: part.ways.map((way) => putBefore(steps, way, next)) }
        : { part, next: [next] };
    next = steps.push(step) - 1;
  }
  return next;
}

/** Parts as the steps of a table. */
export function stepsOf(parts: readonly TextPart[]): Steps {
  const steps: Step[] = [{ part: undefined, next: [] }];
  const first = putBefore(steps, parts, END);
  return { steps: [...steps, { part: undefined, next: [first] }], parts };
}

/** What a table says of one place: each step from which the rest of the parts stands. */
type Row = Uint8Array;

/** The rows of a table, by their places. */
type Rows = (at: number) => Row | undefined;

/** Whether a step's part can take the character at a place, and go on. */
function takes(part: Step['part'], text: string, at: number): boolean {
  if (part === undefined || part.kind === 'text' || at >= text.length) {
    return false;
  }
  return part.kind === 'line' ? text[at] !== '\n' : IS_OF[part.of](text[at]!);
}

/** The row of a place, from the rows after it. */
function rowAt({ steps }: Steps, text: string, at: number, isEnd: boolean, rows: Rows): Row {
  const row: Row = new Uint8Array(steps.length);
  const stands = (place: number, step: number) => (place === at ? row : rows(place))?.[step] === 1;
  row[END] = Number(isEnd);
  for (let step = 1; step < steps.length; step += 1) {
    const { part, next } = steps[step]!;
    const [after] = next;
    let found: boolean;
    if (part === undefined) {
      found = next.some((each) => row[each] === 1);
    } else if (part.kind === 'text') {
      found = stands(at + part.text.length, after!) && text.startsWith(part.text, at);
    } else {
      const goesOn = takes(part, text, at);
      const canStop = part.kind === 'line' ? stands(at, after!) : goesOn && stands(at + 1, after!);
      found = canStop || (goesOn && stands(at + 1, step));
    }
    row[step] = Number(found);
  }
  return row;
}

/** Whether the parts stand from a place, by its row. */
const standsBy = (row: Row) => row.at(-1) === 1;

/** The end of a run of characters that a part can take, from a place. */
function runEnd(part: Step['part'], text: string, from: number): number {
  let at = from;
  while (takes(part, text, at)) {
    at += 1;
  }
  return at;
}

/** The last place that some parts can reach from a place, which can be after the text's end. */
export function farthest(parts: readonly TextPart[], text: string, from: number): number {
  return parts.reduce((at, part) => {
    if (part.kind === 'text') {
      return at + part.text.length;
    }
    return part.kind === 'either'
      ? Math.max(...part.ways.map((way) => farthest(way, text, at)))
      : runEnd(part, text, at);
  }, from);
}

/** The first place that some parts can start at to end at a place or after it. */
function earliest(parts: readonly TextPart[], text: string, to: number): number {
  return parts.reduceRight((from, part) => {
    if (part.kind === 'text') {
      return from - part.text.length;
    }
    if (part.kind === 'either') {
      return Math.min(...part.ways.map((way) => earliest(way, text, from)));
    }
    let at = from;
    while (at > 0 && takes(part, text, at - 1)) {
      at -= 1;
    }
    return at;
  }, to);
}

/** Where each part with a name stands. */
export type NamedPlaces = Partial<Record<string, PartPlace>>;

/**
 * Where parts stand in a text from a place. Of the ways that they can, it is the one that the first
 * parts choose: each line as short as it can be, each run as long, and the first way of each choice.
 *
 * @param given - The parts.
 * @param text - The text.
 * @param from - Where the first part starts.
 * @param canEnd - Whether the last part may end at a place.
 * @returns Where the parts end, and the places of those with a name. None where they do not stand.
 */
export function partsAt(
  given: Steps,
  text: string,
  from: number,
  canEnd: CanEnd,
): { end: number; places: NamedPlaces } | undefined {
  const { steps } = given;
  const last = Math.min(text.length, farthest(given.parts, text, from));
  const table: Row[] = [];
  const rows: Rows = (at) => table[last - at];
  for (let at = last; at >= from; at -= 1) {
    table.push(rowAt(given, text, at, canEnd(at), rows));
  }
  if (!standsBy(rows(from)!)) {
    return undefined;
  }
  const places: NamedPlaces = {};
  let at = from;
  let step = steps.length - 1;
  while (step !== END) {
    const { part, next } = steps[step]!;
    const start = at;
    if (part === undefined) {
      step = next.find((each) => rows(at)![each] === 1)!;
      continue;
    }
    const [after] = next;
    if (part.kind === 'text') {
      at += part.text.length;
    } else if (part.kind === 'line') {
      while (rows(at)![after!] !== 1) {
        at += 1;
      }
    } else {
      at = runEnd(part, text, at);
      while (rows(at)?.[after!] !== 1) {
        at -= 1;
      }
    }
    if (part.name !== undefined) {
      places[part.name] = { start, end: at };
    }
    step = after!;
  }
  return { end: at, places };
}

/** Some places in a text. */
export interface Places {
  has: CanEnd;
  /** The first of them at or after a place. */
  from: (at: number) => number | undefined;
  first: number | undefined;
  last: number | undefined;
}

/** Places, given from the last to the first. */
function placesOf(backwards: readonly number[]): Places {
  const places = backwards.toReversed();
  const held = new Set(places);
  const from = (at: number) => {
    let low = 0;
    let high = places.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      [low, high] = places[middle]! < at ? [middle + 1, high] : [low, middle];
    }
    return places[low];
  };
  return { has: (at) => held.has(at), from, first: places[0], last: places.at(-1) };
}

/** Each place where parts stand up to one of some places. */
export function startsOf(given: Steps, text: string, ends: Places): Places {
  if (ends.first === undefined) {
    return ends;
  }
  const { last } = ends;
  const table: Row[] = [];
  const rows: Rows = (at) => table[last! - at];
  const lowest = Math.max(0, earliest(given.parts, text, ends.first));
  const found: number[] = [];
  for (let at = last!; at >= lowest; at -= 1) {
    const row = rowAt(given, text, at, ends.has(at), rows);
    table.push(row);
    if (standsBy(row)) {
      found.push(at);
    }
  }
  return placesOf(found);
}

/** The end of a text, and each place before the line breaks that end it. */
export function lineBreaksEnd(text: string): Places {
  const found = [text.length];
  while (text[found.at(-1)! - 1] === '\n') {
    found.push(found.at(-1)! - 1);
  }
  return placesOf(found);
}

/** The end of a text alone. */
export const textEnd = (text: string): Places => placesOf([text.length]);

/** Places, with each one before the line breaks that stand before one of them. */
export function withBreaksBefore(text: string, places: Places): Places {
  const found: number[] = [];
  for (let at = places.last ?? -1; at >= 0; at -= 1) {
    const isBreak = text[at] === '\n' && found.at(-1) === at + 1;
    if (places.has(at) || isBreak) {
      found.push(at);
    } else if (at < places.first!) {
      break;
    }
  }
  return placesOf(found);
}

/**
 * Each place from which a run of closings stands up to one of some places: any number of them, in any
 * order, each after any line breaks. A run of none stands at each of the places.
 *
 * @param closings - The parts of each closing.
 * @param text - The text.
 * @param ends - The places, side by side.
 */
export function runsBefore(closings: readonly Steps[], text: string, ends: Places): Places {
  if (closings.length === 0) {
    return ends;
  }
  const { last } = ends;
  const tables = closings.map((given) => ({ given, table: [] as Row[] }));
  const found: number[] = [];
  /** Whether a closing stands at the place after, with or without line breaks before it. */
  let closes = false;
  // The first place that a closing can start at, to end at the last place found or after it.
  let lowest = Infinity;
  for (let at = last!; at >= 0; at -= 1) {
    const isEnd = ends.has(at);
    const put = (canEnd: boolean) =>
      tables.map(({ given, table }) => {
        const row = rowAt(given, text, at, canEnd, (place) => table[last! - place]);
        table[last! - at] = row;
        return standsBy(row);
      });
    closes = put(isEnd).some(Boolean) || (closes && text[at] === '\n');
    if (closes || isEnd) {
      found.push(at);
      if (!isEnd) {
        // A run stands here too, so a closing before this place can end here.
        put(true);
      }
    } else {
      // Each line is read back once, however many places on it are found.
      if (at <= lowest) {
        lowest = Math.min(...closings.map(({ parts }) => earliest(parts, text, found.at(-1)!)));
      }
      if (at <= lowest) {
        break;
      }
    }
  }
  return placesOf(found);
}
