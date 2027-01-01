/** An uncompile makes each kind of change once: a run after it, with no commit between, has nothing to do. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import {
  committed,
  compiledNow,
  edit,
  FILED,
  ITEMS,
  parsed,
  scrivTools,
} from '../../test/committed-files.ts';
import { layouts, LINKS } from '../../test/compile-project.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { fixesOf, KINDS, lostBeta, numbered, oneFile, THREE, TRASH } from '../../test/fix-kinds.ts';
import { bare, noted } from '../../test/round-trip.ts';
import { footnote, link, PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { recompiledFiles } from '../compile/recompile.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
// The compiles that a look at the files takes are counted, and run as they are.
vi.mock(import('../compile/recompile.ts'), { spy: true });

afterEach(() => {
  vi.restoreAllMocks();
});

/** The kind of project that has an edit of its own. */
const AHEAD = 'a text that the project edited too';

/** The kinds of project whose compile is more than one file, writes no links, or has an edit of the project's own. */
const OTHERWISE = new Set(['a link', 'a link that the compile writes as its words', AHEAD]);

/** Each kind of change, made by one uncompile. */
async function taken(kinds: string[], make: () => ReturnType<typeof committed>) {
  const { dir, output } = await make();
  const run = (...options: string[]) =>
    scrivTools('project', 'uncompile', dir, '-o', output, ...options);
  const first = await run('--quiet', ...(await fixesOf(run, kinds)));
  return { dir, output, run, first };
}

/** A project with bare sections and a Trash. */
const WITH_TRASH = { format: bare, topLevel: [TRASH] };

/** The second of three items, with another title in the file. */
const renamedBeta = oneFile(THREE, bare, ['# Beta', '# Bravo']);

/** Bare sections whose titles have one hash at every level. */
const flat: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
};

/** Changes the project by a command of its own. */
async function changed(dir: string, ...[noun, verb, ...rest]: string[]) {
  const ran = await scrivTools(noun!, verb!, dir, ...rest, '--quiet');
  expect(ran).toMatchObject({ stderr: '', exit: EXIT.done });
}

const NOTHING = { stdout: '', stderr: '', exit: EXIT.done };

describe('a second uncompile, with no commit between', () => {
  it.each(KINDS)('has nothing to do for %s', async (name, kinds, make) => {
    const { dir, output, run, first } = await taken(kinds, make);
    // Each run says where the project is ahead of the files.
    const stderr =
      name === AHEAD
        ? `The compile of the project differs from ${output}, first at line 3, by changes that the project or a tool made. Compile the project to write them.\n`
        : '';
    expect(first).toMatchObject({ stderr, exit: EXIT.done });
    const before = await compiledNow(dir);
    expect(await run('--dry-run')).toEqual(NOTHING);
    expect(await run('--quiet')).toEqual({ ...NOTHING, stderr });
    expect(await compiledNow(dir)).toBe(before);
  });

  it.each(KINDS.filter(([name]) => !OTHERWISE.has(name)))(
    'comes after one that makes the project compile to the file, for %s',
    async (_, kinds, make) => {
      const { dir, output } = await taken(kinds, make);
      expect(await compiledNow(dir)).toBe(fs.readFileSync(output, 'utf8'));
    },
  );

  it('takes a new edit of the file beside the changes that the project has', async () => {
    const { dir, output, run } = await taken(['trash'], lostBeta);
    edit(output, 'Gee words', 'Gee words\n\n# Last\n\nLast words');
    const ran = await run('--quiet');
    expect(ran).toMatchObject({ stderr: '', exit: EXIT.done });
    expect(ran.stdout).not.toContain('went');
    expect(await compiledNow(dir)).toBe(fs.readFileSync(output, 'utf8'));
  });

  it('has nothing to do where the project lost the item of a file that went', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: WITH_TRASH });
    fs.rmSync(path.join(output, 'b.md'));
    await changed(dir, 'item', 'trash', 'id:B');
    expect(await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run')).toEqual(
      NOTHING,
    );
  });

  it('counts no change of the project as one of a file that went', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: WITH_TRASH });
    fs.rmSync(path.join(output, 'b.md'));
    await changed(dir, 'item', 'set', 'id:B', '--title', 'Bravo');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.stdout).toContain('Its items move to the Trash: "Bravo" [B].');
  });
});

