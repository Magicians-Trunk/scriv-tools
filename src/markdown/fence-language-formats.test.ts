import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  compiled,
  FENCED_TS,
  fencedBy,
  markdownFile,
  opened,
  project,
  saved,
  writeText,
} from '../../test/fence-languages-project.ts';
import type { FixtureFiles } from '../../test/fixture.ts';
import { readForEditing } from '../edit/editable.ts';
import {
  changeFormat,
  changeFormatDesign,
  changeFormatStyle,
  copyFormat,
} from '../compile/format-changes.ts';
import { listFormats } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { importFormat, importFormats } from '../compile/format-files.ts';
import { duplicateFormat } from '../compile/format-manage.ts';
import { writeScrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';
import { saveProject } from '../project/save.ts';
import { ingestMarkdown } from './ingest.ts';
import { DifferentFencesError, indentsCodeBlocks } from './language-fences.ts';
import { findItem, indexBinder } from '../project/project.ts';
import { styleRoles } from './style-mapping.ts';

const FORMATS = ['Settings', 'Compile Formats'];

/** Writes a project format of a name, as the fixture's is but for its styles and code blocks. */
async function writeFormat(
  fixture: FixtureFiles,
  name: string,
  styles: (held: FormatStyleModel[]) => FormatStyleModel[],
  indented = false,
) {
  const formats = await listFormats((await readForEditing(await opened(fixture))).project);
  const { model } = formats.find((format) => format.name === 'Fixture Format')!;
  const mmd = { ...model.mmd!, ...(indented ? { codeBlockStyleId: 'F-CODEBLOCK' } : {}) };
  const id = name === 'Fixture Format' ? model.id : name.toUpperCase();
  const file = name === 'Fixture Format' ? 'Fixture-Format' : name;
  await writeText(
    fixture.files,
    path.join(fixture.dir, ...FORMATS, `${file}.scrformat`),
    writeScrformat({ ...model, name, id, mmd, styles: styles(model.styles!) }),
  );
}

/** The fixture's Code Block as a tab indent with no fence, with no style for these languages. */
const indentedWithout =
  (...languages: string[]) =>
  (styles: FormatStyleModel[]) =>
    styles
      .filter(({ name }) => !languages.includes(name))
      .map((style) => (style.name === 'Code Block' ? { ...style, prefix: '', suffix: '' } : style));

/** The names of a format's styles. */
const styleNames = async (fixture: FixtureFiles, name: string) =>
  readFormatDesign(
    (await listFormats((await readForEditing(await opened(fixture))).project)).find(
      (held) => held.name === name,
    )!,
  ).styles.map((style) => style.name);

describe('a format copy whose code blocks take no language', () => {
  it('is made, with no style for the language, and the copy says why', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', indentedWithout('Code Block ts'), true);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await copyFormat(held, 'Copy', 'Other');
    await saveProject(held, changes);
    expect(changes.warnings).toEqual([
      'The compile format "Copy" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow. So it has no "Code Block ts", and code in that style compiles with no fence.',
    ]);
    expect(await styleNames(fixture, 'Copy')).not.toContain('Code Block ts');
  });

  it('names each language it has no style for', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, `${FENCED_TS}\nWords.\n\n\`\`\`py\nx = 1\n\`\`\`\n`);
    await writeFormat(fixture, 'Other', indentedWithout('Code Block ts', 'Code Block py'), true);
    const { project: held } = await readForEditing(await opened(fixture));
    expect((await copyFormat(held, 'Copy', 'Other')).warnings).toEqual([
      'The compile format "Copy" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow. So it has no "Code Block py", "Code Block ts", and code in those styles compiles with no fence.',
    ]);
  });

  it('says nothing when the copy already has each language style', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', indentedWithout(), true);
    const { project: held } = await readForEditing(await opened(fixture));
    expect(await copyFormat(held, 'Copy', 'Other')).not.toHaveProperty('warnings');
  });

  it('is made by a caller that hears no warnings', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', indentedWithout('Code Block ts'), true);
    const { project: held } = await readForEditing(await opened(fixture));
    const other = (await listFormats(held)).find(({ name }) => name === 'Other')!;
    expect((await duplicateFormat(held, other, 'Copy')).name).toBe('Copy');
  });
});

