import { describe, expect, it } from 'vite-plus/test';
import { fileRulesOf, onlyFilePattern } from './classify-file-rules.ts';

/** Names that a pattern reads as more than themselves, and the names that it would match instead. */
const FILES = [
  'guide.md',
  'a.md',
  'a [b].md',
  'a b.md',
  '[ab].md',
  '*.md',
  '**/*.md',
  'a?.md',
  'ab.md',
  '{a,b}.md',
  '!a.md',
  '@(a).md',
  '+(a).md',
  'a(b).md',
  'a"b".md',
  "a'b.md",
  'a|b.md',
  String.raw`a\b.md`,
  '.hidden/a.md',
  'sub/a.md',
  'été/日本.md',
];

/** The files that a path rule with this pattern matches. */
const matched = (pattern: string) =>
  FILES.filter(
    (file) =>
      fileRulesOf(
        { one: { match: 'path', pattern, sectionType: 'T' } },
        { file, shape: [], front: { fields: new Map(), end: 0, problems: [] } },
      ).length > 0,
  );

describe('the pattern of one file alone', () => {
  it.each(FILES)('matches %s and no other file', (file) => {
    expect(matched(onlyFilePattern(file))).toEqual([file]);
  });

  it('leaves a name that a pattern reads as it is', () => {
    expect(onlyFilePattern('reference/api-v2_old.md')).toBe('reference/api-v2_old.md');
  });
});
