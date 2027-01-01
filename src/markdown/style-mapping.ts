/**
 * Which project style each kind of Markdown node takes. It works on nodes, never on text, and
 * stands apart from the compile, so anything that holds a Markdown tree can use it. The
 * stylesheet alone decides: a compile format shapes only what the compile writes.
 */
import type { Heading } from 'mdast';
import { z } from 'zod';
import type { CompileFormat } from '../compile/compile-format.ts';
import { listKind } from '../edit/edit-lists.ts';
import { sampleOf } from '../edit/edit-pieces.ts';
import { keepsAsTyped } from '../document/paragraph-styles.ts';
import { headingTagOf } from '../rtf/markup.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { languageStyles } from './fence-languages.ts';
import type { LookStyles } from './look-styles.ts';
import type { AlertStyles, TaggedStyles, VerbatimStyles } from './verbatim-styles.ts';

/** What kind of block a paragraph is in Markdown. */
export type BlockShape =
  /** A plain paragraph. */
  | {
      /** Always `paragraph`. */
      kind: 'paragraph';
      /** How many list items it stands in, where a list item holds it as a paragraph after its first. */
      inList?: number;
    }
  /** A heading. */
  | {
      /** Always `heading`. */
      kind: 'heading';
      /** Its depth, from 1 to 6. */
      depth: Heading['depth'];
    }
  /** A paragraph of a block quote. */
  | {
      /** Always `quote`. */
      kind: 'quote';
      /** How many list items it stands in, where a list item holds it. */
      inList?: number;
      /** The kind of alert that its first line names, such as `TIP`, where it is one. */
      alert?: string;
    }
  /** A code block. */
  | {
      /** Always `code`. */
      kind: 'code';
      /** The language its fence names, when it names one. */
      language?: string;
      /** How many list items it stands in, where a list item holds it. */
      inList?: number;
      /** Its first line is what its fence says: the language, and the words after it. */
      fenceLine?: true;
    }
  /** A list item. */
  | {
      /** Always `list`. */
      kind: 'list';
      /** Whether the list is numbered rather than bulleted. */
      ordered: boolean;
      /** How deep the list is nested, from 0. */
      level: number;
      /** The number of the first item of a numbered list, where it is not 1. */
      start?: number;
    }
  /** A paragraph of a table cell. */
  | {
      /** Always `cell`. */
      kind: 'cell';
      /** The cell's row, from 0. */
      row: number;
      /** The cell's column, from 0. */
      column: number;
      /** Which of the cell's paragraphs it is, from 0. */
      part: number;
    };

/** The depths Markdown has. */
const DEPTHS = [1, 2, 3, 4, 5, 6] as const;

/** The style that means each kind of text in a project, whether or not the project has it yet. */
export interface StyleRoles {
  /** Heading styles, by depth. */
  headings: Record<number, string>;
  /** The paragraph style of a block quote. */
  quote: string;
  /** The paragraph style of a code block. */
  code: string;
  /**
   * The project's styles named for what a code block's fence says, each with whether it is one for
   * such code: `Code Block ts` for a language, and `Code Block with Fence Line` for code whose first
   * line is what its fence says.
   */
  languages: Record<string, boolean>;
  /** The character style of inline code. */
  codeSpan: string;
  /** The character style that means bold, if the project has one. */
  strong?: string;
  /** The character style that means italic, if the project has one. */
  emphasis?: string;
  /**
   * The character styles that stand for looks of text, where the project's compile writes marks for
   * a style and none for direct formatting (see `lookStyles`).
   */
  looks?: LookStyles;
  /** The styles whose text the project's compile writes as it stands (see `verbatimStyles`). */
  verbatim?: VerbatimStyles;
  /** What the project's compile writes around the text of other character styles (see `taggedStyles`). */
  tagged?: TaggedStyles;
  /** The kind of alert that the project's compile writes for each style of one (see `alertStyles`). */
  alerts?: AlertStyles;
  /** The mark that the project's compile writes for a bulleted item: a star where it names none. */
  listMark?: MarkdownStyle['listMark'];
  /** Whether the project's compile writes a bar in a table's cell as it stands (see `writesBarsAsTyped`). */
  barsAsTyped?: boolean;
  /** The style that makes a bulleted list, if the project has one. */
  bullet?: string;
  /** The style that makes a numbered list, if the project has one. */
  numbered?: string;
  /**
   * The header level of each style of the compile format that has one, where the Markdown shows
   * header levels, as a compile of rich text writes them. There a paragraph in no style shows its own.
   */
  headerLevels?: Readonly<Record<string, number>>;
}

