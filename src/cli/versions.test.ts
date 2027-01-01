import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { MergeConflict } from '../compare/project-merge.ts';
import type { ProjectEdit } from '../edit/project-edit-types.ts';
import type { Rebased } from '../edit/edit-rebase.ts';
import type { Tool } from '@magicians/command-line/tool';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

/** What the next `makeEdits` will throw, for a document that will not take a merge. */
const refusal = vi.hoisted((): { error?: Error } => ({}));

vi.mock('../edit/document-edits.ts', async (original) => {
  const actual = await original<typeof import('../edit/document-edits.ts')>();
  return {
    ...actual,
    makeEdits: async (...args: Parameters<typeof actual.makeEdits>) => {
      if (refusal.error) {
        throw refusal.error;
      }
      await actual.makeEdits(...args);
    },
  };
});

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

afterEach(() => {
  delete refusal.error;
});

/** Runs a command, and gives back what it printed and what it said. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

const text = (id: string, body: string, more: ItemSpec = {}): ItemSpec => ({
  id,
  title: id,
  text: body,
  ...more,
});

const folder = (id: string, ...children: ItemSpec[]): ItemSpec => ({
  id,
  title: id,
  type: 'Folder',
  children,
});

/** A project of these items in its Draft, with a Trash beside it. */
const fixture = (items: ItemSpec[], beside: ItemSpec[] = []) =>
  fixtureOnDisk({
    items,
    topLevel: [...beside, { id: 'T', title: 'Trash', type: 'TrashFolder' }],
  });

const BEFORE = [
  text('A', `one${PARA}two${PARA}three`, {
    synopsis: 'Before',
    notes: 'a note',
    comment: { id: 'C1', text: 'old' },
  }),
  text('B', 'bee'),
  folder('F', text('G', 'gee')),
  text('H', 'aitch'),
  text('K', 'kay'),
];

/** Three versions that are not there, for a command that stops before it opens one. */
const NO_VERSIONS = ['Base.scriv', 'Ours.scriv', 'Theirs.scriv'];

/** The project before, changed in each way a comparison tells apart. */
async function changed() {
  const now = fixture([
    text('B', 'bee', { title: 'Bee' }),
    text('A', `one${PARA}deux${PARA}{\\b three}${PARA}four`, {
      synopsis: 'After',
      notes: 'another note',
      comment: { id: 'C1', text: 'new' },
    }),
    folder('F'),
    text('G', 'gee'),
    text('H', 'aitch'),
    text('K', 'kay', { include: false }),
    text('N', 'new'),
  ]);
  await stdout('item', 'trash', now, 'id:H');
  await stdout('style', 'add', now, 'Aside', '--type', 'Para');
  await stdout('style', 'set', now, 'Heading 1', '--box', '1,0,0');
  await stdout('label', 'title', now, 'PoV');
  await stdout('format', 'set', now, '--key', 'Version', '--value', '1');
  const chosen = path.join(path.dirname(now), 'choices.json');
  fs.writeFileSync(chosen, JSON.stringify({ removeFootnotes: false }));
  await stdout('project', 'choices', now, '--set', chosen);
  return now;
}

