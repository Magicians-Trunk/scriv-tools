/** The settings of the Source step, which reads the project. */
import { z } from 'zod';
import { headingPlaceRuleSchema, titleCaseRuleSchema } from '../compile/heading-rules.ts';
import { movedFilesSettings } from '../git/moved-files-settings.ts';
import { classifyRulesSchema } from '../markdown/classify-rules.ts';
import { chosenRolesSchema } from '../markdown/style-mapping.ts';

/** The ways that a new file can come in. */
export type NewFileForms = {
  /** An item for each section of the file. */
  items: 'items';
  /** One item for the whole file. */
  'one-item': 'one-item';
};

/** How a new file comes in: as an item for each of its sections, or as one item. */
export const newFileAsSchema: z.ZodEnum<NewFileForms> = z.enum(['items', 'one-item']);

/** The Source step's settings. */
export const sourceSettings = z.object({
  /** The rules that classify the Markdown files that an ingest takes in, by their IDs. */
  rules: classifyRulesSchema,
  /**
   * The folder of Markdown files that the ingest takes in, with `/` between the parts of its path.
   */
  folder: z.string().min(1).optional(),
  /**
   * The files that the project doesn't own, such as a `README.md` that a person writes: globs over
   * a file's path from the folder, with `/` between its parts, such as `_sidebar.md` or `drafts/**`.
   * The classification leaves each one out, so neither the ingest nor the uncompile takes it in. A
   * file that the project compiles is the project's, whatever matches it. None without it.
   */
  ignore: z.array(z.string().min(1)).optional(),
  /**
   * How a new file comes in: `items` makes an item of each of its sections, and `one-item` keeps the
   * file in one item. A heading that a layout has to write starts an item with either. It is `items`
   * without it.
   */
  newFileAs: newFileAsSchema.optional(),
  /**
   * Text that one style fits and no style makes too, such as a list item and the project's list
   * style, comes back in that style in the uncompile. Off, it comes back in no style. On without it.
   */
  fittingStyle: z.boolean().optional(),
  /**
   * Map to style of original: text that edits or replaces a paragraph in a style that fits it keeps
   * that style in the uncompile. On without it.
   */
  originalStyle: z.boolean().optional(),
  /**
   * The case of a new heading's title in the uncompile, where the layout writes titles in capitals
   * or small letters. NEW PART comes back as NEW PART with `as-written`, New Part with `title-case`,
   * and New part with `sentence-case`. The person says without it.
   */
  newTitleCase: titleCaseRuleSchema.optional(),
  /**
   * The place of a new heading in the uncompile, where the compile writes it the same from more than
   * one: `inside` the item that it follows, `beside` that item, right after it, or at the `top`,
   * after the outermost item above it that it can follow. The person says without it, and where the
   * place doesn't fit the heading.
   */
  newHeadingPlace: headingPlaceRuleSchema.optional(),
  /**
   * How the uncompile pairs a file that went with the file that came in its place, as one that
   * moved. Each setting has its default without it.
   */
  movedFiles: movedFilesSettings.optional(),
  /**
   * The ID of the custom field that keeps the path of each file on its item, which finds the item
   * again. The TargetFile field without it.
   */
  field: z.string().min(1).optional(),
  /**
   * The style that each kind of Markdown text takes: a quote, a code block, a code span, strong text
   * and emphasis. Each kind that it leaves out takes Scrivener's name for its style.
   */
  mapping: chosenRolesSchema.optional(),
  /** The binder ID of the item that new documents go under. The command line names it without it. */
  destination: z.string().min(1).optional(),
});

/** The Source step's settings. */
export type SourceSettings = z.infer<typeof sourceSettings>;
