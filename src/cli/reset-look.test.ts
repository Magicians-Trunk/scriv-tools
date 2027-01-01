import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { PARA, rtfDocument } from '../../test/rtf-builder.ts';
import type { Tool } from '@magicians/command-line/tool';

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** Project preferences with 20-point default formatting, and Use Project Preferences as given. */
const preferences = (use: string) =>
  `<ProjectPreferences Version="1.0"><UseProjectPreferences>${use}</UseProjectPreferences><TextFormatRTFData><![CDATA[${rtfDocument(String.raw`\fs40 Attributes`)}]]></TextFormatRTFData></ProjectPreferences>`;

// A null look in the item form puts a paragraph back in the look of plain text.
describe('item import of a paragraph whose look is reset', () => {
  it.each([
    ["the project's own look with Use Project Preferences on", 'Yes', String.raw`\f0\fs40 `],
    ['the look of the plain text beside it with that off', 'No', String.raw`\f1\fs30 `],
  ])('gives text with no font and no size %s', async (_, use, look) => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: String.raw`\f1\fs30 plain${PARA}\plain big` }],
    });
    fs.writeFileSync(path.join(dir, 'Settings', 'projectpreferences.xml'), preferences(use));
    const out = path.join(path.dirname(dir), 'Out');
    fs.mkdirSync(out);
    await streams(run.command!, ['item', 'export', dir, 'id:A', '-o', path.join(out, 'a')]);
    const file = path.join(out, 'a.json');
    const form: { paragraphs: object[] }[] = JSON.parse(fs.readFileSync(file, 'utf8'));
    Object.assign(form[0]!.paragraphs[1]!, { look: null });
    fs.writeFileSync(file, JSON.stringify(form));
    await streams(run.command!, ['item', 'import', dir, 'id:A', file]);
    const rtf = fs.readFileSync(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'), 'latin1');
    expect(rtf).toMatch(/\\fonttbl\\f0\S* Helvetica;\\f1\S* Menlo-Regular;/);
    expect(rtf.slice(rtf.indexOf('plain') + 'plain'.length, rtf.indexOf('big'))).toContain(look);
  });
});
