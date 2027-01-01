/** An ingest and an uncompile whose order keeps a record of the files, as that of a `.grimspec` does. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { committed, edit, FILED, scrivTools } from '../../test/committed-files.ts';
import { terminalBack } from '../../test/typed-terminal.ts';
import { flatten } from '../project/project.ts';
import { textRecord } from '../both-sides/text-parts.ts';
import { NO_RECORDS } from '../both-sides/text-records.ts';
import type { TextRecord, TextRecords } from '../both-sides/text-records.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { openProject } from '../project/open-project.ts';
import { saveProject } from '../project/save.ts';
import { orderWith } from '../../test/compile-orders.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { runItemIngest } from './text.ts';
import { runProjectUncompile } from './uncompile.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

afterEach(() => {
  terminalBack();
  vi.restoreAllMocks();
});

/** A command's run: its exit code, and what it wrote. */
async function told(running: () => Promise<number>) {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const written = (spy: typeof out) => spy.mock.calls.map(([chunk]) => String(chunk)).join('');
  const exit = await running();
  const said = { exit, stdout: written(out), stderr: written(err) };
  out.mockRestore();
  err.mockRestore();
  return said;
}

/** A committed project with two compiled files, and the record of them. */
async function recorded(
  more: Partial<TextRecord> = {},
  fixture: NonNullable<Parameters<typeof committed>[1]>['fixture'] = {},
) {
  const { dir, output } = await committed(FILED, { filed: true, fixture });
  const file = path.join(output, 'a.md');
  const textOf = (id: string) => path.join(dir, 'Files/Data', id, 'content.rtf');
  /** Writes the text of an item, as a person does. */
  const write = (id: string, ...paragraphs: string[]) =>
    fs.writeFileSync(textOf(id), `{\\rtf1\\ansi ${paragraphs.join('\\par\n')}}`);
  const words = (id: string) => fs.readFileSync(textOf(id), 'utf8');
  /** The record of the first file with this text, or with the text that it has now. */
  const recordOf = (
    text = fs.readFileSync(file, 'utf8'),
    written: TextRecords['written'] = {},
  ): TextRecords => ({
    files: { 'a.md': { text: textRecord('a.md', text), at: Number.MAX_VALUE, ...more } },
    written,
  });
  return { dir, output, file, write, words, recordOf };
}

/** A text with the lines that a tool after Write puts around it. */
const tooled = (text: string) => `By a tool.\n\n${text}\n\nBy a tool again.\n`;

/** Uncompiles by a record, and gives what the order hears. */
async function uncompiled(
  { dir, output }: { dir: string; output: string },
  last: TextRecords | undefined,
  more: { side?: string[]; 'dry-run'?: boolean; json?: boolean } = {},
  reads: Partial<OrderReader> = {},
) {
  const heard: Parameters<NonNullable<OrderReader['takesIn']>>[] = [];
  const order: OrderReader = {
    ...SCRIVENER_ORDER_READER,
    ...reads,
    ...(last && { lastTexts: async () => last }),
    takesIn: async (...taken) => {
      heard.push(taken);
      return async () => {};
    },
  };
  const args = { project: dir, output, fix: [], side: [], 'no-input': true, ...more };
  return { ...(await told(() => runProjectUncompile(args, order))), heard };
}

