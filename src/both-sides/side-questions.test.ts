import { describe, expect, it } from 'vite-plus/test';
import {
  answerTo,
  behindLine,
  EVERY_PLACE,
  openSideLine,
  replacedLine,
  withoutOpenSides,
  writtenLine,
} from './side-questions.ts';
import type { SideQuestion } from './side-questions.ts';

const QUESTION: SideQuestion = {
  id: 'one',
  file: 'a.md',
  item: { id: 'A', title: 'First' },
  cause: 'both',
  project: 'Ours.',
  inFile: 'Theirs.',
  sides: ['project', 'file'],
};

describe('answerTo', () => {
  it.each([
    ['its own answer first', { one: 'file', [EVERY_PLACE]: 'project' } as const, 'file'],
    ['the answer to every place', { [EVERY_PLACE]: 'project' } as const, 'project'],
    ['none that does not fit it', { [EVERY_PLACE]: 'both' } as const, undefined],
    ['none where nobody gave one', {}, undefined],
  ])('gives a place %s', (_, given, side) => {
    expect(answerTo(QUESTION, new Map(Object.entries(given)))).toBe(side);
  });
});

describe('the words of a result', () => {
  it('name the page, both texts and what to do', () => {
    expect(openSideLine(QUESTION, 'give a side')).toBe(
      'a.md: "First" [A]: the project and the file differ, and neither has the text as it was when the file last came in or went out, so nothing says which of them changed last. The project has: "Ours.". The file has: "Theirs.". So the project keeps its text there. To choose, give a side.',
    );
  });

  it('name a text that is not there, and that no record tells', () => {
    const line = openSideLine({ ...QUESTION, cause: 'unknown', project: '' }, 'give a side');
    expect(line).toContain('nothing says which of them changed');
    expect(line).toContain('The project has no text there.');
  });

  it('name a file that lacks a change of the project', () => {
    expect(behindLine('a.md')).toContain('a.md: the project has changes');
  });
});

it('names an item with its file, and says that a snapshot keeps its text', () => {
  for (const line of [writtenLine(QUESTION), replacedLine(QUESTION)]) {
    expect(line).toMatch(
      /^a\.md: "First" \[A\] takes .* A snapshot keeps the text that the item had\.$/,
    );
  }
});

describe('withoutOpenSides', () => {
  it('leaves out only a file with a place that nobody chose a side for', () => {
    const files = ['a.md', 'b.md', 'c.md'];
    const updated = files.map((file) => ({ file, isWhole: file !== 'c.md' }));
    const chosen: SideQuestion = { ...QUESTION, file: 'b.md', taken: 'file' };
    expect(withoutOpenSides([QUESTION, chosen], updated)).toEqual(
      files.map((file) => ({ file, isWhole: file === 'b.md' })),
    );
  });
});
