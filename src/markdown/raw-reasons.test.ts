/** Why each block of Markdown that a project has no form for comes in as raw markup. */
import { describe, expect, it } from 'vite-plus/test';
import {
  blank,
  compiled,
  converting,
  fromFolder,
  ingested,
  modelOf,
  ROOT,
} from '../../test/ingested-folder.ts';
import { orderedSteps } from '../compile/compile-order.ts';
import { classifyFolder } from './classify-folder.ts';
import type { ClassifyRules } from './classify-rules.ts';
import { RAW_REASONS } from './raw-reasons.ts';
import type { RawReason } from './raw-reasons.ts';
import { styleRoles } from './style-mapping.ts';
import { unmatchedConstructs } from './unmatched-constructs.ts';

/** Markdown with the reason that its first raw block has, in the GitHub format of a folder's project. */
const RAW: readonly [RawReason, string, string][] = [
  ['html', 'HTML', '<div>x</div>'],
  ['html', 'a tag over the end of a line', 'a <b\nid="x">b</b>'],
  ['rule', 'a thematic break', 'a\n\n---'],
  ['definition', 'a definition', 'a\n\n[d]: x.md'],
  ['hardBreak', 'a hard line break', 'a\\\nb'],
  ['linkTitle', 'a link title', '[a](https://a.example "T")'],
  ['linkAddress', 'a double quote in an address', '[a](<https://a.example/"x">)'],
  ['picture', 'a local picture', '![a](a.png)'],
  ['codeBeside', 'two code spans side by side', '`a`*`b` c*'],
  [
    'codeBeside',
    'two code spans side by side in a heading',
    '## [`a`](https://a.example)[`b`](https://a.example)',
  ],
  ['codeLook', 'bold code alone', 'Use **`x`** now.'],
  ['html', 'a tag over a line end in a quote', '> a <span\n> class="x">b</span>'],
  ['looks', 'italics right before a comma in bold text', '**a *b*, c**'],
  ['looks', 'italics in italics', '*a _b_ c*'],
  ['codeLook', 'code in struck text', '~~a `b`~~'],
  ['looks', 'a link in struck text', '~~[a](https://a.example)~~'],
  ['noText', 'a heading with no text', '#\n\na'],
  ['noText', 'a link with no text', 'a [](https://a.example)'],
  ['headingLines', 'a heading on two lines', 'Two\nlines\n===='],
  ['alert', 'an alert of a kind that no style writes', '> [!DANGER]\n> a'],
  ['alertMarks', 'an alert of two paragraphs', '> [!NOTE]\n> a\n>\n> b'],
  ['quoteBlock', 'a quote that holds a list', '> * a'],
  ['listStart', 'a list that starts at 3', '3. a'],
  ['listNumbers', 'a second list of numbers inside a list', '* a\n    1. b\n* c\n    1. d'],
  ['itemBlock', 'a table in a list item', '* a\n\n    | x |\n    | - |\n    | y |'],
  ['itemQuote', 'a quote of two paragraphs in a list item', '* a\n\n    > b\n    >\n    > c'],
  ['itemFirst', 'a list item that starts with code', '* ```\n  a\n  ```'],
  ['html', 'HTML in a list item', '* a\n\n    <br>'],
  ['listBeside', 'a second list of one kind', '- a\n\n* b'],
  ['codeWords', 'two spaces after the language of code', '```js  title="x"\na\n```'],
  ['codeFence', 'a fence in code', '````\n```\nx\n```\n````'],
  ['tableRows', 'a table with its first row alone', '| a |\n| - |'],
  ['tableCells', 'a row with more cells', '| a |\n| - |\n| b | c |'],
  ['lineMarkup', 'a line of its own meaning', 'a\n::: tip\nb'],
];

/** A project from a folder that converts rich text. */
const convertingFolder = (texts: Record<string, string>) => fromFolder(texts, converting);

/** A blank project that converts rich text. */
const convertingBlank = (texts: Record<string, string>) => blank(texts, converting);

/** The raw blocks of a file, each with its reason. */
async function rawOf(text: string, format = 'GitHub', make = fromFolder) {
  const project = await make({ 'a.md': text });
  const { classification } = await ingested(project, format);
  const unmatched = await unmatchedConstructs(project.files.promises, ROOT, classification);
  return { unmatched, written: (await compiled(project, format))['a.md'] };
}

describe('the reason of raw markup', () => {
  it('is itemStyle for a list item whose second paragraph alone takes the style of a rule', async () => {
    const project = await fromFolder({ 'a.md': '* a\n\n  !! b\n' });
    const model = await modelOf(project, 'GitHub');
    const steps = orderedSteps(model);
    const rules: ClassifyRules = { mark: { match: 'prefix', text: '  !! ', style: 'Note' } };
    const { files } = await classifyFolder(
      { ...model, order: { steps, source: { rules } } },
      ROOT,
      styleRoles(model.project),
    );
    expect(files[0]!.constructs).toEqual([
      expect.objectContaining({ kind: 'list', why: 'itemStyle' }),
    ]);
  });

  it('is codeMark for a backtick and a star in code, where the compile escapes a star', async () => {
    const { unmatched } = await rawOf('a ``x`*y`` b\n', 'GitHub', convertingBlank);
    expect(unmatched).toEqual([expect.objectContaining({ why: 'codeMark' })]);
  });

  it('is quoteBlock for each of two quotes with lists, in a format that converts rich text', async () => {
    const { unmatched, written } = await rawOf('> * a\n\n> * b\n', 'GitHub', convertingBlank);
    expect(unmatched.map(({ why }) => why)).toEqual(['quoteBlock', 'quoteBlock']);
    expect(written).toBe('> * a\n\n> * b\n');
  });

  it.each(RAW)('is %s for %s', async (reason, _, markdown) => {
    const text = `# T\n\n${markdown}\n`;
    const { unmatched, written } = await rawOf(text);
    expect(unmatched[0]).toMatchObject({ why: reason, says: RAW_REASONS[reason] });
    expect(written).toBe(text);
  });

  it.each([
    ['struck', 'struck text', 'a ~~b~~'],
    ['headingBold', 'bold words in a heading', '## A **b**'],
    ['looks', 'italics in bold text', '**a *b***'],
  ] as const)('is %s for %s, where the format writes no marks', async (reason, _, markdown) => {
    const { unmatched } = await rawOf(`${markdown}\n`, 'MultiMarkdown', blank);
    expect(unmatched).toEqual([expect.objectContaining({ why: reason })]);
  });

  it('is hashes for a heading whose number signs the compile would write twice', async () => {
    const { unmatched } = await rawOf('# a_b\n', 'GitHub', convertingFolder);
    expect(unmatched).toEqual([expect.objectContaining({ why: 'hashes' })]);
  });
});
