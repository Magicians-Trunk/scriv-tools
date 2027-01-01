import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { kept, made, settle } from '../../test/typed-projects.ts';
import { readFormatFile, writeFormat } from '../compile/compile-format.ts';
import { openProject } from '../project/open-project.ts';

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

/** Runs scriv-tools with `rawArgs`. */
const scrivTools = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** Runs scriv-tools, which must do all that it was told to, and gives what it said on stderr. */
async function said(...rawArgs: string[]): Promise<string> {
  const { exit, stderr } = await scrivTools(...rawArgs);
  expect([exit, exit === EXIT.done ? '' : stderr]).toEqual([EXIT.done, '']);
  return stderr;
}

/** A project with its own format and a format of each of these names, with the types of each. */
async function withFormats(own: string[], others: Record<string, string[]>) {
  const { dir } = await made(own);
  const ids: Record<string, string> = { 'Fixture Format': 'FMT' };
  for (const [name, types] of Object.entries(others)) {
    await said('format', 'copy', dir, 'Fixture Format', name);
    const file = path.join(dir, 'Settings', 'Compile Formats', `${name}.scrformat`);
    const format = await readFormatFile(file, (await openProject(dir)).files.promises);
    format.model.supportedTypes = types;
    fs.writeFileSync(file, writeFormat(format));
    ids[name] = format.id;
  }
  await settle(dir, (settings) => {
    settings.currentFileType = 'mmd';
    settings.lastUsedFormats = { mmd: 'FMT' };
  });
  return { dir, ids };
}

/** What a command says where a compile with no `--format` uses the last format for MultiMarkdown. */
const alsoKeeps = (name: string, type: string) =>
  `The project also keeps a last format for MultiMarkdown (.md), which a command takes where you give no --format. To compile with "${name}", give --file-type ${type}.`;

describe('format use', () => {
  it('says that a plain compile still uses the last format for MultiMarkdown', async () => {
    const { dir, ids } = await withFormats(['mmd'], { Basic: ['mmd', 'mmd-latex'] });
    const use = ['format', 'use', dir, 'Basic'];
    expect(await said(...use, '--file-type', 'mmd-latex')).toContain(
      alsoKeeps('Basic', 'mmd-latex'),
    );
    expect(await kept(dir)).toEqual({
      currentFileType: 'mmd-latex',
      lastUsedFormats: { mmd: 'FMT', 'mmd-latex': ids.Basic },
    });
    expect(await said(...use)).not.toContain('--file-type');
    expect((await kept(dir)).lastUsedFormats.mmd).toBe(ids.Basic);
  });

  it('says that a plain compile writes MultiMarkdown where the format has it', async () => {
    const { dir } = await withFormats(['mmd', 'mmd-latex'], {});
    await settle(dir, (settings) => void (settings.lastUsedFormats = {}));
    expect(
      await said('format', 'use', dir, 'Fixture Format', '--file-type', 'mmd-latex'),
    ).toContain(
      'The compile format "Fixture Format" has MultiMarkdown (.md), which a command writes where you give no --file-type. To compile for mmd-latex (MultiMarkdown > LaTeX (.tex)), give --file-type mmd-latex.',
    );
  });

  it.each([['txt'], ['pdf']])('names itself on a format for %s alone', async (type) => {
    const { dir } = await withFormats(['mmd'], { Print: [type] });
    const { exit, stderr } = await scrivTools('format', 'use', dir, 'Print');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('format "Print" compiles to no Markdown file type');
    expect(stderr).toContain('Give `scriv-tools format use` a format that compiles');
    const compiled = await scrivTools('project', 'compile', dir, '--format', 'Print');
    expect(compiled.stderr).toContain('Give `scriv-tools project compile` a format that compiles');
  });
});

describe('format copy', () => {
  it('says that a plain compile still uses the last format for MultiMarkdown', async () => {
    const { dir } = await withFormats(['mmd'], { Tex: ['mmd-latex'] });
    const copied = await said('format', 'copy', dir, 'Tex', 'Tex 2');
    expect(copied).toContain(alsoKeeps('Tex 2', 'mmd-latex'));
    expect((await kept(dir)).currentFileType).toBe('mmd-latex');
    expect(await said('format', 'copy', dir, 'Fixture Format', 'Again')).not.toContain(
      '--file-type',
    );
  });

  it.each([['txt'], ['pdf']])('says that a copy of a format for %s is not used', async (type) => {
    const { dir } = await withFormats(['mmd'], { Print: [type] });
    expect(await said('format', 'copy', dir, 'Print', 'Print 2')).toContain(
      'The copy "Print 2" is not the format that the project compiles with, since it compiles to no Markdown file type.',
    );
    expect(await kept(dir)).toEqual({ currentFileType: 'mmd', lastUsedFormats: { mmd: 'FMT' } });
  });
});

/** Deletes the fixture's own format from a project. */
const deleted = (dir: string) => said('format', 'delete', dir, 'Fixture Format', '--yes');

describe('format delete of the last format for MultiMarkdown', () => {
  it('leaves the last format of another type, which the next compile uses', async () => {
    const { dir, ids } = await withFormats(['mmd'], { Tex: ['mmd-latex'] });
    await settle(dir, (settings) => void (settings.lastUsedFormats['mmd-latex'] = ids.Tex!));
    await deleted(dir);
    expect(await kept(dir)).toEqual({
      currentFileType: 'mmd-latex',
      lastUsedFormats: { 'mmd-latex': ids.Tex },
    });
    await said('project', 'compile', dir);
  });

  it('makes a format for Markdown that is left the last one', async () => {
    const { dir, ids } = await withFormats(['mmd'], {
      Print: ['pdf'],
      Tex: ['mmd-latex', 'mmd-pdf'],
    });
    await deleted(dir);
    expect(await kept(dir)).toEqual({
      currentFileType: 'mmd-latex',
      lastUsedFormats: { 'mmd-latex': ids.Tex },
    });
    await said('project', 'compile', dir);
  });

  it('keeps the current type where the project has a last format for it', async () => {
    const { dir, ids } = await withFormats(['mmd', 'mmd-latex'], { Tex: ['mmd-latex'] });
    await settle(dir, (settings) => {
      settings.currentFileType = 'mmd-latex';
      settings.lastUsedFormats = { mmd: 'FMT', 'mmd-latex': ids.Tex!, pdf: 'FMT' };
    });
    await deleted(dir);
    expect(await kept(dir)).toEqual({
      currentFileType: 'mmd-latex',
      lastUsedFormats: { 'mmd-latex': ids.Tex, pdf: 'FMT' },
    });
  });

  it('gives a way out where no format for Markdown is left, and item copy still works', async () => {
    const { dir } = await withFormats(['mmd'], { Print: ['pdf'] });
    await deleted(dir);
    for (const [line, form] of [
      [['project', 'compile', dir], '--format'],
      [['format', 'show', dir], 'FORMAT'],
      [['format', 'set', dir, '--pandoc', 'yes'], 'FORMAT'],
      [['format', 'export', dir, '-o', `${dir}/../x.scrformat`], 'FORMAT'],
    ] as const) {
      const { exit, stderr } = await scrivTools(...line);
      expect(exit).toBe(EXIT.notFound);
      expect(stderr).toContain(
        `Give a format, or bring one in with \`scriv-tools format import\`.\n\n  ${form}  The compile format, by its name, file name or path.`,
      );
    }
    const { dir: from } = await made(['mmd']);
    await said('item', 'copy', from, 'id:A', dir, '--to', 'id:DRAFT');
  });
});
