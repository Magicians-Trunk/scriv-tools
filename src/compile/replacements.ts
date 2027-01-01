import { z } from 'zod';
import type { Shaper } from '../rtf/shaper.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { Part } from '../rtf/bound-edits.ts';
import { WHOLE_WORD, wholeWordSource } from '../project/search-query.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { settingStop } from './register/setting-stop.ts';
import { noKey } from './schema-refusals.ts';
import { UnreadablePattern, unreadPart } from './icu-cursor.ts';
import { literalPattern } from './literal-pattern.ts';
import { MatchBudget, OverBudget } from './match-budget.ts';
import { MatchSteps } from './match-steps.ts';
import { readIcuPattern } from './icu-pattern.ts';
import type { IcuPattern } from './icu-pattern-types.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import { regExpsOf } from './regexps-of.ts';
import { WHOLE_CHARACTER } from './icu-escapes.ts';
import { element, list, optionalAttribute, string, textChild, yesNo } from '../xml/xml-codec.ts';
import { keptField, keptOf } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';

/**
 * The schema of an entry in a project's or a format's Replacements list. It is strict, since a
 * file or a JSON value gives it: a key that a replacement does not have stops the read.
 */
export const replacementSchema = z.strictObject(
  {
    /** `replace` is a regular expression, and `with` may use its groups as `$1`. */
    regex: z.boolean().optional(),
    /** Matches only the same capitals and small letters. */
    caseSensitive: z.boolean().optional(),
    /** Switched off: listed, but not run. */
    ignore: z.boolean().optional(),
    /** Matches only as whole words, with no letter, digit or underscore just before or after. */
    wholeWord: z.boolean().optional(),
    /** The text to find, where `$@` stands for any text on the same line. */
    replace: z.string(),
    /** What it becomes, where `$@` stands for the text `$@` matched. */
    with: z.string(),
  },
  { error: noKey('a replacement') },
);

/** An entry in a project's or a format's Replacements list. See `replacementSchema`. */
export type Replacement = z.infer<typeof replacementSchema>;

/** A replacement as its file holds it, with what the file says of it that the library does not read. */
export type HeldReplacement = Replacement & Keeps;

/** A replacement without what its file says of it that the library does not read. */
export const replacementRow = ({ kept: _kept, ...row }: HeldReplacement): Replacement => row;

/**
 * Replacements that a change gives, as their file holds them. Each keeps what the file says of the
 * row that finds the same text.
 *
 * @param rows - The replacements.
 * @param was - The replacements that they take the place of.
 * @returns The replacements, to write.
 */
export const replacementsFrom = (
  rows: readonly Replacement[],
  was: readonly HeldReplacement[],
): HeldReplacement[] =>
  rows.map((row) => ({ ...row, ...keptOf(was.find(({ replace }) => replace === row.replace)) }));

/** In a replacement's `replace`, stands for any text on the same line. */
export const WILDCARD = '$@';

/**
 * Why a replacement row cannot run back whole: `regular-expression`, its match its text cannot
 * give; `any-text`, it stands for any text with `$@`; `removes-text`, it writes nothing in place of
 * its text; `writes-placeholder`, the compile fills in the placeholder it writes at once, so its
 * text never reaches the output; `any-case`, it matches any capitals, so its text keeps none of
 * theirs, though the text itself runs back.
 */
export type RowLoss =
  | 'regular-expression'
  | 'any-text'
  | 'removes-text'
  | 'writes-placeholder'
  | 'any-case';

/** Whether text has letters, which have capitals to lose. */
export const hasLetters = (text: string) => text.toUpperCase() !== text.toLowerCase();

/**
 * What a replacement row loses when it runs back, or nothing when it runs back whole.
 *
 * @param row - The replacement row.
 * @returns Why the row cannot run back whole, or `undefined` when it can.
 */
export function rowLoss(row: Replacement): RowLoss | undefined {
  if (row.regex) {
    return 'regular-expression';
  }
  if (row.replace.includes(WILDCARD)) {
    return 'any-text';
  }
  if (row.with === '') {
    return 'removes-text';
  }
  if (readPlaceholders(row.with).some(({ kind }) => kind === 'placeholder')) {
    return 'writes-placeholder';
  }
  return !row.caseSensitive && hasLetters(row.replace) ? 'any-case' : undefined;
}

/**
 * Whether a row's text still comes back when it runs back: it runs back whole, or loses only the
 * capitals it matched.
 *
 * @param loss - What the row loses, as `rowLoss` gives it.
 * @returns Whether the row's text comes back.
 */
export const textComesBack = (loss: RowLoss | undefined): boolean =>
  loss === undefined || loss === 'any-case';

/** A `<Replacements>` list, as compile settings and compile formats both hold one. */
export const replacements = list(
  'Replacements',
  element<HeldReplacement>('Replacement', {
    regex: optionalAttribute('RegEx', yesNo),
    caseSensitive: optionalAttribute('CaseSensitive', yesNo),
    ignore: optionalAttribute('Ignore', yesNo),
    wholeWord: optionalAttribute('WholeWord', yesNo),
    replace: textChild('Replace', string, true),
    with: textChild('With', string, true),
    kept: keptField(),
  }),
);

