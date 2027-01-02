import { describe, expect, it } from 'vite-plus/test';
import { editedFiles, silentGuesses, TWO_LEVELS } from '../../test/list-edits.ts';
import type { EditedPoint } from '../../test/list-edits.ts';
import { plainText } from '../compare/text-compare.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { unknownLevels } from './list-levels.ts';
import type { UnknownLevel } from './list-levels.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleFitsIn } from './style-fits.ts';
import type { StyleRoles } from './style-mapping.ts';

const ROLES: StyleRoles = {
  headings: {},
  quote: 'Quote',
  code: 'Code',
  languages: {},
  codeSpan: 'Code Span',
};

/** A compile that writes each point as an outer one. */
const written = () => 0;

const point = (words: string, level: number, ordered = false): WrittenParagraph => ({
  text: [{ text: words }],
  list: { ordered, level },
});

const BEFORE = TWO_LEVELS.map(({ words, levels }) => point(words, levels[0]!));

/** What the item holds after its file comes in, and the points that the ingest names. */
function takenIn(file: string, before = BEFORE) {
  const unknown: UnknownLevel[] = [];
  const paragraphs = markdownParagraphs(readMarkdown(file), before, ROLES, undefined, undefined, {
    levels: { written, onUnknown: (each) => unknown.push(each) },
  });
  const points = paragraphs.map(({ text, list }) => `${list?.level} ${plainText(text)}`);
  return { paragraphs, points, named: unknown.map(({ point: words }) => words), unknown };
}

/** Each silent guess in some files, with the file. */
const guessesIn = (files: ReadonlyMap<string, readonly EditedPoint[]>) =>
  [...files].flatMap(([file, points]) => {
    const { paragraphs, named } = takenIn(file);
    const levels = paragraphs.map(({ list }) => list?.level);
    const silent = silentGuesses(points, levels, named);
    return silent.length === 0 ? [] : [{ file, silent }];
  });

describe('the levels of a list whose file shows none', () => {
  it('are never a silent guess, after any one edit', () => {
    const { one } = editedFiles();
    expect(one.size).toBeGreaterThan(20);
    expect(guessesIn(one)).toEqual([]);
  });

  it('are never a silent guess, after any two edits', () => {
    const { two } = editedFiles();
    expect(two.size).toBeGreaterThan(200);
    expect(guessesIn(two)).toEqual([]);
  });

  it.each([
    [
      'the words of an inner point',
      '* one\n* zzz\n* two\n* last\n',
      ['0 one', '1 zzz', '0 two', '1 last'],
    ],
    ['the words of two points', '* one\n* x\n* y\n* last\n', ['0 one', '1 x', '0 y', '1 last']],
    ['a point that goes', '* one\n* two\n* last\n', ['0 one', '0 two', '1 last']],
    ['two points that go', '* one\n* two\n', ['0 one', '0 two']],
  ])('stay with no word, after an edit of %s', (_, file, points) => {
    expect(takenIn(file)).toMatchObject({ points, named: [] });
  });

  it.each([
    ['a deletion beside an edit', '* one\n* second\n* last\n', ['second']],
    ['a point that moves', '* one\n* two\n* inner\n* last\n', ['inner']],
    ['a new point', '* one\n* inner\n* new\n* two\n* last\n', ['new']],
    ['a new point after an inner one goes', '* one\n* two\n* new\n* last\n', ['new']],
    ['edits that swap two points', '* one\n* two x\n* inner x\n* last\n', ['two x', 'inner x']],
    ['numbers in place of bullets', '* one\n\n1. inner\n\n* two\n* last\n', ['inner']],
  ])('are named, at the level that the file shows: %s', (_, file, named) => {
    const taken = takenIn(file);
    expect(taken.named).toEqual(named);
    expect(taken.unknown.every(({ level }) => level === 1)).toBe(true);
  });

  it('are named where one of two points with the same words goes', () => {
    const before = [point('a', 0), point('a', 1), point('b', 0)];
    expect(takenIn('* a\n* b\n', before).named).toEqual(['a']);
    expect(takenIn('* a\n* a\n* c\n', before)).toMatchObject({
      points: ['0 a', '1 a', '0 c'],
      named: [],
    });
  });

  it('stay with no word, where a point goes beside an edit and both had one level', () => {
    const before = [point('one', 0), point('a', 1), point('b', 1), point('two', 0)];
    expect(takenIn('* one\n* x\n* two\n', before)).toMatchObject({
      points: ['0 one', '1 x', '0 two'],
      named: [],
    });
  });

  it('name no point of a list that hides no level', () => {
    const before = [...BEFORE, { text: [{ text: 'Words.' }] }, point('x', 0)];
    const file = '* one\n* inner\n* two\n* last\n\nWords.\n\n* x\n* new\n';
    expect(takenIn(file, before).named).toEqual([]);
  });

  it.each([
    ['keeps its style', '* one\n* zzz\n* two\n', { style: 'List', list: { level: 1 } }],
    ['is in a list with numbers now', '* one\n* zzz\n1. two\n', { list: { level: 0 } }],
    [
      'has a list of numbers after it',
      '* one\n* zzz\n\n1. two\n',
      { style: 'List', list: { level: 1 } },
    ],
  ])('are those that compile to the file in an uncompile, where a point %s', (_, file, now) => {
    const before = [point('one', 0), point('inner', 1), point('two', 0)].map((each) => ({
      ...each,
      style: 'List',
    }));
    const format = { marked: new Set<string>(), tight: new Set<string>(), endsLists: true };
    const fits = styleFitsIn(undefined, format);
    const made = markdownParagraphs(readMarkdown(file), before, ROLES, fits, undefined, {
      levels: { written: (style, level) => (style === undefined ? level : 0) },
    });
    expect(made.find(({ text }) => plainText(text) === 'zzz')).toMatchObject(now);
  });

  it('go on past a block that a point holds', () => {
    const held = { text: [{ text: 'q' }], style: 'Quote in List' };
    const before = [point('one', 0), point('inner', 1), held, point('two', 0)];
    const after = [...before, point('new', 0)];
    expect(unknownLevels(before, after, ROLES, written)).toEqual([{ point: 'new', level: 1 }]);
  });
});
