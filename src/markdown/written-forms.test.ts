import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled, fromFolder, ingested } from '../../test/ingested-folder.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare, spaced } from '../../test/round-trip.ts';

/** The formats that a file goes in and out by: GitHub's, and four that write little. */
type FormatName = 'github' | 'bare' | 'bareconv' | 'spaced' | 'spacedconv';

const HEAD = '# A\n\n';

/** What a format compiles again from a file with this text after its title, and what the review says. */
async function tripIn(format: FormatName, text: string) {
  const file = HEAD + text;
  if (format === 'github') {
    const held = await blank({ 'a.md': file });
    const { classification } = await ingested(held);
    const { otherwise = [] } = classification.files[0]!;
    return { again: (await compiled(held))['a.md'], otherwise };
  }
  const { again, otherwise } = await ingestTrip(
    format.startsWith('bare') ? bare : spaced,
    file,
    format.endsWith('conv') ? converting : undefined,
  );
  return { again, otherwise };
}

describe('the blocks of a file that the compile writes in a form of its own', () => {
  it.each<[format: FormatName, text: string, now: string, said: string[]]>([
    [
      'github',
      '- a\n- b\n',
      '* a\n* b\n',
      ['The compile writes the mark or the indent of 2 list lines otherwise, the first on line 3.'],
    ],
    [
      'github',
      '* a\n  more\n* b\n',
      '* a more\n* b\n',
      ['The compile joins 1 wrapped line to the line before, the first on line 4.'],
    ],
    [
      'github',
      '1. a\n   * b\n',
      '1. a\n    * b\n',
      ['The compile writes the mark or the indent of 1 list line otherwise, the first on line 4.'],
    ],
    [
      'github',
      '1. a\n1. b\n',
      '1. a\n2. b\n',
      ['The compile writes the mark or the indent of 1 list line otherwise, the first on line 4.'],
    ],
    [
      'github',
      '*\n* b\n',
      '* \n* b\n',
      ['The compile writes the mark or the indent of 1 list line otherwise, the first on line 3.'],
    ],
    [
      'bare',
      '* a\n\n* b',
      '* a\n* b',
      ['The compile leaves out the empty lines between the items of 1 list, the first on line 3.'],
    ],
    [
      'github',
      '> a\n\nx',
      '> a\n> \nx',
      ["The compile writes a quote's mark on 1 empty line after quotes, the first on line 4."],
    ],
    [
      'bare',
      '> a\nb',
      '> a\n> b',
      ["The compile writes a quote's mark on 1 line of quotes, the first on line 4."],
    ],
    [
      'github',
      '> a\n> b\n\nx',
      '> a b\n> \nx',
      [
        "The compile writes a quote's mark on 1 empty line after quotes, the first on line 5.",
        'The compile joins 1 wrapped line to the line before, the first on line 4.',
      ],
    ],
    [
      'github',
      '> [!NOTE]\n> **a\n> b**\n\nx',
      '> [!NOTE]\n> **a b**\n\nx',
      ['The compile joins 1 wrapped line to the line before, the first on line 5.'],
    ],
    [
      'github',
      '>a\n>\n>  b\n\nx',
      '> a\n> \n> b\n> \nx',
      [
        "The compile writes a quote's mark on 1 empty line after quotes, the first on line 6.",
        'The compile writes one space after 3 quote marks, the first on line 3.',
      ],
    ],
    [
      'bareconv',
      '> a\n> b',
      '> a\n>\n> b',
      ['The compile writes an empty line more before 1 line of quotes, the first on line 4.'],
    ],
    [
      'bareconv',
      '> a\n> \n> b',
      '> a\n>\n> b',
      ['The compile writes no space after 1 quote mark on an empty line, the first on line 4.'],
    ],
    [
      'github',
      'x\n\n## H\n\ny\n\n## I\n\nz',
      'x\n\n\n## H\n\ny\n\n\n## I\n\nz',
      ['The compile writes an empty line more before 2 sections, the first on line 5.'],
    ],
    [
      'github',
      '* a\n\n* b\n\n## H\n\ny',
      '* a\n\n* b\n\n\n## H\n\ny',
      ['The compile writes an empty line more before 1 section, the first on line 7.'],
    ],
    [
      'github',
      'x\n* a\n',
      'x\n\n* a\n',
      ['The compile writes empty lines more before 1 block, the first on line 4.'],
    ],
    [
      'bare',
      'x\n\ny',
      'x\ny',
      ['The compile leaves out empty lines before 1 block, the first on line 5.'],
    ],
    [
      'spaced',
      '## B\n\n\nx',
      '## B\n\nx',
      ['The compile leaves out empty lines before 1 block, the first on line 6.'],
    ],
    [
      'spaced',
      '## B\n\n\n### C\n\nx',
      '## B\n\n### C\n\nx',
      ['The compile leaves out empty lines before 1 block, the first on line 6.'],
    ],
    [
      'bareconv',
      'x\n\n\ny',
      'x\n\ny',
      ['The compile leaves out empty lines before 1 block, the first on line 6.'],
    ],
    [
      'bareconv',
      '[x](https://a.example "t")\n\n---',
      '[x](https://a.example "t")\n---',
      ['The compile leaves out empty lines before 1 block, the first on line 5.'],
    ],
    [
      'github',
      'x\n```\nc\n```\ny',
      'x\n```\nc\n```\n\ny',
      ['The compile writes empty lines more before 1 block, the first on line 7.'],
    ],
    [
      'github',
      'x[^cf1]\n\n[^cf1]: n\n\ny',
      'x[^cf1]\n\ny\n\n[^cf1]: n\n',
      [
        'The compile writes empty lines more before 1 block, the first on line 5.',
        'The compile moves 1 footnote to the end of the text, the first on line 5.',
        'The compile ends the file in a line break that the file does not have.',
      ],
    ],
  ])('are named in %s for %j', async (format, text, now, said) => {
    expect(await tripIn(format, text)).toEqual({ again: HEAD + now, otherwise: said });
  });

  it.each<[format: FormatName, text: string]>([
    ['github', '* a\n    * b\n* c\n'],
    ['github', '* a\n\n* b'],
    ['github', '> [!NOTE]\n> a\n> b\n\nx'],
    ['spacedconv', '> a\n> \n> b\n'],
    ['spacedconv', '> a\n\nx'],
    ['github', 'x\n\n\n## H\n\ny'],
    ['github', '* \n\n## H\n\ny'],
    ['spaced', 'x\n\n## H\n\ny'],
    ['spaced', '## B\n\n### C\n\nx'],
    ['bareconv', 'x\n\ny'],
    ['bareconv', '> a\n>\n> b'],
    ['bareconv', '# B #'],
    ['bareconv', '# a\\_b *c* &amp;'],
    ['bare', '> a\n\n> b'],
    ['bare', '<b>x</b>\n\n* a'],
    ['spaced', '| a |\n| :----- |\n| b |\n\n1. n'],
    ['github', '> [!NOTE]\n> a\n\nx\n\n---\n\ny'],
    ['github', 'x[^cf1]\n\n* a\n\n[^cf1]: n\n'],
    ['github', '* a\n\n\nx'],
    ['github', '* a\n\n1. b\n'],
    ['spaced', '> a\n> b\n\nx'],
  ])('are not named in %s for %j, which it writes as it stands', async (format, text) => {
    expect(await tripIn(format, text)).toEqual({ again: HEAD + text, otherwise: [] });
  });

  it('are named for a list right before the footnotes, where its style ends in a break', async () => {
    const held = await fromFolder({ 'a.md': `${HEAD}x[^cf1]\n\n* a\n\n[^cf1]: n\n` });
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual({ 'a.md': `${HEAD}x[^cf1]\n\n* a\n\n\n[^cf1]: n\n` });
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile writes empty lines more before 1 block, the first on line 7.',
    ]);
  });

  it('count their first line from the start of the file, past its front matter', async () => {
    const held = await blank({ 'a.md': '---\ntitle: x\n---\n\n# A\n\n- a\n' });
    const { classification } = await ingested(held);
    expect(classification.files[0]!.otherwise).toContain(
      'The compile writes the mark or the indent of 1 list line otherwise, the first on line 7.',
    );
  });
});

