/**
 * The samples of a layout's parts in a style, and the styles, as Scrivener holds them: in its own
 * formats (Scrivener.app, `Default Support Folder/CompileFormats`), and in the format Part Styles,
 * which Scrivener saved in the sitting (`parts/saved.scriv`).
 */
import { readDocumentText } from '../src/document/document.ts';
import type { LayoutPart } from '../src/compile/layout-styles.ts';
import type { FormatStyleModel } from '../src/compile/scrformat-layouts.ts';

/** RTF as a Mac of 2021 wrote it, in these fonts, with a paragraph and its text. */
const rtf = (cocoa: string, fonts: string, paragraph: string, text: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\cocoartf${cocoa}\n${cocoa.startsWith('1404') ? '' : '\\cocoatextscaling0\\cocoaplatform0'}{\\fonttbl${fonts}}\n` +
  `{\\colortbl;\\red255\\green255\\blue255;}\n${cocoa.startsWith('1404') ? '' : '{\\*\\expandedcolortbl;;}\n'}` +
  `\\pard${paragraph}\\partightenfactor0\n\n${text}}`;

const HELVETICA = '\\f0\\fswiss\\fcharset0 Helvetica;';
const WIDE = '\\tx2800\\tx3360\\tx3920\\tx4480\\tx5040\\tx5600\\tx6160\\tx6720';
const TABS = `\\tx560\\tx1120\\tx1680\\tx2240${WIDE}`;

/** One part of a format of Scrivener's own. */
export interface PartSample {
  format: string;
  part: LayoutPart;
  /** The sample's RTF, after its list of styles. */
  rtf: string;
  style: FormatStyleModel;
}

/** A style, as the format that has it holds it. */
const style = (
  name: string,
  id: string,
  type: string,
  format: string,
  fontChange?: string,
): FormatStyleModel => ({
  name,
  id,
  type,
  ...(fontChange === undefined ? {} : { fontChange }),
  format: readDocumentText(format),
});

const PART_TITLE = style(
  'Part Title',
  '1B4429E6-12A2-4060-B02B-D1F63D805AD0',
  'Para+Char',
  rtf(
    '2577',
    '\\f0\\froman\\fcharset0 TimesNewRomanPS-BoldMT;',
    `${WIDE}\\sl360\\slmult1\\pardirnatural\\qc`,
    '\\f0\\b\\fs48 \\cf0 Attributes',
  ),
  'Face+Size',
);
const PART_TITLE_SAMPLE = rtf(
  '2577',
  `${HELVETICA}\\f1\\froman\\fcharset0 TimesNewRomanPS-BoldMT;`,
  `${WIDE}\\sl360\\slmult1\\pardirnatural\\qc`,
  '\\f0\\fs24 \\cf0 <$Scr_Ps::0>\n\\f1\\b\\fs48 Attributes\n\\f0\\b0\\fs24 <!$Scr_Ps::0>',
);

/** A style with a header level, whose code stands around the style's own in a layout's sample. */
const BORDERED_TITLE = style(
  'Bordered Title',
  'A4D22FC7-6DB8-4A5F-98D4-A7BC93B8675A',
  'Para+Char',
  rtf(
    '2513',
    `${HELVETICA}\\f1\\froman\\fcharset0 Palatino-Roman;`,
    `${WIDE}\\sa200\\pardirnatural\\qc`,
    '\\f0\\fs24 \\cf0 <$Scr_H::2>\n\\f1\\fs32 Attributes\n\\f0\\fs24 <!$Scr_H::2>',
  ),
  'Size',
);
const BORDERED_TITLE_SAMPLE = rtf(
  '2513',
  `${HELVETICA}\\f1\\froman\\fcharset0 Palatino-Roman;`,
  `${WIDE}\\sa200\\pardirnatural\\qc`,
  '\\f0\\fs24 \\cf0 <$Scr_H::2><$Scr_Ps::0>\n\\f1\\fs32 Attributes\n\\f0\\fs24 <!$Scr_Ps::0><!$Scr_H::2>',
);

/** A style of the sitting's format Part Styles, with the plain sample that Scrivener gave it. */
const sittingStyle = (name: string, id: string, type: string) =>
  style(
    name,
    id,
    type,
    rtf('2908', HELVETICA, `${TABS}\\pardirnatural`, '\\f0\\fs24 \\cf0 Attributes'),
  );

/** The fonts of a sample of the sitting: the markers' and the text's. */
const PALATINO = `${HELVETICA}\\f1\\froman\\fcharset0 Palatino-Roman;`;
/** A sample of the sitting with these codes around its text. */
const sittingSample = (before: string, after: string) =>
  rtf(
    '2908',
    PALATINO,
    `${TABS}\\pardirnatural`,
    `\\f0\\fs24 \\cf0 ${before}\n\\f1\\fs26 Attributes\n\\f0\\fs24 ${after}`,
  );
const IN_PARAGRAPH = sittingSample('<$Scr_Ps::0>', '<!$Scr_Ps::0>');

const ON_SYNOPSIS = sittingStyle('On Synopsis', '077086E5-D213-8DDE-963E-FBDC3AC3EA7C', 'Para');

/** The character style that the layout Characters of the sitting has on its parts. */
export const ON_CHARACTERS = sittingStyle(
  'On Characters',
  '4B352C1E-1F2A-8AF3-9A49-837664A6657E',
  'Char',
);

/** The title and the text of the layout Characters, in the character style alone. */
export const CHARACTER_SAMPLE = sittingSample('<$Scr_Cs::0>', '<!$Scr_Cs::0>');

/** The synopsis of the layout Characters, in a style of each kind. */
export const BOTH_KINDS = {
  paragraph: ON_SYNOPSIS,
  character: ON_CHARACTERS,
  rtf: sittingSample('<$Scr_Cs::1><$Scr_Ps::0>', '<!$Scr_Ps::0><!$Scr_Cs::1>'),
};

export const PART_SAMPLES: PartSample[] = [
  { format: 'Ebook', part: 'title', rtf: BORDERED_TITLE_SAMPLE, style: BORDERED_TITLE },
  { format: 'Ebook', part: 'titlePrefix', rtf: BORDERED_TITLE_SAMPLE, style: BORDERED_TITLE },
  { format: 'Vellum-Export', part: 'title', rtf: PART_TITLE_SAMPLE, style: PART_TITLE },
  { format: 'Vellum-Export', part: 'titlePrefix', rtf: PART_TITLE_SAMPLE, style: PART_TITLE },
  {
    format: 'Vellum-Export',
    part: 'titleSuffix',
    rtf: rtf(
      '2577',
      `${HELVETICA}\\f1\\froman\\fcharset0 TimesNewRomanPS-ItalicMT;`,
      `${WIDE}\\sl360\\slmult1\\sb240\\pardirnatural\\qc`,
      '\\f0\\fs24 \\cf0 <$Scr_Ps::0>\n\\f1\\i\\fs36 Attributes\n\\f0\\i0\\fs24 <!$Scr_Ps::0>',
    ),
    style: style(
      'Part Subtitle',
      'C9E087E6-C0AB-4864-89F9-D251B83681C4',
      'Para+Char',
      rtf(
        '2577',
        '\\f0\\froman\\fcharset0 TimesNewRomanPS-ItalicMT;',
        `${WIDE}\\sl360\\slmult1\\sb240\\pardirnatural\\qc`,
        '\\f0\\i\\fs36 \\cf0 Attributes',
      ),
      'Face+Size',
    ),
  },
  {
    format: 'Ebook-Screenplay',
    part: 'text',
    rtf: rtf(
      '1404\\cocoasubrtf340',
      HELVETICA,
      `${TABS}\\pardirnatural\\qc`,
      '\\f0\\fs24 \\cf0 <$Scr_Ps::0>Attributes<!$Scr_Ps::0>',
    ),
    style: style(
      'Title Page',
      'D78F5E1A-F5A4-42C7-AE3C-A62F3ED9F040',
      'Para',
      rtf(
        '1404\\cocoasubrtf340',
        HELVETICA,
        `${TABS}\\pardirnatural\\qc`,
        '\\f0\\fs24 \\cf0 Attributes',
      ),
    ),
  },
  {
    format: 'Part Styles',
    part: 'metadata',
    rtf: IN_PARAGRAPH,
    style: sittingStyle('On Metadata', '9F86C90E-0AA5-8CD4-BAFE-D08C38A1A96F', 'Para'),
  },
  { format: 'Part Styles', part: 'synopsis', rtf: IN_PARAGRAPH, style: ON_SYNOPSIS },
  {
    format: 'Part Styles',
    part: 'notes',
    rtf: IN_PARAGRAPH,
    style: sittingStyle('On Notes', '60EDBFAD-7B51-81AA-A985-ACDA36FCC7C5', 'Para'),
  },
  {
    format: 'Part Styles',
    part: 'subtitles',
    rtf: rtf(
      '2908',
      `${HELVETICA}\\f1\\froman\\fcharset0 Palatino-Italic;`,
      `${TABS}\\pardirnatural`,
      '\\f0\\fs24 \\cf0 <$Scr_Ps::0>\n\\f1\\i\\fs26 Attributes\n\\f0\\i0\\fs24 <!$Scr_Ps::0>',
    ),
    style: sittingStyle('On Subtitles', 'F1F2C2C0-366C-8424-B3EA-21722E468418', 'Para'),
  },
];
