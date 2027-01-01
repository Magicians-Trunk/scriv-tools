import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { A, changed, formsOf, made, read, save } from '../../test/editable-project.ts';
import { latin1Text } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { markdownTree } from './markdown-tree.ts';
import { treeMarkdown } from './tree-markdown.ts';

/** Item A's RTF as saved. */
const rtfOf = async (dir: string, files: MemoryFiles) =>
  latin1Text(await files.promises.readFile(path.join(dir, 'Files', 'Data', 'A', 'content.rtf')));

/** Item A's RTF once the Markdown's change is saved. */
async function savedAs(text: string, change: (markdown: string) => string) {
  const { dir, files, model } = await read([A(text)]);
  const forms = await formsOf(model);
  await save(model, made(await forms.markdownEdits(change(forms.markdown))));
  return await rtfOf(dir, files);
}

/** Markdown read and written again. */
const again = (markdown: string) => treeMarkdown(markdownTree(markdown));

describe('a placeholder in Markdown', () => {
  it('shows a placeholder as the text holds it, with the backslash that keeps one as written', async () => {
    const { markdown } = await formsOf((await read([A(String.raw`<$n> and \\<$n>`)])).model);
    expect(markdown).toContain(String.raw`<$n> and \<$n>` + '\n');
  });

  it('writes a typed placeholder as one the compile fills in', async () => {
    expect(await changed([A('one')], (text) => text.replace('one', 'part <$n>'))).toContain(
      'part 1',
    );
  });

  it('writes a backslash typed before a placeholder into the text, so the compile prints the tag', async () => {
    const typed = String.raw`\<$n>: a placeholder`;
    expect(await savedAs('one', (text) => text.replace('one', typed))).toContain(
      String.raw`\\<$n>: a placeholder`,
    );
    expect(await changed([A('one')], (text) => text.replace('one', typed))).toContain(
      '<$n>: a placeholder',
    );
  });

  it('keeps a placeholder held as written when the words around it change', async () => {
    expect(
      await changed([A(String.raw`a \\<$n> b`)], (text) => text.replace(' b', ' c')),
    ).toContain('a <$n> c');
  });

  it('keeps the backslash Scrivener prints before <$linkID>', async () => {
    const { markdown } = await formsOf((await read([A(String.raw`see \\<$linkID>`)])).model);
    expect(markdown).toContain(String.raw`see \<$linkID>` + '\n');
  });

  it('shows code as the characters it holds, placeholders and backslashes alike', async () => {
    const span = String.raw`<$Scr_Cs::0>\\<$n><!$Scr_Cs::0>`;
    const block = '<$Scr_Ps::1><$title><!$Scr_Ps::1>';
    const styles = [STYLES.codeSpan, STYLES.codeBlock];
    const { markdown } = await formsOf(
      (await read([A(`use ${span}${PARA}${block}`, styles)])).model,
    );
    expect(markdown).toContain('use `' + String.raw`\<$n>` + '`\n\n```\n<$title>\n```\n');
  });

  it('writes code as typed, a placeholder in it filled in as Scrivener reads one', async () => {
    const typed = 'use `' + String.raw`\<$n>` + '` here\n\n```\n<$title> of <$n>\n```';
    const out = await changed([A('one')], (text) => text.replace('one', typed));
    expect(out).toContain('use `<$n>` here');
    expect(out).toContain('A of 1');
  });
});

describe('backslashes before a placeholder in Markdown', () => {
  it('reads one as the text holds it, and an escaped one as a backslash of its own', () => {
    const paragraph = markdownTree(String.raw`a \<$n> \\<$n> \\\<$n> \<b \*`).children[0]!;
    expect(paragraph).toMatchObject({
      children: [{ type: 'text', value: String.raw`a \<$n> \<$n> \\<$n> <b *` }],
    });
  });

  it('writes them so that they read back the same', () => {
    for (const markdown of [
      String.raw`a \<$n> b`,
      String.raw`\\\<$n>`,
      String.raw`*\<$n>* and \\*<$n>*`,
      String.raw`\<$n>\<$n>`,
    ]) {
      expect(again(markdown)).toBe(`${markdown}\n`);
    }
  });
});
