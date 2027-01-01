import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare } from '../../test/round-trip.ts';

describe('a code span that the compile writes otherwise', () => {
  it('stays as typed in a format that escapes nothing', async () => {
    const spans = ['`x `', '`| ` b', '` x ` b', '`` a`b ``', '`one\ntwo`', '**`x `** b', '`x`'];
    const files = Object.fromEntries(
      spans.map((span, at) => [`${at}.md`, `# Alpha\n\na ${span}\n`]),
    );
    const held = await blank(files);
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual({ ...files, '4.md': '# Alpha\n\na `one two`\n' });
    const codes = classification.files.map(({ constructs, otherwise }) => [
      constructs.filter(({ kind }) => kind === 'inlineCode').length,
      otherwise,
    ]);
    expect(codes).toEqual(
      spans.map((span) => [
        ['`x`', '`one\ntwo`'].includes(span) ? 1 : 0,
        span.includes('\n')
          ? ['The compile joins 1 wrapped line to the line before, the first on line 4.']
          : undefined,
      ]),
    );
  });

  it('is named in a format that escapes the marks of text', async () => {
    const { again, otherwise, paragraphs } = await ingestTrip(
      bare,
      '# Alpha\n\na `x ` b',
      converting,
    );
    expect(again).toBe('# Alpha\n\na `x`  b');
    expect(paragraphs).toEqual([[undefined, 'a x  b']]);
    expect(otherwise).toEqual([
      'Line 3: the compile writes the code span `x ` with other spaces or backticks.',
    ]);
  });
});
