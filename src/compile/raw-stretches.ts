/** A stretch of an item that is all raw markup, read back line by line. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { compileWriting } from '../markdown/compile-writing.ts';
import { markdownParagraphs } from '../markdown/markdown-form.ts';
import type { RunBack } from './item-back.ts';
import { areAlike, rawBlocksBack, rawStyleIn } from './raw-back.ts';

/** The text of a stretch, as it was and as it is, with the item's own paragraphs there. */
export interface StretchText {
  held: WrittenParagraph[];
  was: string;
  now: string;
}

/**
 * The style of a stretch that is all raw markup, of which only the words changed. Else none, since
 * Markdown says what the text is.
 */
export function rawStyleOf(
  { model }: RunBack,
  { held, was, now }: StretchText,
): string | undefined {
  const style = rawStyleIn(model.format, held);
  return style !== undefined && areAlike(was, now) ? style : undefined;
}

/** What reads the raw markup of a stretch line by line, where `rawStyleOf` gives a style. */
export function rawReaderOf(back: RunBack, stretch: StretchText) {
  const style = rawStyleOf(back, stretch);
  return style === undefined
    ? undefined
    : (text: string) =>
        markdownParagraphs(
          rawBlocksBack(text, style, compileWriting(back.model)),
          stretch.held,
          back.roles,
        );
}
