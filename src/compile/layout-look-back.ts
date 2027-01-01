/**
 * The text that comes back from a style that gives it bold or italics. Each character
 * keeps the look that the item holds, so the look that the style gives does not go into the project.
 */
import { alignWords } from '../compare/align.ts';
import { withGiven } from '../document/direct-look.ts';
import type { GivenLook } from '../document/direct-look.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { CompileInput } from '../project/model.ts';
import { withoutTextStyle } from './lossy-layout.ts';
import type { ReadSides } from './lossy-layout.ts';
import type { SectionLayout } from './section-layout.ts';

/** The bold and italics of a character. */
interface CharLook {
  bold: boolean;
  italic: boolean;
}

/** The bold and italics that a piece of a paragraph has from its styles, or none. */
type Giver = (paragraph: WrittenParagraph, piece: Inline) => GivenLook | undefined;

/**
 * What gives text bold or italics: the styles of the format, where the compile converts rich text.
 * None where nothing gives any.
 */
function giverOf({
  settings,
  format,
}: Pick<CompileInput, 'settings' | 'format'>): Giver | undefined {
  if (!settings.text.richText || ![...format.styles.values()].some(({ look }) => look)) {
    return undefined;
  }
  const lookIn = (name: string | undefined) =>
    name === undefined ? undefined : format.styles.get(name)?.look;
  return (paragraph, piece) => {
    const given = withGiven(undefined, lookIn(paragraph.style), lookIn(piece.style));
    return given.bold || given.italic
      ? { ...(given.bold ? { bold: true } : {}), ...(given.italic ? { italic: true } : {}) }
      : undefined;
  };
}

/** The text of paragraphs, a line for each, with the bold and italics of each character. */
function looksOf(paragraphs: readonly WrittenParagraph[]): { text: string; looks: CharLook[] } {
  let text = '';
  const looks: CharLook[] = [];
  for (const [at, { text: pieces }] of paragraphs.entries()) {
    if (at > 0) {
      text += '\n';
      looks.push({ bold: false, italic: false });
    }
    for (const piece of pieces.filter(({ note }) => note === undefined)) {
      text += piece.text;
      const look = { bold: piece.bold === true, italic: piece.italic === true };
      looks.push(...Array.from({ length: piece.text.length }, () => look));
    }
  }
  return { text, looks };
}

/**
 * The bold and italics of each character of a text, as the item holds them: a character that a
 * change did not touch takes its own, and one that a change brings takes what all the words it
 * replaced have, or else what the characters on both sides of it have.
 */
function heldLooks(held: { text: string; looks: CharLook[] }, now: string): CharLook[] {
  const hunks = alignWords(held.text, now);
  const all = (from: number, to: number, key: keyof CharLook) =>
    held.looks
      .slice(from, to)
      .every((look, at) => look[key] || held.text[from + at]!.trim() === '');
  const looks: CharLook[] = [];
  let shift = 0;
  let next = 0;
  for (let at = 0; at < now.length; at += 1) {
    while (hunks[next] !== undefined && hunks[next]!.nowEnd <= at && hunks[next]!.nowStart < at) {
      shift +=
        hunks[next]!.end - hunks[next]!.start - (hunks[next]!.nowEnd - hunks[next]!.nowStart);
      next += 1;
    }
    const hunk = hunks[next];
    if (hunk !== undefined && at >= hunk.nowStart && at < hunk.nowEnd) {
      const [from, to] =
        hunk.end > hunk.start ? [hunk.start, hunk.end] : [hunk.start - 1, hunk.start + 1];
      const inside = from >= 0 && to <= held.text.length;
      looks.push({
        bold: inside && all(from, to, 'bold'),
        italic: inside && all(from, to, 'italic'),
      });
    } else {
      looks.push(held.looks[at + shift]!);
    }
  }
  return looks;
}

