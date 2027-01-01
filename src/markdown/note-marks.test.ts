import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const FILE = '---\ntitle: X\n---\n\nOne.\n\n* a\n* b\n\nEnd.\n';
const NOTE = '\n[^z]: New words.\n';
const NOTED = '---\ntitle: X\n---\n\nOne[^z].\n\nEnd.\n\n[^z]: Old words.\n';

/** The marks of footnotes in a text that it has no definition for. */
const loneMarks = (text: string) =>
  [...text.matchAll(/\[\^\w+\](?!:)/g)].filter(([mark]) => !text.includes(`${mark}:`));

describe.each(COMMANDS)('$command: the mark of a footnote', ({ command, run }) => {
  it('stays out of front matter by name, with the footnote', async () => {
    const project = await taken({ 'a.md': FILE });
    const before = await compiled(project);
    const now = FILE.replace('title: X', 'title: X[^z]') + NOTE;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files).toEqual(before);
    expect(leftOut).toContainEqual(expect.stringContaining("ront matter can't hold a footnote"));
  });

  it('stays out of front matter where the text has the footnote already', async () => {
    const project = await taken({ 'a.md': NOTED });
    const before = await compiled(project);
    const now = before['a.md']!.replace('title: X', 'title: X[^cf1]');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files).toEqual(before);
    expect(leftOut).toEqual([expect.stringContaining("ront matter can't hold a footnote")]);
  });

  it.each([
    ['front matter and text', 'title: X', 'One'],
    ['front matter and a list', 'title: X', '* a'],
    ['text and a list', 'One', '* a'],
    ['text twice', 'One', 'End'],
  ])('comes in nowhere without its footnote: in %s', async (_, first, second) => {
    const project = await taken({ 'a.md': FILE });
    const marked = FILE.replace(first, `${first}[^z]`).replace(second, `${second}[^z]`);
    const { files, leftOut } = await run(project, { 'a.md': marked + NOTE });
    expect(loneMarks(files['a.md']!)).toEqual([]);
    expect(leftOut).not.toEqual([]);
  });

  it('comes in nowhere without its footnote: in text and a quote', async () => {
    const project = await taken({ 'a.md': 'One.\n\n> q\n' });
    const { files, leftOut } = await run(project, { 'a.md': `One[^z].\n\n> q[^z]\n${NOTE}` });
    expect(loneMarks(files['a.md']!)).toEqual([]);
    expect(leftOut).not.toEqual([]);
  });

  it.each([
    ['the text has none', 'One.', '[^z]: A.'],
    ['the text has it too', 'One[^z].', '[^z]: A.'],
    ['the footnote has capitals', 'One[^z].', '[^Z]: A.'],
  ])('stays out of front matter in letters of another case: %s', async (_, words, note) => {
    const project = await taken({ 'a.md': FILE });
    const mark = note.startsWith('[^Z') ? '[^z]' : '[^Z]';
    const now = `${FILE.replace('title: X', `title: X${mark}`).replace('One.', words)}\n${note}\n`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files['a.md']).toContain('title: X\n');
    expect(leftOut).toContainEqual(expect.stringContaining("ront matter can't hold a footnote"));
  });

  it.each([
    ['[^Z]', '[^z]: New.'],
    ['[^z]', '[^Z]: New.'],
  ])('comes in with its footnote or by name in another case: %s of %s', async (mark, note) => {
    const project = await taken({ 'a.md': 'One.\n\nTwo.\n' });
    const now = `One${mark}.\n\nTwo.\n\n${note}\n`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    const isIn = files['a.md']!.endsWith(': New.\n');
    expect(loneMarks(files['a.md']!)).toEqual([]);
    expect({ isIn, isNamed: leftOut.length > 0 }).toEqual({ isIn, isNamed: !isIn });
  });

  it('keeps its footnote where the file writes its mark in capitals', async () => {
    const project = await taken({ 'a.md': NOTED });
    const now = NOTED.replace('One[^z]', 'One[^Z]').replace('End.', 'End now.');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(files['a.md']).toMatch(/One\[\^cf1\]\.\n\nEnd now\.\n+\[\^cf1\]: Old words\./);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a new footnote', FILE.replace('One.', 'One[^z].'), 'New[^y].'],
    ['one that the project has', NOTED, 'Old words[^y].'],
  ])('stays out of the words of %s by name', async (_, now, words) => {
    const project = await taken({
      'a.md': now.replace('One[^z].', now === NOTED ? 'One[^z].' : 'One.'),
    });
    const before = await compiled(project);
    const text = `${now.replace(/\n\[\^z\]: .*\n/, '')}\n[^z]: ${words}\n\n[^y]: Other.\n`;
    const { files, leftOut } = await run(project, { 'a.md': text });
    expect(files).toEqual(before);
    expect(leftOut).not.toEqual([]);
  });

  it('is words in a file that has no footnote for it, and comes in', async () => {
    const project = await taken({ 'a.md': FILE });
    const now = FILE.replace('title: X', 'title: X[^z]').replace('One', 'One[^z]');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('stays as it is in front matter that had it, while an edit beside it comes in', async () => {
    const was = NOTED.replace('title: X', 'title: X[^z]');
    const project = await taken({ 'a.md': was });
    const before = await compiled(project);
    const file = command === 'item ingest' ? was : before['a.md']!;
    const unchanged = await run(project, { 'a.md': file });
    expect(unchanged).toMatchObject({ changedItems: 0, leftOut: [], files: before });
    const now = file.replace('title: X', 'title: Y').replace('End', 'The end');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toBe(
      before['a.md']!.replace('title: X', 'title: Y').replace('End', 'The end'),
    );
  });
});

