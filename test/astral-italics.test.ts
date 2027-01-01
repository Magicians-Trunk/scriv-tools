import { describe, expect, it } from 'vite-plus/test';
import { applyEdits, readForEditing } from '../src/edit/editable.ts';
import type { DocumentEdit } from '../src/edit/editable.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { paragraphEdits } from '../src/edit/paragraph-edits.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import { saveProject } from '../src/project/save.ts';
import { openInMemory } from '../src/project/project.ts';
import { heldFixture } from './held-fixture.ts';

// An emoji takes two UTF-16 units, so italics after one can land in the middle of a word.
const FIXTURE = heldFixture('astral-italics.scriv');
const ITEM = '11B4CC07-4BD5-427B-A2BB-139F444E2D14';
const TEXT = 'The chest 🧙 holds every friendly word.';
const at = (word: string) => ({ start: TEXT.indexOf(word), end: TEXT.indexOf(word) + word.length });

/** Italics on one word of the paragraph, as a look. */
const look = (word: string): DocumentEdit => ({
  kind: 'look',
  paragraph: 0,
  ...at(word),
  italic: true,
});

/** A copy of the fixture, as it reads after a save with these edits. */
async function savedWith(edits: (before: ReturnType<typeof readParagraphs>) => DocumentEdit[]) {
  const files = FIXTURE.held();
  const { project, documents } = await readForEditing(await openInMemory(FIXTURE.dir, files));
  const before = readParagraphs(project, await documents.promises.text(ITEM));
  const changed = await applyEdits(
    project,
    documents.promises,
    edits(before).map((edit) => ({ item: ITEM, edit })),
  );
  await saveProject(project, { documents: changed });
  const read = await readForEditing(await openInMemory(FIXTURE.dir, files));
  return readParagraphs(read.project, await read.documents.promises.text(ITEM)).map(
    ({ text }) => text,
  );
}

describe('italics beside an astral character', () => {
  it('a project saved as read gains no italics', async () => {
    expect(await savedWith(() => [])).toEqual([[{ text: TEXT }]]);
  });

  it('italics given as a look land on exactly the word, after the emoji and before it', async () => {
    expect(await savedWith(() => [look('friendly')])).toEqual([
      [
        { text: 'The chest 🧙 holds every ' },
        { text: 'friendly', italic: true },
        { text: ' word.' },
      ],
    ]);
    expect(await savedWith(() => [look('chest'), look('word')])).toEqual([
      [
        { text: 'The ' },
        { text: 'chest', italic: true },
        { text: ' 🧙 holds every friendly ' },
        { text: 'word', italic: true },
        { text: '.' },
      ],
    ]);
  });

  it('italics written into the paragraph land on exactly the word after the emoji', async () => {
    const written: WrittenParagraph[] = [
      {
        text: [
          { text: 'The chest 🧙 ' },
          { text: 'holds', italic: true },
          { text: ' every friendly word.' },
        ],
      },
    ];
    expect(
      await savedWith((before) => paragraphEdits(ITEM, before, written).map(({ edit }) => edit)),
    ).toEqual([written[0]!.text]);
  });
});
