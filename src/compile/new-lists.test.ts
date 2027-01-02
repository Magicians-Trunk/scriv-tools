import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { compiled, fromFolder, modelOf, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { readItems } from '../markdown/item-forms.ts';
import { listFormats } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import { saveProject } from '../project/save.ts';
import { indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const FILE = 'One.\n\nTwo.\n';

/** The file with some text between its two paragraphs. */
const around = (text: string) => ['One.', text, 'Two.\n'].filter(Boolean).join('\n\n');

/** The style of a `.grimspec` that keeps no choice: each setting named, and marks around code. */
const IN_GRIMSPEC = { ...SCRIVENER_STYLE, looksAroundCode: true };

/** A GitHub format that writes no empty lines for the spacing of paragraphs. */
async function unspaced(project: Project): Promise<void> {
  const github = (await listFormats(project)).find(({ name }) => name === 'GitHub')!;
  await setFormatDesign(project, github, {
    ...readFormatDesign(github),
    plainTextConversion: 'Off',
  });
  await saveProject(project, { formats: [github] });
}

/** The style and the list of each paragraph of the project's texts that is a list item. */
async function itemsIn(project: Blank) {
  const model = await modelOf(project, 'GitHub');
  const items = [...indexBinder(model.project.binder).byId.values()];
  const reads = await readItems(model, items);
  // An item comes with the items under it, which come again on their own.
  return [...new Map(reads.map((read) => [read.item, read])).values()]
    .flatMap((each) => each.read)
    .flatMap(({ style, list }) => (list === undefined ? [] : [{ style, ...list }]));
}

describe.each(COMMANDS)('$command: a new list in an item that has none', ({ run }) => {
  it.each([
    ['bullets', '* a\n* b'],
    ['bold words first', '* **a** b\n* *c* d'],
    ['numbers', '1. a\n2. b'],
    ['a list inside a bullet', '* a\n    * b\n* c'],
    ['a list inside a number', '1. a\n    * b\n    * c\n2. d'],
    ['a list three levels deep', '* a\n    * b\n        * c\n    * d'],
    ['an empty line between the items', '* a\n\n* b'],
    ['an empty line around a list inside a bullet', '* a\n\n    * b\n    * c\n\n* d'],
    ['an empty line around a list inside a number', '1. a\n\n    * b\n\n2. c'],
  ])('comes in with %s, and compiles back to the file', async (_, list) => {
    const project = await taken({ 'a.md': FILE });
    const now = `One.\n\n${list}\n\nTwo.\n`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it.each([
    ['tight', '* One.\n* Two.', 'Bullet List'],
    ['loose', '* One.\n\n* Two.', undefined],
  ])('takes the place of paragraphs: %s', async (_, list, style) => {
    const project = await taken({ 'a.md': `${FILE}\nEnd.\n` });
    const now = `${list}\n\nEnd.\n`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    const item = { style, ordered: false, level: 0 };
    expect(await itemsIn(project)).toEqual([item, item]);
  });

  it('comes in as lists of the project, each item at its level', async () => {
    const project = await taken({ 'a.md': FILE });
    await run(project, { 'a.md': 'One.\n\n1. a\n    * b\n2. c\n\nTwo.\n' });
    expect(await itemsIn(project)).toMatchObject([
      { ordered: true, level: 0 },
      { ordered: false, level: 1 },
      { ordered: true, level: 0 },
    ]);
  });

  it.each([
    ['numbers, in a .scriv alone', '1. a\n    1. b\n2. c', true, undefined],
    ['numbers, in a .grimspec', '1. a\n    1. b\n2. c', true, IN_GRIMSPEC],
    ['bullets, in a .scriv alone', '* a\n    1. b\n* c', false, undefined],
    ['bullets, in a .grimspec', '* a\n    1. b\n* c', false, IN_GRIMSPEC],
  ])('comes in with numbers inside %s, and settles', async (_, list, ordered, style) => {
    const project = { ...(await taken({ 'a.md': FILE })), ...(style && { style }) };
    const now = { 'a.md': `One.\n\n${list}\n\nTwo.\n` };
    const { files, leftOut } = await run(project, now);
    expect({ files, leftOut }).toEqual({ files: now, leftOut: [] });
    const items = await itemsIn(project);
    expect(items).toMatchObject([
      { ordered, level: 0 },
      { ordered: true, level: 1 },
      { ordered, level: 0 },
    ]);
    expect(await compiled(project)).toEqual(now);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, files: now });
    expect(await itemsIn(project)).toEqual(items);
  });

  it('comes in where the format writes no empty lines for spacing', async () => {
    const project = await taken({ 'a.md': FILE }, unspaced);
    const now = 'One.\n\n* a\n* b\n\nTwo.';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('comes in as two lists, which the compile writes with no line between', async () => {
    const project = await taken({ 'a.md': FILE });
    const now = 'One.\n\n* a\n* b\n\n1. c\n2. d\n\nTwo.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files).toEqual({ 'a.md': now.replace('b\n\n', 'b\n') });
  });

  it.each([
    ['at the start', '', '* * a\n  * b\n\n* c'],
    ['alone', '', '* - a\n  - b'],
    ['between two items', '* a\n* b', '* a\n\n* * x\n  * y\n\n* b'],
    ['at the end', '* a\n* b', '* a\n* b\n\n* 1. x\n  2. y'],
    ['inside another item', '', '* a\n\n    * * b\n      * c\n\n* d'],
    ['with text after its list', '* a\n* b', '* a\n\n* - x\n\n  y\n\n* b'],
    ['with new words', '* - a\n  - b\n\n* c', '* - a z\n  - b\n\n* c'],
  ])('takes in an item that starts with a list, %s', async (_, was, list) => {
    const project = await taken({ 'a.md': around(was) });
    const { files, leftOut } = await run(project, { 'a.md': around(list) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': around(list) }, leftOut: [] });
  });

  it.each([
    ['that comes', '* a\n* b', '* a\n\n    ***\n\n* b'],
    ['that goes', '* a\n\n    ***\n\n* b', '* a\n* b'],
    ['of other spaces', '* a\n* b', '* a\n\n    * * *\n\n* b'],
  ])('takes in a line of stars in an item, %s', async (_, was, list) => {
    const project = await taken({ 'a.md': around(was) });
    const { files, leftOut } = await run(project, { 'a.md': around(list) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': around(list) }, leftOut: [] });
  });

  it('comes in at the end of a section that has a title', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne.\n\n# B\n\nTwo.\n' }, titledTexts);
    const now = '# A\n\nOne.\n\n* a\n* b\n\n# B\n\nTwo.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('comes in so after a single return with an empty line more, which a line names', async () => {
    const text = '# A\n\nOne.\n\n# B\n\nTwo.\n';
    const project = await taken({ 'a.md': text }, titledTexts, fromFolder);
    const now = '# A\n\nOne.\n\n* a\n* b\n\n# B\n\nTwo.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    const written = now.replace('\n\n# B', '\n\n\n# B');
    expect({ files, leftOut }).toEqual({ files: { 'a.md': written }, leftOut: [] });
    const same = await again(project);
    expect(same).toMatchObject({ files, leftOut: [], changedItems: 0 });
    expect(same.writtenOtherwise).toEqual([
      'a.md: The compile writes empty lines more before 1 block, the first on line 8.',
    ]);
  });

  it.each([
    ['numbers from 3', '3. a\n4. b', 'To bring it in, start it from 1.'],
    [
      'a second list of numbers inside a list',
      '* a\n    1. b\n* c\n    1. d',
      'inner list bullets',
    ],
    ['two bullet lists side by side', '* a\n* b\n\n- c\n- d', 'put a paragraph between them'],
    ['two numbered lists side by side', '1. a\n\n1) c', 'put a paragraph between them'],
    ['bullets in a quote', '> * a\n> * b', 'put the list before or after the quote'],
    ['a list after words in a quote', '> q\n>\n> * a', 'before or after the quote'],
    ['numbers in a quote', '> 1. a\n> 2. b', 'before or after the quote'],
    [
      'a quote of two paragraphs in an item',
      '* a\n\n    > q\n    >\n    > r\n\n* c',
      'make it one paragraph',
    ],
    [
      'two lists side by side, one with code',
      '* a\n\n    ```\n    x\n    ```\n\n* b\n\n- c',
      'put a paragraph between them',
    ],
    ['a line in an item', '* a\n\n    ---\n\n* c', 'before or after the list'],
    ['a line of stars in an item', '* a\n\n    ***\n\n* c', 'before or after the list'],
    ['an item that starts with code', '* ```\n  a\n  ```\n* b', 'Give the item words'],
  ])('stays out with what to do where it has no place: %s', async (_, list, advice) => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await run(project, { 'a.md': `One.\n\n${list}\n\nTwo.\n` });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).not.toEqual([]);
    expect(leftOut).toEqual(leftOut.map(() => expect.stringContaining(advice)));
    expect(leftOut.join()).not.toMatch(/compiles to other text|Prefix/);
  });

  it('leaves out only the item of two lists side by side, beside an item that comes in', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne.\n\n# B\n\nTwo.\n' }, titledTexts);
    const before = (await compiled(project))['a.md']!;
    const now = '# A\n\nOne.\n\n* a\n\n- b\n\n# B\n\nTwo now.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files).toEqual({ 'a.md': before.replace('Two.', 'Two now.') });
    expect(leftOut.join()).toContain('side by side become one list');
  });

  it.each([
    ['put in', '* a\n* b\n\nTwo.\n', '* a\n\n* b\n\nTwo.\n'],
    ['taken away', '* a\n\n* b\n\nTwo.\n', '* a\n* b\n\nTwo.\n'],
  ])('names the empty lines %s between the items of a list', async (_, was, now) => {
    const project = await taken({ 'a.md': was });
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files).toEqual({ 'a.md': was });
    expect(leftOut).toEqual([expect.stringContaining('change the spacing of the items')]);
  });

  it.each([
    ['at the end', '* a\n\n* b\n\n* c\n\nTwo.\n'],
    ['in the middle', '* a\n\n* n\n\n* b\n\nTwo.\n'],
  ])('takes a new item into a list with empty lines, %s', async (_, now) => {
    const project = await taken({ 'a.md': '* a\n\n* b\n\nTwo.\n' });
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('comes in where the first words of the paragraph that it replaces are emphasis', async () => {
    const project = await taken({ 'a.md': '*One* two.\n\nEnd.\n' });
    const now = '* *One* two.\n* Three.\n\nEnd.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('moves beside another list, whose items it joins at a level that list did not have', async () => {
    const list = '1. a b c\n2. d e f\n    * g h i\n';
    const project = await taken({
      'a.md': `${list}\n<div>\nj\n</div>\n\n* k l m\n* n o p\n\nEnd.\n`,
    });
    const now = `<div>\nj\n</div>\n\n${list}* k l m\n* n o p\n\nEnd.\n`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('leaves a list item in no style without one', async () => {
    const project = await taken({ 'a.md': FILE });
    await run(project, { 'a.md': '* One.\n\n* Two.\n' });
    const { files, leftOut } = await run(project, { 'a.md': '* One.\n\n* Two now.\n' });
    expect(leftOut).toEqual([]);
    expect((await itemsIn(project)).map(({ style }) => style)).toEqual([undefined, undefined]);
    expect(files).toEqual(await compiled(project));
  });
});
