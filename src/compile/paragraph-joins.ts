/**
 * The joins between an item's paragraphs: the empty paragraphs that set two Markdown blocks apart
 * where the compile writes no empty line between them.
 */
import { plainText } from '../compare/text-compare.ts';
import { isBlank } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { isCodeStyle } from '../markdown/code-styles.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Gaps } from './file-gaps.ts';
import { frontCount } from './front-back.ts';

/** Whether a paragraph holds no words. */
export const empty = ({ text }: WrittenParagraph) => isBlank(plainText(text));

/** Whether a paragraph is an empty line between two blocks. An empty cell is part of its table. */
export const isGap = (paragraph: WrittenParagraph) =>
  paragraph.cell === undefined && empty(paragraph);

/**
 * Whether two paragraphs side by side are one Markdown block: two cells of one table, or two lines
 * of code in one style. Two code blocks side by side in one style would compile as one, so the
 * import never makes them.
 */
const oneBlock = (a: WrittenParagraph, b: WrittenParagraph, roles: StyleRoles) =>
  (a.cell !== undefined && a.cell.table === b.cell?.table) ||
  (a.style === b.style && isCodeStyle(a.style, roles));

/**
 * Whether two paragraphs side by side are two Markdown blocks, which an empty line must set apart:
 * neither is an empty line, they are not two items of a list, and they are not one block.
 */
export const apart = (a: WrittenParagraph, b: WrittenParagraph, roles: StyleRoles) =>
  !isGap(a) &&
  !isGap(b) &&
  (a.list === undefined || b.list === undefined) &&
  !oneBlock(a, b, roles);

/** The empty lines that the compile writes before and after each paragraph, by its index. */
export type SpacedAt = (paragraph: number) => { before: number; after: number };

/** Whether a file has two paragraphs on lines side by side, where one of them came. */
export const isBeside = (above: WrittenParagraph, below: WrittenParagraph, gaps: Gaps): boolean =>
  (gaps.get(above)?.after ?? gaps.get(below)?.before) === 0;

/** Whether a list or a table starts or ends between two paragraphs side by side. */
const isEdge = (above: WrittenParagraph, below: WrittenParagraph) =>
  (above.list === undefined) !== (below.list === undefined) ||
  (above.cell === undefined) !== (below.cell === undefined);

/** Whether a paragraph is no item of a list and no cell of a table. */
const isPlain = ({ list, cell }: WrittenParagraph) => list === undefined && cell === undefined;

/** Two paragraphs side by side, with what the item held before the change. */
interface Join {
  above: WrittenParagraph;
  below: WrittenParagraph;
  /** What the item held after `above`. */
  next: WrittenParagraph | undefined;
  /** Whether the item held a list or a table side by side with other text. */
  holdsEdges: boolean;
}

/**
 * Whether the compile sets two paragraphs side by side apart with an empty line that is no spacing
 * of theirs, as `separateBlocks` writes it: at each end of a list or a table that it converts,
 * between two other paragraphs of rich text that it converts, but for two of raw markup, and where the
 * text of one, or the text that a style writes around it, has a line break there. `next` is the
 * paragraph that the item held after `above`.
 * Where `next` is empty, the item sets the two apart itself. A format that writes no spacing sets a
 * list or a table apart by an empty paragraph, whose empty line the compile then writes in place of
 * its own, unless the item held a list or a table with none.
 */
function setApart(
  { format, settings }: Pick<ScrivenerModel, 'format' | 'settings'>,
  { above, below, next, holdsEdges }: Join,
): boolean {
  if (next !== undefined && isGap(next)) {
    return false;
  }
  if (
    settings.text.convertLists &&
    isEdge(above, below) &&
    (format.paragraphSpacing || holdsEdges)
  ) {
    return true;
  }
  const isRaw = ({ style = '' }: WrittenParagraph) => format.styles.get(style)?.rawMarkup === true;
  const isConverted = settings.text.richText !== undefined && isPlain(above) && isPlain(below);
  if (isConverted && !(isRaw(above) && isRaw(below))) {
    return true;
  }
  if (plainText(above.text).endsWith('\n') || plainText(below.text).startsWith('\n')) {
    return true;
  }
  const textOf = (style = '') => format.styles.get(style);
  return (
    above.style !== below.style &&
    (textOf(above.style)?.suffix.endsWith('\n') === true ||
      textOf(below.style)?.prefix.startsWith('\n') === true)
  );
}

