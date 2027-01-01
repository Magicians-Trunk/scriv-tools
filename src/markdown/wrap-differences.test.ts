import { expect, it } from 'vite-plus/test';
import { blank, modelOf } from '../../test/ingested-folder.ts';
import { wrapDifferences } from './wrap-differences.ts';

const differences = async (text: string, compiled: string) =>
  await wrapDifferences(await modelOf(await blank({}), 'GitHub'), [
    { file: 'a.md', text, compiled },
  ]);

it('says how many lines of a file wrap, where it has the text of the compile', async () => {
  expect(await differences('One\ntwo\nthree.\n', 'One two three.\n')).toEqual(
    new Map([
      ['a.md', 'The compile joins 2 wrapped lines to the line before, the first on line 2.'],
    ]),
  );
});

it('says that the compile wraps, where the file has no wrap', async () => {
  expect(await differences('One two.\n', 'One\ntwo.\n')).toEqual(
    new Map([['a.md', 'The lines of the compile wrap at other places.']]),
  );
});

it('gives no file that differs in its words, or in its paragraphs', async () => {
  expect(await differences('One\ntwo.\n', 'One three.\n')).toEqual(new Map());
  expect(await differences('One\n\ntwo.\n', 'One two.\n')).toEqual(new Map());
});

it('reads no format where no file differs', async () => {
  expect(await wrapDifferences(await modelOf(await blank({}), 'GitHub'), [])).toEqual(new Map());
});
