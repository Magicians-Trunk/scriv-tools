/** A new file whose Markdown needs a raw markup style, in a format that has none. */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import {
  blank,
  compiled,
  fromFolder,
  ingested,
  modelOf,
  put,
  ROOT,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { applyEdits } from '../edit/editable.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { readTextAsync } from '../project/files.ts';
import { saveProject } from '../project/save.ts';
import { ingestNewFiles } from './new-files-in.ts';
import { uncompile } from './uncompile.ts';

/** Takes the new files of the folder in by an uncompile, and saves. */
async function takenIn(project: Blank, texts: Record<string, string>) {
  await put(project, texts);
  const model = await modelOf(project, 'GitHub');
  const set = await uncompile({
    committed: await modelOf(project, 'GitHub'),
    project: model,
    output: ROOT,
    read: (file) => readTextAsync(project.files.promises, file),
  });
  const taken = await ingestNewFiles(model, set.newFiles, ROOT, styleRoles(model.project));
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, taken.edits),
    ...(taken.formats ? { formats: taken.formats } : {}),
  });
  return taken;
}

/** The style that the format gets. */
const ADDED = { style: 'Raw Markup', format: 'GitHub' };

/** Files that hold a hard line break, or other Markdown that only raw markup holds. */
const PAGES: [name: string, page: string][] = [
  ['a hard break of two spaces', '# A\n\nLine one  \nline two.\n\nThe end.\n'],
  ['a hard break of a backslash', '# A\n\nLine one\\\nline two.\n\nThe end.\n'],
  ['a hard break of two spaces in a list', '# A\n\n* Line one  \n  line two.\n\nThe end.\n'],
  ['a hard break of a backslash in a list', '# A\n\n* Line one\\\n  line two.\n\nThe end.\n'],
  ['a hard break of two spaces in a quote', '# A\n\n> Line one  \n> line two.\n\nThe end.\n'],
  ['a hard break of a backslash in a quote', '# A\n\n> Line one\\\n> line two.\n\nThe end.\n'],
  ['front matter', '---\ntitle: A\n---\n\n# A\n\nText one.\n'],
  ['HTML', '# A\n\n<div>\nx\n</div>\n\nThe end.\n'],
  ['a footnote with bold text', '# A\n\nOne[^1]\n\n[^1]: A **bold** note.\n'],
  ['a footnote that nothing refers to', '# A\n\nOne  \ntwo.\n\n[^1]: A note.\n'],
];

it.each([
  ['a file beside it', '![a](gone.png)', ['gone.png']],
  [
    'a picture in a sentence and one in a list',
    'x ![a](a.png)\n\n* ![b](b.png)',
    ['a.png', 'b.png'],
  ],
  ['a picture that two places name', '![a](a.png) ![b](a.png)', ['a.png']],
  ['an address with a space and a query', '![a](my%20pic.png?raw=true)', ['my%20pic.png?raw=true']],
  ['a path from the top of the site', '![a](/img/gone.png)', ['/img/gone.png']],
  ['a path that decodes to nothing', '![a](%E0.png)', ['%E0.png']],
  ['a file in the place of a folder', '![a](new.md/a.png)', ['new.md/a.png']],
  [
    'a picture on the web, in data and with a file',
    '![a](https://a.example/b.png) ![b](data:x) ![c](in/there.png) ![d](/in/there.png)',
    [],
  ],
])('names the pictures that no file is there for, with %s', async (_, markdown, missing) => {
  const project = await blank({ 'in/there.png': 'x' });
  const { pictures } = await takenIn(project, { 'new.md': `# A\n\n${markdown}\n` });
  expect(pictures).toEqual(missing.map((address) => expect.stringContaining(`"${address}"`)));
});

describe.each([
  ['a blank project', blank],
  ['the project of a folder', fromFolder],
])('a new file in %s', (_, make) => {
  it.each(PAGES)('comes back as it is from an uncompile with %s', async (_name, page) => {
    const project = await make({});
    const { problems, rawStyle } = await takenIn(project, { 'a.md': page });
    expect(problems).toEqual([]);
    expect(rawStyle).toEqual(ADDED);
    expect(await compiled(project)).toEqual({ 'a.md': page });
    const { result } = await ingested(project);
    expect(result).toMatchObject({ changedItems: 0, newItems: 0, leftOut: [] });
    expect(await compiled(project)).toEqual({ 'a.md': page });
  });

  it.each(PAGES)('comes back as it is from an ingest with %s', async (_name, page) => {
    const project = await make({ 'a.md': page });
    const { result } = await ingested(project);
    expect(result.rawStyle).toEqual(ADDED);
    expect(await compiled(project)).toEqual({ 'a.md': page });
  });

  it('keeps a footnote of plain text a footnote beside another file with raw markup', async () => {
    const pages = {
      'a.md': '# A\n\nOne[^cf1].\n\n[^cf1]: Small.\n',
      'b.md': '# B\n\nOne[^1]\n\n[^1]: A **bold** note.\n',
    };
    const project = await make({});
    const { problems, edits } = await takenIn(project, pages);
    expect(problems).toEqual([]);
    expect(JSON.stringify(edits)).toContain('"note":');
    const files = await compiled(project);
    expect(files['b.md']).toBe(pages['b.md']);
    expect(files['a.md']).toMatch(/^# A\n\nOne\[\^cf1\]\.\n+\[\^cf1\]: Small\.\n$/);
  });
});

it('gives the format one raw markup style for all files, beside the style of a language', async () => {
  const pages = {
    'a.md': '# A\n\nOne  \ntwo.\n\n```ts\nlet x;\n```\n',
    'b.md': '---\ntitle: B\n---\n\n# B\n\n```js\nlet y;\n```\n',
    'c.md': '# C\n\nWords.\n',
  };
  const project = await fromFolder({});
  const { formats, made } = await takenIn(project, pages);
  expect([...made.keys()]).toEqual(Object.keys(pages).map((name) => path.join(ROOT, name)));
  const names = formats!.flatMap(({ model }) => model.styles!.map(({ name }) => name));
  expect(names.filter((name) => name.startsWith(ADDED.style))).toEqual([ADDED.style]);
  expect(await compiled(project)).toEqual(pages);
});
