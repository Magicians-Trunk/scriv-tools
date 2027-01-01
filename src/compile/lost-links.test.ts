import { describe, expect, it } from 'vite-plus/test';
import { prefixed, suffixed, written as compiled } from '../../test/layout-text.ts';
import { footnote, link } from '../../test/rtf-builder.ts';
import { compileOn } from '../../test/setting-trial.ts';

/** Words with a link to an item that the project does not have. */
const lost = (words: string) => link('scrivlnk://GONE', words);

const CORRECTION = 'Link the placeholder to an item of the project, or take the link off it';

/** The stop of a placeholder whose link goes to that item. */
const stop = (written: string, holder: string) =>
  `Unsupported: ${written} linked to an item that the project does not have (GONE) in ${holder}. ${CORRECTION}`;

describe('a stop in a footnote', () => {
  it('names the item that has the footnote', async () => {
    await expect(compileOn({ text: `a${footnote('<$createdDate:VV>')}` })).rejects.toThrow(
      'date pattern VV in "First" (A)',
    );
  });
});

describe('a placeholder linked to an item that is gone', () => {
  it.each([
    ['the text', { text: lost('<$title>') }, '<$title>'],
    ['another placeholder', { text: `<$n:${lost('<$title>')}>` }, '<$title>'],
    ['a footnote', { text: `a${footnote(lost('<$hn>'))}` }, '<$hn>'],
    ['an include', { text: `a ${lost('<$include>')}` }, '<$include>'],
  ])(
    'stops the compile, and names the item that holds the link: %s',
    async (_where, setup, words) => {
      await expect(compileOn(setup)).rejects.toThrow(stop(words, '"First" (A)'));
    },
  );

  it.each([
    ['prefix', prefixed(lost('<$title>')), '<$title>'],
    ['suffix', suffixed(`<$n:${lost('<$title>')}>`), '<$title>'],
    ['prefix', prefixed(lost('<$include>')), '<$include>'],
  ])('names the layout that holds the link: %s', async (side, format, words) => {
    await expect(compiled(format)).rejects.toThrow(
      stop(words, `the ${side} of the section layout "Text Section"`),
    );
  });

  it('stays as written where a backslash escapes it, and keeps the words of any other link', async () => {
    const { text } = await compileOn({ text: `${lost(String.raw`\\<$title>`)} ${lost('words')}` });
    expect(text).toContain('<$title> words');
    expect(await compiled(prefixed(lost(String.raw`\\<$title>`)))).toContain('<$title>');
  });
});
