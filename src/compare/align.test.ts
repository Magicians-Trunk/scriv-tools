import { describe, expect, it, vi } from 'vite-plus/test';
import { alignParagraphs, alignWords, textTokens, wordSets } from './align.ts';

describe('lining up paragraphs', () => {
  it('matches what reads the same, and what is most alike between', () => {
    const was = ['one', 'the quick brown fox jumps', 'gone for good', 'three'];
    const now = ['one', 'brand new words here', 'the quick red fox jumps', 'three'];
    expect(alignParagraphs(was, now)).toEqual([
      { was: 0, now: 0 },
      { now: 1 },
      { was: 1, now: 2 },
      { was: 2 },
      { was: 3, now: 3 },
    ]);
  });

  it('never pairs what shares too little, or has no words', () => {
    expect(alignParagraphs(['alpha beta'], ['gamma delta'])).toEqual([{ was: 0 }, { now: 0 }]);
    expect(alignParagraphs(['...'], ['!!!'])).toEqual([{ was: 0 }, { now: 0 }]);
    expect(alignParagraphs(['alpha'], [])).toEqual([{ was: 0 }]);
    expect(alignParagraphs([], ['alpha'])).toEqual([{ now: 0 }]);
  });

  it('prefers the better of two pairings, in order', () => {
    const was = ['a b c d', 'e f g h'];
    const now = ['e f g x'];
    expect(alignParagraphs(was, now)).toEqual([{ was: 0 }, { was: 1, now: 0 }]);
    expect(alignParagraphs(now, was)).toEqual([{ now: 0 }, { was: 0, now: 1 }]);
  });

  it('pairs about 2,500 changed paragraphs as they come, scoring none against another', () => {
    const count = 2500;
    // Each paragraph's words are the next one's in the old version, so a score would pair them
    // one place off. As they come, each pairs with the one at its place.
    const was = Array.from({ length: count }, (_, at) => `was ${at} alpha beta gamma`);
    const now = Array.from({ length: count }, (_, at) => `was ${at + 1} alpha beta gamma delta`);
    const scored = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    const lines = alignParagraphs(was, now);
    expect(scored).not.toHaveBeenCalled();
    scored.mockRestore();
    expect(lines).toEqual(Array.from({ length: count }, (_, at) => ({ was: at, now: at })));
  });

  it('pairs too many paragraphs of uneven number as they come, the rest going or coming', () => {
    const many = Array.from({ length: 600 }, (_, at) => `was ${at}`);
    const more = Array.from({ length: 602 }, (_, at) => `now ${at}`);
    const paired = Array.from({ length: 600 }, (_, at) => ({ was: at, now: at }));
    expect(alignParagraphs(many, more)).toEqual([...paired, { now: 600 }, { now: 601 }]);
    expect(alignParagraphs(more, many)).toEqual([...paired, { was: 600 }, { was: 601 }]);
  });

  it('still scores paragraphs each against each at 500 a side', () => {
    const was = Array.from({ length: 500 }, (_, at) => `old ${at} alpha beta gamma`);
    const now = ['new first', ...was.slice(0, 499).map((text) => `${text} delta`)];
    const lines = alignParagraphs(was, now);
    expect(lines.slice(0, 3)).toEqual([{ now: 0 }, { was: 0, now: 1 }, { was: 1, now: 2 }]);
    expect(lines.at(-1)).toEqual({ was: 499 });
  });

  it('takes what must match from `key` when that is more than the text', () => {
    const lines = alignParagraphs(['same'], ['same'], { was: ['x'], now: ['y'] });
    expect(lines).toEqual([{ was: 0, now: 0 }]);
  });
});

/** Another version of some paragraphs, which match on their text. */
const versions = (now: string[]) => ({ now, key: now });

describe('lining up paragraphs beside another version', () => {
  it('never pairs a paragraph that the other version adds, however alike, and pairs one it changes as it does', () => {
    const was = ['alpha beta gamma', 'end'];
    const now = ['my own alpha beta gamma', 'gamma beta alpha', 'end'];
    const added = versions(['alpha beta gamma', 'gamma beta alpha', 'end']);
    expect(alignParagraphs(was, now)[0]).toEqual({ now: 0 });
    expect(alignParagraphs(was, now, undefined, added)).toEqual([
      { was: 0, now: 0 },
      { now: 1 },
      { was: 1, now: 2 },
    ]);
    const changed = versions(['alpha beta gamma delta', 'end']);
    expect(
      alignParagraphs(was, ['alpha beta gamma delta', 'mine', 'end'], undefined, changed),
    ).toEqual([{ was: 0, now: 0 }, { now: 1 }, { was: 1, now: 2 }]);
  });

  it('never pairs one that the other version adds where too many stand between to score', () => {
    const was = Array.from({ length: 600 }, (_, at) => `was ${at}`);
    const now = ['added', ...Array.from({ length: 599 }, (_, at) => `now ${at}`)];
    const lines = alignParagraphs(was, now, undefined, versions(['added', ...was]));
    expect(lines.slice(0, 3)).toEqual([{ was: 0 }, { now: 0 }, { was: 1, now: 1 }]);
  });
});

describe('the words of texts', () => {
  it('are those of each text alone, whatever a text starts or ends with', () => {
    const texts = [
      '',
      'one, two',
      'ends\r',
      '\nstarts',
      '',
      '\u0301e',
      'a\u2029b',
      '漢字',
      'かな',
      '',
    ];
    const words = new Intl.Segmenter('en', { granularity: 'word' });
    const alone = texts.map((text) => [...words.segment(text)]);
    expect(textTokens(texts)).toEqual(alone.map((all) => all.map(({ segment }) => segment)));
    expect(wordSets(texts)).toEqual(
      alone.map(
        (all) => new Set(all.filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment)),
      ),
    );
    expect(textTokens([])).toEqual([]);
  });
});

describe('lining up words', () => {
  it('gives the stretches that differ, a word at a time', () => {
    expect(alignWords('one two three', 'one 2 three four')).toEqual([
      { start: 4, end: 7, nowStart: 4, nowEnd: 5 },
      { start: 13, end: 13, nowStart: 11, nowEnd: 16 },
    ]);
    expect(alignWords('same', 'same')).toEqual([]);
  });

  it('puts a change that fits at more than one place where another version has it', () => {
    const [was, now] = ['One.', 'My One. Two.'];
    expect(alignWords(was, now, 'One. Two.').at(-1)).toEqual({
      start: 4,
      end: 4,
      nowStart: 7,
      nowEnd: 12,
    });
    expect(alignWords(was, now).at(-1)).toEqual({ start: 3, end: 3, nowStart: 6, nowEnd: 11 });
  });
});
