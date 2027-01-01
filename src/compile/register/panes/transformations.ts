/** Scrivener's Transformations pane. */
import { noEffect, stops, warns, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const TRANSFORMATIONS = 'CompileFormat/Transformations';

export const transformations = {
  'plain-punctuation': {
    name: 'Convert "Smart" punctuation to "dumb" punctuation',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/RemoveSmartPunctuation`],
    state: written('raw-markup'),
    labels: ['Convert “smart” punctuation to "dumb" punctuation'],
  },
  'other-quotes': {
    name: 'Convert "Smart" punctuation to "dumb" punctuation, for the quotation marks of another language',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/RemoveSmartPunctuation`],
    state: warns('The compile straightens the English quotation marks only.'),
    labels: ['Convert “smart” punctuation to "dumb" punctuation'],
  },
  'paragraph-spacing': {
    name: 'Convert to plain text: Paragraph spacing',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/PlainTextConversion`, `${TRANSFORMATIONS}/PlainTextConversion@State`],
    state: written('sitting-written'),
    labels: ['Convert to plain text:'],
  },
  'spacing-and-indents': {
    name: 'Convert to plain text: Paragraph spacing and indents',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/PlainTextConversion`, `${TRANSFORMATIONS}/PlainTextConversion@State`],
    state: stops('The compile writes no spaces for indents.'),
    labels: ['Convert to plain text:'],
  },
  'all-whitespace': {
    name: 'Convert to plain text: All whitespace',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/PlainTextConversion`, `${TRANSFORMATIONS}/PlainTextConversion@State`],
    state: stops('The compile writes no spaces for indents.'),
    labels: ['Convert to plain text:'],
  },
  'all-whitespace-margin': {
    name: 'Convert to plain text: All whitespace (add a one inch margin)',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/PlainTextConversion`, `${TRANSFORMATIONS}/PlainTextConversion@State`],
    state: stops('The compile writes no spaces for indents.'),
    labels: ['Convert to plain text:'],
  },
  'outline-indent': {
    name: 'Add indent per outline level',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/OutlineIndent`, `${TRANSFORMATIONS}/OutlineIndent@State`],
    state: stops('The compile writes no spaces for indents.'),
    labels: ['Add indent per outline level:'],
  },
  'superscript-ordinals': {
    name: 'Superscript ordinals in titles, synopses & metadata',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/SuperscriptPlainOrdinals`],
    state: noEffect('Markdown keeps the letters on the line.'),
    hasField: true,
    labels: ['Superscript ordinals in titles, synopses & metadata'],
  },
  'italics-to-underlines': {
    name: 'Convert italics to underlines',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/ConvertItalicsToUnderline`],
    state: noEffect('Only rich text files read it.'),
    labels: ['Convert italics to underlines'],
  },
  'underlines-to-italics': {
    name: 'Convert underlines to italics',
    pane: 'Transformations',
    unread: [`${TRANSFORMATIONS}/ConvertUnderlineToItalics`],
    state: noEffect('Only rich text files read it.'),
    labels: ['Convert underlines to italics'],
  },
  'underline-links': {
    name: 'Underline hyperlinks',
    pane: 'Transformations',
    at: [`${TRANSFORMATIONS}/UnderlineHyperlinks`],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Underline hyperlinks'],
  },
  'color-links': {
    name: 'Color hyperlinks, and the other options for print and PDF',
    pane: 'Transformations',
    at: ['CompileFormat/PrintPDF/**'],
    unread: [
      'CompileFormat/PrintPDF/PDFUnderlineInternalLinks',
      'CompileFormat/PrintPDF/PDFColorInternalLinks',
      'CompileFormat/PrintPDF/ConvertPDFToPDFX1a',
    ],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Color hyperlinks'],
  },
} satisfies PaneEntries;
