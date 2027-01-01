import * as fs from 'node:fs';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { refused, streams, told } from '../test/cli-streams.ts';
import { STYLES, fixtureOnDisk } from '../test/fixture.ts';
import { PARA } from '../test/rtf-builder.ts';
import { projectDocuments } from './document/document.ts';
import { readParagraphs } from './edit/edit-pieces.ts';
import { findItem, indexBinder } from './project/project.ts';
import type { StructureItem } from './binder/structure.ts';
import { DISK_FOLDER } from '../test/memory-node-fs.ts';
import { diskCalls } from './project/local-files.ts';
import type { Tool } from '@magicians/command-line/tool';
import { heldProject } from '../test/held-fixture.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('./project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./cli/main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./cli/binder.ts');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** What a command writes to stdout and to stderr. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;
/** What a command that asks first, and gets no yes, tells on stderr. */
const asked = (...rawArgs: string[]) => told(run.command!, rawArgs, EXIT.failed);
const stderr = async (...rawArgs: string[]) => (await ran(...rawArgs)).stderr;

/** A path to export to, with no extension. */
const OUT = () => path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out');

/** A project to edit. */
const editing = () =>
  fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: `one${PARA}two`, custom: { place: 'sea' } },
      { id: 'B', title: 'B', text: 'other', custom: { place: 'sea' } },
      { id: 'F', title: 'F', type: 'Folder' },
    ],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });
/** Edits an exported Markdown file, saying `word` in place of "two". */
const edit = (out: string, word: string) =>
  fs.writeFileSync(`${out}.md`, fs.readFileSync(`${out}.md`, 'utf8').replace('two', word));
const compiled = (dir: string) => stdout('project', 'compile', dir, '--quiet-placeholders');

/** What a command says of text that is not in UTF-8. */
const notInUtf8 = (from: string) =>
  `The command can't read ${from}, since it is not in UTF-8. Save the file in UTF-8, then run the command again.`;

