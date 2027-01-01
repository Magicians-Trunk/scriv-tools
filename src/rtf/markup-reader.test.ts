import { describe, expect, it } from 'vite-plus/test';
import { parseMarkup, parseParagraphs } from './markup-reader.ts';
import type { Run } from './rich-text.ts';

const PLAIN = {};
const BOLD = { bold: true };
/** A run of text in a formatting, plain by default. */
const run = (text: string, format: Run['format'] = PLAIN): Run => ({ text, format });

describe('parseMarkup', () => {
  it('reads style markers and placeholders, each in the formatting of its run', () => {
    expect(parseMarkup([run('<$Scr_Cs::1>'), run('<$title> words', BOLD)])).toEqual([
      {
        kind: 'style',
        scope: 'character',
        index: 1,
        closing: false,
        source: '<$Scr_Cs::1>',
        format: PLAIN,
      },
      { kind: 'placeholder', name: 'title', slashes: 0, argument: [], format: BOLD },
      { kind: 'text', text: ' words', format: BOLD },
    ]);
  });

  it('reads a footnote with its text, and the form of both its ends', () => {
    const [footnote] = parseMarkup([run('{\\Scrv_fn=note\\end_Scrv_fn}')]);
    expect(footnote).toEqual({
      kind: 'footnote',
      content: [{ kind: 'text', text: 'note', format: PLAIN }],
      open: { format: PLAIN },
      close: { format: PLAIN },
    });
  });
});

describe('parseParagraphs', () => {
  it('goes on with a footnote still open where its paragraph ends, in the next', () => {
    const [first, second] = parseParagraphs([[run('a{\\Scrv_fn=one')], [run('two\\end_Scrv_fn}')]]);
    expect(first!.at(-1)).toMatchObject({ kind: 'footnote', open: { format: PLAIN } });
    expect(first!.at(-1)).not.toHaveProperty('close');
    expect(second![0]).toMatchObject({ kind: 'footnote', close: { format: PLAIN } });
    expect(second![0]).not.toHaveProperty('open');
  });
});
