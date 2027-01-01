/** Typed edits on how a paragraph's text looks: its character styles, bold and italic. */
import type { DocumentText } from '../document/document.ts';
import { openAfter, openAtText, openWhere, transition } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import {
  EditError,
  firstText,
  isPiece,
  namedStyle,
  paragraphAt,
  STRIKE,
  styleAt,
  styledLook,
  styleIndex,
  UNDERLINE,
} from './edit-pieces.ts';
import type { Styles } from './edit-pieces.ts';
import { plainNeighbour } from './plain-neighbour.ts';
import { isSpan, markupText } from '../rtf/markup.ts';
import type { MarkupNode, SpanNode } from '../rtf/markup.ts';
import { withoutLooks } from '../rtf/font-faces.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import { isDrawn } from '../rtf/rich-text.ts';
import type { CharacterFormat, DrawnLine } from '../rtf/rich-text.ts';
import { withScript } from '../rtf/raised-text.ts';
import type { RaisedText } from '../rtf/raised-text.ts';

/** The formatting a node with text in it starts in. */
export function formatOf(node: MarkupNode): CharacterFormat {
  return 'format' in node ? node.format : formatOf(node.content[0]!);
}

/** These nodes with plain text cut at a place in their text, in a link too. Others stop. */
function cutAt(nodes: MarkupNode[], at: number): MarkupNode[] {
  let total = 0;
  return nodes.flatMap((node): MarkupNode[] => {
    const offset = at - total;
    const { length } = markupText([node]);
    total += length;
    if (offset <= 0 || offset >= length) {
      return [node];
    }
    if (node.kind === 'link') {
      return [{ ...node, content: cutAt(node.content, offset) }];
    }
    if (node.kind !== 'text') {
      throw new EditError("A style can't start or end partway through a placeholder tag.");
    }
    const parts = [node.text.slice(0, offset), node.text.slice(offset)];
    return parts.map((text) => ({ ...node, text }));
  });
}

/** A format outside a link, as the library writes a marker beside one. */
export function withoutField(format: CharacterFormat): CharacterFormat {
  const { field: _, ...rest } = format;
  return rest;
}

/** A format in a look: what marks the text itself stays, and the look gives the rest. */
export function inLook(format: CharacterFormat, look: CharacterFormat): CharacterFormat {
  const { font: _font, size: _size, color: _color, background: _background, ...marks } = format;
  return { ...look, ...marks };
}

/** Whether a character style opens here and closes straight after, around nothing. */
export const holdsNothing = (first: MarkupNode | undefined, next: MarkupNode | undefined) =>
  first?.kind === 'style' &&
  next?.kind === 'style' &&
  first.scope === 'character' &&
  next.closing &&
  !first.closing &&
  first.index === next.index;

/** A character style as what is open, or none. */
const openCharacter = (character: number | undefined): Open =>
  character === undefined ? {} : { character };

/**
 * These nodes with a stretch of their text in a character style, or in none. Only style markers
 * go in and out around it: what is between them stays as it was, whatever else it holds. A
 * stretch that starts or ends in a link has its marker there, in the link's formatting, so the
 * link stays one link. One that starts where a link does starts in it, and closes in it when it
 * ends there. That is how `inlineNodes` writes a linked piece, so the compile writes the style
 * inside the link. Given a `look`, text that leaves a style takes it, or it would still look like
 * the style. A style left with nothing in it goes.
 */