/** A paragraph's pieces in a look that is given to them, with the bold and italics that the item holds. */
function heldPieces(
  giver: Giver,
  paragraph: WrittenParagraph,
  looks: readonly CharLook[],
): WrittenParagraph {
  let at = 0;
  const text = paragraph.text.flatMap((piece): Inline[] => {
    if (piece.note !== undefined) {
      return [piece];
    }
    const own = looks.slice(at, at + piece.text.length);
    at += piece.text.length;
    const given = giver(paragraph, piece);
    if (!given) {
      return [piece];
    }
    const parts: Inline[] = [];
    for (let index = 0; index < piece.text.length; index += 1) {
      const char = piece.text[index]!;
      const look = {
        bold: given.bold ? own[index]!.bold : piece.bold === true,
        italic: given.italic ? own[index]!.italic : piece.italic === true,
      };
      const last = parts.at(-1);
      if (last && (last.bold === true) === look.bold && (last.italic === true) === look.italic) {
        last.text += char;
      } else {
        const { bold: _bold, italic: _italic, ...rest } = piece;
        parts.push({
          ...rest,
          text: char,
          ...(look.bold ? { bold: true } : {}),
          ...(look.italic ? { italic: true } : {}),
        });
      }
    }
    return parts;
  });
  return { ...paragraph, text };
}

/** Paragraphs read back, with the bold and italics of each character as the item holds them. */
function withHeldLooks(
  giver: Giver,
  held: { text: string; looks: CharLook[] },
  paragraphs: readonly WrittenParagraph[],
): WrittenParagraph[] {
  const { text } = looksOf(paragraphs);
  const looks = heldLooks(held, text);
  let at = 0;
  return paragraphs.map((paragraph) => {
    const length = looksOf([paragraph]).text.length;
    const kept = heldPieces(giver, paragraph, looks.slice(at, at + length));
    at += length + 1;
    return kept;
  });
}

/** A paragraph's text, with its bold and italics. */
const plainOf = (paragraph: WrittenParagraph) => looksOf([paragraph]);

/** Whether some text of a paragraph is in bold or italics of its own. */
const hasLook = (paragraph: WrittenParagraph) =>
  plainOf(paragraph).looks.some(({ bold, italic }) => bold || italic);

/** Whether two paragraphs have one text and one style. */
const isSame = (one: WrittenParagraph, other: WrittenParagraph) =>
  one.style === other.style && plainOf(one).text === plainOf(other).text;

/**
 * Refuses a change of a paragraph whose style the compiled text does not show, as a paragraph after
 * the first in a style that opens an alert. Its marks are the style's, so they would come back as
 * bold or italics of its own.
 *
 * @throws {@link EditError} Where such a paragraph has other text now.
 */
function refuseUnshownStyle(
  giver: Giver,
  held: readonly WrittenParagraph[],
  { was, now }: ReadSides,
): void {
  const unshown = was.filter(
    (read) =>
      hasLook(read) &&
      !now.some((each) => isSame(each, read)) &&
      held.some(
        (own) =>
          own.style !== read.style &&
          !hasLook(own) &&
          plainOf(own).text === plainOf(read).text &&
          own.text.some((piece) => giver(own, piece) !== undefined),
      ),
  );
  const changed = unshown.find(({ style }) =>
    now.some(
      (each) => each.style === style && hasLook(each) && !was.some((read) => isSame(each, read)),
    ),
  );
  if (changed) {
    throw new EditError(
      `The text "${plainOf(changed).text}" is in a style that the file does not show, so the bold or the italics of the style would come back as the text's own.`,
    );
  }
}

/**
 * Paragraphs read back without the bold and italics that the styles of the format give them. Each character keeps the look that the item holds, and new text takes the look of the text
 * it replaces.
 *
 * @param model - The compile, whose format holds the styles.
 * @param held - The item's paragraphs there.
 * @param sides - The paragraphs read back.
 * @throws {@link EditError} Where a change is in a style that the file does not show, whose look
 *   would come back as the text's own.
 */
export function withoutStyleLook(
  model: Pick<CompileInput, 'settings' | 'format'>,
  held: readonly WrittenParagraph[],
  sides: ReadSides,
): ReadSides {
  const giver = giverOf(model);
  if (!giver) {
    return sides;
  }
  refuseUnshownStyle(giver, held, sides);
  const own = looksOf(held);
  return {
    was: withHeldLooks(giver, own, sides.was),
    now: withHeldLooks(giver, own, sides.now),
  };
}

/** Paragraphs read back without the look of the format's styles, then without the layout's styles. */
export const withoutLayoutText = (
  layout: SectionLayout | undefined,
  model: Pick<CompileInput, 'settings' | 'format'>,
  held: readonly WrittenParagraph[],
  sides: ReadSides,
): ReadSides => withoutTextStyle(layout, held, withoutStyleLook(model, held, sides));
