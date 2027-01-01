/**
 * The import node for links: it maps the address of a link in a compiled file back to the item it
 * goes to, by the files that the compile writes and the anchors of their headings. An address that
 * the compile writes for no item stays a plain link.
 */
import * as path from 'pathe';
import { EditError } from '../edit/edit-pieces.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import { fileLinkPath } from './file-address.ts';
import type { FileAddress } from './file-address.ts';
import { sectionHeadings } from './heading-anchors.ts';
import type { MarkdownHeading } from './heading-anchors.ts';
import { openingItem, openingText } from './opening-item.ts';

/**
 * Why the item of a link can't be told. `several-items`: its address fits more than one item.
 * `letter-case`: its address fits only in another letter case. `new-file`: a new file stands at the
 * path that the item's file moved from.
 */
export type UnsureLinkCause = 'several-items' | 'letter-case' | 'new-file';

/** A link whose item can't be told. */
export interface UnsureLink {
  /** The compiled file that holds the link, by its path now. */
  file: string;
  /** The link's address, as the file has it. */
  link: string;
  /** The words of the link. */
  text: string;
  /**
   * The items that it can go to: the binder ID of each, or for an item that the same edit makes, its
   * file with its heading's anchor.
   */
  items: string[];
  /** The title of each of `items`. */
  titles: string[];
  /** The address that the compile writes for a link to each of `items`. */
  writes: string[];
  /** Why its item can't be told. */
  cause: UnsureLinkCause;
}

/** What the person says of an unsure link. */
export interface LinkAnswer extends Pick<UnsureLink, 'file' | 'link' | 'text'> {
  /** The item that it goes to, as the link's `items` has it. None where it stays as written. */
  item?: string;
}

/** Whether two links read the same: the same words and address, in one file. */
export const sameLink = (
  one: Pick<UnsureLink, 'file' | 'link' | 'text'>,
  other: Pick<UnsureLink, 'file' | 'link' | 'text'>,
) => one.file === other.file && one.link === other.link && one.text === other.text;

/** Stops on a link whose item can't be told, until the person says which it is. */
export class UnsureLinkError extends EditError {
  override name = 'UnsureLinkError';
  /** The link, and the items that it can go to. */
  readonly link: UnsureLink;

  constructor(link: UnsureLink) {
    super(`The link to ${link.link} can go to more than one item.`);
    this.link = link;
  }
}

/** A file of the compile, which links can go to. */
export interface Page {
  /** Its path, as the compile writes it. */
  name: string;
  /** Its path now. */
  now: string;
  /** The binder IDs of the items it holds, in order. */
  items: readonly string[];
  /** The anchor of each item's heading, by the item, where the format's links have anchors. */
  anchors: ReadonlyMap<string, string>;
  /** The item whose heading or text opens the file, where the format's links have anchors. */
  opens?: string | undefined;
  /** Whether the page holds only later items of its file, so the file alone goes to none of them. */
  isLater?: boolean;
  /** The anchor of each heading that changed in the file, by its item. */
  changed: () => ReadonlyMap<string, string>;
}

/** A link that came, and the file that holds it. */
export interface CameLink extends Pick<UnsureLink, 'link' | 'text'> {
  /** The file, by its path at the last commit and now. */
  from: Pick<Page, 'name' | 'now'>;
  /** The items of the project that its address fits. */
  items: string[];
}

/** The files of a compile, by which an address maps back. */
export interface PageMap {
  pages: readonly Page[];
  /** The files that are new, or that stand where a file moved from. They hold no known item. */
  came: ReadonlySet<string>;
  /** Whether the format's links go to the anchors of headings. */
  anchored: boolean;
  /** The address that the compile writes from one file to another. */
  addressOf: FileAddress;
  /** Whether a link stays an address where the compile writes another one for its item. */
  keepsAddresses: boolean;
  /** The title of each item of the project, and of each item that the edit makes. */
  titles: Map<string, string>;
  /** The new files, each with the items that it makes, as `UnsureLink` names them. */
  fresh: readonly Page[];
  /** The links that can go to an item that the edit makes, where the person must say which. */
  asked: UnsureLink[];
  /** The links that came, which can go to an item that the edit makes. */
  cameLinks: CameLink[];
}

