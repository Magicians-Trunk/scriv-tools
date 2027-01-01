import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { compiled, fromFolder, ingested, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** A project from a folder that took its files in with an item for each section. */
async function inItems(
  texts: Record<string, string>,
  change?: (project: Project) => Promise<void>,
): Promise<Blank> {
  const project = await fromFolder(texts, change);
  await ingested(project, 'GitHub', undefined, undefined, 'items');
  return project;
}

/** Each item of `a.md`: its title, how many items it holds, and the text and the links of it. */
async function heldBy(project: Blank) {
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const items = await itemsOf(project, 'a.md');
  return await Promise.all(
    items.map(async ({ id, title, children }) => {
      const paragraphs = readParagraphs(model.project, await model.documents.promises.text(id));
      return {
        title,
        holds: children.length,
        text: paragraphs.map(({ style, text }) => [style, text.map((each) => each.text).join('')]),
      };
    }),
  );
}

/** The links of `b.md`, which links to the second heading of `a.md`, and the item of that heading. */
async function linksOf(heading: string) {
  const project = await fromFolder({
    'a.md': `# A\n\nOne.\n\n${heading}\n\nx\n`,
    'b.md': 'See [the head](a.md#head).\n',
  });
  const { result } = await ingested(project, 'GitHub', undefined, undefined, 'items');
  const [, head] = await itemsOf(project, 'a.md');
  const [from] = await itemsOf(project, 'b.md');
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const links = readParagraphs(model.project, await model.documents.promises.text(from!.id))
    .flatMap(({ text }) => text.map(({ link }) => link))
    .filter((link) => link !== undefined);
  return { plain: result.linksPlain, links, head: head!.id };
}

/** Headings with a line under them, and the same text with hashes. */
const UNDERLINED = [
  [
    'at two levels',
    'Top\n===\n\nOne.\n\nHead\n----\n\nTwo.\n\n### Third\n\nx\n',
    '# Top\n\nOne.\n\n## Head\n\nTwo.\n\n### Third\n\nx\n',
  ],
  [
    'with a line of one mark',
    'Top\n=\n\nOne.\n\nHead\n-\n\nx\n',
    '# Top\n\nOne.\n\n## Head\n\nx\n',
  ],
  ['with text right under it', 'Top\n===\nOne.\n\nHead\n---\nx\n', '# Top\nOne.\n\n## Head\nx\n'],
  ['with the words of another', 'A\n---\n\nq\n\nA\n----\n\nx\n', '## A\n\nq\n\n## A\n\nx\n'],
  ['with no text', 'A\n===\n\nB\n---\n\nC\n---\n\nx\n', '# A\n\n## B\n\n## C\n\nx\n'],
  [
    'after front matter',
    '---\na: b\n---\n\nTop\n===\n\nOne.\n\nHead\n---\n\nx\n',
    '---\na: b\n---\n\n# Top\n\nOne.\n\n## Head\n\nx\n',
  ],
] as const;

describe.each([
  ['in new items', undefined],
  ['in items with titles', titledTexts],
])('a heading with a line under it, %s', (_items, change) => {
  it.each(UNDERLINED)(
    'starts the item that one with hashes does: %s',
    async (_, underlined, hashed) => {
      const project = await inItems({ 'a.md': underlined }, change);
      const other = await inItems({ 'a.md': hashed }, change);
      const held = await heldBy(project);
      expect(held).toEqual(await heldBy(other));
      expect(held.length).toBeGreaterThan(1);
      expect(await compiled(project)).toEqual(await compiled(other));
    },
  );

  it.each(UNDERLINED)('changes nothing again, and takes an edit: %s', async (_, underlined) => {
    const project = await inItems({ 'a.md': underlined }, change);
    const before = (await compiled(project))['a.md']!;
    const same = await again(project);
    expect(same).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
    const edited = await again(project, { 'a.md': underlined.replace(/x\n$/, 'y\n') });
    expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(edited.files).toEqual({ 'a.md': before.replace(/x\n$/, 'y\n') });
  });
});

describe('a heading with a line under it', () => {
  it('gives its item the title, and a new title in a later ingest', async () => {
    const text = 'Two\n  lines\n===\n\nOne.\n\nTop\n===\n\nx\n';
    const project = await inItems({ 'a.md': text }, titledTexts);
    expect((await heldBy(project)).map(({ title }) => title)).toEqual(['Two lines', 'Top']);
    const before = (await compiled(project))['a.md']!;
    expect(before).toContain('# Two lines\n\nOne.\n');
    const edited = await again(project, { 'a.md': text.replace('Top', 'Up') });
    expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(edited.titles.map(({ was, now }) => [was, now])).toEqual([['Top', 'Up']]);
    expect(edited.files['a.md']).toBe(before.replace('# Top', '# Up'));
  });

  it('takes a link to it as a link to its item', async () => {
    const { plain, links, head } = await linksOf('Head\n----');
    expect(plain).toEqual([]);
    expect(links).toEqual([{ kind: 'document', id: head }]);
    expect((await linksOf('## Head')).links).toHaveLength(1);
  });

  it.each([
    ['words that end in hashes', '# A\n\nC #\n---\n\nx\n'],
    ['the end of a metadata block', '# A\n\n---\nname: x\n---\n\nx\n'],
    ['an example in code', '# A\n\n```\nHead\n----\n```\n\nx\n'],
    ['a thematic break', '# A\n\nHead\n\n----\n\nx\n'],
  ])('starts no item for %s', async (_, text) => {
    const project = await inItems({ 'a.md': text });
    expect(await itemsOf(project, 'a.md')).toHaveLength(1);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});
