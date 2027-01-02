/**
 * The space that sets new text apart from the paragraphs beside it. A paragraph right above a list
 * holds no space, as the list sets it apart. One in a style can hold none, as an empty paragraph after
 * it does. New text between the two takes that away, so the new text holds the space itself.
 */
import type { DocumentText } from '../document/document.ts';
import { DEFAULT_SIZE, spaceOfLines } from '../document/paragraph-spacing.ts';
import { leadingMarkers, openAfter, openAtText, openFrom, openNear } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import { isRawName } from '../markdown/raw-names.ts';
import { firstText } from './edit-pieces.ts';
import type { Styles } from './edit-pieces.ts';
import { inTable } from './edit-places.ts';
import { readWhole } from './plain-neighbour.ts';
import { TWIPS_PER_POINT } from './paragraph-spacing.ts';
import { same } from '../rtf/rich-text.ts';
import type { ParagraphFormat } from '../rtf/rich-text.ts';

/** Whether a paragraph holds nothing but markers. */
export const isEmptyParagraph = (paragraph: Paragraph): boolean =>
  leadingMarkers(paragraph) === paragraph.content.length;

/** Whether a paragraph holds text outside a list and a table. */
const isText = (paragraph: Paragraph | undefined): paragraph is Paragraph =>
  paragraph !== undefined &&
  !paragraph.marker &&
  !inTable(paragraph) &&
  !isEmptyParagraph(paragraph);

/** Whether a paragraph is text with no space after it. */
const isTight = (paragraph: Paragraph | undefined): paragraph is Paragraph =>
  isText(paragraph) && !paragraph.format.spaceAfter;

/** New paragraphs of a document, by the first one and how many there are. */
interface Place {
  first: number;
  count: number;
}

/** The space from a paragraph to the one after it, in twips. */
const spaceBetween = (one: Paragraph, next: Paragraph): number =>
  (one.format.spaceAfter ?? 0) + (next.format.spaceBefore ?? 0);

/**
 * The space between the two paragraphs of text in no style nearest to the new ones, in twips. The two
 * on either side of the new ones are the nearest. None where no two stand side by side. The search goes
 * out from the new ones, and stops at the first two.
 */
function plainGap(
  document: DocumentText,
  { first, count }: Place,
  opens: OpenAt = readWhole(document),
): number | undefined {
  const { paragraphs } = document;
  const plainAt = (index: number, open: () => Open) => {
    const paragraph = paragraphs[index];
    return isText(paragraph) && openAtText(document, index, open()).paragraph === undefined
      ? paragraph
      : undefined;
  };
  let [back, ahead] = [first - 1, first + count];
  let open = openFrom(document, Math.max(back, 0), opens(Math.max(back, 0)), ahead);
  let above = plainAt(back, () => opens(back));
  let below = plainAt(ahead, () => open);
  if (above && below) {
    return spaceBetween(above, below);
  }
  while (back > 0 || ahead < paragraphs.length) {
    back -= 1;
    const before = plainAt(back, () => opens(back));
    if (before && above) {
      return spaceBetween(before, above);
    }
    above = before;
    open = openAfter(paragraphs[ahead]?.content ?? [], open);
    ahead += 1;
    const after = plainAt(ahead, () => open);
    if (below && after) {
      return spaceBetween(below, after);
    }
    below = after;
  }
  return undefined;
}

/** A paragraph's formatting with no space before or after it. */
export function withoutSpace({
  spaceBefore: _before,
  spaceAfter: _after,
  ...format
}: ParagraphFormat): ParagraphFormat {
  return format;
}

/** An empty line of a paragraph's text, in twips. */
const lineOf = ({ content }: Paragraph): number =>
  spaceOfLines(1, firstText(content)?.format.size ?? DEFAULT_SIZE) * TWIPS_PER_POINT;

/** Whether a style of a document, by its index there, is one of raw markup. */
const isRawStyle = (
  { styles }: Pick<Styles, 'styles'>,
  { styleIds }: DocumentText,
  index: number,
): boolean => styles.some(({ id, name }) => id === styleIds[index] && isRawName(name));

/**
 * Gives new text the space that sets it apart, where a paragraph beside it held none for what stood
 * there before. It is the space between the nearest paragraphs in no style, or else one empty line. An
 * empty paragraph there holds no space, so its words can come and go. The paragraphs beside the new
 * text stay as they are. An empty paragraph below the new text writes its empty line itself, so plain
 * text right above it holds no space after it.
 *
 * An empty paragraph between two blocks of one style only parts them, as such a style writes the line
 * break after its text itself. So words there take no space before them. Raw markup writes none. So new
 * text right under raw markup takes space before it, also where no empty paragraph stood there.
 *
 * @param project - The project's styles.
 * @param document - The document, with the new text in it. Changed in place.
 * @param place - The new paragraphs.
 * @param inGap - Whether an empty paragraph stood there: the one that the new ones went in before, or
 *   the one that new words went in.
 * @param opens - What is open where each paragraph up to the new ones starts, from a caller that knows
 *   it. Without it, a read from the document's start finds it.
 */
