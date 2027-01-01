/**
 * Selectors: what names items in a project, and the text inside them. Nothing here knows any one
 * project: fields and titles are the caller's.
 */
import type { BinderItem } from './binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { headingTagOf, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { adaptiveTitleAsync, flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** A selector as written, as `parseSelector` read it. */
export interface WrittenSelector {
  /** Its source text, as in `id:A`. An error names the selector by it. */
  written?: string;
}

/** Names items: by binder ID, by binder path, or by a custom field's value. */
export type ItemSelector = WrittenSelector &
  (
    | {
        /** Names the item with this binder ID. */
        kind: 'id';
        /** The item's binder ID. */
        id: string;
      }
    | {
        /** Names the items at this binder path. */
        kind: 'path';
        /** Binder titles from the top, joined by `/`, as in `Draft/Chapter 1`. */
        path: string;
      }
    | {
        /** Names the items whose custom field holds this value. */
        kind: 'field';
        /** The custom field's ID. */
        field: string;
        /** The value it holds, matched whole. */
        value: string;
      }
  );

/** Narrows to text inside items: a section by its heading, or paragraphs that hold some text. */
export type TextSelector = WrittenSelector &
  (
    | {
        /** Names a section: a heading and what follows it up to the next of its level or higher. */
        kind: 'heading';
        /** The heading's text, matched whole. */
        text: string;
      }
    | {
        /** Names each paragraph that holds this text. */
        kind: 'text';
        /** The text to look for, anywhere in a paragraph. */
        text: string;
      }
  );

/** A selector as `parseSelector` reads it: the items it names, and the text inside them. */
export interface Selector {
  /** The items. Every item in the project if left out, which only a text form alone leaves out. */
  items?: ItemSelector;
  /** The text inside them. All of it if left out. */
  within?: TextSelector;
}

/** Paragraphs in an item's text: from `first`, `count` of them. */
export interface TextPlace {
  /** The item whose text holds them. */
  item: BinderItem;
  /** The first paragraph's place in the item's text, from 0. */
  first: number;
  /** How many paragraphs, from `first`. */
  count: number;
}

/** A selector that the parser cannot read, names nothing, or names an item its option does not take. */
export class SelectorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SelectorError';
  }
}

/** A selector that names nothing: no item, heading or text in the project matches it. */
export class NoMatchError extends SelectorError {}

/** That a selector names nothing: by the text it came from, or by its fields when code makes it. */
const nothingMatches = (selector: ItemSelector | TextSelector) =>
  new NoMatchError(`Nothing matches ${selector.written ?? JSON.stringify(selector)}`);

/** The form before a selector's first `:`, and what follows it. */
function parts(selector: string): [string, string] {
  const colon = selector.indexOf(':');
  if (colon < 0) {
    throw new SelectorError(
      `Not a selector: "${selector}". To name an item by its ID, give id:${selector}.`,
    );
  }
  return [selector.slice(0, colon), selector.slice(colon + 1)];
}

function parseItems(selector: string): ItemSelector {
  const [form, value] = parts(selector);
  if (form === 'id') {
    return { kind: 'id', id: value, written: selector };
  }
  if (form === 'path') {
    return { kind: 'path', path: value, written: selector };
  }
  const equals = value.indexOf('=');
  if (form === 'field' && equals > 0) {
    const [field, held] = [value.slice(0, equals), value.slice(equals + 1)];
    return { kind: 'field', field, value: held, written: selector };
  }
  throw new SelectorError(`Not a selector of items: "${selector}"`);
}

/** The forms that narrow to text inside items. */
const TEXT_FORMS = new Set<string>(['heading', 'text'] satisfies TextSelector['kind'][]);

/** Whether a selector part is a text form. One that is no selector at all stops. */
const isText = (selector: string) => TEXT_FORMS.has(parts(selector)[0]);

function parseWithin(selector: string): TextSelector {
  const [form, text] = parts(selector);
  if (form === 'heading' || form === 'text') {
    return { kind: form, text, written: selector };
  }
  throw new SelectorError(`Not a selector of text: "${selector}"`);
}

/** How many parts a selector has at most: one item form, then one text form. */
export const SELECTOR_WORDS = 2;

/**
 * How a part of a selector starts: the name of a form, then `:`. It takes a name that is no form
 * too, so that a form with a typing error reads as a wrong selector. The letter of a Windows drive
 * is no name.
 */
export const SELECTOR_FORM = /^[a-z]{2,}:/i;

/**
 * Reads a selector as written: `id:`, `path:` or `field:<id>=<value>`, then `heading:` or `text:`.
 * A text form alone names text anywhere in the project.
 *
 * @param words - The selector's parts: one item form, then at most one text form, or one text form.
 * @returns The selector.
 * @throws {@link SelectorError} When a part is not a selector, or there are too many or none.
 *
 * @example
 * ```ts
 * parseSelector(['path:Draft/Chapter 1', 'heading:Setup']);
 * // { items: { kind: 'path', path: 'Draft/Chapter 1', written: 'path:Draft/Chapter 1' },
 * //   within: { kind: 'heading', text: 'Setup', written: 'heading:Setup' } }
 * ```
 */
