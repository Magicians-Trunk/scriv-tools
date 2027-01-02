import { describe, expect, it } from 'vite-plus/test';
import { compiled, converting, fromFolder, ingested, inUse } from '../../test/ingested-folder.ts';

/** What the ingest of a file into a project from its folder says, and the file after a compile. */
async function thereAndBack(texts: Record<string, string>) {
  const project = await fromFolder(texts);
  const { classification, result } = await ingested(project);
  const otherwise = classification.files.flatMap((each) => each.otherwise ?? []);
  return { back: await compiled(project), otherwise, leftOut: result.leftOut };
}

/** What comes back of one file, and what the ingest says of it. */
async function ofFile(text: string) {
  const { back, otherwise } = await thereAndBack({ 'a.md': text });
  return { now: back['a.md'], otherwise };
}

const CODE = '```ts\nconst a = 1;\n```';
const TABLE = '| A |\n| :----- |\n| b |';
const FRONT = '---\ntitle: One\n---\n';

/** The files of each kind of repository, in the Markdown that a project holds as it is. */
const REPOSITORIES: Record<string, Record<string, string>> = {
  'a library of one page': {
    'README.md': `# Kettle\n\nIt boils "water" — slowly…\n\n## Install\n\n${CODE}\n\n## Use\n\n1. Fill it.\n2. Wait.\n`,
    'CHANGELOG.md':
      '# Changes\n\n## 1.1.0\n\n* It whistles.\n* It stops.\n\n## 1.0.0\n\n* It boils.\n',
  },
  'a site of documents': {
    'README.md': '# Guide\n\nStart at [the setup](docs/setup.md).\n',
    'docs/setup.md': `${FRONT}\n# Setup\n\n> Read this first.\n\nThen go on.\n`,
    'docs/api/calls.md': `${FRONT}# Calls\n\nSet \`call_name\` or call_name.\n\n### Deep\n\n${CODE}\n`,
  },
  'a repository of many packages': {
    'README.md': '# Ship\n\n* [Sail](packages/sail/README.md)\n* [Mast](packages/mast/README.md)\n',
    'packages/sail/README.md':
      '# Sail\n\n**Bold** and *italic* words.\n\n\n## After two lines\n\nText.\n',
    'packages/mast/README.md':
      '# Mast\n\n<p align="center">Mast</p>\n\n* One\n    * Two\n\n## Next\n\nEnd.\n',
  },
  'files with no heading': {
    'notes.md': 'Only a line.\n',
    'front.md': `${FRONT}\nText after front matter.\n`,
    'list.md': '* One\n* Two\n',
  },
};

/** What comes back of one file in a project that converts rich text to Markdown. */
async function converted(text: string) {
  const project = await fromFolder({ 'a.md': text }, converting);
  const { classification } = await ingested(project);
  return {
    now: (await compiled(project))['a.md'],
    otherwise: classification.files[0]!.otherwise,
  };
}

/** What comes back of one file in a project in use, whose format stays as it is. */
async function inUsed(text: string) {
  const project = await inUse({ 'a.md': text });
  const { classification } = await ingested(project);
  return {
    now: (await compiled(project))['a.md'],
    otherwise: classification.files[0]!.otherwise,
  };
}

