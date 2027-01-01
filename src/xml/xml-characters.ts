/** The characters that no XML file can hold, which a change refuses before a write (XML 1.0, 2.2). */
import { EditError } from '../edit/edit-pieces.ts';
import type { XmlComment, XmlNode } from './xml-codec.ts';

/** A control character but for the tab and the line ends, half of a surrogate pair, U+FFFE or U+FFFF. */
const FORBIDDEN = /(?![\t\n\r\u007F-\u009F])[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u;

/** The base and the digits of a code point, as Unicode writes it: `U+0007`. */
const HEXADECIMAL = 16;
const CODE_DIGITS = 4;

/** Refuses a text with a character that XML forbids. `holder` names what holds the text. */
function refuseIn(text: string, holder: string) {
  const [found] = FORBIDDEN.exec(text) ?? [];
  if (found !== undefined) {
    const code = found.codePointAt(0)!.toString(HEXADECIMAL).toUpperCase();
    throw new EditError(
      `The text of "${holder}" has the character U+${code.padStart(CODE_DIGITS, '0')}, which no XML file can hold. Take it out.`,
    );
  }
}

/**
 * Refuses a change whose texts have a character that XML forbids.
 *
 * @param changed - The change: a text, or an object or a list with texts in it.
 * @param holder - What holds the text, for the reason. A text in an object goes by its key.
 * @throws {@link EditError} On such a character, which it names by its code.
 */
export function refuseForbidden(changed: unknown, holder: string): void {
  if (typeof changed === 'string') {
    refuseIn(changed, holder);
  } else if (typeof changed === 'object' && changed !== null) {
    for (const [key, value] of Object.entries(changed)) {
      refuseForbidden(value, Array.isArray(changed) ? holder : key);
    }
  }
}

/**
 * Refuses an element with a character that XML forbids, in a text or an attribute of it or of what it
 * holds.
 *
 * @throws {@link EditError} On such a character, which it names by its code.
 */
export function refuseUnwritable(node: XmlNode | XmlComment): void {
  if ('comment' in node) {
    return;
  }
  for (const [name, value] of node.attributes) {
    refuseIn(value, name);
  }
  if (typeof node.content === 'string') {
    refuseIn(node.content, node.name);
  } else {
    node.content?.forEach(refuseUnwritable);
  }
}
