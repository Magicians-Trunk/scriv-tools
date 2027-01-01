/**
 * The bold, italics and struck text of a document that a compile leaves out where it converts no
 * rich text: only the marks that a style writes around its text reach the output there.
 */
import { openAfter, opensAt } from '../edit/edit-markers.ts';
import type { Open } from '../edit/edit-markers.ts';
import { paragraphLook, pieceOf, readParagraphs, styleAt } from '../edit/edit-pieces.ts';
import { ownLook } from '../edit/own-look.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import { BOTH_LOOKS_STYLE } from '../compile/both-looks-style.ts';
import type { FormatStyle } from '../compile/compile-format.ts';
import { isCodeStyle } from '../markdown/code-styles.ts';
import { LOOKS, lookStylesIn, standsFor, styleTaken } from '../markdown/look-styles.ts';
import type { LookStyles, StyledLook, WritingStyle } from '../markdown/look-styles.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { isSpan } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { DocumentText } from './document.ts';
import type { CompileInput } from '../project/model.ts';
import type { LostLook } from '../compile/left-out.ts';
import type { TextOptions } from './document-text.ts';
import { looksRead } from './shown-looks.ts';

/** What a format's style writes for a run of text, if it is a character style too. */
const forText = (style: FormatStyle | undefined): FormatStyle | undefined =>
  style?.characterOnly ? style : style?.characterTwin;

/** What a format writes for a character style of this name, if it has one. */
function characterStyle([name, style]: [string, FormatStyle]): WritingStyle[] {
  const written = forText(style);
  return written ? [{ ...written, name }] : [];
}

/** The character styles that write the marks of each look in a compile's own format. */
export function formatLookStyles({
  project,
  format,
  settings,
}: {
  project: Pick<CompileInput['project'], 'styles'>;
  format: Pick<CompileInput['format'], 'styles'>;
  settings: { text: Pick<TextOptions, 'deleteStruckThrough'> };
}): LookStyles {
  const styles = [...format.styles].flatMap(characterStyle);
  return lookStylesIn(project, styles, styleRoles(project), !settings.text.deleteStruckThrough);
}

/** Whether the compile writes a footnote, an annotation, or text in Preserve Formatting. */
const writesSpan = (
  { kind }: MarkupNode,
  { removeFootnotes, removeAnnotations }: TextOptions,
): boolean =>
  !(kind === 'footnote' && removeFootnotes) && !(kind === 'annotation' && removeAnnotations);

/** What a walk through a document's markup reads: its project and styles, and what a compile writes. */
interface Reading {
  project: CompileInput['project'];
  document: DocumentText;
  options: TextOptions;
  /** The look that the paragraph's style gives its text. */
  look: CharacterFormat;
}

/**
 * The text inside each footnote, annotation and Preserve Formatting that the compile writes, by its
 * own formatting and in its character style. A footnote's text stands apart from the text around it,
 * so a style that is open there does not reach into it.
 */
function spanPieces(
  nodes: readonly MarkupNode[],
  start: Open,
  reading: Reading,
  isInside = false,
): Inline[] {
  const pieces: Inline[] = [];
  let open = start;
  for (const node of nodes) {
    if (isSpan(node)) {
      const within = node.kind === 'footnote' ? {} : open;
      const isWritten = writesSpan(node, reading.options);
      pieces.push(...(isWritten ? spanPieces(node.content, within, reading, true) : []));
    } else if (node.kind === 'link') {
      pieces.push(...spanPieces(node.content, open, reading, isInside));
    } else if (isInside && node.kind === 'text') {
      const style = styleAt(reading.project, reading.document, open.character)?.name;
      pieces.push({ ...pieceOf(node, reading.look), ...(style === undefined ? {} : { style }) });
    }
    open = openAfter([node], open);
  }
  return pieces;
}

/**
 * The looks of a document's text that the compile leaves out, for a warning of each. A look
 * that a reader of the file sees is not left out, whether a style writes its marks or the text
 * around it does. Nor is one that the style of the text gives it in the editor, such as the bold of a
 * key.
 *
 * @param document - The document, without the text that the compile deletes.
 * @param input - What the compile reads.
 * @returns Each look that a paragraph loses, in the order of the text.
 */
export function lostLooks(document: DocumentText, input: CompileInput): LostLook[] {
  const { project, format, settings } = input;
  if (settings.text.richText) {
    return [];
  }
  const lost: LostLook[] = [];
  const looks = formatLookStyles(input);
  const roles = { ...styleRoles(project), looks };
  const withBoth = { ...roles, looks: { boldItalic: BOTH_LOOKS_STYLE, ...looks } };
  const styleOf = (name: string | undefined) => forText(format.styles.get(name ?? ''));
  // The style that means a look in the project gives its text none where the format does not have it.
  const meant = { bold: roles.strong, italic: roles.emphasis, strike: undefined };
  const isMeant = ({ style }: Inline, look: StyledLook) =>
    style !== undefined && style === meant[look] && styleOf(style) === undefined;
  // The marks of the look go around the code too.
  const isAround = format.markdown?.looksAroundCode === true;
  const opens = opensAt(document);
  for (const paragraph of readParagraphs(project, document)) {
    const { style, text, paragraph: at } = paragraph;
    const written = format.styles.get(style ?? '');
    if (written?.deleteText && !written.characterOnly) {
      continue;
    }
    const reading = {
      project,
      document,
      options: settings.text,
      look: paragraphLook(project, style),
    };
    const shown = isCodeStyle(style, roles) ? [] : looksRead(text, styleOf);
    const pieces = [
      ...text.map((piece, number) => ({ piece, seen: shown[number] })),
      ...spanPieces(document.paragraphs[at]!.content, opens[at]!, reading).map((piece) => ({
        piece,
        seen: undefined,
      })),
    ]
      .filter(({ piece }) => piece.text.trim() !== '' && !styleOf(piece.style)?.deleteText)
      .map(({ piece, seen }) => ({
        piece: ownLook(piece, paragraphLook(project, piece.style)),
        seen,
      }));
    for (const each of LOOKS.filter((look) => look !== 'strike' || !format.writesStruck)) {
      const isLost = pieces.some(
        ({ piece, seen }) =>
          (piece[each] || isMeant(piece, each)) &&
          !standsFor(piece.style, each, looks) &&
          !(isAround && piece.style === roles.codeSpan && looks[each] !== undefined) &&
          !seen?.has(each),
      );
      if (isLost) {
        const taken = styleTaken(paragraph, each, roles);
        lost.push({
          look: each,
          ...(taken === undefined ? {} : { style: taken }),
          isOfBoth: styleTaken(paragraph, each, withBoth) !== undefined,
        });
      }
    }
  }
  return lost;
}
