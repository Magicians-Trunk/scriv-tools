import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { field, fixtureFiles } from '../../test/fixture.ts';
import { inStyle } from '../../test/setting-trial.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { FormatNameError } from './format-naming.ts';
import { memoryFiles } from '../project/memory-files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readTextAsync, textBytes } from '../project/files.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { listFormats, PROJECT_FORMATS, readFormatFile, writeFormat } from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { exportFormat, importFormat, importFormats, resetFormat } from './format-files.ts';
import { formatChangesSince } from '../compare/format-since.ts';

/** A project in memory with one format, Fixture Format, and the format's file. */
async function held() {
  const { dir, files } = fixtureFiles({ items: [] });
  const own = path.join(dir, ...PROJECT_FORMATS, 'Fixture-Format.scrformat');
  return { dir, files, own, project: await openInMemory(dir, files) };
}

/** A character style of a format, under this ID. */
const loud = (id: string) => ({ name: 'Loud', id, type: 'Char' as const });

/** A `.scrformat` file in memory, outside any project: its path, and the files that hold it. */
function scrformat(name: string, bytes: Uint8Array) {
  const file = path.join(path.sep, 'memory', 'In', name);
  return { file, files: memoryFiles([[file, bytes]]) };
}

/**
 * The fixture's format under another name, as a `.scrformat` file of this name outside the
 * project: its path, the files that hold it, and the format's ID.
 */
async function exported(name: string, file = 'Exported.scrformat') {
  const { files, own } = await held();
  const found = await readFormatFile(own, files.promises);
  found.model.name = name;
  return { ...scrformat(file, textBytes(writeFormat(found))), id: found.id };
}

/** Every file of the project, by its path, with its bytes. */
const snapshot = (files: MemoryFiles) => new Map(files.all());

describe('exportFormat', () => {
  it("gives a format's file, byte for byte, with its name, and changes nothing", async () => {
    const { files, own, project } = await held();
    const before = snapshot(files);
    expect(await exportFormat(project, 'Fixture Format')).toEqual({
      name: 'Fixture Format',
      bytes: await files.promises.readFile(own),
    });
    expect(snapshot(files)).toEqual(before);
    expect(files.takeChanges().written.size).toBe(0);
  });
});

/** The bytes of the basic project's format, with no Between separator in its first layout. */
async function missesPart() {
  const basic = heldFixture('basic.scriv');
  const file = path.join(basic.dir, ...PROJECT_FORMATS, 'Fixture-MultiMarkdown.scrformat');
  const xml = await readTextAsync(basic.held().promises, file);
  return textBytes(xml.replace('<Between Type="Single"/>', ''));
}

describe('importFormat', () => {
  it("takes a format into the project's own under its own name and a new ID", async () => {
    const { files, project, dir } = await held();
    const source = await exported('Notes');
    const lastUsed = project.compileSettings!.lastUsedFormats.mmd;
    const imported = await importFormat(project, source.file, source.files.promises);
    expect(imported.name).toBe('Notes');
    expect(imported.id).not.toBe(source.id);
    expect(imported.model.id).toBe(imported.id);
    expect(imported.file).toBe(path.join(dir, ...PROJECT_FORMATS, 'Notes.scrformat'));
    await saveProject(project, { formats: [imported] });
    const again = await openInMemory(dir, files);
    expect((await listFormats(again)).map(({ name, id }) => ({ name, id }))).toEqual([
      { name: 'Fixture Format', id: source.id },
      { name: 'Notes', id: imported.id },
    ]);
    expect(again.compileSettings!.lastUsedFormats.mmd).toBe(lastUsed);
  });

  it('takes the name given in place of its own', async () => {
    const { project, dir } = await held();
    const source = await exported('Fixture Format');
    const imported = await importFormat(
      project,
      source.file,
      source.files.promises,
      'Fixture Format 2',
    );
    expect([imported.name, imported.model.name]).toEqual(['Fixture Format 2', 'Fixture Format 2']);
    expect(imported.file).toBe(path.join(dir, ...PROJECT_FORMATS, 'Fixture Format 2.scrformat'));
  });

  it("takes its file's name when the format has none of its own", async () => {
    const { project } = await held();
    const source = await exported('', 'Plain.scrformat');
    expect((await importFormat(project, source.file, source.files.promises)).name).toBe('Plain');
  });

  it('refuses a name the project already has, in any capitals, and leaves the project as it was', async () => {
    const { files, project } = await held();
    const before = snapshot(files);
    const source = await exported('Fixture Format');
    await expect(() => importFormat(project, source.file, source.files.promises)).rejects.toThrow(
      FormatNameError,
    );
    await expect(() => importFormat(project, source.file, source.files.promises)).rejects.toThrow(
      'The project already has a format "Fixture Format".',
    );
    for (const name of ['fixture format', 'Fixture-Format', ' ']) {
      await expect(() =>
        importFormat(project, source.file, source.files.promises, name),
      ).rejects.toThrow(FormatNameError);
    }
    expect(snapshot(files)).toEqual(before);
    expect((await listFormats(project)).map(({ name }) => name)).toEqual(['Fixture Format']);
  });

  it('refuses a file that is no compile format, and leaves the project as it was', async () => {
    const { files, project } = await held();
    const before = snapshot(files);
    const source = scrformat('Other.scrformat', textBytes('<Other/>'));
    await expect(() => importFormat(project, source.file, source.files.promises)).rejects.toThrow(
      'has no <CompileFormat> element.',
    );
    expect(snapshot(files)).toEqual(before);
  });

  it('refuses a format that holds what scriv-tools would lose in a write of it', async () => {
    const { files, project } = await held();
    const before = snapshot(files);
    const source = scrformat('Built.scrformat', await missesPart());
    await expect(() => importFormat(project, source.file, source.files.promises)).rejects.toThrow(
      UnsupportedError,
    );
    expect(snapshot(files)).toEqual(before);
  });
});

