import { describe, expect, it, vi } from 'vite-plus/test';
import { again, itemsOf, taken, wrapped } from '../../test/ingest-again.ts';
import {
  blank,
  compiled,
  FIELD,
  ingested,
  modelOf,
  put,
  titledTexts,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { plainDocument } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { linkField } from '../rtf/link-target.ts';
import type { LinkTarget } from '../rtf/link-target.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { TakesLinkOut } from './kept-links.ts';

/** Compiles each link to its words alone. */
function convertsNoLinks(project: Project): void {
  project.compileSettings!.projectSettings.options.convertLinksToMmd = false;
}

/** The text of `a.md` where the compile converts links, which shows the links of the project. */
async function withLinks({ dir, files }: Blank): Promise<string> {
  const model = await modelOf({ dir, files }, 'GitHub');
  const text = { ...model.settings.text, convertLinks: true };
  const linked = { ...model, settings: { ...model.settings, text } };
  return (await compileFiles(linked, FIELD)).files.find(({ name }) => name === 'a.md')!.text;
}

/** A text with each run of line breaks as one, since the compile sets a footnote apart by more. */
const lined = (text: string) => text.replaceAll(/\n+/g, '\n').trim();

const COMMENT = '4C0B4A5E-0000-4000-8000-000000000001';

/** The first link of a document's text. */
const linkIn = ({ paragraphs }: DocumentText) =>
  paragraphs.flatMap(({ content }) => content).find((node) => node.kind === 'link')!;

const OTHER = { 'b.md': 'Back to [a](a.md).\n' };
const PAGE = 'See [the page](https://example.com).\n';
const NOTED = 'One.[^1]\n\nMore.\n\n[^1]: See [the page](https://example.com).\n';
/** The compile's form of the same. */
const noted = (text: string) => text.replaceAll('[^1]', '[^cf1]');

describe('ingestByRules again: a compile that converts no links', () => {
  it.each([
    ['an address', PAGE],
    ['a definition', 'See [the page][p].\n\n[p]: https://example.com\n'],
    ['another file', 'See [the other](b.md).\n'],
    ['an address in a footnote', NOTED],
  ])('names no change in a file as it was that links to %s', async (_, text) => {
    const project = await taken({ 'a.md': text, ...OTHER }, convertsNoLinks);
    const files = await compiled(project);
    expect(files['a.md']).not.toContain('](');
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0, files });
  });

  it.each([
    ['a word beside a link', PAGE, 'See', 'Read'],
    ['the words of a link', PAGE, 'the page', 'a site'],
    ['a word in a text whose footnote links', NOTED, 'One', 'Two'],
    ['another paragraph', NOTED, 'More', 'Other'],
    ['a word of a footnote that links', NOTED, 'See', 'Read'],
    ['the words of a link in a footnote', NOTED, 'the page', 'a site'],
  ])('takes in %s, and keeps the links', async (_, text, from, to) => {
    const project = await taken({ 'a.md': text, ...OTHER }, convertsNoLinks);
    const edited = text.replace(from, to);
    const result = await again(project, { 'a.md': edited });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).not.toContain('](');
    expect(lined(await withLinks(project))).toBe(lined(noted(edited)));
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each([
    ['of a link', PAGE],
    ['of a link in a footnote', NOTED],
  ])('takes in a changed address %s', async (_, text) => {
    const project = await taken({ 'a.md': text }, convertsNoLinks);
    const edited = text.replace('example.com', 'other.test');
    const result = await again(project, { 'a.md': edited });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(lined(await withLinks(project))).toBe(lined(noted(edited)));
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('keeps the links of a file that the compile wrote without them, and takes its edit in', async () => {
    const project = await taken({ 'a.md': PAGE }, convertsNoLinks);
    const result = await again(project, { 'a.md': 'Read the page.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(await withLinks(project)).toBe(PAGE.replace('See', 'Read'));
  });

  it('takes an edit in beside a footnote', async () => {
    const text = `${PAGE.trim()}[^1]\n\n[^1]: A note.\n`;
    const project = await taken({ 'a.md': text }, convertsNoLinks);
    const result = await again(project, { 'a.md': 'Read the page.[^1]\n\n[^1]: A note.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    const now = lined(noted(text.replace('See', 'Read')));
    expect(lined(await withLinks(project))).toBe(now);
  });

  it('takes an edit in where a link holds a picture, and the layouts write notes', async () => {
    const text = 'See [![x](https://p.test/x.png) two](https://two.test).\n';
    const project = await taken({ 'a.md': text }, async (made) => {
      convertsNoLinks(made);
      await wrapped(made, { notes: true });
    });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const now = text.replace('See', 'Read');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(await withLinks(project)).toBe(now);
  });

  it('keeps a comment with a link, and a link whose address Markdown reads as none', async () => {
    const project = await taken({ 'a.md': PAGE }, convertsNoLinks);
    const [item] = await itemsOf(project, 'a.md');
    const opened = await openInMemory(project.dir, project.files);
    const content = await (await readForEditing(opened)).documents.promises.text(item!.id);
    const own = linkIn(content);
    const linked = (target: LinkTarget, text: string): MarkupNode => ({
      ...own,
      target,
      content: own.content.map((node) =>
        node.kind === 'text'
          ? { ...node, text, format: { ...node.format, field: linkField(target) } }
          : node,
      ),
    });
    const note = plainDocument('x');
    note.paragraphs[0]!.content = [linked({ kind: 'address', address: 'https://c.test' }, 'more')];
    content.comments = [{ id: COMMENT, color: [1, 1, 0], text: note }];
    content.paragraphs[0]!.content.push(
      linked({ kind: 'comment', id: COMMENT }, ' noted'),
      linked({ kind: 'address', address: 'no address' }, ' odd'),
    );
    await saveProject(opened, { documents: new Map([[item!.id, { content }]]) });
    const text = (await compiled(project))['a.md']!;
    const result = await again(project, { 'a.md': text.replace('See', 'Read') });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    const after = await readForEditing(await openInMemory(project.dir, project.files));
    const held = await after.documents.promises.text(item!.id);
    expect(linkIn(held.comments[0]!.text).target).toEqual({
      kind: 'address',
      address: 'https://c.test',
    });
    expect(held.paragraphs[0]!.content.filter(({ kind }) => kind === 'link')).toHaveLength(3);
  });

  it('names no file as it was, where another file has none of its links', async () => {
    const project = await taken({ 'a.md': PAGE, 'b.md': PAGE }, convertsNoLinks);
    const result = await again(project, { 'b.md': 'Read the page.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(await withLinks(project)).toBe(PAGE);
  });

  it.each([
    ['in a footnote', NOTED, 'One', 'Two'],
    ['in its text', PAGE, 'See', 'Read'],
  ])(
    'takes in a file with a link %s, where another file has none of its links',
    async (_, text, from, to) => {
      const project = await taken({ 'a.md': text, 'b.md': PAGE }, convertsNoLinks);
      const edited = text.replace(from, to);
      const result = await again(project, { 'a.md': edited, 'b.md': 'See the page.\n' });
      expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
      expect(lined(await withLinks(project))).toBe(lined(noted(edited)));
      expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    },
  );
});

describe('ingestByRules again: a link that a file has as plain words, where the compile converts no links', () => {
  const TWO = 'See [one](https://one.test) and [two](https://two.test).\n\nMore.\n';
  const WITHOUT = TWO.replace('[two](https://two.test)', 'two');
  const KEPT =
    'a.md: the project keeps the link "two" to https://two.test, which the file has as plain words. The compile converts no links, so the file does not show whether a person took it out. To take it out, change the project.';
  const LINK = { file: 'a.md', text: 'two', address: 'https://two.test' };

  it('stays with no answer, and is named, and the other changes come in', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const now = WITHOUT.replace('See', 'Read').replace('More', 'Other');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [KEPT], changedItems: 1 });
    expect(await withLinks(project)).toBe(TWO.replace('See', 'Read').replace('More', 'Other'));
  });

  it.each([
    ['alone', WITHOUT],
    ['beside other changes', WITHOUT.replace('See', 'Read')],
  ])('is asked of once, and goes on a yes, where it changed %s', async (_, now) => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const asks = vi.fn<TakesLinkOut>().mockResolvedValue(true);
    const result = await again(project, { 'a.md': now }, asks);
    expect(asks.mock.calls).toEqual([[LINK]]);
    expect(result).toMatchObject({
      leftOut: [],
      linksOut: [
        'a.md: the link "two" to https://two.test goes out of the project, as you answered.',
      ],
      changedItems: 1,
    });
    expect(await withLinks(project)).toBe(now);
    expect(await again(project)).toMatchObject({ leftOut: [], linksOut: [], changedItems: 0 });
  });

  it('stays, and is not said to go out, where the changes of its file stay out', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const now = `${WITHOUT}\nA new note.[^z]\n\n[^z]: Zed.\n`;
    const result = await again(project, { 'a.md': now }, async () => true);
    expect(result).toMatchObject({ linksOut: [], changedItems: 0 });
    expect(result.leftOut).toContainEqual(expect.stringContaining('its changes stay out'));
    expect(await withLinks(project)).toBe(TWO);
  });

  it('stays on a no', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const result = await again(project, { 'a.md': WITHOUT }, async () => false);
    expect(result).toMatchObject({ leftOut: [KEPT], changedItems: 0 });
    expect(await withLinks(project)).toBe(TWO);
  });

  it('stays, and is named, where the title of its item changes', async () => {
    const project = await taken({ 'a.md': `# A\n\n${TWO}` }, async (made) => {
      convertsNoLinks(made);
      await titledTexts(made);
    });
    const result = await again(project, { 'a.md': `# B\n\n${WITHOUT}` });
    expect(result).toMatchObject({ leftOut: [KEPT], changedItems: 1 });
    expect(await withLinks(project)).toBe(`# B\n\n${TWO}`);
  });

  it('is asked of each on its own, where a file lacks more than one', async () => {
    const text = TWO.replace('More', '[Three](https://three.test)');
    const project = await taken({ 'a.md': text }, convertsNoLinks);
    const now = WITHOUT.replace('More', 'Three');
    const result = await again(
      project,
      { 'a.md': now },
      async ({ text: words }) => words === 'two',
    );
    expect(result.leftOut).toEqual([expect.stringContaining('the link "Three"')]);
    expect(await withLinks(project)).toBe(now.replace('Three', '[Three](https://three.test)'));
  });

  it('goes with its words, with no question', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const asks = vi.fn<TakesLinkOut>();
    const now = TWO.replace(' and [two](https://two.test)', '');
    const result = await again(project, { 'a.md': now }, asks);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(asks).not.toHaveBeenCalled();
    expect(await withLinks(project)).toBe(now);
  });

  it('is the one of two alike that the file lacks', async () => {
    const text = 'See [it](https://one.test) and [it](https://one.test) and [x](https://x.test).\n';
    const project = await taken({ 'a.md': text }, convertsNoLinks);
    const now = text.replace('[it](https://one.test) and [x]', 'it and [x]');
    await again(project, { 'a.md': now }, async () => true);
    expect(await withLinks(project)).toBe(now);
  });

  it('says which it is of the links of the file with its words and address', async () => {
    const it3 = '[it](https://one.test)';
    const text = `See ${it3}, ${it3} and ${it3}, or [x](https://x.test).\n`;
    const project = await taken({ 'a.md': text }, async (made) => {
      convertsNoLinks(made);
      await wrapped(made, { prefix: `Go ${it3}.\n\n` });
    });
    const asks = vi.fn<TakesLinkOut>(async () => false);
    const now = `Go ${it3}.\n\n${text.replace(`${it3} and`, 'it and')}`;
    await again(project, { 'a.md': now }, asks);
    const link = { file: 'a.md', text: 'it', address: 'https://one.test' };
    expect(asks.mock.calls).toEqual([[{ ...link, which: { at: 2, of: 3 } }]]);
  });

  it('is asked of in no file that has none of its links', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const asks = vi.fn<TakesLinkOut>();
    const result = await again(project, { 'a.md': 'Read one and two.\n\nMore.\n' }, asks);
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(asks).not.toHaveBeenCalled();
    expect(await withLinks(project)).toBe(TWO.replace('See', 'Read'));
  });

  it('is there, where it moved in its file', async () => {
    const project = await taken({ 'a.md': TWO }, convertsNoLinks);
    const now = 'See [two](https://two.test) and [one](https://one.test).\n\nMore.\n';
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(await withLinks(project)).toBe(now);
  });
});