describe("a language's style the project already has", () => {
  it('goes to a format that lacks it when an import uses it, so the code keeps its language', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.filter(({ name }) => name !== 'Code Block ts'),
    );
    expect(await compiled(fixture)).not.toContain('```ts');
    const result = await saved(fixture, FENCED_TS.replace('let x;', 'let y;'));
    expect(result.formats?.map(({ name }) => name)).toEqual(['Fixture Format']);
    expect(await styleNames(fixture, 'Fixture Format')).toContain('Code Block ts');
    expect(await compiled(fixture)).toContain('```ts\nlet y;\n```');
  });

  it('leaves a format alone that no language can follow, and imports the code', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', indentedWithout('Code Block ts'), true);
    const result = await saved(fixture, FENCED_TS.replace('let x;', 'let y;'));
    expect(result).not.toHaveProperty('formats');
    expect(await styleNames(fixture, 'Fixture Format')).not.toContain('Code Block ts');
  });
});

/**
 * A project's model, its style roles, and an import of this Markdown over item A with them, from
 * a file that names A by its ID.
 */
async function importWithRoles(fixture: FixtureFiles, markdown: string) {
  const model = await readForEditing(await opened(fixture));
  const roles = styleRoles(model.project);
  const before = { ...roles.languages };
  const draft = findItem(indexBinder(model.project.binder), 'DRAFT');
  const file = await markdownFile(model, markdown);
  return { roles, before, result: await ingestMarkdown(model, draft, file, roles) };
}

describe('the style roles an import is given', () => {
  it("count a language's style the import makes as one for code, in the same run", async () => {
    const { roles, before, result } = await importWithRoles(
      project(fencedBy('```\n', '\n```\n')),
      FENCED_TS,
    );
    expect(before).not.toHaveProperty('Code Block ts');
    expect(result.problems).toEqual([]);
    expect(roles.languages['Code Block ts']).toBe(true);
  });

  it('stay as they were when the import changes nothing', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { roles, before, result } = await importWithRoles(fixture, FENCED_TS);
    expect(result.edits).toEqual([]);
    expect(roles.languages).toEqual(before);
  });
});

describe('a format whose fenced Code Block is already its code blocks style', () => {
  it('keeps the setting, and says nothing, when a change leaves that style as it was', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Fixture Format', (styles) => styles, true);
    const { project: held } = await readForEditing(await opened(fixture));
    const set = await changeFormat(held, { metadataKey: { key: 'Version', value: '1' } });
    const styled = await changeFormatStyle(held, 'Code Block', { suffix: '\n```' });
    expect([set.warnings, styled.warnings]).toEqual([undefined, undefined]);
    const { styles, codeBlockStyle } = readFormatDesign((await listFormats(held))[0]!);
    expect(styles.find(({ id }) => id === codeBlockStyle)?.name).toBe('Code Block');
  });
});

/** What a format says when its code blocks setting goes off. */
const unfenced = (name: string) =>
  `The compile format "${name}" fences its "Code Block" style, so the format's code blocks setting is now off. That setting puts a tab before each line, which turns a fence into code.`;

/** The `.scrformat` file of a format the fixture holds. */
const formatFile = (fixture: FixtureFiles, file: string) =>
  path.join(fixture.dir, ...FORMATS, `${file}.scrformat`);

describe('a format whose fenced Code Block comes in as its code blocks style', () => {
  it('has that setting off in a copy, which says so, so the fence compiles with no tab', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Other', (styles) => styles, true);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await copyFormat(held, 'Copy', 'Other');
    expect(changes.warnings).toEqual([unfenced('Copy')]);
    expect(readFormatDesign(changes.formats![0]!).codeBlockStyle).toBe('');
    await saveProject(held, changes);
    await saved(fixture, '```\ncode\nmore\n```\n');
    expect(await compiled(fixture)).toContain('```\ncode\nmore\n```');
  });

  it('has that setting off when imported, and the import says so', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Other', (styles) => styles, true);
    const { project: held } = await readForEditing(await opened(fixture));
    const warnings: string[] = [];
    const found = await importFormat(
      held,
      formatFile(fixture, 'Other'),
      fixture.files.promises,
      'In',
      (warning) => warnings.push(warning),
    );
    expect(warnings).toEqual([unfenced('In')]);
    expect(readFormatDesign(found).codeBlockStyle).toBe('');
  });

  it('has that setting off in each format of an import that has it, and only those', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Other', (styles) => styles, true);
    const { project: held } = await readForEditing(await opened(fixture));
    const warnings: string[] = [];
    const imports = [
      { file: formatFile(fixture, 'Other'), name: 'One' },
      { file: formatFile(fixture, 'Fixture-Format'), name: 'Two' },
    ];
    const found = await importFormats(held, imports, fixture.files.promises, (warning) =>
      warnings.push(warning),
    );
    expect(warnings).toEqual([unfenced('One')]);
    expect(found.map((format) => readFormatDesign(format).codeBlockStyle)).toEqual(['', '']);
  });

  it('is imported by a caller that hears no warnings', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Other', (styles) => styles, true);
    const { project: held } = await readForEditing(await opened(fixture));
    const file = formatFile(fixture, 'Other');
    expect(
      readFormatDesign(await importFormat(held, file, fixture.files.promises, 'In')).codeBlockStyle,
    ).toBe('');
    const [both] = await importFormats(held, [{ file, name: 'Both' }], fixture.files.promises);
    expect(readFormatDesign(both!).codeBlockStyle).toBe('');
  });
});

