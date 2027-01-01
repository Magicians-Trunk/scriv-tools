import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ItemSpec } from '../../test/binder-items.ts';
import { committed, edit, FILED } from '../../test/committed-files.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { withTargetFile } from '../../test/compile-project.ts';
import { initRepo, scratchFolder } from '../../test/disk-repos.ts';
import { diskCalls } from '../project/local-files.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { readModel } from '../project/model.ts';
import { openProject } from '../project/open-project.ts';
import { stepOutput } from '../steps/step-output.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { CompileTarget, OrderReader } from '../compile/order-reader.ts';
import { checkItemIngest, runItemIngest } from './text.ts';
import { runProjectUncompile } from './uncompile.ts';
import { runProjectCompile } from './whole.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** Where the compiles of these tests go, and what they print. */
let out = '';
let printed = '';

beforeEach(() => {
  out = path.join(scratchFolder('scriv-order'), 'out.md');
  printed = '';
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((text) => {
      printed += String(text);
      return true;
    });
  }
});

const HELLO: ItemSpec[] = [{ id: 'A', title: 'A', text: 'Hello' }];
const project = () => fixtureOnDisk({ items: HELLO });

/** An order whose compile runs tools, and what the command asked of it. */
function withTools() {
  const asked: { target?: CompileTarget; files: string[]; printed?: string } = { files: [] };
  const order: OrderReader = {
    ...SCRIVENER_ORDER_READER,
    ordered: () => Promise.reject(new Error('The tools gave the order.')),
    compile: async (model, _options, target) => {
      asked.target = target;
      return {
        model,
        beforePrint: async () => {
          asked.printed = printed;
        },
        finish: async (files) => {
          asked.files = files.map(({ file }) => file);
          return [{ file: `${out}.tool`, content: 'by a tool' }];
        },
      };
    },
  };
  return { order, asked };
}

/** An order whose tools leave a project of these items. */
async function leaving(items: ItemSpec[]): Promise<OrderReader> {
  const { order } = withTools();
  const model = await readModel(await openProject(fixtureOnDisk({ items })));
  return { ...order, compile: async (_model, ...rest) => await order.compile!(model, ...rest) };
}