describe.each([
  ['converts links', () => undefined],
  ['converts no links', convertsNoLinks],
])('ingestByRules again: the title of a link, where the compile %s', (_, change) => {
  it.each([
    ['an address', PAGE, 'example.com', 'example.com "Hint"'],
    ['another file', 'See [the other](b.md).\n', 'b.md', 'b.md "Hint"'],
    ['an address in a list', '* [a](https://a.test)\n* b\n', 'a.test', 'a.test "Hint"'],
  ])('names one that a person adds to a link to %s', async (__, text, from, to) => {
    const project = await taken({ 'a.md': text, ...OTHER }, change);
    const was = await withLinks(project);
    const result = await again(project, { 'a.md': text.replace(from, to) });
    expect(result.changedItems).toBe(0);
    expect(result.leftOut).toEqual([expect.stringContaining('a.md: ')]);
    expect(await withLinks(project)).toBe(was);
  });

  it('names one beside a changed word, and none that a file held from the start', async () => {
    const titled = PAGE.replace('.com', '.com "Hint"');
    const project = await taken({ 'a.md': `${PAGE}\nMore.\n`, 'b.md': titled }, change);
    const edited = `${titled}\nOther.\n`;
    const result = await again(project, { 'a.md': edited });
    expect(result.leftOut).toEqual([expect.stringContaining('a.md: ')]);
  });
});