describe('item ingest: footnotes of a file', () => {
  it('says that the front matter came in where the other changes stay out', async () => {
    const project = await taken({ 'a.md': FILE });
    const now = FILE.replace('title: X', 'title: Y').replace('One', 'One[^z]') + NOTE;
    const { files, leftOut } = await again(project, { 'a.md': now });
    expect(files).toEqual({ 'a.md': FILE.replace('title: X', 'title: Y') });
    expect(leftOut).toEqual([
      expect.stringContaining('its changes after the front matter stay out'),
    ]);
  });

  it('names the mark in front matter beside text that the project would join', async () => {
    const was = '---\ntitle: X\n---\n\n```\na\n```\n\nEnd.\n';
    const project = await taken({ 'a.md': was });
    const now = was.replace('title: X', 'title: X[^z]').replace('End.', '```\nb\n```\n\nEnd.');
    const { files, leftOut } = await again(project, { 'a.md': now + NOTE });
    expect(files).toEqual({ 'a.md': was });
    expect(leftOut).toEqual([
      expect.stringContaining('this mark: "[^z]"'),
      expect.stringContaining("can't keep"),
    ]);
  });

  const TWICE = 'One[^z] two[^z].\n\nEnd.\n\n[^z]: Same words.\n';

  it('names nothing of a file that refers to a footnote twice, and takes an edit in', async () => {
    const project = await taken({ 'a.md': TWICE });
    const before = (await compiled(project))['a.md']!;
    expect(before).toContain('One[^cf1] two[^cf2].');
    expect(await again(project)).toMatchObject({ changedItems: 0, leftOut: [] });
    const { files, leftOut } = await again(project, { 'a.md': TWICE.replace('End', 'The end') });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toBe(before.replace('End', 'The end'));
  });

  it('takes new words of a footnote that a file refers to twice in at both places', async () => {
    const project = await taken({ 'a.md': TWICE });
    const before = (await compiled(project))['a.md']!;
    const { files, leftOut } = await again(project, { 'a.md': TWICE.replace('Same', 'Other') });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toBe(before.replaceAll('Same', 'Other'));
  });

  it('names a third place of a footnote, which the project has at two', async () => {
    const project = await taken({ 'a.md': TWICE });
    const before = await compiled(project);
    const { files, leftOut } = await again(project, { 'a.md': TWICE.replace('End', 'End[^z]') });
    expect(files).toEqual(before);
    expect(leftOut).not.toEqual([]);
  });
});
