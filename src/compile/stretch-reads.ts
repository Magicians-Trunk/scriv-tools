/** What tells how far a change in a list reaches in an item. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import { areAlike, rawStyleIn } from './raw-back.ts';

/** What tells how far a change in a list reaches. */
export interface StretchReads {
  /** Whether a change brings a block into an item of a list, or takes one out. */
  bringsHeld: (change: CompiledChange) => boolean;
  /** Whether a paragraph is raw markup. */
  isRaw: (paragraph: WrittenParagraph) => boolean;
  /** Whether the paragraphs are raw markup, of which some changes change only the words. */
  staysRaw: (
    paragraphs: readonly WrittenParagraph[],
    changes: readonly CompiledChange[],
  ) => boolean;
}

/** Whether a change of a block changes only its words, so that it is the same kind of block. */
const keepsKinds = ({ text }: BoundText, markdown: string, { was, now }: CompiledChange): boolean =>
  was !== undefined &&
  now !== undefined &&
  areAlike(text.slice(was.start, was.end), markdown.slice(now.start, now.end));

/** Whether a block goes in, as one that a list item holds does. */
const isIndented = (markdown: string, block: BlockPlace | undefined): boolean =>
  block !== undefined && markdown[block.start] === ' ';

/** What tells how far a change of an item's lists reaches, by its format and the file's text now. */
export const stretchReads = (
  format: Pick<CompileFormat, 'styles'>,
  marked: BoundText,
  markdown: string,
): StretchReads => ({
  bringsHeld: ({ now, was }) =>
    now === undefined ? isIndented(marked.text, was) : isIndented(markdown, now),
  isRaw: (paragraph) => rawStyleIn(format, [paragraph]) !== undefined,
  staysRaw: (paragraphs, changes) =>
    rawStyleIn(format, paragraphs) !== undefined &&
    changes.every((change) => keepsKinds(marked, markdown, change)),
});
