import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { compiled, titledTexts } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { markdownTree } from './markdown-tree.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const PLAIN = 'One.\n\nTwo.\n';

/** The plain file with a block between its paragraphs. */
const withBlock = (block: string) => `One.\n\n${block}\n\nTwo.\n`;

/** Text that starts a block at the start of a line, and is words inside one. */
const STARTS = [
  '~~~ w1x and w2x',
  '~~~',
  '    code',
  '* one',
  '- one',
  '1. one',
  '> one',
  '# one',
  '***',
  '[a]: b',
  '[^a]: b',
];

describe.each(COMMANDS)('$command: words that look like the start of a block', ({ run }) => {
  it.each(['``` a `b` c', ...STARTS.filter((start) => !start.startsWith(' '))])(
    'takes in a heading whose words are "%s", and an edit after it',
    async (start) => {
      const project = await taken({ 'a.md': PLAIN });
      const now = withBlock(`# ${start}`);
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
      const later = now.replace('Two.', 'Two now.');
      expect((await run(project, { 'a.md': later })).files).toEqual({ 'a.md': later });
    },
  );

  it.each(['# ~~~ __w1x__ and *w2x*', '# one __w1x__ and *w2x*'])(
    'takes in bold in underscores in a heading, with the marks that the format writes: %s',
    async (heading) => {
      const project = await taken({ 'a.md': PLAIN });
      const { files, leftOut } = await run(project, { 'a.md': withBlock(heading) });
      expect(leftOut).toEqual([]);
      expect(files).toEqual({ 'a.md': withBlock(heading.replaceAll('__', '**')) });
    },
  );

  it.each(['**~~~ a** b c', '<kbd>~~~ a</kbd> b', '**1. a** b', '**- a** b', '**# a** b'])(
    'takes in %j, whose words are in a character style',
    async (text) => {
      const project = await taken({ 'a.md': PLAIN });
      const now = withBlock(text);
      expect((await run(project, { 'a.md': now })).files).toEqual({ 'a.md': now });
      const later = withBlock(`${text} d`);
      expect((await run(project, { 'a.md': later })).files).toEqual({ 'a.md': later });
    },
  );

  it('takes in a line that wraps before words in a character style', async () => {
    // An ingest joins the lines, and an uncompile keeps the line end.
    const joint = run === again ? ' ' : '\n';
    const project = await taken({ 'a.md': PLAIN });
    const now = await run(project, { 'a.md': withBlock('a\n**~~~ b** c') });
    expect(now.files).toEqual({ 'a.md': withBlock(`a${joint}**~~~ b** c`) });
    const later = await run(project, { 'a.md': withBlock('a\n**~~~ b** c d') });
    expect(later.files).toEqual({ 'a.md': withBlock(`a${joint}**~~~ b** c d`) });
  });

  it('takes in an edit of a title that looks like a fence', async () => {
    const project = await taken({ 'a.md': '# A\n\nTwo.\n' }, titledTexts);
    const now = '# ~~~ __w1x__ and *w2x*\n\nTwo.\n';
    expect((await run(project, { 'a.md': now })).files).toEqual({ 'a.md': now });
  });

  it('takes in an edit beside a placeholder in a heading that looks like a fence', async () => {
    const project = await taken({ 'a.md': '# ~~~ a <$title>\n\nTwo.\n' });
    const now = (await compiled(project))['a.md']!.replace('Two', 'Three');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it.each(['* ~~~ a b\n* c', '> ~~~ a b\n> c'])(
    'names %j, a fence that a project has no place for, and does not stop',
    async (fence) => {
      const project = await taken({ 'a.md': PLAIN });
      const { files, leftOut } = await run(project, { 'a.md': withBlock(fence) });
      expect(files).toEqual({ 'a.md': PLAIN });
      expect(leftOut).not.toEqual([]);
    },
  );
});

/** The kinds of the top-level blocks of a Markdown, where a line goes on at each place of `begun`. */
const typesOf = (markdown: string, begun?: number[]) =>
  markdownTree(markdown, false, begun).children.map(({ type }) => type);

describe('markdownTree where a line goes on', () => {
  it.each(STARTS)('reads "%s" as words, and as a block where a line starts', (start) => {
    expect(typesOf(start, [0])).toEqual(['paragraph']);
    expect(typesOf(start)).not.toEqual(['paragraph']);
  });

  it('reads the blocks of the lines after it', () => {
    expect(typesOf('# a\n\n# b\n\n* c', [0])).toEqual(['paragraph', 'heading', 'list']);
  });

  it('reads no underline of a heading there', () => {
    expect(typesOf('a\n---', [2])).toEqual(['paragraph']);
    expect(typesOf('a\n---')).toEqual(['heading']);
  });
});
