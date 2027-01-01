/** The trials of the Transformations pane. */
import { PARA, QUOTE_CLOSE, QUOTE_OPEN } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const CHANGES = 'CompileFormat/Transformations';
const PLAIN_TEXT = `${CHANGES}/PlainTextConversion`;

/** A conversion to plain text. */
const converted = (kind: string): Setup => ({
  set: { [PLAIN_TEXT]: kind, [`${PLAIN_TEXT}@State`]: 'On' },
});

export const transformationsTrials = {
  'plain-punctuation': {
    base: { text: `${QUOTE_OPEN}a${QUOTE_CLOSE}` },
    set: { [`${CHANGES}/RemoveSmartPunctuation`]: 'Yes' },
  },
  'other-quotes': {
    base: { text: String.raw`\'aba\'bb` },
    set: { [`${CHANGES}/RemoveSmartPunctuation`]: 'Yes' },
  },
  'paragraph-spacing': {
    base: { text: String.raw`\pard\sa240 one` + `${PARA}two` },
    ...converted('Para'),
  },
  'spacing-and-indents': converted('Spacing+Indents'),
  'all-whitespace': converted('All'),
  'all-whitespace-margin': converted('Script+Margin'),
  'outline-indent': {
    set: { [`${CHANGES}/OutlineIndent`]: '18.0', [`${CHANGES}/OutlineIndent@State`]: 'On' },
  },
  'superscript-ordinals': { set: { [`${CHANGES}/SuperscriptPlainOrdinals`]: 'Yes' } },
} satisfies PaneTrials;