export function setTextApart(
  project: Pick<Styles, 'styles'>,
  document: DocumentText,
  place: Place,
  inGap: boolean,
  opens?: OpenAt,
): void {
  const { paragraphs } = document;
  const { first, count } = place;
  const [above, below, next] = [first - 1, first + count, first + count + 1].map(
    (index) => paragraphs[index],
  );
  const isUnderText = isTight(above) && below?.marker !== undefined;
  const isOverText = isTight(below) && next?.marker !== undefined;
  if (!isTight(above) && !isOverText) {
    return;
  }
  const near = openNear(document, first, opens);
  const lookAt = (index: number): Open =>
    paragraphs[index] ? openAtText(document, index, near(index)) : {};
  const styleAt = (index: number) => lookAt(index).paragraph;
  const beside = styleAt(first - 1);
  const isUnderRaw = beside !== undefined && isRawStyle(project, document, beside);
  const isInGap = isTight(above) && (inGap || isUnderRaw);
  // Markdown starts a block in a style right under plain text with no empty line.
  const isUnder =
    beside === undefined
      ? isUnderText && styleAt(first) === undefined
      : isInGap && lookAt(first - 1).heading === undefined && styleAt(first) !== beside;
  if (!isUnder && !(isOverText && styleAt(first + count) === undefined)) {
    return;
  }
  // New paragraphs go in before the empty one, and words go in it.
  const isOverGap = below !== undefined && isEmptyParagraph(below);
  const beyond = first + count + Number(isOverGap);
  const isParted = beside !== undefined && beside === styleAt(beyond) && !isUnderRaw;
  const gap = plainGap(document, place, opens);
  for (let index = first; index < first + count; index += 1) {
    const paragraph = paragraphs[index]!;
    if (isEmptyParagraph(paragraph)) {
      paragraph.format = withoutSpace(paragraph.format);
      continue;
    }
    const { spaceBefore = 0, spaceAfter = 0 } = paragraph.format;
    const space = gap ?? lineOf(paragraph);
    if (space === 0 || !isText(paragraph)) {
      continue;
    }
    const isPlain = styleAt(index) === undefined;
    const isBare = isPlain && spaceBefore === 0 && spaceAfter === 0;
    const isLast = index === first + count - 1;
    const after = isPlain && isOverGap && isLast ? 0 : space;
    paragraph.format = {
      ...paragraph.format,
      ...((isBare || after === 0) && { spaceAfter: after }),
      ...(isUnder && !isParted && index === first && { spaceBefore: Math.max(spaceBefore, space) }),
    };
  }
}

/**
 * Sets text apart from the text that comes right under it, once the empty paragraphs between the two go.
 * Those wrote the empty line there, so `setTextApart` gave the text above them space before it alone. It
 * now takes the same space after it. Any other text stays as it is.
 *
 * @param document - The document, without the empty paragraphs. Changed in place.
 * @param index - The paragraph that stood under them.
 * @param opens - What is open where each paragraph starts, as `setTextApart` takes it.
 */
export function setApartAgain(document: DocumentText, index: number, opens?: OpenAt): void {
  const { paragraphs } = document;
  const [above, below] = [paragraphs[index - 1], paragraphs[index]];
  if (!isTight(above) || !isText(below) || below.format.spaceBefore) {
    return;
  }
  const startOf = opens ?? openNear(document, 0);
  const styleAt = (at: number) => openAtText(document, at, startOf(at)).paragraph;
  let first = index - 1;
  while (first > 0 && isText(paragraphs[first]) && styleAt(first) === undefined) {
    first -= 1;
  }
  const space = paragraphs[first + 1]!.format.spaceBefore ?? 0;
  const isUnderStyle = isText(paragraphs[first]) && styleAt(first) !== undefined;
  if (isUnderStyle && first < index - 1 && space > 0) {
    above.format = { ...above.format, spaceAfter: space };
  }
}

/**
 * Takes the space that `setTextApart` gave a paragraph off again, once its words go. A paragraph with
 * any other space keeps it.
 *
 * @param project - The project's styles.
 * @param document - The document, with the paragraph empty in it. Changed in place.
 * @param index - The paragraph.
 * @param was - The paragraph with its words, as it was before.
 * @param opens - What is open where each paragraph up to this one starts, as `setTextApart` takes it.
 */
export function takeSpaceBack(
  project: Pick<Styles, 'styles'>,
  document: DocumentText,
  index: number,
  was: Paragraph,
  opens?: OpenAt,
): void {
  const now = document.paragraphs[index]!;
  const bare = withoutSpace(was.format);
  const filled = { ...was, format: bare };
  document.paragraphs[index] = filled;
  setTextApart(project, document, { first: index, count: 1 }, true, opens);
  document.paragraphs[index] = now;
  if (same(filled.format, was.format)) {
    now.format = bare;
  }
}
