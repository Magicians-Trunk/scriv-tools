/** An uncompile names the file that the project then compiles otherwise than. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import {
  committed,
  compiledNow,
  draftTitles,
  edit,
  FILED,
  ITEMS,
  scrivTools,
} from '../../test/committed-files.ts';
import { streams } from '../../test/cli-streams.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { bare } from '../../test/round-trip.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import { defineInputCommand } from './input-command.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { projectUncompileArgs, projectUncompileInput, runProjectUncompile } from './uncompile.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

afterEach(() => {
  vi.restoreAllMocks();
});

/** The project as a tool before Write leaves it, with a title of its own for Beta. */
async function retitled(model: ScrivenerModel): Promise<ScrivenerModel> {
  const project = { ...model.project, binder: structuredClone(model.project.binder) };
  indexBinder(project.binder).byId.get('B')!.title = 'Beta by a tool';
  return { ...model, project };
}

/** The uncompile of a compile with a tool in its order. */
const withTool = (order: Partial<OrderReader>) =>
  defineInputCommand({
    name: 'scriv-tools project uncompile',
    meta: { description: 'Uncompiles a compile with a tool in its order.' },
    args: projectUncompileArgs,
    input: projectUncompileInput,
    run: (_context, args) => runProjectUncompile(args, { ...SCRIVENER_ORDER_READER, ...order }),
  });
const tooled = withTool({ committed: retitled });
/** A tool after Write puts each "words" in capitals. */
const piped = withTool({
  whole: async (_committed, files) => ({
    texts: new Map(files.map(({ file, text }) => [file, text.replaceAll('words', 'WORDS')])),
    made: new Map(),
  }),
});

/** A project with bare sections and a Trash. */
const WITH_TRASH: Partial<FixtureOptions> = {
  format: bare,
  topLevel: [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }],
};

const differs = (place: string) =>
  `The compile of the project differs from ${place}. Compile the project to see the difference.\n`;

describe('the end of a run', () => {
  it('names the first line where the uncompile leaves a difference, and fails', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { format: bare } });
    edit(output, 'First words', 'First words\n\n> A quote\n\n\nMore words');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toMatchObject({ stderr: differs(`${output}, first at line 7`), exit: EXIT.failed });
  });

  it.each([
    [['a.md', 'b.md'], '1 other file'],
    [['a.md', 'b.md', 'c.md'], '2 other files'],
  ])('names the first of the files %j, and the number of the others', async (names, others) => {
    const items = [
      ...FILED,
      { id: 'C', title: 'Gamma', text: 'Gee words', custom: { targetfile: 'c.md' } },
    ];
    const { dir, output } = await committed(items, { filed: true, fixture: { format: bare } });
    for (const name of names) {
      edit(path.join(output, name), 'words', 'words\n\n> A quote\n\n\nMore words');
    }
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toBe(
      differs(`${path.join(output, 'a.md')}, first at line 7, and from ${others}`),
    );
  });

  it('puts a difference down to a tool that changes the text before Write', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { format: bare } });
    edit(output, '# Beta', '# Beta by a tool');
    edit(output, 'First words', 'Other words');
    const ran = await streams(tooled, [dir, '-o', output, '--quiet']);
    expect(ran).toMatchObject({
      stderr: `The compile of the project differs from ${output}, first at line 5, by changes that the project or a tool made. Compile the project to write them.\n`,
      exit: EXIT.done,
    });
    expect(await compiledNow(dir)).toContain('Other words');
  });

  it('says nothing of a file that went, where a tool after Write changed it', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: WITH_TRASH });
    edit(path.join(output, 'a.md'), 'First words', 'Other WORDS');
    fs.rmSync(path.join(output, 'b.md'));
    const own = await scrivTools('item', 'set', dir, 'id:A', '--title', 'Aleph', '--quiet');
    expect(own.exit).toBe(EXIT.done);
    const ran = await streams(piped, [dir, '-o', output, '--quiet', '--yes']);
    expect(ran).toMatchObject({
      stderr: `The compile of the project differs from ${path.join(output, 'a.md')}, first at line 1, by changes that the project or a tool made. Compile the project to write them.\n`,
      exit: EXIT.done,
    });
    expect(await draftTitles(dir)).toEqual(['Aleph']);
  });
});

describe('a new file', () => {
  it('has a line for each place where the compile writes other empty lines', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    const file = path.join(output, 'c.md');
    fs.writeFileSync(file, '# C\n\nOne\n\n> A quote\n\n\nTwo\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toContain(
      [
        `${file}: The compile writes no empty line above "> A quote", and the file has 1 empty line there.`,
        `${file}: The compile writes no empty line above "Two", and the file has 2 empty lines there.`,
      ].join('\n'),
    );
  });
});

describe('an uncompile that leaves a file out', () => {
  it('names a new file that came in, whose compile differs', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    fs.writeFileSync(path.join(output, 'c.md'), '---\ntitle: C\n---\n\nGee words');
    const joined = path.join(output, 'd.md');
    fs.writeFileSync(joined, '> One\n\n> Two');
    // A format outside the project can take no style for the front matter.
    const format = path.join(path.dirname(dir), 'Outside.scrformat');
    const own = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
    fs.copyFileSync(own, format);
    const line = ['project', 'uncompile', dir, '-o', output, '--format', format];
    const ran = await scrivTools(...line, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(`${path.join(output, 'c.md')} cannot come in: c.md:`);
    expect(ran.stderr).toContain(
      `The compile of the project differs from ${joined}, first at line`,
    );
  });
});
