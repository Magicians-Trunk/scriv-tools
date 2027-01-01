/**
 * A compile format as a person sees and sets it, whatever its file says otherwise: how a sample's RTF
 * is written, a color's last digits, and the CSS for scripts, which no window shows.
 */
import { NORMAL_CASE } from '../compile/format-design.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { LAYOUT_PARTS } from '../compile/layout-styles.ts';
import type {
  FormatStyleModel,
  LayoutFormatting,
  SectionLayoutModel,
} from '../compile/scrformat-layouts.ts';
import { documentRichText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { canonical } from '../rtf/canonical.ts';
import type { CharacterFormat, Color, ParagraphFormat } from '../rtf/rich-text.ts';

/** The most of one of a color's channels, as a screen shows it. */
const FULL = 255;

/** A color as a screen shows it, or none where it is black, the color of text that has none. */
const colorFace = (color: Color | null | undefined) =>
  color && color.red + color.green + color.blue > 0
    ? { red: color.red, green: color.green, blue: color.blue }
    : undefined;

/** The look of some text, with no spacing or kerning where it is 0. A font's name says which it is. */
function lookFace({ font, color, expand, kerning, ...look }: CharacterFormat) {
  return {
    ...look,
    font: font?.name,
    color: colorFace(color),
    expand: expand?.twips ? expand : undefined,
    kerning: kerning || undefined,
  };
}

/** A part of a paragraph, in its look. */
const partFace = <T extends { format: CharacterFormat }>(part: T) => ({
  ...part,
  format: lookFace(part.format),
});

/** A paragraph's formatting, with neither its natural direction nor a line spacing that is not tighter. */
const paragraphFace = ({
  naturalDirection: _natural,
  tightenFactor,
  ...format
}: ParagraphFormat) => ({
  ...format,
  tightenFactor: tightenFactor || undefined,
});

/** A text as a person sees it: its paragraphs, with no table of fonts or colors. */
export const textFace = (text: DocumentText) =>
  documentRichText(text).paragraphs.map(({ format, content, end }) => ({
    format: paragraphFace(format),
    content: content.map(partFace),
    end: partFace(end),
  }));

/** The text before or after a section, or none where it is empty. */
function sideFace<T extends { document: DocumentText }>(side: T | undefined) {
  const isEmpty = side?.document.paragraphs.every(({ content }) => content.length === 0);
  return side && !(isEmpty && side.document.paragraphs.length <= 1)
    ? { ...side, document: textFace(side.document) }
    : undefined;
}

/** How a layout formats its parts, each sample as a person sees it. */
const formattingFace = (formatting: LayoutFormatting) => ({
  ...formatting,
  ...Object.fromEntries(
    LAYOUT_PARTS.flatMap((part) => {
      const sample = formatting[part];
      return sample ? [[part, { ...sample, document: textFace(sample.document) }]] : [];
    }),
  ),
});

/** A layout, with a title in its default case where it names that case or none. */
function layoutFace({ titles, prefix, suffix, formatting, ...layout }: SectionLayoutModel) {
  return {
    ...layout,
    titles: titles && { titleCase: NORMAL_CASE, ...titles },
    prefix: sideFace(prefix),
    suffix: sideFace(suffix),
    formatting: formatting && formattingFace(formatting),
  };
}

const styleFace = ({ format, ...style }: FormatStyleModel) => ({
  ...style,
  format: format && textFace(format),
});

/**
 * A compile format as a person sees and sets it, as text to compare. Two formats that differ only in
 * how their files write them give the same text.
 */
export function formatFace({ sectionLayouts, styles, printPdf, ebook, ...model }: Scrformat) {
  return canonical({
    ...model,
    sectionLayouts: sectionLayouts.map(layoutFace),
    styles: styles?.map(styleFace),
    printPdf: printPdf && {
      ...printPdf,
      internalLinkColor: printPdf.internalLinkColor.map((channel) => Math.round(channel * FULL)),
    },
    ebook: ebook && {
      ...ebook,
      baseFormat: textFace(ebook.baseFormat),
      scriptSettings: { ...ebook.scriptSettings, css: undefined },
    },
  });
}
