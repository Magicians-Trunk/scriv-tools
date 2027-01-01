/**
 * The separators that the compile fills in for the section after them, as a file has them. A line that
 * looks like one can be a person's own. So a line is a separator only by its values: the title that
 * the section after it gives, and the count that goes on from the separators before it.
 */
import { literalPattern } from '../compile/literal-pattern.ts';
import { readPlaceholders } from '../compile/placeholder-syntax.ts';
import type { Placeholder } from '../compile/placeholder-syntax.ts';
import type { Separators } from '../compile/section-layout.ts';
import { asksOfItem } from '../compile/separator-placeholders.ts';
import { formatNumber } from '../document/numbering.ts';
import { unescapeMarks } from '../rtf/markdown-escapes.ts';

/** Any text that a placeholder writes on one line. */
const FILLED = String.raw`([^\n]*?)`;

/** What a placeholder of a separator tells of: the title, a count by its form, or anything else. */
type Told = { kind: 'title' } | { kind: 'count'; form: string } | { kind: 'other' };

/** The forms of a count that a value reads back from. */
const COUNT_FORMS = ['n', 'r', 'R', 'l', 'L'];

/** The highest count that a value in letters or Roman numerals reads back as. */
const MOST = 1000;

/** A separator with placeholders, as a pattern over a file's text with a group for each value. */
export interface FilledSeparator {
  pattern: RegExp;
  /** What each group tells of. */
  tells: Told[];
}

/** What a placeholder tells of. */
function toldBy({ name, separator, slashes }: Placeholder): Told {
  if (separator !== undefined || slashes > 0) {
    return { kind: 'other' };
  }
  if (name === 'title') {
    return { kind: 'title' };
  }
  return COUNT_FORMS.includes(name) ? { kind: 'count', form: name } : { kind: 'other' };
}

/** A separator that the compile fills in, as a pattern. */
function filledSeparator(typed: string): FilledSeparator {
  const parts = readPlaceholders(typed);
  const { flags } = literalPattern('', false);
  const source = parts
    .map((part) => (part.kind === 'text' ? literalPattern(part.text, false).source : FILLED))
    .join('');
  const tells = parts.flatMap((part) => (part.kind === 'text' ? [] : [toldBy(part)]));
  return { pattern: new RegExp(source, `${flags}g`), tells };
}

/** Whether a separator has text of its own. The pattern of one with none finds any line. */
const hasText = (typed: string) =>
  readPlaceholders(typed).some((part) => part.kind === 'text' && part.text.trim() !== '');

/** The separators whose placeholders the compile fills in. */
export const filledSeparators = (choices: readonly Separators[]): FilledSeparator[] =>
  [...new Set(choices.flatMap(({ before, between, after = '' }) => [before, between, after]))]
    .filter((typed) => asksOfItem(typed) && hasText(typed))
    .map(filledSeparator);

/** A text in a file that looks like a filled separator. */
interface Look {
  text: string;
  separator: FilledSeparator;
  /** The value of each placeholder. */
  values: string[];
}

/** Each text that looks like a separator, by its end. One can start on the last line of another. */
function looksIn(file: string, separators: readonly FilledSeparator[]): Map<number, Look[]> {
  const looks = new Map<number, Look[]>();
  for (const separator of separators) {
    const pattern = new RegExp(separator.pattern);
    for (let found = pattern.exec(file); found !== null; found = pattern.exec(file)) {
      const [text, ...values] = found;
      const end = found.index + text.length;
      looks.set(end, [...(looks.get(end) ?? []), { text, separator, values }]);
      pattern.lastIndex = found.index + 1;
    }
  }
  return looks;
}

/**
 * Where a separator stands in a file, without the line breaks around it, with a title that fits.
 *
 * @param file - The file's text.
 * @param typed - The separator, as the format has it.
 * @param fits - Whether a title is the one of the section that starts at a place.
 */
