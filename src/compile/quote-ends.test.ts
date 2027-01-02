import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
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
