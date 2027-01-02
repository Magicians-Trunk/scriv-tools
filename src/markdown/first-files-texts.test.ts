import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';

const TABLE = '| a | b |\n| :----- | :----- |\n| c | d |';

/** Files that come back as they were, where a project in use writes them in a form of its own. */
const KEPT = [
  '# A\n\nx — y “q” it’s…\n',
  '# A\n\n| “a” |\n| :----- |\n| it’s |\n',
  '# A\n\n* a\n\n* b\n\n## H\n\ny\n',
  '# A\n\n> a\n\nx\n',
  '# A\n\n> a\n> \n> b\n\nx\n',
  '# A\n\nx\n\n## H\n\ny\n\n## I\n\nz\n',
  '# A\n\n> [!NOTE]\n> one\n\n> two\n\nend\n',
  '# A\n\n1. x\n\n\n## B\n',
  `# A\n\n${TABLE}\n\n\n## B\n`,
  '# A\n\n```\nc\n```\n\n\n\n## B\n',
  '# A\n\n> q\n\n\n\n## B\n',
  '# A\n\n* a\n\n* b\n\n\n\n## B\n',
  '# A\n\n* a\n    * b\n* c\n\n1. d\n2. e\n',
  '# A\n\n> a\n> b\n\nx\n',
  '[d]: x.md\n“Quoted line”\n',
  '# A\n\n* a\n\n',
  '# A\n\n* a\n    * b\n\n',
  '# A\n\n> q\n\n',
  '# A\n\n> [!NOTE]\n> a\n\n',
  '# A\n\n```\na\n```\n\n',
];

/** Files that the compile writes in a form of its own there too, which the ingest names. */
const NAMED = [
  '# A\n\n* a',
  '# A\n\n> q',
  '# A\n\n```\na\n```',
  `# A\n\n${TABLE}`,
  '# A\n\n* a\n  \n',
  '# A\n\n> q\n  \n',
  '# A\n\nOne two\nthree.\n\n* item\n  goes on\n',
  'T\n---\n\ny\n',
];

describe('the first file of a blank project', () => {
  it.each(KEPT)('comes back as it was: %j', async (text) => {
    const held = await blank({ 'a.md': text });
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual({ 'a.md': text });
    expect(classification.files[0]!.otherwise).toBeUndefined();
    expect(await again(held)).toMatchObject({ files: { 'a.md': text }, changedItems: 0 });
  });

  it.each(NAMED)('has its change named: %j', async (text) => {
    const held = await blank({ 'a.md': text });
    const { classification } = await ingested(held);
    const files = await compiled(held);
    expect(files['a.md']).not.toBe(text);
    expect(classification.files[0]!.otherwise).not.toEqual([]);
    expect(await again(held)).toMatchObject({ files, changedItems: 0 });
  });
});
