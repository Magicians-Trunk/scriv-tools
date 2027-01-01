import { describe, expect, it } from 'vite-plus/test';
import { buildParagraph } from './paragraph.ts';
import { NO_STYLE } from './paragraph-styles.ts';
import { settingLabel } from '../compile/register/setting-stop.ts';

describe('buildParagraph', () => {
  it('stops on an included document it is handed, which only paragraphs can take', () => {
    const environment = {
      format: { codeSpanStyle: '', blockQuoteStyle: '', codeBlockStyle: '' },
      styleOf: (name: string) => ({ name, style: NO_STYLE }),
      textStyle: undefined,
    };
    const open = { paragraph: undefined, character: undefined };
    expect(() =>
      buildParagraph(
        [{ kind: 'include', paragraphs: [], source: { item: 'A' } }],
        open,
        environment,
      ),
    ).toThrow(
      `Unsupported: ${settingLabel('placeholders-pages/include-linked')}: an included document inside a footnote or link. No change to the project or its settings gets past this stop`,
    );
  });
});
