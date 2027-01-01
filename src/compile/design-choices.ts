/** The choices that a section layout's design offers: the letter cases and the separators. */
import { z } from 'zod';
import { SEPARATOR_TYPES } from './scrformat-layouts.ts';
import type { FormatLetterCase, SeparatorType } from './scrformat-layouts.ts';

/** Marks a separator that adds nothing after a layout's items. */
export const NO_SEPARATOR = 'None';

/** The separators that go after a layout's items: a separator of the format, or `NO_SEPARATOR`. */
export const AFTER_SEPARATOR_TYPES = [...SEPARATOR_TYPES, NO_SEPARATOR] as const;

/** A separator after a layout's items. See `AFTER_SEPARATOR_TYPES`. */
type AfterSeparatorType = (typeof AFTER_SEPARATOR_TYPES)[number];

/** The schema of a letter case, as a format writes it. Its values are `LETTER_CASES`. */
export const letterCaseSchema = z.enum({
  /** The letters as the text has them. */
  Normal: 'Normal',
  /** Each letter in capitals. */
  Uppercase: 'Uppercase',
  /** Small capitals, which the compile writes as capitals. */
  SmallCaps: 'SmallCaps',
  /** Each letter in small letters. */
  Lowercase: 'Lowercase',
} satisfies Record<FormatLetterCase, FormatLetterCase>);

/** The separators before or between items, by their type. */
const SEPARATOR_DESIGN = {
  /** A single return. */
  Single: 'Single',
  /** A double return, which leaves an empty line. */
  Double: 'Double',
  /** A page break, which the compile writes as a `----` line. */
  PageBreak: 'PageBreak',
  /** Custom text, on its own line. */
  Custom: 'Custom',
} as const satisfies Record<SeparatorType, SeparatorType>;

/** The schema of a separator before or between items. Its values are `SEPARATOR_TYPES`. */
export const separatorTypeSchema = z.enum(SEPARATOR_DESIGN);

/** The schema of a separator after items, or none. Its values are `AFTER_SEPARATOR_TYPES`. */
export const afterSeparatorTypeSchema = z.enum({
  ...SEPARATOR_DESIGN,
  /** No separator after the layout's items. */
  None: NO_SEPARATOR,
} satisfies Record<AfterSeparatorType, AfterSeparatorType>);
