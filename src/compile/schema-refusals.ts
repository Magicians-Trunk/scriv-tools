/**
 * Why a schema of a file or a JSON value refuses a value or a key: a key that the file gives and
 * the schema does not have, such as a key of `--design` that a design does not have, or a value of
 * a fixed set that a project's file holds and Scrivener does not write.
 */
import type { z } from 'zod';
import { UnsupportedError } from '../project/unsupported.ts';

/** Values as a sentence lists them, such as `a, b or c`. */
const listed = (values: readonly string[]) =>
  values.length === 1 ? values[0] : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`;

/**
 * The error of a key that `what`, such as `a design`, does not have. Any other error stays as the
 * schema gives it.
 *
 * @param what - The part of the design that the schema checks, such as `a layout`.
 * @returns The error function of a strict object schema.
 */
export const noKey =
  (what: string) =>
  (issue: z.core.$ZodRawIssue): string | undefined =>
    issue.code === 'unrecognized_keys' ? `${what} has no ${listed(issue.keys)}` : undefined;

/**
 * The value of a fixed set that a project's file holds, such as a format's file. A value outside
 * the set stops, as the compile stops on it.
 *
 * @param values - The set.
 * @param value - The value, as the file holds it.
 * @param what - What the value sets, such as `the title case of section layout "Text"`.
 * @returns The value, as a member of the set.
 * @throws {@link UnsupportedError} When the set does not hold the value.
 */
export function known<Value extends string>(
  values: readonly Value[],
  value: string,
  what: string,
): Value {
  const found = values.find((held) => held === value);
  if (found === undefined) {
    throw new UnsupportedError(`${value} as ${what}`, `Set it to ${listed(values)}`);
  }
  return found;
}
