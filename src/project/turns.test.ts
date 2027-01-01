import { describe, expect, it } from 'vite-plus/test';
import { inTurn } from './turns.ts';

describe('the turns of one project', () => {
  it('start at once where no work is under way, and one after another where it is', async () => {
    const steps: string[] = [];
    const gate = Promise.withResolvers<void>();
    const first = inTurn('/p.scriv', async () => {
      steps.push('first starts');
      await gate.promise;
      steps.push('first ends');
      return 1;
    });
    const second = inTurn('/p.scriv', async () => {
      steps.push('second');
      return 2;
    });
    const elsewhere = inTurn('/q.scriv', async () => steps.push('elsewhere'));
    expect(steps).toEqual(['first starts', 'elsewhere']);
    gate.resolve();
    expect(await Promise.all([first, second, elsewhere])).toEqual([1, 2, 2]);
    expect(steps).toEqual(['first starts', 'elsewhere', 'first ends', 'second']);
  });

  it('go on after work that failed, which fails for its own caller alone', async () => {
    const stopped = new Error('stopped');
    const first = inTurn('/p.scriv', () => Promise.reject(stopped));
    const second = inTurn('/p.scriv', async () => 'done');
    await expect(first).rejects.toBe(stopped);
    expect(await second).toBe('done');
  });
});
