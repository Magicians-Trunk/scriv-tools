/**
 * Repositories whose two branches change a project's list of styles and its page A, for the tests of the
 * merge of that list.
 */
import { add, branch, checkout, resolveRef } from 'isomorphic-git';
import type { ProgramRun } from '@magicians/git-repository/program';
import { commitFiles, fs, memoryRepo } from '@magicians/test-utils/test-disk';
import { latin1Text, textBytes } from '../src/project/files.ts';
import { stylesFilePath } from '../src/project/project-styles.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureStyle } from './fixture.ts';
import { codeSpan, PARA, rtfDocument } from './rtf-builder.ts';

/** Stages a file of a repository in memory, as `git add` stages one of a repository on the disk. */
export async function stagedInMemory(cwd: string, file: string): Promise<ProgramRun> {
  await add({ fs, dir: cwd, filepath: file });
  return { ok: true, out: '', err: '' };
}

export const PROJECT = 'Docs.scriv';
export const LIST = `${PROJECT}/Files/styles.xml`;
export const PAGE = `${PROJECT}/Files/Data/A`;

export const ASIDE: FixtureStyle = { name: 'Aside', id: 'S-ASIDE', type: 'Char' };
export const TERM: FixtureStyle = { name: 'Term', id: 'S-TERM', type: 'Char' };
export const OURS_NEW: FixtureStyle = { name: 'Ours', id: 'S-OURS', type: 'Char' };
export const THEIRS_NEW: FixtureStyle = { name: 'Theirs', id: 'S-THEIRS', type: 'Char' };

export type Files = Record<string, string | undefined>;

/** A project's styles file, with `styles` after the fixture's own. */
export async function list(...styles: FixtureStyle[]): Promise<Files> {
  const { dir, files } = fixtureFiles({ items: [], styles });
  return { [LIST]: latin1Text(await files.promises.readFile(stylesFilePath(dir))) };
}

/** A list as an older save wrote it, with no font in the sample of a style. */
export const withoutFonts = (files: Files): Files => ({
  [LIST]: files[LIST]!.replaceAll(
    /\{\\rtf1(?:(?!\]\]>).)*?\\fs24 Attributes\}/gs,
    '{\\rtf1\\ansi\\ansicpg1252\\uc0\nAttributes}',
  ),
});

/** Page A's text, with the styles that it uses. */
export const page = (text: string, ...styles: FixtureStyle[]): Files => ({
  [`${PAGE}/content.rtf`]: rtfDocument(text),
  ...(styles.length > 0 && { [`${PAGE}/content.styles`]: styles.map(({ id }) => id).join(',') }),
});

/** The text of `files`, without those that a side does not have. */
export const present = (files: Files) =>
  Object.fromEntries(
    Object.entries(files).filter((entry): entry is [string, string] => !!entry[1]),
  );

export const PLAIN_PAGE = page(`one${PARA}two`);
export const WITH_ASIDE = page(`one${PARA}${codeSpan(0, 'two')}`, ASIDE);

/** How many styles a styles file lists. */
export const styleCount = (text: string) => text.split('<Style ').length - 1;

/** The styles beyond the fixture's own that a styles file names, in order. */
export const names = (text: string) =>
  [...text.matchAll(/Name="(Aside|Term|Ours|Theirs)"/g)].map((found) => found[1]!);

/**
 * A repository whose main commits `base`, then `ours`, with a branch `theirs` from `base`, checked out
 * on main.
 */
export async function sides(base: Files, ours: Files, theirs: Files) {
  const repo = await memoryRepo(present(base));
  const baseCommit = await resolveRef({ fs, dir: repo, ref: 'main' });
  await branch({ fs, dir: repo, ref: 'theirs', checkout: true });
  const theirCommit = await commitFiles(repo, present(theirs));
  await checkout({ fs, dir: repo, ref: 'main', force: true });
  const ourCommit = await commitFiles(repo, present(ours));
  const bytes = (files: Files) => textBytes(files[LIST] ?? '');
  return {
    repo,
    baseCommit,
    commits: { ours: ourCommit, theirs: theirCommit },
    env: { [`GITHEAD_${theirCommit}`]: 'theirs' },
    handed: { base: bytes(base), ours: bytes(ours), theirs: bytes(theirs) },
  };
}
