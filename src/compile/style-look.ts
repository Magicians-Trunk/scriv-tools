/**
 * The bold, the italics and the HTML header level that a format's style gives its text, as the
 * sample of its formatting holds them.
 */
import { z } from 'zod';
import type { DocumentText } from '../document/document.ts';
import { headingTag } from '../edit/edit-markers.ts';
import { isKeep } from '../edit/keep-with-next.ts';
import { EditError, firstText } from '../edit/edit-pieces.ts';
import { changeLook } from '../edit/edit-styles.ts';
import { headingTagOf, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { headerLevel } from './format-left-out.ts';
import { sampleLook } from './sample-look.ts';
import type { FormatStyleModel } from './scrformat-layouts.ts';

/** The deepest HTML header level that Scrivener offers a style. */
export const DEEPEST_HEADER_LEVEL = 6;

/** The schema of a style's look, which a style with no text of its own to show it leaves out. */
export const styleLookSchema = z.object({
  /** The style's text is bold. */
  bold: z.boolean().optional(),
  /** The style's text is in italics. */
  italic: z.boolean().optional(),
  /** The HTML header level of a paragraph style, from 1 to 6, or 0 for none. */
  headerLevel: z.int().nonnegative().max(DEEPEST_HEADER_LEVEL).optional(),
});

/** A style's look. See `styleLookSchema`. */
type StyleLook = z.infer<typeof styleLookSchema>;

/** The first piece of text of a sample. */
const textOf = ({ paragraphs }: DocumentText) =>
  firstText(paragraphs.flatMap(({ content }) => content));

/** The look of a format's style. */
export function styleLookDesign({ type, format }: FormatStyleModel): StyleLook {
  if (!format || !textOf(format)) {
    return {};
  }
  const { bold = false, italic = false } = sampleLook(format) ?? {};
  return { bold, italic, ...(type === 'Char' ? {} : { headerLevel: headerLevel(format) ?? 0 }) };
}

/** A heading tag at another level, in the look that it has. Any other markup stays. */
function atLevel(node: MarkupNode, level: number): MarkupNode {
  const tag = headingTagOf(node);
  return tag && node.kind === 'tag'
    ? { ...node, source: headingTag(level, tag.closing, node.format).source }
    : node;
}

/** Puts the tags of a header level around the text of a sample that has none, as Scrivener does. */
function addLevel({ paragraphs }: DocumentText, level: number, format: CharacterFormat) {
  const { bold, italic, ...plain } = format;
  // Where the text is bold or italic, the tag after it says that the look ends.
  const after = {
    ...plain,
    ...(bold ? { bold: false } : {}),
    ...(italic ? { italic: false } : {}),
  };
  const { content } = paragraphs[0]!;
  const keep = content.findIndex(isKeep);
  content.splice(keep + 1, 0, headingTag(level, false, plain));
  paragraphs.at(-1)!.content.push(headingTag(level, true, after));
}

/** Puts a sample in a header level, or in none for 0. The tags that are there keep their places. */
function setLevel(sample: DocumentText, level: number) {
  if (level > 0 && headerLevel(sample) === undefined) {
    addLevel(sample, level, textOf(sample)!.format);
    return;
  }
  for (const paragraph of sample.paragraphs) {
    paragraph.content =
      level === 0
        ? paragraph.content.filter((node) => headingTagOf(node) === undefined)
        : paragraph.content.map((node) => atLevel(node, level));
  }
}

/**
 * Puts a design's look on a style's own formatting, and touches only what differs.
 *
 * @throws {@link EditError} On a look for a style with no text to show it, and on a header level for
 *   a character style.
 */
export function setStyleLook(model: FormatStyleModel, design: StyleLook): void {
  const was = styleLookDesign(model);
  const changes = (key: keyof StyleLook) => design[key] !== undefined && design[key] !== was[key];
  const { format } = model;
  if (changes('bold') || changes('italic')) {
    if (was.bold === undefined) {
      throw new EditError(
        `The style "${model.name}" has no formatting of its own to make bold or italic.`,
      );
    }
    const look = {
      ...(changes('bold') ? { bold: design.bold } : {}),
      ...(changes('italic') ? { italic: design.italic } : {}),
    };
    for (const [at, { content }] of format!.paragraphs.entries()) {
      changeLook(format!, at, { ...look, start: 0, end: markupText(content).length });
    }
  }
  if (changes('headerLevel')) {
    if (was.headerLevel === undefined) {
      throw new EditError(
        `The style "${model.name}" has no paragraph formatting of its own to give a header level.`,
      );
    }
    setLevel(format!, design.headerLevel!);
  }
}