/** The heading level a style's sample carries in Scrivener's own tag. */
export const headingLevel = (style: ProjectStyle) =>
  sampleOf(style)
    .before.map(headingTagOf)
    .find((tag) => tag)?.level;

/**
 * The styles a caller chooses for roles Scrivener ties to styles only by its own names, each by the
 * name of a style. A role that it leaves out keeps Scrivener's name for its style.
 */
export const chosenRolesSchema = z
  .object({
    /** The paragraph style of a block quote. */
    quote: z.string().min(1).optional(),
    /** The paragraph style of a code block. */
    code: z.string().min(1).optional(),
    /** The character style of inline code. */
    codeSpan: z.string().min(1).optional(),
    /** The character style of strong text. */
    strong: z.string().min(1).optional(),
    /** The character style of emphasis. */
    emphasis: z.string().min(1).optional(),
  })
  .strict();

/** The styles a caller chooses for roles Scrivener ties to styles only by its own names. */
export type ChosenRoles = z.infer<typeof chosenRolesSchema>;

/** The chosen roles that take a paragraph style. Each other one takes a character style. */
export const PARAGRAPH_ROLES: readonly (keyof ChosenRoles)[] = ['quote', 'code'];

/**
 * Which style means what, from the stylesheet. A heading is the first style whose sample carries
 * Scrivener's heading tag at that level, else Scrivener's default name for it. A style added later
 * beside it, such as `Heading 2 (2)`, does not take its place. Quote, code and
 * the rest go by Scrivener's default names, unless `chosen` names others. Bold, italic and lists
 * need no style, so those mean one only where the project holds it: a list's is the style that
 * makes a list of its kind.
 */
export function styleRoles(
  { styles }: Pick<Project, 'styles'>,
  chosen: ChosenRoles = {},
): StyleRoles {
  const headings: Record<number, string> = {};
  for (const style of styles) {
    const level = headingLevel(style);
    if (level !== undefined) {
      headings[level] ??= style.name;
    }
  }
  for (const depth of DEPTHS) {
    headings[depth] ??= `Heading ${depth}`;
  }
  const held = (name: string) => styles.find((style) => style.name === name)?.name;
  const strong = chosen.strong ?? held('Strong');
  const emphasis = chosen.emphasis ?? held('Emphasis');
  const lists: Pick<StyleRoles, 'bullet' | 'numbered'> = {};
  for (const { name, lists: markers } of styles) {
    const kind = listKind(markers?.[0] ?? '');
    if (kind) {
      lists[kind] = name;
    }
  }
  const code = chosen.code ?? 'Code Block';
  return {
    ...lists,
    headings,
    quote: chosen.quote ?? 'Block Quote',
    code,
    languages: languageStyles(styles, { code }),
    codeSpan: chosen.codeSpan ?? 'Code Span',
    ...(strong === undefined ? {} : { strong }),
    ...(emphasis === undefined ? {} : { emphasis }),
  };
}

/** Whether the compile escapes the marks that a character style writes around its text. */
function escapesMarks({ format, settings }: CompiledBy, name: string): boolean {
  const style = format.styles.get(name);
  return (
    settings.text.richText?.escape === true &&
    style !== undefined &&
    [style.prefix, style.suffix].some(Boolean) &&
    !keepsAsTyped({ name, style }, format)
  );
}

/** The header level that the compile writes for each style of a format that has one. */
const headerLevelsOf = (format: CompileFormat): Record<string, number> =>
  Object.fromEntries(
    [...format.styles].flatMap(([name, style]) =>
      style.headerLevel === undefined || keepsAsTyped({ name, style }, format)
        ? []
        : [[name, style.headerLevel]],
    ),
  );

/** What of a model says how its compile writes a role. */
type CompiledBy = Pick<ScrivenerModel, 'format' | 'settings'>;

/**
 * The roles for Markdown that the compile of a model writes. Bold and
 * italics are looks where the compile escapes the marks of their style, as those marks then mean nothing in Markdown. The hashes of a header level
 * are the level's, and no heading style's.
 */
export function compiledRoles(model: CompiledBy, roles: StyleRoles): StyleRoles {
  const { strong, emphasis, ...rest } = roles;
  return {
    ...rest,
    ...(strong === undefined || escapesMarks(model, strong) ? {} : { strong }),
    ...(emphasis === undefined || escapesMarks(model, emphasis) ? {} : { emphasis }),
    ...(model.settings.text.richText ? { headerLevels: headerLevelsOf(model.format) } : {}),
  };
}
