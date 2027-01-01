import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { A, changed, formsOf, made, read, reread, save } from '../../test/editable-project.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { readMarkdown } from './read-markdown.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { styleRoles } from './style-mapping.ts';
import { isThere } from '../project/file-reads.ts';

const roles = styleRoles({ styles: [] });
const back = (markdown: string) => markdownParagraphs(readMarkdown(markdown), [], roles);
const holding = (text: string): WrittenParagraph[] => [{ text: [{ text }] }];

describe('a picture on another site in Markdown', () => {
  it.each(['https://example.com/map.png', 'http://example.com/a', '//example.com/a.png'])(
    'saves as the words that name it, for %s',
    async (address) => {
      const typed = `Harbour map: ![Map](${address}) and words after it.`;
      const { dir, files, model } = await read([A('one')]);
      const forms = await formsOf(model);
      await save(model, made(await forms.markdownEdits(forms.markdown.replace('one', typed))));
      const { documents } = await reread(dir, files);
      expect((await documents.promises.text('A')).paragraphs[0]!.content).toMatchObject([
        { kind: 'text', text: typed },
      ]);
      expect(
        await isThere(files.promises, path.join(dir, 'Files', 'Data', 'A', 'content.rtf')),
      ).toBe(true);
      expect((await formsOf(await reread(dir, files))).markdown).toContain(typed);
    },
  );

  it('compiles as it stands', async () => {
    const typed = '![Map](https://example.com/map.png)';
    expect(await changed([A('one')], (text) => text.replace('one', typed))).toContain(typed);
  });

  it.each([
    'a ![one](https://example.com/1.png) b ![two](//example.com/2.png)',
    '![a_b](https://example.com/a_b.png "Its title") end',
    '[![badge](https://example.com/b.svg)](https://example.com)',
    '![](https://example.com/a.png)',
    String.raw`\![a](https://example.com/a.png) and \\![b](https://example.com/b.png)`,
    '![a](a.png) and ![b](<https://example.com/b.png>) and wow![',
  ])('shows the words a document holds, and reads them back: %s', (text) => {
    expect(back(paragraphsMarkdown(holding(text), roles))).toEqual(holding(text));
  });

  it('shows with no escapes, and stays in its table cell', () => {
    const cell = { table: 0, row: 0, column: 0, part: 0 };
    const inCell = [{ ...holding('![a|b](https://example.com/a.png)')[0]!, cell }];
    const markdown = paragraphsMarkdown(inCell, roles);
    expect(markdown).toContain(String.raw`| ![a\|b](https://example.com/a.png) |`);
    expect(back(markdown)).toEqual(inCell);
  });

  it('keeps the look of the words around it, and the address that a definition gives', () => {
    expect(back('**![a][pic]** b\n\n[pic]: https://example.com/a.png\n')).toEqual([
      { text: [{ text: '![a](https://example.com/a.png)', bold: true }, { text: ' b' }] },
    ]);
  });
});