describe('keepFileLines', () => {
  it.each(Object.entries(REPOSITORIES))('gives back each file of %s', async (_, texts) => {
    const { back, otherwise, leftOut } = await thereAndBack(texts);
    expect(back).toEqual(texts);
    expect(otherwise).toEqual([]);
    expect(leftOut).toEqual([]);
  });

  it('keeps a number right under a bullet', async () => {
    const now = '# T\n\n* a\n1. b\n';
    expect(await ofFile(now)).toEqual({ now, otherwise: [] });
  });

  it('leaves a project that starts another way as it was', async () => {
    const text = '# T\n\nfoo\n\n## B\n\nbar\n';
    const project = await inUse({ 'a.md': text });
    const { classification } = await ingested(project);
    expect((await compiled(project))['a.md']).toBe('# T\n\nfoo\n\n\n## B\n\nbar\n');
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile writes an empty line more before 1 section, the first on line 5.',
    ]);
  });

  it.each([
    '# T\n\n\n\n## B\n',
    '# T\n\ntext\n## B\n',
    '# T\n\n* a\n\n\n## B\n',
    '# T\n\n> a\n\n## B\n',
    '# T\n\n> a\n> \n> b\n\ntext\n',
    '# T\n\n\u00A0\u00A0text\n\n&nbsp;more\n',
    `# T\n\n${CODE}\n\n\n## B\n`,
    `# T\n\n${TABLE}\n\n\n## B\n`,
    `# T\n\n${TABLE}\n`,
    `# T\n\n${TABLE}\n\n`,
    `${TABLE}\n`,
    `${FRONT}\n* text\n`,
    `${FRONT}\n\n# T\n\ntext\n`,
    FRONT,
    '# T\n\nfoo\n\n\n',
    '# T\n\n<p>\n\n\n## B\n',
    '# T\n\n* a\n    * b\n\n1. c\n',
    '# T\n\n1. a\n\n* b\n',
    '# T\n\n```\na\n  \nb\n```\n',
    '# T\n\n<pre>\n  \n</pre>\n',
    '# T\n\n* a\n\n* b\n\n1. c\n',
    '# T\n\n* a\n* b\n\n* c\n',
    '# T\n\n1. a\n2. b\n\n3. c\n4. d\n',
    '# T\n\n* a\n\n* b\n    * c\n',
    '# T\n\n1. a\n    * b\n2. c\n\n## B\n',
    '# T\n\n1. a\n    * b\n\n* c\n',
    '# T\n\n1. a\n    * b\n* c\n',
    '# T\n\na  \n#x\n',
    '# T\n\na  \n#x <b>b</b>\n\nb\n',
    '# T\n\n| A |\n| :----- |\n| b |\n\nx\n',
  ])('keeps the empty lines of %j', async (text) => {
    expect(await ofFile(text)).toEqual({ now: text, otherwise: [] });
  });

  it.each([
    '# T\n\nSee [l](https://site.example?q="a+b") here.\n',
    '# T\n\nSee [l][r] here.\n\n[r]: https://site.example?q="a+b"\n',
    '# T\n\n| A |\n| :----- |\n| [l](https://site.example?q="a") |\n\ntext\n',
    '# T\n\n![a](https://site.example/p.png?a=1&b=2)\n',
    '# T\n\n![a](https://site.example/p.png?a=1&copy;=2)\n',
    '# T\n\n![a](https://site.example/p.png?a=1\\&copy;=2)\n',
  ])('keeps an address with a quote mark or an ampersand, for %j', async (text) => {
    expect(await ofFile(text)).toEqual({ now: text, otherwise: [] });
  });

  it.each([
    ['\n# T\n', '# T\n', 'The compile leaves out empty lines before 1 block, the first on line 2.'],
    [
      `# T\n\n${TABLE}\n\n## B\n`,
      `# T\n\n${TABLE}\n\n\n## B\n`,
      'The compile writes an empty line more before 1 section, the first on line 7.',
    ],
    [
      `# T\n\n${TABLE}`,
      `# T\n\n${TABLE}\n`,
      'The compile ends the file in a line break that the file does not have.',
    ],
    [
      '# T\n\n| A | B |\n| :----- | :----- |\n| b |\n\ntext\n',
      '# T\n\n| A | B |\n| :----- | :----- |\n| b |  |\n\ntext\n',
      'The compile writes 1 table row with other spaces or dashes, the first on line 5.',
    ],
    [
      '# T\n\n* a',
      '# T\n\n* a\n',
      'The compile ends the file in a line break that the file does not have.',
    ],
    [
      '# T\n## B\n',
      '# T\n\n## B\n',
      'The compile writes empty lines more before 1 block, the first on line 2.',
    ],
    [
      `${FRONT}* text\n`,
      `${FRONT}\n* text\n`,
      'The compile writes empty lines more before 1 block, the first on line 4.',
    ],
    [
      '# T\n\n* a\n\n\n* b\n',
      '# T\n\n* a\n\n* b\n',
      'The compile leaves out empty lines before 1 block, the first on line 6.',
    ],
    [
      'a[^cf1] b[^cf2]\n\n[^cf1]: c\n\n[^cf2]: d',
      'a[^cf1] b[^cf2]\n\n[^cf1]: c\n\n[^cf2]: d\n',
      'The compile ends the file in a line break that the file does not have.',
    ],
    [
      'a[^cf1]\n\n[^cf1]: c\n\n',
      'a[^cf1]\n\n[^cf1]: c\n',
      'The file ends in a line break that the compile does not write.',
    ],
    [
      '# T\n\n<p>\n  \nb\n',
      '# T\n\n<p>\n\nb\n',
      'The compile cuts the spaces at the start or the end of 1 line, the first on line 4.',
    ],
    [
      '# T\n\n  text\n\n   more\n',
      '# T\n\ntext\n\nmore\n',
      'The compile cuts the spaces at the start or the end of 2 lines, the first on line 3.',
    ],
    ['\uFEFF# T\n', '# T\n', 'The file starts with a byte-order mark. The compile writes none.'],
    [
      '# T\r\n\r\nx\r\n',
      '# T\n\nx\n',
      'The file has CR LF line breaks. The compile writes each as LF.',
    ],
  ])('names what it cannot keep, for %j', async (text, now, said) => {
    expect(await ofFile(text)).toEqual({ now, otherwise: [said] });
  });

  it.each([
    'x[^cf1]\n\n[^cf1]: 5 \\*this\\*',
    'x[^cf1]\n\n[^cf1]: \\[c\\]',
    'x[^cf1]\n\n[^cf1]: a \\<div>',
    'x[^cf1]\n\n[^cf1]: see [a \\[b\\]](https://site.example)',
  ])('keeps each escape in the footnote of %j', async (text) => {
    expect(await ofFile(`# T\n\n${text}`)).toEqual({ now: `# T\n\n${text}`, otherwise: [] });
  });

  it.each([
    ['  ## X\n', '## X\n'],
    ['  ***x***\n', '***x***\n'],
  ])('names the spaces around the block %j', async (text, now) => {
    expect(await ofFile(`# T\n\n${text}`)).toEqual({
      now: `# T\n\n${now}`,
      otherwise: [
        'The compile cuts the spaces at the start or the end of 1 line, the first on line 3.',
      ],
    });
  });

  it.each(['  [x](https://site.example "t") y\n', '  [x]: https://site.example\n'])(
    'keeps the spaces before the raw markup %j',
    async (text) => {
      expect(await ofFile(`# T\n\n${text}`)).toEqual({ now: `# T\n\n${text}`, otherwise: [] });
    },
  );

  it('names the spaces before the heading that starts a file', async () => {
    expect(await ofFile(' # T\n')).toEqual({
      now: '# T\n',
      otherwise: [
        'The compile cuts the spaces at the start or the end of 1 line, the first on line 1.',
      ],
    });
  });

  it('names the empty line before a table right under front matter', async () => {
    expect(await ofFile(`${FRONT}${TABLE}\n\nx\n`)).toEqual({
      now: `${FRONT}\n${TABLE}\n\nx\n`,
      otherwise: ['The compile writes empty lines more before 1 block, the first on line 4.'],
    });
  });

  it('names no empty line before a raw list under front matter', async () => {
    const text = `${FRONT}* > [r][ref]\n`;
    expect(await ofFile(text)).toEqual({ now: text, otherwise: [] });
  });

  it('names the backslash before a placeholder', async () => {
    const { now, otherwise } = await ofFile('# T\n\n\\<$title>\n');
    expect(now).toBe('# T\n\n<$title>\n');
    expect(otherwise).toEqual([
      'The compile leaves out the backslash before a placeholder on 1 line, the first on line 3.',
    ]);
  });

  it.each(['\\<$linkID>', '<$nav_start> x', '<$foo:<$bar>>'])(
    'says nothing of %j, which the compile leaves as written',
    async (text) => {
      const file = `# T\n\n${text}\n`;
      expect(await ofFile(file)).toEqual({ now: file, otherwise: [] });
    },
  );

  it('names a placeholder in the argument of another', async () => {
    const { otherwise } = await ofFile('# T\n\n<$foo:<$title>>\n');
    expect(otherwise).toEqual([
      'The compile fills in these placeholders: "<$foo:<$title>>". To keep one as written, type a backslash before its <.',
    ]);
  });

  it('names the empty lines of a file that holds nothing else', async () => {
    expect(await ofFile('\n\n\n')).toEqual({
      now: '',
      otherwise: ['The compile leaves out empty lines before 1 block, the first on line 1.'],
    });
  });

  it.each([
    ['x[^fn1]\n\n[^fn1]: a\n', '1 footnote'],
    ['x[^CF1]\n\n[^CF1]: a\n', '1 footnote'],
    ['x[^cf2]\n\n[^cf2]: a\n', '1 footnote'],
    ['x[^cf1] y[^cf1]\n\n[^cf1]: a\n', '1 footnote'],
    ['x[^cf1] y[^cf2]\n\n[^cf2]: b\n\n[^cf1]: a\n', '2 footnotes'],
  ])('names each footnote of %j that takes another label', async (text, count) => {
    const { now, otherwise } = await ofFile(text);
    expect(now).not.toBe(text);
    expect(otherwise).toEqual([
      `The compile gives ${count} a label of its own, the first on line 3.`,
    ]);
  });

  it('keeps the labels of footnotes that the compile would write', async () => {
    const text = 'x[^cf1] y[^cf2]\n\n[^cf1]: a\n\n[^cf2]: b\n';
    expect(await ofFile(text)).toEqual({ now: text, otherwise: [] });
  });

  it.each([
    ['a name', 'x[^note]\n\n[^note]: a\n', 'x[^cf1]\n\n[^cf1]: a\n', '1 footnote'],
    [
      'a start past 1',
      'x[^cf3] y[^cf4]\n\n[^cf3]: a\n\n[^cf4]: b\n',
      'x[^cf1] y[^cf2]\n\n[^cf1]: a\n\n[^cf2]: b\n',
      '2 footnotes',
    ],
    [
      'markers in another order',
      'x[^cf2] y[^cf1]\n\n[^cf1]: a\n\n[^cf2]: b\n',
      'x[^cf1] y[^cf2]\n\n[^cf1]: b\n\n[^cf2]: a\n',
      '2 footnotes',
    ],
  ])(
    'names the labels of a file that change, for %s, beside another file',
    async (_, text, now, count) => {
      const beside = 'z[^cf1]\n\n[^cf1]: c\n';
      const { back, otherwise } = await thereAndBack({ 'a.md': beside, 'b.md': text });
      expect(back).toEqual({ 'a.md': beside, 'b.md': now });
      expect(otherwise).toEqual([
        `The compile gives ${count} a label of its own, the first on line 3.`,
      ]);
    },
  );

  it('keeps the labels of each file, where two files use the same ones', async () => {
    const texts = {
      'a.md': 'x[^cf1] y[^cf2]\n\n[^cf1]: a\n\n[^cf2]: b\n',
      'b.md': 'z[^cf1]\n\n[^cf1]: c\n',
    };
    const { back, otherwise } = await thereAndBack(texts);
    expect(back).toEqual(texts);
    expect(otherwise).toEqual([]);
  });

  it.each([
    ['>\n> b\n', '> b\n', 2],
    ['> a\n>\n', '> a\n', 2],
    ['> a\n> \n> \n> b\n', '> a\n> \n> b\n', 4],
  ])('names the marks alone that go from the quote %j', async (text, now, line) => {
    expect(await ofFile(text)).toEqual({
      now,
      otherwise: [`The compile leaves out empty lines before 1 block, the first on line ${line}.`],
    });
  });

  it('names a footnote that starts a file as one that moves to its end', async () => {
    expect(await ofFile('[^cf1]: n\n\nx[^cf1]\n')).toEqual({
      now: 'x[^cf1]\n\n\n[^cf1]: n\n',
      otherwise: ['The compile moves 1 footnote to the end of the text, the first on line 1.'],
    });
  });
});