/**
 * Paragraphs with an empty one between each two Markdown blocks side by side that the compile
 * writes no empty line between. A format that does not turn paragraph spacing into empty lines, or
 * a paragraph with no spacing, goes on its own line. So the empty lines between such blocks are
 * paragraphs. Between two paragraphs in one style, the empty one is in that style too. So the
 * style's prefix and suffix go once around the whole run. Any other one has no spacing of its own,
 * so that it is one empty line. The lines of front matter stay side by side. `held` is the item's
 * paragraphs before the change. One that is still there stays as the item holds it, as do two that
 * the item holds side by side. Two that are no list and no table stay side by side too where `gaps`
 * says that the file has them so. So does each of `rawLines`, a line of raw markup that follows
 * another.
 */
export function separated(
  model: Pick<ScrivenerModel, 'format' | 'settings'>,
  paragraphs: WrittenParagraph[],
  roles: StyleRoles,
  spacedAt: SpacedAt,
  held: readonly WrittenParagraph[],
  gaps: Gaps,
  rawLines: ReadonlySet<WrittenParagraph>,
): WrittenParagraph[] {
  const front = frontCount(paragraphs);
  const places = new Map(held.map((paragraph, at) => [paragraph, at]));
  const after = (paragraph: WrittenParagraph) => {
    const place = places.get(paragraph);
    return place === undefined ? undefined : held[place + 1];
  };
  const holdsEdges = held.some((below, at) => {
    const above = held[at - 1];
    return above !== undefined && !isGap(above) && !isGap(below) && isEdge(above, below);
  });
  // The compile writes two tables side by side as one, whatever spacing their paragraphs have. It
  // writes the caption under a table as the table's last line, with none of the caption's spacing.
  const { captionStyle } = model.format;
  const isCaption = (at: number) =>
    captionStyle !== undefined &&
    paragraphs[at]!.style === captionStyle &&
    paragraphs[at - 1]?.cell !== undefined;
  const linesBefore = (at: number) =>
    (isCaption(at - 1) ? 0 : spacedAt(at - 1).after) + spacedAt(at).before;
  return paragraphs.flatMap((paragraph, at) => {
    const before = at < front ? undefined : paragraphs[at - 1];
    const lines = places.has(paragraph) ? [paragraph] : linesOf(paragraph, roles, spacedAt(at));
    if (
      before === undefined ||
      rawLines.has(paragraph) ||
      after(before) === paragraph ||
      (isPlain(before) && isPlain(paragraph) && isBeside(before, paragraph, gaps)) ||
      !apart(before, paragraph, roles) ||
      ((before.cell === undefined || paragraph.cell === undefined) &&
        (linesBefore(at) > 0 ||
          (!isCaption(at - 1) &&
            setApart(model, {
              above: before,
              below: paragraph,
              next: after(before),
              holdsEdges,
            }))))
    ) {
      return lines;
    }
    const { style } = paragraph;
    const between: WrittenParagraph =
      style !== undefined && before.style === style
        ? { style, text: [] }
        : { spaceBefore: 0, spaceAfter: 0, text: [] };
    return [between, ...lines];
  });
}

/**
 * A paragraph as the paragraphs that its lines are. Where the compile writes each paragraph on its
 * own line, with no empty line for its spacing, a Markdown paragraph of several lines is that many
 * paragraphs, as the compile wrote them. A list item, a table cell and code keep their lines, which
 * the compile writes otherwise. So does a note's text, which the compile writes in its own definition, not in the paragraph.
 */
function linesOf(
  paragraph: WrittenParagraph,
  roles: StyleRoles,
  { before, after }: ReturnType<SpacedAt>,
): WrittenParagraph[] {
  if (
    before + after > 0 ||
    paragraph.list !== undefined ||
    paragraph.cell !== undefined ||
    isCodeStyle(paragraph.style, roles)
  ) {
    return [paragraph];
  }
  const lines: Inline[][] = [[]];
  for (const piece of paragraph.text) {
    if (piece.note !== undefined) {
      lines.at(-1)!.push(piece);
      continue;
    }
    for (const [at, text] of piece.text.split('\n').entries()) {
      if (at > 0) {
        lines.push([]);
      }
      if (text !== '') {
        lines.at(-1)!.push({ ...piece, text });
      }
    }
  }
  return lines.map((text) => ({ ...paragraph, text }));
}
