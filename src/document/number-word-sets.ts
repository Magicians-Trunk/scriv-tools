/**
 * The rules of Unicode's CLDR that spell a number out in a language, as `cldr-rbnf` has them. A
 * rule starts at a number, such as `20: vingt[->%%et-un>];`, and writes each number up to the next
 * rule of its set. A set can hand a part of the number to another set.
 */

/** The set that spells a number as a counter does, which macOS spells numbers with. */
export const NUMBERING = '%spellout-numbering';

/** A piece of a rule: text, a part of the number that a set writes, or a word by its plural. */
export type RulePart =
  | { kind: 'text'; text: string }
  | {
      kind: 'number';
      /** What it writes: how often the divisor goes in the number, the rest, or the number itself. */
      of: 'quotient' | 'rest' | 'same';
      /** The set that writes it, or a pattern of digits, such as `#,##0`. Empty for the rule's own set. */
      by: string;
    }
  | { kind: 'plural'; forms: ReadonlyMap<string, string> };

/** A rule of a set. */
export interface Rule {
  /** The first number that it writes. */
  base: number;
  /** What splits the number into its quotient and its rest, such as 100 for `200: << cent[ >>];`. */
  divisor: number;
  parts: RulePart[];
}

/** The rules of a language, by the name of each set. */
export type RuleSets = ReadonlyMap<string, readonly Rule[]>;

/** The line that names a set. */
const SET_NAME = /^(%.+):$/;

/** A rule for whole numbers: its first number, its radix where that is not ten, and what it writes. */
const RULE = /^(\d+)(?:\/(\d+))?:\s*'?(.*);$/;

/** Text that a rule leaves out where the rest is nothing, with what it writes there in its place. */
const OPTIONAL = /\[([^|\]]*)(?:\|([^\]]*))?\]/;

/** A quotient, a rest, the number itself, or the forms of a word. */
const PART = /<([^<]*)<|>([^>]*)>|=([^=]*)=|\$\(cardinal,([^)]*)\)\$/g;

/** A form of a word, such as `one{Million}`. */
const FORM = /(\w+)\{([^}]*)\}/g;

/** The largest power of the radix that is not over the rule's first number. */
function divisorOf(base: number, radix: number): number {
  let divisor = 1;
  while (divisor * radix <= base) {
    divisor *= radix;
  }
  return divisor;
}

/** A piece of a rule from what `PART` found. */
function partOf([, quotient, rest, same, forms]: RegExpExecArray): RulePart {
  if (forms !== undefined) {
    return {
      kind: 'plural',
      forms: new Map([...forms.matchAll(FORM)].map(([, name, word]) => [name!, word!])),
    };
  }
  if (quotient !== undefined) {
    return { kind: 'number', of: 'quotient', by: quotient };
  }
  return rest === undefined
    ? { kind: 'number', of: 'same', by: same! }
    : { kind: 'number', of: 'rest', by: rest };
}

/** The pieces of what a rule writes. */
function partsOf(written: string): RulePart[] {
  const parts: RulePart[] = [];
  let end = 0;
  for (const found of written.matchAll(PART)) {
    parts.push({ kind: 'text', text: written.slice(end, found.index) }, partOf(found));
    end = found.index + found[0].length;
  }
  return [...parts, { kind: 'text', text: written.slice(end) }];
}

/**
 * The rules of one line. A line with optional text gives two where its first number has no rest:
 * one for that number, without the text, and one with the text from the next number on.
 */
function rulesOf(line: string): Rule[] {
  const [, first, radix = '10', written] = RULE.exec(line) ?? [];
  // The rules for a minus sign, a fraction and the like, which no counter reaches.
  if (first === undefined) {
    return [];
  }
  const base = Number(first);
  const divisor = divisorOf(base, Number(radix));
  const withText = partsOf(written!.replace(OPTIONAL, '$1'));
  if (!OPTIONAL.test(written!) || base % divisor !== 0) {
    return [{ base, divisor, parts: withText }];
  }
  return [
    { base, divisor, parts: partsOf(written!.replace(OPTIONAL, '$2')) },
    { base: base + 1, divisor, parts: withText },
  ];
}

/** The lines of each set, by its name. */
function linesOf(rules: string): Map<string, string[]> {
  const sets = new Map<string, string[]>();
  let lines: string[] = [];
  for (const line of rules.split('\n')) {
    const [, name] = SET_NAME.exec(line) ?? [];
    if (name === undefined) {
      lines.push(line);
    } else {
      lines = [];
      sets.set(name, lines);
    }
  }
  return sets;
}

/**
 * Reads the rules of a language.
 *
 * @param rules - The text of its `SpelloutRules` file.
 * @returns Its sets.
 */
export const readRuleSets = (rules: string): RuleSets =>
  new Map([...linesOf(rules)].map(([name, lines]) => [name, lines.flatMap(rulesOf)]));

/** The names of the sets that a set hands a number to. */
const handsTo = (rules: readonly Rule[]): string[] =>
  rules
    .flatMap(({ parts }) => parts)
    .flatMap((part) => (part.kind === 'number' && part.by.startsWith('%') ? [part.by] : []));

/**
 * The text of a language's rules without the sets that no counter reaches, for a bundle.
 *
 * @param rules - The text of its `SpelloutRules` file.
 * @returns The sets that `NUMBERING` needs, each line as it was.
 */
export function counterRules(rules: string): string {
  const lines = linesOf(rules);
  const sets = readRuleSets(rules);
  const needed = new Set([NUMBERING]);
  // A set that the loop adds is in the loop too.
  for (const name of needed) {
    for (const other of handsTo(sets.get(name)!)) {
      needed.add(other);
    }
  }
  return [...needed].flatMap((name) => [`${name}:`, ...lines.get(name)!]).join('\n');
}
