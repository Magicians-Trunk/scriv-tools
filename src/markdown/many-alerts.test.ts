import { describe, expect, it, vi } from 'vite-plus/test';
import { blank, ingested } from '../../test/ingested-folder.ts';
import { markdownTree } from './markdown-tree.ts';

vi.mock(import('./markdown-tree.ts'), async (original) => {
  const actual = await original();
  return { ...actual, markdownTree: vi.fn<typeof actual.markdownTree>(actual.markdownTree) };
});

/** A file of this many alerts. */
const alerts = (count: number) =>
  `# A\n\n${Array.from({ length: count }, () => '> [!NOTE]\n> one\n').join('\n')}`;

/** How many characters of Markdown the ingest of a text parses, for each character of the text. */
async function parsedFor(text: string): Promise<number> {
  vi.mocked(markdownTree).mockClear();
  await ingested(await blank({ 'a.md': text }));
  const read = vi.mocked(markdownTree).mock.calls.reduce((sum, [body]) => sum + body.length, 0);
  return read / text.length;
}

describe('a file of many alerts', () => {
  it('is parsed no more times for each character than a file of a few', async () => {
    const few = await parsedFor(alerts(10));
    expect(await parsedFor(alerts(80))).toBeLessThan(few * 1.5);
  });

  it('keeps a link in an alert that a definition elsewhere gives its address', async () => {
    const text = '# A\n\n> [!NOTE]\n> see [l]\n\n[l]: http://x.y\n';
    const { classification } = await ingested(await blank({ 'a.md': text }));
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile writes 1 link in another form, the first on line 4.',
    ]);
  });
});
