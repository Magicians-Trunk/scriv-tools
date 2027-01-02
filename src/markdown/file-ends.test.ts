import { describe, expect, it } from 'vite-plus/test';
import { wrapped } from '../../test/ingest-again.ts';
import { blank, compiled, fromFolder, ingested, inUse, put } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import { saveProject } from '../project/save.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { textBytes } from '../project/files.ts';
import type { Project } from '../project/project.ts';

const HEAD = '# Alpha\n\n';
const TABLE = '| a | b |\n| :----- | :----- |\n| c | d |';
const LINE = 'The file ends in a line break that the compile does not write.';
const MORE = 'The compile ends the file in a line break that the file does not have.';

/** What can end a file with no place in the project for the number of line breaks after it. */
const ONE_BREAK = [
  '* a',
  '* a\n* b',
  '1. a\n2. b',
  '* a\n    * b',
  '* [ ] a',
  '* ',
  'x\n\n1. ',
  '* a\n* ',
  '1. a\n2. ',
  '* a\n    * b\n    * ',
  TABLE,
  '```\na\n```',
  '```js\na\n```',
  '> a',
  '> a\n> \n> b',
  '* a\n\n    > b',
  '> [!NOTE]\n> a',
  'x[^cf1]\n\n[^cf1]: n',
  'x[^cf1] y[^cf2]\n\n[^cf1]: n\n\n[^cf2]: m',
  `x[^cf1]\n\n${TABLE}\n\n[^cf1]: n`,
];

/** Compile settings that keep the whitespace at the end of a document. */
const untrimmed = ({ projectSettings }: CompileXml) =>
  void (projectSettings.options.removeTrailingWhitespace = false);

/** Compile settings that take the whitespace off the end of a document. */
const trimmed = ({ projectSettings }: CompileXml) =>
  void (projectSettings.options.removeTrailingWhitespace = true);

/** Gives each layout a suffix that is a paragraph of its own. */
const ending = (project: Project) => wrapped(project, { prefix: '', suffix: '\n\nEnd' });

/** Takes the whitespace off the end of each document of a project's compile. */
const trimming = ({ compileSettings }: Project) => trimmed(compileSettings!);

/** Bare sections with a single return between two of them. */
function single(format: Scrformat) {
  bare(format);
  format.separatorSettings.textSeparators.between = { type: 'Single', text: '' };
}

/** Gives each layout a suffix that ends the file. */
const suffixed = (project: Project) => wrapped(project, { prefix: '', suffix: ' end' });

/** The files that end in a tail and no line break, one and two. */
const endings = (tail: string) =>
  Object.fromEntries(['', '\n', '\n\n'].map((end, at) => [`${at}.md`, `${HEAD}${tail}${end}`]));

/** Types a paragraph at the end of the project's one text, as Return does: in the format of the last. */
async function typeAtEnd({ files }: Blank, words: string): Promise<void> {
  const [name, bytes] = [...files.all()].find(([path]) => path.endsWith('content.rtf'))!;
  const text = new TextDecoder('latin1').decode(bytes);
  await files.promises.writeFile(name, textBytes(text.replace(/\}\s*$/, `\\par\n${words}}`)));
}

