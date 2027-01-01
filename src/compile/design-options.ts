/**
 * The options of a compile format's design that hold one value each: its Transformations, Footnotes
 * & Comments, LaTeX Options, Statistics and Processing panes. Each writes only the words that a
 * format from Scrivener shows.
 */
import { z } from 'zod';
import { EditError } from '../edit/edit-pieces.ts';
import { keptOf } from '../xml/xml-kept.ts';
import type { Statistics } from './output-settings.ts';
import { PARAGRAPH_SPACING } from './scrformat-parts.ts';
import type { CommentSettings, MmdSettings, PostProcessing } from './scrformat-parts.ts';
import type { Scrformat } from './scrformat.ts';

/** How a format says that a setting with a value of its own is on, and off. */
const ON = 'On';
const OFF = 'Off';

/** The choice of Convert to plain text that converts nothing. */
export const NO_CONVERSION = OFF;

/**
 * The choices of Convert to plain text that a design sets, besides those that a format can hold. Off
 * keeps the choice that the format holds. A format that Scrivener wrote has each of the others.
 */
export const PLAIN_TEXT_CONVERSIONS = [
  OFF,
  PARAGRAPH_SPACING,
  'Spacing+Indents',
  'Script',
  'Script+Margin',
] as const;

/**
 * The LaTeX document class None: the compile adds no class, and the person's own metadata has full
 * control.
 */
export const NO_CLASS = 'None';

/** The LaTeX document class whose text is in the format's own three tabs. */
export const CUSTOM_CLASS = 'Custom';

/**
 * The LaTeX document classes that a design sets, by the names that Scrivener's own formats and
 * projects give them. A format keeps any other name that it holds, and one that names no class
 * stays so.
 */
export const LATEX_CLASSES = [
  NO_CLASS,
  'Article',
  'Manuscript',
  'Memoir',
  'Tufte Book',
  CUSTOM_CLASS,
] as const;

/** The format for comments that Scrivener gives a new format. */
export const COMMENT_FORMAT = '[<$lnk>]{<$cmt>}';

/** What Post-process on command-line runs: the script in the format, or the tool at a path. */
export const POST_PROCESSES = ['Script', 'Path'] as const;

/** The indent of an outline level that a format has until a person changes it, in points. */
const OUTLINE_INDENT_POINTS = 18;

/** The options, each by its key in a design. */
export const designOptionsSchema = z.object({
  /**
   * Convert to plain text: `Off`, or what each paragraph's spacing becomes. `Para` makes empty
   * lines of the space before and after. `Spacing+Indents`, `Script` (all whitespace)
   * and `Script+Margin` (all whitespace, with a one inch margin) stop the compile.
   */
  plainTextConversion: z.string(),
  /** Add indent per outline level, which stops the compile. */
  outlineIndent: z.boolean(),
  /** The indent of each outline level, in points. */
  outlineIndentPoints: z.number().nonnegative(),
  /** Use format for comments. With it off, a kept comment takes the markers of an annotation. */
  useCommentFormat: z.boolean(),
  /** How the compile writes a kept comment, with `<$lnk>` for its text and `<$cmt>` for the comment. */
  commentTemplate: z.string(),
  /** The LaTeX document class, by Scrivener's name for it, such as `Memoir` or `Custom`. */
  latexDocumentClass: z.string(),
  /** The LaTeX before the metadata, for a document class of the person's own. */
  latexHeader: z.string(),
  /** The LaTeX after the metadata, which begins the document. */
  latexBeginDocument: z.string(),
  /** The LaTeX at the end of the document. */
  latexFooter: z.string(),
  /** Statistics, Only include, Main text: the text of the documents counts. */
  countMainText: z.boolean(),
  /** Statistics: the counts leave out the front matter. */
  excludeFrontMatter: z.boolean(),
  /** Statistics: the counts leave out the back matter. */
  excludeBackMatter: z.boolean(),
  /**
   * Superscript ordinals in titles, synopses & metadata: the letters of 1st, 2nd and the like go up.
   * Markdown keeps them on the line.
   */
  superscriptOrdinals: z.boolean(),
  /** Convert annotations to HTML-style text: kept annotations are HTML in their color. */
  htmlAnnotations: z.boolean(),
  /** Post-process on command-line, which the compile skips. */
  postProcess: z.boolean(),
  /** What Post-process on command-line runs: the format's own `Script`, or the tool at `Path`. */
  postProcessRuns: z.enum({
    /** The script in the format. */
    Script: 'Script',
    /** The tool at the path. */
    Path: 'Path',
  } satisfies Record<(typeof POST_PROCESSES)[number], string>),
  /** The script that Post-process on command-line runs. */
  postProcessScript: z.string(),
  /** The shell that runs the script, with its options, such as `/bin/sh`. */
  postProcessShell: z.string(),
  /** The path of the tool that Post-process on command-line runs. */
  postProcessPath: z.string(),
  /** The arguments of the script or the tool that Post-process on command-line runs. */
  postProcessArguments: z.string(),
  /** The folders that Post-process on command-line adds to the `PATH` of what it runs. */
  postProcessEnvironment: z.string(),
});