describe("a change to a format's design, as the format designer gives it", () => {
  it('takes the code blocks setting off when it gives that style a fence, and says so', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await writeFormat(fixture, 'Other', indentedWithout(), true);
    const { project: held } = await readForEditing(await opened(fixture));
    const found = (await listFormats(held)).find(({ name }) => name === 'Other')!;
    const { styles } = readFormatDesign(found);
    const fenced = styles.map((style) =>
      style.name === 'Code Block' ? { ...style, prefix: '```\n', suffix: '\n```\n' } : style,
    );
    const changes = await changeFormatDesign(held, found, { styles: fenced }, styleRoles(held));
    expect(changes.warnings).toEqual([unfenced('Other')]);
    expect(readFormatDesign(changes.formats![0]!).codeBlockStyle).toBe('');
  });
});

describe('whether a format indents its code blocks by a tab', () => {
  it('is so only for a style for code blocks with a tab before each line and no fence', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    const { project: held } = await readForEditing(await opened(fixture));
    const design = readFormatDesign((await listFormats(held))[0]!);
    const roles = styleRoles(held);
    const styles = design.styles.map((style) =>
      style.name === 'Code Block' ? { ...style, prefix: '', suffix: '', paraPrefix: '\t' } : style,
    );
    expect(indentsCodeBlocks(design, roles)).toBe(false);
    expect(indentsCodeBlocks({ ...design, styles }, roles)).toBe(true);
    expect(indentsCodeBlocks({ ...design, styles }, { ...roles, code: 'No such style' })).toBe(
      false,
    );
  });
});

/** A format's style names, from the format a change saves. */
const changedStyles = (changes: { formats?: Parameters<typeof readFormatDesign>[0][] }) =>
  readFormatDesign(changes.formats![0]!).styles.map(({ name }) => name);

describe("a change to a format's style for code blocks", () => {
  it("gives the format the project's language styles when it gives that style a fence", async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', indentedWithout('Code Block ts'));
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '```\n',
      suffix: '\n```\n',
    });
    expect(changes).not.toHaveProperty('warnings');
    expect(changedStyles(changes)).toContain('Code Block ts');
    await saveProject(held, changes);
    expect(await compiled(fixture)).toContain('```ts\nlet x;\n```');
  });

  it("gives the format the project's language styles when it adds that style", async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.filter(({ name }) => !name.startsWith('Code Block')),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      add: 'Para',
      prefix: '```\n',
      suffix: '\n```\n',
    });
    expect(changedStyles(changes)).toEqual(expect.arrayContaining(['Code Block', 'Code Block ts']));
  });

  it('says why the format has no language style when the change leaves no fence', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.filter(({ name }) => name !== 'Code Block ts'),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', { prefix: '', suffix: '' });
    expect(changes.warnings).toEqual([
      'The compile format "Fixture Format" writes no fence on a line of its own before its "Code Block" for a language to follow. So it has no "Code Block ts", and code in that style compiles with no fence.',
    ]);
    expect(changedStyles(changes)).not.toContain('Code Block ts');
  });

  it('gives no language style when the change takes that style out', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.filter(({ name }) => name !== 'Code Block ts'),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', { remove: true });
    expect(changedStyles(changes)).not.toContain('Code Block ts');
    expect(changedStyles(changes)).not.toContain('Code Block');
  });

  it('says the code blocks setting went off and why a language has no style, both at once', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', indentedWithout('Code Block ts'), true);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', { prefix: '```', suffix: '\n```' });
    expect(changes.warnings).toEqual([
      unfenced('Fixture Format'),
      'The compile format "Fixture Format": its "Code Block" prefix has no line break after the fence, so no language can follow it. So it has no "Code Block ts", and code in that style compiles with no fence.',
    ]);
  });
});

