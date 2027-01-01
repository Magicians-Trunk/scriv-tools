import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { init, resolveRef } from 'isomorphic-git';
import { join } from 'node:path';
import { openRepository } from '@magicians/git-repository';
import {
  commitFiles,
  fs,
  memory,
  memoryRepo,
  outsideRepo,
  write,
} from '@magicians/test-utils/test-disk';
import type { MergeConflict } from '../compare/project-merge.ts';
import { pageConflictWords, pageTitles } from './page-conflict.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

const PAGE = 'docs/My [1].scriv/Files/Data/A';
const TEXT = `${PAGE}/content.rtf`;
const MERGE = { [`GITHEAD_${'a'.repeat(40)}`]: 'theirs' };
const SCRIVX =
  '<?xml version="1.0" encoding="UTF-8"?>\n<ScrivenerProject Version="2.0"><Binder><BinderItem UUID="A" Type="Text"><Title>The Storm</Title></BinderItem><BinderItem UUID="B" Type="Text"/></Binder></ScrivenerProject>\n';

type Reason = Extract<MergeConflict, { kind: 'document' }>['conflict']['reason'];

const EDIT = { kind: 'replace', paragraph: 0, start: 0, end: 1, text: 'a' } as const;

/** A conflict of the page for a reason, as a merge gives it. */
const both = (reason: Reason): MergeConflict => ({
  kind: 'document',
  item: 'A',
  part: 'content',
  conflict: { reason, edit: EDIT, over: EDIT },
});

const REFUSED: MergeConflict = {
  kind: 'refused',
  item: 'A',
  part: 'content',
  reason: 'It will not go.',
};

/** The two commands of the words for a part of the page. */
const commands = (part: string, name: string, file: string) =>
  [
    `To see the other side: git show --textconv ':3:${PAGE}/${file}'`,
    `To take the other side in each file of the ${part} in conflict: git restore --theirs -- ':/docs/My \\[1].scriv/Files/Data/A/${name}.*'`,
    '',
  ].join('\n');

const OURS =
  'The file has no marks. There it holds the side of the current branch, and git add keeps that side alone.\n';
const ONLY = 'both sides changed it, and scriv-tools can merge a page only in git merge.\n';

let repo: string;

beforeEach(async () => {
  repo = await memoryRepo({ 'docs/My [1].scriv/My [1].scrivx': SCRIVX, [TEXT]: 'ours' });
  vi.spyOn(process, 'cwd').mockReturnValue(repo);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The words of a file of the page in a merge. */
const words = (file: string, ...found: MergeConflict[]) => pageConflictWords(file, found, MERGE);

describe('the words of a page in conflict', () => {
  it('name the page, the places, the side of the file and the commands, in a merge', async () => {
    expect(await pageConflictWords(TEXT, [both('words'), both('words')], MERGE)).toBe(
      `Conflict in the text of "The Storm": both sides changed the same words.\n${OURS}${commands('text', 'content', 'content.rtf')}`,
    );
    expect(await pageConflictWords(TEXT, [both('removed'), REFUSED], MERGE)).toContain(
      ': one side removed what the other changed; both sides changed it, and It will not go.\n',
    );
  });

  it('say that no page merges in a cherry-pick or a stash pop', async () => {
    expect(await pageConflictWords(`${PAGE}/notes.rtf`, [REFUSED], {})).toBe(
      `Conflict in the notes of "The Storm": ${ONLY}${OURS}${commands('notes', 'notes', 'notes.rtf')}`,
    );
    expect(await pageConflictWords(`${PAGE}/content.comments`, [REFUSED], {})).toContain(
      `Conflict in the text comments of "The Storm": ${ONLY}`,
    );
  });

  it.each(['rebase-merge/done', 'rebase-apply/rebasing'])(
    'say whose side the file holds in a rebase: %s',
    async (file) => {
      write(repo, `.git/${file}`, '');
      expect(await pageConflictWords(TEXT, [REFUSED], {})).toContain(
        'the side of the branch that you rebase onto, not of your commit, and git add keeps',
      );
    },
  );

  it('name whichever file of the page git gives', async () => {
    const reason = 'both sides changed it, and It will not go.\n';
    expect(await words(`${PAGE}/content.comments`, REFUSED)).toContain(
      `Conflict in the text comments of "The Storm": ${reason}`,
    );
    expect(await words(`${PAGE}/notes.styles`, REFUSED)).toContain(
      `Conflict in the style IDs of the notes of "The Storm": ${reason}`,
    );
  });

  it('are none for a file of no page, or outside a repository', async () => {
    expect(await pageConflictWords('a.rtf', [REFUSED], {})).toBeUndefined();
    expect(await pageConflictWords(`${PAGE}/synopsis.txt`, [REFUSED], {})).toBeUndefined();
    expect(await pageConflictWords(`${PAGE}/content.pdf`, [REFUSED], {})).toBeUndefined();
    vi.spyOn(process, 'cwd').mockReturnValue(outsideRepo(repo));
    expect(await pageConflictWords(TEXT, [REFUSED], {})).toBeUndefined();
  });
});

describe('pageTitles', () => {
  it('gives each page once, by its title, or its ID where it has none', async () => {
    const files = [
      TEXT,
      `${PAGE}/content.styles`,
      `${PAGE.replace(/A$/, 'B')}/content.rtf`,
      'docs/My [1].scriv/Files/Data/docs.checksum',
      `${PAGE}/synopsis.txt`,
    ];
    expect(await pageTitles((await openRepository(repo))!, files)).toEqual(['The Storm', 'B']);
  });

  it('takes the title from the other side where the current one deleted the page', async () => {
    const without = SCRIVX.replace(/<BinderItem UUID="A".*?<\/BinderItem>/, '');
    write(repo, '.git/MERGE_HEAD', `${await resolveRef({ fs, dir: repo, ref: 'HEAD' })}\n`);
    await commitFiles(repo, { 'docs/My [1].scriv/My [1].scrivx': without });
    expect(await pageTitles((await openRepository(repo))!, [TEXT])).toEqual(['The Storm']);
  });

  it('gives the ID where the commit has the page and no binder', async () => {
    const without = await memoryRepo({ [TEXT]: 'ours' });
    expect(await pageTitles((await openRepository(without))!, [TEXT])).toEqual(['A']);
  });

  it('gives the ID where no commit has the project', async () => {
    const empty = join(memory.folder(), 'empty');
    memory.mkdir(empty);
    await init({ fs, dir: empty, defaultBranch: 'main' });
    expect(await pageTitles((await openRepository(empty))!, [TEXT])).toEqual(['A']);
  });
});
