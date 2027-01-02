/** An edited file that a project takes in twice, for tests that the second time changes nothing. */
import { expect } from 'vite-plus/test';
import { again } from './ingest-again.ts';
import { compiled } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { itemTexts } from './known-edits.ts';

const FILE = 'a.md';

/** The file that a project compiles to. */
export const fileOf = async (project: Blank) => (await compiled(project))[FILE]!;

/**
 * Takes an edited file in, and then the same file again, which changes nothing and says the same.
 *
 * @returns What the first ingest says, what the items hold, and the compile after it.
 */
export async function takenTwice(project: Blank, edit: string) {
  const first = await again(project, { [FILE]: edit });
  const texts = await itemTexts(project);
  const second = await again(project, { [FILE]: edit });
  const said = ({ leftOut, standing, writtenOtherwise }: typeof first) => ({
    leftOut,
    standing,
    writtenOtherwise,
  });
  expect({ changed: second.changedItems, made: second.newItems }).toEqual({ changed: 0, made: 0 });
  expect(await itemTexts(project)).toEqual(texts);
  expect(second.files).toEqual(first.files);
  expect(said(second)).toEqual(said(first));
  return { ...said(first), texts, file: first.files[FILE]! };
}
