/**
 * The links between the files of a folder, as an ingest takes them in: a link to a file becomes a
 * link to that file's item. Only a link that the compile writes with the same address does, so the
 * files stay as they are. Every other link stays an address.
 */
import { markedFiles } from '../compile/compile-files.ts';
import { fileLinkPath } from '../compile/file-address.ts';
import { markdownHeadings } from '../compile/heading-anchors.ts';
import { sectionPage } from '../compile/new-item-links.ts';
import { openingItem, openingText } from '../compile/opening-item.ts';
import { linkedItem, pageOf } from '../compile/page-links.ts';
import type { LinkStays, Page, PageMap } from '../compile/page-links.ts';
import { plainFile } from '../compile/plain-file.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import { blockLinks, withItemLinks } from './block-links.ts';
import type { FileLink } from './block-links.ts';
import type { ClassifiedFile } from './classify-folder.ts';
import type { TextBlock } from './markdown-tree.ts';

/** A new file of a folder, with the items of its sections. */
export interface SectionedFile {
  /** Its path from the folder. */
  file: string;
  text: string;
  classified: ClassifiedFile;
  /** The binder ID of the item of each of its sections, in order. */
  items: readonly string[];
}

/** What the links of a folder read of its project. */
export interface LinkedFolder {
  /** The model that compiles the project, as it is before the ingest. */
  model: ScrivenerModel;
  /** The custom field that holds each path. */
  field: string;
  /** A file's text on the disk, by its path from the folder. None where the folder lacks it. */
  textOf: (file: string) => Promise<string | undefined>;
  /** The items that the compile leaves out, of those that the new files go to. */
  leftOut: ReadonlySet<string>;
  /** The title of each item that the new files make, by its ID. */
  made: ReadonlyMap<string, string | undefined>;
}

/** That a link can go to more than one item, in words. */
const severalItems = ({ titles }: LinkStays) => `it can go to ${titles.join(' or ')}`;

/** Why a link to a file of the folder stays an address, in words. */
const STAYS: Record<LinkStays['reason'], (stays: LinkStays) => string> = {
  'several-items': severalItems,
  'letter-case': ({ writes: [address] }) =>
    `the path of the file has other letter case, ${address}`,
  'new-file': severalItems,
  'no-item': () => 'no item starts at that heading',
  'other-address': ({ writes: [address] }) =>
    `the compile writes ${address} for a link to that item`,
  'other-words': ({ titles: [title] }) =>
    `the compile can give a link to ${title} other words than its title`,
  'left-out': ({ titles: [title] }) => `the compile can leave ${title} out`,
};

/** The links between the files of a folder, by which each goes to an item. */
export class FolderLinks {
  readonly #map: PageMap;
  /** The items that the compile can leave out. */
  readonly #leftOut: ReadonlySet<string>;
  /** Whether the compile can give a link to a title other words. */
  readonly #updatesTitles: boolean;

  constructor(map: PageMap, leftOut: ReadonlySet<string>, updatesTitles: boolean) {
    this.#map = map;
    this.#leftOut = leftOut;
    this.#updatesTitles = updatesTitles;
  }

  /** The item that a link in a file goes to, or why it stays an address. None for one to no file. */
  find(file: string, address: string, words: string): string | LinkStays | undefined {
    const found = linkedItem(this.#map, { name: file, now: file }, address);
    if (typeof found !== 'string') {
      return found;
    }
    const title = this.#map.titles.get(found)!;
    const stays = { titles: [title], writes: [address] };
    if (this.#leftOut.has(found)) {
      return { reason: 'left-out', ...stays };
    }
    return this.#updatesTitles && words === title ? { reason: 'other-words', ...stays } : found;
  }

  /** The item that a link in a file goes to. Where it stays an address, `stay` takes why, in words. */
  itemOf(file: string, address: string, words: string, stay: string[]): string | undefined {
    const found = this.find(file, address, words);
    if (found === undefined || typeof found === 'string') {
      return found;
    }
    const why = STAYS[found.reason](found);
    stay.push(`${file}: the link "${words}" to ${address} stays an address, since ${why}.`);
    return undefined;
  }

  /** The blocks of an item of a file with its links to items, and each that stays an address, in words. */
  linked(
    file: string,
    item: string,
    blocks: readonly TextBlock[],
  ): { blocks: TextBlock[]; stay: string[] } {
    const links: FileLink[] = [];
    const stay: string[] = [];
    if (this.#leftOut.has(item)) {
      return { blocks: [...blocks], stay };
    }
    for (const { link, text } of blockLinks(blocks)) {
      const goesTo = this.itemOf(file, link, text, stay);
      if (goesTo !== undefined) {
        links.push({ link, text, item: goesTo });
      }
    }
    return { blocks: withItemLinks(blocks, links), stay };
  }
}

/** The headings of a file that changed on the disk, as anchors, or none where it did not change. */
function anchorsNow(
  compiled: string,
  now: string | undefined,
): { anchors: ReadonlySet<string>; first: string | undefined } | undefined {
  if (now === undefined || now === compiled) {
    return undefined;
  }
  const headings = markdownHeadings(now, true);
  const byAnchor = new Map(headings.map((heading) => [heading.anchor, heading]));
  return { anchors: new Set(byAnchor.keys()), first: openingItem(now, byAnchor) };
}

/**
 * The pages of the files that the project's compile writes. One that changed on the disk keeps only
 * the headings that it still has, since the compile after the ingest writes no other.
 */
async function heldPages({ model, field, textOf }: LinkedFolder): Promise<Page[]> {
  const anchored = model.format.usePandocSyntax;
  const pages: Page[] = [];
  for (const file of await markedFiles(model, field)) {
    const page = pageOf(
      file,
      file.name,
      anchored,
      () => true,
      () => new Map(),
    );
    const text = await textOf(file.name);
    const now = anchorsNow(file.marked.text, text === undefined ? undefined : plainFile(text));
    if (now === undefined) {
      pages.push(page);
      continue;
    }
    const { opens, ...rest } = page;
    const anchors = new Map([...page.anchors].filter(([, anchor]) => now.anchors.has(anchor)));
    // Text that comes above the first heading of an item is that item's, where it has no title.
    const isByText = now.first === undefined && openingText(file.marked) === opens;
    const stillOpens = opens !== undefined && (isByText || anchors.get(opens) === now.first);
    pages.push({ ...rest, anchors, ...(stillOpens ? { opens } : {}) });
  }
  return pages;
}

/** Reads where the links between the files of a folder go, with its new files in the project. */
export async function folderLinks(
  folder: LinkedFolder,
  files: readonly SectionedFile[],
): Promise<FolderLinks> {
  const { model, leftOut, made } = folder;
  const titles = new Map(
    [...indexBinder(model.project.binder).byId].map(([id, { title }]) => [id, title || id]),
  );
  for (const { file, items } of files) {
    items.filter((id) => made.has(id)).forEach((id) => titles.set(id, made.get(id) || file));
  }
  const pages = files.map(({ file, text, classified, items }) =>
    sectionPage({ name: file, now: file }, classified, text, items),
  );
  const map: PageMap = {
    pages: [...(await heldPages(folder)), ...pages],
    came: new Set(),
    anchored: model.format.usePandocSyntax,
    addressOf: (from, to) => model.heldAddress?.(from, to) ?? fileLinkPath(from, to),
    keepsAddresses: true,
    titles,
    fresh: [],
    asked: [],
    cameLinks: [],
  };
  return new FolderLinks(map, leftOut, model.format.updateTitleLinks);
}
