/** The tags of the elements of an MDX text, as MDX itself reads them. */
import { closeOfBraces } from './code-depth.ts';

/** A tag: where it ends, and whether it closes itself. */
export interface Tag {
  /** The place right after it. */
  end: number;
  /** Whether it ends its own element, as `<A />` does. */
  isClosed: boolean;
}

/** The white space in a tag, with line ends. MDX takes no comment there, and a file can have one. */
const SPACE = String.raw`(?:\s|/\*(?:(?!\*/)[^])*\*/|//[^\r\n]*(?![^\r\n]))*`;

/** The name of an element or an attribute, or a part of one. */
const NAME = String.raw`[$_\p{ID_Start}][$\-\u200C\u200D\p{ID_Continue}]*`;

/** The start of a tag, with its name. Only a tag with nothing in it, such as `<>`, has none. */
const TAG_START = new RegExp(
  `<(?:/${SPACE})?(?:${NAME}(?:${SPACE}[.:]${SPACE}${NAME})*|(?=>))`,
  'uy',
);

/** An attribute, up to its value where that is in braces, or the start of braces with attributes in them. */
const ATTRIBUTE = new RegExp(
  `${SPACE}(?:[{]|${NAME}(?:${SPACE}:${SPACE}${NAME})?(?:${SPACE}=${SPACE}(?:"[^"]*"|'[^']*'|[{]|[^\\s"'=<>\`{]+))?)`,
  'uy',
);

/** The end of a tag. */
const TAG_END = new RegExp(`${SPACE}(/${SPACE})?>`, 'uy');

/** What a pattern finds at a place. */
function foundAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** The tag at a place, or none where no tag of MDX is there. */
export function tagAt(text: string, start: number): Tag | undefined {
  let at = start + (foundAt(TAG_START, text, start)?.[0].length ?? 0);
  while (at > start) {
    const last = foundAt(TAG_END, text, at);
    if (last !== null) {
      return { end: at + last[0].length, isClosed: last[1] !== undefined };
    }
    const attribute = foundAt(ATTRIBUTE, text, at)?.[0];
    if (attribute === undefined) {
      return undefined;
    }
    at += attribute.length;
    if (attribute.endsWith('{')) {
      at = closeOfBraces(text, at - 1) ?? start;
    }
  }
  return undefined;
}