describe('a change that the project has, beside a change of the project alone', () => {
  it.each([
    ['lost the item of another file', ['item', 'trash', 'id:B']],
    [
      'changed the file of another item',
      ['item', 'set', 'id:B', '--field', 'targetfile', '--value', 'c.md'],
    ],
    ['changed another item', ['item', 'set', 'id:B', '--title', 'Bravo']],
  ])('has nothing to do in one of many files, where the project %s', async (_, line) => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: WITH_TRASH });
    edit(path.join(output, 'a.md'), 'First words', 'Other words');
    const run = (...options: string[]) =>
      scrivTools('project', 'uncompile', dir, '-o', output, ...options);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    await changed(dir, ...line);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it.each([
    ['in the Trash', []],
    ['deleted', [['item', 'delete', 'id:B', '--yes']]],
  ])('has nothing to do for a section that went, with the one in it %s too', async (_, more) => {
    const kid = { id: 'K', title: 'Kid', text: 'Kid words' };
    const items = [THREE[0]!, { ...THREE[1]!, children: [kid] }, THREE[2]!];
    const { dir, output } = await committed(items, { fixture: { ...WITH_TRASH, format: flat } });
    edit(output, '# Beta\n\nBee words\n\n', '');
    for (const line of [['item', 'trash', 'id:B'], ...more]) {
      await changed(dir, ...line);
    }
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran).toEqual(NOTHING);
  });

  it('is no fix to pick where the project no longer holds the item, and the file keeps its number', async () => {
    const { dir, output } = await committed(THREE, {
      fixture: { ...WITH_TRASH, format: numbered },
    });
    edit(output, '# 2. Beta\n\nBee words\n\n', '');
    await changed(dir, 'item', 'trash', 'id:B');
    await changed(dir, 'item', 'delete', 'id:B', '--yes');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.stdout).toContain('It cannot map back: The project no longer holds the item.');
    expect(ran.stdout).not.toContain('--fix');
  });

  it.each(KINDS)(
    'has nothing to do for %s, where the project has a new item',
    async (name, kinds, make) => {
      const { dir, run } = await taken(kinds, make);
      await changed(dir, 'item', 'add', 'path:Draft', '--title', 'Own');
      const ran = await run('--dry-run');
      expect(ran).toEqual(NOTHING);
    },
  );

  it.each([
    ['moved an item to the start', ['item', 'move', 'id:C', '--to', 'path:Draft', '--index', '0']],
    ['moved an item into another', ['item', 'move', 'id:C', '--to', 'id:A']],
    ['moved an item to the end', ['item', 'move', 'id:A', '--to', 'path:Draft']],
    ['has an item in the Trash', ['item', 'trash', 'id:C']],
    ['has the first item in the Trash', ['item', 'trash', 'id:A']],
    ['has an item out of the compile', ['item', 'set', 'id:C', '--compile', 'no']],
  ])('has nothing to do where the project %s', async (_, line) => {
    for (const [kinds, make] of [
      [['trash'], lostBeta],
      [[], renamedBeta],
    ] as const) {
      const { dir, run } = await taken([...kinds], make);
      await changed(dir, ...line);
      const ran = await run('--dry-run');
      expect(ran).toEqual(NOTHING);
    }
  });
});

/** A page of three paragraphs, and another page. */
const PAGES = [
  { ...ITEMS[0]!, text: ['One opens', 'Two goes on', 'Three ends'].join(PARA + PARA) },
  ITEMS[1]!,
];

/** Changes the text of the first page in the project. */
const inProject = (dir: string, piece: string, put: string) =>
  edit(path.join(dir, 'Files/Data/A/content.rtf'), piece, put);

/** What a dry run gives as JSON. */
const listed = (dir: string, output: string) =>
  parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run', '--json'));

