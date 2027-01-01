/**
 * Scrivener's date search syntax, which a search for a date custom field takes beside the date as
 * text: a day, a year, or a time back from now, each before or after with `<` or `>`.
 */

/**
 * A term of the syntax, as the person types it: `YYYY-MM-DD`, `YYYY/MM/DD`, `YYYY`, or a number of
 * days, months or years back from now, such as `7d`, each with `<` or `>` before it or neither.
 * This reads what the person types, so it is a lexer over text by the syntax's own definition.
 */
const DATE_TERM =
  /^(?<side>[<>]?)(?:(?<year>\d{4})(?:(?<mark>[-/])(?<month>\d{2})\k<mark>(?<day>\d{2}))?|(?<count>\d+)(?<unit>[dmy]))$/iu;

/** The months of a year, for a time back from now in years. */
const MONTHS_IN_YEAR = 12;

/**
 * The start of the day a time back from now names, from the start of today. A month or a year back
 * from a day that the earlier month lacks, such as 31 March, lands on that month's last day. The
 * unit is `d`, `m` or `y`, in lower case.
 */
function dayBack(today: Date, count: number, unit: string): Date {
  if (unit === 'd') {
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() - count);
  }
  const months = unit === 'm' ? count : count * MONTHS_IN_YEAR;
  const first = new Date(today.getFullYear(), today.getMonth() - months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(today.getDate(), last));
}

/** Whether a text is a term of the syntax. */
export const isDateTerm = (term: string): boolean => DATE_TERM.test(term);

/** Whether a term of the syntax names a time back from now, such as `7d`. */
export const countsBack = (term: string): boolean =>
  DATE_TERM.exec(term)?.groups!.count !== undefined;

/**
 * Whether a date matches a term of Scrivener's date search syntax, in this machine's time. A day
 * or a year matches the dates in it, `>` before one also those after it, and `<` also those before
 * it. A time back from now, such as `7d`, matches the dates since the start of that day: `0d` is
 * today, and `1d` yesterday and today. `>` before it is the same, and `<` matches the dates before.
 *
 * @param term - The term, as the person typed it.
 * @param when - The date.
 * @param now - The time of the search, which a time back from now counts back from.
 * @returns Whether the date matches. `false` for a term that is not of the syntax.
 */
export function matchesDateTerm(term: string, when: Date, now: Date): boolean {
  const parts = DATE_TERM.exec(term)?.groups;
  if (!parts) {
    return false;
  }
  const { side, year, month, day, count, unit } = parts;
  if (count !== undefined) {
    const since = dayBack(now, Number(count), unit!.toLowerCase());
    return side === '<' ? when < since : when >= since;
  }
  const first = Number(year);
  const start =
    day === undefined ? new Date(first, 0, 1) : new Date(first, Number(month) - 1, Number(day));
  const end =
    day === undefined
      ? new Date(first + 1, 0, 1)
      : new Date(first, Number(month) - 1, Number(day) + 1);
  if (side === '>') {
    return when >= start;
  }
  if (side === '<') {
    return when < end;
  }
  return when >= start && when < end;
}
