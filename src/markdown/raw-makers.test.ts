import { expect, it } from 'vite-plus/test';
import { madeByIngest } from './raw-makers.ts';

it.each([
  ['the record proves it, whatever its dates are', '2', new Set(['A']), true],
  ['it has one date for both, with no record of it', '1', new Set<string>(), true],
  ['no record has it, and it changed since', '2', new Set(['B']), false],
])('takes an item for one that an ingest made where %s', (_, modified, made, isMade) => {
  expect(madeByIngest({ id: 'A', created: '1', modified }, made)).toBe(isMade);
});