describe.each([
  ['converts links', () => undefined],
  ['converts no links', convertsNoLinks],
])('ingestByRules again: bold in a format that writes none, where the compile %s', (_, change) => {
  const MMD = 'MultiMarkdown';

  /** A second ingest by the MultiMarkdown format, after a first of `was`. */
  async function second(was: string, now: string) {
    const project = await blank({ 'a.md': was }, change);
    await ingested(project, MMD);
    await put(project, { 'a.md': now });
    const { result } = await ingested(project, MMD);
    return { result, project };
  }

  it.each([
    ['bold in a link', 'See [**the page**](https://example.com).\n', 'bold', '"the", "page"'],
    ['bold around a link', 'See **[the page](https://example.com)**.\n', 'bold', '"the", "page"'],
    ['italic in a link', 'See [the *page*](https://example.com).\n', 'italic', '"page"'],
    ['bold in text', '**See** [the page](https://example.com).\n', 'bold', '"See"'],
  ])('names %s that a person adds', async (__, now, look, words) => {
    const { result } = await second(PAGE, now);
    expect(result.leftOut).toEqual([
      `a.md: the project does not take the ${look} of these words, since the compile format writes no ${look} text: ${words}.`,
    ]);
  });

  it('names bold beside the comment of an item', async () => {
    const comment = '<!-- item 00000000-0000-4000-8000-000000000000 -->\n\n';
    const { result } = await second(`${comment}One.\n`, `${comment}**One**.\n`);
    expect(result.leftOut).toContainEqual(expect.stringContaining('bold of these words'));
  });

  it('takes the changed words in beside the bold that it names', async () => {
    const { result, project } = await second('One.\n\nMore.\n', 'One.\n\n**Other**.\n');
    expect(result.leftOut).toEqual([expect.stringContaining('"Other"')]);
    expect((await compiled(project, MMD))['a.md']).toBe('One.\n\nOther.\n');
  });

  it.each([
    ['a link', 'See [**the page**](https://example.com) and **[more](https://a.test)**.\n'],
    ['a table', '| **a** | b |\n| --- | --- |\n| *c* | d |\n'],
    ['a list and a quote', '* **a** b\n\n> *c* d\n'],
    ['a heading', '# **A** b\n\nText.\n'],
    ['raw markup', 'A **b**\\\n*c*.\n'],
    ['a footnote', 'A.[^1]\n\n[^1]: See **b** and *c*.\n'],
  ])('names no bold in a file as it was in %s', async (__, text) => {
    const { result } = await second(text, text);
    expect(result).toMatchObject({ leftOut: [], changedItems: 0 });
  });
});
