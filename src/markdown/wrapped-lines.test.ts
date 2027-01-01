/** A second ingest of a file whose lines wrap beside each kind of inline text. */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { latin1Text } from '../project/files.ts';

/** Each kind of inline text. */
const KINDS = {
  'a short reference': '[b]',
  'a collapsed reference': '[b][]',
  'a full reference over a wrap': '[x\ny][b]',
  'a link': '[x](https://example.com)',
  'a link over a wrap': '[x\ny](https://example.com)',
  'an address': '<https://example.com>',
  'bold text': '**x**',
  'bold text over a wrap': '**x\ny**',
  'italic text': '_x_',
  code: '`x`',
  'code over a wrap': '`x\ny`',
  'code with spaces at a wrap': '`x  \n  y`',
  'code with a backslash at a wrap': '`C:\\\ny`',
  'a footnote': 'z[^cf1]',
  'a placeholder': '<$wc>',
  'a character reference': '&amp;',
  'escaped marks': '\\*x\\*',
  Chinese: '中',
  'bold Chinese': '**中**',
  'code in a link': '[`x`](https://example.com)',
};

/** Where the inline text stands in the lines of a block. */
const PLACES = {
  'at the start of a line': (inline: string) => `one two\n${inline} three`,
  'at the end of a line': (inline: string) => `one two ${inline}\nthree`,
  'on both sides of a wrap': (inline: string) => `one ${inline}\n${inline} three`,
  'in a list': (inline: string) =>
    `* one ${inline.replaceAll('\n', '\n  ')}\n  ${inline.replaceAll('\n', '\n  ')} three`,
  'in a quote': (inline: string) =>
    `> one ${inline.replaceAll('\n', '\n> ')}\n> ${inline.replaceAll('\n', '\n> ')} three`,
};

/** A file that holds a block, what its inline text refers to, and a paragraph to edit. */
const fileOf = (block: string) =>
  `[b]: https://example.org\n\nfirst one\n\n${block}\n\n[^cf1]: note`;

/** The RTF of each item of `a.md`. */
async function rtfOf(project: Blank): Promise<string[]> {
  const read = async ({ id }: { id: string }) =>
    latin1Text(
      await project.files.promises.readFile(
        path.join(project.dir, 'Files', 'Data', id, 'content.rtf'),
      ),
    );
  return Promise.all((await itemsOf(project, 'a.md')).map(read));
}

describe.each(['spaced', 'spaced, rich', 'unspaced', 'unspaced, rich'] as const)(
  'a file that wraps, in a format that is %s',
  (spacing) => {
    it.each(Object.entries(KINDS))(
      'is no change with %s, and takes an edit elsewhere',
      async (_, inline) => {
        const file = fileOf(
          Object.values(PLACES)
            .map((block) => block(inline))
            .join('\n\n'),
        );
        const project = await blocksTaken(file, SPACINGS[spacing]);
        const rtf = await rtfOf(project);
        expect(rtf.join('')).not.toContain('\\u10 ');
        const before = (await compiled(project))['a.md']!;
        // A format with no space between paragraphs writes no empty lines, and takes those of the file as a change.
        const same = SPACINGS[spacing].spaces ? file : before;
        expect(await again(project, { 'a.md': same })).toMatchObject({
          leftOut: [],
          changedItems: 0,
        });
        expect(await rtfOf(project)).toEqual(rtf);
        const edited = await again(project, { 'a.md': same.replace('first one', 'first words') });
        expect(edited).toMatchObject({ leftOut: [], changedItems: 1 });
        expect(edited.files['a.md']).toBe(before.replace('first one', 'first words'));
      },
    );
  },
);
