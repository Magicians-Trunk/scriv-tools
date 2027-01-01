/** The formatting a new section layout starts with: Scrivener's own plain samples. */
import { readDocumentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import type { LayoutFormatting } from './scrformat-layouts.ts';

/** Every 560 twips, as the samples' paragraphs set their tab stops. */
const TABS = [560, 1120, 1680, 2240, 2800, 3360, 3920, 4480, 5040, 5600, 6160, 6720]
  .map((position) => `\\tx${position}`)
  .join('');

/**
 * A sample, in Scrivener's own RTF: one paragraph that reads "Attributes", in 13pt
 * Palatino-Roman. The subtitles' is italic, with `\i` on that face, as RTF before `\cocoartf1671`
 * sets it, so its font table names Palatino-Roman alone.
 */
const sample = (italic: boolean): DocumentText =>
  readDocumentText(
    '{\\rtf1\\ansi\\ansicpg1252\\cocoartf1404\\cocoasubrtf340\n' +
      '{\\fonttbl\\f0\\froman\\fcharset0 Palatino-Roman;}\n' +
      '{\\colortbl;\\red255\\green255\\blue255;}\n' +
      `\\pard${TABS}\\pardirnatural\\partightenfactor0\n\n` +
      `\\f0${italic ? '\\i' : ''}\\fs26 \\cf0 Attributes}`,
  );

/**
 * A new layout's formatting, which does not override the text's. It holds all eight samples, in the
 * order Scrivener writes them, each the plain Palatino 13pt sample, and the subtitles' italic.
 * Scrivener makes no layout from scratch: its + copies the layout selected. So this is the smallest
 * formatting that a layout of its own has: the Comic Script starter's "Comic Page" layout,
 * `Comic Script.scrformat` lines 19-68, `<Formatting Override="No">` and nothing more.
 * Scrivener.app's own `Ebook-Screenplay.scrformat` lines 10-59 hold the same samples, with
 * `FlattenIndents` added.
 */
export function newLayoutFormatting(): LayoutFormatting {
  return {
    override: false,
    title: { document: sample(false) },
    titlePrefix: { document: sample(false) },
    titleSuffix: { document: sample(false) },
    metadata: { document: sample(false) },
    synopsis: { document: sample(false) },
    notes: { document: sample(false) },
    text: { document: sample(false) },
    subtitles: { document: sample(true) },
  };
}