describe('project uncompile with a record', () => {
  it('knows the item of a line that a tool after Write puts in', async () => {
    const made = await recorded();
    const text = fs.readFileSync(made.file, 'utf8');
    const last = made.recordOf(tooled(text), { A: Infinity });
    fs.writeFileSync(made.file, tooled(text).replace('First words', 'Theirs'));
    const whole: OrderReader['whole'] = async (_, files) => ({
      texts: new Map(files.map(({ file, text: own }) => [file, tooled(own)])),
      made: new Map(),
    });
    const { stderr } = await uncompiled(made, last, {}, { whole });
    expect(stderr).toContain('Something wrote the item since then too');
  });

  it('takes a file that is as the record has it for one with no change', async () => {
    const made = await recorded();
    edit(made.file, 'First words', 'Compiled');
    const before = made.words('A');
    const { exit, heard } = await uncompiled(made, made.recordOf());
    expect(exit).toBe(EXIT.done);
    expect(made.words('A')).toBe(before);
    expect(heard).toEqual([[[], new Map()]]);
  });

  it('takes a change of the file in, and gives what the record then keeps', async () => {
    const made = await recorded();
    const last = made.recordOf();
    edit(made.file, 'First words', 'Theirs');
    const { exit, heard } = await uncompiled(made, last);
    expect(exit).toBe(EXIT.done);
    expect(made.words('A')).toContain('Theirs');
    const now = textRecord('a.md', fs.readFileSync(made.file, 'utf8'));
    expect(heard).toMatchObject([[[{ file: 'a.md' }], new Map([['a.md', now]])]]);
  });

  it('asks where the project may have a text of before, and leaves the file out of the whole ones', async () => {
    const made = await recorded();
    const last = made.recordOf(
      fs.readFileSync(made.file, 'utf8').replace('First words', 'Compiled'),
    );
    edit(made.file, 'First words', 'Theirs');
    const dry = await uncompiled(made, last, { 'dry-run': true });
    expect(dry.exit).toBe(EXIT.failed);
    const { exit, stderr, heard } = await uncompiled(made, last);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('So the project keeps its text there.');
    expect(heard[0]![0]).toEqual([]);
    expect([...heard[0]![1].keys()]).toEqual(['a.md']);
    const id = /--side (\w+)=file/.exec(stderr)![1]!;
    expect((await uncompiled(made, last, { side: [`${id}=file`] })).exit).toBe(EXIT.done);
    expect(made.words('A')).toContain('Theirs');
  });

  it('leaves a place to its own comparison where the project changed since the commit', async () => {
    const made = await recorded();
    const last = made.recordOf(
      fs.readFileSync(made.file, 'utf8').replace('First words', 'Compiled'),
    );
    made.write('A', 'Ours');
    edit(made.file, 'First words', 'Theirs');
    const { exit, stderr } = await uncompiled(made, last);
    expect(exit).toBe(EXIT.conflict);
    expect(stderr).not.toContain('To choose');
  });

  it('goes by the record in a compile that keeps curly punctuation', async () => {
    const curly = {
      format: (format: Scrformat) => void (format.transformations!.removeSmartPunctuation = false),
    };
    const made = await recorded({}, curly);
    const last = made.recordOf(fs.readFileSync(made.file, 'utf8').replace('First words', 'Old'));
    edit(made.file, 'First words', 'Theirs');
    expect((await uncompiled(made, last)).exit).toBe(EXIT.failed);
  });

  it('asks where something wrote the item since, and names it where the item has another change', async () => {
    const made = await recorded();
    const last = made.recordOf(undefined, { A: Infinity });
    edit(made.file, 'First words', 'Theirs');
    const { exit, stderr } = await uncompiled(made, last);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('Something wrote the item since then too');
  });

  it.each([
    ['goes by the commit where it changed both sides', ['A'], EXIT.done, 'Theirs'],
    ['asks where a save ended with no record', 'all' as const, EXIT.failed, 'First words'],
  ])('%s', async (_, unsure, ends, text) => {
    const made = await recorded({ unsure });
    const last = made.recordOf(fs.readFileSync(made.file, 'utf8').replace('First words', 'Old'));
    edit(made.file, 'First words', 'Theirs');
    expect((await uncompiled(made, last)).exit).toBe(ends);
    expect(made.words('A')).toContain(text);
  });

  it('asks nothing of an item that the project no longer has, or of a file that is gone', async () => {
    const made = await recorded();
    const last = made.recordOf(undefined, { A: Infinity });
    const project = await openProject(made.dir);
    flatten(project.binder)
      .find(({ type }) => type === 'DraftFolder')!
      .children.shift();
    await saveProject(project);
    edit(made.file, 'First words', 'Theirs');
    expect((await uncompiled(made, last, { 'dry-run': true })).stderr).not.toContain('To choose');
    fs.rmSync(made.file);
    expect((await uncompiled(made, last, { 'dry-run': true })).stderr).not.toContain('To choose');
  });

  it('says of a file that it came in with no difference, in a second run before the commit', async () => {
    const made = await recorded();
    edit(made.file, 'First words', 'Theirs');
    expect((await uncompiled(made, NO_RECORDS)).exit).toBe(EXIT.done);
    expect(await uncompiled(made, made.recordOf())).toMatchObject({ stderr: '', exit: EXIT.done });
    made.write('A', 'Ours');
    const { stderr } = await uncompiled(made, made.recordOf());
    expect(stderr).toContain('by changes that the project or a tool made');
  });

  it('starts no record of a file of which a change stays out', async () => {
    const made = await recorded();
    // The heading and the text of a page that both change can come from no item.
    fs.writeFileSync(made.file, 'Theirs\n\nMore\n\n<div>\nraw\n</div>\n');
    const { exit, heard } = await uncompiled(made, NO_RECORDS);
    expect(exit).not.toBe(EXIT.done);
    expect(heard.flatMap(([, texts]) => [...texts.keys()])).toEqual([]);
  });

  it('goes by the commit alone where nothing keeps a record, or it has no such file', async () => {
    for (const last of [undefined, NO_RECORDS]) {
      const made = await recorded();
      edit(made.file, 'First words', 'Theirs');
      expect((await uncompiled(made, last)).exit).toBe(EXIT.done);
      expect(made.words('A')).toContain('Theirs');
    }
  });
});

