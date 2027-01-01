/** Raw markup of an item, read back from its compiled text line by line, and not as Markdown. */
import { EditError } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { noLines, rawParagraphs } from '../markdown/raw-lines.ts';
import type { CompileWriting } from '../markdown/compile-writing.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { TextBlock } from '../markdown/markdown-tree.ts';
import type { CompileFormat } from './compile-format.ts';

/** The kinds of the blocks of a text, as Markdown reads it. */
const kindsOf = (text: string) => markdownTree(text).children.map(({ type }) => type);

/** Whether two texts are blocks of the same kinds, so that the one is the other with new words. */
export function areAlike(was: string, now: string): boolean {
  const [old, said] = [kindsOf(was), kindsOf(now)];
  return old.length === said.length && old.every((kind, at) => kind === said[at]);
}

/**
 * The style of paragraphs that are all raw markup in one style, or none. A style that writes text of
 * its own around its text is none, since that text is no part of the paragraphs.
 */
export function rawStyleIn(
  { styles }: Pick<CompileFormat, 'styles'>,
  held: readonly WrittenParagraph[],
): string | undefined {
  const name = held[0]?.style;
  const style = name === undefined ? undefined : styles.get(name);
  const isBare =
    style?.rawMarkup === true &&
    [style.prefix, style.suffix, style.paraPrefix].every((text) => text === '');
  return isBare && held.every((paragraph) => paragraph.style === name) ? name : undefined;
}

/**
 * The compiled text of raw markup as blocks: each line as it stands.
 *
 * @throws {@link EditError} When the style can't hold the lines, with what to change.
 */
export function rawBlocksBack(text: string, style: string, writing: CompileWriting): TextBlock[] {
  const blocks = rawParagraphs(text, style, writing);
  if (blocks === undefined) {
    throw new EditError(noLines(style));
  }
  return blocks;
}
