/**
 * The text of the sitting's documents, as rich text that the library writes: paragraphs of runs,
 * each run with its character formatting, written as RTF by `writeRichText`.
 */
import { documentRichText, plainDocument, readDocumentText } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import type { CharacterFormat, ParagraphFormat, Run } from '../src/rtf/rich-text.ts';
import { writeRichText } from '../src/rtf/rich-text-writer.ts';

/** A paragraph of the sitting's text: its runs, and its own formatting beside a plain one's. */
export interface SittingParagraph {
  runs: Run[];
  format?: ParagraphFormat;
}

/** A run of text with no formatting of its own. */
export const plain = (text: string): Run => ({ text, format: {} });

/** A run of text with formatting of its own. */
export const formatted = (text: string, format: CharacterFormat): Run => ({ text, format });

/** A paragraph of one run with no formatting of its own. */
export const line = (text: string): SittingParagraph => ({ runs: [plain(text)] });

/**
 * A document of these paragraphs, written as RTF by the library and read again.
 *
 * @param paragraphs - The paragraphs, in order.
 * @param styleIds - The project styles that the text's style markers name, by their index.
 */
export function richText(paragraphs: SittingParagraph[], styleIds: string[] = []): DocumentText {
  // A plain document of one paragraph gives the header and the paragraph formatting.
  const base = documentRichText(plainDocument('.'));
  const [first] = base.paragraphs;
  const rich = {
    ...base,
    paragraphs: paragraphs.map(({ runs, format }, index) => ({
      format: { ...first!.format, ...format },
      content: runs,
      end:
        index === paragraphs.length - 1 ? first!.end : { kind: 'paragraph' as const, format: {} },
    })),
  };
  return readDocumentText(writeRichText(rich), styleIds);
}

/** A document of lines of plain text. */
export const linesOf = (...lines: string[]): DocumentText => richText(lines.map(line));
