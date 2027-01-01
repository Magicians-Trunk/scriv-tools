import { describe, expect, it } from 'vite-plus/test';
import { BoundText } from '../rtf/bound-text.ts';
import { keptDashItems } from './dash-items.ts';

/** What the compile writes of these lines of lists in a style with a dash. */
const written = (...lines: string[]) =>
  keptDashItems(
    BoundText.join(
      lines.map((line) => BoundText.listLine(BoundText.of(line))),
      '\n',
    ),
    { listMark: '-' },
  ).text.split('\n');

describe('keptDashItems', () => {
  it.each([
    ['- --', '- \\--'],
    ['  - - -', '  - \\- -'],
    ['- ---', '- \\---'],
  ])('escapes the first dash of %j', (line, escaped) => {
    expect(written(line)).toEqual([escaped]);
  });

  it.each(['- -', '- -- a', '- a', '1. --', '-'])('leaves %j as it is', (line) => {
    expect(written(line)).toEqual([line]);
  });

  it('puts an empty line before an inner item with no words that would underline text', () => {
    expect(written('- a', '  - ', '  - b')).toEqual(['- a', '', '  - ', '  - b']);
    expect(written('1. a', '   -')).toEqual(['1. a', '', '   -']);
    expect(written('- a\n\n\tmore', '  - ')).toEqual(['- a', '', '\tmore', '', '  - ']);
  });

  it.each([
    ['beside the item above', ['- a', '- ']],
    ['under an item with no words', ['- ', '  - ']],
    ['after a deeper item', ['- a', '  - b', '- ']],
  ])('puts none %s', (_, lines) => {
    expect(written(...lines)).toEqual(lines);
  });

  it('changes nothing in a style with another mark', () => {
    const text = BoundText.listLine(BoundText.of('* --'));
    expect(keptDashItems(text)).toBe(text);
  });
});