export function parseSelector(words: readonly string[]): Selector {
  const [items, within] = words;
  if (items === undefined || words.length > SELECTOR_WORDS) {
    throw new SelectorError(
      'A selector is one item form, then at most one text form, or one text form alone.',
    );
  }
  if (within === undefined && isText(items)) {
    return { within: parseWithin(items) };
  }
  const selector: Selector = { items: parseItems(items) };
  if (within !== undefined) {
    selector.within = parseWithin(within);
  }
  return selector;
}

/** The items at a path below these: a title may hold a `/`, so each matches whole. */
async function atPath(
  items: BinderItem[],
  path: string,
  documents: DocumentReads,
): Promise<BinderItem[]> {
  const found: BinderItem[] = [];
  for (const item of items) {
    const title = await adaptiveTitleAsync(item, documents);
    if (path === title) {
      found.push(item);
    } else if (path.startsWith(`${title}/`)) {
      found.push(...(await atPath(item.children, path.slice(title.length + 1), documents)));
    }
  }
  return found;
}

/**
 * The items a selector names, in binder order. A path is of binder titles, as the binder shows
 * them, from the top. A title that holds a `/` matches whole.
 *
 * @param project - The project whose binder to search.
 * @param documents - Its documents as promises, for the titles of untitled items on a path.
 * @param selector - What names the items.
 * @returns The items, at least one.
 * @throws {@link SelectorError} When nothing matches.
 * @throws Error What stopped a read of an untitled item's documents.
 */
export async function findItems(
  project: Pick<Project, 'binder'>,
  documents: DocumentReads,
  selector: ItemSelector,
): Promise<BinderItem[]> {
  const items = flatten(project.binder);
  const found = async (): Promise<BinderItem[]> => {
    switch (selector.kind) {
      case 'id':
        return items.filter((item) => item.id === selector.id);
      case 'path':
        return await atPath(project.binder, selector.path, documents);
      default:
        return items.filter((item) => item.metadata?.custom?.[selector.field] === selector.value);
    }
  };
  const named = await found();
  if (named.length === 0) {
    throw nothingMatches(selector);
  }
  return named;
}

/**
 * The one item a selector names.
 *
 * @param project - The project whose binder to search.
 * @param documents - Its documents as promises, for the titles of untitled items on a path.
 * @param selector - What names the item.
 * @returns The item.
 * @throws {@link SelectorError} When nothing matches, or more than one item does.
 * @throws Error What stopped a read of an untitled item's documents.
 */
export async function findOneItem(
  project: Pick<Project, 'binder'>,
  documents: DocumentReads,
  selector: ItemSelector,
): Promise<BinderItem> {
  const [first, ...rest] = await findItems(project, documents, selector);
  if (rest.length > 0) {
    throw new SelectorError('The selector names more than one item.');
  }
  return first!;
}

/**
 * Each paragraph's heading level, where its first text is inside a heading's tags. Tags can open
 * in one paragraph and close in the next, or open and close with no text between.
 */
function headingLevels(paragraphs: { content: MarkupNode[] }[]): (number | undefined)[] {
  let open: number | undefined;
  return paragraphs.map(({ content }) => {
    let level: number | undefined;
    let written = false;
    for (const node of content) {
      const tag = headingTagOf(node);
      if (tag) {
        open = tag.closing ? undefined : tag.level;
      } else if (!written && markupText([node]) !== '') {
        written = true;
        level = open;
      }
    }
    return level;
  });
}

/** One item's paragraphs, each with its text and heading level. */
async function outline(item: BinderItem, documents: DocumentReads) {
  const { paragraphs } = await documents.text(item.id);
  const levels = headingLevels(paragraphs);
  return paragraphs.map(({ content }, index) => ({
    item,
    index,
    text: markupText(content),
    level: levels[index],
  }));
}

/** Runs of neighbouring paragraphs as places, one for each item they are in. */
function placesOf(lines: { item: BinderItem; index: number }[]): TextPlace[] {
  const places: TextPlace[] = [];
  for (const { item, index } of lines) {
    const last = places.at(-1);
    if (last?.item === item && last.first + last.count === index) {
      last.count += 1;
    } else {
      places.push({ item, first: index, count: 1 });
    }
  }
  return places;
}

/**
 * The paragraphs a text selector names in these items, taken in order as one text. A section runs
 * from its heading to the next heading of its level or higher. It reads one item's text after
 * another.
 *
 * @param items - The items whose text to search, in order.
 * @param documents - Their documents as promises.
 * @param selector - What names the paragraphs.
 * @returns Each run of paragraphs it names, an item's neighbours joined into one place.
 * @throws {@link SelectorError} When nothing matches.
 * @throws Error What stopped a read of an item's text.
 */
export async function findText(
  items: BinderItem[],
  documents: DocumentReads,
  selector: TextSelector,
): Promise<TextPlace[]> {
  const lines: Awaited<ReturnType<typeof outline>> = [];
  for (const item of items) {
    lines.push(...(await outline(item, documents)));
  }
  const found =
    selector.kind === 'text'
      ? lines.filter((line) => line.text.includes(selector.text))
      : lines.flatMap((line, index) => {
          if (line.level === undefined || line.text !== selector.text) {
            return [];
          }
          const after = lines.slice(index + 1);
          const end = after.findIndex(({ level }) => level !== undefined && level <= line.level!);
          return [line, ...(end < 0 ? after : after.slice(0, end))];
        });
  if (found.length === 0) {
    throw nothingMatches(selector);
  }
  // A section holds each section inside it, also one whose heading has the same text.
  return placesOf([...new Set(found)]);
}
