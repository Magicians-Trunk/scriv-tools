import { describe, expect, it } from 'vite-plus/test';
import { again, taken, withoutQuotes } from '../../test/ingest-again.ts';
import { blank, fromFolder } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const MAKES = [
  { kind: 'from a folder', make: fromFolder },
  { kind: 'that is blank', make: blank },
];

const RUNS = MAKES.flatMap((each) => [
  { ...each, command: 'item ingest', run: again },
  { ...each, command: 'project uncompile', run: uncompiled },
]);

describe.each(RUNS)('$command in a project $kind: a quote that ends a file', ({ run, make }) => {
  it.each([
    ['in the place of text', 'One.\n', '> One.\n'],
    ['below text', 'One.\n', 'One.\n\n> q\n'],
    ['of two paragraphs', 'One.\n', '> q\n> \n> r\n'],
    ['that wraps now', '> One two three\n', '> One two\n> three\n'],
  ])('ends in the line break of the file, %s', async (_, was, now) => {
    const project = await taken({ 'a.md': was }, undefined, make);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await again(project)).toMatchObject({ files, changedItems: 0, writtenOtherwise: [] });
  });
});

/** A file with a quote between two paragraphs. */
const between = (quote: string): string => `One.\n\n${quote}\n\nTwo.\n`;

/** A file whose first section ends in a quote. */
const above = (quote: string): string => `# One\n\n${quote}\n\n# Two\n\nEnd.\n`;

describe.each(RUNS)('$command in a project $kind: a quote whose end changes', ({ run, make }) => {
  it.each([
    ['a paragraph more', between('> q'), between('> q\n> \n> r')],
    ['a paragraph less', between('> q\n> \n> r'), between('> q')],
    ['a paragraph more in the middle', between('> q\n> \n> s'), between('> q\n> \n> r\n> \n> s')],
    ['a paragraph more above a heading', above('> q'), above('> q\n> \n> r')],
    ['a paragraph less above a heading', above('> q\n> \n> r'), above('> q')],
    ['a paragraph more at the end of a file', '> q\n', '> q\n> \n> r\n'],
  ])('compiles with the lines of the file, with %s', async (_, was, now) => {
    const project = await taken({ 'a.md': was }, undefined, make);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await again(project)).toMatchObject({ files, changedItems: 0, writtenOtherwise: [] });
  });

  it('leaves the text as the file has it, where the format has no style for quotes', async () => {
    const project = await taken({ 'a.md': 'One.\n' }, withoutQuotes, make);
    const now = { 'a.md': 'One.\n\nTwo.\n' };
    const { files, leftOut } = await run(project, now);
    expect({ files, leftOut }).toEqual({ files: now, leftOut: [] });
  });

  it('keeps a quote right after another out, and says why', async () => {
    const was = above('> said');
    const project = await taken({ 'a.md': was }, undefined, make);
    const { files, leftOut } = await run(project, { 'a.md': above('> said\n\n> new') });
    expect(files).toEqual({ 'a.md': was });
    expect(leftOut).toHaveLength(1);
  });
});
