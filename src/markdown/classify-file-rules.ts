/**
 * The file rules of a classification: which match a file, by its path, its shape or its front
 * matter's fields.
 */
import type { RootContent } from 'mdast';
import { nameMatcher } from '../compile/name-pattern.ts';
import type { ClassifyRules, FileRule, ShapePart } from './classify-rules.ts';
import type { MarkdownFrontMatter } from './front-matter.ts';
import { heldPlace } from './split-lists.ts';

/**
 * How a pattern over a file's path from the folder matches, for a `path` rule and the Source
 * node's `ignore` setting: a dot folder or file matches as any other does.
 */
export const PATH_PATTERN_OPTIONS = {
  /** Whether a pattern matches a name that starts with a dot. */
  dot: true,
} as const;

/** A character that a pattern can read as more than itself: all but letters, digits and plain marks. */
const PATTERN_MARK = /[^\p{L}\p{N}/._ -]/gu;

/**
 * The pattern of a `path` rule that matches one file alone, whatever its name holds: a character
 * that a pattern reads, such as `[` or `*`, stands for itself.
 *
 * @param file - The file's path from the folder, with `/` between its parts.
 * @returns The pattern.
 */
export const onlyFilePattern = (file: string): string =>
  file.replaceAll(PATTERN_MARK, String.raw`\$&`);

/** The shape part of one top-level block, or none for one that is part of no shape. */
function shapePart(node: RootContent): ShapePart | undefined {
  // A block that a list item holds is part of the list's text.
  if (heldPlace(node) !== undefined) {
    return 'text';
  }
  if (node.type === 'heading') {
    return `h${node.depth}`;
  }
  if (node.type === 'code') {
    return 'code';
  }
  return node.type === 'definition' || node.type === 'footnoteDefinition' ? undefined : 'text';
}

/** A file's shape: its top-level blocks' parts, each run of text one part. */
export function shapeOf(nodes: readonly RootContent[]): ShapePart[] {
  const parts: ShapePart[] = [];
  for (const part of nodes.flatMap((node) => shapePart(node) ?? [])) {
    if (part !== 'text' || parts.at(-1) !== 'text') {
      parts.push(part);
    }
  }
  return parts;
}

/** What a file rule matches on, for one file. */
interface FileFacts {
  file: string;
  shape: ShapePart[];
  front: MarkdownFrontMatter;
}

/** The test of each `path` rule, made once, so that all of its files share one count of the steps. */
const PATH_TESTS = new WeakMap<FileRule, (file: string) => boolean>();

/** The test of the path of a file that a `path` rule makes. */
function pathTest(rule: Extract<FileRule, { match: 'path' }>): (file: string) => boolean {
  const test = PATH_TESTS.get(rule) ?? nameMatcher([rule.pattern], PATH_PATTERN_OPTIONS);
  PATH_TESTS.set(rule, test);
  return test;
}

/** Whether a file rule matches a file. */
function fileRuleMatches(rule: FileRule, { file, shape, front }: FileFacts): boolean {
  if (rule.match === 'shape') {
    return rule.shape.length === shape.length && rule.shape.every((part, at) => part === shape[at]);
  }
  if (rule.match === 'path') {
    return pathTest(rule)(file);
  }
  return (
    front.fields.has(rule.field) &&
    (rule.value === undefined || front.fields.get(rule.field) === rule.value)
  );
}

/** The file rules that match a file. */
export const fileRulesOf = (rules: ClassifyRules, facts: FileFacts) =>
  Object.entries(rules).flatMap(([id, rule]) =>
    rule.match !== 'prefix' && fileRuleMatches(rule, facts) ? [{ id, rule }] : [],
  );
