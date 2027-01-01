/** Lists whose items hold more than words: code, quotes and more paragraphs, in and out of a project. */
import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import {
  compiled,
  fromFolder,
  ingested,
  inOwnStyle,
  modelOf,
  ROOT,
} from '../../test/ingested-folder.ts';
import { markdownMeaning } from './markdown-meaning.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { projectDocuments } from '../document/document.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { applyEdits } from '../edit/editable.ts';
import { flatten } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { heldStyle } from './held-styles.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';
import { unmatchedConstructs } from './unmatched-constructs.ts';

const FILE = 'a.md';

/** Shows how the repository writes an inner list. */
const NESTED = { 'b.md': '- x\n  - y\n' };

const STEPS =
  '# T\n\n1. First\n\n   ```bash\n   one\n\n   two\n   ```\n\n2. Second\n\n   ```bash\n   three\n   ```\n\n3. Third\n';

/** Lists whose files the compile writes as they are. */
const LISTS: Record<string, string> = {
  'steps with code': STEPS,
  'bullets with code in no language': '- a\n\n  ```\n  x\n  ```\n\n- b\n',
  'a quote in an item': '1. a\n\n   > q\n\n2. b\n\nEnd.\n',
  'a second paragraph in an inner item': '- a\n  - b\n\n    more\n\n  - c\n- d\n',
  'text after code in an item': '1. a\n\n   ```js\n   x\n   ```\n\n   After.\n\n2. b\n',
  'text after an inner list': '1. a\n   - b\n\n   After.\n\n2. c\n',
  'code in an inner item': '1. a\n   - b\n\n     ```js\n     x\n     ```\n\n   - c\n2. d\n',
  'a list that starts at 3': '3. a\n4. b\n',
  'numbers in a list': '- a\n  1. b\n  2. c\n- d\n  1. e\n',
  'numbers in numbers': '1. a\n   1. b\n   2. c\n2. d\n   1. e\n',
  'more than nine items': `${Array.from({ length: 11 }, (_, at) => `${at + 1}. n${at}\n`).join('')}\n    \`\`\`\n    x\n    \`\`\`\n\n12. z\n`,
};

/** What of a folder comes in raw, with why. */
async function rawOf(project: Awaited<ReturnType<typeof fromFolder>>) {
  const model = await modelOf(project, 'GitHub');
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
  const unmatched = await unmatchedConstructs(model.project.files.promises, ROOT, classification);
  return unmatched.map(({ kind, why }) => ({ kind, why }));
}