/** The settings of the Source step. */
const SETTINGS: SourceSettings = { rules: {}, field: 'targetfile' };

const byRules: OrderReader['source'] = async () => SETTINGS;

/** Changes one paragraph in the project and another in its file, with a record of an item that something wrote. */
async function changedOnBoth(made: Awaited<ReturnType<typeof recorded>>): Promise<TextRecords> {
  const compiled = async (...paragraphs: string[]) => {
    made.write('A', ...paragraphs);
    await scrivTools('project', 'compile', made.dir, '-o', made.output);
  };
  await compiled('First words', 'Middle', 'More');
  const last = made.recordOf(undefined, { A: Infinity });
  await compiled('First words', 'Middle', 'World');
  edit(made.file, 'World', 'More');
  edit(made.file, 'First words', 'Theirs');
  return last;
}

/** Ingests by a record, and gives what the order hears of the texts. */
async function ingested(
  { dir, output }: { dir: string; output: string },
  last: TextRecords | undefined,
  more: {
    side?: string[];
    field?: string;
    path?: string;
    'dry-run'?: boolean;
    json?: boolean;
    quiet?: boolean;
    'no-input'?: boolean;
  } = {},
  source: OrderReader['source'] = async () => undefined,
) {
  const beforeSave = vi.fn<NonNullable<OrderReader['beforeSave']>>(async () => {});
  const order: OrderReader = {
    ...SCRIVENER_ORDER_READER,
    source,
    ...(source === byRules && {
      ordered: async (model) => ({
        ...model,
        order: await orderWith(model, SETTINGS),
      }),
    }),
    beforeSave,
    ...(last && { lastTexts: async () => last }),
  };
  const args = {
    project: dir,
    selector: ['id:A'],
    path: output,
    reading: [],
    side: [],
    'no-input': true,
    ...more,
  };
  const ran = await told(() => runItemIngest(args, order));
  return { ...ran, texts: beforeSave.mock.lastCall?.[3] };
}

/** A project whose files hold the text of each item alone. */
async function plain(more: Partial<TextRecord> = {}) {
  const made = await recorded(more);
  fs.writeFileSync(made.file, 'First words\n');
  fs.writeFileSync(path.join(made.output, 'b.md'), 'Bee words\n');
  return made;
}