describe("an imported format and the project's language styles", () => {
  it('gives the format each language style the project has, so its code keeps its language', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', (styles) =>
      styles.filter(({ name }) => name !== 'Code Block ts'),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const warnings: string[] = [];
    const found = await importFormat(
      held,
      formatFile(fixture, 'Other'),
      fixture.files.promises,
      'In',
      (warning) => warnings.push(warning),
    );
    expect(warnings).toEqual([]);
    const ts = readFormatDesign(found).styles.find(({ name }) => name === 'Code Block ts');
    expect(ts?.prefix).toBe('```ts\n');
  });

  it('gives each format of several imports the language styles', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', (styles) =>
      styles.filter(({ name }) => name !== 'Code Block ts'),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const file = formatFile(fixture, 'Other');
    const found = await importFormats(
      held,
      [
        { file, name: 'One' },
        { file, name: 'Two' },
      ],
      fixture.files.promises,
    );
    expect(found.map((format) => readFormatDesign(format).styles.map(({ name }) => name))).toEqual([
      expect.arrayContaining(['Code Block ts']),
      expect.arrayContaining(['Code Block ts']),
    ]);
  });

  it('says why a format whose code blocks take no language gets no language style', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Other', indentedWithout('Code Block ts'), true);
    const { project: held } = await readForEditing(await opened(fixture));
    const warnings: string[] = [];
    const found = await importFormat(
      held,
      formatFile(fixture, 'Other'),
      fixture.files.promises,
      'In',
      (warning) => warnings.push(warning),
    );
    expect(warnings).toEqual([
      'The compile format "In" indents its "Code Block" by a tab, as its code blocks style, with no fence for a language to follow. So it has no "Code Block ts", and code in that style compiles with no fence.',
    ]);
    expect(readFormatDesign(found).styles.map(({ name }) => name)).not.toContain('Code Block ts');
  });
});

/** A format style's prefix and suffix, by its name, from the format a change saves. */
function fenceOf(changes: { formats?: Parameters<typeof readFormatDesign>[0][] }, name: string) {
  const style = readFormatDesign(changes.formats![0]!).styles.find((held) => held.name === name)!;
  return { prefix: style.prefix, suffix: style.suffix };
}