describe('compare', () => {
  it('prints nothing for two versions that read the same', async () => {
    const [was, now] = [BEFORE, BEFORE].map((items) => fixture(items));
    expect(await stdout('version', 'compare', was!, now!)).toBe('');
  });

  it('says what changed, part by part', async () => {
    const was = fixture(BEFORE);
    expect(await stdout('version', 'compare', was, await changed())).toMatchInlineSnapshot(`
      "Binder
        renamed Draft/Bee: was "B"
        reordered Draft/Bee: from place 1 to 0
        moved Draft/G: from "Draft/F" to "Draft"
        changed Draft/K: includeInCompile: true to false
        added Draft/N
        moved Trash/H: from "Draft" to "Trash", to the Trash
      Text of Draft/A
        - two
        + deux
        ~ three
        + four
        comment C1: "old" to "new"
      Notes of Draft/A
        - a note
        + another note
      Text of Draft/N
        + new
      Synopsis of Draft/A
        - Before
        + After
      Styles
        changed Heading 1
          box: nothing to [1,0,0]
        added Aside
      Compile settings
        projectSettings.options.removeFootnotes: true to false
      Compile formats
        changed Fixture Format
          mmd.metadata: [{"isProjectMetadataPlaceholder":true,"value":""}] to [{"isProjectMetadataPlaceholder":true,"value":""},{"key":"Version","value":"1"}]
      Project settings
        labelSettings.title: "Label" to "PoV"
      "
    `);
  });

  it('says what went, the other way round', async () => {
    const was = fixture(BEFORE);
    expect(await stdout('version', 'compare', await changed(), was)).toMatchInlineSnapshot(`
      "Binder
        reordered Draft/A: from place 1 to 0
        renamed Draft/B: was "Bee"
        moved Draft/F/G: from "Draft" to "Draft/F"
        moved Draft/H: from "Trash" to "Draft"
        changed Draft/K: includeInCompile: false to true
        removed Draft/N
      Text of Draft/A
        - deux
        + two
        ~ three
        - four
        comment C1: "new" to "old"
      Notes of Draft/A
        - another note
        + a note
      Text of Draft/N
        - new
      Synopsis of Draft/A
        - After
        + Before
      Styles
        changed Heading 1
          box: [1,0,0] to nothing
        removed Aside
      Compile settings
        projectSettings.options.removeFootnotes: false to true
      Compile formats
        changed Fixture Format
          mmd.metadata: [{"isProjectMetadataPlaceholder":true,"value":""},{"key":"Version","value":"1"}] to [{"isProjectMetadataPlaceholder":true,"value":""}]
      Project settings
        labelSettings.title: "PoV" to "Label"
      "
    `);
  });

  it('prints the whole comparison as JSON', async () => {
    const was = fixture(BEFORE);
    const compared = JSON.parse(await stdout('version', 'compare', was, await changed(), '--json'));
    expect(Object.keys(compared)).toEqual([
      'items',
      'documents',
      'synopses',
      'styles',
      'compile',
      'formats',
      'settings',
    ]);
  });
});

describe('edits and apply', () => {
  it('makes on a third project what changed between two', async () => {
    const [was, third] = [BEFORE, BEFORE].map((items) => fixture(items));
    const now = await changed();
    const edits: ProjectEdit[] = JSON.parse(await stdout('version', 'edits', was!, now));
    expect(new Set(edits.map(({ kind }) => kind))).toContain('document');
    expect(await stdout('version', 'apply', third!, was!, now)).toContain('Fixture.scrivx');
    expect(await stdout('version', 'compare', third!, now)).toBe('');
  });

  it('exits 3 and writes nothing for a synopsis or notes edit on an item the project lacks', async () => {
    const was = fixture([text('A', 'one', { synopsis: 'Before', notes: 'a note' })]);
    for (const more of [
      { synopsis: 'After', notes: 'a note' },
      { synopsis: 'Before', notes: 'b' },
    ]) {
      const now = fixture([text('A', 'one', more)]);
      const third = fixture([text('B', 'bee')]);
      const { exit, stdout: printed } = await ran('version', 'apply', third, was, now);
      expect({ exit, printed }).toEqual({ exit: EXIT.notFound, printed: '' });
      expect(await stdout('version', 'compare', third, fixture([text('B', 'bee')]))).toBe('');
    }
  });
});

const BASE = [text('A', 'one words'), text('B', 'bee'), folder('F'), folder('E')];

/** Three versions of a project: a base, and two that each changed it. */
const versions = (ours: ItemSpec[], theirs: ItemSpec[]) =>
  [fixture(BASE), fixture(ours), fixture(theirs)] as const;

async function conflicting() {
  const [base, ours, theirs] = versions(
    [text('A', 'ours words'), folder('F', text('B', 'bee')), folder('E')],
    [text('A', 'theirs words'), folder('F'), folder('E', text('B', 'bee'))],
  );
  await stdout('label', 'title', ours, 'Ours');
  await stdout('label', 'title', theirs, 'Theirs');
  return [base, ours, theirs] as const;
}