/** The report of a run with one change, to the text of the first page. */
const ONE = { report: { changes: [{ item: 'A', part: 'text' }] } };

/** Bare sections that hold each page's notes and synopsis too. */
const whole: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.include = { text: true, notes: true, synopses: true };
};

describe('a change that a page has, beside an edit of its own', () => {
  it.each([
    ['another paragraph', async (dir: string) => inProject(dir, 'Three ends', 'Three is mine')],
    [
      'a new paragraph',
      async (dir: string) => inProject(dir, 'Three ends', `Three ends${PARA}${PARA}Four is mine`),
    ],
    ['a paragraph less', async (dir: string) => inProject(dir, `${PARA}${PARA}Three ends`, '')],
    [
      'a new paragraph right below',
      async (dir: string) => inProject(dir, 'Two goes on', `Mine${PARA}${PARA}Two goes on`),
    ],
    ['a new title', (dir: string) => changed(dir, 'item', 'set', 'id:A', '--title', 'Mine')],
  ])('has nothing to do, where its own edit is %s', async (_, own) => {
    const { dir, run } = await taken([], oneFile(PAGES, bare, ['One opens', 'One starts']));
    await own(dir);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it.each([
    ['a title', ['# Alpha', '# First']],
    ['a new paragraph', ['Two goes on', 'Two goes on\n\nHalf comes']],
    ['a paragraph that went', ['Two goes on\n\n', '']],
  ] as [string, [string, string]][])('has nothing to do for %s', async (_, change) => {
    const { dir, run } = await taken([], oneFile(PAGES, bare, change));
    inProject(dir, 'Three ends', 'Three ends here');
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it.each<[string, ...[string, string][]]>([
    ['its synopsis', ['In short', 'In brief']],
    ['its notes', ['An aside', 'A word aside']],
    ['a footnote', ['A small note', 'A longer note']],
    [
      'a new footnote',
      ['Three ends', 'Three ends[^new]'],
      ['A small note', 'A small note\n\n[^new]: A note that came'],
    ],
  ])('has nothing to do for %s', async (_, ...changes) => {
    const text = PAGES[0]!.text!.replace('Two goes on', `Two goes on${footnote('A small note')}`);
    const item = { ...PAGES[0]!, text, notes: 'An aside', synopsis: 'In short' };
    const { dir, output } = await committed([item, PAGES[1]!], {
      fixture: { format: whole, compile: noted },
    });
    for (const change of changes) {
      edit(output, ...change);
    }
    const run = (...options: string[]) =>
      scrivTools('project', 'uncompile', dir, '-o', output, ...options);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    inProject(dir, 'One opens', 'One opens here');
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it.each<[string, string, [string, string]]>([
    [
      'a cell of a table',
      `${table([
        [{ text: 'Pot' }, { text: 'Price' }],
        [{ text: 'Red' }, { text: 'Four' }],
      ])}${PLAIN}`,
      ['Four', 'Five'],
    ],
    [
      'the words of a link',
      `See ${link('https://one.test', 'the site')}${PARA}`,
      ['the site', 'our site'],
    ],
    [
      'the address of a link',
      `See ${link('https://one.test', 'the site')}${PARA}`,
      ['https://one.test', 'https://two.test'],
    ],
  ])('has nothing to do for %s', async (_, piece, change) => {
    const text = `One opens${PARA}${PARA}${piece}${PARA}Three ends`;
    const { dir, output } = await committed([{ ...ITEMS[0]!, text }], {
      fixture: { format: bare, compile: LINKS },
    });
    edit(output, ...change);
    const run = (...options: string[]) =>
      scrivTools('project', 'uncompile', dir, '-o', output, ...options);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    inProject(dir, 'Three ends', 'Three is mine');
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('has nothing to do for two files, each of a page with its own edit', async () => {
    const pages = FILED.map((item) => ({
      ...item,
      text: [item.text, `End of ${item.id}`].join(PARA + PARA),
    }));
    const { dir, output } = await committed(pages, { filed: true, fixture: WITH_TRASH });
    edit(path.join(output, 'a.md'), 'First words', 'Other words');
    edit(path.join(output, 'b.md'), 'Bee words', 'Buzz words');
    const run = (...options: string[]) =>
      scrivTools('project', 'uncompile', dir, '-o', output, ...options);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    for (const { id } of pages) {
      edit(path.join(dir, `Files/Data/${id}/content.rtf`), `End of ${id}`, `Mine in ${id}`);
    }
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('says why a heading that went cannot map back, where the project no longer holds its page', async () => {
    const { dir, output } = await committed(THREE, { fixture: WITH_TRASH });
    await changed(dir, 'item', 'trash', 'id:A');
    await changed(dir, 'item', 'delete', 'id:A', '--yes');
    edit(output, '# Alpha\n\n', '');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.stderr).toBe('');
    expect(ran.stdout).toContain('It cannot map back: The project no longer holds the item.');
  });

  it('has nothing to do, where its own edits are of a paragraph and a comment', async () => {
    const item = { ...PAGES[0]!, comment: { id: 'C1', text: 'A remark' } };
    const { dir, run } = await taken([], oneFile([item], bare, ['Two goes on', 'Two went on']));
    inProject(dir, 'Three ends', 'Three ends here');
    edit(path.join(dir, 'Files/Data/A/content.comments'), 'A remark', 'Another remark');
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('has nothing to do, where the project has the first words of a page that had none', async () => {
    const pages = [PAGES[0]!, { id: 'B', title: 'Beta', text: '' }];
    const { dir, output } = await committed(pages, { fixture: { format: bare } });
    edit(output, '# Beta', '# Beta\n\nFirst of Beta');
    const run = (...options: string[]) =>
      scrivTools('project', 'uncompile', dir, '-o', output, ...options);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    inProject(dir, 'Two goes on', 'Two is mine');
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('stays, where the edit beside a new paragraph leaves its place in doubt', async () => {
    const change: [string, string] = ['Two goes on', 'Two goes on\n\nHalf comes'];
    const { dir, output } = await taken([], oneFile(PAGES, bare, change));
    // No word tells which of the two paragraphs was the last one.
    inProject(dir, 'Three ends', 'Quite another');
    expect(await listed(dir, output)).toMatchObject(ONE);
  });

  it('stays with few compiles, where its own edit is of the paragraph that a changed footnote is in', async () => {
    const text = PAGES[0]!.text!.replace('Two goes on', `Two goes on${footnote('A small note')}`);
    const { dir, output } = await committed([{ ...PAGES[0]!, text }, PAGES[1]!], {
      fixture: { format: bare, compile: noted },
    });
    edit(output, 'A small note', 'A longer note');
    inProject(dir, 'A small note', 'A longer note');
    inProject(dir, 'Two goes on', 'Two is mine');
    vi.mocked(recompiledFiles).mockClear();
    expect(await listed(dir, output)).toMatchObject({
      report: { changes: [{ item: 'A', part: 'footnote' }] },
    });
    // The project as it is, the page with what the files have of it, and the page as last committed.
    expect(recompiledFiles).toHaveBeenCalledTimes(3);
  });

  it('stays, where the project has its words at the place of an equal paragraph', async () => {
    const twice = [
      { ...ITEMS[0]!, text: ['Same words', 'Middle', 'Same words'].join(PARA + PARA) },
    ];
    const { dir, output } = await committed(twice, { fixture: { format: bare } });
    edit(output, 'Middle\n\nSame words', 'Middle\n\nOther words');
    inProject(dir, 'Same words', 'Other words');
    expect(await listed(dir, output)).toMatchObject(ONE);
    inProject(dir, 'Middle', 'Middle of mine');
    expect(await listed(dir, output)).toMatchObject(ONE);
  });

  it('stays, where the project has its words with other looks', async () => {
    const { dir, output } = await committed(PAGES, { fixture: { format: bare } });
    edit(output, 'One opens', 'One **starts**');
    inProject(dir, 'One opens', 'One starts');
    inProject(dir, 'Three ends', 'Three is mine');
    expect(await listed(dir, output)).toMatchObject(ONE);
  });
});
