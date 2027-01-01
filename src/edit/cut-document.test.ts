import { describe, expect, it } from 'vite-plus/test';
import { A, read } from '../../test/editable-project.ts';
import { pngFile } from '../../test/png-file.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { DocumentText } from '../document/document.ts';
import { cutDocument } from './cut-document.ts';
import type { DocumentCut } from './cut-document.ts';
import { makeEdits } from './document-edits.ts';
import { readParagraphs } from './edit-pieces.ts';
import type { Inline } from './edit-pieces.ts';

const picture = (name: string): Inline => ({
  text: `${name}.png`,
  note: 'picture',
  data: Buffer.from(pngFile(4, 6)).toString('base64'),
});

/** A document whose second paragraph holds these pieces, between `one` and `last`. */
async function opened(...inlines: Inline[]) {
  const { model } = await read([A(`one${PARA}x${PARA}last`)]);
  const { project, documents } = model;
  const document = await documents.promises.text('A');
  await makeEdits(project, document, [
    { kind: 'inlines', paragraph: 1, first: 0, count: 1, text: inlines },
  ]);
  const half = async (edits: Parameters<typeof makeEdits>[2]) => {
    const copy = structuredClone(document);
    await makeEdits(project, copy, edits);
    return copy;
  };
  return {
    document,
    halves: async (at: DocumentCut) => {
      const { before, after } = cutDocument(document, at);
      return { before: await half(before), after: await half(after) };
    },
    words: (text: DocumentText) =>
      readParagraphs(project, text).map(({ text: pieces }) =>
        pieces.map((each) => each.text).join(''),
      ),
  };
}

const at = (paragraph: number, offset = 0, notes = 0): DocumentCut => ({
  paragraph,
  offset,
  notes,
});

/** The words of the links in a paragraph. */
const linked = ({ paragraphs }: DocumentText, paragraph: number) =>
  paragraphs[paragraph]!.content.flatMap((node) =>
    node.kind === 'link' ? node.content.map((part) => ('text' in part ? part.text : '')) : [],
  );

describe('a document cut in two', () => {
  it.each([
    ['the start', at(0), [], ['one', 'two three', 'last']],
    ['between paragraphs', at(1), ['one'], ['two three', 'last']],
    ['the end of a paragraph', at(1, 9), ['one', 'two three'], ['last']],
    ['the middle of a paragraph', at(1, 5), ['one', 'two t'], ['hree', 'last']],
    ['the end', at(3), ['one', 'two three', 'last'], []],
  ])('at %s, has each half whole', async (_place, place, before, after) => {
    const { halves, words } = await opened({ text: 'two ' }, { text: 'three', bold: true });
    const made = await halves(place);
    expect(words(made.before)).toEqual(before);
    expect(words(made.after)).toEqual(after);
  });

  it('keeps each picture in the half that it is in, as it was', async () => {
    const { document, halves, words } = await opened(
      { text: 'a' },
      picture('shot'),
      picture('shot'),
      { text: 'b' },
    );
    const { before, after } = await halves(at(1, 1, 1));
    expect(words(before)).toEqual(['one', 'ashot']);
    expect(words(after)).toEqual(['shotb', 'last']);
    const [first, second] = document.paragraphs[1]!.content.filter(
      ({ kind }) => kind === 'picture',
    );
    expect(before.paragraphs[1]!.content).toContainEqual(first);
    expect(after.paragraphs[0]!.content).toContainEqual(second);
  });

  it('cuts a link in two, each half a link', async () => {
    const link = { kind: 'address' as const, address: 'https://example.com/' };
    const { halves } = await opened({ text: 'go ' }, { text: 'there', link }, { text: ' now' });
    const { before, after } = await halves(at(1, 5));
    expect(linked(before, 1).join('')).toBe('th');
    expect(linked(after, 0).join('')).toBe('ere');
  });
});
