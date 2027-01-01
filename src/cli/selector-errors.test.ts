import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import type { Tool } from '@magicians/command-line/tool';
import { heldProject } from '../../test/held-fixture.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** A project with two items in one place, and a folder. */
const project = () =>
  fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: 'one', custom: { place: 'sea' } },
      { id: 'B', title: 'B', text: 'two', custom: { place: 'sea' } },
      { id: 'F', title: 'F', type: 'Folder' },
    ],
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });

/** What a command wrote, and its exit code. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

const FORMS =
  '  SELECTOR  The items, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. ' +
  'After it, you can add heading:<text> or text:<text> to select a section or paragraphs in the items. ' +
  'A text form alone selects in the whole project.';

/** The usage of the selector of a command that acts only on whole items. */
const WHOLE =
  '  SELECTOR  The item, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. ' +
  'The command acts on the whole item, so it takes no heading:<text> or text:<text>.';

/**
 * The commands that act only on whole items, each with what it takes after its selector. `copy`
 * makes its new project beside the fixture's folder, at `copied`.
 */
const wholeItemCommands = (copied: string): [string, ...string[]][] => [
  ['item ingest', 'unread'],
  ['item add'],
  ['item show'],
  ['item move', '--to', 'id:F'],
  ['item trash'],
  ['item delete', '--yes'],
  ['item convert', '--to', 'folder'],
  ['item set', '--title', 'New'],
  ['item copy', copied, '--new'],
  ['snapshot list'],
  ['snapshot take', 'Before'],
  ['snapshot read', '2026-11-11 18:59:27 -0500'],
  ['snapshot delete', '2026-11-11 18:59:27 -0500', '--yes'],
];

/**
 * The commands whose third argument is a snapshot date. A text form after the item form takes that
 * place, so they refuse it as the date, before they open the project (see: snapshots.test.ts).
 */
const DATED = new Set(['snapshot read', 'snapshot delete']);

/** Where `item copy --new` would make a project, beside the fixture's folder `dir`. */
const copiedBeside = (dir: string) => path.join(path.dirname(dir), 'Copied.scriv');

