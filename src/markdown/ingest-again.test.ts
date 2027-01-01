import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { again, changeLast, itemsOf, SECTIONS, taken, wrapped } from '../../test/ingest-again.ts';
import { blank, compiled, ingested, ROOT, titledTexts } from '../../test/ingested-folder.ts';
import { changedAgain, takenTwice } from '../../test/random-ingest.ts';
import type { RandomTaken } from '../../test/random-ingest.ts';
import { CHANGES } from '../../test/random-markdown.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';

/** Converts rich text to MultiMarkdown, with Markdown's punctuation in the text escaped. */
function escapes(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = { convert: true };
}

describe('ingestByRules again: front matter', () => {
  it('brings an edit of the front matter back to its item, with a snapshot', async () => {
    const project = await taken({ 'a.md': '---\ntitle: Old\n---\n\nWords.\n' });
    const text = '---\ntitle: New\ntags:\n  - x\n---\n\nWords.\n';
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(result.files).toEqual({ 'a.md': text });
    const [front] = await itemsOf(project, 'a.md');
    expect(result.updated).toEqual([{ file: 'a.md', items: [front!.id], isWhole: true }]);
    const snapshots = `${project.dir}/Snapshots/${front!.id}.snapshots`;
    expect(await project.files.promises.readdir(snapshots)).toContain('index.xml');
  });

  it('takes new text in between the front matter and the text of its page', async () => {
    const front = '---\ntitle: X\n---\n';
    const project = await taken({ 'a.md': `${front}\nWords.\n` });
    const now = `${front}\n# New\n\nWords.\n`;
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': now } });
  });

  it.each([
    ['new text', '# New\n'],
    ['new HTML, which has no place in the project,', '<div>a</div>\n'],
  ])('names %s right after front matter alone, and changes nothing', async (_, added) => {
    const front = '---\ntitle: X\n---\n';
    const project = await taken({ 'a.md': front });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': `${front}\n${added}` });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: before });
    expect(result.leftOut).toEqual([expect.stringContaining('right after the front matter')]);
  });

  it('names an edit of front matter that the compile writes otherwise than its item', async () => {
    const was = '---\ntitle: Old\n---\n\nWords.\n';
    const project = await taken({ 'a.md': was }, (made) => {
      made.compileSettings!.projectSettings.replacements.push({ replace: 'Old', with: 'Odd' });
    });
    const result = await again(project, { 'a.md': was.replace('Old', 'New') });
    expect(result).toMatchObject({ changedItems: 0, leftOut: [expect.stringContaining('front')] });
  });

  it('takes front matter in that ends the file with no line end', async () => {
    const project = await taken({ 'a.md': '---\ntitle: X\n---' });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    expect(await compiled(project)).toEqual({ 'a.md': '---\ntitle: X\n---' });
  });

  it.each([
    ['comes', 'Words.\n', '---\ntitle: New\n---\n\nWords.\n'],
    ['goes', '---\ntitle: Old\n---\n\nWords.\n', 'Words.\n'],
  ])('names the front matter that %s, and changes nothing', async (_, was, now) => {
    const project = await taken({ 'a.md': was });
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: { 'a.md': was } });
    expect(result.leftOut).toEqual([
      'a.md: its front matter changed, and no item of the file holds the front matter alone. So the project keeps what it had.',
    ]);
  });
});

