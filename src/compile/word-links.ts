/**
 * The links that a compile writes as their words, given to the text that comes back from it. The
 * compiled text says nothing of such a link, so its words keep the link that the item holds.
 */
import { alignWords } from '../compare/align.ts';
import type { DocumentText } from '../document/document.ts';
import type { MarkupOptions } from '../document/resolve-markup.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { same } from '../rtf/rich-text.ts';
import type { ReadSides } from './lossy-layout.ts';

/** The link of a character, if it is in one. */
type CharLink = Inline['link'];

/** The text of paragraphs, a line for each, without their notes, and the link of each character. */
interface LinkedText {
  text: string;
  links: CharLink[];
}

/** Paragraphs as their text and the link of each character. */
function linkedText(paragraphs: readonly WrittenParagraph[]): LinkedText {
  const lines = paragraphs.map(({ text }) => text.filter(({ note }) => note === undefined));
  const links = lines.flatMap((pieces, at) => [
    ...(at > 0 ? [undefined] : []),
    ...pieces.flatMap(({ text, link }) => Array.from({ length: text.length }, () => link)),
  ]);
  const text = lines.map((pieces) => pieces.map((piece) => piece.text).join('')).join('\n');
  return { text, links };
}

/** The one link that all the characters from one place to another are in, if they are in one. */
function linkAcross(links: readonly CharLink[], from: number, to: number): CharLink {
  const link = links[from];
  return links.slice(from, to).every((each) => same(each, link)) ? link : undefined;
}

/**
 * The link that each character of a text takes from another version of it. One that a change did not
 * touch keeps its own. One that came takes the link that all it replaced is in, or, where it
 * replaced nothing, the link that the characters on both sides of it are in.
 */
function linksNow({ text: was, links }: LinkedText, now: string): CharLink[] {
  const found: CharLink[] = [];
  let at = 0;
  for (const { start, end, nowStart, nowEnd } of alignWords(was, now)) {
    found.push(...links.slice(at, start));
    const link =
      end > start
        ? linkAcross(links, start, end)
        : start > 0 && linkAcross([links[start - 1], links[start]], 0, 2);
    found.push(...Array.from({ length: nowEnd - nowStart }, () => link || undefined));
    at = end;
  }
  return [...found, ...links.slice(at)];
}

/** A piece in parts, each in the link that its characters take. One in a link of its own stays. */
function linkedPieces(piece: Inline, links: readonly CharLink[]): Inline[] {
  const parts: Inline[] = [];
  for (const [at, character] of piece.text.split('').entries()) {
    const link = links[at];
    const last = parts.at(-1);
    if (last && same(last.link, link)) {
      last.text += character;
    } else {
      parts.push({ ...piece, ...(link ? { link } : {}), text: character });
    }
  }
  return parts;
}

/** The IDs of a document's comments and linked footnotes that a compile writes. */
export const writtenNotes = (
  { comments }: Pick<DocumentText, 'comments'>,
  { removeComments, removeFootnotes }: Pick<MarkupOptions, 'removeComments' | 'removeFootnotes'>,
): ReadonlySet<string> =>
  new Set(
    comments
      .filter(({ footnote }) => !(footnote ? removeFootnotes : removeComments))
      .map(({ id }) => id),
  );

/** Where each line of a text starts, by what the line says. */
function lineStarts(text: string): Map<string, number[]> {
  const starts = new Map<string, number[]>();
  let at = 0;
  for (const line of text.split('\n')) {
    starts.set(line, [...(starts.get(line) ?? []), at]);
    at += line.length + 1;
  }
  return starts;
}

/**
 * The link that each character of a text takes from another version of it, whose lines can have
 * moved. A line that both hold takes its own links, wherever it is. Each other line takes the links
 * that are left, in order.
 */
function linksAcross({ text: was, links }: LinkedText, now: string): CharLink[] {
  const left = [...links];
  const moved: { at: number; own: CharLink[] }[] = [];
  const starts = lineStarts(now);
  for (const [line, from] of lineStarts(was)) {
    const to = starts.get(line) ?? [];
    for (const [index, start] of from.length === to.length ? from.entries() : []) {
      moved.push({ at: to[index]!, own: links.slice(start, start + line.length) });
      left.fill(undefined, start, start + line.length);
    }
  }
  const found = linksNow({ text: was, links: left }, now);
  for (const { at, own } of moved) {
    found.splice(at, own.length, ...own);
  }
  return found;
}

/** Paragraphs with the links that their characters take from the item. */
function withLinks(paragraphs: readonly WrittenParagraph[], held: LinkedText): WrittenParagraph[] {
  const links = linksAcross(held, linkedText(paragraphs).text);
  let at = 0;
  return paragraphs.map((paragraph) => {
    const text = paragraph.text.flatMap((piece) => {
      if (piece.note !== undefined) {
        return [piece];
      }
      const own = links.slice(at, at + piece.text.length);
      at += piece.text.length;
      return piece.link === undefined ? linkedPieces(piece, own) : [piece];
    });
    at += 1;
    return { ...paragraph, text };
  });
}

/**
 * Both sides of a stretch with each link that the compile wrote as its words, as the item holds it.
 *
 * @param sides - The paragraphs of the stretch as the compile wrote them, and now.
 * @param held - The paragraphs that the item holds there.
 * @param written - The IDs of the item's comments and linked footnotes that the compile writes.
 */
export function withWordLinks(
  sides: ReadSides,
  held: readonly WrittenParagraph[],
  written: ReadonlySet<string>,
): ReadSides {
  const own = linkedText(held);
  const printed = linksNow(linkedText(sides.was), own.text);
  const links = own.links.map((link, at) =>
    printed[at] !== undefined || (link?.kind === 'comment' && !written.has(link.id))
      ? undefined
      : link,
  );
  if (links.every((link) => link === undefined)) {
    return sides;
  }
  const words = { text: own.text, links };
  return { was: withLinks(sides.was, words), now: withLinks(sides.now, words) };
}