/** The page of a compiled file, with the items it holds that the project still holds, as `kept` says. */
export function pageOf(
  { name, marked }: { name: string; marked: BoundText },
  now: string,
  anchored: boolean,
  kept: (item: string) => boolean,
  changed: () => ReadonlyMap<string, string>,
): Page {
  const held = marked.marks.filter(ofKind('section')).map(({ item }) => item);
  const headings = anchored ? sectionHeadings(marked) : new Map<string, MarkdownHeading>();
  const opens = openingItem(marked.text, headings) ?? openingText(marked);
  return {
    name,
    now,
    items: [...new Set(held)].filter(kept),
    anchors: new Map(
      [...headings].flatMap(([item, { anchor }]) => (kept(item) ? [[item, anchor]] : [])),
    ),
    ...(opens !== undefined && kept(opens) ? { opens } : {}),
    changed,
  };
}

/**
 * An address's path and anchor, decoded, or none for one that names no file by its path from the
 * file that the address is in: a site, or a path from the root.
 *
 * @param address - The address, as a link or an image holds it.
 * @returns The path, empty for an anchor alone, and the anchor, empty where there is none.
 */
export function addressParts(address: string):
  | {
      /** The path, from the file that the address is in. Empty for an anchor alone. */
      file: string;
      /** What follows the `#`. Empty where the address has none. */
      anchor: string;
    }
  | undefined {
  // A site, a path from the root, or no address at all.
  if (/^(?:[a-z][\w+.-]*:|\/|#?$)/i.test(address)) {
    return undefined;
  }
  const at = address.indexOf('#');
  const parts = at === -1 ? [address, ''] : [address.slice(0, at), address.slice(at + 1)];
  try {
    const [file, anchor] = parts.map((part) => decodeURIComponent(part).normalize());
    return { file: file!, anchor: anchor! };
  } catch {
    return undefined;
  }
}

/** Where an address can go: the items, and why the one item can't be told, where it can't. */
interface Fits {
  items: string[];
  cause?: UnsureLinkCause;
}

/**
 * The item at the top of a page with anchors, to which the compile writes the file alone: the one
 * whose heading or text opens the file, or a first item with no heading.
 */
export function topItem({ items: [first], anchors, opens }: Page): string | undefined {
  return opens ?? (first !== undefined && !anchors.has(first) ? first : undefined);
}

/** The items of a page that an anchor names, as `like` compares two names. */
function itemsAt(
  { anchored }: Pick<PageMap, 'anchored'>,
  page: Page,
  own: boolean,
  anchor: string,
  like: (one: string, other: string) => boolean,
): string[] {
  if (!anchored) {
    // With no anchors, a link to an item in its own file is no address, and one to another file
    // names the file alone.
    return anchor === '' && !own ? [...page.items] : [];
  }
  if (anchor === '') {
    if (page.isLater) {
      return [];
    }
    // The compile writes the file alone for the top item, and for each item with no heading.
    const top = topItem(page);
    return page.items.filter((id) => top === undefined || id === top || !page.anchors.has(id));
  }
  const named = (anchors: ReadonlyMap<string, string>) =>
    [...anchors].filter(([, each]) => like(each.normalize(), anchor)).map(([item]) => item);
  const found = named(page.anchors);
  return found.length > 0 ? found : named(page.changed()).filter((id) => page.items.includes(id));
}

const exactly = (one: string, other: string) => one === other;

const inAnyCase = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** What tells where an address goes. */
type LinkPages = Pick<PageMap, 'pages' | 'came' | 'anchored'>;

/** Where an address in the file `from` can go. No items where it goes to no page of the compile. */
function fitsOf(map: LinkPages, from: Pick<Page, 'name' | 'now'>, address: string): Fits {
  const read = addressParts(address);
  if (read === undefined) {
    return { items: [] };
  }
  // A link can still be as it was before its file, or the file it goes to, moved.
  const files = [from.now, from.name].map((each) =>
    read.file === '' ? each : path.join(path.dirname(each), read.file),
  );
  const items = (like: typeof exactly) => {
    const pages = [
      ...map.pages.filter(({ now }) => files.some((file) => like(now.normalize(), file))),
      ...map.pages.filter(({ name }) => files.some((file) => like(name.normalize(), file))),
    ];
    return [
      ...new Set(
        pages.flatMap((page) => itemsAt(map, page, page.name === from.name, read.anchor, like)),
      ),
    ];
  };
  const exact = items(exactly);
  const isNew = files.some((file) => map.came.has(file));
  if (exact.length > 0) {
    const cause = isNew ? 'new-file' : 'several-items';
    return { items: exact, ...(exact.length === 1 && !isNew ? {} : { cause }) };
  }
  const alike = isNew ? [] : items(inAnyCase);
  return { items: alike, ...(alike.length === 0 ? {} : { cause: 'letter-case' }) };
}

/** Where an address can go among the items that some pages of the edit's own make. */
export const fitsAmong = (map: PageMap, pages: readonly Page[], { from, link }: CameLink): Fits =>
  fitsOf({ ...map, pages, came: new Set() }, from, link);

/** The items of some pages that an address in the file `from` fits. */
export const itemsOf = (
  map: Pick<PageMap, 'pages' | 'anchored'>,
  from: Pick<Page, 'name' | 'now'>,
  address: string,
): string[] => fitsOf({ ...map, came: new Set() }, from, address).items;

/** The address that a compile of the files as they are now writes from a file to an item. */
function writtenTo(
  { pages, fresh, addressOf, anchored }: PageMap,
  from: Pick<Page, 'now'>,
  item: string,
): string {
  const page = [...pages, ...fresh].find(({ items }) => items.includes(item))!;
  const anchor = anchored ? (page.changed().get(item) ?? page.anchors.get(item)) : undefined;
  const file = page.now === from.now ? '' : addressOf(from.now, page.now);
  return addressTo(page, item, file, anchor);
}

/** The address of a link to an item of a page, whose file has the address `file`, empty in its own file. */
const addressTo = ({ opens }: Page, item: string, file: string, anchor: string | undefined) =>
  anchor === undefined || (file !== '' && item === opens) ? file : `${file}#${anchor}`;

/** Why a link to a file of the compile stays an address. */
export interface LinkStays {
  /**
   * `no-item`: no item starts at the heading that it names. `other-address`: the compile writes
   * another address for the item. `other-words`: the compile can give the link other words.
   * `left-out`: the compile writes no item there. The others are why the item can't be told.
   */
  reason: UnsureLinkCause | 'no-item' | 'other-address' | 'other-words' | 'left-out';
  /** The title of each item that it can go to. */
  titles: string[];
  /** The address that the compile writes for a link to each of them. */
  writes: string[];
}

/**
 * The item of a link that the compile writes with the address that it has, or why there is none. None
 * for an address that goes to no file of the compile.
 */
export function linkedItem(
  map: PageMap,
  from: Pick<Page, 'name' | 'now'>,
  address: string,
): string | LinkStays | undefined {
  const { items, cause } = fitsOf(map, from, address);
  const titles = items.map((item) => map.titles.get(item)!);
  const writes = items.map((item) => writtenTo(map, from, item));
  if (cause !== undefined) {
    return { reason: cause, titles, writes };
  }
  const [item] = items;
  if (item === undefined) {
    return goesToPage(map, from, address) ? { reason: 'no-item', titles, writes } : undefined;
  }
  return writes[0] === address ? item : { reason: 'other-address', titles, writes };
}

/** Whether an address goes to a file of the compile. */
function goesToPage({ pages }: LinkPages, from: Pick<Page, 'now'>, address: string): boolean {
  const read = addressParts(address);
  const file = read && (read.file === '' ? from.now : path.join(path.dirname(from.now), read.file));
  return pages.some(({ now }) => now.normalize() === file);
}

/** A link that came as one whose item can't be told, where it can go to `fresh` items too. */
export function unsureLink(
  map: PageMap,
  { from, link, text, items: held }: CameLink,
  cause: UnsureLinkCause,
  fresh: readonly string[] = [],
): UnsureLink {
  const items = [...held, ...fresh];
  const titles = items.map((item) => map.titles.get(item)!);
  const writes = items.map((item) => writtenTo(map, from, item));
  return { file: from.now, link, text, items, titles, writes, cause };
}

/** The links of one compiled file: where each goes, and how the compile writes it. */
export class FileLinks {
  readonly #map: PageMap;
  readonly #file: Pick<Page, 'name' | 'now'>;
  readonly #answers: readonly LinkAnswer[];
  /** Each address that goes where another does, by the address as the file has it. */
  readonly #same = new Map<string, string>();

  constructor(map: PageMap, file: Pick<Page, 'name' | 'now'>, answers: readonly LinkAnswer[]) {
    this.#map = map;
    this.#file = file;
    this.#answers = answers;
  }

  /** The items that an address fits. */
  items(address: string): string[] {
    return fitsOf(this.#map, this.#file, address).items;
  }

  /**
   * Where a link that came goes: to its item, or to its address where it goes to none. Where the
   * item can't be told, and no answer says it, the link with the items that it can go to. One that
   * goes to an item that the edit makes is an address, until `withNewItems` finds the item.
   */
  find(address: string, text: string): LinkTarget | UnsureLink {
    const { items, cause } = fitsOf(this.#map, this.#file, address);
    const plain: LinkTarget = { kind: 'address', address };
    const key = { file: this.#file.now, link: address, text };
    const answer = this.#answers.find((each) => sameLink(each, key));
    const asked =
      this.#map.asked.find((each) => sameLink(each, key)) ??
      (cause && this.#unsure(address, text, items, cause));
    if (asked !== undefined && answer === undefined) {
      return asked;
    }
    this.#map.cameLinks.push({ from: this.#file, link: address, text, items });
    const item = asked === undefined ? items[0] : answer!.item;
    const page = this.#map.pages.find(
      ({ items: held }) => item !== undefined && held.includes(item),
    );
    return page === undefined || this.#staysWritten(page, item!, address)
      ? plain
      : this.#document(address, item!, page);
  }

  /**
   * Whether a link stays as the file has it, since the compile writes another address for its item.
   * One in a file that moved, or to one, goes to its item, whose address follows the move.
   */
  #staysWritten(page: Page, item: string, address: string): boolean {
    const isMoved = [page, this.#file].some(({ name, now }) => name !== now);
    return (
      this.#map.keepsAddresses && !isMoved && writtenTo(this.#map, this.#file, item) !== address
    );
  }

  /** A link whose item can't be told, with those that a new file at its path makes. */
  #unsure(link: string, text: string, held: string[], cause: UnsureLinkCause): UnsureLink {
    const came = { from: this.#file, link, text, items: held };
    const fresh = cause === 'new-file' ? fitsAmong(this.#map, this.#map.fresh, came).items : [];
    return unsureLink(this.#map, came, fresh.length > 0 ? 'several-items' : cause, fresh);
  }

  /**
   * Where a link that came goes, as `find` gives it.
   *
   * @throws {@link UnsureLinkError} When the item can't be told.
   */
  target(address: string, text: string): LinkTarget {
    const found = this.find(address, text);
    if ('items' in found) {
      throw new UnsureLinkError(found);
    }
    return found;
  }

  /** Takes two addresses as one, which go to one place. */
  alike(address: string, written: string): void {
    const [from, to] = [this.read(address), this.read(written)];
    if (from !== to) {
      this.#same.set(from, to);
    }
  }

  /** An address as the compile writes it, where the file has it another way. */
  read(address: string): string {
    const same = this.#same.get(address);
    return same === undefined ? address : this.read(same);
  }

  /** The link to an item that an address goes to. */
  #document(address: string, id: string, page: Page): LinkTarget {
    const { addressOf } = this.#map;
    const anchor = page.anchors.get(id);
    const file = page.name === this.#file.name ? '' : addressOf(this.#file.name, page.name);
    this.alike(address, addressTo(page, id, file, anchor));
    return { kind: 'document', id };
  }
}

/** The address from one file of the output to another, as a model's compile writes it. */
export const addressIn =
  (output: string, held?: (from: string, to: string) => string | undefined): FileAddress =>
  (from, to) => {
    const [one, other] = [path.relative(output, from), path.relative(output, to)];
    return held?.(one, other) ?? fileLinkPath(one, other);
  };
