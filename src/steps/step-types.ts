/** The steps of the compile, and the order that Scrivener runs them in. */

/**
 * The steps of the compile, in Scrivener's order. A tool of a person's own can stand in for each.
 */
export const STEP_TYPES = [
  'source',
  'contents',
  'section-types',
  'layout',
  'styles',
  'options',
  'placeholders',
  'project-replacements',
  'format-replacements',
  'late-placeholders',
  'punctuation',
  'metadata',
  'footnotes',
  'write',
] as const;

/** A step of the compile. */
export type StepType = (typeof STEP_TYPES)[number];
