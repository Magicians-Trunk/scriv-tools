/** The placeholders of pages and ebooks, which Scrivener 3.5.2 does not fill in Markdown. */
import type { Edit } from '../rtf/bound-edits.ts';
import { hyphenedPlaceholders } from './placeholder-syntax.ts';

/** What keeps a page blank, and what sets where a Kindle ebook opens. Markdown has neither. */
export const WRITES_NOTHING = new Set(['BLANK_PAGE', 'ebook_start']);

/** What the text holds of each placeholder that Scrivener writes by another of its names. */
export const OTHER_NAMES = new Map([
  ['pageGroupTitle', '<$sectiontitle>'],
  ['pageGroupParentTitle', '<$sectionparenttitle>'],
]);

/** The number of a page in Roman numerals. */
const PAGE_NUMERALS = 'p-r';

/** The number of a page, which the text holds for the one in Roman numerals. */
const PAGE_NUMBER = '<$p>';

/** A placeholder whose name holds a hyphen, as the compiled text has it. */
interface HyphenedName {
  /** Its name. */
  name: string;
  /** What the text has of it. */
  written: string;
  /** The change that writes it so. */
  edit: Edit[];
}

/**
 * Each placeholder in plain text whose name holds a hyphen, which stays in the text.
 *
 * @param text - The plain text.
 * @param start - Where it starts in the whole text.
 */
export const hyphenedNames = (text: string, start: number): HyphenedName[] =>
  hyphenedPlaceholders(text).map(({ written, name, at }) =>
    name.toLowerCase() === PAGE_NUMERALS
      ? {
          name,
          written: PAGE_NUMBER,
          edit: [
            {
              start: start + at,
              end: start + at + written.length,
              text: PAGE_NUMBER,
              staysTyped: true,
            },
          ],
        }
      : { name, written, edit: [] },
  );
