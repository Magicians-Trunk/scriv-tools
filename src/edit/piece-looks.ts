/** The look that new pieces take from the text that they take the place of. */
import type { DocumentText } from '../document/document.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { isDrawn, same } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { Open } from './edit-markers.ts';
import { styleAt, styledLook } from './edit-pieces.ts';
import type { Inline, Styles } from './edit-pieces.ts';
import { formatOf } from './edit-styles.ts';

/**
 * The look pieces start from, which say for themselves their looks and if they are a link. What
 * they replace keeps its font, and takes the rest from its paragraph's style. A form shows bold
 * or italic only beyond what that style gives. So where the style has one, the text replaced says
 * whether it is on. A look that the text turned off, or never had, stays off, as in a code span in
 * a heading, and the library writes new words as it writes the text around them. A look the text
 * had is off, not unset, so that text in a bold face goes back to its family's regular one. That
 * is how Scrivener writes text that is no longer bold (`\f2\b0` after Arial-BoldMT's `\f1\b`,
 * check-editor's 8C3996E4, line 28).
 */
export function stated(
  project: Styles,
  document: DocumentText,
  open: Open,
  format: CharacterFormat,
) {
  const { bold: wasBold, italic: wasItalic, underline, strike, field: _field, ...rest } = format;
  const off = {
    ...(wasBold === undefined ? {} : { bold: false }),
    ...(wasItalic === undefined ? {} : { italic: false }),
    ...(underline && !isDrawn(underline) ? { underline } : {}),
    ...(strike && !isDrawn(strike) ? { strike } : {}),
  };
  const named = styleAt(project, document, open.paragraph);
  const { bold, italic } = named ? styledLook(named, {}) : ({} satisfies CharacterFormat);
  return {
    ...rest,
    ...off,
    ...(bold && wasBold ? { bold } : {}),
    ...(italic && wasItalic ? { italic } : {}),
  };
}

/**
 * The underline and strike a link the pieces replace draws, which a piece for the same link keeps
 * with its new words. The forms show a link by its words and address alone, and a pasted link has a
 * line of its own, as Scrivener writes one in its colour (`\ul \ulc3`). Each piece states its own
 * other lines, as `stated` says, so nothing for a piece not linked, or with no such link replaced.
 */
export function linkLines(replaced: readonly MarkupNode[], piece: Inline): CharacterFormat {
  const link = replaced.find((node) => node.kind === 'link' && same(node.target, piece.link));
  if (!link) {
    return {};
  }
  const { underline, strike } = formatOf(link);
  return {
    ...(isDrawn(underline) ? { underline } : {}),
    ...(isDrawn(strike) ? { strike } : {}),
  };
}