describe('item ingest with a record', () => {
  it('keeps by the rules each block that both share where a place stays open', async () => {
    const made = await recorded();
    const last = made.recordOf();
    made.write('A', 'Ours', 'World');
    edit(made.file, 'First words', 'Theirs');
    const { exit, stderr, texts } = await ingested(made, last, {}, byRules);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('So the project keeps its text there.');
    expect([...texts!.records.keys()]).toEqual(['a.md', 'b.md']);
    expect(texts!.records.get('a.md')).not.toBe(
      textRecord('a.md', fs.readFileSync(made.file, 'utf8')),
    );
  });

  it('names by the rules an item that something wrote since, and that takes a change', async () => {
    const made = await recorded();
    const last = await changedOnBoth(made);
    const { stderr } = await ingested(made, last, {}, byRules);
    expect(stderr).toContain('"Alpha" [A] takes a change of the file, and something wrote');
  });

  const byField = { field: 'targetfile' };

  it('takes the whole text of a file in by its field, names the item and gives its record', async () => {
    const made = await plain();
    edit(made.file, 'First words', 'Theirs');
    const { exit, stderr, texts } = await ingested(made, undefined, byField);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain(
      'a.md: "Alpha" [A] takes the text of the file in the place of its own',
    );
    expect(stderr).not.toContain('[B]');
    expect(made.words('A')).toContain('Theirs');
    expect(fs.readdirSync(path.join(made.dir, 'Snapshots'))).toContain('A.snapshots');
    expect(texts!.records.size).toBe(0);
  });

  it.each<[string, Partial<TextRecord>, boolean, string]>([
    ['the file alone changed', {}, false, 'Theirs'],
    ['both changed', {}, true, 'First words'],
    ['the record proves nothing', { unsure: 'all' }, false, 'First words'],
  ])('settles a whole item where %s', async (_, more, isWritten, text) => {
    const made = await plain(more);
    const last = made.recordOf(undefined, isWritten ? { A: Infinity } : {});
    edit(made.file, 'First words', 'Theirs');
    const { exit, stderr, texts } = await ingested(made, last, byField);
    expect(made.words('A')).toContain(text);
    const isOpen = text !== 'Theirs';
    expect(exit).toBe(isOpen ? EXIT.failed : EXIT.done);
    expect(stderr.includes('To choose')).toBe(isOpen);
    expect(texts!.records.has('a.md')).toBe(!isOpen);
  });

  it('takes the side of a whole item that the command line gives', async () => {
    const made = await plain();
    edit(made.file, 'First words', 'Theirs');
    const dry = { ...byField, 'dry-run': true };
    expect((await ingested(made, NO_RECORDS, dry)).exit).toBe(EXIT.failed);
    const kept = await ingested(made, NO_RECORDS, { ...byField, side: ['all=project'] });
    expect(kept.exit).toBe(EXIT.done);
    expect(made.words('A')).toContain('First words');
    expect((await ingested(made, NO_RECORDS, { ...byField, side: ['all=file'] })).exit).toBe(
      EXIT.done,
    );
    expect(made.words('A')).toContain('Theirs');
  });

  it('leaves an item alone whose file is as the record has it', async () => {
    const made = await plain();
    made.write('A', 'Ours');
    const { exit, stderr } = await ingested(made, made.recordOf(), byField);
    expect(exit).toBe(EXIT.done);
    expect(stderr).toContain('a.md: the project has changes since');
    expect(made.words('A')).toContain('Ours');
  });

  it('compiles again for the record of a file of which a change stays out', async () => {
    const made = await recorded();
    fs.appendFileSync(made.file, '\n<div>\nraw\n</div>\n');
    const { texts } = await ingested(made, made.recordOf('First words\n'), {}, byRules);
    expect(texts!.records.get('a.md')).toBeDefined();
  });

  it('names in the JSON each place that stays open, and each item that something wrote since', async () => {
    const made = await recorded();
    const last = await changedOnBoth(made);
    const json = { json: true, 'no-input': false };
    const { stdout } = await ingested(made, last, json, byRules);
    expect(JSON.parse(stdout)).toMatchObject({
      writtenSince: [{ file: 'a.md', item: { id: 'A' } }],
    });
    const open = await ingested(made, NO_RECORDS, json, byRules);
    expect(JSON.parse(open.stdout).sides).toMatchObject([{ file: 'a.md', cause: 'unknown' }]);
  });

  it('leaves alone an item whose words are the file\u2019s, and names no snapshot of it', async () => {
    const made = await plain();
    made.write('A', 'First words');
    const { exit, stderr } = await ingested(made, NO_RECORDS, byField);
    expect(exit).toBe(EXIT.done);
    expect(stderr).not.toContain('[A]');
  });

  it('gives the record of a new file by the name that the ingest gives it', async () => {
    const made = await plain();
    const folder = path.join(path.dirname(made.dir), 'new');
    fs.mkdirSync(path.join(folder, 'part'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'part/one.md'), 'One.\n');
    fs.writeFileSync(path.join(folder, 'top.md'), 'Top.\n');
    const { texts } = await ingested(made, NO_RECORDS, { path: folder, quiet: true });
    const names = [...texts!.records.keys()];
    expect(names).toHaveLength(2);
    expect(names.filter((name) => fs.existsSync(path.join(folder, name)))).toEqual(names);
  });
});
