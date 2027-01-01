import { describe, expect, it } from 'vite-plus/test';
import { comparedSides } from './compared-sides.ts';

/** The parts of a page, from a letter for each. */
const page = (letters: string) => ({
  parts: Array.from(letters, (hash, at) => ({
    hash,
    recorded: hash,
    start: at,
    end: at + 1,
    isHeading: false,
  })),
});

/** The page that the steps give, with the parts of each question in brackets. */
function read(ours: string, theirs: string, was: string | undefined): string {
  const base = was === undefined ? undefined : { parts: Array.from(was) };
  return comparedSides(page(ours), page(theirs), base)
    .map(({ takes, project, file }) => {
      const texts = [ours.slice(project.start, project.end), theirs.slice(file.start, file.end)];
      return takes === 'asks' ? `(${texts.join('|')})` : texts[takes === 'project' ? 0 : 1];
    })
    .join('');
}

describe('comparedSides', () => {
  it.each<[string, string, string, string | undefined, string]>([
    ['no change', 'abc', 'abc', 'abc', 'abc'],
    ['a change of the file', 'abc', 'aXc', 'abc', 'aXc'],
    ['a change of the project', 'aXc', 'abc', 'abc', 'aXc'],
    ['changes at two places', 'Xbc', 'abY', 'abc', 'XbY'],
    ['changes beside each other', 'aXcd', 'abYd', 'abcd', 'aXYd'],
    ['changes of one place', 'aXc', 'aYc', 'abc', 'a(X|Y)c'],
    ['the same change on both sides', 'aXc', 'aXc', 'abc', 'aXc'],
    ['a part that each side adds at one place', 'aXb', 'aYb', 'ab', 'a(X|Y)b'],
    ['a part that the project takes out and the file changes', 'ac', 'aYc', 'abc', 'a(|Y)c'],
    ['a part that the file takes out and the project changes', 'aXc', 'ac', 'abc', 'a(X|)c'],
    ['a part that the project takes out', 'ac', 'abc', 'abc', 'ac'],
    ['a part that the file takes out', 'abc', 'ac', 'abc', 'ac'],
    ['a part that the project adds beside a change of the file', 'abXc', 'aYc', 'abc', 'aYXc'],
    ['no record', 'abc', 'aYc', undefined, 'a(b|Y)c'],
    ['text of a layout around a change of the file', '<a>', '<Y>', 'a', '<Y>'],
    ['text of a layout around a change of the project', '<X>', '<a>', 'a', '<X>'],
    ['text of a layout around changes of both', '<Xb>', '<aY>', 'ab', '<XY>'],
    ['text of a layout around a part that the project takes out', '<>', '<a>', 'a', '<>'],
    ['text of a layout around a part that both take out', '<>', '<>', 'a', '<>'],
    ['a part that the project takes out and the file moves', 'bc', 'bac', 'abc', 'b(|a)c'],
    ['a part that the file takes out and the project moves', 'bac', 'bc', 'abc', 'b(a|)c'],
    ['one part that both replace alike, and one beside it', 'aXZ', 'aYZ', 'abc', 'a(X|Y)Z'],
    [
      'a part that the project moves and the file takes out, beside a new one',
      'dapcbe',
      'abcf',
      'abcde',
      '(d|)apc(be|f)',
    ],
    ['a part that both move to two places', 'bacd', 'bcda', 'abcd', 'b(a|)cd(|a)'],
    ['a part that the file alone moves', 'abc', 'bac', 'abc', 'bac'],
    ['a page with no text before', 'X', 'X', '', 'X'],
  ])('says who changed: %s', (_, ours, theirs, was, gives) => {
    expect(read(ours, theirs, was)).toBe(gives);
  });
});