describe('ingestByRules again: what it changes and leaves out', () => {
  it('says which files changed items, and that none came in whole where it leaves one out', async () => {
    const files = { 'a.md': '---\ntitle: Old\n---\n\nWords.\n', 'b.md': 'Bee words.\n' };
    const project = await taken(files);
    const edited = { ...files, 'b.md': 'Bee sounds.\n' };
    expect((await again(project, edited)).updated).toMatchObject([{ file: 'b.md', isWhole: true }]);
    const left = { ...edited, 'a.md': 'Words.\n', 'b.md': 'Bee hums.\n' };
    expect((await again(project, left)).updated).toMatchObject([{ file: 'b.md', isWhole: false }]);
  });

  it('gives a title that a person changed back to the file, and names it', async () => {
    const project = await taken({ 'a.md': SECTIONS }, titledTexts);
    const item = await changeLast(project, (held) => {
      held.title = 'My own';
    });
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(result.titles).toEqual([{ item, was: 'My own', now: 'B' }]);
  });

  it('names each item whose file is gone from the folder, and keeps it', async () => {
    const project = await taken({ 'a.md': 'One.\n', 'b.md': 'Two.\n' });
    const [item] = await itemsOf(project, 'b.md');
    await project.files.promises.rm(`${ROOT}/b.md`);
    const result = await again(project);
    expect(result).toMatchObject({ newItems: 0, changedItems: 0 });
    expect(result.files).toEqual({ 'a.md': 'One.\n', 'b.md': 'Two.\n' });
    expect(result.leftOut).toEqual([]);
    expect(result.standing).toEqual([
      `b.md: the folder does not hold this file. Its items stay as they are: "b" [${item!.id}].`,
    ]);
  });

  it('names the text that comes in a file that was empty', async () => {
    const project = await taken({ 'a.md': '' });
    const result = await again(project, { 'a.md': 'Words.\n' });
    expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': '' } });
    expect(result.leftOut).toEqual([expect.stringContaining('It cannot map back')]);
  });

  it('brings a quote back that lost words and their marks', async () => {
    const project = await taken({ 'a.md': '> a *b* c\n\nEnd.\n' });
    const result = await again(project, { 'a.md': '> a c\n\nEnd.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toContain('> a c\n');
  });

  it('takes the values of placeholders as the file has them, and names a change between two', async () => {
    const text = 'See <$title> and <$title> now.\n';
    const project = await taken({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const result = await again(project, { 'a.md': text.replace('and', 'or') });
    expect([result.changedItems, result.leftOut.length]).toContain(1);
  });

  it.each([
    ['bold', 'Hi **you** there.\n', 'MultiMarkdown'],
    ['code', 'Hi `you` there.\n', 'Default'],
  ])('changes nothing again where the format writes no marks for %s', async (_, text, format) => {
    const project = await blank({ 'a.md': text });
    await ingested(project, format);
    const { result } = await ingested(project, format);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  });

  it.each([
    ['a quote beside a quote', '> a\n\n# T\n\n> b\n', '> a\n\n> b\n', '> b'],
    ['a new quote beside a quote', '> a\n', '> a\n\n> b\n', '> b'],
    ['two quotes in the place of a paragraph', 'x\n', '> a\n\n> b\n', '> b'],
    ['code beside code', '```\na\n```\n\nb\n', '```\na\n```\n\n```\nb\n```\n', '```'],
  ])('names a change that puts %s, and changes nothing', async (_, was, now, line) => {
    const project = await taken({ 'a.md': was });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: before });
    expect(result.leftOut).toEqual([
      `a.md: its changes stay out, since a project can't keep "${line}" apart from the text that they put beside it.`,
    ]);
  });

  it.each(['\\---', 'a \\* b'])(
    'keeps %j, an escape that the compile never writes',
    async (escaped) => {
      const project = await taken({ 'a.md': `${escaped}\n` }, escapes);
      expect(await compiled(project)).toEqual({ 'a.md': `${escaped}\n` });
      expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    },
  );

  it('takes each escape that the compile writes as the text it stands for', async () => {
    const lines = [
      [
        'R &amp; D \\\\ \\` x\\*x \\_ \\{ \\} \\[ \\] \\< \\> \\| \\^ \\~ \\#',
        'R & D \\ ` x*x _ { } [ ] < > | ^ ~ #',
      ],
      ['1986\\. It was', '1986. It was'],
      ['2\\) two', '2) two'],
      ['\\- dash', '- dash'],
      ['\\+ plus', '+ plus'],
    ];
    const text = `${lines.map(([escaped]) => escaped).join('\n\n')}\n`;
    const project = await taken({ 'a.md': text }, escapes);
    const [item] = await itemsOf(project, 'a.md');
    const model = await readForEditing(await openInMemory(project.dir, project.files));
    const document = await model.documents.promises.text(item!.id);
    expect(
      readParagraphs(model.project, document).map(({ style, text: pieces }) => ({
        style,
        text: pieces.map((piece) => piece.text).join(''),
      })),
    ).toEqual(lines.map(([, typed]) => ({ style: undefined, text: typed })));
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each([
    ['code', 'a `\\*` b\n', 'a `*` b\n'],
    ['a code block', '```\n\\*\n```\n', '```\n*\n```\n'],
  ])('brings an escape that goes from %s back', async (_, was, now) => {
    const project = await taken({ 'a.md': was });
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
  });

  it('keeps a new paragraph that an escape starts out, where the project would compile it otherwise', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne.\n' }, escapes);
    const before = await compiled(project);
    const now = before['a.md']!.replace('One.\n', 'One.\n\nw 1\\. x\n');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ changedItems: 0, files: before });
    expect(result.leftOut).toEqual([
      'a.md: its changes stay out, since the project would compile them otherwise than the file says. So each later ingest would find a change.',
    ]);
  });

  it('brings a word of a heading that is raw markup back', async () => {
    const text = '# A [x](https://a.example "t")\n\n| a | b |\n|---|---|\n| c | d |\n';
    const project = await taken({ 'a.md': text });
    const now = (await compiled(project))['a.md']!.replace('[x', '[y');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
  });

  it('keeps two paragraphs apart where a new one comes after a quote', async () => {
    const project = await taken({ 'a.md': '> a\n\nb\n' });
    const result = await again(project, { 'a.md': '> a\n\nnew\n\nb\n' });
    expect(result.files['a.md']).toContain('\nnew\n\nb\n');
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('changes nothing again where a layout writes text that the file never had', async () => {
    const project = await taken({ 'a.md': '<div>x</div>\n\nWords.\n' }, wrapped);
    expect((await compiled(project))['a.md']).toContain('::: {file}');
    expect(await again(project)).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
    const result = await again(project, { 'a.md': '<div>x</div>\n\nNew *words*.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toMatch(/::: \{file\}[^]*New \*words\*\.[^]*:::/);
  });

  it.each([
    ['a character reference', 'One two.\n', 'One &amp; two.\n', 'One &amp; two.\n'],
    [
      'a character reference in a new paragraph',
      'One.\n',
      'One.\n\nTwo &amp; `&amp;`.\n',
      'One.\n\nTwo &amp; `&amp;`.\n',
    ],
    [
      'a character reference that means markup',
      'One two.\n',
      'One &lt;b> two.\n',
      'One &lt;b> two.\n',
    ],
    [
      'a character reference that makes another',
      'One two.\n',
      'One &amp;lt; two.\n',
      'One &amp;lt; two.\n',
    ],
    ['a hard break', 'One two  \nthree four.\n', 'One two  \n four.\n', 'One two  \nfour.\n'],
    ['a list mark', '1. one two\n2. x\n', '1.  two\n2. x\n', '1. two\n2. x\n'],
  ])('brings a word beside %s back, and changes nothing again', async (_, was, now, text) => {
    const project = await taken({ 'a.md': was });
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': text } });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('names raw markup that text takes the place of, and changes nothing', async () => {
    const texts = { 'a.md': '<div>x</div>\n\nText.\n' };
    const project = await taken(texts);
    const result = await again(project, { 'a.md': 'y\n\nText.\n' });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: texts });
    expect(result.leftOut).toEqual([expect.stringContaining('It cannot map back')]);
  });

  it('brings a new section in as text of the item before it where no layout writes titles', async () => {
    const text = `${SECTIONS}\n# C\n\nThird words.\n`;
    const project = await taken({ 'a.md': SECTIONS });
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(result.files['a.md']).toContain('\n# C\n\nThird words.');
  });

  it('names a new section, once, that compiles the same beside an item and in it', async () => {
    const project = await taken({ 'a.md': SECTIONS }, titledTexts);
    const result = await again(project, { 'a.md': `${SECTIONS}\n# C\n\nThird words.\n` });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0 });
    expect(result.leftOut).toEqual([expect.stringContaining('It compiles the same at 3 places')]);
  });

  it('brings a changed word back in text that has the marks of the compile', async () => {
    const text = '- a\n- b _c_\n\n| A | B |\n|---|---|\n| d | e |\n\n“f” — g[^1].\n\n[^1]: Note.\n';
    const project = await taken({ 'a.md': text });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': text.replace('| e |', '| new |') });
    expect(result.leftOut).toEqual([]);
    expect(result.files['a.md']).toBe(before['a.md']!.replace('| e |', '| new |'));
  });
});

describe('ingestByRules again: lists', () => {
  it.each([
    ['*', 'Intro.\n\n* one\n* two\n'],
    ['-', 'Intro.\n\n- one\n- two\n'],
  ])('brings a word change back, in a list with %s marks', async (mark, was) => {
    const project = await taken({ 'a.md': was });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': was.replace(`${mark} two`, `${mark} two now`) });
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(result.files).toEqual({ 'a.md': before['a.md']!.replace('* two', '* two now') });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});

describe('ingestByRules again: footnotes', () => {
  const NOTED = 'A[^a] b[^b].\n\n[^a]: One.\n\n[^b]: “Two”.\n';

  it.each([
    ['is new', `${NOTED.replace('b[', 'b[^c] c[')}\n[^c]: Three.\n`],
    ['is new, with another', `${NOTED.replace('b[', 'b[^c] c[^d] d[')}\n[^c]: C.\n\n[^d]: D.\n`],
    ['is new, with nothing that refers to it', `${NOTED}\n[^c]: Three.\n`],
  ])('names a footnote that %s, and changes nothing', async (_, text) => {
    const project = await taken({ 'a.md': NOTED });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: before });
    expect(result.leftOut).not.toEqual([]);
  });

  it.each([
    ['has another text', (text: string) => text.replace('One.', 'Other.')],
    [
      'goes',
      (text: string) =>
        text.replace('A[^cf1] b[^cf2]', 'A b[^cf1]').replace('[^cf1]: One.\n\n[^cf2]', '[^cf1]'),
    ],
  ])(
    'takes a footnote that %s into its item, so that the next ingest finds no change',
    async (_, change) => {
      const project = await taken({ 'a.md': NOTED });
      const text = change((await compiled(project))['a.md']!);
      const result = await again(project, { 'a.md': text });
      expect(result).toMatchObject({
        leftOut: [],
        newItems: 0,
        changedItems: 1,
        files: { 'a.md': text },
      });
      expect(await again(project, { 'a.md': text })).toMatchObject({
        leftOut: [],
        changedItems: 0,
      });
    },
  );

  it('changes no code that holds the words of a footnote whose text changed', async () => {
    const coded = '```\n[^cf1]: One.\n```\n\nA[^cf1] b.\n\n[^cf1]: One.\n';
    const project = await taken({ 'a.md': coded });
    const text = (await compiled(project))['a.md']!.replace(/One\.\n$/, 'Other.\n');
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({
      leftOut: [],
      newItems: 0,
      changedItems: 1,
      files: { 'a.md': text },
    });
    expect(text).toContain('```\n[^cf1]: One.\n```');
  });

  it('keeps a new footnote and the words beside it out, and names the footnote', async () => {
    const project = await taken({ 'a.md': 'A b[^a].\n\n[^a]: One.\n' });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': 'A c[^z] b[^a].\n\n[^a]: One.\n\n[^z]: Zed.\n' });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: before });
    expect(result.leftOut).toEqual([
      'a.md: its changes stay out, since a footnote can\'t map back to an item, and the file adds this one: "[^z]: Zed.".',
    ]);
  });

  it('keeps a definition that an item holds as raw markup, where the file lacks a paragraph of that item', async () => {
    const noted = 'A[^a] b.\n\n### C\n\n[^a]: One two.\n';
    const project = await taken({ 'a.md': noted }, titledTexts);
    const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
    const opened = await openInMemory(project.dir, project.files);
    const { documents } = await readForEditing(opened);
    const at = readParagraphs(opened, await documents.promises.text(id)).length;
    const written = [{ text: 'Mine.' }];
    const edit = { kind: 'insert' as const, at, paragraphs: written };
    await saveProject(opened, {
      documents: await applyEdits(opened, documents.promises, [{ item: id, edit }]),
    });
    const before = await compiled(project);
    const result = await again(project, { 'a.md': noted });
    expect(result).toMatchObject({ newItems: 0, changedItems: 0, files: before });
    expect(result.leftOut).toEqual([
      'a.md: its changes stay out, since the project would compile them otherwise than the file says. So each later ingest would find a change.',
    ]);
    expect(before['a.md']).toContain('[^a]: One two.');
  });

  it('brings a change beside a footnote back, whatever the labels', async () => {
    const project = await taken({ 'a.md': NOTED });
    const result = await again(project, { 'a.md': NOTED.replace('A[', 'New[') });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toContain('New[^cf1] b[^cf2].');
  });
});

describe.each(
  [false, true].flatMap((titled) => [1000, 1001, 1002].map((seed) => ({ titled, seed }))),
)('ingestByRules: a made-up file, titles $titled, seed $seed', ({ titled, seed }) => {
  let file: RandomTaken;
  beforeAll(async () => {
    file = await takenTwice(seed, titled);
  });

  it('keeps each word once, and changes nothing again', () => {
    expect(file.faults).toEqual([]);
  });

  it.each(CHANGES)('takes or names a change: %s', async (kind) => {
    const { faults, outcome } = await changedAgain(file, kind);
    expect(faults).toEqual([]);
    expect(outcome).toBeDefined();
  });
});
