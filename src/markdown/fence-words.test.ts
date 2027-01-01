/** Code blocks whose fence says more than a language, by the rules path. */
import { describe, expect, it } from 'vite-plus/test';
import { itemsOf } from '../../test/ingest-again.ts';
import {
  compiled,
  converting,
  fromFolder,
  ingested,
  modelOf,
  put,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import { compileModel } from '../compile/compile.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import { readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readItems, shownOf } from './item-forms.ts';
import { itemEdits } from './item-imports.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { styleRoles } from './style-mapping.ts';

const STYLE = 'Code Block with Fence Line';

const file = (...blocks: string[]) => `# H\n\nBefore.\n\n${blocks.join('\n\n')}\n\nAfter.\n`;

const fence = (words: string, code = 'if (a) {\n\n  b*c*d\n}') => `\`\`\`${words}\n${code}\n\`\`\``;

const reasonsOf = ({ classification }: Awaited<ReturnType<typeof ingested>>) =>
  classification.files.flatMap(({ constructs }) => constructs.flatMap(({ why }) => why ?? []));

/** The paragraphs of `a.md`'s last item, and what gives it others, as an editor's save does. */
async function lastItem(project: Blank) {
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const roles = styleRoles(model.project);
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const item = flatten(model.project.binder).find((each) => each.id === id)!;
  const read = await readItems(model, [item]);
  const shown = shownOf(read[0]!, roles);
  return {
    paragraphs: shown,
    markdown: paragraphsMarkdown(shown, roles),
    change: async (paragraphs: WrittenParagraph[]) => {
      const { edits } = await itemEdits(model, read, [{ item: id, paragraphs }], roles);
      await saveProject(model.project, { documents: await withEdits(model, new Map(), edits) });
    },
  };
}

/** Whether a paragraph is the first line of a block, in its style. */
const isSaid = ({ text }: WrittenParagraph) => text[0]?.style === 'Fence Line';

/** The project after a person types this first line of a block. */
async function typed(words: string) {
  const project = await fromFolder({ 'a.md': file(fence('js one', 'x')) });
  await ingested(project);
  const { paragraphs, change } = await lastItem(project);
  await change(
    paragraphs.map((each) =>
      isSaid(each) ? { ...each, text: [{ ...each.text[0]!, text: words }] } : each,
    ),
  );
  return project;
}

/** What the compile warns of. */
async function warningsOf(project: Blank): Promise<string[]> {
  const warnings: CompileWarning[] = [];
  await compileModel(await modelOf(project, 'GitHub'), {
    onLeftAsWritten: () => {},
    onWarning: (warning) => warnings.push(warning),
  });
  return warnings.map(({ message }) => message);
}

describe('a code block with words after its language', () => {
  it.each(['js [vite.config.js]', 'js twoslash', 'rust,ignore', 'js {1,3} title="a_b*c*"'])(
    'comes in as code and compiles to the same Markdown: %s',
    async (words) => {
      const project = await fromFolder({ 'a.md': file(fence(words)) });
      expect(reasonsOf(await ingested(project))).toEqual([]);
      expect(await compiled(project)).toEqual({ 'a.md': file(fence(words)) });
      expect(await warningsOf(project)).toEqual([]);
    },
  );

  it('holds the words in its first line, in a style of their own', async () => {
    const project = await fromFolder({ 'a.md': file(fence('js [a.js]', 'x')) });
    await ingested(project);
    const { paragraphs } = await lastItem(project);
    expect(paragraphs.filter(({ style }) => style === STYLE).map(({ text }) => text)).toEqual([
      [{ text: 'js [a.js]', style: 'Fence Line' }],
      [{ text: 'x' }],
    ]);
  });

  it('comes in the same where the compile converts rich text', async () => {
    const project = await fromFolder({ 'a.md': file(fence('js a*b*c')) }, converting);
    await ingested(project);
    expect((await compiled(project))['a.md']).toContain(fence('js a*b*c'));
  });

  it('stays apart from another one right after it', async () => {
    const blocks = [fence('js one', 'a'), fence('js one', 'b'), fence('ts', 'c')];
    const project = await fromFolder({ 'a.md': file(...blocks) });
    expect(reasonsOf(await ingested(project))).toEqual([]);
    const { 'a.md': text } = await compiled(project);
    for (const block of blocks) {
      expect(text).toContain(`\n\n${block}\n\n`);
    }
  });

  it('takes a change to its words and to its code in from its file', async () => {
    const project = await fromFolder({ 'a.md': file(fence('js one')) });
    await ingested(project);
    const changed = file(fence('js two', 'if (b) {\n}'));
    await put(project, { 'a.md': changed });
    const { result } = await ingested(project);
    expect(result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': changed });
    expect(await warningsOf(project)).toEqual([]);
  });

  it.each(
    [
      ['text', 'Text.'],
      ['words after the language', fence('js one')],
      ['a language', fence('js')],
      ['another language', fence('ts')],
    ].flatMap(([name, was]) =>
      ['js one', 'js', ''].map((says) => ({ name, was: was!, says, now: fence(says) })),
    ),
  )('changes from $name to a fence that says "$says" in a later ingest', async ({ was, now }) => {
    const project = await fromFolder({ 'a.md': file(was) });
    await ingested(project);
    await put(project, { 'a.md': file(now) });
    expect((await ingested(project)).result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': file(now) });
    expect(await warningsOf(project)).toEqual([]);
  });

  it('leaves its style behind where it becomes text', async () => {
    const project = await fromFolder({ 'a.md': file(fence('js one', 'x')) });
    await ingested(project);
    await put(project, { 'a.md': file('json one') });
    await ingested(project);
    const { paragraphs } = await lastItem(project);
    expect(paragraphs.flatMap(({ text }) => text.map(({ style }) => style))).not.toContain(
      'Fence Line',
    );
  });

  it('says which code goes on the fence where a person deletes its first line', async () => {
    const project = await fromFolder({ 'a.md': file(fence('js one', 'let x\nlet y')) });
    await ingested(project);
    const { paragraphs, change } = await lastItem(project);
    await change(paragraphs.filter(({ text }) => text[0]?.style !== 'Fence Line'));
    expect((await compiled(project))['a.md']).toContain('```let x\nlet y\n```');
    expect(await warningsOf(project)).toEqual([
      expect.stringContaining(
        `the first line of "${STYLE}" is not in the "Fence Line" style, so "let x" goes on the code fence.`,
      ),
    ]);
  });

  it('says so too where another code block stands right before it', async () => {
    const project = await fromFolder({
      'a.md': file(fence('js', 'a'), 'Between.', fence('js one', 'let x\nlet y')),
    });
    await ingested(project);
    const { paragraphs, change } = await lastItem(project);
    await change(
      paragraphs.filter(
        ({ text }) => text[0]?.style !== 'Fence Line' && text[0]?.text !== 'Between.',
      ),
    );
    expect(await warningsOf(project)).toEqual([expect.stringContaining('so "let x" goes on')]);
  });

  it('warns of a backtick in its first line, with which Markdown reads no fence', async () => {
    const project = await typed('js `one`');
    expect(await warningsOf(project)).toEqual([
      expect.stringContaining('"js `one`" goes on the code fence of'),
    ]);
  });

  it.each([
    ['a space before the words', ' js one', '```js one'],
    ['white space after the words', 'js one  ', '```js one'],
    ['a backtick', 'js `one`', '```js &#x60;one&#x60;'],
  ])(
    'keeps the words of its first line in the Markdown of the item: %s',
    async (_name, words, line) => {
      const { markdown } = await lastItem(await typed(words));
      expect(markdown).toContain(`${line}\nx\n`);
    },
  );

  it.each([
    ['two spaces after the language', 'js  x'],
    ['a character reference', 'js a&amp;b'],
  ])('comes in as raw markup with %s, which the compile writes otherwise', async (_name, words) => {
    const project = await fromFolder({ 'a.md': file(fence(words)) });
    expect(reasonsOf(await ingested(project))).toEqual(['codeWords']);
    expect(await compiled(project)).toEqual({ 'a.md': file(fence(words)) });
  });
});

describe('an uncompile', () => {
  it.each([
    ['the words on a fence', fence('js one'), fence('js two')],
    ['the code under them', fence('js one'), fence('js one', 'x')],
    ['the text beside a tag', 'H<sub>2</sub>O **b**', 'H<sub>3</sub>O **c**'],
    ['two keys side by side', '<kbd>A</kbd><kbd>B</kbd> x', '<kbd>A</kbd><kbd>C</kbd> y'],
  ])('takes a change in: %s', async (_name, was, now) => {
    const project = await fromFolder({ 'a.md': file(was) });
    await ingested(project);
    const { files, leftOut } = await uncompiled(project, { 'a.md': file(now) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': file(now) }, leftOut: [] });
  });
});
