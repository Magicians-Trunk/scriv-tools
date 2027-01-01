import type { BinderItem } from '../binder/binder-item.ts';
import type { IncludedText } from '../rtf/bound-marks.ts';

/** The letters of the alphabet, past which a number doubles its letter: `z`, then `aa` and `bb`. */
export const ALPHABET_LETTERS = 26;

/** The character code of `a`. */
export const A_CODE = 'a'.charCodeAt(0);

/** How `<$aon>` numbers each level, from the first: `I.A.1.a.i`, and then `1` and `a` again. */
const OUTLINE_TYPES = ['R', 'L', 'n', 'l', 'r', 'n', 'l'];

const ROMAN: [number, string][] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

/** A number in an auto-numbering style that needs no words: `n` 1, `r`/`R` i/I, `l`/`L` a/A. */
export function formatNumber(type: string, value: number): string {
  switch (type) {
    case 'r':
      return roman(value);
    case 'R':
      return roman(value).toUpperCase();
    case 'l':
      return letters(value);
    case 'L':
      return letters(value).toUpperCase();
    default:
      return String(value);
  }
}

function roman(value: number): string {
  let rest = value;
  return ROMAN.map(([size, symbol]) => {
    const count = Math.floor(rest / size);
    rest -= count * size;
    return symbol.repeat(count);
  }).join('');
}

/** A number as a letter, which repeats once more each time that the alphabet starts again. */
function letters(value: number): string {
  const index = value - 1;
  const letter = String.fromCharCode(A_CODE + (index % ALPHABET_LETTERS));
  return letter.repeat(Math.floor(index / ALPHABET_LETTERS) + 1);
}

/** The hierarchical number of each item, by its binder ID, and of each included text, by its include. */
export type HierarchicalNumbers = Map<string | IncludedText, string>;

/**
 * Hierarchical numbers, from each item's numbering kind (its first numbering placeholder). An
 * item counts when it or anything inside it has a kind, and takes the kind of its first such
 * item. Each counted item moves its level on by one and restarts the levels below. A change of
 * kind restarts everything, and so does an item at the first level that restarts the numbers. Below
 * the first level, a restart changes nothing.
 *
 * An included text counts as one more item at the level of its document. Only its own placeholders
 * number it, and no item around it takes its kind.
 *
 * @param entries - The items in compile order, each with its level and its numbering.
 * @returns Each counted item's number, by its binder ID, and that of each included text by its include.
 */
export function hierarchicalNumbers(
  entries: {
    item: BinderItem;
    level: number;
    kind: string | undefined;
    restarts?: true;
    /** The include, when the entry is the text that it brings in. */
    of?: IncludedText;
  }[],
): HierarchicalNumbers {
  const kinds = entries.map(({ kind }) => kind);
  entries.forEach(({ level, of }, index) => {
    const after = entries.slice(index + 1);
    const end = after.findIndex((next) => !next.of && next.level <= level);
    const inside = after.slice(0, end < 0 ? undefined : end);
    const first = inside.findIndex((next, at) => !next.of && kinds[index + 1 + at] !== undefined);
    if (!of && first >= 0) {
      kinds[index] ??= kinds[index + 1 + first];
    }
  });
  let counters: number[] = [];
  let current: string | undefined;
  const numbers = new Map<string | IncludedText, string>();
  entries.forEach(({ item, level, restarts, of }, index) => {
    const kind = kinds[index];
    if (kind === undefined) {
      return;
    }
    if (kind !== current || (restarts && level === 1)) {
      counters = [];
    }
    current = kind;
    counters.length = level;
    counters[level - 1] = (counters[level - 1] ?? 0) + 1;
    const number = hierarchyNumber(kind, counters, level);
    if (number !== undefined) {
      numbers.set(of ?? item.id, number);
    }
  });
  return numbers;
}

/** The first levels that a hierarchical number leaves out: 2 for `<$hn_level2>`. */
const LEVELS_OUT = /^hn_level(\d+)$/;

/**
 * `<$hn>` 1.2, `<$hn_0>` 0.2, `<$ahn>` a.2, `<$AHN>` A.2, `<$hn_level1>` without the first level, and
 * `<$aon>` the item's own level in outline style, `I.A.1.a.i.1.a`.
 */
function hierarchyNumber(kind: string, counters: number[], level: number): string | undefined {
  const [first = 0, ...rest] = counters;
  if (kind === 'hn') {
    return counters.join('.');
  }
  if (kind === 'hn_0') {
    return [first - 1, ...rest].join('.');
  }
  if (kind === 'ahn' || kind === 'AHN') {
    const letter = letters(first);
    return [kind === 'ahn' ? letter : letter.toUpperCase(), ...rest].join('.');
  }
  const [, levelsOut] = LEVELS_OUT.exec(kind) ?? [];
  if (levelsOut !== undefined) {
    return counters.slice(Number(levelsOut)).join('.');
  }
  const type = OUTLINE_TYPES[level - 1];
  const own = counters[level - 1]!;
  if (type === 'l' || type === 'L') {
    const letter = letters(own);
    return type === 'l' ? letter : letter.toUpperCase();
  }
  return type === undefined ? undefined : formatNumber(type, own);
}