/** The fixture's format under a name, as the `.scrformat` file at its place in a list: its path and bytes. */
async function exportedAt(name: string, at: number) {
  const { file, files } = await exported(name, `${at}.scrformat`);
  return [file, await files.promises.readFile(file)] as const;
}

/** The fixture's format under each name, as `.scrformat` files of one folder outside the project. */
async function exportedAll(...names: string[]) {
  const written = await Promise.all(names.map(exportedAt));
  const paths = written.map(([file]) => file);
  return { paths, imports: paths.map((file) => ({ file })), files: memoryFiles(written) };
}

describe('importFormats', () => {
  it('takes every file in, in order, each under its own name and a new ID of its own', async () => {
    const { files, project, dir } = await held();
    const source = await exportedAll('Notes', 'Print');
    const imported = await importFormats(project, source.imports, source.files.promises);
    expect(imported.map(({ name }) => name)).toEqual(['Notes', 'Print']);
    expect(new Set(imported.map(({ id }) => id)).size).toBe(2);
    await saveProject(project, { formats: imported });
    expect((await listFormats(await openInMemory(dir, files))).map(({ name }) => name)).toEqual([
      'Fixture Format',
      'Notes',
      'Print',
    ]);
  });

  it('takes the name given for a file in place of its own', async () => {
    const { project } = await held();
    const source = await exportedAll('Fixture Format', 'Print');
    const imports = [{ file: source.paths[0]!, name: 'Second' }, { file: source.paths[1]! }];
    expect(
      (await importFormats(project, imports, source.files.promises)).map(({ name }) => name),
    ).toEqual(['Second', 'Print']);
  });

  it('refuses them all, with a line for each name the project has, a file before takes, or none', async () => {
    const { files, project } = await held();
    const before = snapshot(files);
    const source = await exportedAll('Notes', 'fixture format', 'NOTES', 'Print', ' ');
    const [, taken, again, , blank] = source.paths;
    await expect(() =>
      importFormats(project, source.imports, source.files.promises),
    ).rejects.toThrow(FormatNameError);
    await expect(() =>
      importFormats(project, source.imports, source.files.promises),
    ).rejects.toThrow(
      new FormatNameError(
        [
          `${taken}: The project already has a format "fixture format".`,
          `${again}: Another file of this import takes the name "NOTES".`,
          `${blank}: A format needs a name.`,
        ].join('\n'),
      ),
    );
    expect(snapshot(files)).toEqual(before);
  });

  it('stops on a file that is no compile format', async () => {
    const { project } = await held();
    const file = path.join(path.sep, 'memory', 'In', 'Other.scrformat');
    const files = memoryFiles([[file, textBytes('<Other/>')]]);
    await expect(() => importFormats(project, [{ file }], files.promises)).rejects.toThrow(
      'has no <CompileFormat> element.',
    );
  });
});

/** The fixture's format as a built-in would hold it: another ID, and a layout renamed. */
async function builtIn() {
  const { files, own } = await held();
  const found = await readFormatFile(own, files.promises);
  found.model.id = 'B0000000-0000-4000-8000-000000000000';
  found.model.sectionLayouts = found.model.sectionLayouts.map((layout, at) => ({
    ...layout,
    id: `B0000000-0000-4000-8000-00000000000${at + 1}`,
    ...(at === 0 ? { name: 'Only Built-in' } : {}),
  }));
  found.model.sectionLayouts.push({ ...found.model.sectionLayouts[1]!, name: 'Extra' });
  return scrformat('Fixture Format.scrformat', textBytes(writeFormat(found)));
}

