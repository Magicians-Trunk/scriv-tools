import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Tool } from '@magicians/command-line/tool';
import { listFormats, readFormatFile, writeFormat } from '../compile/compile-format.ts';
import { writeScrformat } from '../compile/scrformat.ts';
import { resetFormat } from '../compile/format-files.ts';
import { textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { diskCalls } from '../project/local-files.ts';
import { openProject } from '../project/open-project.ts';
import { saveProject } from '../project/save.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { dir, FORMAT, format, newProjectEachTest, shown } from '../../test/format-commands.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

newProjectEachTest(() => run.command!);

/** The same format in another spelling that XML allows, as some that Scrivener ships have. */
const otherSpelling = (xml: string) =>
  xml
    .replace('encoding="UTF-8"?>', 'encoding="UTF-8" standalone="no"?>')
    .replaceAll(/<(\w+)([^<>]*)\/>/gu, '<$1$2></$1>')
    .replaceAll(/<!\[CDATA\[([^<>&\]\n]*)\]\]>/gu, '$1');

let file: string;
let before: string;

beforeEach(async () => {
  ({ file } = await shown());
  const xml = fs.readFileSync(file, 'utf8');
  before = otherSpelling(xml);
  fs.writeFileSync(file, before);
});

/** The format as it was, with one line of it changed. The line must be there once. */
function withLine(was: string, now: string): string {
  const lines = before.split('\n');
  const at = lines.findIndex((line) => line.trim() === was);
  expect(lines.filter((line) => line.trim() === was)).toHaveLength(1);
  return lines.with(at, lines[at]!.replace(was, now)).join('\n');
}

/** Each element of a list in a format's file, from the end of the line before it. */
const blocks = (xml: string, name: 'Layout' | 'Style') =>
  xml.match(new RegExp(`\\n *<${name} Name=.*?</${name}>`, 'gsu'))!;

describe('a write of a compile format in another spelling', () => {
  it('changes the lines of the setting alone, in `format layout`', async () => {
    await format('layout', dir, 'Text Only', '--title-prefix', 'On ');
    before = otherSpelling(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, before);
    await format('layout', dir, 'Text Only', '--title-prefix', 'Off ');
    expect(fs.readFileSync(file, 'utf8')).toBe(
      withLine('<Prefix>On </Prefix>', '<Prefix><![CDATA[Off ]]></Prefix>'),
    );
  });

  it('changes the lines of the setting alone, in `format set`', async () => {
    const { design } = await shown();
    expect(design.usePandocSyntax).toBe(true);
    const given = path.join(path.dirname(dir), 'design.json');
    fs.writeFileSync(given, JSON.stringify({ usePandocSyntax: false }));
    await format('set', dir, '--design', given);
    expect(fs.readFileSync(file, 'utf8')).toBe(
      withLine('<UsePandocSyntax>Yes</UsePandocSyntax>', '<UsePandocSyntax>No</UsePandocSyntax>'),
    );
  });

  it('changes the name and ID alone, in a copy and in an import', async () => {
    await format('copy', dir, FORMAT, 'Copy');
    const exported = path.join(path.dirname(dir), 'Site.scrformat');
    await format('export', dir, FORMAT, '-o', exported);
    expect(fs.readFileSync(exported, 'utf8')).toBe(before);
    await format('import', dir, exported, '--name', 'Site');
    for (const name of ['Copy', 'Site']) {
      const at = path.join(path.dirname(file), `${name}.scrformat`);
      const { id } = await readFormatFile(at);
      const [, open] = before.split('\n');
      expect(id).not.toBe((await readFormatFile(file)).id);
      expect(fs.readFileSync(at, 'utf8')).toBe(
        withLine(open!, `<CompileFormat Name="${name}" ID="${id}">`),
      );
    }
  });

  it('writes nothing in a save that changes nothing, whatever text the format came from', async () => {
    const project = await openProject(dir);
    const [found] = await listFormats(project);
    expect(writeScrformat(found!.model)).not.toBe(before);
    expect(writeFormat(found!)).toBe(before);
    fs.writeFileSync(file, `${before}\n`);
    const { written } = await saveProject(project, { formats: [found!] });
    expect(written).not.toContain(file);
    expect(fs.readFileSync(file, 'utf8')).toBe(`${before}\n`);
  });

  it('keeps the spelling of the project’s own format in a reset to a file of the same design', async () => {
    const project = await openProject(dir);
    const [found] = await listFormats(project);
    const design = path.join(path.dirname(dir), 'Design.scrformat');
    fs.writeFileSync(design, before.replace(/ID="[^"]+"/u, 'ID="OTHER"'));
    expect((await readFormatFile(design)).id).toBe('OTHER');
    expect(writeFormat(await resetFormat(project, found!, design, diskCalls))).toBe(before);
  });

  it('changes the lines of several lists at once in a format that Scrivener wrote', async () => {
    const from = path.join(path.sep, 'memory', 'MultiMarkdown.scrformat');
    const { dir: fixture, held } = heldFixture('scrivener-sitting/sitting-1.scriv');
    const xml = new TextDecoder().decode(
      await held().promises.readFile(
        path.join(fixture, 'Settings', 'Compile Formats', 'MultiMarkdown.scrformat'),
      ),
    );
    const read = async (text: string) =>
      await readFormatFile(from, memoryFiles([[from, textBytes(text)]]).promises);
    const found = await read(xml);
    expect(writeFormat(found)).toBe(xml);
    const { sectionLayouts, styles } = found.model;
    const [moved] = sectionLayouts.splice(1, 1);
    sectionLayouts.splice(3, 0, moved!);
    sectionLayouts.pop();
    styles!.shift();
    const now = writeFormat(found);
    const layouts = blocks(xml, 'Layout');
    const [style] = blocks(xml, 'Style');
    const rest = xml
      .replace(layouts[1]!, '')
      .replace(layouts[3]!, `${layouts[3]}${layouts[1]}`)
      .replace(layouts.at(-1)!, '')
      .replace(style, '');
    expect(now).toBe(rest);
    expect((await read(now)).model).toEqual(found.model);
  });

  it('keeps a byte order mark and a numeric character reference', async () => {
    const given = `\u{feff}${before.replace(`Name="${FORMAT}"`, 'Name="Caf&#233; &#x41;"')}`;
    fs.writeFileSync(file, given);
    const found = await readFormatFile(file);
    expect(found.name).toBe('Café A');
    expect(writeFormat(found)).toBe(given);
    // A write of the tag itself keeps what the references stand for.
    found.model.id = 'OTHER';
    const [, was] = given.split('\n');
    const now = writeFormat(found);
    expect(now).toBe(given.replace(was!, '<CompileFormat Name="Café A" ID="OTHER">'));
    fs.writeFileSync(file, now);
    expect((await readFormatFile(file)).model).toEqual(found.model);
  });
});
