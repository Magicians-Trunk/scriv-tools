/** The parts of a page: its lines, where a compile ends each paragraph at its line, and what each means. */
import { expect, it } from 'vite-plus/test';
import { comparedSides } from './compared-sides.ts';
import { pageOf } from './taken-sides.ts';
import { sharedParts, textRecord } from './text-parts.ts';

/** The page that both versions of a file come to, with the project's text at each question. */
function settled(project: string, file: string, was?: string) {
  const record = was === undefined ? undefined : textRecord('a.md', was);
  const { versions, was: before } = sharedParts('a.md', { project, file }, record, false);
  const steps = comparedSides(versions.project, versions.file, before);
  return {
    asks: steps.filter(({ takes }) => takes === 'asks').length,
    page: pageOf(versions, steps, () => 'both', '', true),
  };
}

it.each<[string, string, string, string, string]>([
  ['each line on its own', 'A\nX\nC\n', 'A\nB\nY\n', 'A\nB\nC\n', 'A\nX\nY\n'],
  ['lines beside paragraphs', 'A\nX\nC\n', 'A\n\nB\n\nY\n', 'A\n\nB\n\nC\n', 'A\nX\nY\n'],
  ['a paragraph that nobody but the file changed', 'A\nB\n', 'A\n\nB\n', 'A\nB\n', 'A\n\nB\n'],
  [
    'a wrapped paragraph that a version has on one line',
    'Some words go on.\n\nX\n',
    'Some words go on.\n\nB\n',
    'Some words\ngo on.\n\nB\n',
    'Some words go on.\n\nX\n',
  ],
])('settles %s', (_, project, file, was, page) => {
  expect(settled(project, file, was)).toEqual({ asks: 0, page });
});

it('puts a line end between two texts of one place, where the compile parts no paragraphs', () => {
  expect(settled('Ours.\n', 'Theirs.\n')).toEqual({ asks: 1, page: 'Ours.\nTheirs.\n' });
});

/** The record of a text beside a definition. */
const defined = (text: string) => textRecord('a.md', `${text}\n\n[x]: https://example.com\n`);

it.each([
  ['a link by a definition with no title', 'Go [there][x].', 'Go [there](https://example.com).'],
  ['a picture by a definition', '![Alt][x]', '![Alt](https://example.com)'],
])('has one hash for %s and for one with its address', (_, byName, own) => {
  expect(defined(byName)).toBe(defined(own));
  expect(defined(byName)).not.toBe(defined(own.replace('com', 'org')));
});

it('counts the title that a definition gives a link', () => {
  const titled = '[x]: https://example.com "Title"\n';
  const own = '[there](https://example.com "Title")';
  expect(textRecord('a.md', `Go [there][x].\n\n${titled}`)).toBe(
    textRecord('a.md', `Go ${own}.\n\n${titled}`),
  );
});

it.each([
  ['a no-break space', 'Two\u00a0words.', 'Two words.'],
  ['curly quotes', '“Two”', '"Two"'],
  ['the note of each reference', 'A[^1] b[^2].', 'A[^2] b[^1].'],
])('tells an edit of %s from none', (_, one, other) => {
  const notes = '\n\n[^1]: x\n\n[^2]: y\n';
  const record = (text: string) => textRecord('a.md', text + notes);
  expect(record(one)).not.toBe(record(other));
});

it('takes curly quotes of a file for no change where the compile writes plain ones', () => {
  const [project, file] = ['"Two" three.\n', '“Two” three.\n'];
  const { versions, was } = sharedParts('a.md', { project, file }, textRecord('a.md', file), true);
  const steps = comparedSides(versions.project, versions.file, was);
  expect(steps.map(({ takes }) => takes)).toEqual(['file']);
  expect(was!.parts).toEqual(versions.project.parts.map(({ hash }) => hash));
});