describe('resetFormat', () => {
  it("puts the built-in's design in the copy, under the copy's name, ID and file", async () => {
    const { files, project, own } = await held();
    const copy = (await listFormats(project))[0]!;
    const layouts = new Map(copy.model.sectionLayouts.map(({ name, id }) => [name, id]));
    const source = await builtIn();
    const reset = await resetFormat(project, copy, source.file, source.files.promises);
    expect([reset.name, reset.id, reset.file, reset.model.id]).toEqual([
      copy.name,
      copy.id,
      own,
      copy.id,
    ]);
    const [renamed, kept] = reset.model.sectionLayouts;
    expect(renamed!.name).toBe('Only Built-in');
    expect(renamed!.id).toBe('B0000000-0000-4000-8000-000000000001');
    expect(kept!.id).toBe(layouts.get(kept!.name));
    await saveProject(project, { formats: [reset] });
    expect(
      (await listFormats(await openInMemory(project.dir, files)))[0]!.model.sectionLayouts.length,
    ).toBe(copy.model.sectionLayouts.length + 1);
  });

  it("names the copy's styles in the prefix and the suffix of a layout", async () => {
    const { files, project } = await held();
    const copy = (await listFormats(project))[0]!;
    const design = structuredClone(copy.model);
    design.styles = [...design.styles!, loud('OTHER')];
    copy.model.styles!.push(loud('MINE'));
    const document = {
      ...field(`${inStyle('red')} ${inStyle('blue', 1)}`),
      styleIds: ['OTHER', 'GONE'],
    };
    Object.assign(design.sectionLayouts[0]!, { prefix: { document }, suffix: { document } });
    const file = '/formats/loud.scrformat';
    await files.writeAll([[file, textBytes(writeFormat({ ...copy, model: design }))]]);
    const [layout] = (await resetFormat(project, copy, file, files.promises)).model.sectionLayouts;
    expect(layout!.prefix!.document.styleIds).toEqual(['MINE', 'GONE']);
    expect(layout!.suffix!.document.styleIds).toEqual(['MINE', 'GONE']);
  });

  it("drops the project's choice of a layout the built-in does not have", async () => {
    const { project } = await held();
    const copy = (await listFormats(project))[0]!;
    const gone = copy.model.sectionLayouts[0]!.id;
    const settings = project.compileSettings!;
    settings.formats = [{ id: copy.id, sectionLayouts: [{ typeId: 'T', layoutId: gone }] }];
    const source = await builtIn();
    await resetFormat(project, copy, source.file, source.files.promises);
    expect(settings.formats[0]!.sectionLayouts).toEqual([]);
  });

  it('needs no compile settings in the project', async () => {
    const { project } = await held();
    const copy = (await listFormats(project))[0]!;
    delete project.compileSettings;
    const source = await builtIn();
    expect((await resetFormat(project, copy, source.file, source.files.promises)).id).toBe(copy.id);
  });

  it('refuses a file that is no compile format, and leaves the project as it was', async () => {
    const { files, project } = await held();
    const before = snapshot(files);
    const settings = structuredClone(project.compileSettings);
    const source = scrformat('Other.scrformat', textBytes('<Other/>'));
    await expect(async () =>
      resetFormat(project, (await listFormats(project))[0]!, source.file, source.files.promises),
    ).rejects.toThrow('has no <CompileFormat> element.');
    expect(snapshot(files)).toEqual(before);
    expect(project.compileSettings).toEqual(settings);
  });
});

/** The fixture's format as a built-in would hold it unchanged: another ID for it and each layout. */
async function sameBuiltIn() {
  const { files, own } = await held();
  const found = await readFormatFile(own, files.promises);
  found.model.id = 'B0000000-0000-4000-8000-000000000000';
  found.model.sectionLayouts = found.model.sectionLayouts.map((layout, at) => ({
    ...layout,
    id: `B0000000-0000-4000-8000-00000000000${at + 1}`,
  }));
  return scrformat('Fixture Format.scrformat', textBytes(writeFormat(found)));
}

/** Whether a person changed nothing of a format since it was a file. */
const hasDesignOf = async (...given: Parameters<typeof formatChangesSince>) =>
  (await formatChangesSince(...given)) === undefined;

