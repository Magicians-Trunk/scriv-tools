import { describe, expect, it } from 'vite-plus/test';
import { PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { GRID, markdown } from '../../test/table-edits.ts';

const TABLE = '| a | b |\n| - | - |\n| c | d |';

/** Item A's paragraphs, each block set apart from the next by an empty one. */
const spaced = (...blocks: string[]) => `${PLAIN}${blocks.join(`${PARA}${PARA}`)}`;

/** The words of each paragraph after an edit, with a table's cells between bars. */
async function wordsAfter(text: string, change: (written: string) => string) {
  const { read } = await markdown(text, change);
  return read
    .map(({ text: pieces, cell }) => {
      const words = pieces.map((piece) => piece.text).join('');
      return cell === undefined ? words : `|${words}|`;
    })
    .join('/');
}

describe('a table that takes the place of a block', () => {
  it('keeps its cells together where empty paragraphs set the blocks apart', async () => {
    const words = await wordsAfter(spaced('One.', 'X.', 'Two.'), (text) =>
      text.replace('X.', TABLE),
    );
    expect(words).toBe('One.//|a|/|b|/|c|/|d|//Two.');
  });

  it('takes the place of two paragraphs, with the empty one between them', async () => {
    const words = await wordsAfter(spaced('One.', 'X.', 'Y.', 'Two.'), (text) =>
      text.replace(/X\.\s+Y\./, TABLE),
    );
    expect(words).toBe('One.//|a|/|b|/|c|/|d|//Two.');
  });

  it('keeps the new rows of a table with it', async () => {
    const words = await wordsAfter(`${PLAIN}One.${PARA}${PARA}${GRID}${PLAIN}${PARA}Two.`, (text) =>
      text.replace('| low | end |', '| low | end |\n| new | row |'),
    );
    expect(words).toBe('One.//|head|/|more|/|left|/|right|/|low|/|end|/|new|/|row|//Two.');
  });

  it('makes one table of two that join', async () => {
    const two = table([[{ text: 'x' }, { text: 'y' }]]);
    const words = await wordsAfter(
      `${PLAIN}One.${PARA}${GRID}${PLAIN}${PARA}${two}${PLAIN}${PARA}Two.`,
      (text) => text.replace(/(low \| end \|)\s+(\| x \| y \|)\n\| - \| - \|/, '$1\n$2'),
    );
    expect(words).toBe('One./|head|/|more|/|left|/|right|/|low|/|end|/|x|/|y|//Two.');
  });
});

describe('a paragraph that takes the place of a table', () => {
  it('leaves the empty paragraphs around it', async () => {
    const words = await wordsAfter(`${PLAIN}One.${PARA}${PARA}${GRID}${PLAIN}${PARA}Two.`, (text) =>
      text.replace(/\| head[^]*end \|/, 'X.'),
    );
    expect(words).toBe('One.//X.//Two.');
  });

  it('goes with one empty paragraph where nothing comes in its place', async () => {
    const words = await wordsAfter(`${PLAIN}One.${PARA}${PARA}${GRID}${PLAIN}${PARA}Two.`, (text) =>
      text.replace(/\| head[^]*end \|\n\n/, ''),
    );
    expect(words).toBe('One.//Two.');
  });
});
