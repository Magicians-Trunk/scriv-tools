/** When a paragraph's RTF starts its layout over and names its list, as macOS writes it. */
import { same } from './rich-text.ts';
import type { CharacterFormat, ParagraphForm, ParagraphFormat } from './rich-text.ts';

/** Whether a paragraph formatted `to` after one formatted `from` needs a `\pard` of its own. */
export function restarts(from: ParagraphFormat | undefined, to: ParagraphFormat): boolean {
  const { list, ...layout } = to;
  const layoutBefore = from && { ...from, list: undefined };
  return !same(layout, layoutBefore) || (from?.list !== undefined && !list);
}

/** Whether a list item formatted `to` after `from` names its list and level, given a `\pard`. */
export const namesList = (from: ParagraphFormat | undefined, to: ParagraphFormat, pard: boolean) =>
  to.list !== undefined && (pard || !same(to.list, from?.list));

/**
 * What the reader found in a paragraph's RTF: a `\pard`, a list named, a marker's bytes, a `\u`,
 * and the words it starts with.
 */
export interface Seen {
  pard: boolean;
  list: boolean;
  bytes: boolean;
  unicode: boolean;
  start: readonly string[];
}

export const NOTHING_SEEN: Seen = {
  pard: false,
  list: false,
  bytes: false,
  unicode: false,
  start: [],
};

/** The formatting each character word a paragraph can start with sets. */
const STARTING: Record<string, keyof CharacterFormat> = {
  f: 'font',
  fs: 'size',
  fsmilli: 'size',
  b: 'bold',
  i: 'italic',
  cf: 'color',
  cb: 'background',
  expnd: 'expand',
  expndtw: 'expand',
  kerning: 'kerning',
};

/** Formatting Scrivener sets together, where either changes: expansion and kerning. */
const TOGETHER: Partial<Record<keyof CharacterFormat, keyof CharacterFormat>> = {
  expand: 'kerning',
  kerning: 'expand',
};

/**
 * What a paragraph's starting words set again, as it was already from the paragraph before, and
 * not only because what it sets changed.
 */
function restated(seen: Seen, before: CharacterFormat, first: CharacterFormat) {
  // After `\plain`, which starts the characters over, no word sets anything again.
  if (seen.start.includes('plain')) {
    return [];
  }
  const keys = new Set(seen.start.flatMap((word) => STARTING[word] ?? []));
  const unchanged = (key: keyof CharacterFormat) => same(first[key], before[key]);
  return [...keys].filter((key) => {
    const partner = TOGETHER[key];
    return first[key] !== undefined && unchanged(key) && (!partner || unchanged(partner));
  });
}

/**
 * The words a paragraph's RTF has that macOS would leave out, after one formatted `from` whose
 * characters end in `before`, for a paragraph whose first characters are in `first`.
 */
export function formOf(
  from: ParagraphFormat | undefined,
  to: ParagraphFormat,
  seen: Seen,
  { before, first }: { before: CharacterFormat | undefined; first: CharacterFormat },
): ParagraphForm | undefined {
  const restart = restarts(from, to);
  const form: ParagraphForm = {};
  if (seen.pard && !restart) {
    form.pard = true;
  }
  if (seen.list && to.list && !namesList(from, to, restart)) {
    form.list = true;
  }
  if (seen.bytes && !seen.unicode) {
    form.bytes = true;
  }
  const again = before ? restated(seen, before, first) : [];
  if (again.length > 0) {
    form.restated = again;
  }
  return Object.keys(form).length > 0 ? form : undefined;
}