describe('the marks in a block that the compile writes in a form of its own', () => {
  it.each<[format: FormatName, text: string, now: string, said: string[]]>([
    [
      'github',
      'T\n---\n\ny',
      '\n## T\n\ny',
      [
        'The compile writes an empty line more before 1 section, the first on line 3.',
        'The compile writes the marks of 1 heading otherwise, the first on line 3.',
      ],
    ],
    [
      'github',
      'x\n\n\n##  H\n\ny',
      'x\n\n\n## H\n\ny',
      ['The compile writes the marks of 1 heading otherwise, the first on line 6.'],
    ],
    [
      'spaced',
      'T\n===\n',
      '# T\n',
      ['The compile writes the marks of 1 heading otherwise, the first on line 3.'],
    ],
    [
      'spaced',
      '### C\n',
      '## C\n',
      ['The compile writes 1 heading at another level, the first on line 3.'],
    ],
    [
      'github',
      '| a |\n| --- |\n| b |\n',
      '| a |\n| :----- |\n| b |\n',
      ['The compile writes 1 table row with other spaces or dashes, the first on line 4.'],
    ],
    [
      'github',
      '|a|\n| :----- |\n| b |\n',
      '| a |\n| :----- |\n| b |\n',
      ['The compile writes 1 table row with other spaces or dashes, the first on line 3.'],
    ],
    [
      'bareconv',
      '| a |\n| :----- |\n| `b ` |',
      '| a |\n| :----- |\n| `b`  |',
      ['The compile writes 1 table row with other spaces or dashes, the first on line 5.'],
    ],
    [
      'github',
      '~~~\nc\n~~~\n',
      '```\nc\n```\n',
      ['The compile writes the fence of 1 code block otherwise, the first on line 3.'],
    ],
    [
      'github',
      '    c\n',
      '```\nc\n```\n',
      ['The compile writes the fence of 1 code block otherwise, the first on line 3.'],
    ],
    [
      'github',
      '_a_ and __b__',
      '*a* and **b**',
      ['The compile writes other marks for 2 bold or italic texts, the first on line 3.'],
    ],
    [
      'bare',
      '*a* x',
      'a x',
      ['The compile leaves out the marks of 1 bold or italic text, the first on line 3.'],
    ],
    [
      'bareconv',
      '_a_ x',
      '*a* x',
      ['The compile writes other marks for 1 bold or italic text, the first on line 3.'],
    ],
    [
      'github',
      '<http://x.y>',
      '[http://x.y](http://x.y)',
      ['The compile writes 1 link in another form, the first on line 3.'],
    ],
    [
      'bare',
      '[l](http://x.y)',
      'l',
      ['The compile leaves out the address of 1 link, the first on line 3.'],
    ],
    [
      'github',
      '[l]\n\n[l]: http://x.y\n',
      '[l](http://x.y)\n\n[l]: http://x.y\n',
      ['The compile writes 1 link in another form, the first on line 3.'],
    ],
    [
      'bare',
      '[l]\n\n[l]: http://x.y',
      'l\n\n[l]: http://x.y',
      ['The compile leaves out the address of 1 link, the first on line 3.'],
    ],
    [
      'bareconv',
      'a_b',
      'a\\_b',
      ['The compile writes a backslash before marks in 1 text, the first on line 3.'],
    ],
    [
      'github',
      'a \nb',
      'a b',
      ['The compile joins 1 wrapped line to the line before, the first on line 4.'],
    ],
    [
      'github',
      ' a',
      'a',
      ['The compile cuts the spaces at the start or the end of 1 line, the first on line 3.'],
    ],
    [
      'github',
      'x[^1]\n\n\n[^1]: n\n',
      'x[^cf1]\n\n\n[^cf1]: n\n',
      ['The compile gives 1 footnote a label of its own, the first on line 6.'],
    ],
  ])('are named in %s for %j', async (format, text, now, said) => {
    expect(await tripIn(format, text)).toEqual({ again: HEAD + now, otherwise: said });
  });

  it.each<[format: FormatName, text: string]>([
    ['spaced', '##  H\n'],
    ['bareconv', '# B'],
    ['spaced', '## B\n\n### C\n\n## D\n'],
    ['github', '| a |\n| :----- |\n| b |\n'],
    ['github', '```js\nc\n```\n'],
    ['github', '*a* and **b**'],
    ['github', 'x[^cf1]\n\n[^cf1]: n\n'],
    ['github', 'x[^cf1]\n\n\n[^cf1]: n\n'],
    ['bareconv', '*a* x'],
    ['github', '[l](http://x.y)'],
    ['bareconv', 'ab'],
    ['bare', 'a_b'],
    ['github', 'a  \nb'],
  ])('are not named in %s for %j, which it writes as it stands', async (format, text) => {
    expect(await tripIn(format, text)).toEqual({ again: HEAD + text, otherwise: [] });
  });
});
