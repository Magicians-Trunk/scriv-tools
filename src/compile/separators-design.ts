/** The design of a set of separators, of a format or of a layout: its schema, and its read. */
import { z } from 'zod';
import {
  AFTER_SEPARATOR_TYPES,
  afterSeparatorTypeSchema,
  NO_SEPARATOR,
  separatorTypeSchema,
} from './design-choices.ts';
import { known, noKey } from './schema-refusals.ts';
import { SEPARATOR_TYPES } from './scrformat-layouts.ts';
import type { Separator, SeparatorChoices } from './scrformat-layouts.ts';

/**
 * The schema of the format's default separators, for folders or for text. It takes no key that the
 * separators do not have.
 */
export const separatorsDesignSchema = z.strictObject(
  {
    /** The separator before an item of the other kind. */
    before: separatorTypeSchema,
    /** A custom `before`'s text. */
    beforeText: z.string(),
    /** The separator between two items of this kind. */
    between: separatorTypeSchema,
    /** A custom `between`'s text. */
    betweenText: z.string(),
    /** The separator after items of this kind, in place of the next one's, or else `None`. */
    after: afterSeparatorTypeSchema,
    /** A custom `after`'s text. */
    afterText: z.string(),
  },
  { error: noKey('the separators') },
);

/** The format's default separators. See `separatorsDesignSchema`. */
export type SeparatorsDesign = z.infer<typeof separatorsDesignSchema>;

/**
 * A separator's two parts, with no separator for an "after" one that the format does not use.
 * `what` names the separator, for the stop on a type that no format writes.
 */
function separatorParts(separator: Separator, what: string) {
  const off = separator.use === false;
  const type = off ? NO_SEPARATOR : known(AFTER_SEPARATOR_TYPES, separator.type, what);
  return { type, text: separator.text };
}

/** The design of a set of separators, which `where` names, such as `section layout "Text"`. */
export function separatorsDesign(
  { before, between, afterOverride }: SeparatorChoices,
  where: string,
): SeparatorsDesign {
  const after = separatorParts(afterOverride, `the after separator of ${where}`);
  return {
    before: known(SEPARATOR_TYPES, before.type, `the before separator of ${where}`),
    beforeText: before.text,
    between: known(SEPARATOR_TYPES, between.type, `the between separator of ${where}`),
    betweenText: between.text,
    after: after.type,
    afterText: after.text,
  };
}