function styledNodes(
  nodes: MarkupNode[],
  { start, end }: { start: number; end: number },
  open: Open,
  style: number | undefined,
  look?: CharacterFormat,
): MarkupNode[] {
  const wanted = openCharacter(style);
  let at = 0;
  let { character } = open;
  let started: CharacterFormat | undefined;
  let ended = false;
  const cutsNode = (from: number, length: number) =>
    [start, end].some((place) => from < place && place < from + length);
  const walk = (list: MarkupNode[], inLink: boolean): MarkupNode[] => {
    const out: MarkupNode[] = [];
    let opened = false;
    const finish = (format: CharacterFormat) => {
      out.push(...transition(wanted, openCharacter(character), format));
      started = undefined;
      ended = true;
    };
    for (const node of list) {
      const { length } = markupText([node]);
      if (started && at === end) {
        finish(inLink ? formatOf(out.at(-1)!) : started);
      }
      const entered = node.kind === 'link' && at === start && length > 0;
      if (!started && !ended && at === start && length > 0 && !entered) {
        started = withoutField(formatOf(node));
        const format = inLink ? formatOf(node) : started;
        out.push(...transition(openCharacter(character), wanted, format));
        opened = true;
      }
      if (node.kind === 'style' && node.scope === 'character') {
        ({ character } = openAfter([node], openCharacter(character)));
        if (!started) {
          out.push(node);
        }
      } else if (node.kind === 'link' && (started || entered || cutsNode(at, length))) {
        out.push({ ...node, content: walk(node.content, true) });
      } else {
        ({ character } = openAfter([node], openCharacter(character)));
        const leaves = look && started && character !== undefined && node.kind === 'text';
        out.push(leaves ? { ...node, format: inLook(node.format, look) } : node);
        at += length;
      }
    }
    // A stretch that opened in a link and ends where the link does closes in it too.
    if (started && !inLink) {
      finish(started);
    } else if (started && opened && at === end) {
      finish(formatOf(out.at(-1)!));
    }
    return out;
  };
  const styled = walk(cutAt(cutAt(nodes, start), end), false);
  return styled.filter(
    (node, place) =>
      !holdsNothing(node, styled[place + 1]) && !holdsNothing(styled[place - 1], node),
  );
}

/** The piece of a paragraph that is a note with text. Any other stops. */
export function noteAt(paragraph: Paragraph, at: number, piece: number): SpanNode {
  const note = paragraph.content.filter(isPiece)[piece];
  if (!note || !isSpan(note)) {
    throw new EditError(`Piece ${piece} of paragraph ${at} is not a note with text.`);
  }
  return note;
}

/** The first text of a paragraph that is in no character style, from what is open where it starts. */
export function unstyledText(nodes: readonly MarkupNode[], start: Open) {
  let open = start;
  for (const node of nodes) {
    if (node.kind === 'text' && open.character === undefined) {
      return node;
    }
    open = openAfter([node], open);
  }
  return undefined;
}

/**
 * The look of plain text in a paragraph: its style's, or the plain text nearest it. A style that
 * leaves the face to the text takes it from that text. In a document with none, it comes from the
 * project's plain text (`PlainLooks`), or else from the paragraph's own text in no character style,
 * such as in a document of list items. So its text keeps a font: without one, RTF's `\plain` puts
 * it in the document's first. Bold, italic, underline and strike are the words' own, so the look
 * has none of them from the text it comes from. Given `opens`, it takes what is open where a
 * paragraph starts from that, and reads none of the paragraphs before this one.
 */
export function lookOf(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  projectPlain?: CharacterFormat,
  opens?: OpenAt,
) {
  const open = openWhere(document, paragraph, opens);
  const named = styleAt(project, document, openAtText(document, paragraph, open).paragraph);
  const neighbour = plainNeighbour(document, paragraph, false, opens);
  const text = neighbour && firstText(neighbour.content);
  const own = () => unstyledText(document.paragraphs[paragraph]!.content, open);
  const near = text ?? (projectPlain ? undefined : own());
  const plain = near ? withoutLooks(near.format, document.fonts) : projectPlain;
  return named ? styledLook(named, plain ?? {}) : plain;
}

/** The look of text in a paragraph that is in no character style. */
export const plainTextLook = (
  project: Styles,
  document: DocumentText,
  paragraph: number,
  plain: PlainLook | undefined,
  opens?: OpenAt,
) => lookOf(project, document, paragraph, plain?.character, opens) ?? {};

