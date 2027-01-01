/**
 * The links of an item's paragraphs, read back from a compiled file. A link that the change did not
 * touch stays as the project holds it, and one that came goes to the item that its address names.
 */
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { linkAddress } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import type { TextLink } from '../rtf/text-links.ts';
import type { ReadSides } from './lossy-layout.ts';
import type { FileLinks } from './page-links.ts';

/** A link of a paragraph: where it goes, its words, and the pieces that hold them. */
interface LinkRun {
  link: LinkTarget;
  text: string;
  pieces: (Inline | TextLink)[];
}

/** A link as the compile wrote it, with where the project says that it goes. */
export interface PrintedLink {
  address: string;
  text: string;
  link: LinkTarget;
}

/** The links in the text of a footnote. A footnote links to no comment. */
const runsInNote = ({ text, links = [] }: Inline): LinkRun[] =>
  links.map((each) => ({
    link: each.link,
    text: text.slice(each.start, each.end),
    pieces: [each],
  }));

/** The links of some paragraphs and their footnotes, in order, but for those to a comment. */
function runsIn(paragraphs: readonly WrittenParagraph[]): LinkRun[] {
  const runs: LinkRun[] = [];
  for (const { text } of paragraphs) {
    let last: LinkRun | undefined;
    for (const piece of text) {
      const { link } = piece;
      if (link === undefined || link.kind === 'comment') {
        last = undefined;
        runs.push(...runsInNote(piece));
      } else if (last !== undefined && linkAddress(last.link) === linkAddress(link)) {
        last.text += piece.text;
        last.pieces.push(piece);
      } else {
        last = { link, text: piece.text, pieces: [piece] };
        runs.push(last);
      }
    }
  }
  return runs;
}

/** How well a link that the project holds and one that the compile wrote are one: 0 for not at all. */
function likeness(own: LinkRun, written: LinkRun, links: FileLinks): number {
  const address = linkAddress(written.link);
  const goes =
    own.link.kind === 'document'
      ? links.items(address).includes(own.link.id)
      : linkAddress(own.link) === address;
  return (goes ? 2 : 0) + (own.text === written.text ? 1 : 0);
}

/**
 * The link that the project holds for each that the compile wrote, in order, so that the words and
 * the addresses of the pairs fit best. The compile leaves some links out, such as one to an item
 * that it does not take, and text can read as a link that the project does not hold.
 */
