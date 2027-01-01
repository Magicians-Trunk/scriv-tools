/**
 * Text as typed. A compile that writes no escapes of its own writes the text as it stands. Markdown
 * reads `\*` as an escaped asterisk, and `&amp;` as an ampersand. It reads a backslash or two
 * spaces at a line's end as a line break. In each case, the text held those characters.
 */
import type { Nodes, Root } from 'mdast';
import type { CompileContext, Extension, Token } from 'mdast-util-from-markdown';
import type { EscapedMarks } from '../rtf/markdown-escapes.ts';

/**
 * How a read takes text as typed. With `but-emphasis`, a star and an underscore read without the
 * backslash that the compile writes before each, and every other character stays as typed.
 */
export type AsTyped = boolean | 'but-emphasis';

/** How the text of a compile that escapes these marks reads as typed. */
export function asTypedBy(escaped: EscapedMarks | undefined): AsTyped {
  if (escaped === undefined) {
    return true;
  }
  return escaped === 'emphasis' ? 'but-emphasis' : false;
}

/** The marks of bold and italics. */
const EMPHASIS = /^[*_]$/;

/** Reads Markdown: each escape keeps its backslash, and each character reference stays as typed. */
export function keptAsTyped(asTyped: AsTyped): Extension {
  let escape: Token;
  return {
    enter: {
      characterEscape(this: CompileContext, token: Token) {
        escape = token;
        this.config.enter.data!.call(this, token);
      },
    },
    exit: {
      characterEscapeValue(this: CompileContext, token: Token) {
        const isEscaped = asTyped === 'but-emphasis' && EMPHASIS.test(this.sliceSerialize(token));
        this.config.exit.data!.call(this, isEscaped ? token : escape);
      },
      // The reference's text comes whole when the reference ends.
      characterReferenceValue: () => undefined,
      characterReference(this: CompileContext, token: Token) {
        this.config.exit.data!.call(this, token);
      },
    },
  };
}

/** A node, and each node in it, with each line break turned into the text that writes it. */
function typeBreaks(node: Nodes, markdown: string): void {
  if (node.type === 'break') {
    const { start, end } = node.position!;
    Object.assign(node, { type: 'text', value: markdown.slice(start.offset, end.offset) });
    return;
  }
  if ('children' in node) {
    for (const child of node.children) {
      typeBreaks(child, markdown);
    }
  }
}

/** Each line break in a tree, as the text that writes it: the backslash or the spaces, and the line's end. */
export function typedBreaks(tree: Root, markdown: string): Root {
  typeBreaks(tree, markdown);
  return tree;
}
