/** What item import says of a part of the .json file that is not of its kind. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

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
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./binder.ts');
});

/** Imports the .json file of an export with these keys put in a part of it. */
async function imported(part: 'item' | 'paragraph' | 'piece', keys: Record<string, unknown>) {
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  const out = path.join(scratchFolder('json-pieces'), 'a');
  await streams(run.command!, ['item', 'export', dir, 'id:A', '-o', out]);
  const items = JSON.parse(fs.readFileSync(`${out}.json`, 'utf8'));
  const [paragraph] = items[0].paragraphs;
  Object.assign({ item: items[0], paragraph, piece: paragraph.text[0] }[part], keys);
  fs.writeFileSync(`${out}.json`, JSON.stringify(items));
  const done = await streams(run.command!, ['item', 'import', dir, 'id:A', `${out}.json`]);
  const text = fs.readFileSync(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'), 'utf8');
  return { ...done, text };
}

describe('item import of a .json file', () => {
  it('says how to write a link that is plain text, and where it is', async () => {
    const { stderr, exit } = await imported('piece', { link: 'https://site.example' });
    expect(stderr).toContain('a link is {"kind": "address", "address": "https://example.com"}');
    expect(stderr).toContain('at [0].paragraphs[0].text[0].link');
    expect(exit).toBe(EXIT.failed);
  });

  it('takes a link as the message writes one', async () => {
    const link = { kind: 'address', address: 'https://site.example' };
    const { text, exit } = await imported('piece', { link });
    expect(exit).toBe(EXIT.done);
    expect(text).toContain('HYPERLINK "https://site.example"');
  });

  const PARTS = {
    item: ['item', 'seal', 'paragraphs', 'compiled'],
    paragraph: [
      'text',
      'style',
      'level',
      'list',
      'cell',
      'layout',
      'alignment',
      'spaceBefore',
      'spaceAfter',
      'look',
      'keepWithNext',
    ],
    piece: [
      'text',
      'style',
      'link',
      'bold',
      'italic',
      'underline',
      'strike',
      'script',
      'note',
      'links',
      'placeholder',
      'size',
      'data',
      'key',
    ],
  } as const;
  const cases = (['item', 'paragraph', 'piece'] as const).flatMap((part) =>
    PARTS[part].map((key) => [part, key] as const),
  );

  it.each(cases)('names the place of a wrong %s %s, and changes nothing', async (part, key) => {
    for (const wrong of [['x'], { x: 1 }]) {
      const { stderr, exit, text } = await imported(part, { [key]: wrong });
      expect(stderr).toContain('does not hold the items of an export. Correct each place below:');
      expect(stderr).toMatch(new RegExp(String.raw`at \[0\][^\n]*\.${key}\b`));
      expect(stderr).not.toContain('This is a bug');
      expect(exit).toBe(EXIT.failed);
      expect(text).toContain('one');
    }
  });

  it.each([
    ['piece', { size: { width: 'wide', height: 2 } }, 'size.width'],
    ['piece', { links: [{ start: 0, end: 1, link: 'x' }] }, 'links[0].link'],
    ['paragraph', { list: { ordered: 'yes', level: 0 } }, 'list.ordered'],
    ['paragraph', { cell: { table: 0, row: 0, column: 'a', part: 0 } }, 'cell.column'],
    ['paragraph', { layout: { width: 1, borders: { top: 'thick' } } }, 'layout.borders.top'],
  ] as const)('names the place inside a part: %s %j', async (part, keys, place) => {
    const { stderr, exit } = await imported(part, keys);
    expect(stderr).toContain(`.${place}`);
    expect(exit).toBe(EXIT.failed);
  });
});
