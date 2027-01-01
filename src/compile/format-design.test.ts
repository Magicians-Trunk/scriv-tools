import { describe, expect, it } from 'vite-plus/test';
import { writeFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { NO_SEPARATOR } from './design-choices.ts';
import type { FormatDesign, LayoutDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { newStyleDesign } from './new-layout-design.ts';
import { newLayoutDesign } from './new-layout-design.ts';
import { opened, formatOf, compiledWith, withLayout } from '../../test/format-design-project.ts';

describe('a format design', () => {
  it('reads the format', async () => {
    const { project } = await opened();
    const design = readFormatDesign(await formatOf(project));
    expect(design.name).toBe('Fixture Format');
    expect(design.layouts.map(({ id }) => id)).toEqual(['L-HEADING', 'L-TEXT']);
    expect(design.layouts[1]).toMatchObject({ text: true, titles: false, ownSeparators: false });
    expect(design.styles.length).toBeGreaterThan(0);
  });

  it('stops on a value that no format writes, as the compile stops on it', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const [style] = found.model.styles!;
    style!.type = 'Bold';
    expect(() => readFormatDesign(found)).toThrow(
      `Unsupported: Bold as the type of format style "${style!.name}". Set it to Para, Char or Para+Char`,
    );
    style!.type = 'Para';
    found.model.separatorSettings.textSeparators.afterOverride = {
      use: true,
      type: 'Rule',
      text: '',
    };
    expect(() => readFormatDesign(found)).toThrow(
      'Unsupported: Rule as the after separator of the documents. Set it to Single, Double, PageBreak, Custom or None',
    );
  });

  it('writes the same file when nothing changed', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const before = writeFormat(found);
    await setFormatDesign(project, found, readFormatDesign(found));
    expect(writeFormat(found)).toBe(before);
  });

  it('compiles a layout with what it was given', async () => {
    const text = await compiledWith(
      withLayout({
        titles: true,
        titlePrefix: 'Part: ',
        titleSuffix: ' (end)',
        hashCount: 3,
        prefix: 'BEFORE «é» {x}\n',
        suffix: 'AFTER',
      }),
    );
    expect(text).toContain('### Part: First (end)');
    expect(text).toContain('BEFORE «é» {x}');
    expect(text).toContain('AFTER');
    expect(text).not.toContain('file=');
  });

  it('sets a title in capitals, and each part of a section', async () => {
    const text = await compiledWith(
      withLayout({
        titles: true,
        titleCase: 'Uppercase',
        runIn: false,
        suffixInsideHashes: false,
        titleSuffix: 'x',
        text: false,
        notes: true,
        synopsis: true,
        uppercasedWords: 1,
        blankLine: '---',
        prefixAfterTitle: true,
        suffixAfterSubdocuments: true,
      }),
    );
    expect(text).toContain('FIRST');
    expect(text).not.toContain('two');
  });

  it('goes back to a title by its level, with no number of hashes', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const fixed = withLayout({ titles: true, hashCount: 2 });
    await setFormatDesign(project, found, fixed(readFormatDesign(found)));
    expect(found.model.sectionLayouts[1]?.titles?.mmdHashCount).toBe(2);
    const byLevel = withLayout({ hashCount: undefined });
    await setFormatDesign(project, found, byLevel(readFormatDesign(found)));
    expect(readFormatDesign(found).layouts[1]).not.toHaveProperty('hashCount');
    expect(found.model.sectionLayouts[1]?.titles).not.toHaveProperty('mmdHashCount');
  });

  it('writes a title with no hashes, against its text, for 0 of them', async () => {
    const none = withLayout({ titles: true, hashCount: 0 });
    expect(await compiledWith(none)).toContain('First\none');
    const { project } = await opened();
    const found = await formatOf(project);
    await setFormatDesign(project, found, none(readFormatDesign(found)));
    await setFormatDesign(
      project,
      found,
      withLayout({ titleSuffix: '!' })(readFormatDesign(found)),
    );
    expect(readFormatDesign(found).layouts[1]?.hashCount).toBe(0);
  });

  it('places a title prefix and suffix inside the hashes, or each outside them', async () => {
    const titled = { titles: true, hashCount: 2, titlePrefix: 'P ', titleSuffix: ' S' };
    const closed = (change: Partial<LayoutDesign>) => (design: FormatDesign) => ({
      ...withLayout({ ...titled, ...change })(design),
      addClosingHashes: true,
    });
    expect(await compiledWith(closed({}))).toContain('## P First S ##\n');
    expect(await compiledWith(closed({ prefixInsideHashes: false }))).toContain(
      'P ## First S ##\n',
    );
    expect(await compiledWith(closed({ suffixInsideHashes: false }))).toContain(
      '## P First ## S\n',
    );
  });

  it('says where a prefix and suffix go only when it is outside the hashes', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const outside = withLayout({ prefixInsideHashes: false, suffixInsideHashes: false });
    await setFormatDesign(project, found, outside(readFormatDesign(found)));
    expect(found.model.sectionLayouts[1]?.titles).toMatchObject({
      prefix: { hashesInside: true },
      suffix: { hashesInside: true },
    });
    const inside = withLayout({ prefixInsideHashes: true, suffixInsideHashes: true });
    await setFormatDesign(project, found, inside(readFormatDesign(found)));
    const { prefix, suffix } = found.model.sectionLayouts[1]!.titles!;
    expect([prefix, suffix]).toEqual([{ text: '' }, { text: '' }]);
  });

  it('gives a layout separators of its own, or none after', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const own: Partial<LayoutDesign> = {
      ownSeparators: true,
      separatorBetween: 'Custom',
      separatorBetweenText: '@@@',
      separatorAfter: 'Custom',
      separatorAfterText: '%%%',
    };
    await setFormatDesign(project, found, withLayout(own)(readFormatDesign(found)));
    const layout = readFormatDesign(found).layouts[1]!;
    expect(layout).toMatchObject(own);
    const off = withLayout({ separatorAfter: NO_SEPARATOR });
    await setFormatDesign(project, found, off(readFormatDesign(found)));
    expect(readFormatDesign(found).layouts[1]?.separatorAfter).toBe(NO_SEPARATOR);
  });

  it('reads a layout with no separators of its own at all', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.sectionLayouts[1]!.separators;
    expect(readFormatDesign(found).layouts[1]?.ownSeparators).toBe(false);
  });

  it('changes the separators of folders and of text', async () => {
    const text = await compiledWith(({ textSeparators, folderSeparators }) => ({
      textSeparators: { ...textSeparators, between: 'Custom', betweenText: '***' },
      folderSeparators: { ...folderSeparators, between: 'PageBreak' },
    }));
    expect(text).toContain('***');
  });

  it('adds a layout, and refuses to remove one in use', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { layouts } = readFormatDesign(found);
    const added = newLayoutDesign('Added');
    await setFormatDesign(project, found, { layouts: [...layouts, added] });
    expect(readFormatDesign(found).layouts.at(-1)).toMatchObject({ name: 'Added', titles: true });
    await setFormatDesign(project, found, { layouts });
    expect(readFormatDesign(found).layouts).toHaveLength(2);
    await expect(async () => {
      await setFormatDesign(project, found, { layouts: layouts.slice(1) });
    }).rejects.toThrow('"Heading" is still used');
  });

  it('gives a new layout Ignore blank lines using styles, as Scrivener does', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { layouts } = readFormatDesign(found);
    await setFormatDesign(project, found, { layouts: [...layouts, newLayoutDesign('Added')] });
    expect(found.model.sectionLayouts.at(-1)!.blankLineSeparator).toEqual({
      skipStyles: true,
      text: '',
    });
    expect(readFormatDesign(found).layouts.at(-1)!.ignoreStyledBlankLines).toBe(true);
  });

  it('keeps Ignore blank lines using styles when the blank line separator changes', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const held = found.model.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
    held.blankLineSeparator = { skipStyles: true, text: '' };
    const withText = (change: Partial<LayoutDesign>) =>
      readFormatDesign(found).layouts.map((layout) =>
        layout.id === 'L-TEXT' ? { ...layout, ...change } : layout,
      );
    await setFormatDesign(project, found, { layouts: withText({ blankLine: '* * *' }) });
    expect(held.blankLineSeparator).toEqual({ skipStyles: true, text: '* * *' });
    await setFormatDesign(project, found, { layouts: withText({ ignoreStyledBlankLines: false }) });
    expect(held.blankLineSeparator).toEqual({ skipStyles: false, text: '* * *' });
  });

  it('hides the entry of a layout in a table of contents, and shows it again', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { layouts: before } = readFormatDesign(found);
    const hiding = (hideInContents: boolean) =>
      before.map((layout) => (layout.id === 'L-TEXT' ? { ...layout, hideInContents } : layout));
    await setFormatDesign(project, found, { layouts: hiding(true) });
    expect(readFormatDesign(found).layouts).toEqual(hiding(true));
    await setFormatDesign(project, found, { layouts: hiding(false) });
    expect(readFormatDesign(found).layouts).toEqual(before);
  });

  it('adds a style, changes one, and gives styles MultiMarkdown meanings', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { styles } = readFormatDesign(found);
    const added = { ...newStyleDesign('Aside', 'Para'), prefix: '<<', suffix: '>>' };
    const first = { ...styles[0]!, paraPrefix: '| ', deleteText: true };
    await setFormatDesign(project, found, {
      styles: [first, ...styles.slice(1), added],
      blockQuoteStyle: added.id,
      codeBlockStyle: '',
      codeSpanStyle: added.id,
      captionStyle: added.id,
    });
    const design = readFormatDesign(found);
    expect(design.styles.at(-1)).toMatchObject({ name: 'Aside', prefix: '<<', suffix: '>>' });
    expect(design.styles[0]).toMatchObject({ paraPrefix: '| ', deleteText: true });
    expect(design).toMatchObject({ blockQuoteStyle: added.id, codeBlockStyle: '' });
  });

  it('writes a format with no styles or settings yet', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { model } = found;
    delete model.styles;
    delete model.mmd;
    delete model.transformations;
    delete model.formattingOptions;
    delete model.titleLinks;
    delete model.footnotesAndComments;
    expect(readFormatDesign(found)).toMatchObject({ styles: [], commentTemplate: '' });
    const style = newStyleDesign('New', 'Char');
    await setFormatDesign(project, found, {
      styles: [style],
      removeSmartPunctuation: true,
      notesBeforeText: true,
      updateTitleLinks: true,
      annotationPrefix: '[',
      metadata: [{ key: 'a', value: 'b' }],
    });
    expect(readFormatDesign(found)).toMatchObject({
      removeSmartPunctuation: true,
      notesBeforeText: true,
      includeSubtitles: false,
      updateTitleLinks: true,
      annotationPrefix: '[',
      metadata: [{ key: 'a', value: 'b' }],
    });
    await setFormatDesign(project, found, { includeSubtitles: true });
    expect(readFormatDesign(found)).toMatchObject({
      includeSubtitles: true,
      notesBeforeText: true,
    });
  });

  it('changes the rest of the format', async () => {
    const text = await compiledWith(() => ({
      name: 'Renamed',
      removeSmartPunctuation: true,
      usePandocSyntax: true,
      addClosingHashes: true,
      includeSubtitles: true,
      annotationSuffix: ']',
      commentTemplate: '<$lnk>: <$cmt>',
      replacements: [{ replace: 'two', with: 'CHANGED', caseSensitive: true }],
    }));
    expect(text).toContain('one "words"');
    expect(text).toContain('CHANGED');
  });

  it('takes the template off with nothing in it', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await setFormatDesign(project, found, { commentTemplate: 'x' });
    expect(readFormatDesign(found).commentTemplate).toBe('x');
    await setFormatDesign(project, found, { commentTemplate: '' });
    expect(readFormatDesign(found).commentTemplate).toBe('');
  });

  it("keeps the place of the project's metadata", async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    found.model.mmd = {
      metadata: [
        { key: 'a', value: '1' },
        { isProjectMetadataPlaceholder: true, value: '' },
      ],
    };
    expect(readFormatDesign(found).metadata).toEqual([{ key: 'a', value: '1' }]);
    await setFormatDesign(project, found, {
      metadata: [
        { key: 'x', value: '1' },
        { key: 'y', value: '2' },
      ],
    });
    expect(found.model.mmd.metadata[1]?.isProjectMetadataPlaceholder).toBe(true);
    await setFormatDesign(project, found, { metadata: [] });
    expect(found.model.mmd.metadata).toHaveLength(1);
  });

  it("moves the project's metadata among the format's keys, takes it out and puts it back", async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const marker = { isProjectMetadataPlaceholder: true, value: '' };
    found.model.mmd = { metadata: [{ key: 'a', value: '1' }, marker] };
    expect(readFormatDesign(found).projectMetadataAt).toBe(1);
    await setFormatDesign(project, found, { projectMetadataAt: 0 });
    expect(found.model.mmd.metadata).toEqual([marker, { key: 'a', value: '1' }]);
    await setFormatDesign(project, found, { projectMetadataAt: undefined });
    expect(found.model.mmd.metadata).toEqual([{ key: 'a', value: '1' }]);
    expect(readFormatDesign(found).projectMetadataAt).toBeUndefined();
    await setFormatDesign(project, found, { projectMetadataAt: 1 });
    expect(found.model.mmd.metadata).toEqual([{ key: 'a', value: '1' }, marker]);
  });
});
