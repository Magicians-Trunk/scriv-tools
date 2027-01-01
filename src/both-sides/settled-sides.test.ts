import { describe, expect, it } from 'vite-plus/test';
import { itemsOf } from '../../test/ingest-again.ts';
import {
  compiled,
  FIELD,
  fromFolder,
  ingested,
  modelOf,
  put,
  ROOT,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { markdownText } from '../markdown/markdown-files.ts';
import { nothingSettled, settledSides } from './settled-sides.ts';
import type { SidesSource } from './settled-sides.ts';
import type { SideQuestion } from './side-questions.ts';
import type { SideTaken } from './taken-sides.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { textRecord } from './text-parts.ts';
import { NO_RECORDS } from './text-records.ts';
import type { TextRecord, TextRecords } from './text-records.ts';

/** A record of some files that nothing wrote an item since. */
const records = (texts: Record<string, string>, more: Partial<TextRecord> = {}): TextRecords => ({
  files: Object.fromEntries(
    Object.entries(texts).map(([file, text]) => [file, { text, at: Number.MAX_VALUE, ...more }]),
  ),
  written: {},
});

const PAGE = '# A\n\nOne.\n\nTwo.\n\nThree.\n';

/** A project that took a page in, with the record of it. */
async function tookIn(text = PAGE) {
  const project = await fromFolder({ 'a.md': text });
  await ingested(project, 'GitHub', undefined, undefined, 'items');
  return { project, last: records({ 'a.md': textRecord('a.md', text) }) };
}

/** The page with front matter that names a kind. */
const fronted = (kind: string) => `---\nkind: ${kind}\n---\n\n${PAGE}`;

/** Changes words of a page, as a person does in the editor. */
async function edited(project: Blank, from: string, to: string) {
  const opened = await openInMemory(project.dir, project.files);
  const { documents } = await readForEditing(opened);
  for (const { id } of await itemsOf(project, 'a.md')) {
    const content = structuredClone(await documents.promises.text(id));
    const nodes = content.paragraphs.flatMap((each) => each.content);
    const node = nodes.find((each) => each.kind === 'text' && each.text.includes(from));
    if (node?.kind === 'text') {
      node.text = node.text.replace(from, to);
      await saveProject(opened, { documents: new Map([[id, { content }]]) });
    }
  }
}

/** Settles the folder, takes it in, and gives the questions, with the page as the project has it then. */
async function again(
  project: Blank,
  last: SidesSource['last'],
  text: string,
  more: Partial<SidesSource> = {},
) {
  await put(project, { 'a.md': text });
  const model = await modelOf(project, 'GitHub');
  const { questions, written } = await settledSides({
    model,
    files: project.files,
    root: ROOT,
    field: FIELD,
    names: new Set(['a.md']),
    roles: styleRoles(model.project),
    last,
    ...more,
  });
  const { result } = await ingested(project);
  return { questions, written, result, page: markdownText((await compiled(project))['a.md']!) };
}

describe('settledSides', () => {
  it('takes the change of a file that alone changed', async () => {
    const { project, last } = await tookIn();
    const { questions, page } = await again(project, last, PAGE.replace('Two.', 'Deux.'));
    expect(questions).toEqual([]);
    expect(page).toBe(PAGE.replace('Two.', 'Deux.'));
  });

  it.each([
    ['code that wraps', 'Two `b\nc` d.'],
    ['a link with its marks inside', 'Two [**b**](https://a.b) d.'],
    ['a link with its marks around it', 'Two **[b](https://a.b)** d.'],
    ['bold text in italics', 'Two ***b*** d.'],
    ['two italic texts side by side', 'Two _b_*c* d.'],
  ])(
    'takes the change of a file in a block with %s, which the compile writes in its form',
    async (_, line) => {
      const text = `Use **the \`x\` flag** and **[a](https://a.b)** now.\n\n${line}\n`;
      const { project, last } = await tookIn(text);
      const { questions, page } = await again(project, last, text.replace('d.', 'z.'));
      expect(questions).toEqual([]);
      expect(page).toContain('z.');
    },
  );

  it('leaves the change that the project has in the address of a link with no text', async () => {
    const text = 'One.\n\nTwo [](https://a.b) d.\n';
    const { project, last } = await tookIn(text);
    await edited(project, 'https://a.b', 'https://a.c');
    const { questions, page } = await again(project, last, text);
    expect(questions).toEqual([]);
    expect(page).toContain('https://a.c');
  });

  it('leaves the change of the project alone', async () => {
    const { project, last } = await tookIn();
    await edited(project, 'Two.', 'Deux.');
    const { questions, result, page } = await again(project, last, PAGE);
    expect(questions).toEqual([]);
    expect(result.changedItems).toBe(0);
    expect(page).toBe(PAGE.replace('Two.', 'Deux.'));
  });

  it.each([
    ['paragraphs beside each other', 'One.', 'Two.'],
    ['paragraphs apart', 'One.', 'Three.'],
  ])('keeps both changes of %s', async (_, ours, theirs) => {
    const { project, last } = await tookIn();
    await edited(project, ours, 'Ours.');
    const { questions, page } = await again(project, last, PAGE.replace(theirs, 'Theirs.'));
    expect(questions).toEqual([]);
    expect(page).toBe(PAGE.replace(ours, 'Ours.').replace(theirs, 'Theirs.'));
  });

  it.each<[SideTaken | undefined, string]>([
    [undefined, 'Two ours.'],
    ['project', 'Two ours.'],
    ['file', 'Two theirs.'],
    ['both', 'Two ours.\n\nTwo theirs.'],
  ])('asks of a paragraph that both changed, and takes %s', async (side, text) => {
    const { project, last } = await tookIn();
    await edited(project, 'Two.', 'Two ours.');
    const file = PAGE.replace('Two.', 'Two theirs.').replace('One.', 'One theirs.');
    const { questions, page } = await again(project, last, file, { picksSide: async () => side });
    expect(questions).toEqual([
      expect.objectContaining({
        file: 'a.md',
        item: { id: expect.any(String), title: 'a' },
        cause: 'both',
        project: 'Two ours.',
        inFile: 'Two theirs.',
        sides: ['project', 'file', 'both'],
        ...(side && { taken: side }),
      }),
    ]);
    expect(page).toBe(file.replace('Two theirs.', text));
  });

  it('asks of each change where no record has the file', async () => {
    const { project } = await tookIn();
    const { questions, page } = await again(project, NO_RECORDS, PAGE.replace('Two.', 'Deux.'));
    expect(questions).toMatchObject([{ cause: 'unknown', project: 'Two.', inFile: 'Deux.' }]);
    expect(page).toBe(PAGE);
  });

  it.each<[string, string]>([
    ['a table', '| A | B |\n|---|:-:|\n| 1 | 2 |'],
    ['a list with a list in it', '* a\n    * b\n* c'],
    ['a list with empty lines', '1. a\n\n2. b'],
    ['a quote', '> a\n>\n> b'],
    ['an alert', '> [!NOTE]\n> Words.'],
    ['code', '```ts\nconst a = 1;\n\nconst b = 2;\n```'],
    ['HTML', '<div>\n<p>a</p>\n</div>'],
    ['HTML with an empty line', '<details>\n\nWords.\n\n</details>'],
    ['a footnote', 'Words.[^n]\n\n[^n]: A note.'],
    ['a link by a definition', 'Go [there][x].\n\n[x]: https://example.com/a "T"'],
    ['a picture', '![Alt](a.png "T")'],
    ['wrapped lines', 'Some words that\ngo on here\nand there.'],
    ['other marks', 'Some _italic_ and __bold__ words.'],
    ['curly quotes', '“Words” — and more…'],
    ['a heading with a line under it', 'Head\n----\n\nText.'],
    ['a line break', 'One line  \nand one more.'],
    ['a thematic break', '***'],
  ])('asks nothing of %s that nobody edited, beside an edit of the project', async (_, block) => {
    const text = `# A\n\nOne.\n\n${block}\n\nThree.\n`;
    const { project, last } = await tookIn(text);
    const before = (await compiled(project))['a.md']!;
    await edited(project, 'Three.', 'Trois.');
    const same = await again(project, last, text);
    expect(same.questions).toEqual([]);
    expect(same.page).toBe(before.replace('Three.', 'Trois.'));
    const { questions, page } = await again(project, last, text.replace('One.', 'Un.'));
    expect(questions).toEqual([]);
    expect(page).toBe(before.replace('Three.', 'Trois.').replace('One.', 'Un.'));
  });

  it.each<[string, string, string]>([
    ['adds a paragraph', 'One.\n\n', 'One.\n\nNew.\n\n'],
    ['takes a paragraph out', 'One.\n\n', ''],
    ['adds a heading', 'One.\n\n', 'One.\n\n## New\n\n'],
  ])('brings in a file that %s, and keeps an edit of the project', async (_, from, to) => {
    const { project, last } = await tookIn();
    await edited(project, 'Three.', 'Trois.');
    const { questions, page } = await again(project, last, PAGE.replace(from, to));
    expect(questions).toEqual([]);
    expect(page).toBe(PAGE.replace(from, to).replace('Three.', 'Trois.'));
  });

  it('takes no both where a heading changed', async () => {
    const { project } = await tookIn();
    const { questions, page } = await again(project, NO_RECORDS, PAGE.replace('# A', '# B'));
    expect(questions).toMatchObject([
      { project: '# A', inFile: '# B', sides: ['project', 'file'] },
    ]);
    expect(page).toBe(PAGE);
  });

  it.each<[string, string, string, string, number]>([
    ['the file alone', 'one', 'theirs', 'theirs', 0],
    ['the project alone', 'ours', 'one', 'ours', 0],
    ['both', 'ours', 'theirs', 'ours', 1],
  ])(
    'takes front matter that %s changed as it takes text',
    async (_, ours, theirs, gives, asked) => {
      const { project, last } = await tookIn(fronted('one'));
      await edited(project, 'kind: one', `kind: ${ours}`);
      const { questions, page } = await again(project, last, fronted(theirs));
      expect(questions).toHaveLength(asked);
      expect(page).toBe(fronted(gives));
    },
  );

  it('goes by the record of the path that a file had before it moved', async () => {
    const { project, last } = await tookIn();
    const old = records({ 'old.md': last.files['a.md']!.text });
    await edited(project, 'One.', 'Ours.');
    const moved = [{ from: 'old.md', to: 'a.md' }];
    const { questions, page } = await again(project, old, PAGE, { moved });
    expect(questions).toEqual([]);
    expect(page).toBe(PAGE.replace('One.', 'Ours.'));
  });

  it('leaves a file that is not in UTF-8 to the ingest, which names it', async () => {
    const { project, last } = await tookIn();
    await project.files.promises.writeFile(`${ROOT}/a.md`, new Uint8Array([0x4f, 0xe9, 0x0a]));
    const model = await modelOf(project, 'GitHub');
    const settled = await settledSides({
      model,
      files: project.files,
      root: ROOT,
      field: FIELD,
      names: new Set(['a.md']),
      roles: styleRoles(model.project),
      last,
    });
    expect(settled).toEqual(nothingSettled());
  });

  it('compares nothing in a folder with no file of the project, or with one that nobody changed', async () => {
    const { project, last } = await tookIn();
    const model = await modelOf(project, 'GitHub');
    const source = {
      model,
      files: project.files,
      root: ROOT,
      field: FIELD,
      roles: styleRoles(model.project),
      last,
    };
    await put(project, { 'a.md': markdownText((await compiled(project))['a.md']!) });
    expect(await settledSides({ ...source, names: new Set() })).toEqual(nothingSettled());
    expect(await settledSides({ ...source, names: new Set(['a.md']) })).toEqual(nothingSettled());
  });

  it('names the page of a section where the file has more than one', async () => {
    const text = '# A\n\nOne.\n\n## B\n\nTwo.\n';
    const { project } = await tookIn(text);
    const { questions } = await again(
      project,
      NO_RECORDS,
      text.replace('One.', 'Un.').replace('Two.', 'Deux.'),
    );
    expect(questions).toMatchObject([
      { item: { title: 'a' }, project: 'One.' },
      { item: { title: 'B' }, project: 'Two.' },
    ]);
  });

  it.each<[string, string, string]>([
    ['the last text', PAGE, '# A\n\nOne.\n\nTwo.\n'],
    ['all but the title', '# A\n\nOne.\n', '# A\n'],
  ])('asks of %s that the project no longer has', async (_, file, ours) => {
    const { project } = await tookIn(ours);
    const { questions, page } = await again(project, NO_RECORDS, file);
    expect(questions).toMatchObject([{ project: '', sides: ['project', 'file'] }]);
    expect(page.trimEnd()).toBe(ours.trimEnd());
  });

  it.each<[string, Partial<TextRecord>, SideQuestion['cause']]>([
    ['git changed it with its file', { unsure: 'all' }, 'unknown'],
    ['something wrote it since', { at: 0 }, 'written'],
  ])('asks of a change of the file to an item where %s', async (_, more, cause) => {
    const { project } = await tookIn();
    const last = records({ 'a.md': textRecord('a.md', PAGE) }, more);
    const { questions, page } = await again(project, last, PAGE.replace('Two.', 'Deux.'));
    expect(questions).toMatchObject([{ cause, project: 'Two.', inFile: 'Deux.' }]);
    expect(page).toBe(PAGE);
  });

  it('names an item that something wrote since where it has another change', async () => {
    const { project } = await tookIn();
    await edited(project, 'Three.', 'Trois.');
    const last = records({ 'a.md': textRecord('a.md', PAGE) }, { at: 0 });
    const { questions, written, page } = await again(project, last, PAGE.replace('Two.', 'Deux.'));
    expect(questions).toEqual([]);
    expect(written).toMatchObject([{ file: 'a.md', item: { title: 'a' } }]);
    expect(page).toBe(PAGE.replace('Two.', 'Deux.').replace('Three.', 'Trois.'));
  });

  it('asks of a paragraph that the file adds between two items that something wrote since', async () => {
    const text = '# A\n\nOne.\n\n## B\n\nTwo.\n';
    const { project } = await tookIn(text);
    const last = records({ 'a.md': textRecord('a.md', text) }, { at: 0 });
    const { questions } = await again(project, last, text.replace('One.\n', 'One.\n\nNew.\n'));
    expect(questions).toMatchObject([{ cause: 'written', project: '', inFile: 'New.' }]);
  });
});
