import { describe, expect, it } from 'vite-plus/test';
import { compiled, fromFolder, ingested } from '../../test/ingested-folder.ts';

const TABLE = '| A |\n| :----- |\n| b |';

describe('a section of a new file that ends in a table', () => {
  const FILE = `One.\n\n${TABLE}\n\n### Two\n\nWords.\n`;

  it.each([
    [
      'as Scrivener writes it, with an empty line more, which a line names',
      undefined,
      FILE.replace('\n\n### Two', '\n\n\n### Two'),
      ['The compile writes an empty line more before 1 section, the first on line 7.'],
    ],
    [
      'with its own lines where the Markdown style sets tables apart',
      { tablesApart: true },
      FILE,
      undefined,
    ],
  ])('comes back %s', async (_, style, now, otherwise) => {
    const project = { ...(await fromFolder({ 'a.md': FILE })), ...(style && { style }) };
    const { classification } = await ingested(project);
    expect((await compiled(project))['a.md']).toBe(now);
    expect(classification.files[0]!.otherwise).toEqual(otherwise);
  });
});