function pairsOf(
  own: readonly LinkRun[],
  written: readonly LinkRun[],
  links: FileLinks,
): (LinkRun | undefined)[] {
  // `best[i][j]` is the best sum for the links from the ith held one and the jth written one on.
  const best = Array.from({ length: own.length + 1 }, () => written.map(() => 0).concat(0));
  const like = own.map((held) => written.map((each) => likeness(held, each, links)));
  for (let i = own.length - 1; i >= 0; i -= 1) {
    for (let j = written.length - 1; j >= 0; j -= 1) {
      const pair = like[i]![j]! > 0 ? like[i]![j]! + best[i + 1]![j + 1]! : 0;
      best[i]![j] = Math.max(pair, best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  let i = 0;
  return written.map((_, j) => {
    // A held link that adds nothing to the best sum from here on is one that the compile left out.
    while (i < own.length && best[i]![j]! <= best[i + 1]![j]!) {
      i += 1;
    }
    return i < own.length && best[i]![j]! > best[i]![j + 1]! ? own[i++] : undefined;
  });
}

/** The links that some paragraphs hold, as the compile printed them. */
export function printedLinks(
  held: readonly WrittenParagraph[],
  printed: readonly WrittenParagraph[],
  links: FileLinks,
): PrintedLink[] {
  const written = runsIn(printed);
  const pairs = pairsOf(runsIn(held), written, links);
  return written.map(({ link, text }, at) => ({
    address: linkAddress(link),
    text,
    link: pairs[at]?.link ?? link,
  }));
}

/**
 * The links of `was` that some changed text no longer holds, by their words and addresses. Where it
 * holds fewer of those that read the same, which of them went can't be told, so it gives them all.
 */
export function linksGone(
  was: readonly PrintedLink[],
  now: readonly WrittenParagraph[],
): PrintedLink[] {
  const left = runsIn(now);
  return was.filter(({ address, text }) => {
    const old = was.filter((each) => each.text === text && each.address === address);
    const held = left.filter((run) => run.text === text && linkAddress(run.link) === address);
    return held.length < old.length;
  });
}

/** Whether some links all go to one place. */
const oneTarget = (links: readonly PrintedLink[]) =>
  new Set(links.map(({ link }) => linkAddress(link))).size === 1;

/** Where the pieces of each link go. */
type Targets = ReadonlyMap<Inline | TextLink, LinkTarget>;

/** A piece or a link in a footnote, going where `targets` says. */
const targeted = <T extends Inline | TextLink>(piece: T, targets: Targets): T =>
  targets.has(piece) ? { ...piece, link: targets.get(piece)! } : piece;

/** The paragraphs, with each link's pieces going where `targets` says. */
const withTargets = (
  paragraphs: readonly WrittenParagraph[],
  targets: Targets,
): WrittenParagraph[] =>
  paragraphs.map((paragraph) => ({
    ...paragraph,
    text: paragraph.text.map((piece) =>
      piece.links === undefined
        ? targeted(piece, targets)
        : { ...piece, links: piece.links.map((each) => targeted(each, targets)) },
    ),
  }));

/** The targets of some links, by the pieces that hold their words. */
const byPiece = (runs: readonly LinkRun[], links: readonly LinkTarget[]) =>
  new Map(runs.flatMap(({ pieces }, at) => pieces.map((piece) => [piece, links[at]!] as const)));

/**
 * The link that was there for each link of the changed text with its words and its place, or none.
 * Where such links went to more than one item, and one of them went or came, which one is left
 * can't be told, so none of them counts.
 */
function keptLinks(
  runs: readonly LinkRun[],
  was: readonly PrintedLink[],
  place: (address: string) => string,
): (PrintedLink | undefined)[] {
  const keyOf = (address: string, text: string) => JSON.stringify([place(address), text]);
  const old = Map.groupBy(was, ({ address, text }) => keyOf(address, text));
  const keys = runs.map(({ link, text }) => keyOf(linkAddress(link), text));
  const taken = new Map<string, number>();
  return keys.map((key) => {
    const at = taken.get(key) ?? 0;
    taken.set(key, at + 1);
    const own = old.get(key) ?? [];
    const isTold = oneTarget(own) || own.length === keys.filter((each) => each === key).length;
    return isTold ? own[at] : undefined;
  });
}

/**
 * Where each link of the changed text goes. A link with the words and address of one that was there
 * is that one, and so is one whose words alone changed, where its address fits one item. A link with
 * the words and address of one that went from another changed block, all of which go to one place,
 * moved from there. Any other link came, and goes where `links` says.
 */
function targetsNow(
  runs: readonly LinkRun[],
  was: readonly PrintedLink[],
  elsewhere: readonly PrintedLink[],
  links: FileLinks,
): LinkTarget[] {
  const place = (address: string) => {
    const items = links.items(address);
    return items.length === 0 ? address : JSON.stringify(items);
  };
  const kept = keptLinks(runs, was, place);
  const left = was.filter((each) => !kept.includes(each));
  const unpaired = runs.filter((_, at) => kept[at] === undefined);
  return runs.map(({ link, text }, at) => {
    const address = linkAddress(link);
    const there = (each: PrintedLink) => place(each.address) === place(address);
    const rest = links.items(address).length > 1 ? [] : left.filter(there);
    const came = unpaired.filter((run) => place(linkAddress(run.link)) === place(address));
    const same = elsewhere.filter((each) => each.text === text && each.address === address);
    const found =
      kept[at] ??
      (rest.length >= came.length && oneTarget(rest) ? rest[0] : undefined) ??
      (oneTarget(same) ? same[0] : undefined);
    if (found === undefined) {
      return links.target(address, text);
    }
    links.alike(address, found.address);
    return found.link;
  });
}

/**
 * Both sides of a change with their links as the project holds them.
 *
 * @param sides - The paragraphs read from the compiled text, as it was and with the change.
 * @param held - The paragraphs that the item holds there.
 * @param elsewhere - The links that went from the blocks that the file's changes touched.
 * @param links - Where the file's links go.
 * @throws {@link UnsureLinkError} When the item of a link that came can't be told.
 */
export function sidesWithLinks(
  { was, now }: ReadSides,
  held: readonly WrittenParagraph[],
  elsewhere: readonly PrintedLink[],
  links: FileLinks,
): ReadSides {
  const old = printedLinks(held, was, links);
  const [wasRuns, nowRuns] = [runsIn(was), runsIn(now)];
  return {
    was: withTargets(
      was,
      byPiece(
        wasRuns,
        old.map(({ link }) => link),
      ),
    ),
    now: withTargets(now, byPiece(nowRuns, targetsNow(nowRuns, old, elsewhere, links))),
  };
}
