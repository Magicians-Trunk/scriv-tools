import { describe, expect, it } from 'vite-plus/test';
import { differingFiles } from './compile-differs.ts';
import type { ComparedCompiles } from './compile-differs.ts';

/** A compile of one file. */
const one = (text: string) => new Map([['a.md', text]]);

/** The other compiles of the file, with no tool, no move and no wrap. */
const ONLY = {
  committed: one('one two'),
  before: one('one two'),
  hasTools: false,
  moved: new Set<string>(),
  writesLinks: true,
  joinedLines: async () => [],
  unwrapped: (_: string, text: string) => ({ text, lines: [] }),
};

/** What the comparison of the file with the compile after an uncompile gives. */
async function differs(
  now: string | undefined,
  after: string,
  more: Partial<ComparedCompiles> = {},
) {
  const [found] = await differingFiles({
    ...ONLY,
    after: one(after),
    read: async () => now,
    ...more,
  });
  return found && { line: found.line, isOwn: found.isOwn };
}

/** Two lines of the file that join the line before them. */
const joined = async () => [2, 4];

/** Joins the second line to the first. */
const unwrapped = (_: string, text: string) => ({ text: text.replace('\n', ' '), lines: [2] });

describe('the files that the compile of a project differs from', () => {
  it.each([
    ['the same text', 'one\n\n', 'one'],
    ['no file there', undefined, 'one'],
    ['another label of a footnote', 'one[^a]\n\n[^a]: note', 'one[^1]\n\n[^1]: note'],
    ['another address of a link', '[one](x.md)', '[one](x.md#y)'],
  ])('have no file with %s', async (_, now, after) => {
    expect(await differs(now, after)).toBeUndefined();
  });

  it.each([
    ['a line that differs', 'one\n\n\ntwo', 'one\n\ntwo', 3],
    ['a line that the compile lacks', 'one\ntwo', 'one', 2],
    ['a line that the file lacks', 'one', 'one\ntwo', 1],
  ])('give the first line, for %s', async (_, now, after, line) => {
    expect(await differs(now, after)).toEqual({ line, isOwn: false });
  });

  it('count the lines of the file that join the line before them', async () => {
    expect(await differs('one two\nthree', 'one two\nfour', { joinedLines: joined })).toEqual({
      line: 3,
      isOwn: false,
    });
  });

  it('have no file where each side wraps at another word, and count the wraps before a difference', async () => {
    expect(await differs('one\ntwo red', 'one two\nred', { unwrapped })).toBeUndefined();
    expect(await differs('one\ntwo\nred', 'one\ntwo\nblue', { unwrapped })).toEqual({
      line: 3,
      isOwn: false,
    });
  });

  it("take a word that the project changed for the project's own, and a number beside it", async () => {
    const more = { before: one('uno two') };
    expect(await differs('1. one two', '2. uno two', more)).toEqual({ line: 1, isOwn: true });
    expect(await differs('1. one dos', '2. uno two', more)).toEqual({ line: 1, isOwn: false });
  });

  it('take a file that the last commit lacks, one that moved, and one that a tool changed, for own', async () => {
    const committed = new Map<string, string>();
    expect(await differs('one', 'two', { committed, before: committed })).toEqual({
      line: 1,
      isOwn: false,
    });
    expect(await differs('one', 'two', { moved: new Set(['a.md']) })).toEqual({
      line: 1,
      isOwn: true,
    });
    expect(await differs('one', 'two', { hasTools: true })).toEqual({ line: 1, isOwn: true });
  });

  it.each([
    ['one\na_b\n*c', 'one\na\\_b\n\\*c', 2],
    ['a\\_b', 'a_b', 1],
    ['a_b', 'a\\_c', undefined],
  ])('count the lines that differ by an escape alone, for %j', async (now, after, count) => {
    const found = await differingFiles({ ...ONLY, after: one(after), read: async () => now });
    expect(found.map(({ escapes }) => escapes)).toEqual([count]);
  });
});
