/**
 * A paragraph's direct look: the font and size of its own text where its style, or
 * with none the body, gives another. Text in a character style has its style's look. A note or
 * Preserve Formatting stays as it is, as Scrivener's Text to Default Formatting leaves it. The
 * markers write no text. So none of them counts. Bold and italic are the pieces' own looks,
 * so a face counts by its family: Menlo-Bold is Menlo-Regular in bold.
 */
import type { DocumentText } from '../document/document.ts';
import { inFace } from '../rtf/font-faces.ts';
import { isSpan } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { DEFAULT_SIZE } from '../rtf/rich-text-format.ts';
import type { PlainLook, PlainLooks } from '../rtf/plain-look.ts';
import type { CharacterFormat, Font } from '../rtf/rich-text.ts';
import { openAfter, openAtText, opensAt, openWhere } from './edit-markers.ts';
import type { Open, OpenAt } from './edit-markers.ts';
import { keepsWithNext } from './keep-with-next.ts';
import { ownSpace } from './paragraph-spacing.ts';
import type { ParagraphSpace } from './paragraph-spacing.ts';
import { paragraphAt, styleAt, styledLook } from './edit-pieces.ts';
import type { ReadParagraph, Styles } from './edit-pieces.ts';

/** The font and size of a paragraph's own text. */
export interface ParagraphLook {
  /** The font's name, in its regular face, as the font table names it: such as `Menlo-Regular`. */
  font: string;
  /** Its size, in points. */
  size: number;
}

/**
 * A paragraph read with its direct look, when it has one, and the space before and after it in
 * points, on each side where that is not its style's.
 */
export type LookedParagraph = ReadParagraph &
  ParagraphSpace & {
    /** Its direct look. Left out when its text is in its style's look, or the body's. */
    look?: ParagraphLook;
    /** Format > Paragraph > Keep with Next is on: it stays on the page of the one after it. */
    keepWithNext?: true;
  };

type TextNode = Extract<MarkupNode, { kind: 'text' }>;

/** A font in its regular face, as these fonts list it. */
const regularFace = (font: Font, fonts: readonly Font[] = []) =>
  inFace({ font, bold: false, italic: false }, fonts).font!;

/** A font's name in its regular face. */
const regular = (font: Font) => regularFace(font).name;

/** The text written in no character style among these nodes, a link's too, but no note's. */
function plainTexts(nodes: readonly MarkupNode[], open: Open, found: TextNode[]): Open {
  let now = open;
  for (const node of nodes) {
    if (node.kind === 'link') {
      now = plainTexts(node.content, now, found);
    } else if (node.kind === 'text' && now.character === undefined) {
      found.push(node);
    } else if (!isSpan(node)) {
      now = openAfter([node], now);
    }
  }
  return now;
}

/**
 * The font macOS puts an emoji in when the text's own font has none, as Scrivener writes it
 * (check-editor's 4A7B7B74 content.rtf, line 50: `\f1 \cf3 \uc0\u55357 \u56589`). The text's
 * look is its font's, so an emoji in it is no look of its own, and a reset leaves it.
 */
const EMOJI_FONT = 'AppleColorEmoji';

/**
 * A paragraph's text written in no character style, but for its emoji, from what is open where it
 * starts.
 */
function paragraphTexts(document: DocumentText, index: number, open: Open): TextNode[] {
  const found: TextNode[] = [];
  plainTexts(paragraphAt(document, index).content, open, found);
  return found.filter(({ format }) => format.font?.name !== EMOJI_FONT);
}

/** The look of the body, which unstyled text is in, as the item's text was before any edit. */
export const bodyLook = async (looks: PlainLooks, item: string): Promise<CharacterFormat> =>
  (await looks.of(item))?.character ?? {};

/** The font and size a paragraph's text takes from its style, or the body's in none. */
function wantedLook(
  project: Styles,
  document: DocumentText,
  index: number,
  body: CharacterFormat,
  open: Open,
) {
  const style = styleAt(project, document, openAtText(document, index, open).paragraph);
  const { font, size } = style ? styledLook(style, body) : body;
  return font && size !== undefined ? { font, size } : undefined;
}

/**
 * The font of text with no font word: the one that `\deff` names, or the table's first (RTF 1.9.1,
 * Default Fonts).
 */
const defaultFont = ({ settings, fonts }: DocumentText): Font | undefined =>
  fonts[Number(settings.deff ?? 0)] ?? fonts[0];

/**
 * A paragraph's direct look: the font and size of its text, when that is not its
 * style's, or with none the body's. Text in more than one look has its first text's that is not
 * its style's, as a paragraph's look is its first text's (a style's sample, a document's plain
 * text). A reset of it puts all of its text back. `open` is what is open where the paragraph
 * starts.
 */
export function directLook(
  project: Styles,
  document: DocumentText,
  index: number,
  body: CharacterFormat,
  open: Open,
): ParagraphLook | undefined {
  const wanted = wantedLook(project, document, index, body, open);
  if (!wanted) {
    return undefined;
  }
  const inherited = { font: defaultFont(document) ?? wanted.font, size: DEFAULT_SIZE };
  const differs = ({ font = inherited.font, size = inherited.size }: CharacterFormat) =>
    regular(font) !== regular(wanted.font) || size !== wanted.size;
  const own = paragraphTexts(document, index, open)
    .map(({ format }) => format)
    .find(differs);
  if (!own) {
    return undefined;
  }
  return { font: regular(own.font ?? inherited.font), size: own.size ?? inherited.size };
}

/**
 * Paragraphs read from a document, each with its direct look, its Keep with Next, and its own
 * space before and after.
 */
export function withLooks(
  project: Styles,
  document: DocumentText,
  read: ReadParagraph[],
  body: CharacterFormat,
): LookedParagraph[] {
  const opens = opensAt(document);
  return read.map((paragraph) => {
    const open = opens[paragraph.paragraph]!;
    const look = directLook(project, document, paragraph.paragraph, body, open);
    const kept = keepsWithNext(document.paragraphs[paragraph.paragraph]!);
    return {
      ...paragraph,
      ...(look ? { look } : {}),
      ...(kept ? { keepWithNext: true } : {}),
      ...ownSpace(project, document, paragraph.paragraph, open),
    };
  });
}

/**
 * Puts a paragraph's text back in the font and size its style gives it, or the body's in none,
 * each in the face its bold and italic call for, as Scrivener writes such text. Its paragraph mark
 * keeps its own look, as Scrivener writes an Attribution line in its style's size and the mark
 * after it in the body's (check-editor's A15FA3A8 content.rtf: `qo.nihi.odi` then `\fs29`). All
 * else it is written in stays. The body is `plain`, the look as the document was before its edits.
 * Given `opens`, it takes what is open where the paragraph starts from that, and reads none of
 * the paragraphs before it.
 */
export function resetLook(
  project: Styles,
  document: DocumentText,
  index: number,
  plain?: PlainLook,
  opens?: OpenAt,
): void {
  const open = openWhere(document, index, opens);
  const wanted = wantedLook(project, document, index, plain?.character ?? {}, open);
  if (!wanted) {
    return;
  }
  const font = regularFace(wanted.font, document.fonts);
  const reset = (format: CharacterFormat) =>
    inFace({ ...format, font, size: wanted.size }, document.fonts);
  for (const node of paragraphTexts(document, index, open)) {
    node.format = reset(node.format);
  }
}
