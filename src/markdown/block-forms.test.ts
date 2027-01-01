import { describe, expect, it } from 'vite-plus/test';
import { withPlaceholders } from './filled-forms.ts';
import type { Form } from './block-forms.ts';

/** A block of a text, from `start` to `end`, that comes in as `form`. */
const block = (text: string, start: number, end: number, form: string): Form => ({
  start,
  end,
  form,
  parts: [form],
  markdown: text.slice(start, end),
  own: text.slice(start, end),
  heading: false,
  level: 0,
  columns: 0,
  isLine: false,
  indent: 0,
  isHtml: false,
  isRaw: false,
  isQuote: false,
  apart: false,
  isChecked: false,
  texts: [text.slice(start, end)],
});

const COMPILED = 'Q\n\nx\ny g';

/** The compiled blocks: a quote, then the two blocks that a value with a line end makes. */
const WAS = [block(COMPILED, 0, 1, 'Q'), block(COMPILED, 3, 4, 'x'), block(COMPILED, 5, 8, 'y')];

describe('withPlaceholders', () => {
  it('joins the blocks that one block with a placeholder compiles to', () => {
    const written = 'Q\n\n<$t> g';
    const forms = [block(written, 0, 1, 'Q'), block(written, 3, 9, 'W')];
    const [quote, joined, ...rest] = withPlaceholders(WAS, COMPILED, forms, written);
    expect(quote).toEqual(WAS[0]);
    expect(rest).toEqual([]);
    expect(joined).toMatchObject({ start: 3, end: 8, form: 'W', markdown: 'x\ny g' });
    expect(joined!.texts).toEqual(['x', 'y g']);
    expect(joined!.filled!.text).toEqual([
      { text: '' },
      { text: '<$t>', value: 'x\ny' },
      { text: ' g' },
    ]);
  });

  it('keeps the blocks apart where their text is not the placeholder with its value', () => {
    const written = 'Q\n\n<$t> h';
    const forms = [block(written, 0, 1, 'Q'), block(written, 3, 9, 'W')];
    expect(withPlaceholders(WAS, COMPILED, forms, written)).toEqual(WAS);
  });

  it('keeps the compiled blocks where no one block takes their place', () => {
    const written = 'Q\n\n<$a>\n\n<$b>';
    const forms = [
      block(written, 0, 1, 'Q'),
      block(written, 3, 7, 'A'),
      block(written, 9, 13, 'B'),
    ];
    const three = [...WAS, block(COMPILED, 5, 8, 'z')];
    expect(withPlaceholders(three, COMPILED, forms, written)).toEqual(three);
  });
});
