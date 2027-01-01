import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { saveProject } from '../project/save.ts';
import { setCompileChoices } from '../compile/compile-choices.ts';
import type { StructureItem } from '../binder/structure.ts';
import {
  stdout,
  FORMAT,
  dir,
  shown,
  format,
  formatRan,
  compiled,
  formats,
  newProjectEachTest,
} from '../../test/format-commands.ts';
import type { Tool } from '@magicians/command-line/tool';
import { openProject } from '../project/open-project.ts';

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

/** The page's Markdown written again and taken in, then the compile. */
async function ingest(markdown: string) {
  const source = path.join(dir, '..', 'source');
  const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
  // The first intake named the folder and the page by their items' IDs.
  const [guide] = draft!.children;
  const page = path.join(source, `Guide [${guide!.id}]`, `Page [${guide!.children[0]!.id}].md`);
  fs.writeFileSync(page, markdown);
  await stdout('item', 'ingest', dir, `id:${draft!.id}`, source);
  return compiled();
}

describe('a new project', () => {
  it('compiles to Markdown as a repository shows it', async () => {
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });
});

describe('a list taken in from Markdown', () => {
  it("is in the project's list styles, so its items compile line after line", async () => {
    expect(
      await ingest('# Page\n\nBody\n\n* one\n* two\n\nMiddle\n\n1. first\n2. second\n\nEnd\n'),
    ).toBe('# Guide\n\n# Page\n\nBody\n\n* one\n* two\n\nMiddle\n\n1. first\n2. second\n\nEnd\n');
  });

  it('changes style with its kind of list, and leaves the style when it is a list no more', async () => {
    await ingest('# Page\n\nBody\n\n* one\n* two\n\nEnd\n');
    expect(await ingest('# Page\n\nBody\n\n1. one\n2. two!\n\nEnd\n')).toBe(
      '# Guide\n\n# Page\n\nBody\n\n1. one\n2. two!\n\nEnd\n',
    );
    expect(await ingest('# Page\n\nBody\n\none\n\n1. two\n\nEnd\n')).toBe(
      '# Guide\n\n# Page\n\nBody\n\none\n\n1. two\n\nEnd\n',
    );
  });
});

