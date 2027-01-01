import { describe, expect, it } from 'vite-plus/test';
import { blank, ingested } from '../../test/ingested-folder.ts';
import { listFormats, readFormatFile } from '../compile/compile-format.ts';
import { setDesign } from '../compile/format-edit.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { keepFileLines } from '../project/folder-lines.ts';
import { textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { formatChangesSince } from './format-since.ts';

const FILE = '/memory/GitHub.scrformat';
const CODE = '# One\n\n```ts\nconst a = 1;\n```\n\n```sh\nls\n```\n\n* a\n* b\n\n> said\n';

const gitHubOf = async (project: Project) =>
  (await listFormats(project)).find(({ name }) => name === 'GitHub')!;

/** The GitHub format of a project that an import of a folder made, and its file from before that. */
async function imported() {
  const held = await blank({ 'a.md': CODE });
  const before = await openInMemory(held.dir, held.files);
  const bytes = await held.files.promises.readFile((await gitHubOf(before)).file);
  await saveProject(before, { formats: [await keepFileLines(before)] });
  await ingested(held);
  const project = await openInMemory(held.dir, held.files);
  const format = await gitHubOf(project);
  const { promises } = memoryFiles([[FILE, bytes]]);
  return { project, format, since: () => formatChangesSince(project, format, FILE, promises) };
}

describe('formatChangesSince in a project from a folder', () => {
  it("counts neither the import's settings nor its styles for code in a language", async () => {
    const { format, since } = await imported();
    const names = readFormatDesign(format).styles.map(({ name }) => name);
    expect(names.filter((name) => /ts|sh/.test(name)).length).toBeGreaterThan(1);
    expect(await since()).toBeUndefined();
  });

  it('gives only what a person changed after the import', async () => {
    const { project, format, since } = await imported();
    setDesign(project, format, { removeSmartPunctuation: true });
    expect(await since()).toEqual({
      name: 'GitHub',
      changes: [
        expect.objectContaining({
          kind: 'format',
          fields: [{ field: 'removeSmartPunctuation', was: false, now: true }],
        }),
      ],
    });
  });

  it('names no change where only a part that no window edits differs', async () => {
    const { format, since } = await imported();
    format.model.plainText = { extension: 'text' };
    expect(await since()).toEqual({ name: 'GitHub', changes: [] });
  });
});

/** Scrivener's own spelling of what our formats say: each part as ours writes it, then as it does. */
const SPELLED = [
  [/\\cocoartf2822/g, '\\cocoartf2908'],
  [/\\fnil\\fcharset0 Menlo/g, '\\fswiss\\fcharset0 Menlo'],
  [
    /(\{\\colortbl;\\red255\\green255\\blue255;)\}/g,
    '$1\\red0\\green0\\blue0;}\n{\\*\\expandedcolortbl;;}',
  ],
  [/\\cf0 /g, '\\cf2 \\expnd0\\expndtw0\\kerning0 '],
  [/<InternalLinkColor>0.0 0.0 1.0</, '<InternalLinkColor>0.0 0.0 0.998199<'],
  [
    /<\/EBookSettings>/,
    '<ScriptSettings HasScriptFormatting="No"><![CDATA[.action {}]]></ScriptSettings>$&',
  ],
  [
    /(<Layout Name="Text Only"[^>]*>\s*<Include [^>]*>)/,
    '$1<Prefix AfterTitle="No"><![CDATA[{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;}\n\\pard\n\\f0\\fs24 }]]></Prefix>',
  ],
] as const;

/** What a person changed of a new project's format since the file that `respell` makes of it. */
async function sinceSpelled(name: string, respell: (text: string) => string) {
  const { dir, files } = await blank({});
  const project = await openInMemory(dir, files);
  const format = (await listFormats(project)).find((each) => each.name === name)!;
  const text = await files.promises.readFile(format.file, 'utf8');
  const { promises } = memoryFiles([[FILE, textBytes(text)]]);
  const theirs = '/memory/Theirs.scrformat';
  const spelled = memoryFiles([[theirs, textBytes(respell(text))]]);
  const found = await readFormatFile(theirs, spelled.promises);
  return await formatChangesSince(project, found, FILE, promises);
}

const spelledByScrivener = (text: string) =>
  SPELLED.reduce((spelled, [ours, theirs]) => spelled.replace(ours, theirs), text);

/** A format's file with no PDF settings, ebook settings or samples. */
const without = (text: string) =>
  text
    .replace(/<PrintPDF[\s\S]*?<\/PrintPDF>/, '')
    .replaceAll(/<Formatting [\s\S]*?<\/Formatting>/g, '')
    .replace(/<EBookSettings>[\s\S]*<\/EBookSettings>/, '');

describe('formatChangesSince of a format that another program wrote', () => {
  it.each(['Default', 'GitHub', 'MultiMarkdown'])(
    'counts nothing that only the file of %s shows',
    async (name) => {
      expect(await sinceSpelled(name, spelledByScrivener)).toBeUndefined();
    },
  );

  it.each([
    ['the size of a sample', (text: string) => text.replace('\\fs26 ', '\\fs30 ')],
    ['the color of a sample', (text: string) => text.replace('\\cf0 ', '\\cf1 ')],
    [
      'the spacing of a sample',
      (text: string) => text.replace('\\cf0 ', '\\cf0 \\expnd2\\expndtw10 '),
    ],
    [
      'the line spacing of a sample',
      (text: string) => text.replace('\\partightenfactor0', '\\partightenfactor20'),
    ],
    [
      'the text before a section',
      (text: string) =>
        text.replace(
          /<Layout Name="Text Only"[^>]*>\s*<Include [^>]*>/,
          '$&<Prefix AfterTitle="No"><![CDATA[{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;}\n\\pard\n\\f0\\fs24 Hi}]]></Prefix>',
        ),
    ],
    [
      'a link color',
      (text: string) =>
        text.replace('0.0 0.0 1.0</InternalLinkColor>', '1.0 0.0 0.0</InternalLinkColor>'),
    ],
  ])('counts a change of %s', async (_, change) => {
    expect(await sinceSpelled('GitHub', change)).toMatchObject({ name: 'GitHub' });
  });

  it('compares a format with no PDF settings, ebook settings or samples', async () => {
    expect(await sinceSpelled('GitHub', without)).toMatchObject({ name: 'GitHub' });
  });
});
