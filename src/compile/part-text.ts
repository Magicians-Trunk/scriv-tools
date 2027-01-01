/** The parts of a section that hold plain text, in the styles that its layout gives them. */
import {
  changesText,
  checkSeveral,
  partStyleStop,
  writesEndsAlone,
} from '../document/layout-text-style.ts';
import type { LayoutStyle } from '../document/layout-text-style.ts';
import { plainDocument } from '../document/document.ts';
import { linesOf } from '../document/paragraph-spacing.ts';
import type { SpacingLines } from '../document/paragraph-spacing.ts';
import { renderText } from '../document/document-text.ts';
import type { TextLayout } from '../document/document-text.ts';
import type { CompileInput } from '../project/model.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { PART_STYLE_SETTINGS } from './layout-styles.ts';
import type { LayoutPart } from './layout-styles.ts';
import type { SectionLayout } from './section-layout.ts';

/** The parts that Scrivener 3.5.2 ends without the suffix of their paragraph style. */
const LEFT_OPEN: ReadonlySet<LayoutPart> = new Set(['metadata', 'synopsis', 'notes']);

/** The styles that a layout gives a part, as the render of its text takes them. */
export function layoutStyleOf(
  { styles }: SectionLayout,
  part: LayoutPart,
): Pick<TextLayout, 'styles'> {
  const style = styles[part];
  if (!style) {
    return {};
  }
  const open = LEFT_OPEN.has(part) ? { leavesOpen: true as const } : {};
  return { styles: { ...style, ...open, setting: PART_STYLE_SETTINGS[part] } };
}

/** Whether the styles of a part change its text. */
function changes(style: LayoutStyle, { format }: Pick<CompileInput, 'format'>): boolean {
  checkSeveral(style, format);
  return changesText(style.paragraph, format) || changesText(style.character, format, 'character');
}

/**
 * An item's metadata or synopsis in the styles that its layout gives it, each line a paragraph.
 *
 * @returns The text, or none where a style deletes it.
 */
export async function partText(
  text: string,
  part: 'metadata' | 'synopsis',
  layout: SectionLayout,
  input: CompileInput,
): Promise<BoundText | undefined> {
  const { styles } = layoutStyleOf(layout, part);
  const spacing = input.format.paragraphSpacing ? styles?.spacing : undefined;
  if (!styles || !(changes(styles, input) || spacing)) {
    return BoundText.of(text);
  }
  const { richText: _richText, ...settings } = input.settings.text;
  const end = { kind: 'document' as const, format: {} };
  const paragraphs = text.split('\n').map((line) => ({
    content: [{ kind: 'text' as const, text: line, format: {} }],
    format: {},
    end,
  }));
  const rendered = await renderText(
    { ...plainDocument(''), paragraphs },
    { ...input, settings: { text: settings } },
    {
      styles,
      ...(spacing ? { textSpacing: spacing } : {}),
      ...(input.keepsShapers ? { shapedAs: layout.id } : {}),
    },
  );
  return rendered.text;
}

/** What a layout writes before and after each subtitle: the text of its style, and empty lines. */
export interface SubtitleEnds extends SpacingLines {
  /** Its prefix. */
  open: string;
  /** Its suffix, which goes after the spaces that end the subtitle's line. */
  close: string;
}

/**
 * What a layout writes around each of its subtitles: the text of their style, and the empty lines that
 * their paragraph spacing comes to.
 *
 * @throws {@link UnsupportedError} On a character style, and on a style that writes text at each
 *   paragraph or deletes its text. No sample shows one on a subtitle.
 */
export function subtitleEnds(
  layout: SectionLayout,
  input: Pick<CompileInput, 'format'>,
): SubtitleEnds {
  const { styles } = layoutStyleOf(layout, 'subtitles');
  const lines = linesOf(input.format.paragraphSpacing ? layout.subtitleSpacing : undefined);
  if (!styles || !changes(styles, input)) {
    return { open: '', close: '', ...lines };
  }
  const { paragraph, character } = styles;
  const { format } = input;
  if (changesText(character, format, 'character') || !writesEndsAlone(paragraph, format)) {
    const name = changesText(character, format, 'character') ? character : paragraph;
    throw partStyleStop(styles.setting, name!, `the subtitles of section layout "${layout.name}"`);
  }
  const { prefix, suffix } = format.styles.get(paragraph!)!;
  return { open: prefix, close: suffix, ...lines };
}
