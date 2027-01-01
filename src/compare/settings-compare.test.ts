import { describe, expect, it, vi } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { formatOf, opened } from '../../test/format-design-project.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { setFormatChoices } from '../compile/format-choices.ts';
import { FORMAT_EXTENSION, listFormats } from '../compile/compile-format.ts';
import { copyFormat, removeFormat } from '../compile/format-changes.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatDesign } from '../compile/format-design.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import { newLayoutDesign } from '../compile/new-layout-design.ts';
import { readDocumentText } from '../document/document.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { styleFormat } from '../project/project-styles.ts';
import { saveProject } from '../project/save.ts';
import type { SettingsComparison } from './setting-change.ts';
import { readComparedFormats } from './project-compare.ts';
import { compareSettings } from './settings-compare.ts';

const NOTHING: SettingsComparison = {
  styles: [],
  compile: [],
  formats: [],
  project: [],
  other: [],
};

/** A style sample: Menlo 11 pt, bold, centred, indented and spaced, at one and a half lines. */
const SAMPLE = String.raw`{\rtf1\ansi{\fonttbl\f0\fmodern Menlo;}\pard\qc\li720\fi-360\ri240\sb240\sa120\sl360\slmult1\f0\b\fs22 Sample\par}`;

/** A style sample that sets only a tab stop at 36 points, red text and an underline. */
const ADORNED = String.raw`{\rtf1\ansi{\colortbl;\red255\green0\blue0;}\pard\tx720\cf1\ul Sample\par}`;

/** What a change gives to save with the project, if anything. */
type SavedWith = Parameters<typeof saveProject>[1] | void;

/** Two copies of the fixture, the second changed by `change` and saved. */
async function compared(change: (project: Project) => SavedWith | Promise<SavedWith>) {
  const was = await opened();
  const now = await opened();
  await saveProject(now.project, (await change(now.project)) ?? {});
  return await compareSettings(
    await openInMemory(was.dir, was.files),
    await openInMemory(now.dir, now.files),
  );
}

/** Changes the fixture's format, as the format designer would. */
const designed = async (change: (design: FormatDesign) => Partial<FormatDesign>) =>
  await compared(async (project) => {
    const found = await formatOf(project);
    await setFormatDesign(project, found, change(readFormatDesign(found)));
    return { formats: [found] };
  });

const style = (project: Project, id: string) => project.styles.find((held) => held.id === id)!;

describe("a style's format", () => {
  it('reads the look of its sample as typed fields', async () => {
    const { project } = await opened();
    const styled = { ...style(project, STYLES.heading), format: readDocumentText(SAMPLE) };
    expect(styleFormat(styled)).toEqual({
      type: 'Para+Char',
      font: 'Menlo',
      size: 11,
      bold: true,
      italic: false,
      alignment: 'center',
      leftIndent: 36,
      firstIndent: -18,
      rightIndent: 12,
      spaceBefore: 12,
      spaceAfter: 6,
      lineSpacing: { times: 1.5 },
      next: undefined,
      shortcut: undefined,
      box: undefined,
    });
  });

  it('reads an exact line height in points, and a face that is bold by its name', async () => {
    const exact = String.raw`{\rtf1\ansi{\fonttbl\f0\fswiss Helvetica-Bold;}\pard\sl280\slmult0\f0 x\par}`;
    const { project } = await opened();
    const look = styleFormat({
      ...style(project, STYLES.heading),
      format: readDocumentText(exact),
    });
    expect(look).toMatchObject({ font: 'Helvetica-Bold', bold: true, lineSpacing: { points: 14 } });
  });

  it('sets nothing for a style with an empty sample', async () => {
    const { project } = await opened();
    const quote = { ...style(project, STYLES.blockQuote), format: readDocumentText('') };
    expect(styleFormat(quote)).toMatchObject({
      type: 'Para',
      font: undefined,
      size: undefined,
      bold: false,
    });
  });
});

