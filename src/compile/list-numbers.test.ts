import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { listItems, listLines, misnumbered } from '../../test/list-items.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const TEXT = 'One.\n\nTwo.\n\nEnd.\n';
const LIST = '1. a a\n2. b b\n3. c c\n\nEnd.\n';
const PARTED = '1. a a\n\nPara.\n\n1. b b\n2. c c\n\nEnd.\n';

describe.each(COMMANDS)('$command: the numbers of a list in Scrivener', ({ run }) => {
  it.each([
    ['a changed item, then two new ones', TEXT, '1. One.\n2. b\n3. c\n\nTwo.\n\nEnd.\n'],
    ['two changed items, then a new one', TEXT, '1. One.\n2. Two.\n3. c\n\nEnd.\n'],
    ['a new item, a changed one, and a new one', TEXT, '1. a\n2. One.\n3. c\n\nTwo.\n\nEnd.\n'],
    ['new items alone', TEXT, '1. x y\n2. z w\n3. q r\n\nEnd.\n'],
    ['items with an empty line between them', TEXT, '1. One.\n\n2. Two.\n\n3. c\n\nEnd.\n'],
    ['bullets inside it', TEXT, 'One.\n\n1. a\n    * b\n2. c\n    * d\n3. e\n\nTwo.\n\nEnd.\n'],
    ['bullets between changed items', TEXT, '1. One.\n    * x\n2. Two.\n\nEnd.\n'],
    [
      'an item that starts with emphasis',
      '*One* two.\n\nTwo.\n\nEnd.\n',
      '1. *One* two.\n2. Two now.\n3. c\n\nEnd.\n',
    ],
    ['a new item before it', 'Intro.\n\n1. a\n2. b\n\nEnd.\n', '1. Intro.\n2. a\n3. b\n\nEnd.\n'],
    ['a new item after it', LIST, '1. a a\n2. b b\n3. c c\n4. d\n\nEnd.\n'],
    ['a new item inside it', LIST, '1. a a\n    * n\n2. b b\n3. c c\n\nEnd.\n'],
    ['an item gone', LIST, '1. a a\n2. c c\n\nEnd.\n'],
    ['a paragraph that parts it', LIST, PARTED],
    ['the paragraph gone that parted it', PARTED, LIST],
    [
      'the paragraph that parted it an item',
      PARTED,
      LIST.replace('2. b b\n3.', '2. Para.\n3. b b\n4.'),
    ],
  ])('are those of the file with %s', async (_, was, now) => {
    const project = await taken({ 'a.md': was });
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    const items = await listItems(project);
    expect(misnumbered(items)).toEqual([]);
    expect(listLines(items).filter((line) => /^\d/.test(line))).toEqual(
      now.split('\n').flatMap((line) => (/^\d/.test(line) ? [line.replaceAll('*', '')] : [])),
    );
  });
});

describe('item ingest: the first ingest of a list', () => {
  it.each([
    ['bullets inside a numbered list', '1. a\n    * b\n2. c\n    * d\n3. e\n\nEnd.\n'],
    ['an empty line between the items', '1. a\n\n    * b\n\n2. c\n\nEnd.\n'],
    ['two numbered lists', '1. a\n2. b\n\nPara.\n\n1. c\n2. d\n\nEnd.\n'],
  ])('keeps its numbers, and names nothing the next time: %s', async (_, text) => {
    const project = await taken({ 'a.md': text });
    expect(misnumbered(await listItems(project))).toEqual([]);
    const { files, leftOut, changedItems } = await again(project, { 'a.md': text });
    expect({ files, leftOut, changedItems }).toEqual({
      files: { 'a.md': text },
      leftOut: [],
      changedItems: 0,
    });
  });
});
