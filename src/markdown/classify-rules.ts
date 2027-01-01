/**
 * The rules that a person confirms for the classification of a folder of Markdown files. A rule
 * gives a style to each paragraph that starts with a text, or a section type to each file whose
 * headings, path or front matter match. The rules are data, kept by their IDs, so an editor can
 * keep them in a file and git can merge them line by line.
 */
import { z } from 'zod';

/**
 * One part of a file's shape: a heading of a depth from 1 to 6, a run of text, or a code fence.
 * Paragraphs, quotes, lists and tables are all text, and a run of them is one part.
 */
export const shapePartSchema = z.enum({
  /** A heading of depth 1. */
  h1: 'h1',
  /** A heading of depth 2. */
  h2: 'h2',
  /** A heading of depth 3. */
  h3: 'h3',
  /** A heading of depth 4. */
  h4: 'h4',
  /** A heading of depth 5. */
  h5: 'h5',
  /** A heading of depth 6. */
  h6: 'h6',
  /** A run of paragraphs, quotes, lists and tables. */
  text: 'text',
  /** A code fence. */
  code: 'code',
});

/** One part of a file's shape. */
export type ShapePart = z.infer<typeof shapePartSchema>;

/** A rule that gives a style to each paragraph whose Markdown starts with a text. */
const prefixRule = z.object({
  /** Always `prefix`. */
  match: z.literal('prefix'),
  /** The text at the start of the paragraph's line, such as `> **Note:** `. */
  text: z.string().min(1),
  /** The name of the style that the paragraph takes. */
  style: z.string().min(1),
});

/** A rule that gives a section type to each file whose blocks have a shape. */
const shapeRule = z.object({
  /** Always `shape`. */
  match: z.literal('shape'),
  /** The file's parts, in order, such as `h1` and then `text`, or only `code`. */
  shape: z.array(shapePartSchema).min(1),
  /** The ID of the section type that the file takes. */
  sectionType: z.string().min(1),
});

/** A rule that gives a section type to each file whose path matches a pattern. */
const pathRule = z.object({
  /** Always `path`. */
  match: z.literal('path'),
  /** A glob over the file's path from the folder, with `/` between its parts, such as `reference/*.md`. */
  pattern: z.string().min(1),
  /** The ID of the section type that the file takes. */
  sectionType: z.string().min(1),
});

/** A rule that gives a section type to each file whose front matter holds a field. */
const frontMatterRule = z.object({
  /** Always `front-matter`. */
  match: z.literal('front-matter'),
  /** The field's key, as the front matter writes it. */
  field: z.string().min(1),
  /** The field's value. With none, any value matches. */
  value: z.string().optional(),
  /** The ID of the section type that the file takes. */
  sectionType: z.string().min(1),
});

/** One rule of the classification. */
export const classifyRuleSchema = z.discriminatedUnion('match', [
  prefixRule,
  shapeRule,
  pathRule,
  frontMatterRule,
]);

/** One rule of the classification. */
export type ClassifyRule = z.infer<typeof classifyRuleSchema>;

/** A rule that gives a file its section type. */
export type FileRule = Exclude<ClassifyRule, { match: 'prefix' }>;

/** A rule that gives a paragraph its style. */
export type PrefixRule = Extract<ClassifyRule, { match: 'prefix' }>;

/**
 * A rule's ID. An ID of digits alone is refused: JavaScript lists such keys of an object first,
 * in number order, so the rules would lose the order that a JSON file of them keeps.
 */
const ruleId = z
  .string()
  .min(1)
  .refine((id) => !/^\d+$/.test(id), 'A rule ID needs a character that is not a digit.');

/**
 * The rules of a classification, by their IDs, in the order that they run. An ID of digits
 * alone is refused, since it would change that order.
 */
export const classifyRulesSchema = z.record(ruleId, classifyRuleSchema);

/** The rules of a classification, by their IDs. */
export type ClassifyRules = z.infer<typeof classifyRulesSchema>;
