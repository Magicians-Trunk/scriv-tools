import { describe, expect, it } from 'vite-plus/test';
import type { Edit } from './bound-edits.ts';
import type { Mark } from './bound-marks.ts';
import { BoundText } from './bound-text.ts';

/** The text with each bound range in brackets, tagged with its item, and each cell in braces. */
function show({ text, marks }: BoundText) {
  let shown = text;
  for (const mark of marks.toSorted((a, b) => b.start - a.start || a.end - b.end)) {
    const [open, close] = 'item' in mark ? ['[', `|${mark.item}]`] : ['{', '}'];
    shown = `${shown.slice(0, mark.start)}${open}${shown.slice(mark.start, mark.end)}${close}${shown.slice(mark.end)}`;
  }
  return shown;
}

describe('BoundText', () => {
  it('joins parts, moving their marks along', () => {
    const joined = BoundText.join(
      [
        'a ',
        BoundText.bound('<$title>', 'X'),
        BoundText.bound('', 'Y'),
        BoundText.trimmed('c', 'start'),
      ],
      '-',
    );
    expect(show(joined)).toBe('a -[<$title>|X]--{c}');
    expect(joined.itemAt(3, 11)).toBe('X');
    expect(joined.itemAt(2, 11)).toBeUndefined();
    expect(joined.isPartlyBound(2, 11)).toBe(true);
    expect(joined.isPartlyBound(3, 11)).toBe(false);
    expect(joined.isPartlyBound(0, 2)).toBe(false);
  });

  it('keeps marks through edits, an edit taking those of the first character it replaces', () => {
    const text = BoundText.join([
      'xx ',
      BoundText.bound('<$a', 'A'),
      '> yy ',
      BoundText.bound('b', 'B'),
    ]);
    const replaced = text.replace(/<\$a>/g, () => '<$long>').replace(/x/g, () => 'zz');
    expect(show(replaced)).toBe('zzzz [<$long>|A] yy [b|B]');
    expect(text.replace(/q/g, () => 'w')).toBe(text);
    expect(show(text.replace(/x <\$/g, () => '-'))).toBe('x-[a|A]> yy [b|B]');
    expect(show(BoundText.of('ab').replace(/a/g, () => 'c'))).toBe('cb');
    expect(show(BoundText.bound('abc', 'Q').replace(/b/g, () => 'XY'))).toBe('[aXYc|Q]');
    expect(show(text.replace(/<\$a/g, () => ''))).toBe('xx > yy [b|B]');
    expect(show(text.replace(/x(?= )|(?=y)/g, () => ''))).toBe('x [<$a|A]> yy [b|B]');
  });

  it("gives each item's sections in order, an empty one keeping its place through edits", () => {
    const text = BoundText.join([
      BoundText.section(BoundText.of('one'), 'A'),
      ' ',
      BoundText.section(BoundText.of(''), 'E'),
      BoundText.section(BoundText.of('note'), 'A'),
    ]).edit([{ start: 0, end: 3, text: 'first' }]);
    expect(text.sections()).toEqual(
      new Map([
        ['A', ['first', 'note']],
        ['E', ['']],
      ]),
    );
  });

  it('keeps the place of each mark that has no text, and lands one inside an edit after it', () => {
    const place = { start: 2, end: 2 };
    const marks: Mark[] = [
      { kind: 'struck', edge: 'open', ...place },
      { kind: 'include', of: { item: 'A' }, edge: 'open', ...place },
      { kind: 'paragraph-place', at: 'start', ...place },
      { kind: 'line-start', ...place },
      { kind: 'link', link: 'A', edge: 'open', plain: true, ...place },
    ];
    const text = new BoundText('abcd', marks);
    const placesAfter = (edit: Edit) =>
      text.edit([edit]).marks.map(({ start, end }) => [start, end]);
    const each = (at: number) => marks.map(() => [at, at]);
    expect(placesAfter({ start: 0, end: 1, text: 'xyz' })).toEqual(each(4));
    expect(placesAfter({ start: 3, end: 4, text: '' })).toEqual(each(2));
    expect(placesAfter({ start: 2, end: 3, text: 'xyz' })).toEqual(each(2));
    expect(placesAfter({ start: 0, end: 4, text: 'x' })).toEqual(each(1));
    expect(placesAfter({ start: 1, end: 3, text: '' })).toEqual(each(1));
  });

  it('finishes each trimmed range trimmed at its side', () => {
    const table = BoundText.join([
      '| ',
      BoundText.trimmed('  a ', 'start'),
      ' | ',
      BoundText.trimmed('b', 'start'),
      ' |',
    ]);
    expect(table.finish().text).toBe('| a  | b |');
    expect(
      BoundText.join([
        BoundText.trimmed(BoundText.bound(' z ', 'Z'), 'end'),
        '|',
        BoundText.trimmed('\n y \n', 'both'),
      ]).finish().text,
    ).toBe(' z|y');
  });

  it('finishes a trimmed range inside another before the one around it', () => {
    const inner = BoundText.trimmed(' a ', 'both');
    expect(BoundText.trimmed(BoundText.join([inner, ' b  ']), 'end').finish().text).toBe('a b');
  });

  it('counts the line breaks after a list that ends the text', () => {
    const list = BoundText.listLine(BoundText.of('* a'));
    expect(BoundText.join([list, '\n\n']).breaksAfterList()).toBe(2);
    expect(BoundText.join([list, '\nb']).breaksAfterList()).toBeUndefined();
    expect(BoundText.of('a\n').breaksAfterList()).toBeUndefined();
  });

  it("gives the case of a title's prefix or suffix, but not the title's own", () => {
    const heading = BoundText.join([
      BoundText.headingPart(BoundText.of('Part '), 'A', 'prefix', { letters: 'Lowercase' }),
      BoundText.headingPart(BoundText.of('TITLE'), 'A', 'title', { letters: 'Uppercase' }),
    ]);
    expect(heading.lettersAt(0, 4)).toBe('Lowercase');
    expect(heading.lettersAt(5, 10)).toBeUndefined();
  });
});