describe('a bad selector', () => {
  it('prints what was wrong, the forms a selector takes and where the usage is, and exits 2', async () => {
    expect(await ran('item', 'export', project(), 'nonsense:xyz', '-o', 'unwritten')).toEqual({
      stdout: '',
      stderr: `Not a selector of items: "nonsense:xyz"\n\n${FORMS}\n\nRun scriv-tools item export --help to see its arguments and options.\n`,
      exit: EXIT.usage,
    });
  });

  it('is told so by every command that takes one, which writes nothing', async () => {
    const dir = project();
    const before = (await heldProject(dir)).binder;
    const commands = [
      ['item find', dir, 'bare'],
      ['item import', dir, 'nonsense:xyz', 'unread.md'],
      ...wholeItemCommands(copiedBeside(dir)).map(([command, ...after]) => [
        command,
        dir,
        'nonsense:xyz',
        ...after,
      ]),
    ];
    for (const [command, ...rest] of commands) {
      const { stdout, stderr, exit } = await ran(...command!.split(' '), ...rest);
      const usage = command === 'item find' || command === 'item import' ? FORMS : WHOLE;
      const forms = command === 'item add' ? `${usage} Do not give one with --top.` : usage;
      expect(stdout).toBe('');
      expect(stderr).toContain(
        `\n\n${forms}\n\nRun scriv-tools ${command} --help to see its arguments and options.\n`,
      );
      expect(stderr).not.toContain('    at ');
      expect(exit).toBe(EXIT.usage);
    }
    expect((await heldProject(dir)).binder).toEqual(before);
  });

  it('says which part was wrong', async () => {
    const dir = project();
    const told = async (...selector: string[]) =>
      (await ran('item', 'find', dir, ...selector)).stderr;
    expect(await told('bare')).toMatch(
      /^Not a selector: "bare"\. To name an item by its ID, give id:bare\.\n/,
    );
    expect(await told('id:A', 'nope:x')).toMatch(/^Not a selector of text: "nope:x"\n/);
  });

  it('keeps the two words of a selector, and refuses a third before it opens the project', async () => {
    expect(await ran('item', 'find', 'Notes.scriv', 'id:A', 'text:x', 'text:y')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools item find takes only PROJECT and SELECTOR, so it does not take text:y. Leave out that word.\n\n' +
        '  PROJECT  The project: its .scriv folder, or the .scrivx file in the .scriv.\n' +
        '  SELECTOR  The items, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. After it, you can add heading:<text> or text:<text> to select a section or paragraphs in the items. A text form alone selects in the whole project.\n\n' +
        'Run scriv-tools item find --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('is told for a command that takes one item, given a text form alone', async () => {
    const { stderr, exit } = await ran('item', 'trash', project(), 'text:one');
    expect(stderr).toMatch(/^This command takes one item, so its selector needs an item form\.\n/);
    expect(exit).toBe(EXIT.usage);
  });

  it('is refused by every command that acts only on whole items, given a text form after an item form', async () => {
    const dir = project();
    const before = (await heldProject(dir)).binder;
    for (const textForm of ['heading:one', 'text:one']) {
      for (const [command, ...after] of wholeItemCommands(copiedBeside(dir)).filter(
        ([name]) => !DATED.has(name),
      )) {
        const forms = command === 'item add' ? `${WHOLE} Do not give one with --top.` : WHOLE;
        expect(await ran(...command.split(' '), dir, 'id:A', textForm, ...after)).toEqual({
          stdout: '',
          stderr:
            'This command acts on the whole item, so its selector takes one item form alone: ' +
            'id:<ID>, path:<binder path> or field:<field ID>=<value>.\n\n' +
            `${forms}\n\nRun scriv-tools ${command} --help to see its arguments and options.\n`,
          exit: EXIT.usage,
        });
      }
    }
    expect((await heldProject(dir)).binder).toEqual(before);
    expect((await ran('snapshot', 'list', dir, 'id:A')).stdout).toBe('');
    expect(fs.existsSync(copiedBeside(dir))).toBe(false);
  });

  it('is told for a new parent given to move, with --to as its usage writes it', async () => {
    const to =
      '  --to  The new parent item, as a selector.\n\nRun scriv-tools item move --help to see its arguments and options.\n';
    for (const [given, problem, exit] of [
      [
        'nowhere',
        'Not a selector: "nowhere". To name an item by its ID, give id:nowhere.',
        EXIT.usage,
      ],
      ['id:Z', 'Nothing matches id:Z', EXIT.notFound],
      ['field:place=sea', 'The selector names more than one item.', EXIT.usage],
    ] as const) {
      expect(await ran('item', 'move', project(), 'id:F', '--to', given)).toEqual({
        stdout: '',
        stderr: `${problem}\n\n${to}`,
        exit,
      });
    }
  });

  it('is told for a template given to set, with --default-template as its usage writes it', async () => {
    const option =
      '  --default-template  The template in the Templates folder that new subdocuments of the item come from, as a selector. ' +
      '"" makes new subdocuments plain text items.\n\nRun scriv-tools item set --help to see its arguments and options.\n';
    for (const [given, problem, exit] of [
      [
        'nowhere',
        'Not a selector: "nowhere". To name an item by its ID, give id:nowhere.',
        EXIT.usage,
      ],
      ['id:Z', 'Nothing matches id:Z', EXIT.notFound],
      ['field:place=sea', 'The selector names more than one item.', EXIT.usage],
    ] as const) {
      expect(await ran('item', 'set', project(), 'id:F', '--default-template', given)).toEqual({
        stdout: '',
        stderr: `${problem}\n\n${option}`,
        exit,
      });
    }
  });
});

describe('a selector that names nothing, or too much', () => {
  it('is told the same way, naming the selector as it was typed', async () => {
    const dir = project();
    const nothing = await ran('item', 'find', dir, 'id:Z');
    expect(nothing.stderr).toMatch(/^Nothing matches id:Z\n/);
    expect(nothing.exit).toBe(EXIT.notFound);
    const noText = await ran('item', 'find', dir, 'id:A', 'text:zzz');
    expect(noText.stderr).toMatch(/^Nothing matches text:zzz\n/);
    expect(noText.exit).toBe(EXIT.notFound);
    const tooMany = await ran('item', 'trash', dir, 'field:place=sea');
    expect(tooMany.stderr).toMatch(/^The selector names more than one item\.\n/);
    expect(tooMany.exit).toBe(EXIT.usage);
  });

  it('is told for add, given none or one with --top, with the forms its usage lists', async () => {
    const dir = project();
    expect((await ran('item', 'add', dir)).stderr).toBe(
      'Give a selector for the item to add the new item under, or use --top.\n\n' +
        `${WHOLE} Do not give one with --top.\n\nRun scriv-tools item add --help to see its arguments and options.\n`,
    );
    expect((await ran('item', 'add', dir, 'id:F', '--top')).stderr).toMatch(
      /^--top adds the item at the top of the binder\. Do not give a selector\.\n/,
    );
  });
});