describe('the end of a file', () => {
  it.each([
    'x',
    '**x**',
    '* a\n\n* b',
    '<b>\nx\n</b>',
    '<!-- x -->',
    '---',
    '![a](https://example.com/p.png)',
    'x[^a]\n\n[^a]: n\n\n    m',
  ])('keeps the line breaks after %j, which the GitHub format writes', async (tail) => {
    const files = endings(tail);
    const held = await blank(files);
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual(files);
    expect(classification.files.map(({ otherwise }) => otherwise)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it.each(ONE_BREAK)('has one line break after %j, in each kind of project', async (tail) => {
    const files = endings(tail);
    for (const make of [inUse, fromFolder]) {
      const held = await make({ 'a.md': files['1.md']! });
      const { classification } = await ingested(held);
      expect(await compiled(held)).toEqual({ 'a.md': files['1.md'] });
      expect(classification.files[0]!.otherwise).toBeUndefined();
      const { result } = await ingested(held);
      expect(result).toMatchObject({ changedItems: 0, leftOut: [], writtenOtherwise: [] });
    }
  });

  it.each(ONE_BREAK)('is named after %j where it has none or two', async (tail) => {
    const files = endings(tail);
    for (const [name, said] of [
      ['0.md', MORE],
      ['2.md', LINE],
    ] as const) {
      const held = await inUse({ 'a.md': files[name]! });
      const { classification } = await ingested(held);
      expect(await compiled(held)).toEqual({ 'a.md': files['1.md'] });
      expect(classification.files[0]!.otherwise).toEqual([said]);
    }
  });

  it('is one after raw markup and front matter whose line breaks the compile cuts', async () => {
    for (const text of [`${HEAD}<b>\nx\n</b>`, '---\ntitle: x\n---']) {
      const one = await ingestTrip(spaced, `${text}\n`, trimmed);
      expect([one.again, one.otherwise]).toEqual([`${text}\n`, []]);
      const none = await ingestTrip(spaced, text, trimmed);
      expect([none.again, none.otherwise]).toEqual([`${text}\n`, [MORE]]);
    }
  });

  it('is one after the text that a layout writes after an item', async () => {
    for (const [end, said] of [
      ['', [MORE]],
      ['\n', undefined],
      ['\n\n', [LINE]],
    ] as const) {
      const held = await blank({ 'a.md': `* a end${end}` }, suffixed);
      const { classification } = await ingested(held);
      expect(await compiled(held)).toEqual({ 'a.md': '* a end\n' });
      expect(classification.files[0]!.otherwise).toEqual(said);
    }
  });

  it.each(
    ['\n\nEnd', '\n:::', '\nEnd'].flatMap((suffix) =>
      (
        [
          ['Words.', '\n'],
          ['**b**', '\n'],
          ['* a\n\n* b', '\n'],
          ['x\n\n> q', '\n'],
          ['```\na\n```', '\n'],
          ['* a\n* b', ''],
          ['* a\n* ', ''],
          ['<b>\nx\n</b>', ''],
        ] as const
      ).map(([text, more]) => [suffix, text, more] as const),
    ),
  )(
    'names each empty line that the usual space writes before the text %j of a layout, after %j',
    async (suffix, text, more) => {
      const held = await blank({ 'a.md': `${text}${suffix}\n` }, (project) =>
        wrapped(project, { prefix: '', suffix }),
      );
      const { classification } = await ingested(held);
      const line = `${text}${suffix}`.split('\n').length;
      expect(await compiled(held)).toEqual({ 'a.md': `${text}${more}${suffix}\n` });
      expect(classification.files[0]!.otherwise).toEqual(
        more === ''
          ? undefined
          : [`The compile writes empty lines more before 1 block, the first on line ${line}.`],
      );
    },
  );

  it('leaves a paragraph typed at the end of an item apart, where a layout writes text after it', async () => {
    const held = await blank({ 'a.md': 'x\n\nEnd\n' }, ending);
    await ingested(held);
    await typeAtEnd(held, 'more');
    expect(await compiled(held)).toEqual({ 'a.md': 'x\n\nmore\n\n\nEnd\n' });
  });

  it.each(['x[^cf1]', '> a[^cf1]', '* a[^cf1]\n* b', '# A\n\nx[^cf1]\n\n# B\n\ny'])(
    'has the text of a layout once after %j, where footnotes come after it',
    async (own) => {
      const held = await blank({ 'a.md': `${own}\n\nEnd\n\n[^cf1]: n\n` }, ending);
      await ingested(held);
      const text = (await compiled(held))['a.md']!;
      expect(text.split('End')).toHaveLength(2);
      expect(text).toMatch(/End\n\n\[\^cf1\]: n\n$/);
    },
  );

  it('names a section with none of the text that its layout writes', async () => {
    const held = await blank({ 'a.md': 'x\n' }, ending);
    const { classification } = await ingested(held);
    expect((await compiled(held))['a.md']).toMatch(/End\n$/);
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile writes the text of a section layout around 1 section that does not have it, the first on line 1.',
    ]);
  });

  it('names the spaces after the text of a footnote, which the compile cuts', async () => {
    const held = await blank({ 'a.md': 'x[^cf1] y[^cf2]\n\n[^cf1]: n  \n\n[^cf2]: m\n' });
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual({
      'a.md': 'x[^cf1] y[^cf2]\n\n[^cf1]: n\n\n[^cf2]: m\n',
    });
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile cuts the spaces at the start or the end of 1 line, the first on line 3.',
    ]);
  });

  it('names the empty line after raw markup that ends a section, where the compile cuts it', async () => {
    for (const [own, notes] of [
      ['x[^cf1]', '\n[^cf1]: n\n'],
      ['<!-- c -->', ''],
    ]) {
      const held = await fromFolder({ 'a.md': `# A\n\n${own}\n\n# B\n\ny\n${notes}` }, trimming);
      const { classification } = await ingested(held);
      expect(await compiled(held)).toEqual({ 'a.md': `# A\n\n${own}  \n# B\n\ny\n${notes}` });
      expect(classification.files[0]!.otherwise).toEqual([
        'The compile leaves out empty lines before 1 block, the first on line 5.',
        'The compile writes two spaces at the end of 1 line, the first on line 3.',
      ]);
    }
  });

  it.each(['# A', '* a', '> q', TABLE, 'x[^cf1]\n\n[^cf1]: n'])(
    'is not lost after %j and a line of spaces',
    async (tail) => {
      const held = await inUse({ 'a.md': `${tail}\n  \n` });
      const { classification } = await ingested(held);
      expect(await compiled(held)).toEqual({ 'a.md': `${tail}\n` });
      expect(classification.files[0]!.otherwise).toEqual([
        `The compile cuts the spaces at the start or the end of 1 line, the first on line ${tail.split('\n').length + 1}.`,
      ]);
    },
  );

  it('is kept after front matter and a line of spaces', async () => {
    const held = await blank({ 'a.md': '---\ntitle: x\n---\n  \n' });
    await ingested(held);
    expect(await compiled(held)).toEqual({ 'a.md': '---\ntitle: x\n---\n\n' });
  });

  it('has each empty line after text in a character style with a size of its own', async () => {
    for (const make of [inUse, fromFolder]) {
      const files = { 'a.md': '`x`\n\n\n\n' };
      const held = await make(files);
      await ingested(held);
      expect(await compiled(held)).toEqual(files);
    }
  });

  it('is one after a title with no text', async () => {
    const one = await ingestTrip(spaced, '# Alpha\n');
    expect([one.again, one.otherwise]).toEqual(['# Alpha\n', []]);
    const none = await ingestTrip(spaced, '# Alpha');
    expect([none.again, none.otherwise]).toEqual(['# Alpha\n', [MORE]]);
  });

  it('is kept after a table where the compile cuts the whitespace at the end of a document', async () => {
    const file = `${HEAD}${TABLE}\n`;
    const { again, otherwise } = await ingestTrip(spaced, file, trimmed);
    expect({ again, otherwise }).toEqual({ again: file, otherwise: [] });
  });

  it.each(['* a\n', 'Words.\n'])('stays where an edit adds a table after %j', async (text) => {
    const held = await fromFolder({ 'a.md': text });
    await ingested(held);
    const now = `${text}\n${TABLE}\n`;
    await put(held, { 'a.md': now });
    const { result } = await ingested(held);
    expect(await compiled(held)).toEqual({ 'a.md': now });
    expect(result.writtenOtherwise).toEqual([]);
  });

  it.each(['x', '* a\n* b'])('keeps those after %j in plain text', async (tail) => {
    for (const file of Object.values(endings(tail))) {
      for (const format of [spaced, single]) {
        const { again, otherwise } = await ingestTrip(format, file, untrimmed);
        expect(again).toBe(file);
        expect(otherwise).toEqual([]);
      }
    }
  });

  it('is named where the compile can write no line break there', async () => {
    for (const [format, tail, compile] of [
      [bare, 'x', trimmed],
      [bare, 'x', untrimmed],
      [single, '* a', trimmed],
    ] as const) {
      const { again, otherwise } = await ingestTrip(format, `${HEAD}${tail}\n`, compile);
      expect(again).toBe(`${HEAD}${tail}`);
      expect(otherwise).toEqual([LINE]);
      expect((await ingestTrip(format, `${HEAD}${tail}`, compile)).otherwise).toEqual([]);
    }
  });

  it('is named once for the CR LF line breaks of a file', async () => {
    const held = await blank({ 'a.md': '# A\r\n\r\nx\r\n\r\ny\r\n' });
    const { classification } = await ingested(held);
    expect(await compiled(held)).toEqual({ 'a.md': '# A\n\nx\n\ny\n' });
    expect(classification.files[0]!.otherwise).toEqual([
      'The file has CR LF line breaks. The compile writes each as LF.',
    ]);
  });

  it('keeps the space between two paragraphs in a project whose text has none', async () => {
    const file = `${HEAD}one\n\ntwo\nmore\n\n<b>\nx\n</b>\n\nthree\n\n\n# Beta\n\nfour`;
    expect((await ingestTrip(spaced, file)).again).toBe(file.replace('two\nmore', 'two more'));
  });
});