describe('a list whose items hold blocks', () => {
  it.each(Object.entries(LISTS))('comes in and compiles as it is: %s', async (_, text) => {
    const project = await inOwnStyle({ [FILE]: text, ...NESTED });
    expect(await rawOf(project)).toEqual([]);
    await ingested(project);
    expect((await compiled(project))[FILE]).toBe(text);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each(Object.entries(LISTS).filter(([what]) => !/starts at|numbers in/.test(what)))(
    "keeps its meaning in Scrivener's own form: %s",
    async (_, text) => {
      const project = await fromFolder({ [FILE]: text });
      expect(await rawOf(project)).toEqual([]);
      await ingested(project);
      expect(markdownMeaning((await compiled(project))[FILE]!)).toEqual(markdownMeaning(text));
    },
  );
});

const AFTER_CODE = LISTS['text after code in an item']!;
const TABLE = '1. a\n\n   | x |\n   | - |\n   | y |\n\n2. b\n';
const QUOTE = '- a\n\n  > one\n  >\n  > two\n\n- b\n';
const FIRST = '1. a\n\n2. ```sh\n   x\n   ```\n\n3. b\n';
const LOOKS = '- a\n\n- b ~~**`x`**~~ y\n\n- c\n';

describe('a piece of a list that a project has no form for', () => {
  it.each([
    ['a table', TABLE, { kind: 'table', why: 'itemBlock' }],
    ['a quote of two paragraphs', QUOTE, { kind: 'blockquote', why: 'itemQuote' }],
    ['an item that starts with code', FIRST, { kind: 'list', why: 'itemFirst' }],
    ['words with a look that no style has', LOOKS, { kind: 'list', why: 'looks' }],
    ['HTML', '- a\n\n  <br>\n\n- b\n', { kind: 'html', why: 'html' }],
    [
      'an item inside a numbered one, whose words come in',
      '1. a\n\n2. b ~~**`x`**~~\n\n   - in\n\n3. c\n',
      { kind: 'list', why: 'looks' },
    ],
    [
      'the first item of a numbered list, with the list in it',
      '1. b ~~**`x`**~~\n   - in\n\n2. c\n',
      { kind: 'list', why: 'looks' },
    ],
    [
      'an item that starts with a list that starts with code',
      '- - ```\n    x\n    ```\n\n- b\n',
      { kind: 'list', why: 'itemFirst' },
    ],
    [
      'an item with no words that starts with a list',
      '- a\n\n- - b\n  - c\n\n- d\n',
      { kind: 'list', why: 'itemFirst' },
    ],
    [
      'the second paragraph of an item',
      '- a\n\n  b ~~**`x`**~~\n\n  c\n\n- d\n',
      { kind: 'paragraph', why: 'looks' },
    ],
  ])('is raw alone, and compiles as it is: %s', async (_, text, raw) => {
    const project = await inOwnStyle({ [FILE]: text, ...NESTED });
    expect(await rawOf(project)).toEqual([raw]);
    await ingested(project);
    expect((await compiled(project))[FILE]).toBe(text);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});

describe('raw markup in a list that the file sets further in than most files do', () => {
  it('stays in the item that holds it', async () => {
    const text = '- a\n    - b\n        - c\n\n      | x |\n      | - |\n\n    - d\n';
    const project = await inOwnStyle({ [FILE]: text, ...NESTED, 'c.md': '- x\n  - y\n- z\n' });
    await ingested(project);
    const back = (await compiled(project))[FILE]!;
    expect(back).toBe('- a\n  - b\n    - c\n\n    | x |\n    | - |\n\n  - d\n');
    expect(markdownMeaning(back)).toEqual(markdownMeaning(text));
  });
});

/** An item with a table and a paragraph with a tag, which are raw, and a paragraph after them. */
const MIXED = '1. a\n\n   | x |\n   | - |\n\n   w **c** <i>h</i>\n\n   End.\n\n2. b\n';

/** A list with an inner item that starts with a quote, and a paragraph after it. */
const RAW_ITEM = '- a\n\n  - > q\n\n      w\n\n- b\n';

/** Edits of a file, each as the file is then. */
const EDITS: [string, string, string][] = [
  ['the words of a step', STEPS, STEPS.replace('Second', 'Next')],
  ['a line of code', STEPS, STEPS.replace('three', 'four')],
  ['a new line of code', STEPS, STEPS.replace('three', 'three\n   four')],
  ['a new step', STEPS, `${STEPS}4. Fourth\n`],
  ['a new step with code', STEPS, `${STEPS}\n   \`\`\`bash\n   x\n   \`\`\`\n\n4. Fourth\n`],
  [
    'code under a step that had none',
    '1. a\n2. b\n3. c\n',
    '1. a\n2. b\n\n   ```sh\n   x\n   ```\n\n3. c\n',
  ],
  ['code that goes', '1. a\n\n   ```sh\n   x\n   ```\n\n2. b\n', '1. a\n2. b\n'],
  ['another language', STEPS, STEPS.replace('```bash\n   three', '```sh\n   three')],
  [
    'a paragraph in an inner item',
    LISTS['a second paragraph in an inner item']!,
    LISTS['a second paragraph in an inner item']!.replace('more', 'much more'),
  ],
  ['a quote in an item', '1. a\n2. b\n\nEnd.\n', '1. a\n\n   > q\n\n2. b\n\nEnd.\n'],
  ['text that turns into a list with a paragraph', 'Text.\n', '- a\n  - b\n\n    more\n'],
  ['an inner item with a paragraph at the end', '- a\n', '- a\n  - b\n\n    more\n\n    and\n'],
  ['a second paragraph', '- a\n- c\n', '- a\n- c\n\n  d\n'],
  ['a second paragraph before an item', '- a\n- c\n- d\n', '- a\n\n  b\n\n- c\n- d\n'],
  ['looks in a paragraph after code', AFTER_CODE, AFTER_CODE.replace('After', '*Then* `x`')],
  [
    'a new paragraph and a new item',
    AFTER_CODE,
    `${AFTER_CODE.replace('After.', 'After.\n\n   More.')}3. c\n`,
  ],
  ['a new item after an inner list', '1. a\n   - b\n2. d\n', '1. a\n   - b\n2. d\n3. f\n'],
  ['a cell of a table in an item', TABLE, TABLE.replace('y', 'z')],
  ['a new item after a table in one', TABLE, `${TABLE}3. c\n`],
  ['a paragraph after a raw one in an item', MIXED, MIXED.replace('End.', 'Last.')],
  ['an item after a raw table that turns into text', TABLE, TABLE.replace('2. ', '')],
  ['a paragraph after the block that starts an item', RAW_ITEM, RAW_ITEM.replace('w', 'words')],
  [
    'a paragraph after the block that starts a list',
    '- > q\n\n    w\n\n- b\n',
    '- > q\n\n    words\n\n- b\n',
  ],
  ['a quote that ends a list', '1. a\n\n   > q\n\nText.\n', '1. a\n\n   > z\n\nText.\n'],
  ['a paragraph of a quote', QUOTE, QUOTE.replace('two', 'three')],
  ['code that starts an item', FIRST, FIRST.replace('x', 'xx').replace('3. b', '3. bb')],
  [
    'the words of an item with a look that no style has',
    LOOKS,
    `${LOOKS.replace(' y', ' yy')}- d\n`,
  ],
];

describe.each([
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
])('an edit of a list that holds blocks, by $command', ({ run }) => {
  it.each(EDITS)('brings in %s', async (_, was, now) => {
    const project = await inOwnStyle({ [FILE]: was, ...NESTED });
    await ingested(project);
    const { files, leftOut } = await run(project, { [FILE]: now });
    expect({ text: files[FILE], leftOut }).toEqual({ text: now, leftOut: [] });
  });
});

describe('code in an item with all its text taken out', () => {
  it.each([
    ['before the next item', '\n2. b\n'],
    ['before more text of the item', '\n   b\n'],
    ['at the end', ''],
  ])('keeps its fences in order %s', async (_, after) => {
    const code = (text: string) => `1. a\n\n   \`\`\`js\n${text}\n   \`\`\`\n${after}`;
    const project = await inOwnStyle({ [FILE]: code('   x'), ...NESTED });
    await ingested(project);
    const { project: model } = await modelOf(project, 'GitHub');
    const { promises: documents } = projectDocuments(model.dir, model.files);
    const { id } = flatten(model.binder).find(({ title }) => title === 'a')!;
    const was = readParagraphs(model, await documents.text(id));
    const now = was.map((each) =>
      heldStyle(each.style)?.of === 'Code Block js' ? { ...each, text: [] } : each,
    );
    await saveProject(model, {
      documents: await applyEdits(model, documents, paragraphEdits(id, was, now)),
    });
    expect((await compiled(project))[FILE]).toBe(code(''));
  });
});
