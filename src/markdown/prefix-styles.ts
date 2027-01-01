/**
 * The style that the prefix rules of a classification give a line, by the text at its start. A rule
 * is a person's choice, so it comes before what the format gives.
 */
import type { ClassifyReading, ConstructStyle } from './classify-constructs.ts';
import type { ClassifyRules, PrefixRule } from './classify-rules.ts';
import type { Opening } from './classify-steps.ts';

/** The prefix rules whose text starts a line. */
export function prefixesOf(rules: ClassifyRules, line: string): { id: string; rule: PrefixRule }[] {
  return Object.entries(rules).flatMap(([id, rule]) =>
    rule.match === 'prefix' && line.startsWith(rule.text) ? [{ id, rule }] : [],
  );
}

/** A construct's style, and how much of its line the text that gave it covers, if any. */
export interface LineStyle {
  style: ConstructStyle;
  /** The length of the text at the start of the line that gave the style, which is not its own. */
  taken?: number;
  /** Where its own text ends in the line, before the text that the style writes after it. */
  ends?: number;
  /** The marks of the style's bold or italics, which its own text stands between. */
  marker?: string;
  /** Why the text that gave the style stays in the line, for the review. */
  note?: string;
  /** Why the text that gave the style can't be told from the line's own, which stops the ingest. */
  stop?: string;
}

/** What a style writes before its own text, where the format's paragraph styles run back. */
const openingOf = (openings: readonly Opening[], style: string) =>
  openings.find((opening) => opening.style === style && opening.marker === undefined)?.text;

/**
 * The style that the prefix rules give a line, by the longest text that starts it. The rule's text
 * comes off only where the style writes the same text back, so that the compile writes the line
 * again. Where it writes other text, or none, the rule's text stays, and the review says so.
 */
export function styleByRules(reading: ClassifyReading, line: string): LineStyle | undefined {
  const prefixes = prefixesOf(reading.rules, line);
  const longest = Math.max(...prefixes.map(({ rule }) => rule.text.length));
  const matched = prefixes.filter(({ rule }) => rule.text.length === longest);
  if (matched.length === 0) {
    return undefined;
  }
  const rulesMatched = matched.map(({ id }) => id);
  const styles = new Set(matched.map(({ rule }) => rule.style));
  if (styles.size > 1) {
    return { style: { by: 'rules-disagree', rules: rulesMatched } };
  }
  const style = [...styles][0]!;
  const byRules: ConstructStyle = { by: 'rules', style, rules: rulesMatched };
  const text = matched[0]!.rule.text;
  const writes = openingOf(reading.openings, style);
  if (writes === text) {
    return { style: byRules, taken: longest };
  }
  const written = writes === undefined ? 'no text' : `"${writes}"`;
  return {
    style: byRules,
    note: `The prefix rule ${rulesMatched.join(', ')} gives the style ${style}, which writes ${written} before its text, not "${text}". So "${text}" stays in the text.`,
  };
}