export function titledPlaces(
  file: string,
  typed: string,
  fits: (title: string, end: number) => boolean,
): { start: number; end: number }[] {
  const separator = filledSeparator(typed);
  const titleAt = separator.tells.findIndex(({ kind }) => kind === 'title');
  return [...looksIn(file, [separator])].flatMap(([end, looks]) =>
    looks.flatMap(({ text, values }) => {
      const title = values[titleAt] ?? '';
      const own = text.trim();
      const start = end - text.length + text.indexOf(own);
      return title !== '' && fits(title, end) ? [{ start, end: start + own.length }] : [];
    }),
  );
}

/** The count that a value writes in a form, or none. */
function countOf(form: string, value: string): number | undefined {
  if (form === 'n') {
    return /^[1-9]\d*$/.test(value) ? Number(value) : undefined;
  }
  const at = Array.from({ length: MOST }, (_, less) => formatNumber(form, less + 1)).indexOf(value);
  return at < 0 ? undefined : at + 1;
}

/** Whether two titles are the same, but for the escapes and the case that the compile gives them. */
const isTitle = (one: string, other: string) =>
  unescapeMarks(one).toLowerCase() === unescapeMarks(other).toLowerCase();

/** What the section after a place gives. */
export interface SectionAfter {
  /** The titles that it can have, by the layouts. */
  titles: readonly string[];
  /** Whether a layout's opening stands there. */
  opens: boolean;
}

/** A separator that a file has at a place. */
export interface FoundSeparator {
  text: string;
  /** Whether it can be a person's own line too. */
  isUnsure: boolean;
}

/** Reads the filled separators of one file, from its start to its end. */
export class FilledReader {
  readonly #looks: Map<number, Look[]>;
  /** The last count of each placeholder, by the separator that holds it and its place there. */
  readonly #counts = new Map<Told, number>();

  /**
   * @param file - The file's text.
   * @param separators - The format's separators that the compile fills in.
   */
  constructor(file: string, separators: readonly FilledSeparator[]) {
    this.#looks = looksIn(file, separators);
  }

  /**
   * The separator that ends at a place. None where no line there looks like one, or where its values
   * are not those of the section after it.
   *
   * @param end - The place.
   * @param after - What the section after the place gives.
   */
  at(end: number, after: () => SectionAfter): FoundSeparator | undefined {
    for (const look of this.#looks.get(end) ?? []) {
      const isUnsure = this.#read(look, after());
      if (isUnsure !== undefined) {
        return { text: look.text, isUnsure };
      }
    }
    return undefined;
  }

  /** Whether a text can be a person's own line too, or none where it is no separator. */
  #read({ separator, values }: Look, { titles, opens }: SectionAfter): boolean | undefined {
    const told = separator.tells.map((tells, at) => ({ tells, value: values[at]! }));
    const named = told.filter(({ tells }) => tells.kind === 'title');
    const isNamed = ({ value }: { value: string }) =>
      value === '' ? titles.length === 0 : titles.some((title) => isTitle(title, value));
    if (!named.every(isNamed)) {
      return undefined;
    }
    const counts = told.flatMap(({ tells, value }) =>
      tells.kind === 'count' ? [{ tells, count: countOf(tells.form, value) }] : [],
    );
    const isTitled = named.some(({ value }) => value !== '');
    const goesOn = counts.every(({ tells, count = 0 }) => {
      const last = this.#counts.get(tells);
      // The text of an item can count on between two separators, and a file can go on from another.
      return isTitled ? count > (last ?? 0) : count === (last ?? 0) + 1;
    });
    const isCounted = counts.length > 0 && goesOn;
    if (!isTitled && !opens && !isCounted && named.length === 0) {
      return undefined;
    }
    for (const { tells, count } of counts) {
      if (count !== undefined) {
        this.#counts.set(tells, count);
      }
    }
    return isTitled ? !goesOn : !(opens && isCounted && named.length === 0);
  }
}