/**
 * Puts a stretch of a paragraph's text in a character style, or in none. Given a `piece`, the
 * stretch is of the note it is, by offsets into the note's text. A style in a note starts and
 * ends in it. An annotation holds no styles: it keeps Scrivener's markup as typed. Text a style
 * leaves takes the paragraph's look, as a note's text keeps its own. Given `opens`, it takes what
 * is open where a paragraph starts from that, and reads none of the paragraphs before this one.
 */
export function styleRange(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  { piece, ...range }: { start: number; end: number; piece?: number },
  style: string | undefined,
  plain?: PlainLook,
  opens?: OpenAt,
): void {
  const target = paragraphAt(document, paragraph);
  const index = style === undefined ? undefined : styleIndex(document, namedStyle(project, style));
  if (piece === undefined) {
    const open = openWhere(document, paragraph, opens);
    const look =
      index === undefined ? plainTextLook(project, document, paragraph, plain, opens) : undefined;
    target.content = styledNodes(target.content, range, open, index, look);
    return;
  }
  const note = noteAt(target, paragraph, piece);
  if (note.kind === 'annotation') {
    throw new EditError('An annotation cannot hold a style.');
  }
  note.content = styledNodes(note.content, range, {}, index);
}

/**
 * A stretch of text given a look, or not: bold, italic, underlined, struck through or raised. A look
 * left out stays as it is.
 */
export interface LookChange {
  /** Where the stretch starts in the paragraph's text. */
  start: number;
  /** Where it ends, past its last character. */
  end: number;
  /** Bold, or not. */
  bold?: boolean;
  /** Italic, or not. */
  italic?: boolean;
  /** Underlined, or not. */
  underline?: boolean;
  /** Struck through, or not. */
  strike?: boolean;
  /** A superscript, a subscript, or neither. */
  script?: RaisedText | 'none';
}

/** A line as a change leaves it: the one drawn already stays as it was, with its kind and colour. */
function lineChanged(was: DrawnLine | undefined, now: boolean | undefined, drawn: DrawnLine) {
  if (now === undefined) {
    return was;
  }
  if (!now) {
    return undefined;
  }
  return isDrawn(was) ? was : drawn;
}

/**
 * Text with a look changed, and the rest of its looks kept. The library turns off a look it
 * had, and does not unset it, so that text in a bold or italic face goes back to its family's
 * regular one.
 */
function lookChanged(node: MarkupNode, change: LookChange): MarkupNode {
  if (node.kind !== 'text') {
    return node;
  }
  const {
    bold: wasBold,
    italic: wasItalic,
    underline: wasUnder,
    strike: wasStruck,
    ...rest
  } = node.format;
  const underline = lineChanged(wasUnder, change.underline, UNDERLINE);
  const strike = lineChanged(wasStruck, change.strike, STRIKE);
  const nowBold = change.bold ?? wasBold;
  const nowItalic = change.italic ?? wasItalic;
  const format = {
    ...rest,
    ...(nowBold || wasBold !== undefined ? { bold: nowBold === true } : {}),
    ...(nowItalic || wasItalic !== undefined ? { italic: nowItalic === true } : {}),
    ...(underline ? { underline } : {}),
    ...(strike ? { strike } : {}),
  };
  return { ...node, format: change.script ? withScript(format, change.script) : format };
}

/** These nodes, whose text starts at `from`, with a look changed on what the stretch covers. */
function looksChanged(nodes: MarkupNode[], change: LookChange, from: number): MarkupNode[] {
  let at = from;
  return nodes.map((node) => {
    const start = at;
    at += markupText([node]).length;
    if (start >= change.end || at <= change.start) {
      return node;
    }
    if (node.kind !== 'link') {
      return lookChanged(node, change);
    }
    return { ...node, content: looksChanged(node.content, change, start) };
  });
}

/** Changes a look of a stretch of a paragraph's text. */
export function changeLook(document: DocumentText, paragraph: number, change: LookChange): void {
  const target = paragraphAt(document, paragraph);
  const cut = cutAt(cutAt(target.content, change.start), change.end);
  target.content = looksChanged(cut, change, 0);
}
