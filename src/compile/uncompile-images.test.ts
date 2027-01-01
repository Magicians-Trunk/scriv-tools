import { describe, expect, it } from 'vite-plus/test';
import { bareSections, changedBack } from '../../test/changed-back.ts';
import { mmd } from '../../test/compile-project.ts';
import type { ChangedBack } from '../../test/changed-back.ts';
import { PARA } from '../../test/rtf-builder.ts';

const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename chart}\picw1\pich1\picwgoal40\pichgoal40\jpegblip ffd8}}`;

/** The same image with no file name. */
const UNNAMED = PICTURE.replace(String.raw` {\*\nisusfilename chart}`, '');

/** Each paragraph's words, with an image as `(image)`. */
const words = ({ paragraphs }: ChangedBack) =>
  paragraphs.map(({ text }) => text.map((piece) => (piece.note ? '(image)' : piece.text)).join(''));

describe('the captions of images', () => {
  it.each([
    ['in quotes beside it', `${PICTURE} "A cap"`, ['(image) "New"']],
    ['in brackets beside it', `${PICTURE} [A cap]`, ['(image) [New]']],
    ['in brackets under it', `${PICTURE}${PARA}[A cap]`, ['(image)', '[New]']],
    ['in brackets above it', `[A cap]${PARA}${PICTURE}`, ['[New]', '(image)']],
  ])('go in its reference and come back: %s', async (_, image, held) => {
    const text = `Intro${PARA}${PARA}${image}${PARA}${PARA}after`;
    const back = await changedBack({ text }, ['A cap', 'New']);
    expect(back.compiled).toContain('Intro\n\n![A cap][chart]\n\nafter');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['Intro', '', ...held, '', 'after']);
    const beside = await changedBack({ text }, ['after', 'later']);
    expect(beside.reasons).toEqual([]);
  });

  it('take a mark that the conversion of rich text escapes', async () => {
    const text = `${PICTURE} [a_b *c*]${PARA}after`;
    const back = await changedBack({ text }, ['a\\_b', 'a\\_d'], (options) => {
      options.convertRichTextToMmd = { convert: true };
    });
    expect(back.compiled).toContain(String.raw`![a\_b \*c\*][chart]`);
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['(image) [a_d *c*]', 'after']);
  });

  it('say why no caption comes back where one went', async () => {
    const text = `${PICTURE} "A cap"${PARA}${PARA}after`;
    const { reasons } = await changedBack({ text }, ['A cap', '']);
    expect(reasons).toEqual([{ reason: 'refused', why: expect.stringContaining('came or went') }]);
  });

  it.each([
    ['alone', 'A cap', 'New'],
    ['in brackets', '[A cap]', '[New]'],
  ])('come back in the captions style of the format, %s', async (_, held, now) => {
    const text = `<$Scr_Ps::0>${held}<!$Scr_Ps::0>${PARA}${PICTURE}${PARA}${PARA}after`;
    const back = await changedBack({ text, styles: ['S-CAPTION'] }, ['A cap', 'New'], undefined, {
      styles: [{ name: 'Caption', id: 'S-CAPTION', type: 'Para' }],
      format: (format) => {
        bareSections(format);
        mmd(format).captionStyleId = 'F-CAPTION';
        format.styles!.push({ name: 'Caption', id: 'F-CAPTION', type: 'Para' });
      },
    });
    expect(back.compiled).toContain('![A cap][chart]');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual([now, '(image)', '', 'after']);
  });

  it('leave words beside an image to change, and an image with words before it as it is', async () => {
    const text = `see ${PICTURE} "A cap"${PARA}${PARA}after`;
    const back = await changedBack({ text }, ['see', 'look']);
    expect(back.compiled).toContain('see ![][chart] "A cap"');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['look (image) "A cap"', '', 'after']);
  });

  it('leaves an image with no file name where it is', async () => {
    const back = await changedBack({ text: `${UNNAMED} "A cap"${PARA}${PARA}after` }, [
      'A cap',
      'New',
    ]);
    expect(back.compiled).toContain('![A cap][Image1]');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['(image) "New"', '', 'after']);
  });

  it.each([
    [
      'a name with a space and a bracket',
      PICTURE.replace('chart}', 'chart (1)}'),
      '![][chart (1)]',
    ],
    ['its own name', PICTURE, '![][chart]'],
    ['no name', UNNAMED, '![][Image1]'],
  ])('leave an image with %s and no caption as a reference', async (_, image, written) => {
    const text = `${image.replaceAll('goal40', 'goal20')}${PARA}${PARA}after`;
    const back = await changedBack({ text }, ['after', 'later']);
    expect(back.compiled).toContain(written);
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['(image)', '', 'later']);
    const beside = await changedBack({ text: text.replace(PARA, ` words${PARA}`) }, [
      'words',
      'more',
    ]);
    expect(beside.reasons).toEqual([]);
    expect(words(beside)).toEqual(['(image) more', '', 'after']);
    const { reasons } = await changedBack({ text }, [written, 'gone']);
    expect(reasons).toEqual([{ reason: 'refused', why: expect.stringContaining('came or went') }]);
  });

  it('come back with changed words after them, and an image keeps the text on the next line', async () => {
    const alone = await changedBack({ text: `${PICTURE}${PARA}after` }, ['after', 'later']);
    expect(alone.reasons).toEqual([]);
    expect(words(alone)).toEqual(['(image)', 'later']);
    const both = await changedBack({ text: `${PICTURE} "A cap"${PARA}${PARA}after` }, [
      'A cap][chart]\n\nafter',
      'New][chart]\n\nlater',
    ]);
    expect(both.reasons).toEqual([]);
    expect(words(both)).toEqual(['(image) "New"', '', 'later']);
  });

  it('come back with a changed paragraph beside them, where rich text converts', async () => {
    const back = await changedBack(
      { text: `${PICTURE} "A cap"${PARA}after` },
      ['A cap][chart]\n\nafter', 'New][chart]\n\nlater'],
      (options) => {
        options.convertRichTextToMmd = { convert: true };
      },
    );
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['(image) "New"', 'later']);
  });

  it('come back with a paragraph that came under them', async () => {
    const back = await changedBack({ text: `${PICTURE} "A cap"${PARA}${PARA}after` }, [
      'A cap][chart]',
      'New][chart]\n\nadded',
    ]);
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['(image) "New"', '', 'added', '', 'after']);
  });
});