describe('a project that keeps its text as typed', () => {
  it.each(['# **x**\n\ny\n', '# ***x***\n\ny\n', '# T\n\n1. a\n    * b\n', '# T\n\n  a_b\n'])(
    'gives back %j',
    async (text) => {
      expect(await converted(text)).toEqual({ now: text });
    },
  );

  it.each([['```\nx\n```\n'], ['> q\n']])('names what changes in %j', async (text) => {
    const { otherwise } = await converted(`${FRONT}${text}`);
    expect(otherwise).toHaveLength(1);
  });
});

describe('a project that starts another way', () => {
  it('names the lines whose curly quotes and dashes become plain', async () => {
    expect(await inUsed('# T\n\nx — y “q”')).toEqual({
      now: '# T\n\nx --- y "q"',
      otherwise: [
        'The compile writes plain characters for the curly quotes, dashes or ellipses of 1 line, the first on line 3.',
      ],
    });
  });

  it('gives back a heading right under front matter', async () => {
    const now = `${FRONT}# T\n`;
    expect(await inUsed(now)).toEqual({ now });
  });

  it.each(['1. x', TABLE])('names the empty line that goes after %j', async (block) => {
    const line = block.split('\n').length + 3;
    expect(await inUsed(`${block}\n\n\n## B\n`)).toEqual({
      now: `${block}\n\n## B\n`,
      otherwise: [`The compile leaves out empty lines before 1 block, the first on line ${line}.`],
    });
  });

  it.each([
    ['```\nc\n```', 7],
    ['> q', 5],
  ])('names the third empty line between %j and a heading', async (block, line) => {
    expect(await inUsed(`${block}\n\n\n\n## B\n`)).toEqual({
      now: `${block}\n\n\n## B\n`,
      otherwise: [`The compile leaves out empty lines before 1 block, the first on line ${line}.`],
    });
  });

  it('gives back each empty line between a list with gaps and a heading', async () => {
    const now = '* a\n\n* b\n\n\n\n## B\n';
    expect(await inUsed(now)).toEqual({ now });
  });

  it('gives back a file that ends in a quote', async () => {
    expect(await inUsed('> a\n')).toEqual({ now: '> a\n' });
  });
});
