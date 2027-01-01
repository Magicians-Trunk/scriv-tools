/** What an ingest says of the whitespace that Remove trailing whitespace from documents cuts. */
import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';
import type { Project } from '../project/project.ts';

const GRID = '| a | b |\n| :----- | :----- |\n| c | d |';
const RAW_GRID = GRID.replace('c', '[c](https://a.example "t")');
const QUOTED = `> ${GRID.replaceAll('\n', '\n> ')}`;

/** Turns the option on. */
function trims({ compileSettings }: Project): void {
  compileSettings!.projectSettings.options.removeTrailingWhitespace = true;
}

/** What the ingest of a file leaves out, and the text that the file then compiles to. */
async function taken(text: string, change?: (project: Project) => void) {
  const project = await blank({ 'a.md': text }, change);
  const { result } = await ingested(project);
  return { left: result.leftOut, text: (await compiled(project))['a.md'] };
}

const cutAfter = (words: string) =>
  `a.md: the compile leaves out the whitespace after ${JSON.stringify(words)}, since Remove trailing whitespace from documents is on.`;

describe('an ingest into a project that removes trailing whitespace', () => {
  it.each([
    [
      'a table that is raw markup',
      `# A\n\n${RAW_GRID}\n\n`,
      ['| [c](https://a.example "t") | d |'],
    ],
    ['a quoted table', `# A\n\n${QUOTED}\n\n`, ['> | c | d |']],
    ['a fence with empty lines in it', '# A\n\n```\ncode\n\n\n```\n\n', ['```']],
    ['spaces', '# A\n\none  \n\n## B\n\ntwo  \n', ['one', 'two']],
  ])('names the end of a file or a section that is %s', async (_, text, words) => {
    const whole = await taken(text);
    const cut = await taken(text, trims);
    expect([whole.left, cut.left]).toEqual([[], words.map(cutAfter)]);
    expect(cut.text).not.toBe(whole.text);
  });

  it('names no list that ends in an item with no text', async () => {
    const text = '# A\n\n* a\n* \n\n# B\n\ny\n';
    expect((await taken(text, trims)).left).toEqual([]);
  });

  it('names a text of whitespace alone', async () => {
    expect((await taken('\u00A0\n', trims)).left).toEqual([
      'a.md: the compile leaves out a text of whitespace alone, since Remove trailing whitespace from documents is on.',
    ]);
  });

  it.each([
    '# A\n\none\n',
    '# A\n\n```\ncode\n```\n',
    '# A\n\none\n\n## B\n\ntwo\n',
    `# A\n\n${GRID}\n`,
    `# A\n\n${GRID}\n\n${GRID}\n`,
    `# A\n\n${QUOTED}\n`,
    '# A\n\n```\ncode\n\n\n```\n',
  ])('names nothing where the compile of %j cuts nothing', async (text) => {
    expect(await taken(text, trims)).toEqual({ left: [], text: (await taken(text)).text });
  });
});
