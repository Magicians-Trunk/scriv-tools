/** A stretch of an item that is all raw markup, read back line by line. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { classifyFile, folderReading } from '../markdown/classify-folder.ts';
import type { FolderReading } from '../markdown/classify-folder.ts';
import { compileWriting } from '../markdown/compile-writing.ts';
import { INLINE } from '../markdown/inline-constructs.ts';
import { markdownParagraphs } from '../markdown/markdown-form.ts';
import type { RunBack } from './item-back.ts';
import { areAlike, rawBlocksBack, rawStyleIn } from './raw-back.ts';

/** The text of a stretch, as it was and as it is, with the item's own paragraphs there. */
export interface StretchText {
  held: WrittenParagraph[];
  was: string;
  now: string;
}

/** The raw markup style of a stretch as it was, and as it is. None where Markdown says what the text is. */
export interface RawSides {
  was?: string | undefined;
  now?: string | undefined;
}

/** What gives the blocks of a text a style, by the classification of the text alone. */
const blockStyles = (reading: FolderReading, text: string) =>
  classifyFile(reading, '', text, { asOneItem: true }).constructs.flatMap(({ kind, style }) =>
    INLINE.has(kind) ? [] : [style.by],
  );

/** Whether a text that only raw markup could hold became one that the project has a form for. */
function takesForm(reading: FolderReading, { was, now }: StretchText): boolean {
  const styles = blockStyles(reading, now);
  return (
    styles.length > 0 &&
    !styles.includes('raw') &&
    blockStyles(reading, was).every((by) => by === 'raw')
  );
}

/**
 * The style of each stretch that is all raw markup, of which only the words changed. As it is, a
 * stretch has none where the change gives it a form of the project's own, as an ingest of the file gives
 * it.
 */
export async function rawSidesOf(
  { model, roles }: RunBack,
  texts: readonly StretchText[],
): Promise<RawSides[]> {
  const sides = texts.map(({ held, was, now }) => {
    const style = rawStyleIn(model.format, held);
    return style !== undefined && areAlike(was, now) ? style : undefined;
  });
  if (sides.every((style) => style === undefined)) {
    return sides.map(() => ({}));
  }
  const { reading } = await folderReading(model, roles);
  return sides.map((style, at) => ({
    was: style,
    now: style === undefined || takesForm(reading, texts[at]!) ? undefined : style,
  }));
}

/** What reads the raw markup of a stretch line by line in a style, or none with no style. */
export const rawReaderOf = (
  back: RunBack,
  { held }: StretchText,
  style: string | undefined,
): ((text: string) => WrittenParagraph[]) | undefined =>
  style === undefined
    ? undefined
    : (text) =>
        markdownParagraphs(
          rawBlocksBack(text, style, compileWriting(back.model)),
          held,
          back.roles,
        );
