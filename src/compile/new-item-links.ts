/**
 * The links that go to an item that the same edit makes: a new document, or an item of a new file.
 * No item is there to go to until every file is read, so such a link first comes in as its address.
 */
import type { DocumentText } from '../document/document.ts';
import { mapMarkup, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { withLinkTarget } from '../rtf/text-links.ts';
import type { TieFix } from './apply-change-set.ts';
import type { ChangeSet, ItemBack, NewFile } from './change-set.ts';
import type { ClassifiedFile } from '../markdown/classify-folder.ts';
import { markdownHeadings } from './heading-anchors.ts';
import type { MarkdownHeading } from './heading-anchors.ts';
import { openingItem } from './opening-item.ts';
import type { NewDocument } from './new-documents.ts';
import type { PartTexts } from './other-halves.ts';
import { fitsAmong, sameLink, unsureLink, topItem } from './page-links.ts';
import type { CameLink, LinkAnswer, Page, PageMap, UnsureLink } from './page-links.ts';

/** The items that the edit makes, by the names that links find them by. */
interface NewItems {
  pages: Page[];
  /** The binder ID of each, by its name. */
  ids: Map<string, string>;
}

/** The name of an item that the edit makes: its file with its heading's anchor. */
const nameOf = (file: string, anchor: string | undefined) =>
  anchor === undefined ? file : `${file}#${anchor}`;

/** A page of items that the edit makes, each with its heading in the file's text, if it has one. */
function newPage(
  { name, now }: Pick<Page, 'name' | 'now'>,
  text: string,
  headings: readonly (MarkdownHeading | undefined)[],
  ids: readonly string[] = headings.map((heading) => nameOf(now, heading?.anchor)),
): Page {
  const own = new Map(
    headings.flatMap((heading, at) => (heading === undefined ? [] : [[ids[at]!, heading]])),
  );
  return {
    name,
    now,
    items: ids,
    anchors: new Map([...own].map(([id, { anchor }]) => [id, anchor])),
    opens: openingItem(text, own),
    changed: () => new Map(),
  };
}

/**
 * The heading of each section of a file, by the file's text: that of its title, or the one that its
 * text starts with where it has no title.
 */
function headingsOf({ sections }: ClassifiedFile, text: string): (MarkdownHeading | undefined)[] {
  const headings = markdownHeadings(text, true);
  return sections.map(({ place, text: own, title }) =>
    headings.find(({ start, end }) =>
      title === undefined
        ? own !== undefined && start <= own.start && own.start < end
        : place.start <= start && start < place.end,
    ),
  );
}

/** The page of a file by its classification, whose sections have the items `ids`. */
export const sectionPage = (
  file: Pick<Page, 'name' | 'now'>,
  classified: ClassifiedFile,
  text: string,
  ids?: readonly string[],
): Page => newPage(file, text, headingsOf(classified, text), ids);

/** The page of a new file, whose items take their titles in `titles`. */
export function newFilePage(file: NewFile, text: string, titles: Map<string, string>): Page {
  const page = sectionPage({ name: file.file, now: file.file }, file.classified, text);
  for (const [at, item] of page.items.entries()) {
    titles.set(item, file.classified.sections[at]!.title || item);
  }
  return page;
}

/** The items that a change set makes, with their titles in the map. */
function newItemsOf(set: ChangeSet, map: PageMap, texts: PartTexts): NewItems {
  const found: NewItems = { pages: [], ids: new Map() };
  for (const { file, items, noMapBack, unsureLinks } of set.newFiles) {
    const page = map.fresh.find(({ now }) => now === file);
    if (
      page !== undefined &&
      noMapBack === undefined &&
      unsureLinks === undefined &&
      !texts.leftFiles.has(file)
    ) {
      found.pages.push(page);
      page.items.forEach((name, at) => found.ids.set(name, items[at]!));
    }
  }
  for (const [at, { file, item }] of set.documents.entries()) {
    const { changes } = set.files.find((each) => each.file === file)!;
    const headings = markdownHeadings(texts.files.get(file)!.now, true);
    const starts = changes.flatMap(({ document, now }) =>
      document === at && now ? now.start : [],
    );
    const heading = headings.find(({ start }) => starts.includes(start));
    // Markdown can read the heading as code, after a fence with no line break, so it has no anchor.
    if (heading !== undefined) {
      const held = map.pages.find(({ now }) => now === file)!;
      const made = newPage({ name: held.name, now: file }, texts.files.get(file)!.now, [heading]);
      const isLater = map.anchored && made.opens === undefined && topItem(held) !== undefined;
      const page = { ...made, isLater };
      found.pages.push(page);
      found.ids.set(page.items[0]!, item.id);
      map.titles.set(page.items[0]!, item.title!);
    }
  }
  return found;
}

/** Where a link that came goes among the new items, or that the person must say. */
function newTarget(
  map: PageMap,
  { pages, ids }: NewItems,
  came: CameLink,
  answers: readonly LinkAnswer[],
): { id: string } | { ask: UnsureLink } | undefined {
  const { items, cause } = fitsAmong(map, pages, came);
  const answer = answers.find((each) => sameLink(each, { ...came, file: came.from.now }));
  if (answer !== undefined) {
    const id = answer.item === undefined ? undefined : ids.get(answer.item);
    return id === undefined ? undefined : { id };
  }
  if (items.length === 0 || (came.items.length > 0 && cause === 'letter-case')) {
    return undefined;
  }
  if (cause === undefined && came.items.length === 0) {
    return { id: ids.get(items[0]!)! };
  }
  const made = { ...map, fresh: pages };
  return { ask: unsureLink(made, came, cause ?? 'several-items', items) };
}

/** The links that came to new items, by the file that holds each, its address and its words. */
type Found = ReadonlyMap<string, string>;

const keyOf = (file: string, link: string, text: string) => JSON.stringify([file, link, text]);

/** Nodes of a file's text, with their links as they go in the end. */
type Relink = (nodes: MarkupNode[], file: string) => MarkupNode[];

/** A text with its links as they go in the end. */
const relinked = (document: DocumentText, file: string, relink: Relink): DocumentText => ({
  ...document,
  paragraphs: document.paragraphs.map((paragraph) => ({
    ...paragraph,
    content: relink(paragraph.content, file),
  })),
});

/** An item's edit with its links as they go in the end. */
function itemWith(back: ItemBack, relink: Relink): ItemBack {
  const { file, text, theirs, notes } = back;
  return {
    ...back,
    ...(text && { text: { ...text, document: relinked(text.document, file, relink) } }),
    ...(theirs && { theirs: relinked(theirs, file, relink) }),
    ...(notes && { notes: { ...notes, document: relinked(notes.document, file, relink) } }),
  };
}

/** A new document with its links as they go in the end. */
const documentWith = (made: NewDocument, relink: Relink): NewDocument => ({
  ...made,
  text: relinked(made.text, made.file, relink),
});

/** The texts of a change set with their links as they go in the end. */
const textsWith = (set: ChangeSet, relink: Relink): ChangeSet => ({
  ...set,
  items: set.items.map((back) => itemWith(back, relink)),
  documents: set.documents.map((made) => documentWith(made, relink)),
  ties: set.ties.map(({ rename, replace }) => ({
    rename: itemWith(rename, relink),
    replace: { ...replace, document: documentWith(replace.document, relink) },
  })),
});

/**
 * The change set with its links to each item that the person replaces as links to the new document
 * that takes the item's place.
 *
 * @param set - The change set, as `uncompile` gives it.
 * @param fixes - The fix that the person picked for each tie, by the tie's place in `ties`.
 */
export function withReplacedLinks(set: ChangeSet, fixes: ReadonlyMap<number, TieFix>): ChangeSet {
  const places = new Map(
    set.ties.flatMap(({ rename, replace }, at) =>
      fixes.get(at) === 'replace' ? [[rename.item, replace.document.item.id]] : [],
    ),
  );
  if (places.size === 0) {
    return set;
  }
  const change = (node: MarkupNode) => {
    const id =
      node.kind === 'link' && node.target.kind === 'document'
        ? places.get(node.target.id)
        : undefined;
    return id === undefined || node.kind !== 'link'
      ? undefined
      : withLinkTarget(node, { kind: 'document', id });
  };
  return {
    ...textsWith(set, (nodes) => mapMarkup(nodes, change)),
    newFiles: set.newFiles.map((file) =>
      file.links === undefined
        ? file
        : {
            ...file,
            links: file.links.map((link) => ({
              ...link,
              item: places.get(link.item) ?? link.item,
            })),
          },
    ),
  };
}

/** A new file with its links to new items. */
function fileWith(file: NewFile, came: readonly CameLink[], found: Found): NewFile {
  const links = came.flatMap(({ from, link, text }) => {
    const item = from.now === file.file ? found.get(keyOf(file.file, link, text)) : undefined;
    return item === undefined ? [] : [{ link, text, item }];
  });
  return links.length === 0 ? file : { ...file, links: [...(file.links ?? []), ...links] };
}

/** A change set with each plain link that `itemOf` gives an item, by the link's file, as a link to it. */
export const withLinksTo = (
  set: ChangeSet,
  itemOf: (file: string, address: string, words: string) => string | undefined,
): ChangeSet =>
  textsWith(set, (nodes, file) =>
    mapMarkup(nodes, (node) => {
      if (node.kind !== 'link' || node.target.kind !== 'address') {
        return undefined;
      }
      const id = itemOf(file, node.target.address, markupText([node]));
      return id === undefined ? undefined : withLinkTarget(node, { kind: 'document', id });
    }),
  );

/** Puts the links to new items into a change set. */
function intoSet(set: ChangeSet, came: readonly CameLink[], found: Found): ChangeSet {
  return {
    ...withLinksTo(set, (file, address, words) => found.get(keyOf(file, address, words))),
    newFiles: set.newFiles.map((file) => fileWith(file, came, found)),
  };
}

/**
 * The change set of the files, with each link to an item that the edit makes as a link to it. Where
 * such a link can go to more than one item, the change that holds it stays out until the person
 * says which. So the uncompile runs again without it.
 *
 * @param map - The pages that links can go to. It takes the links that the person must say.
 * @param texts - The files that the change set is made from.
 * @param answers - What the person says of the unsure links.
 * @param run - Makes the change set, and puts each link that came into the map.
 */
export async function withNewItems(
  map: PageMap,
  texts: PartTexts,
  answers: readonly LinkAnswer[],
  run: () => Promise<ChangeSet>,
): Promise<ChangeSet> {
  for (;;) {
    map.cameLinks = [];
    const set = await run();
    const items = newItemsOf(set, map, texts);
    const came = map.cameLinks;
    const found = new Map<string, string>();
    const asks: UnsureLink[] = [];
    for (const each of came) {
      const target = newTarget(map, items, each, answers);
      if (target !== undefined && 'ask' in target) {
        asks.push(target.ask);
      } else if (target !== undefined) {
        found.set(keyOf(each.from.now, each.link, each.text), target.id);
      }
    }
    if (asks.length === 0) {
      return found.size === 0 ? set : intoSet(set, came, found);
    }
    map.asked.push(...asks);
  }
}
