/** What the rules of the Source step say of a file: its section type, and which rules it matches. */
import type { fileRulesOf } from './classify-file-rules.ts';
import type { constructsOf } from './file-constructs.ts';

/** How a file came to its section type, or why it has none. */
export type SectionTypeChoice =
  | {
      /** The rules gave it, and all agree. */
      by: 'rules';
      /** The section type's ID. */
      sectionType: string;
      /** The IDs of the rules that gave it. */
      rules: string[];
    }
  | {
      /** The section fits the layout of one section type in the format, and no other. */
      by: 'format';
      /** The section type's ID. */
      sectionType: string;
      /** The layout's ID, `AS-IS` for Scrivener's As-Is, or none for no layout. */
      layout?: string;
    }
  | {
      /** The rules that the file matches give different section types. */
      by: 'rules-disagree';
      /** The IDs of the rules. */
      rules: string[];
    }
  | {
      /**
       * The section fits the layouts of more than one section type, which compile to the same
       * text. It takes the one that a new document has in the project, where that fits, and else the
       * first that fits. A rule can choose another.
       */
      by: 'layouts-alike';
      /** The ID of the section type that it takes. */
      sectionType: string;
      /** Whether an item has that section type at any place in the binder with none of its own. */
      isByPlace: boolean;
      /** The IDs of the section types, in the project's order. */
      sectionTypes: string[];
    }
  | {
      /** No rule matches the file, and each layout leaves a mark that the section lacks. */
      by: 'no-fit';
    };

/** A rule that a file or one of its constructs matches. */
export interface RuleMatch {
  /** The rule's ID. */
  rule: string;
  /**
   * Whether it gave the file its section type, or a construct its style. A rule that a longer
   * prefix rule's text outdoes, or that disagrees with another, did not.
   */
  won: boolean;
}

/** The section type that the matched file rules give a file, or why they give none. */
export function sectionTypeByRules(
  matched: ReturnType<typeof fileRulesOf>,
): SectionTypeChoice | undefined {
  if (matched.length === 0) {
    return undefined;
  }
  const ids = matched.map(({ id }) => id);
  const types = new Set(matched.map(({ rule }) => rule.sectionType));
  return types.size === 1
    ? { by: 'rules', sectionType: [...types][0]!, rules: ids }
    : { by: 'rules-disagree', rules: ids };
}

/**
 * Each rule that a file matches, in the order of the rules: the file rules, and the prefix rules of its
 * constructs. A rule won when the section type or a construct's style came by it.
 */
export function ruleMatches(
  order: readonly string[],
  fileRules: readonly string[],
  byRules: SectionTypeChoice | undefined,
  found: ReturnType<typeof constructsOf>,
): RuleMatch[] {
  const matched = new Set([...fileRules, ...found.flatMap(({ matched: ids }) => ids)]);
  const won = new Set([
    ...(byRules?.by === 'rules' ? byRules.rules : []),
    ...found.flatMap(({ construct: { style } }) => (style.by === 'rules' ? style.rules : [])),
  ]);
  return order.filter((rule) => matched.has(rule)).map((rule) => ({ rule, won: won.has(rule) }));
}
