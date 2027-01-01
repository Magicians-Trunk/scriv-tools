import { describe, expect, it, vi } from 'vite-plus/test';
import { MatchBudget } from './match-budget.ts';
import { LONGEST_NAME_PATTERN, nameMatcher, NamePatternError } from './name-pattern.ts';

/** A pattern with very many ways to match a name of one letter alone. */
const SLOW = `**/${'*a'.repeat(12)}x`;

describe('nameMatcher', () => {
  it.each([
    ['*.md', 'one.md', true],
    ['*.md', 'docs/one.md', false],
    ['docs/**/*.{md,txt}', 'docs/api/two.txt', true],
    ['*.md', '.hidden.md', false],
    ['[[a]b*]', 'ab1]', true],
    ['\\[x\\].md', '[x].md', true],
    ['!*.md', 'one.txt', true],
    ['{<=ab*..[<}>**', 'one', false],
  ])('matches %s to %s: %s', (pattern, file, matches) => {
    expect(nameMatcher([pattern])(file)).toBe(matches);
  });

  it.each([
    ['docs/a b.md', 'docs/a b.md', true],
    ['docs/a b.md', 'in/docs/a b.md', false],
    ['.é/\\[x\\]\\*.md', '.é/[x]*.md', true],
    ['.é/\\[x\\]\\*.md', '.é/xa.md', false],
    ['./one.md', 'one.md', true],
    ['\\d.md', '1.md', true],
    ['a?.md', 'ab.md', true],
  ])('reads %s as an exact path only where it is one, for %s: %s', (pattern, file, matches) => {
    expect(nameMatcher([pattern], { dot: true })(file)).toBe(matches);
  });

  it('matches many exact paths to many files with no search', () => {
    const search = vi.spyOn(MatchBudget.prototype, 'search');
    const files = Array.from({ length: 50 }, (_, at) => `docs/f${at}.md`);
    const isIgnored = nameMatcher(files);
    expect(files.every(isIgnored)).toBe(true);
    expect(search).not.toHaveBeenCalled();
    search.mockRestore();
  });

  it('takes a file that one of its patterns matches, and a hidden one with dot', () => {
    const isIgnored = nameMatcher(['a/*', '*.txt'], { dot: true });
    expect(['a/.b', '.c.txt', 'c.md'].map(isIgnored)).toEqual([true, true, false]);
    expect(nameMatcher([])('a')).toBe(false);
  });

  it('stops on a match that would never end, and names the pattern and the file', () => {
    const matches = nameMatcher([SLOW]);
    expect(matches('docs/one.md')).toBe(false);
    const name = 'a'.repeat(60);
    expect(() => matches(name)).toThrow(NamePatternError);
    expect(() => matches(name)).toThrow(
      `The name pattern "${SLOW}" takes too many steps to match ${name}.`,
    );
  });

  it('stops on a pattern that is too long, and shows the start of it', () => {
    expect(() => nameMatcher(['('.repeat(20_000)])).toThrow(
      `The name pattern "${'('.repeat(80)}..." is longer than 4096 characters. Write a shorter one.`,
    );
    expect(nameMatcher(['('.repeat(LONGEST_NAME_PATTERN)])('a')).toBe(false);
  });
});