/** Whose replacements run: the project's, or the compile format's. */
export type ReplacementsOf = 'project' | 'format';

/**
 * A stop on a regular expression that the compile cannot match. It names its setting where the owner
 * of the replacements is given.
 */
function regexStop(owner: ReplacementsOf | undefined, feature: string): UnsupportedError {
  const correction = 'Change the pattern of the replacement, so that it leaves out that part';
  return owner
    ? settingStop(`replacements/${owner}-regex`, feature, correction)
    : new UnsupportedError(feature, correction);
}

/** One replacement, with its pattern: runs it on a text. */
type RunReplacement = (text: BoundText, by?: Shaper) => BoundText;

/**
 * Runs replacements on a text in order, so one's output feeds the next. One switched off does
 * nothing, and neither does one with an empty Replace or with `$@` at an end of it.
 *
 * @param text - The text.
 * @param entries - The replacements.
 * @param owner - Whose replacements they are, which a stop on one names.
 * @param by - The settings of the replacement, in a compile that marks what shaped its text.
 * @returns The text after them.
 */
export type Replacer = (
  text: BoundText,
  entries: readonly Replacement[],
  owner?: ReplacementsOf,
  by?: Shaper,
) => BoundText;

/** The wildcard at an end of a replacement, where nothing bounds the text that it stands for. */
const WILDCARD_AT_END = /^\$@|\$@$/;

/**
 * Whether a replacement has the wildcard where it finds nothing: at an end of its Replace, or in its
 * Replace alone.
 *
 * @param replacement - The replacement.
 */
export const findsNothing = ({ regex, replace, with: written }: Replacement): boolean =>
  !regex &&
  (WILDCARD_AT_END.test(replace) || (replace.includes(WILDCARD) && !written.includes(WILDCARD)));

/**
 * Whether the compile runs a replacement: one that is on, that has a text to find, and whose
 * wildcard has text on both sides and stands in With too.
 *
 * @param replacement - The replacement.
 */
export const runs = (replacement: Replacement): boolean =>
  !replacement.ignore && replacement.replace !== '' && !findsNothing(replacement);

/**
 * What runs the replacements of one compile, or of one other read of many texts. It builds the
 * pattern of each replacement at its first text, and keeps it for the texts after that. All of its
 * runs share one budget (see: `MatchBudget`).
 *
 * @returns The replacer, which holds the patterns for as long as its caller holds it.
 */
export function newReplacer(): Replacer {
  const budget = new MatchBudget();
  const built = new Map<Replacement, RunReplacement>();
  return (text, entries, owner, by) =>
    entries.reduce((result, replacement) => {
      if (!runs(replacement)) {
        return result;
      }
      const run = built.get(replacement) ?? runOf(replacement, budget, owner);
      built.set(replacement, run);
      return inBudget(replacement, owner, () => run(result, by));
    }, text);
}

/** Runs a replacement, and names the setting and the replacement where it takes more than the budget. */
function inBudget<T>(
  { replace, regex }: Replacement,
  owner: ReplacementsOf | undefined,
  run: () => T,
): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof OverBudget) {
      const what = `the replacement of "${replace}": ${error.message}`;
      const setting = regex ? 'regex' : 'replace';
      throw owner
        ? settingStop(`replacements/${owner}-${setting}`, what, error.correction)
        : new UnsupportedError(what, error.correction);
    }
    throw error;
  }
}

/** The replaced text of a match, which takes its part of the budget. */
type Put = Parameters<BoundText['replace']>[1];

/** Gives what a replacement puts in place of a match, and takes it from the budget. */
const budgeted =
  (budget: MatchBudget, put: Put): Put =>
  (match) => {
    const parts = put(match);
    const length =
      typeof parts === 'string'
        ? parts.length
        : parts.reduce((sum, { text }) => sum + text.length, 0);
    budget.replace(match[0].length, length);
    return parts;
  };

/** Searches a text with a pattern of plain text or `$@`, once the budget holds the steps of it. */
function plainRun(
  pattern: RegExp,
  budget: MatchBudget,
  put: Put,
  how: Parameters<BoundText['replace']>[2],
): RunReplacement {
  const steps = new MatchSteps(pattern);
  const taken = budgeted(budget, put);
  return (text, by) => {
    try {
      budget.search(steps, text.text);
    } catch (error) {
      throw error instanceof UnreadablePattern
        ? new OverBudget(
            'it takes too many steps to match',
            'Give the replacement more exact text to find, or turn it off',
          )
        : error;
    }
    return text.replace(pattern, taken, { ...how, ...(by ? { by } : {}) });
  };
}

/** What a replacement writes in typed text is typed text, whose marks the compile escapes. */
const TYPED = { staysTyped: true } as const;

