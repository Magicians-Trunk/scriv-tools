/**
 * A style's settings beyond `styleFormat`, as its sample's RTF holds them: a paragraph style's tab
 * stops, and a character style's kerning, baseline and other adornments.
 */
import { documentRichText } from '../document/document.ts';
import { isDrawn } from '../rtf/rich-text.ts';
import type { CharacterFormat, Color, TabStop } from '../rtf/rich-text.ts';
import type { ProjectStyle } from './project-styles.ts';

/** RTF measures in twips: twenty to a point. */
const TWIPS_PER_POINT = 20;

/** RTF raises and lowers the baseline in half points. */
const HALF_POINTS_PER_POINT = 2;

/** A colour's parts, red, green and blue, are written in hexadecimal. */
const HEXADECIMAL = 16;

/** How the text lines up at a tab stop. */
export type TabAlignment = 'left' | 'right' | 'center' | 'decimal';

/** One of a style's tab stops. */
export interface StyleTabStop {
  /** Where it is, in points from the left margin. */
  points: number;
  /** How the text lines up at it. */
  alignment: TabAlignment;
}

/** A style's kerning, as Scrivener writes it: whether its letters kern, and how far apart. */
export interface StyleKerning {
  /** Whether its letters kern: `false` where the style turns kerning off. */
  kerns: boolean;
  /** The space it adds between its letters, in points. Less than 0 sets them closer. */
  spacing: number;
}

/** A style's baseline: raised or lowered, and superscript or subscript. */
export interface StyleBaseline {
  /** Superscript or subscript, where the style sets one. */
  script?: 'super' | 'sub';
  /** How far it raises the text, in points. Less than 0 lowers it. */
  points: number;
}

/** A style's tab stops and character adornments, which `styleFormat` does not read. */
export interface StyleDetails {
  /** A paragraph style's tab stops, in order. */
  tabStops: StyleTabStop[] | undefined;
  /** Its kerning, when it sets it. */
  kerning: StyleKerning | undefined;
  /** Its baseline, when it moves it. */
  baseline: StyleBaseline | undefined;
  /** Whether it underlines its text. */
  underline: boolean;
  /** Whether it draws a line through its text. */
  strikethrough: boolean;
  /** Its text colour as `#rrggbb`, when it sets one. */
  color: string | undefined;
  /** The colour behind its text as `#rrggbb`, when it sets one. */
  highlight: string | undefined;
  /** Whether it draws only the outline of its letters. */
  outline: boolean;
  /** Whether it shadows its text. */
  shadow: boolean;
}

/** The tab alignment of each RTF word: a tab stop with none is left. */
const TAB_ALIGNMENTS: Record<string, TabAlignment> = {
  tqr: 'right',
  tqc: 'center',
  tqdec: 'decimal',
};

/** A colour as `#rrggbb`. The automatic colour, `null`, is none. */
function hex(color: Color | null | undefined): string | undefined {
  if (!color) {
    return undefined;
  }
  return `#${[color.red, color.green, color.blue].map((part) => part.toString(HEXADECIMAL).padStart(2, '0')).join('')}`;
}

/** A tab stop in points, with its alignment. */
const tabStop = ({ position, kind }: TabStop): StyleTabStop => ({
  points: position / TWIPS_PER_POINT,
  alignment: TAB_ALIGNMENTS[kind ?? ''] ?? 'left',
});

/** The kerning a run sets, from its kerning and its expansion, which Scrivener writes together. */
function kerningOf({ kerning, expand }: CharacterFormat): StyleKerning | undefined {
  if (kerning === undefined && expand === undefined) {
    return undefined;
  }
  return { kerns: kerning !== 0, spacing: (expand?.twips ?? 0) / TWIPS_PER_POINT };
}

/** The baseline a run sets, when it moves it. */
function baselineOf({ script, baseline = 0 }: CharacterFormat): StyleBaseline | undefined {
  const scripted = script === 'super' || script === 'sub' ? { script } : {};
  if (!scripted.script && baseline === 0) {
    return undefined;
  }
  return { ...scripted, points: baseline / HALF_POINTS_PER_POINT };
}

/**
 * A style's tab stops and character adornments, which `styleFormat` does not read. A paragraph
 * style's sample sets no character adornments, and a character style's sets no tab stops, as
 * `styleLook` and `styleShape` read them.
 *
 * @param style - The style.
 * @returns What its sample's first paragraph and first run set.
 */
export function styleDetails({ type, format }: ProjectStyle): StyleDetails {
  const first = documentRichText(format).paragraphs[0];
  const tabs = type.startsWith('Para') ? first?.format.tabs : undefined;
  const run: CharacterFormat = type.includes('Char')
    ? (first?.content[0]?.format ?? first?.end.format ?? {})
    : {};
  return {
    tabStops: tabs?.map(tabStop),
    kerning: kerningOf(run),
    baseline: baselineOf(run),
    underline: isDrawn(run.underline),
    strikethrough: isDrawn(run.strike),
    color: hex(run.color),
    highlight: hex(run.highlight ?? run.background),
    outline: run.outline === true || (run.stroke?.width ?? 0) !== 0,
    shadow: run.shadow === true,
  };
}