describe('formatChangesSince', () => {
  it("matches a file with the format's design under other IDs", async () => {
    const { project } = await held();
    const source = await sameBuiltIn();
    expect(
      await hasDesignOf(
        project,
        (await listFormats(project))[0]!,
        source.file,
        source.files.promises,
      ),
    ).toBe(true);
  });

  it('tells a change of the design, and matches again once reset', async () => {
    const { project } = await held();
    const copy = (await listFormats(project))[0]!;
    const source = await builtIn();
    expect(await hasDesignOf(project, copy, source.file, source.files.promises)).toBe(false);
    const reset = await resetFormat(project, copy, source.file, source.files.promises);
    expect(await hasDesignOf(project, reset, source.file, source.files.promises)).toBe(true);
  });

  it('tells a format that holds what scriv-tools does not know from the file', async () => {
    const source = scrformat('Same.scrformat', await missesPart());
    const { project } = await held();
    const format = await readFormatFile(source.file, source.files.promises);
    expect(await hasDesignOf(project, format, source.file, source.files.promises)).toBe(false);
    const own = (await listFormats(project))[0]!;
    await expect(hasDesignOf(project, own, source.file, source.files.promises)).rejects.toThrow(
      UnsupportedError,
    );
  });
});

/** An ID of the project's format as the built-in holds it. */
const asBuiltIn = (id: string) => `B-${id}`;

/**
 * The project's format with a styled title sample, and the same design as a built-in holds it,
 * with its own ID for the format, each style and each layout.
 */
async function styledPair() {
  const { project } = await held();
  const copy = (await listFormats(project))[0]!;
  const [first, ...others] = copy.model.sectionLayouts;
  const document = readDocumentText(rtfDocument('Title'));
  copy.model.sectionLayouts = [
    { ...first!, formatting: { title: { styleIds: ['F-HEADING'], document }, text: { document } } },
    ...others,
  ];
  const original: FoundFormat = structuredClone(copy);
  original.model.id = 'B-FORMAT';
  original.model.styles = original.model.styles!.map((style) => ({
    ...style,
    id: asBuiltIn(style.id),
  }));
  original.model.sectionLayouts = original.model.sectionLayouts.map((layout) => ({
    ...layout,
    id: asBuiltIn(layout.id),
  }));
  original.model.sectionLayouts[0]!.formatting!.title!.styleIds = [asBuiltIn('F-HEADING')];
  const mmd = original.model.mmd!;
  mmd.blockQuoteStyleId = asBuiltIn(mmd.blockQuoteStyleId!);
  mmd.codeBlockStyleId = asBuiltIn(mmd.codeBlockStyleId!);
  mmd.codeSpanId = asBuiltIn(mmd.codeSpanId!);
  return { project, copy, source: scrformat('Styled.scrformat', textBytes(writeFormat(original))) };
}

describe('the styles of a copy of a built-in', () => {
  it('match by name, whatever their IDs, as do the settings and samples that name them', async () => {
    const { project, copy, source } = await styledPair();
    expect(await hasDesignOf(project, copy, source.file, source.files.promises)).toBe(true);
  });

  it('match in a format with no styles and no MultiMarkdown settings', async () => {
    const { project } = await held();
    const copy = (await listFormats(project))[0]!;
    delete copy.model.styles;
    delete copy.model.mmd;
    const source = scrformat('Plain.scrformat', textBytes(writeFormat(copy)));
    expect(await hasDesignOf(project, copy, source.file, source.files.promises)).toBe(true);
  });

  it('keep a style the copy lacks, and an ID that names no style, as the built-in has them', async () => {
    const { project, copy } = await styledPair();
    const original: FoundFormat = structuredClone(copy);
    original.model.styles!.push({ ...original.model.styles![0]!, name: 'Extra', id: 'B-EXTRA' });
    original.model.mmd!.captionStyleId = 'GONE';
    original.model.sectionLayouts[0]!.formatting!.title!.styleIds = ['GONE'];
    const source = scrformat('More.scrformat', textBytes(writeFormat(original)));
    expect(await hasDesignOf(project, copy, source.file, source.files.promises)).toBe(false);
    const { model } = await resetFormat(project, copy, source.file, source.files.promises);
    expect(model.styles!.at(-1)!.id).toBe('B-EXTRA');
    expect(model.mmd!.captionStyleId).toBe('GONE');
    expect(model.sectionLayouts[0]!.formatting!.title!.styleIds).toEqual(['GONE']);
  });

  it("keep the copy's IDs on a reset", async () => {
    const { project, copy, source } = await styledPair();
    const { model } = await resetFormat(project, copy, source.file, source.files.promises);
    expect(model.styles!.map(({ id }) => id)).toEqual(copy.model.styles!.map(({ id }) => id));
    expect(model.mmd!.codeSpanId).toBe('F-CODESPAN');
    expect(model.sectionLayouts[0]!.formatting!.title!.styleIds).toEqual(['F-HEADING']);
  });
});