/**
 * One replacement. A plain replacement that is not case-sensitive matches by full case folding, and
 * writes its text in capitals where the match was all capitals. `$@` stands for any text on the
 * same line. Whole Word matches plain text, a regular expression and `$@` only where no letter,
 * digit or underscore runs on from the whole match.
 */
function runOf(
  replacement: Replacement,
  budget: MatchBudget,
  owner: ReplacementsOf | undefined,
): RunReplacement {
  const { caseSensitive = false, wholeWord = false } = replacement;
  if (replacement.regex) {
    const { regexFor, groups, lost } = compile(replacement, budget, owner);
    const put = budgeted(
      budget,
      orStop(replacement.replace, owner, () => icuTemplate(replacement.with, groups, lost)),
    );
    return (text, by) =>
      text.replace(regexFor(text.text), put, { ...TYPED, ...(by ? { by } : {}) });
  }
  if (replacement.replace.includes(WILDCARD)) {
    return wildcardRun(replacement, budget);
  }
  const { source, flags } = literalPattern(replacement.replace, !caseSensitive);
  const pattern = new RegExp(wholeWord ? wholeWordSource(source) : source, `g${flags}`);
  const capitals = replacement.with.toUpperCase();
  const put = ([match]: RegExpExecArray) =>
    !caseSensitive && match === match.toUpperCase() && match !== match.toLowerCase()
      ? [{ text: capitals, uncased: replacement.with }]
      : replacement.with;
  return plainRun(pattern, budget, put, { ...TYPED, replaces: true });
}

/** A replacement whose `$@` stands for any text on the same line. */
function wildcardRun(replacement: Replacement, budget: MatchBudget): RunReplacement {
  const { caseSensitive = false, wholeWord = false } = replacement;
  const [before = '', after = ''] = replacement.replace.split(WILDCARD);
  const start = literalPattern(before, !caseSensitive);
  const end = literalPattern(after, !caseSensitive);
  const source = `${WHOLE_CHARACTER}${start.source}([^\\n]*?)${end.source}`;
  const pattern = new RegExp(wholeWord ? wholeWordSource(source) : source, `dg${start.flags}`);
  const written = replacement.with.split(WILDCARD);
  const put = ({ 1: found = '', indices }: RegExpExecArray) =>
    written.flatMap((text, at) => [
      ...(at > 0 ? [{ text: found, from: indices![1]![0] }] : []),
      { text },
    ]);
  return plainRun(pattern, budget, put, TYPED);
}

/**
 * A regular expression replacement's text, in ICU's template syntax as Scrivener reads it: `$n`
 * is group n, and a backslash writes the character after it as it is (`\\` is one backslash).
 * `n` has as many digits as the pattern's number of groups has, and any more are text. Where that
 * is two digits or more, and they name no group, it writes nothing.
 * `groups` gives JavaScript's number for each of ICU's groups, and `lost` the groups whose text
 * JavaScript does not keep.
 */
function icuTemplate(
  template: string,
  groups: number[],
  lost: ReadonlySet<number>,
): (match: RegExpExecArray) => Part[] {
  const digits = String(groups.length - 1).length;
  const part = new RegExp(`\\\\(.)|\\$(\\d{1,${digits}})|[^\\\\$]+|[^]`, 'gsu');
  const parts = [...template.matchAll(part)];
  const gone = parts.find(([, , group]) => group !== undefined && lost.has(Number(group)));
  if (gone) {
    throw new UnreadablePattern(`the group ${gone[0]}, which repeats and can be without text`);
  }
  return (match) =>
    parts.map(([whole, escaped, group]) => {
      if (escaped !== undefined || group === undefined) {
        // A backslash at the end writes nothing.
        return { text: escaped ?? (whole === '\\' ? '' : whole) };
      }
      const index = groups[Number(group)] ?? match.length;
      return { text: match[index] ?? '', from: match.indices![index]?.[0] };
    });
}

/** What a read of a regular expression gives, or the stop that names the part it cannot match. */
function orStop<T>(pattern: string, owner: ReplacementsOf | undefined, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw regexStop(owner, `regular expression ${pattern}: ${unreadPart(error)}`);
  }
}

/**
 * A replacement's pattern, which Scrivener reads in ICU's syntax, as JavaScript reads it. The compile
 * stops on a pattern that JavaScript cannot match as ICU does, and names the part. Each text gets a
 * regular expression of its own only where the pattern needs one.
 */
function compile(
  { replace: pattern, caseSensitive = false, wholeWord = false }: Replacement,
  budget: MatchBudget,
  owner: ReplacementsOf | undefined,
): Pick<IcuPattern, 'groups' | 'lost'> & { regexFor: (text: string) => RegExp } {
  const read = orStop(pattern, owner, () => readIcuPattern(pattern, !caseSensitive));
  // The flag `d` says where each group of a match is.
  const source = wholeWord ? [WHOLE_WORD.open, ...read.source, WHOLE_WORD.close] : read.source;
  const icu = { ...read, source, flags: `d${read.flags}` };
  const regExpFor = regExpsOf(icu, budget);
  return { ...read, regexFor: (text) => orStop(pattern, owner, () => regExpFor(text)) };
}
