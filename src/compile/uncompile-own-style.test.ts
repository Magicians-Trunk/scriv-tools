/** Edits of the files of a repository that writes lists and tables in a style of its own. */
import { describe, expect, it } from 'vite-plus/test';
import { converting, fromFolder, ingested, inOwnStyle } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** Another file of the repository, which shows how it writes an inner list. */
const NESTED = '- x\n  - y\n';

/** What an uncompile of `now` over `was` leaves out, and the file that the project compiles to then. */
async function edited(was: string, now: string, beside = NESTED) {
  const project = await inOwnStyle({ 'a.md': was, 'b.md': beside });
  await ingested(project);
  const { files, leftOut } = await uncompiled(project, { 'a.md': now });
  return { text: files['a.md'], leftOut };
}

const LIST = '- a\n- b\n\ntext\n';
const TABLE = '| A   | Side |\n| --- | ---: |\n| one |  two |\n\ntext\n';

describe('an uncompile in a style of the repository', () => {
  it.each([
    ['new items at three levels', LIST, '- a\n- b\n  - in\n    - deep\n- c\n\ntext\n'],
    ['an item that goes', LIST, '- a\n\ntext more\n'],
    ['a new list', LIST, `${LIST}\n- new\n- list\n`],
    ['a list that turns into numbers', LIST, '1. a\n2. b\n\ntext\n'],
    ['an item of dashes', LIST, '- a\n- \\--\n- b\n\ntext\n'],
    [
      'a list beside one in raw markup',
      '- a\n\n  > b\n\n* c\n\ntext\n',
      '- a\n\n  > b\n\n* d\n\ntext\n',
    ],
    [
      'a wider column',
      TABLE,
      '| A       | Side |\n| ------- | ---: |\n| one     |  two |\n| longest |    3 |\n\ntext\n',
    ],
    [
      'a new column',
      TABLE,
      '| A   | Side | New |\n| --- | ---: | --- |\n| one |  two | c   |\n\ntext\n',
    ],
    ['a new table', TABLE, `${TABLE}\n| N   |\n| --- |\n| w   |\n\nend\n`],
    [
      'Chinese text in a table',
      '| A    | B   |\n| ---- | --- |\n| 太郎 | d   |\n\ntext\n',
      '| A      | B   |\n| ------ | --- |\n| 太郎名 | d   |\n| 🎉     | e   |\n\ntext\n',
    ],
    [
      'headings with a list under them',
      '# T\n\n- a\n- b\n\n## U\n\ntext\n',
      '# T2\n\n- a\n- c\n\n### U\n\ntext\n\n## New\n\n- n\n  - m\n',
    ],
  ])('brings in %s, and writes the file as it is', async (_, was, now) => {
    expect(await edited(was, now)).toEqual({ text: now, leftOut: [] });
  });

  it('writes the mark and the indent of the style for an edit that has others', async () => {
    expect(await edited(LIST, `- a\n    * in\n- b\n\ntext\n\n* c\n`)).toEqual({
      text: '- a\n  - in\n- b\n\ntext\n\n- c\n',
      leftOut: [],
    });
  });

  it('leaves out a cell that starts with an ideographic space, and says why', async () => {
    const { text, leftOut } = await edited(TABLE, TABLE.replace('| one', '| \u3000one'));
    expect(text).toBe(TABLE);
    expect(leftOut).toEqual([expect.stringContaining('take the space away')]);
  });

  it.each([
    ['a new list', 'text\n', 'text\n\n1) a\n   - in\n2) b\n\nend\n'],
    [
      'a list that the project holds',
      '1) a\n2) b\n\ntext\n',
      '1) a\n2) b\n   - in\n3) c\n\ntext\n',
    ],
    [
      'a list that has bullets in it',
      '1) a\n   - in\n2) b\n\ntext\n',
      '1) a\n   - in\n   - more\n2) b\n\ntext\n',
    ],
  ])('brings bullets into a list of numbers: %s', async (_, was, now) => {
    expect(await edited(was, now, '1) x\n   - y\n')).toEqual({ text: now, leftOut: [] });
  });

  it('reads the escape of an item of dashes back as its text, where the compile escapes', async () => {
    const texts = { 'a.md': '- a\n- \\--\n\ntext\n' };
    const held = await fromFolder(texts, (project) => {
      converting(project);
      delete project.compileSettings!.projectSettings.options.convertRichTextToMmd!.doNotEscape;
    });
    const project = { ...held, style: { listMark: '-' as const } };
    const { classification } = await ingested(project);
    expect(classification.files[0]!.constructs.some(({ style }) => style.by === 'raw')).toBe(false);
    const now = '- a\n- \\--\n- b\n\ntext\n';
    expect((await uncompiled(project, { 'a.md': now })).files['a.md']).toBe(now);
  });
});
