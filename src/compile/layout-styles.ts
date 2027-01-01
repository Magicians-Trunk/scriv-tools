/**
 * The format styles that a section layout puts its parts in, as the samples of its Formatting tab
 * hold them.
 */
import { documentLines } from '../document/document.ts';
import { sampleSpacing } from './sample-spacing.ts';
import type { ParagraphSpacing } from './sample-spacing.ts';
import type { StyleMarker } from '../rtf/markup.ts';
import type { FormattingSample, LayoutFormatting } from './scrformat-layouts.ts';
import type { SettingId } from './register/setting-id.ts';

/** Every part of a section that a layout formats. */
export const LAYOUT_PARTS = [
  'title',
  'titlePrefix',
  'titleSuffix',
  'metadata',
  'synopsis',
  'notes',
  'text',
  'subtitles',
] as const satisfies readonly LayoutPart[];

/** A part of a section that a layout formats. */
export type LayoutPart =
  | 'title'
  | 'titlePrefix'
  | 'titleSuffix'
  | 'metadata'
  | 'synopsis'
  | 'notes'
  | 'text'
  | 'subtitles';

/** The format styles that a layout puts one part in, by name. */
export interface PartStyle {
  /** The paragraph style. */
  paragraph?: string;
  /** The character style. */
  character?: string;
  /** Every style of a sample that holds more than one of a kind, so that no one fits the part. */
  several?: readonly string[];
  /** The paragraph spacing of the sample, which Convert to plain text turns into empty lines. */
  spacing?: ParagraphSpacing;
}

/** The styles of each part that a layout styles. */
export type PartStyles = Partial<Record<LayoutPart, PartStyle>>;

/** Each part, as a warning names it. */
export const PART_NAMES = {
  title: 'the title',
  titlePrefix: 'the title prefix',
  titleSuffix: 'the title suffix',
  metadata: 'the metadata',
  synopsis: 'the synopsis',
  notes: 'the notes',
  text: 'the text',
  subtitles: 'the subtitles',
} as const satisfies Record<LayoutPart, string>;

/** The register entry of the style of each part. */
export const PART_STYLE_SETTINGS = {
  /** The style of the item's title. */
  title: 'section-layouts/title-style',
  /** The style of the text that the layout writes before the title. */
  titlePrefix: 'section-layouts/title-prefix-style',
  /** The style of the text that the layout writes after the title. */
  titleSuffix: 'section-layouts/title-suffix-style',
  /** The style of the item's metadata. */
  metadata: 'section-layouts/metadata-style',
  /** The style of the item's synopsis. */
  synopsis: 'section-layouts/synopsis-style',
  /** The style of the item's notes. */
  notes: 'section-layouts/notes-style',
  /** The style of the item's own text. */
  text: 'section-layouts/text-style',
  /** The style of the subtitles that the format inserts between text elements. */
  subtitles: 'section-layouts/subtitles-style',
} as const satisfies Record<LayoutPart, SettingId>;

/** The parts that take their formatting only with Override text and notes formatting on. */
export const OVERRIDDEN: ReadonlySet<LayoutPart> = new Set(['text', 'notes']);

/**
 * The parts that a layout formats: all of them with Override text and notes formatting on, and all
 * but the text and the notes with it off.
 */
const formattedParts = (formatting: LayoutFormatting): LayoutPart[] =>
  LAYOUT_PARTS.filter((part) => formatting.override === true || !OVERRIDDEN.has(part));

/** The parts whose text the compile writes as paragraphs with the spacing of their sample. */
const SPACED: ReadonlySet<LayoutPart> = new Set(['metadata', 'synopsis']);

/** The styles of one part's sample, whose markers number the sample's list of style IDs. */
function namedStyles(
  { styleIds = [], document }: FormattingSample,
  styleName: (id: string) => string,
): Pick<PartStyle, 'paragraph' | 'character' | 'several'> {
  const opened = documentLines(document).flatMap((nodes) =>
    nodes.filter((node): node is StyleMarker => node.kind === 'style' && !node.closing),
  );
  const named = opened.map(({ scope, index }) => ({
    scope,
    name: styleName(styleIds[index] ?? ''),
  }));
  const namesOf = (scope: StyleMarker['scope']) => [
    ...new Set(named.filter((style) => style.scope === scope).map(({ name }) => name)),
  ];
  const [paragraph, ...paragraphs] = namesOf('paragraph');
  const [character, ...characters] = namesOf('character');
  if (paragraphs.length > 0 || characters.length > 0) {
    return { several: named.map(({ name }) => name) };
  }
  return {
    ...(paragraph ? { paragraph } : {}),
    ...(character ? { character } : {}),
  };
}

/**
 * The styles that a layout puts its parts in.
 *
 * @param formatting - The layout's formatting samples.
 * @param styleName - The name of the format's style with an ID, or no text where it has none.
 * @returns The styles of each part whose sample is in one.
 */
export function layoutStyles(
  formatting: LayoutFormatting | undefined,
  styleName: (id: string) => string,
): PartStyles {
  const styles: PartStyles = {};
  for (const part of formatting ? formattedParts(formatting) : []) {
    const sample = formatting![part];
    if (!sample) {
      continue;
    }
    const spacing = SPACED.has(part) ? sampleSpacing(sample.document) : undefined;
    const style = {
      ...namedStyles(sample, styleName),
      ...(spacing ? { spacing } : {}),
    };
    if (Object.keys(style).length > 0) {
      styles[part] = style;
    }
  }
  return styles;
}
