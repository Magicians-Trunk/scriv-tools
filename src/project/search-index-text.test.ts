import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { footnote, link, rtfDocument, table } from '../../test/rtf-builder.ts';
import { NEW_COMMENT_COLOR, projectDocuments, readDocumentText } from '../document/document.ts';
import { openInMemory } from './project.ts';
import { readSearchIndex } from './search-index.ts';
import { commentsAsIndexed, IndexedTexts, textAsIndexed } from './indexed-text.ts';

/** The fixture projects, read from the disk before the tests, so no test waits for the disk. */
const PROJECTS = {
  tables: heldFixture('tables.scriv'),
  outstanding: heldFixture('outstanding.scriv'),
  leftovers: heldFixture('leftovers.scriv'),
  followups: heldFixture('followups.scriv'),
  alignment: heldFixture('alignment.scriv'),
};

/** A fixture's document as the index holds it, from the fixture held in memory. */
async function indexedOf(fixture: keyof typeof PROJECTS, id: string): Promise<string> {
  const held = PROJECTS[fixture];
  const files = held.held();
  const project = await openInMemory(held.dir, files);
  return new IndexedTexts({ project }).of(
    await projectDocuments(held.dir, files).promises.text(id),
  );
}

const SITTING = heldFixture('sitting-search-index');

/** A document of the sitting, by the folder of its files. */
const sitting = async (name: string) =>
  await projectDocuments(SITTING.dir, SITTING.held()).promises.text(name);

// Each text below is the one Scrivener 3.5.2 wrote in the fixture's own search index.
describe('indexed text, as Scrivener writes it', () => {
  it('gives a merged table cell no line of its own, across or down', async () => {
    expect(await indexedOf('tables', '7ED59AE4-255A-4726-9051-B4BE5995D5A2')).toBe(
      'Intro\nMerged header\nleft\nright\nTable caption\nClosing line',
    );
    expect(await indexedOf('outstanding', 'A0000000-0000-4000-8000-000000000146')).toBe(
      'H1\nH2\ntall\nr1\nr2\n',
    );
  });

  it('keeps the text of an inline footnote, an annotation and Preserve Formatting in place', async () => {
    expect(await indexedOf('outstanding', 'A0000000-0000-4000-8000-000000000136')).toBe(
      'Text with a notethe footnote and more.',
    );
    expect(await indexedOf('outstanding', 'A0000000-0000-4000-8000-000000000137')).toBe(
      'Text an annotation more.',
    );
    expect(await indexedOf('outstanding', 'A0000000-0000-4000-8000-000000000139')).toBe(
      'Raw *kept as typed* done.',
    );
    expect(await indexedOf('leftovers', 'A56D5094-B6D3-43EB-9C1D-86A717B01429')).toBe(
      'ends with a notethe note ',
    );
  });

  it('ends with a line break when the last paragraph ends with a mark, a list item or a cell', async () => {
    expect(await indexedOf('leftovers', '3B0AE128-EB61-4566-AFE7-A5D30CA1C552')).toBe(
      'before\n\t1.\tone\n\t2.\ttwo\n',
    );
    expect(await indexedOf('followups', '9FFCBAA4-F588-4F48-A71B-C6321FEB1C39')).toBe(
      'ends with a notethe note\n',
    );
    expect(await indexedOf('alignment', 'DD274947-1376-4636-BEFA-87284C44E782')).toBe(
      'Wide\nl1\nr1\n',
    );
  });

  it('gives a mark for an image, and no line for the end of a cell after a nested table', async () => {
    expect(textAsIndexed(await sitting('image'), () => true)).toBe(
      'A footnoteThe included footnote., a link and an image.\n# ',
    );
    expect(textAsIndexed(await sitting('nested-table'), () => true)).toBe(
      'A\nNest a table here inner\na\nb\nAfter.',
    );
  });

  it('gives a comment over two list items once, and one over two cells for each cell', async () => {
    expect(commentsAsIndexed(await sitting('notes-across-blocks'), () => true)).toBe(
      'Across items.\nAcross cells.\nAcross cells.',
    );
  });

  it("keeps the author and the date at the head of a new comment, as the comment's own text", async () => {
    const { dir, held } = heldFixture('sitting-comment-head');
    const document = await projectDocuments(dir, held()).promises.text('comment-head');
    const reading = readSearchIndex(held().all().get(path.join(dir, 'after.indexes'))!);
    const [scrivener] = 'index' in reading ? reading.index.documents : [];
    expect(scrivener!.comments).toBe('Ada Example 12/30/26, 4:52\u202FAMSaid today');
    expect(commentsAsIndexed(document, () => true)).toBe(scrivener!.comments);
    expect(document.comments[0]!.author).toBe('Ada Example');
  });

  it('counts the cells of a comment on a word of a footnote', () => {
    const cell = {
      text: `${link('https://example.com', 'x')}${footnote(link('scrivcmt://C1', 'word'))}`,
    };
    const { paragraphs } = readDocumentText(rtfDocument(table([[cell, cell]])));
    const text = readDocumentText('Said.');
    const comments = [{ id: 'C1', color: [...NEW_COMMENT_COLOR], text }];
    expect(commentsAsIndexed({ paragraphs, comments }, () => true)).toBe('Said.\nSaid.');
  });
});