describe('merge', () => {
  it('saves into ours what theirs changed beside it', async () => {
    const [base, ours, theirs] = versions(
      [text('A', 'ours words'), text('B', 'bee'), folder('F'), folder('E')],
      [text('A', 'one words'), text('B', 'bee', { title: 'Bee' }), folder('F'), folder('E')],
    );
    const { stdout: written, stderr, exit } = await ran('version', 'merge', base, ours, theirs);
    expect(written).toContain('Fixture.scrivx');
    expect(stderr).toBe('');
    expect(exit).toBe(EXIT.done);
    expect(await stdout('version', 'compare', base, ours)).toMatchInlineSnapshot(`
      "Binder
        renamed Draft/Bee: was "B"
      Text of Draft/A
        - one words
        + ours words
      "
    `);
  });

  it('lists each conflict, keeps ours there, and fails', async () => {
    const [base, ours, theirs] = await conflicting();
    const { stderr, exit } = await ran('version', 'merge', base, ours, theirs);
    expect(stderr).toMatchInlineSnapshot(`
      "Conflict: B (B): both sides moved it
      Conflict: labelSettings.title: ours has "Ours", theirs "Theirs"
      Conflict: Text of A: both sides changed the same words
      "
    `);
    expect(exit).toBe(EXIT.conflict);
  });

  it('takes a side where both changed the same words, and prints JSON', async () => {
    const [base, ours, theirs] = await conflicting();
    const merged: { written: string[]; conflicts: MergeConflict[] } = JSON.parse(
      await stdout('version', 'merge', base, ours, theirs, '--take', 'theirs', '--json'),
    );
    expect(merged.written.some((file) => file.endsWith('content.rtf'))).toBe(true);
    expect(merged.conflicts.map(({ kind }) => kind)).toEqual(['binder', 'value']);
    expect(await stdout('item', 'read', ours, 'id:A')).toContain('theirs words');
  });

  it('refuses a side it does not take, before it opens a project, and exits 2', async () => {
    expect(await ran('version', 'merge', ...NO_VERSIONS, '--take', 'both')).toEqual({
      stdout: '',
      stderr:
        '--take takes ours or theirs, not both.\n\n' +
        '  --take  The side whose text to keep where both changed the same place in an item: ours or theirs. If you do not give it, these places stay as conflicts.\n\n' +
        'Run scriv-tools version merge --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('names the top of the binder when both sides reordered it', async () => {
    const [x, y, z] = ['X', 'Y', 'Z'].map((id) => text(id, id));
    const [base, ours, theirs] = [
      [x!, y!, z!],
      [z!, y!, x!],
      [y!, x!, z!],
    ].map((beside) => fixture([], beside));
    const { stderr } = await ran('version', 'merge', base!, ours!, theirs!);
    expect(stderr).toBe('Conflict: The top of the binder: both sides reordered what is under it\n');
  });

  it('says so when a document will not take the merge', async () => {
    const [base, ours, theirs] = versions(
      [text('A', 'ours words'), text('B', 'bee'), folder('F'), folder('E')],
      [text('A', 'one theirs'), text('B', 'bee'), folder('F'), folder('E')],
    );
    refusal.error = new EditError('It will not go.');
    const { stderr } = await ran('version', 'merge', base, ours, theirs);
    expect(stderr).toBe('Conflict: Text of A: It will not go.\n');
  });
});

const scrivx = (dir: string) => path.join(dir, 'Fixture.scrivx');

describe('merge-scrivx', () => {
  it('needs the three files, as its schema says, and exits 2', async () => {
    expect(await ran('version', 'merge-scrivx', 'base.scrivx')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools version merge-scrivx needs OURS and THEIRS.\n\n' +
        '  OURS  The file to merge into: a .scrivx file\n' +
        '  THEIRS  The file to merge in: a .scrivx file\n\n' +
        'Run scriv-tools version merge-scrivx --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('merges one project file over ours, and lists the conflicts, named by %P', async () => {
    const [base, ours, theirs] = await conflicting();
    const { stderr, exit } = await ran(
      'version',
      'merge-scrivx',
      scrivx(base),
      scrivx(ours),
      scrivx(theirs),
      'Docs.scriv/Docs.scrivx',
    );
    expect(stderr).toMatchInlineSnapshot(`
      "Conflict in Docs.scriv/Docs.scrivx: B (B): both sides moved it
      Conflict in Docs.scriv/Docs.scrivx: labelSettings.title: ours has "Ours", theirs "Theirs"
      "
    `);
    expect(exit).toBe(EXIT.conflict);
    const conflicts: MergeConflict[] = JSON.parse(
      await stdout('version', 'merge-scrivx', scrivx(base), scrivx(ours), scrivx(theirs), '--json'),
    );
    expect(conflicts.map(({ kind }) => kind)).toEqual(['binder', 'value']);
  });

  it('writes what theirs changed into ours', async () => {
    const [base, ours, theirs] = versions(BASE, [
      text('A', 'one words'),
      text('B', 'bee', { title: 'Bee' }),
      folder('F'),
      folder('E'),
    ]);
    const merged = await ran('version', 'merge-scrivx', scrivx(base), scrivx(ours), scrivx(theirs));
    expect(fs.readFileSync(scrivx(ours), 'utf8')).toContain('<Title>Bee</Title>');
    expect(merged.exit).toBe(EXIT.done);
  });
});

/** Three versions of a project, each holding the checksums given, and the checksums' paths. */
const checksums = (...sums: [string, string, string]) =>
  versions(BASE, BASE).map((dir, at) => {
    const file = path.join(dir, 'Files', 'Data', 'docs.checksum');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(sums[at]!, 'latin1'));
    return file;
  });

/** Checksums where both sides changed one file's. */
const bothChanged = () => checksums('a/c=1', 'a/c=2', 'a/c=3');

describe('merge-checksums', () => {
  it('writes the checksums theirs changed into ours, byte for byte', async () => {
    const [base, ours, theirs] = checksums(
      'a/c=1\nb/c=2',
      'a/c=1\nb/c=3\ncaf\u00e9',
      'a/c=4\nb/c=2',
    );
    expect(await ran('version', 'merge-checksums', base!, ours!, theirs!)).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(fs.readFileSync(ours!, 'latin1')).toBe('a/c=4\nb/c=3\ncaf\u00e9');
  });

  it("lists a file's checksum both sides changed, named by ours without %P, and fails", async () => {
    const [base, ours, theirs] = bothChanged();
    const { stderr, exit } = await ran('version', 'merge-checksums', base!, ours!, theirs!);
    expect(stderr).toBe(`Conflict in ${ours}: checksums.a/c: ours has "2", theirs "3"\n`);
    expect(fs.readFileSync(ours!, 'latin1')).toBe('a/c=2');
    expect(exit).toBe(EXIT.conflict);
    const again = bothChanged();
    const conflicts: MergeConflict[] = JSON.parse(
      await stdout('version', 'merge-checksums', ...again, '--json'),
    );
    expect(conflicts.map(({ kind }) => kind)).toEqual(['value']);
  });

  it('says in one line which file it could not merge, and why, and fails', async () => {
    const [base, ours] = bothChanged();
    const gone = path.join(path.dirname(ours!), 'gone.checksum');
    const named = 'Docs.scriv/Files/Data/docs.checksum';
    const {
      stdout: out,
      stderr,
      exit,
    } = await ran('version', 'merge-checksums', base!, ours!, gone, named);
    expect(out).toBe('');
    expect(
      stderr.startsWith(`scriv-tools version merge-checksums could not merge ${named}: ENOENT`),
    ).toBe(true);
    expect(stderr.split('\n')).toHaveLength(2);
    expect(fs.readFileSync(ours!, 'latin1')).toBe('a/c=2');
    expect(exit).toBe(EXIT.failed);
  });
});

/** The RTF of the page A of three projects, each with its text, as git gives a merge driver them. */
const pageFile = (body: string) =>
  path.join(fixture([text('A', body)]), 'Files', 'Data', 'A', 'content.rtf');

const pages = (base: string, ours: string, theirs: string) =>
  [pageFile(base), pageFile(ours), pageFile(theirs)] as const;

describe('merge-page', () => {
  const snapshot = 'Docs.scriv/Snapshots/A.snapshots/2026-01-01-10-00-00-0100.rtf';
  const item = 'Docs.scriv/Files/Data/A/content.rtf';

  it("merges the changes of both sides to RTF in no item's folder over ours, as %P names it", async () => {
    const [base, ours, theirs] = pages(
      `alpha beta gamma${PARA}two`,
      `ALPHA beta gamma${PARA}two`,
      `alpha beta GAMMA${PARA}two!`,
    );
    expect(await ran('version', 'merge-page', base, ours, theirs, snapshot)).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    const merged = fs.readFileSync(ours, 'latin1');
    expect(merged).toContain('ALPHA beta GAMMA');
    expect(merged).toContain('two!');
  });

  it('lists the words both sides changed, named by %P, keeps ours, and fails', async () => {
    const [base, ours, theirs] = pages('the old word', 'the new word', 'the other word');
    const { stderr, exit } = await ran('version', 'merge-page', base, ours, theirs, snapshot);
    expect(stderr).toBe(
      `Conflict in ${snapshot}: Text of ${snapshot}: both sides changed the same words\n`,
    );
    expect(fs.readFileSync(ours, 'latin1')).toContain('the new word');
    expect(exit).toBe(EXIT.conflict);
  });

  it.each([
    [
      'it refuses the merge',
      new EditError('It will not go.'),
      `Conflict in ${snapshot}: Text of ${snapshot}: It will not go.\n`,
      EXIT.conflict,
    ],
    [
      'the merge itself stops',
      new RangeError('A fault here.'),
      `scriv-tools version merge-page could not merge ${snapshot}: A fault here.\n`,
      EXIT.failed,
    ],
  ])('keeps ours, says why and fails where %s', async (_where, stopped, says, code) => {
    const [base, ours, theirs] = pages(
      `alpha beta gamma${PARA}two`,
      `ALPHA beta gamma${PARA}two`,
      `alpha beta GAMMA${PARA}two!`,
    );
    const before = fs.readFileSync(ours, 'latin1');
    refusal.error = stopped;
    const { stderr, exit } = await ran('version', 'merge-page', base, ours, theirs, snapshot);
    expect(stderr).toBe(says);
    expect(fs.readFileSync(ours, 'latin1')).toBe(before);
    expect(exit).toBe(code);
  });

  it("keeps ours of an item's page outside git merge, which names no commit, and says why", async () => {
    // In a repository, the command says more: see page-conflict.test.ts.
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue('/');
    onTestFinished(() => cwd.mockRestore());
    const [base, ours, theirs] = pages('the old word', 'the new word', 'the other word');
    const before = fs.readFileSync(ours, 'latin1');
    const { stderr, exit } = await ran('version', 'merge-page', base, ours, theirs, item);
    expect(stderr).toBe(
      `Conflict in ${item}: Text of A: git names no commit that this merge takes in. Only git merge names one: a rebase, cherry-pick or revert gives a merge driver no record of the commit it applies.\n`,
    );
    expect(fs.readFileSync(ours, 'latin1')).toBe(before);
    expect(exit).toBe(EXIT.conflict);
    const again = pages('the old word', 'the new word', 'the other word');
    const conflicts: MergeConflict[] = JSON.parse(
      await stdout('version', 'merge-page', ...again, item, '--json'),
    );
    expect(conflicts.map(({ kind }) => kind)).toEqual(['refused']);
  });
});

/** The styles file of a project with one style more, by its name. */
const stylesOf = (...names: string[]) =>
  path.join(
    fixtureOnDisk({
      items: [text('A', 'one')],
      styles: names.map((name) => ({ name, id: `S-${name}`, type: 'Char' as const })),
    }),
    'Files',
    'styles.xml',
  );

describe('merge-styles', () => {
  const list = 'Docs.scriv/Files/styles.xml';
  it('writes the styles of both sides over ours', async () => {
    const [base, ours, theirs] = [
      stylesOf('Aside'),
      stylesOf('Aside', 'B'),
      stylesOf('Aside', 'C'),
    ];
    expect(await ran('version', 'merge-styles', base, ours, theirs, list)).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    const merged = fs.readFileSync(ours, 'utf8');
    expect(['Aside', 'B', 'C'].filter((name) => merged.includes(`Name="${name}"`))).toHaveLength(3);
  });

  it('keeps ours, says why and fails where a side removed a style and git names no commit', async () => {
    const [base, ours, theirs] = [stylesOf('Aside'), stylesOf('B'), stylesOf('Aside', 'C')];
    const before = fs.readFileSync(ours, 'utf8');
    const { stderr, exit } = await ran('version', 'merge-styles', base, ours, theirs, list);
    expect(stderr).toContain(`Conflict in ${list}: `);
    expect(stderr).toContain('git names no commit that this merge takes in.');
    expect(fs.readFileSync(ours, 'utf8')).toBe(before);
    expect(exit).toBe(EXIT.conflict);
  });
});

/** A project of one text, with a note. */
const page = (body: string) => fixture([text('A', body, { notes: 'note' })]);

const three = (base: string, ours: string, theirs: string) =>
  [page(base), page(ours), page(theirs)] as const;

/** What `version rebase` printed, read as JSON, and its exit code. */
async function rebased(...rest: string[]): Promise<Rebased & { exit: ExitCode }> {
  const { stdout: printed, exit } = await ran('version', 'rebase', ...rest, '--item', 'A');
  const read: Rebased = JSON.parse(printed);
  return { ...read, exit };
}

describe('rebase', () => {
  it("moves theirs' edits to a document over ours', writing nothing", async () => {
    const [base, ours, theirs] = three(
      `one${PARA}two`,
      `zero${PARA}one${PARA}two`,
      `one${PARA}two!`,
    );
    const { edits, conflicts, exit } = await rebased(base, ours, theirs);
    expect(conflicts).toEqual([]);
    expect(edits).toMatchObject([{ kind: 'replace', paragraph: 2 }]);
    expect(exit).toBe(EXIT.done);
    expect(await stdout('item', 'read', ours, 'id:A')).not.toContain('two!');
  });

  it("puts theirs' new paragraphs before ours' when told, and reads notes", async () => {
    const [base, ours, theirs] = three('one', `one${PARA}ours`, `one${PARA}theirs`);
    const after = await rebased(base, ours, theirs);
    const before = await rebased(base, ours, theirs, '--ties', 'before');
    expect([after.edits, before.edits]).toMatchObject([[{ first: 2 }], [{ first: 1 }]]);
    expect((await rebased(base, ours, theirs, '--part', 'notes')).edits).toEqual([]);
    expect((await rebased(base, ours, theirs, '--part', 'content')).edits).toEqual(after.edits);
  });

  it('refuses a part and a tie it does not take, naming each, before it opens a project', async () => {
    const rebase = [...NO_VERSIONS, '--item', 'A', '--part', 'synopsis', '--ties', 'middle'];
    expect(await ran('version', 'rebase', ...rebase)).toEqual({
      stdout: '',
      stderr:
        '--part takes content or notes, not synopsis. --ties takes after or before, not middle.\n\n' +
        '  --part  The part of the item: content for its text, or notes for its notes. If you do not give it, the command uses its text.\n' +
        '  --ties  Where the new paragraphs of theirs go when both add paragraphs at one place: after or before the paragraphs of ours. If you do not give it, they go after.\n\n' +
        'Run scriv-tools version rebase --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it.each([
    [[], 'scriv-tools version rebase needs --item.'],
    [['--item', ''], "--item is wrong: it takes a binder item's ID: letters, digits and hyphens."],
    [
      ['--item', '../A'],
      "--item is wrong: it takes a binder item's ID: letters, digits and hyphens.",
    ],
  ])('with %j, refuses the item before it opens a project, and exits 2', async (item, said) => {
    expect(await ran('version', 'rebase', ...NO_VERSIONS, ...item)).toEqual({
      stdout: '',
      stderr:
        `${said}\n\n` +
        '  --item  The binder ID of the item.\n\n' +
        'Run scriv-tools version rebase --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('tells an item that ours lacks as not found, and exits 3', async () => {
    const [base, ours, theirs] = three('one', 'ours', 'theirs');
    expect(await ran('version', 'rebase', base, ours, theirs, '--item', 'GONE')).toEqual({
      stdout: '',
      stderr:
        'Ours has no item GONE.\n\n' +
        'Run scriv-tools version rebase --help to see its arguments and options.\n',
      exit: EXIT.notFound,
    });
  });

  it('leaves out what conflicts, and fails', async () => {
    const [base, ours, theirs] = three('one', 'ours', 'theirs');
    const { edits, conflicts, exit } = await rebased(base, ours, theirs);
    expect(edits).toEqual([]);
    expect(conflicts).toHaveLength(1);
    expect(exit).toBe(EXIT.conflict);
  });
});
