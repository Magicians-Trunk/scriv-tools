import { describe, expect, it } from 'vite-plus/test';
import { BoundText } from '../rtf/bound-text.ts';
import type { StylesBack } from './styles-back.ts';
import { ownTexts } from './tool-words.ts';

const STYLES: StylesBack = {
  openings: [],
  characters: [],
  alike: [],
  marked: new Set(),
  separators: [],
};

/** A file's text from its paragraphs. */
const file = (...paragraphs: string[]) => paragraphs.join('\n\n');

/** Write's text with the person's changes, where a tool made `piped` and the file holds `now`. */
function own(written: string, piped: string, now: string, takes: boolean) {
  const input = { marked: new BoundText(written), piped, markdown: now, takes: () => takes };
  const [text] = ownTexts([input], STYLES);
  return { markdown: text!.markdown, reasons: text!.left.flatMap(({ reasons }) => reasons) };
}

describe("a person's words in a file that a tool rewrote", () => {
  it('leaves each file as it is where no tool changed one', () => {
    expect(own('one two', 'one two', 'one 2', false)).toEqual({ markdown: 'one 2', reasons: [] });
  });

  it.each([
    [
      "a tool's word moved, with none of its neighbors",
      file('ant bee cow', 'dog elk fox gnu hen'),
      file('AXE bee cow', 'dog elk fox gnu hen.'),
      file('bee new AXE', 'dog elk fox gnu hen.'),
    ],
    [
      "a part of a tool's longer rewrite moved",
      file('ant bee cow dog elk', 'fox gnu hen'),
      file('ant AXE BOX dog elk', 'fox gnu hen'),
      file('ant AXE elk', 'fox gnu hen BOX dog'),
    ],
    [
      "a paragraph went, whose end a tool's paragraph took the place of",
      file('ant bee cow dog', 'elk fox gnu', 'hen'),
      file('ant bee cow', 'AXE', 'elk fox gnu.', 'hen'),
      file('AXE', 'elk fox gnu.', 'ant bee cow', 'hen'),
    ],
    [
      'one word moved among other new words',
      file('ant bee', 'cow dog elk'),
      file('AXE bee', 'cow dog elk'),
      file('cow dog elk new AXE'),
    ],
  ])("changes nothing where a tool's words can't be told: %s", (_, written, piped, now) => {
    const { markdown, reasons } = own(written, piped, now, false);
    expect(markdown).toBe(written);
    expect(reasons.map(({ reason }) => reason)).toContain('tool-words');
  });

  it.each([
    [
      "words put in beside a tool's paragraph that took the place of a word",
      file('ant bee cow dog', 'elk fox', 'gnu hen ibis jay'),
      file('ant bee cow', 'AXE', 'elk fox.', 'gnu hen ibis jay'),
      file('ant bee cow hen ibis', 'AXE', 'elk fox.', 'gnu jay'),
      file('ant bee cow hen ibis', 'AXE', 'elk fox', 'gnu jay'),
    ],
    [
      "words moved to just after a tool's paragraph that took the place of a word",
      file('ant bee', 'cow dog elk fox gnu hen ibis'),
      file('AXE bee', 'BOX', 'dog elk fox gnu hen ibis.'),
      file('AXE bee', 'BOX', 'gnu hen dog elk fox ibis.'),
      file('ant bee', 'BOX', 'gnu hen dog elk fox ibis'),
    ],
    [
      "a new word in place of a tool's, before its paragraph",
      file('ant bee', 'cow dog elk'),
      file('ant AXE', 'BOX', 'dog elk'),
      file('ant new', 'BOX', 'dog elk'),
      file('ant new', 'cow dog elk'),
    ],
  ])(
    'loses and doubles no word of a change that the person takes: %s',
    (_, written, piped, now, after) => {
      expect(own(written, piped, now, true)).toEqual({ markdown: after, reasons: [] });
    },
  );

  it.each([
    [
      "puts back a word that the tool left out of a text's start in no other text",
      file('ant bee cow', 'dog elk'),
      file('bee cow', 'dog elk'),
      file('bee cow', 'dog elk new bee'),
      file('ant bee cow', 'dog elk new bee'),
      [],
    ],
    [
      'takes out a stretch in which the tool left a word out',
      file('ant bee cow dog elk'),
      file('ant bee dog elk'),
      file('ant'),
      file('ant'),
      [],
    ],
    [
      'asks where the tool left a word out beside a word that the person takes out',
      file('ant bee cow dog'),
      file('ant cow dog'),
      file('ant dog'),
      file('ant bee cow dog'),
      ['tool-words'],
    ],
    [
      'puts in one word for a copy that reads as two places of the tool',
      file('ant bee cow', 'ant bee cow', 'dog'),
      file('ant AXE cow', 'ant AXE cow', 'dog'),
      file('ant AXE cow', 'ant AXE cow', 'dog', 'new ant AXE cow'),
      file('ant bee cow', 'ant bee cow', 'dog', 'new ant bee cow'),
      [],
    ],
    [
      "keeps new paragraphs around a tool's word apart from it",
      file('ant', 'bee'),
      file('AXE', 'bee'),
      file('new', 'AXE', 'bee'),
      file('new', 'ant', 'bee'),
      [],
    ],
  ])('%s', (_, written, piped, now, after, why) => {
    const { markdown, reasons } = own(written, piped, now, false);
    expect(markdown).toBe(after);
    expect(reasons.map(({ reason }) => reason)).toEqual(why);
  });

  it("puts Write's word into a paste beside a list that the tool marked", () => {
    const { markdown } = own(
      file('* ant\n* bee', 'cow dog elk'),
      file('- ant\n- bee', 'cow DOG elk'),
      file('- ant\n- cow DOG elk\n- bee', 'cow DOG elk'),
      false,
    );
    expect(markdown).toBe(file('* ant\n* cow dog elk\n* bee', 'cow dog elk'));
  });

  it.each([
    [
      'numbers, of another kind of mark',
      '1) ant\n2) bee',
      '1. ant\n2. bee',
      '1. ant\n2. bee\n3. cow',
      '1) ant\n2) bee\n3) cow',
    ],
    [
      'two marks for one',
      '* ant\n\ntext\n\n+ bee',
      '- ant\n\ntext\n\n- bee',
      '- ant\n\nwords\n\n- bee',
      '* ant\n\nwords\n\n+ bee',
    ],
    [
      'a list in a quote, beside one of another kind',
      '> * ant\n\n1. bee',
      '> - ant\n\n1. bee',
      '> - ant\n> - cow\n\n1. bee',
      '> * ant\n> * cow\n\n1. bee',
    ],
    [
      'an item of its own first',
      '* ant\n* bee',
      '- AXE\n- ant\n- bee',
      '- AXE\n- ant\n- bee\n- cow',
      '* ant\n* bee\n* cow',
    ],
    ['numbers for bullets', '* ant\n* bee', '1. ant\n2. bee', '1. ant\n2. cow', '* ant\n* cow'],
  ])("keeps Write's marks of a list: %s", (_, written, piped, now, after) => {
    expect(own(written, piped, now, false)).toEqual({ markdown: after, reasons: [] });
  });
});