describe('a compile whose order runs tools', () => {
  it('gives the compiled files to the tools, and writes none itself', async () => {
    const { order, asked } = withTools();
    const exit = await runProjectCompile({ project: project(), output: out, json: true }, order);
    expect(exit).toBe(EXIT.done);
    const write = expect.any(Function);
    expect(asked).toEqual({ target: { output: out, writesNothing: false, write }, files: [out] });
    expect(fs.existsSync(out)).toBe(false);
    expect(JSON.parse(printed)).toEqual(stepOutput({ written: [`${out}.tool`] }));
  });

  it('takes the documents that a tool adds to an empty project', async () => {
    const dir = fixtureOnDisk({ items: [] });
    expect(await runProjectCompile({ project: dir }, await leaving(HELLO))).toBe(EXIT.done);
    expect(printed).toContain('Hello');
  });

  it('stops where a tool leaves nothing to compile', async () => {
    const running = runProjectCompile({ project: project() }, await leaving([]));
    await expect(running).rejects.toThrow('There is nothing to compile.');
  });

  it('names the field that the files go by to the tools', async () => {
    const { order, asked } = withTools();
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello', custom: { targetfile: 'a.md' } }],
      scrivx: withTargetFile,
    });
    await runProjectCompile({ project: dir, output: out }, order);
    expect(asked).toEqual({
      target: {
        output: out,
        field: 'targetfile',
        writesNothing: false,
        write: expect.any(Function),
      },
      files: [path.join(out, 'a.md')],
    });
  });

  it('gives the tools a write that leaves the files that the order does not let it write', async () => {
    const { order, asked } = withTools();
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello', custom: { targetfile: 'a.md' } }],
      scrivx: withTargetFile,
    });
    const line = { project: dir, output: out };
    await runProjectCompile(line, { ...order, mayWrite: async () => false });
    const file = path.join(out, 'a.md');
    expect(await asked.target!.write!({ file, content: 'Hello' }, [file])).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('compares the files as the tools left them with --check', async () => {
    await initRepo(path.dirname(out));
    const { order, asked } = withTools();
    const exit = await runProjectCompile({ project: project(), output: out, check: true }, order);
    expect(exit).toBe(EXIT.difference);
    expect(asked.target).toEqual({ output: out, writesNothing: true });
    expect(printed).toContain(`${out}.tool is different from the compile`);
  });

  it('ends at the render for a compile to stdout', async () => {
    const { order, asked } = withTools();
    expect(await runProjectCompile({ project: project() }, order)).toBe(EXIT.done);
    expect(asked).toEqual({ target: { writesNothing: true }, files: [], printed: '' });
    expect(printed).toContain('Hello');
  });

  it('prints nothing to stdout where the tools stop the print', async () => {
    const { order } = withTools();
    const stops: OrderReader = {
      ...order,
      compile: async (...given) => ({
        ...(await order.compile!(...given))!,
        beforePrint: () => Promise.reject(new Error('A stop came.')),
      }),
    };
    await expect(runProjectCompile({ project: project() }, stops)).rejects.toThrow('A stop came.');
    expect(printed).toBe('');
  });

  it('runs no tool for a command line that it refuses', async () => {
    const { order, asked } = withTools();
    const dir = project();
    await expect(runProjectCompile({ project: dir, check: true }, order)).rejects.toThrow(
      '--field and --check need --output',
    );
    await expect(
      runProjectCompile({ project: dir, output: out, field: 'none' }, order),
    ).rejects.toThrow('There is no custom field with the ID "none".');
    expect(asked.target).toBeUndefined();
  });

  it('tells the order what it wrote to many files, and prints what the order removed', async () => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello', custom: { targetfile: 'a.md' } }],
      scrivx: withTargetFile,
    });
    const page = path.join(out, 'a.md');
    const wrote: string[] = [];
    const settles: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      afterWrite: async (_model, files, target, warn) => {
        expect(target).toEqual({
          output: path.resolve(out),
          toFolder: true,
          writesNothing: false,
          refused: [],
          compiled: [page],
        });
        wrote.push(...files.filter(({ file }) => fs.existsSync(file)).map(({ file }) => file));
        warn('One stays.');
        return ['/old.md'];
      },
    };
    await runProjectCompile({ project: dir, output: out, json: true }, settles);
    expect(wrote).toEqual([page]);
    expect(JSON.parse(printed)).toEqual(
      stepOutput({ written: [page], removed: ['/old.md'], warnings: [{ message: 'One stays.' }] }),
    );
  });

  it('tells the order which files an uncompile takes in, before the save and after it', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    edit(path.join(output, 'a.md'), 'First words', 'Other words');
    const textOf = () =>
      fs.readFileSync(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'), 'latin1');
    const heard: string[] = [];
    const hears: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      takesIn: async (files) => {
        heard.push(...files.map(({ file }) => path.basename(file)));
        expect(textOf()).toContain('First');
        return async () => {
          heard.push('saved');
          expect(textOf()).toContain('Other');
        };
      },
    };
    const line = { project: dir, output, fix: [], side: [] };
    await runProjectUncompile({ ...line, 'dry-run': true }, hears);
    expect(heard).toEqual([]);
    await runProjectUncompile(line, hears);
    expect(heard).toEqual(['a.md', 'saved']);
  });

  it('writes only the files that the order lets it, also in a compile to one file', async () => {
    const dir = fixtureOnDisk({
      items: [
        { id: 'A', title: 'A', text: 'Hello', custom: { targetfile: 'a.md' } },
        { id: 'B', title: 'B', text: 'There', custom: { targetfile: 'b.md' } },
      ],
      scrivx: withTargetFile,
    });
    const asked: string[] = [];
    const guards: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      mayWrite: async ({ file }) => {
        asked.push(path.basename(file));
        return file.endsWith('b.md');
      },
    };
    const line = { project: dir, output: out, json: true };
    const written = [path.join(out, 'b.md')];
    await runProjectCompile({ ...line, 'dry-run': true }, guards);
    expect(JSON.parse(printed)).toEqual(stepOutput({ written, dryRun: true }));
    expect(fs.existsSync(out)).toBe(false);
    await runProjectCompile(line, guards);
    expect(fs.readdirSync(out)).toEqual(['b.md']);
    expect(asked).toEqual(['a.md', 'b.md', 'a.md', 'b.md']);
    const one = { project: dir, 'one-file': true };
    await runProjectCompile({ ...one, output: path.join(out, 'c.md') }, guards);
    expect(asked.at(-1)).toBe('c.md');
    expect(fs.readdirSync(out)).toEqual(['b.md']);
    await runProjectCompile(one, guards);
    expect(asked).toHaveLength(5);
  });

  it('goes on after a file that the system refuses, names it at the end, and fails', async () => {
    const dir = fixtureOnDisk({
      items: ['a', 'b', 'c'].map((name) => ({
        id: name.toUpperCase(),
        title: name,
        text: name,
        custom: { targetfile: `${name}.md` },
      })),
      scrivx: withTargetFile,
    });
    const rename = diskCalls.rename.bind(diskCalls);
    const refusing = vi.spyOn(diskCalls, 'rename').mockImplementation(async (from, to) => {
      if (to.endsWith('b.md')) {
        throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
      }
      await rename(from, to);
    });
    const heard: (readonly string[])[] = [];
    const order: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      afterWrite: async (_model, _files, { refused }) => {
        heard.push(refused);
        return [];
      },
    };
    const line = { project: dir, output: out };
    const why = `${path.join(out, 'b.md')}: the file system did not write this file: EBUSY: resource busy`;
    expect(await runProjectCompile(line, order)).toBe(EXIT.failed);
    expect(fs.readdirSync(out)).toEqual(['a.md', 'c.md']);
    expect(printed).toContain(why);
    expect(heard).toEqual([[path.join(out, 'b.md')]]);
    printed = '';
    expect(await runProjectCompile({ ...line, json: true }, order)).toBe(EXIT.failed);
    expect(JSON.parse(printed)).toEqual(
      stepOutput({
        written: ['a.md', 'c.md'].map((file) => path.join(out, file)),
        warnings: [{ message: why }],
      }),
    );
    refusing.mockRestore();
    expect(await runProjectCompile(line, order)).toBe(EXIT.done);
  });

  it('writes the files itself where the order runs no tool', async () => {
    const order = { ...SCRIVENER_ORDER_READER, compile: async () => undefined };
    await runProjectCompile({ project: project(), output: out }, order);
    expect(fs.readFileSync(out, 'utf8')).toContain('Hello');
  });
});