describe("a new fence for a format's style for code blocks", () => {
  it('goes to each language style, which keeps its language, and the code compiles in it', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '~~~\n',
      suffix: '\n~~~\n',
    });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '~~~ts\n', suffix: '\n~~~\n' });
    await saveProject(held, changes);
    expect(await compiled(fixture)).toContain('~~~ts\nlet x;\n~~~');
  });

  it('goes to the style of code whose first line is what its fence says', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, '```ts x\nlet x;\n```\n');
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '~~~\n',
      suffix: '\n~~~\n',
    });
    await saveProject(held, changes);
    expect(await compiled(fixture)).toContain('~~~ts x\nlet x;\n~~~');
  });

  it('goes to each language style from a change to the whole design', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const { styles } = readFormatDesign((await listFormats(held))[0]!);
    const longer = styles.map((style) =>
      style.name === 'Code Block' ? { ...style, prefix: '````\n', suffix: '\n````\n' } : style,
    );
    const changes = await changeFormat(held, { design: { styles: longer } });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '````ts\n', suffix: '\n````\n' });
  });

  it('refuses a prefix or a suffix that leaves the fences different, and changes nothing', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const before = readFormatDesign((await listFormats(held))[0]!);
    await expect(() => changeFormatStyle(held, 'Code Block', { prefix: '~~~\n' })).rejects.toThrow(
      new DifferentFencesError(
        'The "Code Block" style opens the fence ~~~ before its text, but closes it with ``` after its text. The fences differ, so the code block would not close, and nothing changed. Give the style the matching closing fence, ~~~, after its text.',
      ),
    );
    await expect(() =>
      changeFormatStyle(held, 'Code Block ts', { suffix: '\n````\n' }),
    ).rejects.toThrow(
      'The "Code Block ts" style opens the fence ``` before its text, but closes it with ```` after its text.',
    );
    expect(readFormatDesign((await listFormats(held))[0]!)).toEqual(before);
  });

  it('refuses a design that leaves the fences different, from the designer or by name', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const found = (await listFormats(held))[0]!;
    const before = readFormatDesign(found);
    const styles = before.styles.map((style) =>
      style.name === 'Code Block' ? { ...style, prefix: '~~~\n' } : style,
    );
    const refusal =
      'The "Code Block" style opens the fence ~~~ before its text, but closes it with ``` after its text.';
    await expect(() => changeFormatDesign(held, found, { styles })).rejects.toThrow(
      DifferentFencesError,
    );
    await expect(() => changeFormatDesign(held, found, { styles })).rejects.toThrow(refusal);
    await expect(() => changeFormat(held, { design: { styles } })).rejects.toThrow(refusal);
    expect(readFormatDesign(found)).toEqual(before);
  });

  it('keeps a style whose fences already differ when the change leaves its prefix and suffix', async () => {
    const fixture = project(fencedBy('```\n', '\n~~~\n'));
    const { project: held } = await readForEditing(await opened(fixture));
    const found = (await listFormats(held))[0]!;
    const changes = await changeFormatDesign(held, found, {
      name: 'Renamed',
      styles: readFormatDesign(found).styles,
    });
    expect(readFormatDesign(changes.formats![0]!).name).toBe('Renamed');
  });

  it('takes a prefix that only adds a language after the fence its suffix closes', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block ts', { prefix: 'Code:\n```ts\n' });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({
      prefix: 'Code:\n```ts\n',
      suffix: '\n```\n',
    });
  });

  it('leaves a language style whose fence was its own', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.map((style) =>
        style.name === 'Code Block ts'
          ? { ...style, prefix: '````ts\n', suffix: '\n````\n' }
          : style,
      ),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '~~~\n',
      suffix: '\n~~~\n',
    });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '````ts\n', suffix: '\n````\n' });
  });

  it('leaves each language style as it is when the change takes the fence off', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', { prefix: '', suffix: '' });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '```ts\n', suffix: '\n```\n' });
  });

  it('goes to each language style when a change puts a fence back after one that took it off', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const first = (await readForEditing(await opened(fixture))).project;
    await saveProject(
      first,
      await changeFormatStyle(first, 'Code Block', { prefix: '', suffix: '' }),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '~~~\n',
      suffix: '\n~~~\n',
    });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '~~~ts\n', suffix: '\n~~~\n' });
  });

  it('leaves a language style with no fence line of its own when a fence comes back', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    await writeFormat(fixture, 'Fixture Format', (styles) =>
      styles.map((style) =>
        style.name === 'Code Block'
          ? { ...style, prefix: '', suffix: '' }
          : style.name === 'Code Block ts'
            ? { ...style, prefix: 'Code:\n```\n', suffix: '' }
            : style,
      ),
    );
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '~~~\n',
      suffix: '\n~~~\n',
    });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: 'Code:\n```\n', suffix: '' });
  });

  it("gives each language style the tab indent that takes the fence's place, and says so", async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, `${FENCED_TS}\nText\n\n\`\`\`py\nx = 1\n\`\`\`\n`);
    const { project: held } = await readForEditing(await opened(fixture));
    const indent = { prefix: '', suffix: '', paraPrefix: '\t' };
    const changes = await changeFormatStyle(held, 'Code Block', indent);
    expect(changes.warnings).toEqual([
      'The compile format "Fixture Format" indents its "Code Block" by a tab, so these styles take the tab indent too, with no fence or language: "Code Block ts", "Code Block py".',
    ]);
    const { styles } = readFormatDesign(changes.formats![0]!);
    const ts = styles.find(({ name }) => name === 'Code Block ts')!;
    expect(ts).toMatchObject(indent);
    await saveProject(held, changes);
    expect(await compiled(fixture)).toContain('\tlet x;');
    const again = (await readForEditing(await opened(fixture))).project;
    expect(
      (await changeFormatStyle(again, 'Code Block', { paraPrefix: '\t' })).warnings,
    ).toBeUndefined();
  });

  it('names the one language style that takes the tab indent', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block', {
      prefix: '',
      suffix: '',
      paraPrefix: '\t',
    });
    expect(changes.warnings).toEqual([
      'The compile format "Fixture Format" indents its "Code Block" by a tab, so this style takes the tab indent too, with no fence or language: "Code Block ts".',
    ]);
  });

  it('leaves each language style as it is when the change is to another style', async () => {
    const fixture = project(fencedBy('```\n', '\n```\n'));
    await saved(fixture, FENCED_TS);
    const { project: held } = await readForEditing(await opened(fixture));
    const changes = await changeFormatStyle(held, 'Code Block ts', { paraPrefix: '' });
    expect(fenceOf(changes, 'Code Block ts')).toEqual({ prefix: '```ts\n', suffix: '\n```\n' });
  });
});