describe('format metadata', () => {
  it("sets, changes and removes a key of the project's metadata, and clears it", async () => {
    await format('set', dir, '--project-metadata', 'yes');
    await format('metadata', dir, '--key', 'Title', '--value', '<$projecttitle>');
    await format('metadata', dir, '--key', 'Version', '--value', '1');
    await format('metadata', dir, '--key', 'Title', '--value', 'Guides');
    expect(await compiled()).toMatch(/^---\ntitle: Guides {2}\nversion: 1\n---\n\n# Guide/);
    await format('metadata', dir, '--key', 'Title');
    await format('metadata', dir, '--key', 'Absent');
    expect(await compiled()).toMatch(/^---\nversion: 1\n---\n\n# Guide/);
    await format('metadata', dir, '--clear', '--yes', '--key', 'Author', '--value', 'A');
    expect(await compiled()).toMatch(/^---\nauthor: A\n---\n\n# Guide/);
    await format('metadata', dir, '--clear', '--yes');
    expect(await compiled()).toMatch(/^# Guide/);
    expect(await told(run.command!, ['format', 'metadata', dir])).toContain(
      'Give --key or --clear.',
    );
  });
});

describe('format show', () => {
  it("prints a format's design, where it is kept, and each section type's layout", async () => {
    const { file, sectionTypes, design } = await shown();
    expect(file).toBe(path.join(dir, 'Settings', 'Compile Formats', `${FORMAT}.scrformat`));
    expect(sectionTypes).toEqual({
      Heading: 'Folder Title',
      'Sub-Heading': 'Text Only',
      Section: 'Text Only',
    });
    expect(design.name).toBe(FORMAT);
    expect(design.layouts.map(({ name }) => name)).toEqual([
      'Folder Title',
      'Title and Text',
      'Text Only',
    ]);
  });

  it('lists the styles whose output starts with the same text', async () => {
    expect((await shown()).clashes).toEqual([]);
    await format('style', dir, 'Aside', '--add', 'Para', '--line-prefix', '| ');
    await format('style', dir, 'Callout', '--add', 'Para+Char', '--line-prefix', '| ');
    expect((await shown()).clashes).toEqual([{ opening: '| ', styles: ['Aside', 'Callout'] }]);
  });
});

/** The first line of what `format set --design` tells of a design file with `design` in it. */
async function designRefused(design: object) {
  const file = path.join(dir, '..', 'design.json');
  fs.writeFileSync(file, JSON.stringify(design));
  return (await told(run.command!, ['format', 'set', dir, '--design', file])).split('\n')[0];
}

describe('format set', () => {
  it("gives the project's metadata a place among the format's keys, and takes it away", async () => {
    const held = await openProject(dir);
    await setCompileChoices(held, { metadata: [{ key: 'Title', value: '<$projecttitle>' }] });
    await saveProject(held);
    expect(await compiled()).toMatch(/^---\ntitle: Docs\n---\n\n# Guide/);
    await format('set', dir, '--project-metadata', 'no');
    expect(await compiled()).toMatch(/^# Guide/);
    await format('set', dir, '--project-metadata', 'yes');
    await format('set', dir, '--key', 'Version', '--value', '1');
    await format('set', dir, '--key', 'Version', '--value', '2');
    expect(await compiled()).toMatch(/^---\ntitle: Docs {2}\nversion: 2\n---\n\n# Guide/);
    const design = path.join(dir, '..', 'design.json');
    fs.writeFileSync(design, JSON.stringify({ projectMetadataAt: 1 }));
    await format('set', dir, '--design', design);
    await format('set', dir, '--project-metadata', 'yes');
    expect(await compiled()).toMatch(/^---\nversion: 2 {2}\ntitle: Docs\n---\n\n# Guide/);
    await format('set', dir, '--key', 'Version');
    expect((await shown()).design).toMatchObject({ metadata: [], projectMetadataAt: 0 });
    await format('set', dir, '--key', 'Version', '--value', '3');
    await format('set', dir, '--key', 'Version');
    expect(await compiled()).toMatch(/^---\ntitle: Docs\n---\n\n# Guide/);
    await format('set', dir, '--project-metadata', 'no');
    expect(await compiled()).toMatch(/^# Guide/);
    expect(await told(run.command!, ['format', 'set', dir, '--project-metadata', 'maybe'])).toBe(
      '--project-metadata takes yes or no, not maybe.\n\n' +
        '  --project-metadata  Give the format a place for the project metadata, with its own metadata: yes or no. Without this place, a compile writes no project metadata.\n\n' +
        'Run scriv-tools format set --help to see its arguments and options.\n',
    );
  });

  it('takes the LaTeX document class None from a design file', async () => {
    const design = path.join(dir, '..', 'design.json');
    fs.writeFileSync(design, JSON.stringify({ latexDocumentClass: 'None' }));
    await format('set', dir, '--design', design);
    expect((await shown()).design.latexDocumentClass).toBe('None');
  });

  it('checks each value of the design file against the schema of a design, and changes nothing on a wrong one', async () => {
    const error = await designRefused({
      outlineIndent: 'yes',
      folderSeparators: 'Single',
      textSeparators: { before: 'Single' },
    });
    expect(error).toBe(
      'scriv-tools format set needs textSeparators.beforeText in --design, textSeparators.between in --design, textSeparators.betweenText in --design, textSeparators.after in --design, and textSeparators.afterText in --design. folderSeparators in --design takes an object, not Single. outlineIndent in --design takes a boolean, not yes.',
    );
    expect((await shown()).design.plainTextConversion).toBe('Para');
  });

  it('refuses a style of a type that no format writes, and changes nothing', async () => {
    const { styles } = (await shown()).design;
    const error = await designRefused({ styles: [...styles, { ...styles[0]!, type: 'Bold' }] });
    expect(error).toBe(
      `styles.${styles.length}.type in --design takes Para, Char, or Para+Char, not Bold.`,
    );
    expect((await shown()).design.styles).toEqual(styles);
  });

  it('refuses a key that a design does not have, and changes nothing', async () => {
    const error = await designRefused({ paragraphSpacng: false });
    expect(error).toBe('--design is wrong: a design has no paragraphSpacng.');
    expect((await shown()).design.plainTextConversion).toBe('Para');
  });

  it('refuses a key that a metadata value does not have, and changes nothing', async () => {
    const error = await designRefused({ metadata: [{ key: 'Title', value: 'Docs', note: 'x' }] });
    expect(error).toBe('metadata.0 in --design is wrong: a metadata value has no note.');
    expect((await shown()).design.metadata).toEqual([]);
  });

  it('renames a format and its file, and sets what it writes for titles and for Pandoc', async () => {
    await format('set', dir, '--name', 'Pages', '--closing-hashes', 'yes', '--pandoc', 'yes');
    await format('set', dir, '--name', 'Pages');
    expect(await formats()).toEqual(['Pages']);
    expect(fs.readdirSync(path.join(dir, 'Settings', 'Compile Formats'))).toEqual([
      'Pages.scrformat',
    ]);
    expect((await shown()).design).toMatchObject({ addClosingHashes: true, usePandocSyntax: true });
    expect(await compiled()).toMatch(/^# Guide #\n/);
  });

  it('turns "Convert to plain text" paragraph spacing off and on, as Scrivener writes it', async () => {
    const file = path.join(dir, 'Settings', 'Compile Formats', `${FORMAT}.scrformat`);
    const conversion = () =>
      /<PlainTextConversion[^<]*<\/PlainTextConversion>/.exec(fs.readFileSync(file, 'utf8'))?.[0];
    expect((await shown()).design.plainTextConversion).toBe('Para');
    await format('set', dir, '--paragraph-spacing', 'no');
    expect(conversion()).toBe('<PlainTextConversion State="Off">Para</PlainTextConversion>');
    expect((await shown()).design.plainTextConversion).toBe('Off');
    // Off, paragraph spacing makes no empty lines: one paragraph follows another on the next line.
    expect(await compiled()).toBe('# Guide\n\n# Page\nBody\n```\ncode\n```\n');
    const design = path.join(dir, '..', 'design.json');
    fs.writeFileSync(design, JSON.stringify({ plainTextConversion: 'Para' }));
    await format('set', dir, '--design', design);
    expect(conversion()).toBe('<PlainTextConversion State="On">Para</PlainTextConversion>');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n```\ncode\n```\n');
    expect(await told(run.command!, ['format', 'set', dir, '--paragraph-spacing', 'maybe'])).toBe(
      '--paragraph-spacing takes yes or no, not maybe.\n\n' +
        '  --paragraph-spacing  Make "Convert to plain text" change paragraph spacing into empty lines: yes or no.\n\n' +
        'Run scriv-tools format set --help to see its arguments and options.\n',
    );
  });

  it("gives a style of the format one of MultiMarkdown's meanings, by name, or none", async () => {
    await format('style', dir, 'Code Block', '--prefix', '', '--suffix', '');
    await format('set', dir, '--code-block', 'Code Block');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n\tcode');
    const { design } = await shown();
    const style = design.styles.find(({ name }) => name === 'Code Block')!;
    expect(design.codeBlockStyle).toBe(style.id);
    await format('set', dir, '--code-block', '');
    expect((await shown()).design.codeBlockStyle).toBe('');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\ncode');
    expect(await refused(formatRan('set', dir, '--caption', 'Nope'), EXIT.notFound)).toContain(
      'There is no style called "Nope". There are: Heading 1,',
    );
  });
});

/** What the format's code blocks setting is now off for, as the CLI says it. */
const unfenced = (style: string) =>
  `The compile format "${FORMAT}" fences its "${style}" style, so the format's code blocks setting is now off. That setting puts a tab before each line, which turns a fence into code.\n`;

describe("a format's code blocks setting on a fenced style", () => {
  it('goes off when format set names a fenced style for it, and the CLI says so', async () => {
    const { stderr } = await streams(run.command!, [
      'format',
      'set',
      dir,
      '--code-block',
      'Code Block',
    ]);
    expect(stderr).toBe(unfenced('Code Block'));
    expect((await shown()).design.codeBlockStyle).toBe('');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });

  it('goes off when format style gives that style a fence, and the CLI says so', async () => {
    await format('style', dir, 'Code Block', '--prefix', '', '--suffix', '');
    await format('set', dir, '--code-block', 'Code Block');
    const { stderr } = await streams(run.command!, [
      'format',
      'style',
      dir,
      'Code Block',
      '--prefix',
      '~~~\n',
      '--suffix',
      '\n~~~',
    ]);
    expect(stderr).toBe(unfenced('Code Block'));
    expect((await shown()).design.codeBlockStyle).toBe('');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n~~~\ncode\n~~~');
  });

  it('stays on, with nothing said, for a style with no fence', async () => {
    await format('style', dir, 'Code Block', '--prefix', '', '--suffix', '');
    const { stderr } = await streams(run.command!, [
      'format',
      'set',
      dir,
      '--code-block',
      'Code Block',
    ]);
    expect(stderr).toBe('');
    expect((await shown()).design.codeBlockStyle).not.toBe('');
  });
});