/** The options of a design that hold one value each. See `designOptionsSchema`. */
type DesignOptions = z.infer<typeof designOptionsSchema>;

/** The options of the LaTeX Options pane. */
const LATEX = [
  'latexDocumentClass',
  'latexHeader',
  'latexBeginDocument',
  'latexFooter',
] as const satisfies (keyof DesignOptions & keyof MmdSettings)[];

/** The options of the Statistics pane that a format always says on or off. */
const COUNTED = ['countMainText', 'excludeFrontMatter', 'excludeBackMatter'] as const;

/** The options, from a format's file. */
export function readDesignOptions({
  footnotesAndComments,
  mmd,
  postProcessing,
  statistics,
  transformations,
}: Scrformat): DesignOptions {
  const { plainTextConversion: conversion, outlineIndent } = transformations ?? {};
  const comment = footnotesAndComments?.comments?.commentFormat;
  return {
    plainTextConversion: conversion?.state === ON ? conversion.conversion : OFF,
    outlineIndent: outlineIndent?.state === ON,
    outlineIndentPoints: Number(outlineIndent?.indent ?? OUTLINE_INDENT_POINTS),
    useCommentFormat: comment?.use === true,
    commentTemplate: comment?.template ?? '',
    latexDocumentClass: mmd?.latexDocumentClass ?? '',
    latexHeader: mmd?.latexHeader ?? '',
    latexBeginDocument: mmd?.latexBeginDocument ?? '',
    latexFooter: mmd?.latexFooter ?? '',
    countMainText: statistics?.countMainText === true,
    excludeFrontMatter: statistics?.excludeFrontMatter === true,
    excludeBackMatter: statistics?.excludeBackMatter === true,
    superscriptOrdinals: transformations?.superscriptOrdinals === true,
    htmlAnnotations: footnotesAndComments?.comments?.convertToHtml === true,
    postProcess: postProcessing?.enabled === true,
    postProcessRuns: postProcessing?.type === 'Path' ? 'Path' : 'Script',
    postProcessScript: postProcessing?.script ?? '',
    postProcessShell: postProcessing?.shell ?? '',
    postProcessPath: postProcessing?.path ?? '',
    postProcessArguments: postProcessing?.args ?? '',
    postProcessEnvironment: postProcessing?.env ?? '',
  };
}

/** A format's Statistics settings, which a change makes when it first needs them. */
export const statisticsOf = (model: Scrformat): Statistics =>
  (model.statistics ??= {
    excludeFrontMatter: false,
    excludeBackMatter: false,
    countMainText: false,
  });

/** A format's comment settings, which a change makes when it first needs them. */
export function commentsOf(model: Scrformat): CommentSettings {
  const held = (model.footnotesAndComments ??= {});
  return (held.comments ??= { annotationPrefix: '', annotationSuffix: '' });
}

/** The choice of Convert to plain text that Paragraph spacing on or off makes, or none for no change. */
export function conversionFor(
  { plainTextConversion }: Pick<DesignOptions, 'plainTextConversion'>,
  spacing: boolean | undefined,
): string | undefined {
  if (spacing === true) {
    return PARAGRAPH_SPACING;
  }
  return spacing === false && plainTextConversion === PARAGRAPH_SPACING ? NO_CONVERSION : undefined;
}

/** Sets Convert to plain text. Off comes only after a choice that the format holds, and keeps it. */
function setConversion(model: Scrformat, given: string) {
  const held = model.transformations?.plainTextConversion;
  if (given === OFF) {
    held!.state = OFF;
    return;
  }
  if (!PLAIN_TEXT_CONVERSIONS.some((known) => known === given)) {
    throw new EditError(
      `No format from Scrivener shows how it writes the plain text conversion "${given}". Give ${PLAIN_TEXT_CONVERSIONS.slice(0, -1).join(', ')} or ${PLAIN_TEXT_CONVERSIONS.at(-1)}.`,
    );
  }
  (model.transformations ??= {}).plainTextConversion = {
    ...keptOf(held),
    state: ON,
    conversion: given,
  };
}

/** A number of points, as Scrivener writes one: with a decimal place at least. */
const pointsText = (points: number): string =>
  Number.isInteger(points) ? points.toFixed(1) : String(points);

