import { branch, checkout, commit, readBlob, resolveRef } from 'isomorphic-git';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { codeSpan, PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { join } from 'node:path';
import { TEST_AUTHOR } from '@magicians/test-utils/memory-repos';
import { commitFiles, fs, memory, memoryRepo, outsideRepo } from '@magicians/test-utils/test-disk';
import { NEW_COMMENT_COLOR, readDocumentText, writeComments } from '../document/document.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { openRepository } from '@magicians/git-repository';
import { checksumKey, checksumOf } from '../project/search-index.ts';
import { stylesFilePath } from '../project/project-styles.ts';
import { latin1Text, textBytes } from '../project/files.ts';
import type { Sides } from '../compare/page-merge.ts';
import { mergeChecksumsFile, mergeCommits, mergePageFile, namedCommit } from './page-driver.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

const PROJECT = 'Docs.scriv';
const DATA = `${PROJECT}/Files/Data`;
const RTF = `${DATA}/A/content.rtf`;
const STYLE_IDS = `${DATA}/A/content.styles`;
const SUMS = `${DATA}/docs.checksum`;

/** The project's styles file, as a fixture writes it. */
const stylesXml = await (async () => {
  const { dir, files } = fixtureFiles({ items: [] });
  return latin1Text(await files.promises.readFile(stylesFilePath(dir)));
})();

/** Page A's files, and the project's styles: the body of its RTF, and its style IDs. */
function page(text: string, styles?: string[]): Record<string, string> {
  return {
    [`${PROJECT}/Files/styles.xml`]: stylesXml,
    [RTF]: rtfDocument(text),
    ...(styles && { [STYLE_IDS]: styles.join(',') }),
  };
}

/** The base, and each side's page A, as the review of the page driver found them wrong. */
const BASE = page(`one${PARA}two`);
const OURS = page(`a ${codeSpan(0, 'one')}${PARA}two`, [STYLES.codeSpan]);
const THEIRS = page(`one${PARA}b ${codeSpan(0, 'two')}`, [STYLES.heading]);

/** Each file's checksum line, for page A's RTF in `files`. */
const sums = (files: Record<string, string>) =>
  `${checksumKey('A', 'content.rtf')}=${checksumOf(textBytes(files[RTF]!))}\n`;

/**
 * Each side's docs.checksum is page A's line, unless the side's files give their own. A repository
 * whose main commits `base`, then `ours`, with a branch `theirs` from `base` that
 * commits `theirs`, checked out on main as a merge driver finds it. Each side's docs.checksum holds
 * page A's line.
 */
async function sides(
  base: Record<string, string>,
  ours: Record<string, string>,
  theirs: Record<string, string>,
) {
  const repo = await memoryRepo({ [SUMS]: sums(base), ...base });
  const baseCommit = await resolveRef({ fs, dir: repo, ref: 'main' });
  await branch({ fs, dir: repo, ref: 'theirs', checkout: true });
  const theirCommit = await commitFiles(repo, { [SUMS]: sums(theirs), ...theirs });
  await checkout({ fs, dir: repo, ref: 'main', force: true });
  await commitFiles(repo, { [SUMS]: sums(ours), ...ours });
  vi.spyOn(process, 'cwd').mockReturnValue(repo);
  const env = { [`GITHEAD_${theirCommit}`]: 'theirs' };
  /**
   * The versions of `file` that git hands a driver: at the base, HEAD and theirs. A side that has no
   * such file, as the base of a file both sides added, is empty.
   */
  const handed = async (file: string): Promise<Sides<Uint8Array>> => {
    const at = async (ref: string) => {
      const oid = await resolveRef({ fs, dir: repo, ref });
      return readBlob({ fs, dir: repo, oid, filepath: file }).then(
        ({ blob }) => blob,
        () => new Uint8Array(),
      );
    };
    return { base: await at(baseCommit), ours: await at('main'), theirs: await at('theirs') };
  };
  return { repo, env, handed, theirCommit, baseCommit };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

/** A docs.checksum whose line of page A names the item Z instead. */
const inAnotherItem = (file: Uint8Array) =>
  textBytes(latin1Text(file).replace('a/content.rtf', 'z/content.rtf'));

describe('namedCommit', () => {
  it('is the commit that git merge names for the driver', () => {
    const oid = 'a'.repeat(40);
    expect(namedCommit({ [`GITHEAD_${oid}`]: 'side', PATH: '/bin' })).toEqual({ oid });
    const sha256 = 'b'.repeat(64);
    expect(namedCommit({ [`GITHEAD_${sha256}`]: 'side' })).toEqual({ oid: sha256 });
  });

  it('says why where git names no commit, or more than one', () => {
    expect(namedCommit({ GITHEAD_main: 'main' })).toEqual({
      why: 'git names no commit that this merge takes in. Only git merge names one: a rebase, cherry-pick or revert gives a merge driver no record of the commit it applies.',
    });
    const two = { [`GITHEAD_${'a'.repeat(40)}`]: 'one', [`GITHEAD_${'f'.repeat(40)}`]: 'other' };
    expect(namedCommit(two)).toEqual({ why: 'this merge takes in more than one commit at once.' });
  });
});

describe('mergeCommits', () => {
  it('names HEAD, the commit that git names for the driver, and their merge base', async () => {
    const { repo, theirCommit, baseCommit } = await sides(BASE, OURS, THEIRS);
    const repository = (await openRepository(repo))!;
    expect(await mergeCommits(repository, theirCommit)).toEqual({
      base: baseCommit,
      ours: await resolveRef({ fs, dir: repo, ref: 'main' }),
      theirs: theirCommit,
    });
  });

  it('says why where the commits have no merge base, or more than one', async () => {
    const { repo } = await sides(BASE, OURS, THEIRS);
    const repository = (await openRepository(repo))!;
    const [ours, theirs] = await Promise.all(
      ['main', 'theirs'].map((ref) => resolveRef({ fs, dir: repo, ref })),
    );
    const made = (parent: string[]) =>
      commit({ fs, dir: repo, message: 'm', author: TEST_AUTHOR, parent, noUpdateBranch: true });
    expect(await mergeCommits(repository, await made([]))).toBe(
      'the commits this merge joins have no merge base.',
    );
    // A criss-cross: each side merged the other's tip, so both tips are merge bases.
    const one = await made([ours!, theirs!]);
    const other = await made([theirs!, ours!]);
    await commit({ fs, dir: repo, message: 'tip', author: TEST_AUTHOR, parent: [one] });
    expect(await mergeCommits(repository, other)).toBe(
      'the commits this merge joins have more than one merge base, so git merges them on a base it makes itself.',
    );
  });
});

describe('mergePageFile', () => {
  it("gives each side's style its own place in the merged RTF and .styles, from git's objects", async () => {
    const { env, handed } = await sides(BASE, OURS, THEIRS);
    const styles = await mergePageFile(STYLE_IDS, await handed(STYLE_IDS), env);
    expect(styles).toEqual({
      bytes: textBytes(`${STYLES.codeSpan},${STYLES.heading}`),
      conflicts: [],
      isSaidElsewhere: true,
    });
    const rtf = await mergePageFile(RTF, await handed(RTF), env);
    expect(rtf.conflicts).toEqual([]);
    const text = latin1Text(rtf.bytes);
    expect(text).toContain('<$Scr_Cs::0>');
    expect(text).toContain('<$Scr_Cs::1>');
  });

  it('gives the side that changed the file, with no read of git, where only one side did', async () => {
    const ours = textBytes('ours');
    const base = textBytes('base');
    expect(await mergePageFile(RTF, { base, ours, theirs: base }, {})).toEqual({
      bytes: ours,
      conflicts: [],
    });
    expect(await mergePageFile(RTF, { base, ours: base, theirs: ours }, {})).toEqual({
      bytes: ours,
      conflicts: [],
    });
  });

  it("merges RTF in no item's folder on its own, and refuses another file there", async () => {
    const snapshot = `${PROJECT}/Snapshots/A.snapshots/2026-01-01.rtf`;
    const handed = {
      base: textBytes(rtfDocument(`one${PARA}two`)),
      ours: textBytes(rtfDocument(`one!${PARA}two`)),
      theirs: textBytes(rtfDocument(`one${PARA}two!`)),
    };
    const merged = await mergePageFile(snapshot, handed, {});
    expect(merged.conflicts).toEqual([]);
    expect(latin1Text(merged.bytes)).toContain('one!');
    expect(latin1Text(merged.bytes)).toContain('two!');
    const other = `${PROJECT}/Snapshots/A.snapshots/2026-01-01.styles`;
    expect(await mergePageFile(other, handed, {})).toEqual({
      bytes: handed.ours,
      conflicts: [
        {
          kind: 'refused',
          item: other,
          part: 'content',
          reason: 'it is no RTF, style IDs or comments of an item.',
        },
      ],
    });
  });

  it('keeps ours, and says why, where it cannot tell the commits or their files', async () => {
    const { repo, env, handed } = await sides(BASE, OURS, THEIRS);
    const given = await handed(RTF);
    const why = async (files: Sides<Uint8Array>, names: NodeJS.ProcessEnv) => {
      const merged = await mergePageFile(RTF, files, names);
      expect(merged.bytes).toEqual(files.ours);
      return merged.conflicts.map((each) => ('reason' in each ? each.reason : each.kind));
    };
    expect(await why(given, {})).toEqual([expect.stringContaining('git names no commit')]);
    const virtual = { ...given, base: textBytes(rtfDocument('made up')) };
    expect(await why(virtual, env)).toEqual([
      expect.stringMatching(
        /^git handed the driver a version of base that is not .*content\.rtf at/,
      ),
    ]);
    const apart = await commit({
      fs,
      dir: repo,
      message: 'apart',
      author: TEST_AUTHOR,
      parent: [],
      noUpdateBranch: true,
    });
    expect(await why(given, { [`GITHEAD_${apart}`]: 'apart' })).toEqual([
      'the commits this merge joins have no merge base.',
    ]);
    vi.spyOn(process, 'cwd').mockReturnValue(outsideRepo(repo));
    expect(await why(given, env)).toEqual(['the merge driver is not running in a git repository.']);
  });

  it('says which one file of the page speaks for its conflicts', async () => {
    const both = await sides(BASE, OURS, THEIRS);
    const notes = `${DATA}/A/content.comments`;
    const said = async (at: typeof both, file: string) =>
      (await mergePageFile(file, await at.handed(file), at.env)).isSaidElsewhere;
    expect(await said(both, RTF)).toBe(false);
    expect(await said(both, STYLE_IDS)).toBe(true);
    const comments = (words: string) => {
      const text = readDocumentText(rtfDocument(words));
      const comment = { id: 'C', collapsed: false, color: [...NEW_COMMENT_COLOR], text };
      return { ...BASE, [notes]: writeComments({ comments: [comment], unsupported: newUnread() }) };
    };
    const alone = await sides(comments('base'), comments('ours'), comments('theirs'));
    expect(await said(alone, notes)).toBe(false);
  });

  it("fails, as git said, where it cannot read a commit's file", async () => {
    const { repo, env, handed, baseCommit } = await sides(BASE, OURS, THEIRS);
    const given = await handed(RTF);
    const { oid } = await readBlob({ fs, dir: repo, oid: baseCommit, filepath: RTF });
    memory.write(join(repo, '.git', 'objects', oid.slice(0, 2), oid.slice(2)), 'not an object');
    await expect(mergePageFile(RTF, given, env)).rejects.toThrow(/incorrect header check/);
  });
});

describe('mergeChecksumsFile', () => {
  it("writes the merged page's checksum where both sides changed it", async () => {
    const { env, handed } = await sides(BASE, OURS, THEIRS);
    const merged = await mergeChecksumsFile(SUMS, await handed(SUMS), env);
    const { bytes } = await mergePageFile(RTF, await handed(RTF), env);
    expect(merged).toEqual({
      bytes: textBytes(`a/content.rtf=${checksumOf(bytes)}\n`),
      conflicts: [],
    });
  });

  it('merges with no read of git where no page changed on both sides', async () => {
    const base = textBytes('a/content.rtf=1\n');
    const merged = await mergeChecksumsFile(
      SUMS,
      { base, ours: textBytes('a/content.rtf=1\nb/notes.rtf=2\n'), theirs: base },
      {},
    );
    expect(merged).toEqual({ bytes: textBytes('a/content.rtf=1\nb/notes.rtf=2\n'), conflicts: [] });
  });

  it("keeps ours' line in conflict, and says why, where the page does not merge", async () => {
    const clash = await sides(page('the old word'), page('the new word'), page('the other word'));
    const merged = await mergeChecksumsFile(SUMS, await clash.handed(SUMS), clash.env);
    expect(latin1Text(merged.bytes)).toBe(sums(page('the new word')));
    expect(merged.conflicts).toEqual([
      { kind: 'refused', item: 'A', part: 'content', reason: 'the page itself is in conflict.' },
      expect.objectContaining({ kind: 'value', path: ['checksums', 'a/content.rtf'] }),
    ]);
  });

  it('keeps the line in conflict, and says why, where no item or no commit is found', async () => {
    const { env, handed } = await sides(BASE, OURS, THEIRS);
    const given = await handed(SUMS);
    const reasons = async (files: Sides<Uint8Array>, names: NodeJS.ProcessEnv) =>
      (await mergeChecksumsFile(SUMS, files, names)).conflicts.map((each) =>
        'reason' in each ? `${each.item}: ${each.reason}` : each.kind,
      );
    expect(await reasons(given, {})).toEqual([
      expect.stringMatching(/^a\/content\.rtf: git names no commit/),
      'value',
    ]);
    const elsewhere = {
      base: inAnotherItem(given.base),
      ours: inAnotherItem(given.ours),
      theirs: inAnotherItem(given.theirs),
    };
    expect(await reasons(elsewhere, env)).toEqual([
      expect.stringMatching(/version of base that is not/),
      'value',
    ]);
    const lost = (sum: string) => ({ ...page('same'), [SUMS]: `z/content.rtf=${sum}\n` });
    const gone = await sides(lost('1'), lost('2'), lost('3'));
    expect(await reasons(await gone.handed(SUMS), gone.env)).toEqual([
      'z/content.rtf: ours has no item folder for this checksum.',
      'value',
    ]);
  });
});
