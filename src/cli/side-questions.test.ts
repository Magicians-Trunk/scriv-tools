import { afterEach, describe, expect, it } from 'vite-plus/test';
import { atTerminal, terminalBack } from '../../test/typed-terminal.ts';
import { EVERY_PLACE } from '../both-sides/side-questions.ts';
import type { SideQuestion } from '../both-sides/side-questions.ts';
import { checkSides, givenSides, howToChoose, picksSide, sideInput } from './side-questions.ts';

const QUESTION: SideQuestion = {
  id: 'one',
  file: 'a.md',
  item: { id: 'A', title: 'First' },
  cause: 'both',
  project: 'Ours.',
  inFile: 'Theirs.',
  sides: ['project', 'file'],
};

describe('--side', () => {
  it('takes more than one place in a value, and more than one value', () => {
    const given = sideInput.side.parse([
      { value: 'one=file, two=both', at: 0 },
      { value: 'one=file', at: 2 },
    ]);
    expect(givenSides(given)).toEqual(
      new Map([
        ['one', 'file'],
        ['two', 'both'],
      ]),
    );
  });

  it.each(['one', '=file', 'one=mine', 'one=file=both'])(
    'refuses %s, which names no side',
    (part) => {
      expect(() => givenSides([part])).toThrow(`"${part}" names no side of a place.`);
    },
  );

  it('refuses two sides for one place', () => {
    expect(() => givenSides(['one=file,one=project'])).toThrow('two sides, file and project');
  });

  it('refuses a place that is not there, and a side that does not fit its place', () => {
    expect(() => checkSides(new Map([['two', 'file']]), [QUESTION])).toThrow('has the ID two');
    expect(() => checkSides(new Map([['one', 'both']]), [QUESTION])).toThrow(
      'The place one takes project or file, not both.',
    );
    const fits = new Map([
      ['one', 'file'],
      [EVERY_PLACE, 'both'],
    ] as const);
    expect(() => checkSides(fits, [QUESTION])).not.toThrow();
  });

  it('tells how to choose, with no question where the command gives JSON', () => {
    const options = '--side one=project or --side one=file';
    expect(howToChoose({ json: true })(QUESTION)).toBe(`give ${options}`);
    expect(howToChoose({})(QUESTION)).toMatch(new RegExp(`, or give ${options}$`));
  });
});

describe('the question of a place', () => {
  afterEach(terminalBack);

  it.each([
    ['1', 'project'],
    ['2', 'file'],
    ['3', undefined],
  ])('takes the answer %s for the side %s', async (answer, side) => {
    atTerminal(true);
    const asked: string[] = [];
    const answers = {
      async next(question: string) {
        asked.push(question);
        return answer;
      },
      close() {},
    };
    expect(await picksSide(QUESTION, { 'no-input': false }, answers)).toBe(side);
    expect(asked.join('')).toContain('"Theirs."');
  });
});
