import { outsideRepo } from '@magicians/test-utils/test-disk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { codeSpan } from '../../test/rtf-builder.ts';
import {
  ASIDE,
  LIST,
  list,
  names,
  OURS_NEW,
  page,
  PLAIN_PAGE,
  PROJECT,
  sides,
  styleCount,
  TERM,
  THEIRS_NEW,
  WITH_ASIDE,
  withoutFonts,
} from '../../test/styles-repo.ts';
import { latin1Text, textBytes } from '../project/files.ts';
import { ARIAL_SETTINGS, STORED_FONT } from '../../test/stored-font.ts';
import { mergeStylesFile } from './styles-driver.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

/** The repository of `sides`, with the tests in it as git runs a merge driver. */
async function inMerge(...versions: Parameters<typeof sides>) {
  const made = await sides(...versions);
  vi.spyOn(process, 'cwd').mockReturnValue(made.repo);
  return made;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

/** A side with these styles, all with no font, in a project that stores one. */
const storing = async (...styles: Parameters<typeof list>) => ({
  ...withoutFonts(await list(...styles)),
  ...PLAIN_PAGE,
  [`${PROJECT}/Settings/projectpreferences.xml`]: ARIAL_SETTINGS,
});

describe('mergeStylesFile', () => {
  it('keeps the styles of both sides, with no read of git where neither removed one', async () => {
    const merged = await mergeStylesFile(
      LIST,
      {
        base: textBytes((await list(ASIDE))[LIST]!),
        ours: textBytes((await list(ASIDE, OURS_NEW))[LIST]!),
        theirs: textBytes((await list(ASIDE, THEIRS_NEW))[LIST]!),
      },
      {},
    );
    expect(merged.conflicts).toEqual([]);
    expect(names(latin1Text(merged.bytes)).toSorted()).toEqual(['Aside', 'Ours', 'Theirs']);
  });

  it('gives the side that changed the file, where only one side did', async () => {
    const [base, ours] = [textBytes('base'), textBytes('ours')];
    expect(await mergeStylesFile(LIST, { base, ours, theirs: base }, {})).toEqual({
      bytes: ours,
      conflicts: [],
    });
  });

  it('merges a list that both sides added', async () => {
    const merged = await mergeStylesFile(
      LIST,
      {
        base: new Uint8Array(),
        ours: textBytes((await list(OURS_NEW))[LIST]!),
        theirs: textBytes((await list(THEIRS_NEW))[LIST]!),
      },
      {},
    );
    expect(names(latin1Text(merged.bytes)).toSorted()).toEqual(['Ours', 'Theirs']);
  });

  it('keeps a style that a side removed where a merged page uses it, and drops one that none does', async () => {
    const base = { ...(await list(ASIDE, TERM)), ...PLAIN_PAGE };
    const removing = { ...(await list(OURS_NEW)), ...PLAIN_PAGE };
    const using = { ...(await list(ASIDE, TERM, THEIRS_NEW)), ...WITH_ASIDE };
    for (const [ours, theirs] of [
      [removing, using],
      [using, removing],
    ] as const) {
      const { handed, env } = await inMerge(base, ours, theirs);
      const merged = await mergeStylesFile(LIST, handed, env);
      expect(merged.conflicts).toEqual([]);
      expect(names(latin1Text(merged.bytes)).toSorted()).toEqual(['Aside', 'Ours', 'Theirs']);
    }
  });

  it("keeps a style that only theirs' version of a page in conflict uses", async () => {
    const base = { ...(await list(ASIDE)), ...page('the old word') };
    const ours = { ...(await list(OURS_NEW)), ...page('the new word') };
    const theirs = {
      ...(await list(ASIDE, THEIRS_NEW)),
      ...page(`the ${codeSpan(0, 'other')} word`, ASIDE),
    };
    const { handed, env } = await inMerge(base, ours, theirs);
    const merged = await mergeStylesFile(LIST, handed, env);
    expect(names(latin1Text(merged.bytes))).toContain('Aside');
  });

  it('keeps ours, and says why, where a side removed a style and git names no commit', async () => {
    const { handed } = await inMerge(
      { ...(await list(ASIDE)), ...PLAIN_PAGE },
      { ...(await list(OURS_NEW)), ...PLAIN_PAGE },
      { ...(await list(ASIDE, THEIRS_NEW)), ...WITH_ASIDE },
    );
    expect(await mergeStylesFile(LIST, handed, {})).toEqual({
      bytes: handed.ours,
      conflicts: [
        expect.objectContaining({
          kind: 'refused',
          item: LIST,
          reason: expect.stringContaining('git names no commit'),
        }),
      ],
    });
  });

  it("gives a style with no font our project's own, or none where git names no commit", async () => {
    const { handed, env } = await inMerge(
      await storing(ASIDE),
      await storing(ASIDE, OURS_NEW),
      await storing(ASIDE, THEIRS_NEW),
    );
    const named = latin1Text((await mergeStylesFile(LIST, handed, env)).bytes);
    expect(names(named)).toEqual(expect.arrayContaining(['Aside', 'Ours', 'Theirs']));
    expect(named.split(STORED_FONT)).toHaveLength(styleCount(named) + 1);
    const unnamed = latin1Text((await mergeStylesFile(LIST, handed, {})).bytes);
    expect(names(unnamed)).toEqual(names(named));
    expect(unnamed.split('\\uc0\nAttributes}')).toHaveLength(styleCount(named) + 1);
  });

  it('is a conflict where the styles of the two sides share a name', async () => {
    const [ours, theirs] = [OURS_NEW, { ...THEIRS_NEW, name: OURS_NEW.name }];
    const merged = await mergeStylesFile(
      LIST,
      {
        base: textBytes((await list(ASIDE))[LIST]!),
        ours: textBytes((await list(ASIDE, ours))[LIST]!),
        theirs: textBytes((await list(ASIDE, theirs))[LIST]!),
      },
      {},
    );
    expect(merged.conflicts).toEqual([
      { kind: 'style name', name: 'Ours', ids: [ours.id, theirs.id] },
    ]);
    expect(names(latin1Text(merged.bytes))).toEqual(['Aside', 'Ours', 'Ours']);
  });

  it('drops a removed style in a project with no pages', async () => {
    const { handed, env } = await inMerge(
      await list(ASIDE),
      await list(OURS_NEW),
      await list(ASIDE, THEIRS_NEW),
    );
    const merged = await mergeStylesFile(LIST, handed, env);
    expect(names(latin1Text(merged.bytes)).toSorted()).toEqual(['Ours', 'Theirs']);
  });
});

it('says why outside a repository', async () => {
  const made = await inMerge(
    { ...(await list(ASIDE)), ...PLAIN_PAGE },
    { ...(await list(OURS_NEW)), ...PLAIN_PAGE },
    { ...(await list(ASIDE, THEIRS_NEW)), ...WITH_ASIDE },
  );
  vi.spyOn(process, 'cwd').mockReturnValue(outsideRepo(made.repo));
  const { conflicts } = await mergeStylesFile(LIST, made.handed, made.env);
  expect(conflicts).toEqual([
    expect.objectContaining({ reason: 'the merge driver is not running in a git repository.' }),
  ]);
});