/** Sets Add indent per outline level, and how much it adds. */
function setOutlineIndent(model: Scrformat, changed: Partial<DesignOptions>) {
  const { outlineIndent: isOn, outlineIndentPoints: points } = changed;
  if (isOn === undefined && points === undefined) {
    return;
  }
  const was = readDesignOptions(model);
  const transformations = (model.transformations ??= {});
  transformations.outlineIndent = {
    ...keptOf(transformations.outlineIndent),
    state: (isOn ?? was.outlineIndent) ? ON : OFF,
    indent:
      points === undefined
        ? (transformations.outlineIndent?.indent ?? pointsText(was.outlineIndentPoints))
        : pointsText(points),
  };
}

/**
 * Sets the format for comments. A new text turns it on, and an empty one off, unless the change says
 * which itself. One that goes on with no text takes Scrivener's own, since an empty format would write
 * nothing of a comment's words.
 */
function setCommentFormat(model: Scrformat, changed: Partial<DesignOptions>) {
  const { useCommentFormat: use, commentTemplate: template } = changed;
  if (use === undefined && template === undefined) {
    return;
  }
  const comments = commentsOf(model);
  const isOn = use ?? template !== '';
  const text = template ?? comments.commentFormat?.template ?? '';
  comments.commentFormat = {
    use: isOn,
    template: isOn && text === '' ? COMMENT_FORMAT : text,
    ...keptOf(comments.commentFormat),
  };
}

/** Sets the LaTeX options that a change gives. An empty text goes from the file. */
function setLatex(model: Scrformat, changed: Partial<DesignOptions>) {
  const { latexDocumentClass: named } = changed;
  if (named !== undefined && !LATEX_CLASSES.some((known) => known === named)) {
    throw new EditError(
      `No format from Scrivener has the LaTeX document class "${named}". Give ${LATEX_CLASSES.slice(0, -1).join(', ')} or ${LATEX_CLASSES.at(-1)}.`,
    );
  }
  for (const key of LATEX) {
    const text = changed[key];
    if (text === undefined) {
      continue;
    }
    const mmd = (model.mmd ??= { metadata: [] });
    if (text === '') {
      delete mmd[key];
    } else {
      mmd[key] = text;
    }
  }
}

/** Sets Superscript ordinals and Convert annotations to HTML-style text. One that is off goes. */
function setSwitches(model: Scrformat, changed: Partial<DesignOptions>) {
  const { superscriptOrdinals: ordinals, htmlAnnotations: html } = changed;
  if (ordinals === true) {
    (model.transformations ??= {}).superscriptOrdinals = true;
  } else if (ordinals === false) {
    delete model.transformations?.superscriptOrdinals;
  }
  if (html === true) {
    commentsOf(model).convertToHtml = true;
  } else if (html === false) {
    delete model.footnotesAndComments?.comments?.convertToHtml;
  }
}

/** The options of the Processing pane that hold a text, each by its name in the format's model. */
const PROCESSING = {
  postProcessScript: 'script',
  postProcessShell: 'shell',
  postProcessPath: 'path',
  postProcessArguments: 'args',
  postProcessEnvironment: 'env',
} as const satisfies Partial<Record<keyof DesignOptions, keyof PostProcessing>>;

const PROCESSING_TEXTS = [
  'postProcessScript',
  'postProcessShell',
  'postProcessPath',
  'postProcessArguments',
  'postProcessEnvironment',
] as const satisfies (keyof typeof PROCESSING)[];

/** Sets the options of the Processing pane. An empty text goes from the file. */
function setProcessing(model: Scrformat, changed: Partial<DesignOptions>) {
  const processing = () => (model.postProcessing ??= { enabled: false, type: 'Script' });
  if (changed.postProcess !== undefined) {
    processing().enabled = changed.postProcess;
  }
  if (changed.postProcessRuns !== undefined) {
    processing().type = changed.postProcessRuns;
  }
  for (const key of PROCESSING_TEXTS) {
    const text = changed[key];
    if (text === '') {
      delete model.postProcessing?.[PROCESSING[key]];
    } else if (text !== undefined) {
      processing()[PROCESSING[key]] = text;
    }
  }
}

/** Sets the options that a change gives, and leaves the rest of the format as it was. */
export function setDesignOptions(model: Scrformat, changed: Partial<DesignOptions>): void {
  if (changed.plainTextConversion !== undefined) {
    setConversion(model, changed.plainTextConversion);
  }
  setOutlineIndent(model, changed);
  setCommentFormat(model, changed);
  setLatex(model, changed);
  for (const key of COUNTED) {
    const counts = changed[key];
    if (counts !== undefined) {
      statisticsOf(model)[key] = counts;
    }
  }
  setSwitches(model, changed);
  setProcessing(model, changed);
}
