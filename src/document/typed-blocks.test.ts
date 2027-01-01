import { describe, expect, it } from 'vite-plus/test';
import { compileProject, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import { splitBlocks } from './typed-blocks.ts';

const everywhere = () => true;

/** An empty line on each side of a block of three lines. */
const besideBlock = (line: number) => line === 1 || line === 4;

describe('splitBlocks', () => {
  it.each([
    ['a typed table', ['x', '| a | b |', '|---|:-:|', '| 1 | 2 |', 'y']],
    ['a typed table', ['a | b', '- | -']],
    ['a typed code fence', ['```js', 'one', '', 'two', '```', 'x']],
    ['a typed code fence', ['~~~', 'not closed']],
    ['typed front matter', ['---', 'name: x', 'd: y', '---', 'Text']],
  ])('names %s that an empty line splits', (kind, typed) => {
    expect(splitBlocks(typed, everywhere)).toEqual([kind]);
    expect(splitBlocks(typed, () => false)).toEqual([]);
  });

  it('names each block, and reads on past the end of one', () => {
    const table = ['| a |', '| - |'];
    expect(splitBlocks([...table, 'x', '~~~~', '~~~', '~~~~', ...table], everywhere)).toEqual([
      'a typed table',
      'a typed code fence',
      'a typed table',
    ]);
  });

  it('names none for an empty line beside a block', () => {
    expect(splitBlocks(['x', '| a |', '| - |', '| 1 |', 'y'], besideBlock)).toEqual([]);
  });

  it.each([
    ['a rule', ['---', 'x', '---']],
    ['a rule alone', ['---']],
    ['a rule before a field', ['---', 'name: x']],
    ['a rule under a word', ['a | b', '---']],
    ['a code span', ['```a```', 'b']],
    ['a last fence', ['x', '~~~']],
    ['a table with no first row', ['a', '| - |', '| b |']],
  ])('reads no block in %s', (_, typed) => {
    expect(splitBlocks(typed, everywhere)).toEqual([]);
  });
});

const TABLE = `| a | b |${PARA}|---|---|${PARA}| 1 | 2 |`;

/** The warnings of a compile that converts rich text, by the setting that each one names. */
async function warned(text: string, doNotEscape: boolean): Promise<CompileWarning[]> {
  const warnings: CompileWarning[] = [];
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'Alpha', text }],
    format: titled(false),
    compile: ({ projectSettings: { options } }) => {
      options.convertRichTextToMmd = { convert: true, doNotEscape };
    },
  });
  await compileProject(project, { onWarning: (warning) => void warnings.push(warning) });
  return warnings.filter(({ setting }) => setting?.id === 'text-to-markdown/split-markup');
}

describe('a typed block of Markdown in a compile of rich text', () => {
  it('warns, names the document and says to mark the block as raw markup', async () => {
    const [warning, ...others] = await warned(TABLE, true);
    expect(others).toEqual([]);
    expect(warning!.message).toContain('Mark the block as raw markup');
    expect(warning!.message).toContain('It is in a typed table, in "Alpha".');
  });

  it('gives no warning for escaped marks, which make no block, or for paragraphs with one between', async () => {
    expect(await warned(TABLE, false)).toEqual([]);
    expect(await warned(TABLE.replaceAll(PARA, `${PARA}${PARA}`), true)).toEqual([]);
  });
});