/** A project, with a new Markdown file to take in under its item, and the titles that it has saved. */
function toIngest() {
  const dir = project();
  const file = path.join(path.dirname(out), 'New.md');
  fs.writeFileSync(file, 'Words.\n');
  const args = { project: dir, selector: ['id:A'], path: file, reading: [], side: [] };
  const titles = async () => flatten((await openProject(dir)).binder).map(({ title }) => title);
  return { args, titles };
}

describe('an ingest whose order looks at the project before the save', () => {
  it('gives the project as the save leaves it, in memory, and then saves it', async () => {
    const { args, titles } = toIngest();
    const seen: unknown[] = [];
    const beforeSave: OrderReader['beforeSave'] = async ({ dir, files, fileSystem }) => {
      const copy = await openInMemory(dir, files);
      seen.push(
        fileSystem,
        flatten(copy.binder).map(({ title }) => title),
        await titles(),
      );
    };
    expect(await runItemIngest(args, { ...SCRIVENER_ORDER_READER, beforeSave })).toBe(EXIT.done);
    expect(seen).toEqual([undefined, ['Draft', 'A', 'New'], ['Draft', 'A']]);
    expect(await titles()).toEqual(['Draft', 'A', 'New']);
  });

  it('gives the files that came in, by their paths from the folder, or from the one of a file', async () => {
    const { args } = toIngest();
    const beforeSave = vi.fn<NonNullable<OrderReader['beforeSave']>>(async () => {});
    const order = { ...SCRIVENER_ORDER_READER, beforeSave };
    const cameIn = () => beforeSave.mock.lastCall![1];
    await runItemIngest(args, order);
    expect(cameIn()).toEqual(['New.md']);
    const folder = path.join(path.dirname(out), 'chapters');
    fs.mkdirSync(path.join(folder, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'sub', 'One.md'), 'One.\n');
    await runItemIngest({ ...args, path: folder }, order);
    expect(cameIn()).toEqual(['sub/One.md']);
  });

  it('saves nothing and renames nothing on an error, and does not look with --dry-run', async () => {
    const { args, titles } = toIngest();
    const order: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      beforeSave: () => Promise.reject(new Error('It differs.')),
    };
    await expect(runItemIngest(args, order)).rejects.toThrow('It differs.');
    expect(await titles()).toEqual(['Draft', 'A']);
    expect(fs.existsSync(args.path)).toBe(true);
    expect(await runItemIngest({ ...args, 'dry-run': true }, order)).toBe(EXIT.done);
  });
});

describe('checkItemIngest', () => {
  it('stops on a selector or a field that the project does not have', async () => {
    const { args } = toIngest();
    const order = SCRIVENER_ORDER_READER;
    await expect(checkItemIngest({ ...args, selector: ['id:NONE'] }, order)).rejects.toThrow(
      'NONE',
    );
    await expect(checkItemIngest({ ...args, field: 'none' }, order)).rejects.toThrow(
      'There is no custom field with the ID "none".',
    );
    const read = await checkItemIngest(args, order);
    expect(read.project.dir).toBe(args.project);
  });
});
