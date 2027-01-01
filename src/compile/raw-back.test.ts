import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACING_NAMES, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { latin1Text, textBytes } from '../project/files.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

/** Raw markup, with an edit that its words take. */
const EDITS: readonly [name: string, block: string, from: string, to: string][] = [
  ['a word', '<div>\nsome words\n</div>', 'some words', 'new words'],
  ['a tag', '<div>\nsome words\n</div>', '<div>', '<div class="a">'],
  ['a line that comes', '<div>\nsome words\n</div>', 'some words', 'some words\nmore'],
  ['a line that goes', '<div>\none\ntwo\n</div>', 'one\n', ''],
  ['a word beside an empty line', '<pre>\none\n\ntwo\n</pre>', 'two', 'three'],
  ['an empty line that comes', '<pre>\none\ntwo\n</pre>', 'one\n', 'one\n\n'],
  ['a word of a comment', '<!-- one -->', 'one', 'two'],
  ['a word beside HTML in a line', 'some <b>bold</b> words', 'some', 'new'],
  ['a word in HTML in a line', 'some <b>bold</b> words', 'bold', 'strong'],
  ['a word of a second alert', '> [!NOTE]\n> one\n\n> [!TIP]\n> two', 'two', 'three'],
  ['the address of a link definition', '[a]: https://a.example', 'a.example', 'b.example'],
  ['marks that the lines show', '<div>\na \\* b\n</div>', 'b', '*c* & "d"'],
];

describe('an alert that comes in', () => {
  it.each(['spaced', 'spaced, rich'] as const)(
    'compiles to the same text, escaped or not: %s',
    async (spacing) => {
      const text = 'First.\n\n> [!NOTE]\n> one\n\n> [!TIP]\n> two\n\nLast.\n';
      const project = await blocksTaken(text, SPACINGS[spacing]);
      expect(await compiled(project)).toEqual({ 'a.md': text });
    },
  );
});

