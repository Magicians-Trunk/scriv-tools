import { describe, expect, it } from 'vite-plus/test';
import { itemsOf } from '../../test/ingest-again.ts';
import {
  blank,
  compiled,
  FIELD,
  fromFolder,
  ingested,
  modelOf,
  put,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { setItem } from '../binder/binder-edit.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import { flatten, openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';

/** The files that the links of `a.md` go to. */
const OTHERS = {
  'sub/beta.md': '# Beta\n\nText.\n\n## Set up\n\nMore.\n',
  'sub/README.md': '# Sub\n\nText.\n',
  'my page.md': '# Mine\n\nText.\n',
};

/** Where the links of a file's items go: to an item, as its file and the first words there, or an address. */
async function goes(project: Blank, name: string): Promise<string[]> {
  const model = await modelOf(project, 'GitHub');
  const names = new Map<string, string>();
  for (const { id, title, metadata } of flatten(model.project.binder)) {
    const { paragraphs } = await model.documents.promises.text(id);
    const words = paragraphs.length === 0 ? '' : markupText(paragraphs[0]!.content);
    names.set(id, `${metadata?.custom[FIELD]}: ${words || title}`);
  }
  const found: string[] = [];
  const look = (node: MarkupNode) => {
    if (node.kind === 'link' && node.target.kind === 'document') {
      found.push(names.get(node.target.id)!);
    } else if (node.kind === 'link' && node.target.kind === 'address') {
      found.push(node.target.address);
    } else if ('content' in node) {
      node.content.forEach(look);
    }
  };
  for (const { id } of await itemsOf(project, name)) {
    const { paragraphs } = await model.documents.promises.text(id);
    paragraphs.flatMap(({ content }) => content).forEach(look);
  }
  return found;
}

/** A folder of `a.md`, with `line` in it, and the other files, in a project that took it in. */
async function takenIn(line: string, others: Record<string, string> = OTHERS) {
  const texts = { 'a.md': `# A\n\n${line}\n\n## More\n\nEnd.\n`, ...others };
  const project = await fromFolder(texts);
  const { result } = await ingested(project);
  return { project, texts, plain: result.linksPlain };
}

/** Changes the GitHub format or the binder of a project, and saves it. */
async function changed(held: Blank, change: (project: Project) => void): Promise<void> {
  const project = await openInMemory(held.dir, held.files);
  change(project);
  await saveProject(project, {});
}

describe('a link to a file of the folder, in an ingest', () => {
  it.each([
    ['a file down a folder', 'See [it](sub/beta.md).', 'sub/beta.md: Beta'],
    ['a heading in a file', 'See [it](sub/beta.md#set-up).', 'sub/beta.md: Set up'],
    ['a heading in its own file', 'See [it](#more).', 'a.md: More'],
    ['a path with a percent code', 'See [it](my%20page.md).', 'my page.md: Mine'],
    ["a folder's README", 'See [it](sub/README.md).', 'sub/README.md: Sub'],
    ['a file, from a list', '* See [it](sub/beta.md)', 'sub/beta.md: Beta'],
    ['a file, with a look on its words', 'See [**it** now](sub/beta.md).', 'sub/beta.md: Beta'],
  ])('to %s becomes a link to its item, and compiles the same', async (_, line, item) => {
    const { project, texts, plain } = await takenIn(line);
    expect(new Set(await goes(project, 'a.md'))).toEqual(new Set([item]));
    expect(await compiled(project)).toEqual(texts);
    expect(plain).toEqual([]);
  });

  it('goes up a folder, and between files that link to each other', async () => {
    const beta = '# Beta\n\nUp to [A](../a.md) and [more](../a.md#more).\n';
    const { project, texts } = await takenIn('See [it](sub/beta.md).', { 'sub/beta.md': beta });
    expect(await goes(project, 'sub/beta.md')).toEqual(['a.md: A', 'a.md: More']);
    expect(await compiled(project)).toEqual(texts);
  });

  it('takes its address from a definition, as the compile writes it', async () => {
    const { project, texts } = await takenIn('See [it][b].\n\n[b]: sub/beta.md');
    expect(await goes(project, 'a.md')).toEqual(['sub/beta.md: Beta']);
    expect((await compiled(project))['a.md']).toBe(
      texts['a.md'].replace('[it][b]', '[it](sub/beta.md)'),
    );
  });

  it.each([
    ['a file that the folder lacks', 'See [it](gone.md).', 'gone.md'],
    ['a folder', 'See [it](sub/).', 'sub/'],
    ['a site', 'See [it](https://example.com/a.md).', 'https://example.com/a.md'],
  ])('to %s stays as it was', async (_, line, address) => {
    const { project, texts, plain } = await takenIn(line);
    expect(await goes(project, 'a.md')).toEqual([address]);
    expect(await compiled(project)).toEqual(texts);
    expect(plain).toEqual([]);
  });

  it.each([
    ['an image', '![it](sub/pic.png)'],
    ['a path in angle brackets with a space', 'See [it](<my page.md>).'],
    ['a path with a bracket that closes nothing', 'See [it](<my)page.md>).'],
    ['a link with a title', 'See [it](sub/beta.md "Beta").'],
  ])('stays as written: %s', async (_, line) => {
    const { project, texts } = await takenIn(line);
    expect(await goes(project, 'a.md')).toEqual([]);
    expect(await compiled(project)).toEqual(texts);
  });

  it.each([
    [
      'sub/beta.md#beta',
      'the compile writes sub/beta.md for a link to that item',
      'the anchor of the heading that opens the file',
    ],
    [
      './sub/beta.md',
      'the compile writes sub/beta.md for a link to that item',
      'a path from a dot',
    ],
    ['sub/beta.md#gone', 'no item starts at that heading', 'a heading that no item has'],
    ['#gone', 'no item starts at that heading', 'no heading of its own file'],
    [
      'Sub/Beta.md',
      'the path of the file has other letter case, sub/beta.md',
      'a path in other letter case',
    ],
  ])('to %s stays an address that the review names', async (address, why) => {
    const { project, texts, plain } = await takenIn(`See [it](${address}).`);
    expect(await goes(project, 'a.md')).toEqual([address]);
    expect(await compiled(project)).toEqual(texts);
    expect(plain).toEqual([`a.md: the link "it" to ${address} stays an address, since ${why}.`]);
  });

  it('to a file that opens with text over its headings goes to the item of that text', async () => {
    const beta = 'Text over them.\n\n# Beta\n\nOne.\n\n# Gamma\n\nTwo.\n';
    const line = 'See [it](b.md), [him](b.md#beta) and [her](b.md#gamma).';
    const { project, texts, plain } = await takenIn(line, { 'b.md': beta });
    expect(await goes(project, 'a.md')).toEqual([
      'b.md: Text over them.',
      'b.md: Beta',
      'b.md: Gamma',
    ]);
    expect(await compiled(project)).toEqual(texts);
    expect(plain).toEqual([]);
  });

  it('to a file with front matter goes to the item that opens it', async () => {
    const beta = '---\nname: beta\n---\n\n# Beta\n\nText.\n';
    const { project, texts } = await takenIn('See [it](b.md).', { 'b.md': beta });
    // The item that opens the file holds the front matter too.
    expect(await goes(project, 'a.md')).toEqual(['b.md: ---']);
    expect(await compiled(project)).toEqual(texts);
  });
});

describe('a link to a file of the folder, where the compile could lose it', () => {
  it('stays an address where the compile converts no links', async () => {
    const texts = { 'a.md': '# A\n\nSee [it](b.md).\n', 'b.md': '# B\n\nText.\n' };
    const project = await fromFolder(texts, ({ compileSettings }) => {
      compileSettings!.projectSettings.options.convertLinksToMmd = false;
    });
    const { result } = await ingested(project);
    expect(await goes(project, 'a.md')).toEqual(['b.md']);
    expect(result.linksPlain).toEqual([]);
  });

  it('stays an address where the compile leaves its item out', async () => {
    const project = await fromFolder({ 'b.md': '# B\n\nText.\n' });
    await ingested(project);
    await changed(project, (opened) => {
      const item = flatten(opened.binder).find(({ metadata }) => metadata?.custom[FIELD])!;
      setItem(opened, item, { include: false });
    });
    await put(project, { 'a.md': '# A\n\nSee [it](b.md).\n' });
    const { result } = await ingested(project);
    expect(await goes(project, 'a.md')).toEqual(['b.md']);
    expect(result.linksPlain).toEqual([
      'a.md: the link "it" to b.md stays an address, since the compile can leave b out.',
    ]);
  });

  it('stays an address where the format can give a link to a title other words', async () => {
    const texts = { 'a.md': '# A\n\nSee [b](b.md) and [it](b.md).\n', 'b.md': '# B\n\nText.\n' };
    const project = await blank(texts, async (made) => {
      const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
      const design = readFormatDesign(github);
      await setFormatDesign(made, github, { ...design, updateTitleLinks: true });
      await saveProject(made, { formats: [github] });
    });
    const { result } = await ingested(project);
    expect(await goes(project, 'a.md')).toEqual(['b.md', 'b.md: B']);
    expect(result.linksPlain).toEqual([
      'a.md: the link "b" to b.md stays an address, since the compile can give a link to b other words than its title.',
    ]);
  });
});

/** Takes in `a.md`, with a link to `b.md`, into a project that compiles MultiMarkdown. */
async function unanchored(beta: string) {
  const texts = { 'a.md': '# A\n\nSee [it](b.md).\n', 'b.md': beta };
  const project = await fromFolder(texts, async (made) => {
    const github = (await listFormats(made)).find(({ name }) => name === 'GitHub')!;
    const design = readFormatDesign(github);
    await setFormatDesign(made, github, { ...design, usePandocSyntax: false });
    await saveProject(made, { formats: [github] });
  });
  const { result } = await ingested(project);
  expect(await compiled(project)).toEqual(texts);
  return { goesTo: await goes(project, 'a.md'), plain: result.linksPlain };
}

describe('a link to a file of the folder, in a format with no anchors', () => {
  it('goes to the one item of the file', async () => {
    expect(await unanchored('# B\n\nText.\n')).toEqual({ goesTo: ['b.md: B'], plain: [] });
  });

  it('stays an address that the review names, where the file holds two items', async () => {
    const { goesTo, plain } = await unanchored('# B\n\nText.\n\n## C\n\nMore.\n');
    expect(goesTo).toEqual(['b.md']);
    expect(plain).toEqual([expect.stringContaining('stays an address, since it can go to ')]);
  });
});

describe('a link to a file of the folder, in a second ingest', () => {
  const FIRST = { 'a.md': '# A\n\nText.\n', 'c.md': '# C\n\nText.\n\n## Deep\n\nMore.\n' };

  it('goes to an item in both directions between the files that were there and a new one', async () => {
    const project = await fromFolder(FIRST);
    await ingested(project);
    const next = {
      'a.md': '# A\n\nText [new](n.md), [two](n.md#two), [c](c.md) and [deep](c.md#deep).\n',
      'n.md': '# New\n\nTo [c](c.md), [deep](c.md#deep) and [a](a.md).\n\n## Two\n\nEnd.\n',
    };
    await put(project, next);
    const { result } = await ingested(project);
    expect(result.leftOut).toEqual([]);
    expect(await goes(project, 'a.md')).toEqual([
      'n.md: New',
      'n.md: Two',
      'c.md: C',
      'c.md: Deep',
    ]);
    expect(await goes(project, 'n.md')).toEqual(['c.md: C', 'c.md: Deep', 'a.md: A']);
    expect(await compiled(project)).toEqual({ ...FIRST, ...next });
    const again = await ingested(project);
    expect([again.result.edits, again.result.leftOut]).toEqual([[], []]);
  });

  it.each([
    ['c.md#c', 'the compile writes c.md for a link to that item'],
    ['./c.md', 'the compile writes c.md for a link to that item'],
    ['c.md#gone', 'no item starts at that heading'],
    ['n.md#new', 'the compile writes n.md for a link to that item'],
  ])('to %s in a changed file stays an address that the review names', async (address, why) => {
    const project = await fromFolder(FIRST);
    await ingested(project);
    const next = { 'a.md': `# A\n\nTo [it](${address}).\n`, 'n.md': '# New\n\nText.\n' };
    await put(project, next);
    const { result } = await ingested(project);
    expect(result.leftOut).toEqual([]);
    expect(result.linksPlain).toEqual([
      `a.md: the link "it" to ${address} stays an address, since ${why}.`,
    ]);
    expect(await goes(project, 'a.md')).toEqual([address]);
    expect(await compiled(project)).toEqual({ ...FIRST, ...next });
  });

  it('goes to an item where only the file with the link changed', async () => {
    const project = await fromFolder(FIRST);
    await ingested(project);
    const next = { 'a.md': '# A\n\nTo [it](c.md#deep).\n' };
    await put(project, next);
    const { result } = await ingested(project);
    expect(result.linksPlain).toEqual([]);
    expect(await goes(project, 'a.md')).toEqual(['c.md: Deep']);
    expect(await compiled(project)).toEqual({ ...FIRST, ...next });
  });

  it('goes to no heading that its file lost in the same ingest', async () => {
    const project = await fromFolder(FIRST);
    await ingested(project);
    const next = {
      'c.md': '# See\n\nText.\n\n## Deeper\n\nMore.\n',
      'n.md': '# New\n\nTo [c](c.md), [deep](c.md#deep) and [c](c.md#c).\n',
    };
    await put(project, next);
    const { result } = await ingested(project);
    expect(await compiled(project)).toEqual({ ...FIRST, ...next });
    expect(result.linksPlain.length).toBeGreaterThan(0);
  });

  it('counts a file that the folder lacks as the compile writes it', async () => {
    const project = await fromFolder(FIRST);
    await ingested(project);
    await project.files.promises.unlink('/docs/c.md');
    await put(project, { 'n.md': '# New\n\nTo [c](c.md).\n' });
    await ingested(project);
    expect(await goes(project, 'n.md')).toEqual(['c.md: C']);
  });
});