describe("comparing two versions' settings", () => {
  it('finds nothing in a project saved again', async () => {
    expect(await compared(() => {})).toEqual(NOTHING);
  });

  it('reads each compile format of each version once', async () => {
    const [was, now] = [await opened(), await opened()];
    for (const side of [was, now]) {
      await saveProject(side.project, await copyFormat(side.project, 'Manuscript'));
    }
    const before = await openInMemory(was.dir, was.files);
    const after = await openInMemory(now.dir, now.files);
    const reads = [was, now].map(({ files }) => vi.spyOn(files.promises, 'readFile'));
    await compareSettings(before, after);
    const formatReads = reads.map((read) =>
      read.mock.calls.map(([file]) => file).filter((file) => file.endsWith(FORMAT_EXTENSION)),
    );
    for (const [side, files] of formatReads.entries()) {
      const held = (await listFormats([before, after][side]!)).map(({ file }) => file);
      expect(files.toSorted()).toEqual(held.toSorted());
    }
  });

  it('reads no compile format when the caller gives them, and finds the same', async () => {
    const [was, now] = [await opened(), await opened()];
    await saveProject(now.project, await copyFormat(now.project, 'Manuscript'));
    const before = await openInMemory(was.dir, was.files);
    const after = await openInMemory(now.dir, now.files);
    const formats = await readComparedFormats(before, after);
    const reads = [was, now].map(({ files }) => vi.spyOn(files.promises, 'readFile'));
    const given = await compareSettings(before, after, formats);
    const formatReads = reads.flatMap((read) =>
      read.mock.calls.map(([file]) => file).filter((file) => file.endsWith(FORMAT_EXTENSION)),
    );
    expect(formatReads).toEqual([]);
    expect(given.formats).not.toEqual([]);
    expect(given).toEqual(await compareSettings(before, after));
  });

  it("gives a style's changed look field by field, with both looks to draw", async () => {
    const changes = await compared((project) => {
      style(project, STYLES.codeBlock).format = readDocumentText(SAMPLE);
    });
    const [code] = changes.styles;
    expect(code).toMatchObject({ kind: 'style', name: 'Code Block', change: 'changed' });
    expect(code!.fields).toContainEqual({ field: 'font', was: 'Helvetica', now: 'Menlo' });
    expect(code!.fields).toContainEqual({ field: 'size', was: 12, now: 11 });
    expect(code!.fields).toContainEqual({ field: 'bold', was: false, now: true });
    expect(code!.now).toMatchObject({ font: 'Menlo', spaceBefore: 12 });
    expect(code!.was).toMatchObject({ font: 'Helvetica' });
  });

  it("gives a change to a style's tab stops and adornments, as it does for its look", async () => {
    const changes = await compared((project) => {
      style(project, STYLES.codeBlock).format = readDocumentText(ADORNED);
    });
    expect(changes.styles[0]!.fields).toEqual([
      { field: 'tabStops', was: undefined, now: [{ points: 36, alignment: 'left' }] },
      { field: 'underline', was: false, now: true },
      { field: 'color', was: undefined, now: '#ff0000' },
    ]);
    expect(changes.other).toEqual([]);
  });

  it('names the next style by its name, not its ID', async () => {
    const changes = await compared((project) => {
      style(project, STYLES.heading).next = STYLES.blockQuote;
    });
    expect(changes.styles[0]!.fields).toEqual([
      { field: 'next', was: undefined, now: 'Block Quote' },
    ]);
  });

  it('says a style was added, removed or renamed, matched by ID', async () => {
    const changes = await compared((project) => {
      style(project, STYLES.blockQuote).name = 'Quote';
      project.styles.push({ ...style(project, STYLES.marked), id: 'S-NEW', name: 'New Notes' });
      project.styles = project.styles.filter(({ id }) => id !== STYLES.marked);
    });
    expect(changes.styles).toMatchObject([
      { name: 'Quote', wasName: 'Block Quote', change: 'renamed', fields: [] },
      { name: 'New Notes', change: 'added' },
      { name: 'Marked', change: 'removed' },
    ]);
  });

  it("gives the compile's choices that changed, under the compile", async () => {
    const changes = await compared((project) => {
      project.compileSettings!.projectSettings.options.removeFootnotes = false;
    });
    expect(changes.compile).toMatchObject([
      {
        kind: 'compile',
        change: 'changed',
        fields: [{ field: 'removeFootnotes', was: true, now: false }],
      },
    ]);
  });

  it("leaves out the compile's current file type and last-used formats", async () => {
    const changes = await compared((project) => {
      project.compileSettings!.currentFileType = 'other';
      project.compileSettings!.lastUsedFormats = { mmd: 'Somewhere Else' };
    });
    expect(changes).toEqual(NOTHING);
  });

  it("gives a format's own changes, and its separators part by part", async () => {
    const changes = await designed(({ textSeparators }) => ({
      removeSmartPunctuation: false,
      textSeparators: { ...textSeparators, between: 'Single' },
    }));
    expect(changes.formats).toMatchObject([
      {
        name: 'Fixture Format',
        changes: [
          {
            kind: 'format',
            change: 'changed',
            fields: [
              { field: 'textSeparators', part: 'between', was: 'Double', now: 'Single' },
              { field: 'removeSmartPunctuation', was: true, now: false },
            ],
          },
        ],
      },
    ]);
  });

  it('compares layouts by ID, not by their place, with the section types that use them', async () => {
    const changes = await designed(({ layouts }) => ({
      layouts: layouts
        .toReversed()
        .map((layout) =>
          layout.id === 'L-HEADING'
            ? { ...layout, titlePrefix: 'Chapter <$n>: ', synopsis: true }
            : layout,
        ),
    }));
    expect(changes.formats[0]!.changes).toMatchObject([
      {
        kind: 'layout',
        name: 'Heading',
        change: 'changed',
        usedBy: ['Heading'],
        fields: [
          { field: 'synopsis', was: false, now: true },
          { field: 'titlePrefix', was: '', now: 'Chapter <$n>: ' },
        ],
      },
    ]);
    expect(changes.formats[0]!.changes[0]!.now).toMatchObject({ titlePrefix: 'Chapter <$n>: ' });
  });

  it('says a layout was added, removed or renamed', async () => {
    const was = await opened({
      format: ({ sectionLayouts }: Scrformat) => {
        sectionLayouts.push({ name: 'Old', id: 'L-OLD', include: { text: true } });
      },
    });
    const now = await opened();
    const found = await formatOf(now.project);
    const { layouts } = readFormatDesign(found);
    await setFormatDesign(now.project, found, {
      layouts: [
        ...layouts.map((layout) =>
          layout.id === 'L-HEADING' ? { ...layout, name: 'Chapter' } : layout,
        ),
        newLayoutDesign('Appendix'),
      ],
    });
    await saveProject(now.project, { formats: [found] });
    const changes = await compareSettings(
      await openInMemory(was.dir, was.files),
      await openInMemory(now.dir, now.files),
    );
    expect(changes.formats[0]!.changes).toMatchObject([
      { kind: 'layout', name: 'Chapter', wasName: 'Heading', change: 'renamed', fields: [] },
      { kind: 'layout', name: 'Appendix', change: 'added' },
      { kind: 'layout', name: 'Old', change: 'removed' },
    ]);
  });

  it("gives a section type's new layout by the section type, both by name", async () => {
    const changes = await compared(async (project) => {
      const format = await formatOf(project);
      setFormatChoices(project, format, {
        layouts: { 'T-HEADING': 'L-HEADING', 'T-SECTION': 'L-HEADING' },
      });
    });
    expect(changes.formats).toMatchObject([
      {
        changes: [
          {
            kind: 'format',
            fields: [{ field: 'layouts', part: 'Section', was: 'Text Section', now: 'Heading' }],
          },
        ],
      },
    ]);
  });

  it('gives the Project Settings tabs in their order, each list matched by ID', async () => {
    const changes = await compared((project) => {
      project.customFields.find(({ id }) => id === 'ready')!.title = 'Finished';
      project.labelSettings.labels.push({ id: '9', name: 'Draft 2' });
      project.statusSettings.defaultId = '2';
      project.sectionTypes.definitions.push({ id: 'T-APPENDIX', name: 'Appendix' });
      project.sectionTypes.levels.files = ['T-APPENDIX'];
    });
    expect(changes.project).toMatchObject([
      {
        tab: 'custom-fields',
        changes: [{ kind: 'custom-field', name: 'Finished', wasName: 'Ready', change: 'renamed' }],
      },
      {
        tab: 'lists',
        changes: [
          { kind: 'label', name: 'Draft 2', change: 'added' },
          { kind: 'status-list', change: 'changed', fields: [{ field: 'default', now: 'Done' }] },
        ],
      },
      {
        tab: 'section-types',
        changes: [
          { kind: 'section-type', name: 'Appendix', change: 'added' },
          {
            kind: 'section-levels',
            fields: [{ field: 'files', was: ['Section'], now: ['Appendix'] }],
          },
        ],
      },
    ]);
  });

  it('keeps a setting with no design under other settings, by its key', async () => {
    const changes = await compared((project) => {
      project.autoComplete = [...(project.autoComplete ?? []), { scope: 'All', word: 'Grimoire' }];
    });
    expect(changes).toMatchObject({
      styles: [],
      project: [],
      other: [{ kind: 'other', name: 'autoComplete' }],
    });
    expect(changes.other[0]!.changes.length).toBeGreaterThan(0);
  });

  it("keeps a style's change its look does not show under other settings", async () => {
    const changes = await compared((project) => {
      style(project, STYLES.bullets).lists = ['•'];
    });
    expect(changes).toMatchObject({ styles: [], other: [{ name: 'styles/Bullet List' }] });
  });

  it('says a format of the project was added or removed, by its name', async () => {
    const added = await compared((project) => copyFormat(project, 'Manuscript'));
    expect(added.formats).toMatchObject([
      { name: 'Manuscript', changes: [{ kind: 'format', change: 'added' }] },
    ]);
    const { dir: was, files: withCopy, project } = await opened();
    await saveProject(project, await copyFormat(project, 'Manuscript'));
    const removedFrom = memoryFiles(withCopy.all());
    const left = await openInMemory(was, removedFrom);
    await saveProject(left, await removeFormat(left, 'Fixture Format'));
    const removed = await compareSettings(
      await openInMemory(was, withCopy),
      await openInMemory(was, removedFrom),
    );
    expect(removed.formats).toMatchObject([
      { name: 'Fixture Format', changes: [{ change: 'removed' }] },
    ]);
  });

  it("gives a format's own setting for a style, under the format", async () => {
    const changes = await designed(({ styles }) => ({
      styles: styles.map((held) => (held.id === 'F-QUOTE' ? { ...held, prefix: '> ' } : held)),
    }));
    expect(changes.formats[0]!.changes).toMatchObject([
      {
        kind: 'format-style',
        name: 'Block Quote',
        fields: [{ field: 'prefix', was: '', now: '> ' }],
      },
    ]);
  });

  it("keeps a format's change its design does not show under other settings", async () => {
    const was = await opened();
    const now = await opened({
      format: (format: { transformations?: { plainTextConversion?: object } }) => {
        format.transformations = {
          ...format.transformations,
          plainTextConversion: { state: 'Off', conversion: 'Kept' },
        };
      },
    });
    const changes = await compareSettings(was.project, now.project);
    expect(changes).toMatchObject({ formats: [], other: [{ name: 'formats/Fixture Format' }] });
  });

  it("keeps another format's choices under other settings, as the compile's", async () => {
    const changes = await compared((project) => {
      project.compileSettings!.formats.push({ id: 'BUILT-IN', sectionLayouts: [] });
    });
    expect(changes).toMatchObject({ compile: [], other: [{ name: 'compile' }] });
  });

  it('compares a project never compiled with one that was, as other settings', async () => {
    const never = await opened({ neverCompiled: true });
    const changes = await compareSettings(never.project, (await opened()).project);
    expect(changes).toMatchObject({ compile: [], other: [{ name: 'compile' }] });
    expect(
      await compareSettings(never.project, (await opened({ neverCompiled: true })).project),
    ).toEqual(NOTHING);
  });

  it('names an ID nothing defines by the ID', async () => {
    const changes = await compared(async (project) => {
      style(project, STYLES.heading).next = 'S-GONE';
      project.labelSettings.defaultId = 'GONE';
      project.sectionTypes.levels.files = ['T-GONE'];
      setFormatChoices(project, await formatOf(project), { layouts: { 'T-GONE': 'L-GONE' } });
    });
    expect(changes.styles[0]!.fields).toEqual([{ field: 'next', was: undefined, now: 'S-GONE' }]);
    expect(changes.formats[0]!.changes[0]!.fields).toContainEqual({
      field: 'layouts',
      part: 'T-GONE',
      was: undefined,
      now: 'L-GONE',
    });
    expect(changes.project[0]!.changes).toContainEqual(
      expect.objectContaining({
        kind: 'label-list',
        fields: [{ field: 'default', was: 'No Label', now: 'GONE' }],
      }),
    );
    expect(changes.project[1]!.changes[0]!.fields).toEqual([
      { field: 'files', was: ['Section'], now: ['T-GONE'] },
    ]);
  });

  it('names a section type nothing defines that uses a changed layout by its ID', async () => {
    const changes = await compared(async (project) => {
      const found = await formatOf(project);
      setFormatChoices(project, found, { layouts: { 'T-GONE': 'L-HEADING' } });
      await setFormatDesign(project, found, {
        layouts: readFormatDesign(found).layouts.map((layout) =>
          layout.id === 'L-HEADING' ? { ...layout, synopsis: true } : layout,
        ),
      });
      return { formats: [found] };
    });
    expect(changes.formats[0]!.changes).toContainEqual(
      expect.objectContaining({ kind: 'layout', name: 'Heading', usedBy: ['T-GONE'] }),
    );
  });
});