/** Ends the text of each alert in one more empty line, in a project that cuts the ends of documents. */
async function spacedAlerts(project: Project) {
  trimming(project);
  const github = (await listFormats(project)).find(({ name }) => name === 'GitHub')!;
  const design = readFormatDesign(github);
  const styles = design.styles.map((style) =>
    style.prefix.startsWith('> [!') ? { ...style, suffix: `${style.suffix}\n` } : style,
  );
  await setFormatDesign(project, github, { ...design, styles });
  await saveProject(project, { formats: [github] });
}

describe('the lines between two sections of a file', () => {
  it('are named where the style of the first section ends in more than the file has', async () => {
    const text = '# A\n\n> [!NOTE]\n> a\n\n# B\n\ny\n';
    const held = await fromFolder({ 'a.md': text }, spacedAlerts);
    const { classification } = await ingested(held);
    expect((await compiled(held))['a.md']).toBe(text.replace('\n\n# B', '\n\n\n# B'));
    expect(classification.files[0]!.otherwise).toEqual([
      'The compile writes an empty line more before 1 section, the first on line 6.',
    ]);
  });

  it.each([
    ['one more', '\n\n\n'],
    ['two more', '\n\n\n\n'],
  ])('are named before a footnote that has %s of them after a layout text', async (_, gap) => {
    const text = `x[^cf1]\n\nEnd${gap}[^cf1]: n`;
    const held = await blank({ 'a.md': text }, ending);
    const { classification } = await ingested(held);
    const line = text.split('\n').length;
    expect((await compiled(held))['a.md']).toContain('End\n\n[^cf1]: n');
    expect(classification.files[0]!.otherwise).toContain(
      `The compile leaves out empty lines before 1 block, the first on line ${line}.`,
    );
  });
});
