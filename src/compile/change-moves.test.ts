import { describe, expect, it } from 'vite-plus/test';
import { mayShareMove, movingPhrases, sureMoves } from './change-moves.ts';

describe('the changes that share a move', () => {
  it('are sure where a run of words that one takes out stands whole in the other', () => {
    const changes = [
      { before: 'It goes from here to there.', after: 'Something else is here.' },
      { before: 'All else stays as it was.', after: 'All else stays as it is.' },
      { after: 'Now it stands here. It goes from here to there.' },
    ];
    expect(sureMoves(changes)).toEqual([[0, 2]]);
    expect(sureMoves(changes.toReversed())).toEqual([[0, 2]]);
  });

  it('are sure where the words that came are a part of those that went, or hold them', () => {
    expect(sureMoves([{ before: 'one two three four five' }, { after: 'two three four' }])).toEqual(
      [[0, 1]],
    );
    expect(sureMoves([{ before: 'two three four' }, { after: 'one two three four five' }])).toEqual(
      [[0, 1]],
    );
  });

  it('are none for a common word, a short phrase, or a move inside one change', () => {
    expect(sureMoves([{ before: 'the end' }, { after: 'It is the end of all this' }])).toEqual([]);
    expect(sureMoves([{ before: 'same' }, { after: 'same' }])).toEqual([]);
    expect(
      sureMoves([{ before: 'one two three. four', after: 'four. one two three' }, {}]),
    ).toEqual([]);
  });

  it('may be where two texts share a run of words, each with words of its own', () => {
    const [one, other] = [
      { before: 'the sea waves break here' },
      { after: 'loud sea waves break anew' },
    ];
    expect(mayShareMove(movingPhrases(one), movingPhrases(other))).toBe(true);
    expect(sureMoves([one, other])).toEqual([]);
  });
});
