import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { A, bullet, formsOf, read, restructure, reread } from '../../test/editable-project.ts';
import { spaceOfLines } from '../document/paragraph-spacing.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';

const NEW: WrittenParagraph = { text: [{ text: 'new' }] };

/** The spaces of the new paragraph that goes in at a place of a text. */
async function spaceAt(text: string, at: number, added = NEW, styles?: string[]) {
  const { dir, files, model } = await read([A(text, styles)]);
  await restructure(model, (paragraphs) => {
    paragraphs.splice(at, 0, added);
  });
  const { paragraphs } = (await formsOf(await reread(dir, files))).structured[0]!;
  const { spaceBefore, spaceAfter } = paragraphs[at]!;
  return { spaceBefore, spaceAfter };
}

/** The size of the text of these items, in points. */
const SIZE = 12;
const LIST = `points${PARA}${bullet('one')}`;
const QUOTE = `<$Scr_Ps::0>quote<!$Scr_Ps::0>${PARA}${PARA}after`;
/** Text in a block of its own, in the first of the styles. */
const inStyle = (words: string) => `<$Scr_Ps::0>${words}<!$Scr_Ps::0>`;
const NONE = { spaceBefore: undefined, spaceAfter: undefined };

describe('the space of new text', () => {
  it('is that between the paragraphs nearest to it', async () => {
    const text = `\\pard\\sa400 a${PARA}b${PARA}\\pard\\sa200 c${PARA}\\pard\\sb60 ${LIST}`;
    expect(await spaceAt(text, 4)).toEqual({ spaceBefore: 13, spaceAfter: undefined });
  });

  it('is that between paragraphs after it, where none stand nearer before it', async () => {
    const text = `${LIST}${PARA}\\pard\\sa200 a${PARA}b${PARA}c`;
    expect(await spaceAt(text, 1)).toEqual({ spaceBefore: 10, spaceAfter: 10 });
  });

  it('is none where a scene break further off has some', async () => {
    const text = `a${PARA}\\pard\\sb400\\sa400 #${PARA}\\pard b${PARA}c${PARA}${LIST}`;
    expect(await spaceAt(text, 5)).toEqual(NONE);
  });

  it('is none between the only two paragraphs, which have none', async () => {
    expect(await spaceAt(`a${PARA}${LIST}`, 1)).toEqual(NONE);
  });

  it('is none for words that come back between those two', async () => {
    const { dir, files, model } = await read([A(`a${PARA}x${PARA}${LIST}`)]);
    const words = async (from: typeof model, text: WrittenParagraph['text']) => {
      await restructure(from, (paragraphs) => {
        paragraphs[1] = { text };
      });
      return await reread(dir, files);
    };
    const again = await words(await words(model, []), [{ text: 'x' }]);
    expect((await formsOf(again)).structured[0]!.paragraphs[1]).toEqual({ text: [{ text: 'x' }] });
  });

  it('is none in a text whose paragraphs have none', async () => {
    expect(await spaceAt(`a${PARA}b${PARA}${LIST}`, 3)).toEqual(NONE);
  });

  it('is one empty line where no other paragraphs say it', async () => {
    const line = spaceOfLines(1, SIZE);
    expect(await spaceAt(LIST, 1)).toEqual({ spaceBefore: line, spaceAfter: line });
  });

  it('is one empty line of text in the usual size for a lone footnote', async () => {
    const note: WrittenParagraph = { text: [{ text: 'n', note: 'footnote' }] };
    const line = spaceOfLines(1);
    expect(await spaceAt(LIST, 1, note)).toEqual({ spaceBefore: line, spaceAfter: line });
  });

  it('is what the form asks, where it asks one', async () => {
    const asked = { ...NEW, spaceBefore: 3, spaceAfter: null };
    expect(await spaceAt(LIST, 1, asked)).toEqual({ spaceBefore: 3, spaceAfter: undefined });
  });

  it('is none for an empty paragraph', async () => {
    expect(await spaceAt(LIST, 1, { text: [] })).toEqual(NONE);
  });

  it('sets it apart from a paragraph in a style, where an empty one did', async () => {
    const { spaceBefore } = await spaceAt(QUOTE, 1, NEW, [STYLES.blockQuote]);
    expect(spaceBefore).toBeGreaterThan(0);
  });

  it('is only that after it between two blocks of one style, which an empty one parts', async () => {
    const text = ['one', '', 'two'].map((words) => words && inStyle(words)).join(PARA);
    const line = spaceOfLines(1, SIZE);
    expect(await spaceAt(text, 1, NEW, [STYLES.blockQuote])).toEqual({
      spaceBefore: undefined,
      spaceAfter: line,
    });
  });

  it('is none for a paragraph that goes on the style above it', async () => {
    const more = { ...NEW, style: 'Block Quote' };
    expect((await spaceAt(QUOTE, 1, more, [STYLES.blockQuote])).spaceBefore).toBeUndefined();
  });

  it('is none under a heading with an empty paragraph after it', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>Title${PARA}<!$Scr_H::1><!$Scr_Ps::0>${PARA}after`;
    expect((await spaceAt(text, 1, NEW, [STYLES.heading])).spaceBefore).toBeUndefined();
  });

  it('is none over a quote that is right above a list', async () => {
    const text = `<$Scr_Ps::0>quote<!$Scr_Ps::0>${PARA}${bullet('one')}`;
    expect(await spaceAt(text, 0, NEW, [STYLES.blockQuote])).toEqual(NONE);
  });
});