describe.each(COMMANDS)('$command: a change to raw markup', ({ run }) => {
  it.each(EDITS.flatMap((edit) => SPACING_NAMES.map((spacing) => [...edit, spacing] as const)))(
    'takes in %s, and compiles to the file: %s, %s, %s, %s',
    async (_, block, from, to, spacing) => {
      const project = await blocksTaken(`First.\n\n${block}\n\nLast.\n`, SPACINGS[spacing]);
      const was = (await compiled(project))['a.md']!;
      const now = was.replace(from, () => to);
      expect(now).not.toBe(was);
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
      // The project holds the change, so the same file changes nothing more.
      const more = await run(project, { 'a.md': now });
      expect(more).toMatchObject({ files: { 'a.md': now }, leftOut: [] });
    },
  );

  it.each([
    ['a new block', 'First.', 'First.\n\n<p>new</p>'],
    ['a block that goes', '<div>\nsome words\n</div>\n\n', ''],
    ['words in the place of a block', '<div>\nsome words\n</div>', 'Some words.'],
  ])('leaves %s out, with its reason, and changes nothing', async (_, from, to) => {
    const text = 'First.\n\n<div>\nsome words\n</div>\n\nLast.\n';
    const project = await blocksTaken(text, SPACINGS.spaced);
    const was = (await compiled(project))['a.md']!;
    expect(was).toContain(from);
    const { files, leftOut } = await run(project, { 'a.md': was.replace(from, to) });
    expect(files).toEqual({ 'a.md': was });
    expect(leftOut).toHaveLength(1);
  });

  it('takes in an edit of the block and of the text beside it', async () => {
    const text = 'First.\n\n<div>\nsome words\n</div>\n\nLast.\n';
    const project = await blocksTaken(text, SPACINGS.spaced);
    const now = 'First new.\n\n<div>\nnew words\n</div>\n\nLast new.\n';
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']!.trimEnd()).toBe(now.trimEnd());
  });

  // Raw markup takes no space, so an empty paragraph of it holds the line break that ends the file.
  it.each(
    (
      [
        ['takes in the last text', 'Last.', /\n+Last\./, '\nLast.'],
        ['is last once the text after it goes', 'Last.', /\n+Last\./, ''],
        ['is last once two texts after it go', 'Last.\n\nEnd.', /\n+Last\.\n+End\./, ''],
        ['has new text after it', 'Last.', /(\n+)Last\./, '$1New.$1Last.'],
      ] as const
    ).flatMap((edit) =>
      (['spaced', 'spaced, rich'] as const).map((spacing) => [...edit, spacing] as const),
    ),
  )('keeps the line break that ends the file where it %s', async (_, end, from, to, spacing) => {
    const project = await blocksTaken(`First.\n\n<div>x</div>\n\n${end}\n`, SPACINGS[spacing]);
    const was = (await compiled(project))['a.md']!;
    const now = was.replace(from, to);
    expect(now).not.toBe(was);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('keeps the line breaks that end the file where new text comes after markup alone', async () => {
    const project = await blocksTaken('<div>x</div>\n\n', SPACINGS.spaced);
    const now = '<div>x</div>\n\nNew.\n\n';
    expect(await run(project, { 'a.md': now })).toMatchObject({
      files: { 'a.md': now },
      leftOut: [],
    });
  });

  describe('where each paragraph is on its own line', () => {
    const TEXT = 'First.\n\n<div>\none\ntwo\n</div>\n\nLast.\n\nEnd.\n';

    const taken = async (edit: (text: string) => string) => {
      const project = await blocksTaken(TEXT, SPACINGS.unspaced);
      const was = (await compiled(project))['a.md']!;
      expect(was).toBe('First.\n<div>\none\ntwo\n</div>\nLast.\nEnd.');
      const now = edit(was);
      expect(now).not.toBe(was);
      return { was, now, ...(await run(project, { 'a.md': now })) };
    };

    it.each<[string, (text: string) => string]>([
      ['the text after it', (text) => text.replace('Last.', 'Last new.')],
      ['the text before it', (text) => text.replace('First.', 'First new.')],
      ['it and the text after it', (text) => text.replace('two', 'three').replace('End', 'Stop')],
      ['its last line', (text) => text.replace('</div>', '</div >')],
      ['a line of the text that goes', (text) => text.replace('Last.\n', '')],
      [
        'each of its lines',
        (text) => text.replace('<div>\none\ntwo\n</div>', '<div >\nnew\nwords\n</div >'),
      ],
      ['all the text after it, which goes', (text) => text.replace('\nLast.\nEnd.', '')],
      ['a line between two lines of the text', (text) => text.replace('End', 'New.\nEnd')],
    ])('takes in an edit of %s', async (_, edit) => {
      const { now, files, leftOut } = await taken(edit);
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    });

    it('leaves an edit of each line of it and of the text out, with one reason', async () => {
      const { was, files, leftOut } = await taken((text) => text.replaceAll(/[a-z]+/g, '$&x'));
      expect(files).toEqual({ 'a.md': was });
      const reason: unknown = expect.stringContaining('HTML has no place in the text');
      expect(leftOut).toEqual(leftOut.map(() => reason));
      expect(leftOut).not.toHaveLength(0);
    });

    it.each<[string, (text: string) => string]>([
      ['a line that came', (text) => text.replace('</div>\n', '</div>\nNew.\n')],
      [
        'an edit of both sides of its end',
        (text) => text.replace('</div>\nLast.', '</p>\nLast new.'),
      ],
    ])('leaves %s out where it can be of the markup or of the text', async (_, edit) => {
      const { was, files, leftOut } = await taken(edit);
      expect(files).toEqual({ 'a.md': was });
      expect(leftOut).toHaveLength(1);
    });
  });
});

describe('a second ingest of HTML with text after it', () => {
  it.each(SPACING_NAMES)('changes nothing where the compile is %s', async (spacing) => {
    const text = 'First.\n\n<div>\nsome words\n</div>\n\nLast.\n';
    const project = await blocksTaken(text, SPACINGS[spacing]);
    const files = await compiled(project);
    expect(await again(project, { 'a.md': text })).toMatchObject({ files, leftOut: [] });
  });
});

describe('a paragraph that comes in below text that ends in a line feed', () => {
  it('stands apart from it by the empty line that the compile writes there', async () => {
    const project = await blocksTaken('One.\n\nTwo.\n', SPACINGS.unspaced);
    const [item] = await itemsOf(project, 'a.md');
    const file = path.join(project.dir, 'Files', 'Data', item!.id, 'content.rtf');
    const rtf = latin1Text(await project.files.promises.readFile(file));
    await project.files.writeAll([[file, textBytes(rtf.replace('One.', 'One.\\u10 ?'))]]);
    expect(await compiled(project)).toEqual({ 'a.md': 'One.\n\nTwo.' });
    const files = { 'a.md': 'One.\n\nNew.\n\nTwo.' };
    expect(await uncompiled(project, files)).toMatchObject({ files, leftOut: [] });
  });
});
