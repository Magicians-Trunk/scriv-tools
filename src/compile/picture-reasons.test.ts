/** The reasons that a new picture of a compiled file gives. */
import { describe, expect, it } from 'vite-plus/test';
import { pictureReasons } from './picture-reasons.ts';

/** The picture that each reason names. */
const named = (compiled: string, markdown: string) =>
  pictureReasons(compiled, markdown).map(({ why }) => /the picture "([^"]*)"/.exec(why)?.[1]);

describe('pictureReasons', () => {
  it('names each new picture once', () => {
    const picture = '![x](/pictures/shot.png)';
    expect(named('one', `one ${picture}\n\n> ${picture}`)).toEqual(['/pictures/shot.png']);
  });

  it('names no picture that the compile wrote, and none on the web', () => {
    const compiled = 'one ![shot.png](shot.png)';
    expect(named(compiled, `${compiled}\n\n![x](https://site.example/a.png)`)).toEqual([]);
  });
});
