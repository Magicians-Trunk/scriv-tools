import { describe, expect, it } from 'vite-plus/test';
import { frontMatter } from './front-matter.ts';

describe('frontMatter', () => {
  it('reads each top-level field of the YAML between the fence lines, and where the Markdown after them starts', () => {
    const markdown = [
      '---',
      'title: Setup',
      'order: 2',
      'draft: false',
      'summary:',
      'tags:',
      '  - one',
      'owner: { name: Ada }',
      '[complex, key]: skipped',
      '---',
      '# Setup',
      '',
    ].join('\n');
    const { fields, end, problems } = frontMatter(markdown);
    expect([...fields]).toEqual([
      ['title', 'Setup'],
      ['order', '2'],
      ['draft', 'false'],
      ['summary', ''],
      ['tags', undefined],
      ['owner', undefined],
    ]);
    expect([markdown.slice(end), problems]).toEqual(['# Setup\n', []]);
  });

  it('ends at the end of a file whose closing fence has no line break after it', () => {
    const markdown = '---\ntitle: Only\n---';
    expect(frontMatter(markdown).end).toBe(markdown.length);
  });

  it('reads no fields from front matter whose YAML does not read, and says why', () => {
    expect(frontMatter('---\ntitle: [open\n---\ntext\n')).toEqual({
      fields: new Map(),
      end: 21,
      problems: [
        'Flow sequence in block collection must be sufficiently indented and end with a ] at line 2, column 13:\n\ntitle: [open\n            ^\n',
      ],
    });
  });

  it.each([
    ['no fence at the top', '# Setup\n---\n'],
    ['no closing fence', '---\ntitle: Open\n'],
    ['an empty file', ''],
    ['a thematic break, then a heading', '---\n\nIntro\n---\n'],
    ['lines that are not YAML keys', '---\n- one\n- two\n---\n'],
    ['lines that are neither YAML nor entries', '---\nA: [b\n\nc\n---\n'],
    ['YAML that is not a map', '---\n"a: b"\n---\n'],
  ])('reads none from a file with %s', (_, markdown) => {
    expect(frontMatter(markdown)).toEqual({ fields: new Map(), end: 0, problems: [] });
  });
});