describe('scriv-tools, editing', () => {
  it('finds items, with their binder paths', async () => {
    const dir = editing();
    expect(await stdout('item', 'find', dir, 'field:place=sea')).toBe(
      'A\tDraft/A\tA\nB\tDraft/B\tB\n',
    );
  });

  it('finds only the items whose text a text form names, once each', async () => {
    const dir = editing();
    expect(await stdout('item', 'find', dir, 'field:place=sea', 'text:other')).toBe(
      'B\tDraft/B\tB\n',
    );
    expect(await stdout('item', 'find', dir, 'field:place=sea', 'text:o')).toBe(
      'A\tDraft/A\tA\nB\tDraft/B\tB\n',
    );
  });

  it('searches the subdocuments of the items, and the whole project with a text form alone', async () => {
    const dir = fixtureOnDisk({
      items: [
        {
          id: 'F',
          title: 'F',
          type: 'Folder',
          text: 'folder words',
          custom: { place: 'sea' },
          children: [
            { id: 'A', title: 'A', text: 'first page' },
            {
              id: 'B',
              title: 'B',
              text: 'second page',
              children: [{ id: 'C', text: 'deep page' }],
            },
          ],
        },
        { id: 'D', title: 'D', text: 'page outside' },
      ],
      scrivx: (scrivx) => {
        scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
      },
    });
    expect(await stdout('item', 'find', dir, 'field:place=sea', 'text:second')).toBe(
      'B\tDraft/F/B\tB\n',
    );
    expect(await stdout('item', 'find', dir, 'field:place=sea', 'text:page')).toBe(
      'A\tDraft/F/A\tA\nB\tDraft/F/B\tB\nC\tDraft/F/B/deep page\tdeep page\n',
    );
    expect(await stdout('item', 'find', dir, 'text:page')).toBe(
      'A\tDraft/F/A\tA\nB\tDraft/F/B\tB\nC\tDraft/F/B/deep page\tdeep page\nD\tDraft/D\tD\n',
    );
    expect(await stdout('item', 'find', dir, 'field:place=sea')).toBe('F\tDraft/F\tF\n');
  });

  it('exports both forms, and takes an edited Markdown file back', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const edited = fs.readFileSync(`${out}.md`, 'utf8').replace('two', 'second');
    expect(JSON.parse(fs.readFileSync(`${out}.json`, 'utf8'))[0].item).toBe('A');
    fs.writeFileSync(`${out}.md`, edited);
    expect(await stdout('item', 'import', dir, 'id:A', `${out}.md`)).toContain('content.rtf');
    expect(await compiled(dir)).toContain('one\nsecond');
  });

  it('refuses a file that is not in UTF-8, by its path and from stdin', async () => {
    const dir = editing();
    const file = `${OUT()}.md`;
    const bytes = Buffer.from('Café.\n', 'latin1');
    fs.writeFileSync(file, bytes);
    expect(await refused(ran('item', 'import', dir, 'id:A', file))).toContain(notInUtf8(file));
    expect(await refused(ran('item', 'ingest', dir, 'id:F', file))).toContain(notInUtf8(file));
    const withStdin: { readonly stdin: NodeJS.ReadableStream } = process;
    vi.spyOn(withStdin, 'stdin', 'get').mockReturnValue(Readable.from([bytes]));
    expect(await refused(ran('item', 'import', dir, 'id:A', '-'))).toContain(notInUtf8('stdin'));
    expect(await stdout('item', 'find', dir, 'in:F')).toBe('');
  });

  it('stops an ingest where the project changed after its read, and keeps that change', async () => {
    const dir = editing();
    const file = `${OUT()}.md`;
    fs.writeFileSync(file, 'New words.\n');
    const [scrivx] = fs.readdirSync(dir).filter((name) => name.endsWith('.scrivx'));
    const project = path.join(dir, scrivx!);
    const other = fs.readFileSync(project, 'utf8').replace('<Title>B</Title>', '<Title>C</Title>');
    const readFile = diskCalls.readFile.bind(diskCalls);
    const putBack = () => Object.assign(diskCalls, { readFile });
    onTestFinished(() => void putBack());
    Object.assign(diskCalls, {
      readFile: async (...given: unknown[]) => {
        const held: unknown = await Reflect.apply(readFile, diskCalls, given);
        if (given[0] === file) {
          putBack();
          fs.writeFileSync(project, other);
        }
        return held;
      },
    });
    expect(await refused(ran('item', 'ingest', dir, 'id:F', file))).toContain(
      `The command stopped and wrote nothing, since this changed after the command read it: ${project}. Run the command again.`,
    );
    expect(fs.readFileSync(project, 'utf8')).toBe(other);
  });

  it('writes and removes no snapshot through a linked folder that leads out of the project', async () => {
    const dir = editing();
    const date = (await stdout('snapshot', 'take', dir, 'id:A', 'Before')).trim();
    const snapshots = path.join(dir, 'Snapshots');
    const away = path.join(path.dirname(OUT()), 'Snapshots');
    fs.renameSync(snapshots, away);
    fs.symlinkSync(away, snapshots);
    const before = fs.readdirSync(away, { recursive: true });
    const says = `${snapshots} is a link that leads out of ${dir}, to ${fs.realpathSync(away)}, so nothing was written. Remove the link, then try again.`;
    expect(await refused(ran('snapshot', 'take', dir, 'id:A', 'After'))).toContain(says);
    expect(await refused(ran('snapshot', 'delete', dir, 'id:A', date, '--yes'))).toContain(says);
    expect(fs.readdirSync(away, { recursive: true })).toEqual(before);
  });

  it('takes the edited Markdown form from stdin for -', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const edited = fs.readFileSync(`${out}.md`, 'utf8').replace('two', 'second');
    const withStdin: { readonly stdin: NodeJS.ReadableStream } = process;
    vi.spyOn(withStdin, 'stdin', 'get').mockReturnValue(Readable.from([edited]));
    expect(await stdout('item', 'import', dir, 'id:A', '-')).toContain('content.rtf');
    expect(await compiled(dir)).toContain('one\nsecond');
  });

  it("shows each item's compiled text, with the format and author it is given", async () => {
    const dir = editing();
    const out = OUT();
    await stdout(
      'item',
      'export',
      dir,
      'id:A',
      '--output',
      out,
      '--author',
      'Ann',
      '--format',
      'Fixture Format',
    );
    const [document] = JSON.parse(fs.readFileSync(`${out}.json`, 'utf8'));
    expect(document.compiled.pieces.join('')).toContain('one\ntwo');
    expect(fs.readFileSync(`${out}.md`, 'utf8')).toContain('<!-- end of compiled A -->');
  });

  it('refuses an item whose compiled text changed, saving the rest, and fails', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'path:Draft', '--output', out);
    const exported = fs.readFileSync(`${out}.md`, 'utf8');
    const edited = exported
      .replace('two', 'second')
      .replace('one\ntwo', 'one\nchanged')
      .replace('other', 'another');
    fs.writeFileSync(`${out}.md`, edited);
    expect(await refused(ran('item', 'import', dir, 'path:Draft', `${out}.md`))).toContain(
      'The command refused A and wrote nothing for it',
    );
    const compile = await compiled(dir);
    expect(compile).toContain('one\ntwo');
    expect(compile).toContain('another');
  });

  it('with --force, takes an item that changed after the export, writing over that change', async () => {
    const dir = editing();
    const [early, later] = [OUT(), OUT()];
    await stdout('item', 'export', dir, 'id:A', '--output', early);
    await stdout('item', 'export', dir, 'id:A', '--output', later);
    edit(later, 'later');
    await stdout('item', 'import', dir, 'id:A', `${later}.md`);
    edit(early, 'forced');
    expect(await refused(ran('item', 'import', dir, 'id:A', `${early}.md`))).toContain(
      'It changed after',
    );
    const json = await ran('item', 'import', dir, 'id:A', `${early}.md`, '--json');
    expect(json.stderr).toBe('');
    expect(JSON.parse(json.stdout).refused).toEqual([
      { item: 'A', reason: expect.stringContaining('It changed after') },
    ]);
    expect(json.exit).toBe(EXIT.failed);
    expect(await compiled(dir)).toContain('one\nlater');
    expect((await ran('item', 'import', dir, 'id:A', `${early}.md`, '--force')).exit).toBe(
      EXIT.done,
    );
    expect(await compiled(dir)).toContain('one\nforced');
  });

  it('refuses an item whose code fence is tagged, when its format cannot fence the language, and fails', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const exported = fs.readFileSync(`${out}.md`, 'utf8');
    fs.writeFileSync(`${out}.md`, exported.replace('two', '```ts\nlet x;\n```'));
    expect(await refused(ran('item', 'import', dir, 'id:A', `${out}.md`))).toBe(
      'The command refused A and wrote nothing for it: The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. In the compile format, add a line break after ``` in the "Code Block" style\'s prefix, and one before ``` in its suffix.\n',
    );
    expect(await compiled(dir)).toContain('one\ntwo');
  });

  it("takes a code fence's language in as a style of its own, which compile fences with it", async () => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: `one${PARA}two` }],
      format: (format) => {
        delete format.mmd!.codeBlockStyleId;
        const code = format.styles!.find(({ name }) => name === 'Code Block')!;
        Object.assign(code, { prefix: '```\n', suffix: '\n```\n' });
      },
    });
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const exported = fs.readFileSync(`${out}.md`, 'utf8');
    fs.writeFileSync(`${out}.md`, exported.replace('two', '```ts\nlet x;\n```'));
    const imported = await ran('item', 'import', dir, 'id:A', `${out}.md`);
    expect(imported.stdout).toContain('Fixture-Format.scrformat');
    expect(imported.exit).toBe(EXIT.done);
    expect(await compiled(dir)).toContain('```ts\nlet x;\n```');
    const words = '```ts title="x"\nlet x;\n```';
    fs.writeFileSync(`${out}.md`, exported.replace('two', words));
    expect((await ran('item', 'import', dir, 'id:A', `${out}.md`, '--force')).exit).toBe(EXIT.done);
    expect(await compiled(dir)).toContain(words);
  });

  it('takes an edited structured file back', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const [document] = JSON.parse(fs.readFileSync(`${out}.json`, 'utf8'));
    document.paragraphs[1].text = [{ text: 'second' }];
    fs.writeFileSync(`${out}.json`, JSON.stringify([document]));
    await stdout('item', 'import', dir, 'id:A', `${out}.json`);
    expect(await compiled(dir)).toContain('one\nsecond');
  });

  it('exports and imports a part of a document', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', 'text:two', '--output', out);
    const part = fs.readFileSync(`${out}.md`, 'utf8');
    expect(part).toMatch(/^<!-- item A [0-9a-f]{64} -->\n\ntwo\n\n<!-- compiled A /);
    fs.writeFileSync(`${out}.md`, part.replace('two', 'second'));
    await stdout('item', 'import', dir, 'id:A', 'text:two', `${out}.md`);
    expect(await compiled(dir)).toContain('one\nsecond');
  });

  it('import reads the last argument as its file, after a text form', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', 'text:one', '--output', out);
    fs.writeFileSync(`${out}.md`, fs.readFileSync(`${out}.md`, 'utf8').replace('one', 'first'));
    await stdout('item', 'import', dir, 'id:A', 'text:one', `${out}.md`);
    expect(await compiled(dir)).toContain('first\ntwo');
  });

  it('ingest renames nothing with --dry-run, and gives the new paths in its JSON', async () => {
    const dir = editing();
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-'));
    fs.writeFileSync(path.join(folder, 'New.md'), 'ingested\n');
    const planned: unknown = JSON.parse(
      await stdout('item', 'ingest', dir, 'id:F', folder, '--dry-run', '--json'),
    );
    expect(planned).toMatchObject({
      dryRun: true,
      renamed: [expect.stringContaining(path.join(folder, 'New ['))],
    });
    expect(fs.readdirSync(folder)).toEqual(['New.md']);
    expect(findItem(indexBinder((await heldProject(dir)).binder), 'F').children).toHaveLength(0);
    expect(await stdout('item', 'ingest', dir, 'id:F', folder, '--quiet')).toBe('');
    const made = findItem(indexBinder((await heldProject(dir)).binder), 'F').children[0]!;
    expect(fs.readdirSync(folder)).toEqual([`New [${made.id}].md`]);
  });

  it('exports and imports by the stylesheet, whatever the format maps headings and code to', async () => {
    const text = `<$Scr_H::1><$Scr_Ps::0>Top${PARA}<!$Scr_H::1><!$Scr_Ps::0>two`;
    const items = [{ id: 'A', title: 'A', text, styles: [STYLES.heading] }];
    const plain = fixtureOnDisk({ items });
    const demoted = fixtureOnDisk({
      items,
      format: (format) => {
        for (const style of format.styles ?? []) {
          if (style.name === 'Heading 1') {
            style.prefix = '## ';
          }
        }
        Object.assign(format.mmd ?? {}, {
          codeSpanId: 'F-MARKED',
          blockQuoteStyleId: 'F-MARKED',
        });
      },
    });
    const exported = async (dir: string) => {
      const out = OUT();
      await stdout('item', 'export', dir, 'id:A', '--output', out);
      const [markdown = ''] = fs.readFileSync(`${out}.md`, 'utf8').split('<!-- compiled');
      return { out, markdown };
    };
    expect(await compiled(demoted)).toContain('## Top');
    const one = await exported(plain);
    const other = await exported(demoted);
    expect(other.markdown.replaceAll(other.out, one.out)).toBe(one.markdown);
    expect(other.markdown).toContain('# Top');
    const edited = fs
      .readFileSync(`${other.out}.md`, 'utf8')
      .replace('two', 'two\n\n> said `code`');
    fs.writeFileSync(`${other.out}.md`, edited);
    await stdout('item', 'import', demoted, 'id:A', `${other.out}.md`);
    const held = await heldProject(demoted);
    const read = readParagraphs(
      held,
      await projectDocuments(held.dir, held.files).promises.text('A'),
    );
    expect(read.map(({ style }) => style)).toEqual(['Heading 1', undefined, 'Block Quote']);
    expect(read.at(-1)?.text.at(-1)).toMatchObject({ style: 'Code Span' });
  });

  it("takes a mapping for a role, in place of Scrivener's name for it", async () => {
    const dir = editing();
    const out = OUT();
    const file = `${out}.mapping.json`;
    fs.writeFileSync(file, JSON.stringify({ quote: 'Heading 1' }));
    await stdout('item', 'export', dir, 'id:A', '--output', out, '--mapping', file);
    const exported = fs.readFileSync(`${out}.md`, 'utf8');
    fs.writeFileSync(`${out}.md`, exported.replace('two', 'two\n\n> Deep'));
    await stdout('item', 'import', dir, 'id:A', `${out}.md`, '--mapping', file);
    expect(await compiled(dir)).toContain('# Deep');
  });

  it('writes nothing when a change cannot be made, and says why', async () => {
    const dir = editing();
    const out = OUT();
    await stdout('item', 'export', dir, 'id:A', '--output', out);
    const edited = fs.readFileSync(`${out}.md`, 'utf8').replaceAll(' A ', ' Z ');
    fs.writeFileSync(`${out}.md`, edited.replace('two', 'second'));
    expect(await refused(ran('item', 'import', dir, 'id:A', `${out}.md`))).toContain('not read: Z');
    expect(await compiled(dir)).toContain('one\ntwo');
  });

  it('adds, moves and trashes', async () => {
    const dir = editing();
    const id = (await stdout('item', 'add', dir, 'id:F', '--title', 'New')).trim();
    await stdout('item', 'add', dir, 'id:F', '--folder', '--title', 'Sub', '--index', '0');
    await stdout('item', 'move', dir, 'id:B', '--to', 'id:F');
    await stdout('item', 'trash', dir, `id:${id}`);
    const items: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    const [draft, trash] = items;
    const folder = draft!.children.find(({ id: each }) => each === 'F');
    expect(folder?.children.map(({ title }) => title)).toEqual(['Sub', 'B']);
    expect(trash?.children.map(({ title }) => title)).toEqual(['New']);
  });

  it('deletes an item in the Trash for good, then empties the Trash, listing the files removed', async () => {
    const dir = editing();
    const data = (id: string) => path.join(dir, 'Files', 'Data', id);
    await stdout('item', 'trash', dir, 'id:A');
    await stdout('item', 'trash', dir, 'id:B');
    const deleted = (await stdout('item', 'delete', dir, 'id:A', '--yes')).split('\n');
    expect(deleted).toContain(path.join(dir, 'Fixture.scrivx'));
    expect(deleted).toContain(`removed ${path.join(data('A'), 'content.rtf')}`);
    expect(fs.existsSync(data('A'))).toBe(false);
    expect(fs.existsSync(data('B'))).toBe(true);
    expect(await stdout('trash', 'empty', dir, '--yes')).toContain(
      `removed ${path.join(data('B'), 'content.rtf')}\n`,
    );
    expect(fs.existsSync(data('B'))).toBe(false);
    const [, trash]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    expect(trash?.children).toEqual([]);
  });

  it('prints only the first items of the binder with --limit, and says how many it left out', async () => {
    const dir = editing();
    const all: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    const ids = (items: StructureItem[]): string[] =>
      items.flatMap(({ id, children }) => [id, ...ids(children)]);
    const total = ids(all).length;
    const limited = await ran('binder', 'show', dir, '--limit', '2');
    const items: StructureItem[] = JSON.parse(limited.stdout);
    expect(ids(items)).toEqual(ids(all).slice(0, 2));
    expect(items[0]!.children.map(({ id }) => id)).toEqual(['A']);
    expect(limited.stderr).toBe(
      `The command printed 2 of ${total} items. Give a larger --limit to print more.\n`,
    );
    expect(await ran('binder', 'show', dir, '--limit', String(total))).toEqual({
      stdout: `${JSON.stringify(all, null, 2)}\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(await told(run.command!, ['binder', 'show', dir, '--limit', 'two'])).toContain(
      '--limit takes a whole number, from 0.',
    );
  });

  it('deletes nothing without a yes, and says how to go ahead', async () => {
    const dir = editing();
    await stdout('item', 'trash', dir, 'id:A');
    expect(await asked('item', 'delete', dir, 'id:A')).toContain(
      'Nothing changed, because there is no terminal for the question. To go ahead, run the command again with --yes.',
    );
    expect(await asked('trash', 'empty', dir, '--no-input')).toContain(
      'Nothing changed, because --no-input turns off the question.',
    );
    const [, trash]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    expect(trash?.children.map(({ id }) => id)).toEqual(['A']);
  });

  it('deletes only what is in the Trash', async () => {
    const dir = editing();
    expect(await refused(ran('item', 'delete', dir, 'id:A', '--yes'))).toContain(
      '"A" is not in the Trash',
    );
    expect((await heldProject(dir)).binder[0]!.children.map(({ id }) => id)).toContain('A');
  });

  it('sets and clears a field, and finds by it', async () => {
    const dir = editing();
    await stdout('item', 'set', dir, 'id:A', '--field', 'place', '--value', 'land');
    await stdout('item', 'set', dir, 'id:B', '--field', 'place');
    expect(await stdout('item', 'find', dir, 'field:place=land')).toContain('A\t');
  });

  it('changes all of an item, and only what it is given', async () => {
    const dir = editing();
    await stdout(
      'item',
      'set',
      dir,
      'id:A',
      '--title',
      'Renamed',
      '--synopsis',
      'short',
      '--notes',
      'noted',
      '--label',
      'Blue',
      '--status',
      'Done',
      '--section',
      'Heading',
      '--compile',
      'no',
    );
    const held = await heldProject(dir);
    const item = findItem(indexBinder(held.binder), 'A');
    expect(item).toMatchObject({ title: 'Renamed', metadata: { labelId: '1', statusId: '2' } });
    expect(item.metadata?.includeInCompile).toBe(false);
    const documents = projectDocuments(held.dir, held.files);
    expect(await documents.promises.synopsis('A')).toBe('short');
    expect((await documents.promises.text('A', 'notes')).paragraphs).toHaveLength(1);
    await stdout('item', 'set', dir, 'id:A', '--compile', 'yes');
    expect(findItem(indexBinder((await heldProject(dir)).binder), 'A').title).toBe('Renamed');
    expect(await told(run.command!, ['item', 'set', dir, 'id:A', '--compile', 'maybe'])).toContain(
      'yes or no',
    );
  });

  it("exports the documents' own text, whatever stops the compile", async () => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      format: (format) => {
        format.transformations!.outlineIndent!.state = 'On';
      },
    });
    const out = OUT();
    expect(await stderr('item', 'export', dir, 'id:A', '--output', out)).toContain(
      'The files do not show compiled text: Unsupported',
    );
    expect(fs.readFileSync(`${out}.md`, 'utf8')).toMatch(
      /^<!-- item A [0-9a-f]{64} -->\n\none\n\n<!-- compiled A: none, as the compile stops -->\n\n<!-- exported [0-9a-f]{64} -->\n$/,
    );
  });

  it('writes images beside a compile, and says when it has nowhere to', async () => {
    const image = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'shot.png');
    fs.writeFileSync(image, 'bytes');
    const text = `\\{$SCRImageLink[w:1;h:1]=${image}\\}`;
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] });
    const out = `${OUT()}.md`;
    await stdout('project', 'compile', dir, '--quiet-placeholders', '--output', out);
    const shot = path.join(path.dirname(out), 'shot.png');
    expect(fs.readFileSync(shot, 'utf8')).toBe('bytes');
    expect(await stderr('project', 'compile', dir, '--quiet-placeholders')).toContain('--output');
    expect(
      await told(run.command!, ['project', 'compile', dir, '--quiet-placeholders', '-o', '-']),
    ).toContain(
      '-o - writes one file to stdout, but this compile writes 2 files: its text and its images. Give a path to --output.',
    );
  });

  it('stops an export on an image that the disk does not let it read', async () => {
    const image = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'locked.png');
    fs.writeFileSync(image, 'bytes');
    const text = `\\{$SCRImageLink[w:1;h:1]=${image}\\}`;
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] });
    const denied = Object.assign(new Error(`EACCES: permission denied, open '${image}'`), {
      code: 'EACCES',
      syscall: 'open',
      path: image,
    });
    const readFile = diskCalls.readFile.bind(diskCalls);
    vi.spyOn(diskCalls, 'readFile').mockImplementation((file, options) =>
      file === image ? Promise.reject(denied) : readFile(file, options),
    );
    const stopped = await refused(
      streams(run.command!, ['item', 'export', dir, 'id:A', '-o', OUT()]),
      EXIT.denied,
    );
    expect(stopped).toContain(`You do not have permission to use ${image}.`);
  });

  it('takes Markdown in, shows the other files, and takes snapshots', async () => {
    const dir = editing();
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-'));
    fs.writeFileSync(path.join(folder, 'New.md'), 'ingested\n');
    const printed = (await stdout('item', 'ingest', dir, 'id:F', folder)).trim().split('\n');
    const made = findItem(indexBinder((await heldProject(dir)).binder), 'F').children[0]!;
    const named = path.join(folder, `New [${made.id}].md`);
    expect(printed.at(-1)).toBe(named);
    expect(fs.readdirSync(folder)).toEqual([path.basename(named)]);
    expect(await compiled(dir)).toContain('ingested');
    fs.writeFileSync(named, 'changed\n');
    await stdout('item', 'ingest', dir, 'id:F', folder);
    expect(findItem(indexBinder((await heldProject(dir)).binder), 'F').children).toHaveLength(1);
    expect(await compiled(dir)).toContain('changed');
    fs.writeFileSync(named, '***\n');
    expect(await refused(ran('item', 'ingest', dir, 'id:F', folder))).toContain('has no place');
    expect(fs.readdirSync(folder)).toEqual([path.basename(named)]);
    fs.writeFileSync(path.join(dir, 'Files', 'version.txt'), '23');
    fs.writeFileSync(path.join(dir, 'Files', 'Data', 'docs.checksum'), 'a/content.rtf=1');
    const files: unknown = JSON.parse(await stdout('project', 'files', dir));
    expect(files).toMatchObject({ version: 23 });
    expect(await stdout('project', 'files', dir)).toContain('a/content.rtf');
    const taken: unknown = JSON.parse(
      await stdout('snapshot', 'take', dir, 'id:A', 'Before', '--json'),
    );
    expect(taken).toMatchObject({ snapshot: { title: 'Before' }, dryRun: false });
    const next: unknown = JSON.parse(
      await stdout('snapshot', 'take', dir, 'id:A', 'After', '--json'),
    );
    expect(next).toMatchObject({ snapshot: { title: 'After' } });
    expect(await stdout('snapshot', 'list', dir, 'id:A')).toContain('Before');
  });

  it('passes on what a save warns of', async () => {
    const dir = editing();
    fs.writeFileSync(path.join(dir, 'Files', 'user.lock'), '');
    expect(await stderr('item', 'trash', dir, 'id:B')).toContain(
      'Scrivener may have this project open, and could save over changes made here.',
    );
  });

  it("reads an item's notes, and the text of a snapshot by its date", async () => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello', notes: `first${PARA}second` }],
    });
    expect(await stdout('item', 'read', dir, 'id:A', '--notes')).toBe('first\nsecond\n');
    const date = (await stdout('snapshot', 'take', dir, 'id:A', 'Before')).trim();
    expect(await stdout('snapshot', 'read', dir, 'id:A', date)).toContain('Hello');
  });

  it('adds an untitled text at the top of the binder, which takes no selector', async () => {
    const dir = editing();
    const id = (await stdout('item', 'add', dir, '--top')).trim();
    expect((await heldProject(dir)).binder[0]).toMatchObject({ id, title: '' });
  });

  it('makes an item the one Scrivener opens the project on', async () => {
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-show-'));
    const dir = (await stdout('project', 'new', 'Shown', '--folder', folder)).trim();
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    const id = (await stdout('item', 'add', dir, `id:${draft!.id}`)).trim();
    const planned = await ran('item', 'show', dir, `id:${id}`, '--dry-run', '--json');
    expect(JSON.parse(planned.stdout)).toMatchObject({ dryRun: true, removed: [], warnings: [] });
    expect(JSON.parse(await stdout('project', 'files', dir))).not.toMatchObject({ recents: [id] });
    const written = (await stdout('item', 'show', dir, `id:${id}`)).trim().split('\n');
    expect(JSON.parse(planned.stdout).written).toEqual(written);
    expect(written.length).toBeGreaterThan(0);
    for (const file of written) {
      expect(file.startsWith(dir)).toBe(true);
      expect(fs.existsSync(file)).toBe(true);
    }
    expect(await stdout('item', 'show', dir, `id:${id}`)).toBe('');
    const files: unknown = JSON.parse(await stdout('project', 'files', dir));
    expect(files).toMatchObject({ recents: [id], uiState: { binder: { selection: [id] } } });
  });

  it("prints the compile panel's choices, and changes those a file holds", async () => {
    const dir = editing();
    const choices = () => stdout('project', 'choices', dir).then((printed) => JSON.parse(printed));
    expect(await choices()).toMatchObject({ removeFootnotes: true, projectTitle: 'Fixture' });
    const file = `${OUT()}.json`;
    fs.writeFileSync(file, JSON.stringify({ removeFootnotes: false }));
    await stdout('project', 'choices', dir, '--set', file);
    expect(await choices()).toMatchObject({ removeFootnotes: false, projectTitle: 'Fixture' });
  });
});
