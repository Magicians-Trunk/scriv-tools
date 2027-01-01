/** The warnings of a compile that leaves out bold, italics or struck text, and how to correct each. */
import type { StyledLook } from '../markdown/look-styles.ts';
import { formatLookStyles } from '../document/unwritten-looks.ts';
import type { CompileInput } from '../project/model.ts';
import { BOTH_LOOKS_STYLE, takesBothLooksStyle } from './both-looks-style.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { UnwrittenLook } from './left-out.ts';

/** A change to a document: its text with this look goes in the style that writes the marks. */
export interface LookStyleFix {
  /** Always `look-style`. */
  kind: 'look-style';
  /** The look. */
  look: StyledLook;
  /** The character style. */
  style: string;
  /** Set where the style writes the marks of bold with italics. */
  isOfBoth?: true;
  /** The binder ID of the document. */
  document: string;
}

/** A change to the project and its format: both get the style of bold with italics. */
export interface BothLooksFix {
  /** Always `both-looks-style`. */
  kind: 'both-looks-style';
  /** The name of the style. */
  style: string;
}

/** What a warning calls each look, and the marks of it. */
const LOOKS: Readonly<Record<StyledLook, { name: string; marks: string }>> = {
  bold: { name: 'bold', marks: '**' },
  italic: { name: 'italics', marks: '*' },
  strike: { name: 'strikethrough', marks: '~~' },
};

/** How a person keeps bold and italics at once, where no style writes the marks of both. */
const BOTH_WAY =
  'To keep bold and italics at once, add a character style to the project, and have the format write *** before and after its text.';

/** How a person corrects a look that no style writes the marks of. */
function stylelessWay(look: StyledLook): string {
  const { marks } = LOOKS[look];
  const added = `add a character style to the format that writes ${marks} before and after its text`;
  // The conversion of rich text has no marks for struck text.
  return look === 'strike'
    ? `To keep it, ${added}.`
    : `To keep it, turn on Convert rich text to MultiMarkdown, or ${added}.`;
}

/**
 * The warning of a look that the compile leaves out of a document.
 *
 * @param unwritten - The look, and the document that holds it.
 * @param title - The document's title.
 * @param input - What the compile reads, whose format has the styles.
 */
export function lookWarning(
  { look, document, field, style: taken, isOfBoth }: UnwrittenLook,
  title: string,
  input: CompileInput,
): CompileWarning {
  const { name } = LOOKS[look];
  const styles = formatLookStyles(input);
  const style = styles[look];
  const place = field === 'notes' ? `the notes of "${title}"` : `"${title}"`;
  const lost = `The compile leaves out the ${name} in ${place}, as Convert rich text to MultiMarkdown is off.`;
  if (style === undefined) {
    return { message: `${lost} ${stylelessWay(look)}`, item: document };
  }
  if (taken === undefined) {
    const hasNone = look !== 'strike' && styles.boldItalic === undefined;
    const both = hasNone ? ` ${BOTH_WAY}` : '';
    const isOffered = hasNone && isOfBoth && takesBothLooksStyle(input);
    return {
      message: `${lost} The text is in code, or in another character style, and text takes one style. Take the ${name} off, or give the text the style "${style}" alone.${both}`,
      item: document,
      ...(isOffered ? { fix: { kind: 'both-looks-style', style: BOTH_LOOKS_STYLE } } : {}),
    };
  }
  const message = `${lost} To keep it, give the text the style "${taken}".`;
  // A fix changes the document's text, never its notes.
  return field === 'notes'
    ? { message, item: document }
    : {
        message,
        item: document,
        fix: {
          kind: 'look-style',
          look,
          style: taken,
          ...(taken === styles.boldItalic ? { isOfBoth: true } : {}),
          document,
        },
      };
}
