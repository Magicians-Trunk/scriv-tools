/**
 * The links that a file has as plain words, in the change set of an ingest. The uncompile gives such
 * a link back to the words at its old place. Where the words moved, the link goes with them here. A
 * link never goes to other words, and never leaves the project, with no line that says so.
 */
import type { ChangeSet } from '../compile/change-set.ts';
import type { DocumentText } from '../document/document.ts';
import { opensAt } from '../edit/edit-markers.ts';
import type { Open } from '../edit/edit-markers.ts';
import { withLinkOver } from '../edit/link-over.ts';
import { isNumbered, linkAddress } from '../rtf/link-target.ts';
import type { NumberedTarget } from '../rtf/link-target.ts';
import { isSpan, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { textLinks, withoutLinks } from '../rtf/text-links.ts';
import { linkAlone } from './kept-links.ts';
import type { KeptLink, LinkPlan } from './kept-links.ts';
import {
  isAt,
  outside,
  placeInWords,
  placesLike,
  shareWord,
  wentTo,
  wordsBeside,
} from './words-moved.ts';
import type { WordsPlace } from './words-moved.ts';
import { wordPlaces } from './text-words.ts';

/** The answer of a person who takes a link out, where its words can be at more than one place. */
export const NO_PLACE = 'out';

/**
 * Says which place holds the words of a link now: its place in the list, or `out` where none does.
 * Nothing where the person gives no answer. Each place is its words, with the word on each side.
 */
export type PlacesLink = (
  link: KeptLink,
  places: string[],
) => Promise<number | typeof NO_PLACE | undefined>;

/** Gives a file of a change set the name that the lines of a result have for it. */
export type NamesFile = (file: string) => string;

/** What a person answered of each link that they were asked to place, by its number, in order. */
export type PlaceAnswers = ReadonlyMap<number, Awaited<ReturnType<PlacesLink>>>;

/** What the result says of a link. */
export interface LinkLine {
  /** The link, by its number. */
  number: number;
  /** What it says, in words. */
  line: string;
}

/** A change set whose links went where their words did. */
export interface FollowedLinks {
  set: ChangeSet;
  /** The change set as the uncompile gave it. */
  from: ChangeSet;
  /** The links that can go to more than one place, or out, by their numbers. */
  unsure: Map<number, { link: KeptLink; places: string[] }>;
  /** What the result says of each link that a person has to check, in words. */
  left: LinkLine[];
  /** What the result says of each link that went out, by the file or by the person's answer. */
  out: LinkLine[];
}

/** A stretch of a document's text whose nodes are side by side: a paragraph, or a span in one. */
type Line = MarkupNode[];

/** A link at its place in some lines. */
interface PlacedLink extends WordsPlace {
  target: NumberedTarget;
}

/** The lines of some documents, and the links in them. */
interface Lines {
  texts: string[];
  numbered: PlacedLink[];
  /** The links with no number, which no other link goes over. */
  other: WordsPlace[];
}

/** What a line becomes, by what is open where it starts. */
type LineChange = (line: Line, open: Open) => Line;

/** Nodes with each line in them as `change` gives it, the spans first. */
const changedLine = (nodes: Line, change: LineChange, open: Open): Line =>
  change(
    nodes.map((node) =>
      isSpan(node) ? { ...node, content: changedLine(node.content, change, {}) } : node,
    ),
    open,
  );

/** A document with each line of its text and its comments as `change` gives it, in order. */
export function changedLines(document: DocumentText, change: LineChange): DocumentText {
  const opens = opensAt(document);
  return {
    ...document,
    paragraphs: document.paragraphs.map((paragraph, at) => ({
      ...paragraph,
      content: changedLine(paragraph.content, change, opens[at]!),
    })),
    comments: document.comments.map((comment) => ({
      ...comment,
      text: changedLines(comment.text, change),
    })),
  };
}

/** The lines of some documents, in order. */
function linesOf(documents: readonly DocumentText[]): Lines {
  const found: Lines = { texts: [], numbered: [], other: [] };
  const read = (line: Line): Line => {
    const text = markupText(line);
    for (const { start, end, link } of textLinks(line)) {
      const place = { paragraph: found.texts.length, text, start, end };
      if (isNumbered(link)) {
        found.numbered.push({ ...place, target: link });
      } else {
        found.other.push(place);
      }
    }
    found.texts.push(text);
    return line;
  };
  for (const document of documents) {
    changedLines(document, read);
  }
  return found;
}

/** The words of a link. */
const wordsOf = ({ text, start, end }: WordsPlace) => text.slice(start, end);

/** Whether the parts that stay of a link are between the words that the whole link was between. */
const isBetweenThose = (was: WordsPlace, parts: readonly WordsPlace[]) =>
  wordsBeside(parts[0]!).before === wordsBeside(was).before &&
  wordsBeside(parts.at(-1)!).after === wordsBeside(was).after;

/** What is left of a link without the space beside a word of it that went. */
function withoutSpace<T extends WordsPlace>(place: T): T {
  const words = wordsOf(place);
  const start = place.start + words.length - words.trimStart().length;
  return { ...place, start, end: start + words.trim().length };
}

/** What the lines of a link that goes out start with. */
const goesOut = ({ file, text, address }: KeptLink) =>
  `${file}: the link "${text}" to ${address} goes out of the project`;

/** What the result says of a link that goes out by the person's answer. */
export const answeredLine = (link: KeptLink) => `${goesOut(link)}, as you answered.`;

const outLine = (link: KeptLink, hasNew: boolean) =>
  `${goesOut(link)}, since the file no longer has its words.${hasNew ? ' The file has a new link to the same place.' : ''}`;

const takenLine = (link: KeptLink) =>
  `${goesOut(link)}, since other links took each place of its words in the file.`;

const partLine = ({ file, text, address }: KeptLink, now: string) =>
  `${file}: the project keeps the link "${text}" to ${address} on the words "${now}", since the file changed its words and those beside it. If the link belongs elsewhere, change the project.`;

const placeLine = (link: KeptLink, places: readonly string[]) =>
  `${goesOut(link)}, since the file does not show which of its words the link is on. Its words can be in: ${places.map((place) => `"${place}"`).join(', ')}. To put the link back, type it in the file, or add it in the project.`;

const splitLine = ({ file, text, address }: KeptLink, now: string, lost: readonly string[]) =>
  `${file}: the project keeps the link "${text}" to ${address} on the words "${now}" alone, since the file has ${lost.map((word) => `"${word}"`).join(', ')} at another place. If the link belongs there too, type it in the file, or add it in the project.`;

/** The words of a link that the parts of it that stay lack. */
function wordsLost(link: string, parts: string): string[] {
  const stay = new Set(wordPlaces(parts).map(({ word }) => word));
  return [...new Set(wordPlaces(link).map(({ word }) => word))].filter((word) => !stay.has(word));
}

/** How many times each word is in some lines in no link. */
function plainWords(documents: readonly DocumentText[]): Map<string, number> {
  const count = new Map<string, number>();
  const { texts, numbered, other } = linesOf(documents);
  const links = [...numbered, ...other];
  for (const [paragraph, text] of texts.entries()) {
    const here = links.filter((link) => link.paragraph === paragraph);
    for (const { word, start, end } of wordPlaces(text)) {
      if (!here.some((link) => link.start < end && start < link.end)) {
        count.set(word, (count.get(word) ?? 0) + 1);
      }
    }
  }
  return count;
}

/** The words that some texts have in no link more times than others do. */
function wordsCame(was: readonly DocumentText[], now: readonly DocumentText[]): Set<string> {
  const before = plainWords(was);
  return new Set(
    [...plainWords(now)].flatMap(([word, count]) =>
      count > (before.get(word) ?? 0) ? [word] : [],
    ),
  );
}

/** The change set's documents of one file, before and after it, by their items. */
interface FileDocuments {
  /** The file, by its path from the folder. */
  file: string;
  was: DocumentText[];
  now: DocumentText[];
}

/** A link and where the file has its words. */
interface WentLink {
  link: PlacedLink;
  number: number;
  isSure: boolean;
  places: WordsPlace[];
}

/** Where the words of each link of a file went, the sure ones first. */
function wentLinks(was: Lines, now: Lines): WentLink[] {
  const found = was.numbered.map((link): WentLink => {
    const number = link.target.asWords;
    const before = outside(placesLike(link, was.texts), was.other);
    const own = before.find((place) => isAt(place, link));
    const after = outside(placesLike(link, now.texts), now.other);
    return { link, number, ...(own ? wentTo(own, before, after) : { isSure: true, places: [] }) };
  });
  return found.toSorted((one, other) => Number(other.isSure) - Number(one.isSure));
}

/** The documents of a file with each link that moves at its new place, and no longer at its old. */
function movedLinks(
  documents: readonly DocumentText[],
  moves: ReadonlyMap<number, PlacedLink | undefined>,
): DocumentText[] {
  let paragraph = -1;
  const change = (line: Line, open: Open): Line => {
    paragraph += 1;
    const stays = withoutLinks(line, (target) => isNumbered(target) && moves.has(target.asWords));
    return [...moves.values()]
      .filter((place) => place?.paragraph === paragraph)
      .reduce<Line>(
        (made, place) => withLinkOver(made, { ...place!, link: place!.target }, open),
        stays,
      );
  };
  return documents.map((document) => changedLines(document, change));
}

/** Puts each link of a file where its words went, and adds what the result says of it. */
function followedIn(
  { file, was: before, now: after }: FileDocuments,
  { lacking }: LinkPlan,
  answers: PlaceAnswers,
  came: ReadonlySet<string>,
  { unsure, left, out }: Pick<FollowedLinks, 'unsure' | 'left' | 'out'>,
): DocumentText[] {
  const now = linesOf(after);
  const moves = new Map<number, PlacedLink | undefined>();
  const taken: WordsPlace[] = [];
  for (const { link, number, isSure, places: all } of wentLinks(linesOf(before), now)) {
    const parts = now.numbered.filter(({ target }) => target.asWords === number);
    const found = lacking.get(number);
    const named = found ?? { text: wordsOf(link), address: linkAddress(link.target) };
    const kept = linkAlone({ ...named, file });
    const places = outside(all, taken);
    const answer = answers.get(number);
    if (!isSure && places.length > 0) {
      unsure.set(number, { link: kept, places: places.map(placeInWords) });
    }
    if (!isSure && places.length > 0 && answer === undefined) {
      moves.set(number, undefined);
      left.push({ number, line: placeLine(kept, places.map(placeInWords)) });
      continue;
    }
    if (places.length > 0 && answer !== NO_PLACE) {
      const isHeld = (place: WordsPlace) => parts.length === 1 && isAt(place, parts[0]!);
      const place = places[answer ?? 0]!;
      if (!isHeld(place)) {
        moves.set(number, { ...place, target: link.target });
      }
      taken.push(place);
      continue;
    }
    const words = parts.map(wordsOf).join(' ');
    const isWordless = wordsOf(link) === '' && parts.length > 0;
    const stays =
      answer !== NO_PLACE &&
      outside(parts, taken).length === parts.length &&
      (isWordless || shareWord(wordsOf(link), words));
    if (stays) {
      taken.push(...parts);
      const [part] = parts;
      const rest = part && withoutSpace(part);
      if (parts.length === 1 && !isWordless && !isAt(rest!, part!)) {
        moves.set(number, rest);
      }
      const lost = wordsLost(wordsOf(link), words).filter((word) => came.has(word));
      if (lost.length > 0) {
        left.push({ number, line: splitLine(kept, words, lost) });
      } else if (!isWordless && !isBetweenThose(link, parts)) {
        left.push({ number, line: partLine(kept, words) });
      }
      continue;
    }
    moves.set(number, undefined);
    const isTaken = all.length > 0 && places.length === 0;
    const gone = isTaken ? takenLine(kept) : outLine(kept, found?.hasNew ?? false);
    out.push({ number, line: answer === NO_PLACE ? answeredLine(kept) : gone });
  }
  return moves.size === 0 ? [...after] : movedLinks(after, moves);
}

/**
 * The change set of an ingest with each link that a file has as plain words where its words went.
 * A link whose words the file no longer has goes out.
 *
 * @param plan - The plan that the files came in by.
 * @param set - The change set.
 * @param named - Gives a file the name that the result has for it.
 * @param answers - What the person answered of the links that can go to more than one place. One
 *   with no answer goes out, and the result names it.
 */
export async function followedLinks(
  plan: LinkPlan,
  set: ChangeSet,
  named: NamesFile,
  answers: PlaceAnswers,
): Promise<FollowedLinks> {
  const found: FollowedLinks = { set, from: set, unsure: new Map(), left: [], out: [] };
  const texts = new Map<object, DocumentText>();
  const files: { edits: object[]; documents: FileDocuments }[] = [];
  for (const file of new Set([...set.items, ...set.documents].map((each) => each.file))) {
    const items = set.items.flatMap((item) => (item.file === file && item.text ? [item] : []));
    const added = set.documents.filter((each) => each.file === file);
    const was: DocumentText[] = [];
    for (const { item } of items) {
      was.push(await plan.model.documents.promises.text(item));
    }
    const now = [...items.map(({ text }) => text!.document), ...added.map(({ text }) => text)];
    files.push({ edits: [...items, ...added], documents: { file: named(file), was, now } });
  }
  const came = wordsCame(
    files.flatMap(({ documents }) => documents.was),
    files.flatMap(({ documents }) => documents.now),
  );
  for (const { edits, documents } of files) {
    const made = followedIn(documents, plan, answers, came, found);
    for (const [at, each] of edits.entries()) {
      texts.set(each, made[at]!);
    }
  }
  const items = set.items.map((item) =>
    item.text ? { ...item, text: { ...item.text, document: texts.get(item)! } } : item,
  );
  const documents = set.documents.map((each) => ({ ...each, text: texts.get(each)! }));
  return { ...found, set: { ...set, items, documents } };
}
