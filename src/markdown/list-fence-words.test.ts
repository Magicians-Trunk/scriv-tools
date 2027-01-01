/** Code blocks in list items whose fence says more than a language. */
import { describe, expect, it } from 'vite-plus/test';
import {
  compiled,
  converting,
  fromFolder,
  ingested,
  inOwnStyle,
  modelOf,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { itemsOf } from '../../test/ingest-again.ts';
import { withEdits } from '../compile/apply-change-set.ts';
import { longerCodeFences } from '../compile/code-fences.ts';
import type { CompileWarning } from '../compile/compile-contents.ts';
import { listFormats } from '../compile/compile-format.ts';
import { compileModel } from '../compile/compile.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { StyleDesign } from '../compile/format-design.ts';
import { changeFormatDesign } from '../compile/format-changes.ts';
import { readForEditing } from '../edit/editable.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { addHeldFormats } from './held-formats.ts';
import { readItems, shownOf } from './item-forms.ts';
import { itemEdits } from './item-imports.ts';
import { takeMarkdown } from './markdown-taken.ts';
import { markdownMeaning } from './markdown-meaning.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdownParts } from './markdown-parts.ts';
import { styleRoles } from './style-mapping.ts';

const FILE = 'a.md';
const OUTSIDE = 'Code Block with Fence Line';
const BLOCK = `${OUTSIDE} in List`;
const LINE = 'List Fence Line';
const LIST = '- a\n\n  ```js [x.js]\n  y\n  ```\n\n- b\n';

/** A project that took the file in, in the file's own style. */
async function taken(text: string, make: typeof fromFolder = inOwnStyle) {
  const project = await make({ [FILE]: text });
  const { classification } = await ingested(project);
  const whys = classification.files.flatMap(({ constructs }) =>
    constructs.flatMap(({ why }) => why ?? []),
  );
  return { project, whys };
}

/** Changes the paragraphs of the file's item, as an editor's save does. */
async function change(project: Blank, changed: (shown: WrittenParagraph[]) => WrittenParagraph[]) {
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const roles = styleRoles(model.project);
  const { id } = (await itemsOf(project, FILE)).at(-1)!;
  const read = await readItems(model, [
    flatten(model.project.binder).find((each) => each.id === id)!,
  ]);
  const asked = [{ item: id, paragraphs: changed(shownOf(read[0]!, roles)) }];
  const { edits, refused } = await itemEdits(model, read, asked, roles);
  expect(refused).toEqual([]);
  await saveProject(model.project, { documents: await withEdits(model, new Map(), edits) });
}

const isLine = ({ text }: WrittenParagraph) => text[0]?.style === LINE;

/** What the compile warns of. */
async function warnings(project: Blank) {
  const all: CompileWarning[] = [];
  await compileModel(await modelOf(project, 'GitHub'), {
    onLeftAsWritten: () => {},
    onWarning: (warning) => all.push(warning),
  });
  return all;
}

/** Changes the styles of the project's compile formats. */
async function restyled(project: Blank, styles: (now: StyleDesign[]) => StyleDesign[]) {
  const { project: held } = await modelOf(project, 'GitHub');
  const formats = await listFormats(held);
  for (const found of formats) {
    await changeFormatDesign(held, found, { styles: styles(readFormatDesign(found).styles) });
  }
  await saveProject(held, { formats });
}

describe('code in a list item with words after its language', () => {
  it.each([
    ['in an item', LIST],
    ['in an inner item', '- a\n  - b\n\n    ```js [x.js]\n    y\n    ```\n\n- c\n'],
    ['with an empty line', '- a\n\n  ```js [x.js]\n  y\n\n    z\n  ```\n\n- b\n'],
    [
      'before more of it',
      '- a\n\n  ```js [x.js]\n  y\n  ```\n\n  ```ts\n  y\n  ```\n\n  p\n\n- b\n',
    ],
    ['at the end of the file', '- a\n\n  ```js {1,3}\n  y\n  ```\n'],
  ])('comes in as code, and compiles to the same file: %s', async (_where, text) => {
    const { project, whys } = await taken(text);
    expect(whys).toEqual([]);
    expect(await compiled(project)).toEqual({ [FILE]: text });
    expect(await warnings(project)).toEqual([]);
  });

  it('comes in the same where the compile converts rich text', async () => {
    const { project, whys } = await taken(LIST, (texts) => fromFolder(texts, converting));
    expect(whys).toEqual([]);
    expect(markdownMeaning((await compiled(project))[FILE]!)).toEqual(markdownMeaning(LIST));
  });

  it('has its fence in the style of its first line', async () => {
    const { project } = await taken(LIST);
    await change(project, (shown) => {
      const block = shown.filter(({ style }) => style === BLOCK);
      expect(block.map(({ text }) => text.map((piece) => [piece.text, piece.style]))).toEqual([
        [['js [x.js]', LINE]],
        [['y', undefined]],
      ]);
      return shown;
    });
  });

  it('takes a change to its words from the Markdown of its item', async () => {
    const { project } = await taken(LIST);
    const { project: held } = await modelOf(project, 'GitHub');
    const roles = styleRoles(held);
    await change(project, (shown) => {
      const before = paragraphsMarkdown(shown, roles);
      const after = readMarkdownParts(before.replace('x.js', 'z.js'));
      return takeMarkdown(after, shown, roles, { shown: readMarkdownParts(before) }).paragraphs;
    });
    expect(await compiled(project)).toEqual({ [FILE]: LIST.replace('x.js', 'z.js') });
  });

  it('says that it has no fence where a person deletes its first line', async () => {
    const { project } = await taken(LIST);
    await change(project, (shown) => shown.filter((each) => !isLine(each)));
    expect((await warnings(project)).map(({ message }) => message)).toEqual([
      expect.stringContaining(
        `the first line of "${BLOCK}" is not in the "${LINE}" style, so the compile writes no code fence before "y".`,
      ),
    ]);
  });

  it('takes a longer fence where a line of it ends its own', async () => {
    const { project } = await taken(LIST);
    await change(project, (shown) =>
      shown.map((each) =>
        each.style === BLOCK && !isLine(each) ? { ...each, text: [{ text: '```' }] } : each,
      ),
    );
    const [warning] = await warnings(project);
    expect(warning).toMatchObject({ fix: { kind: 'longer-code-fence', fence: '````' } });
    await restyled(project, (styles) => longerCodeFences(styles, '````'));
    expect(await compiled(project)).toEqual({
      [FILE]: '- a\n\n  ````js [x.js]\n  ```\n  ````\n\n- b\n',
    });
    expect(await warnings(project)).toEqual([]);
  });

  it('takes the new fence of the style for code blocks', async () => {
    const { project } = await taken(LIST);
    await restyled(project, (styles) =>
      styles.map((style) =>
        style.name === 'Code Block'
          ? {
              ...style,
              prefix: style.prefix.replace('```', '~~~'),
              suffix: style.suffix.replace('```', '~~~'),
            }
          : style,
      ),
    );
    expect(await compiled(project)).toEqual({ [FILE]: LIST.replaceAll('```', '~~~') });
  });

  it('gets no style in a format whose style for it opens no fence', async () => {
    const { project } = await taken('```js [x.js]\ny\n```\n');
    const formats = await listFormats((await modelOf(project, 'GitHub')).project);
    const found = formats.find(({ model }) => model.styles?.some(({ name }) => name === OUTSIDE));
    found!.model.styles!.find(({ name }) => name === OUTSIDE)!.prefix = '\n';
    expect(addHeldFormats([found!], [BLOCK])).toEqual([]);
  });
});
