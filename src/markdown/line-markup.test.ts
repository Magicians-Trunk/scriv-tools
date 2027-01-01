/** The Markdown that a reader takes line by line comes in as raw markup, and compiles to the same bytes. */
import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';

/** A block of each kind whose lines mean something by themselves. */
const LINE_MARKUP = {
  'a container': ':::note\nWords *here*.\n:::',
  'a container with a title': '::: tip Title\nWords.\n:::',
  'a definition list': 'Term\n: What it means',
  'a definition of two lines': 'Term\n: What it\n  means',
  math: '$$\nx = 1\ny = 2\n$$',
  'math after words': 'So that\n$$\nx\n$$',
  'a table of contents': 'Words\n{{TOC}}\nmore',
  'a table of contents with levels': '{{TOC:2-3}}\nWords',
  'a class': 'Words\n{.x}',
  'an ID and a key': 'Words\n{#a .b width="1 2" c=d}',
  'attributes with a colon': 'Words\n{: .x}',
  'a line block': '| One\n| Two',
  'a container in a quote': '> :::note\n> Words.\n> :::',
  'a definition in a list': '* Term\n  : Means',
};

describe('Markdown that a reader takes line by line', () => {
  it.each(Object.entries(LINE_MARKUP))('comes in as raw markup: %s', async (_, block) => {
    const file = `# A\n\nOne.\n\n${block}\n\nLast words.\n`;
    const project = await blank({ 'a.md': file });
    const { classification } = await ingested(project);
    const [found] = classification.files;
    const start = file.indexOf(block);
    expect(found!.constructs.find(({ place }) => place.start === start)?.style.by).toBe('raw');
    expect(found!.otherwise).toBeUndefined();
    expect(await compiled(project)).toEqual({ 'a.md': file });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const now = file.replace('Last words', 'Last new words');
    expect(await again(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      files: { 'a.md': now },
    });
  });

  it.each([
    ['a colon in a line', 'Words\n:smile: more', 'Words :smile: more'],
    ['braces in words', 'Words\n{x} more', 'Words {x} more'],
    ['a line that starts with a price', 'Words\n$5 more', 'Words $5 more'],
    ['a bar in a line', 'a | b\nc', 'a | b c'],
  ])('joins the lines of a paragraph with %s', async (_, block, joined) => {
    const project = await taken({ 'a.md': `# A\n\n${block}\n` });
    expect(await compiled(project)).toEqual({ 'a.md': `# A\n\n${joined}\n` });
  });

  it('stays a paragraph for each line where the format writes each on its own line', async () => {
    const text = 'Term\n: Means';
    const project = await blocksTaken(text, SPACINGS.unspaced);
    expect(await compiled(project)).toEqual({ 'a.md': text });
  });

  it('is text in no raw markup on one line', async () => {
    const file = '# A\n\n{{TOC}}\n\n| a\n';
    const project = await blank({ 'a.md': file });
    const { classification } = await ingested(project);
    expect(classification.files[0]!.constructs.some(({ style }) => style.by === 'raw')).toBe(false);
    expect(await compiled(project)).toEqual({ 'a.md': file });
  });
});
