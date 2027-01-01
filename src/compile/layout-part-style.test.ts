import { describe, expect, it } from 'vite-plus/test';
import {
  BOTH_KINDS,
  CHARACTER_SAMPLE,
  ON_CHARACTERS,
  PART_SAMPLES,
} from '../../test/scrivener-part-samples.ts';
import type { PartSample } from '../../test/scrivener-part-samples.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { documentRtf, readDocumentText } from '../document/document.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { formatOf, opened, withLayout } from '../../test/format-design-project.ts';
import type { FoundFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { LAYOUT_PARTS, layoutStyles } from './layout-styles.ts';
import { duplicateLayoutDesign } from './new-layout-design.ts';
import type { Scrformat } from './scrformat.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { dropPartStyle, partStylesDesign, setPartStyles } from './layout-part-style.ts';
import type { PartStylesDesign } from './layout-part-style.ts';
import { newLayoutFormatting } from './new-layout-formatting.ts';
import type { FormattingSample, SectionLayoutModel } from './scrformat-layouts.ts';

const { dir, held } = heldFixture('check-editor.scriv');
const files: Styles['files'] = (await openInMemory(dir, held())).files;

/** A layout with Scrivener's plain samples, and these in place of some. */
const layoutWith = (
  samples: Partial<Record<string, FormattingSample>> = {},
): SectionLayoutModel => ({
  name: 'Section',
  id: 'L',
  formatting: { ...newLayoutFormatting(), ...samples },
});

/** The layout whose part Scrivener put in its style. */
const scrivenersOwn = ({ part, rtf, style }: PartSample) =>
  layoutWith({ [part]: { styleIds: [style.id], document: readDocumentText(rtf) } });

/** A plain sample, as Vellum-Export holds one for a part in no style. */
const PLAIN =
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2577\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n{\\colortbl;\\red255\\green255\\blue255;}\n\\pard\\pardirnatural\n\\f0\\fs24 \\cf0 Attributes}';

/** The plain sample in another font and size, after the font of the markers. */
const plainIn = (font: string, look: string) =>
  PLAIN.replace('Helvetica;', `Helvetica;\\f1\\froman\\fcharset0 ${font};`).replace(
    '\\f0\\fs24',
    `\\f1${look}`,
  );

/** The plain sample in the look of its part that the style leaves as it is. */
function plainFor({ format, part, style: { fontChange } }: PartSample) {
  if (format === 'Part Styles') {
    return part === 'subtitles'
      ? plainIn('Palatino-Italic', '\\i\\fs26')
      : plainIn('Palatino-Roman', '\\fs26');
  }
  return fontChange === 'Size' ? plainIn('Palatino-Roman', '\\fs24') : PLAIN;
}

/** What a sample holds from its paragraph on: after the head, whose fonts and version it keeps. */
const bodyOf = (rtf: string) => rtf.slice(rtf.indexOf('\\pard'));

/** What a layout holds, each sample with its styles and its RTF. */
const heldBy = ({ formatting }: SectionLayoutModel) =>
  Object.fromEntries(
    LAYOUT_PARTS.map((part) => {
      const { styleIds, document } = formatting![part]!;
      return [part, { styleIds, rtf: documentRtf(document) }];
    }),
  );
/** A sample in these styles, each by its kind. */
const inStyles = (...kinds: ('Ps' | 'Cs')[]): FormattingSample => ({
  styleIds: kinds.map((_, at) => ['FIRST', 'SECOND'][at]!),
  document: readDocumentText(
    kinds.reduce((text, kind, at) => `<$Scr_${kind}::${at}>${text}<!$Scr_${kind}::${at}>`, 'x'),
  ),
});

/** A design that gives only paragraph styles. */
const inParagraph = (partStyles: PartStylesDesign) => ({ partStyles, characterStyles: {} });

describe('the paragraph style of a part of a layout', () => {
  it.each(PART_SAMPLES)('reads as $format holds it on its $part', (sample) => {
    expect(partStylesDesign(scrivenersOwn(sample)).partStyles[sample.part]).toBe(sample.style.id);
  });

  it.each(PART_SAMPLES)(
    'goes off the $part of $format, and back as Scrivener wrote it',
    (sample) => {
      const { part, rtf, style } = sample;
      const layout = scrivenersOwn(sample);
      dropPartStyle(layout, style.id);
      const { styleIds, document } = layout.formatting![part]!;
      expect(styleIds).toBeUndefined();
      expect(documentRtf(document)).not.toContain('$Scr_Ps');
      setPartStyles(layout, inParagraph({ [part]: style.id }), [style], files);
      expect(layout.formatting![part]!.styleIds).toEqual([style.id]);
      expect(documentRtf(layout.formatting![part]!.document)).toBe(rtf);
    },
  );

  it.each(PART_SAMPLES)('goes on a plain $part with the codes that $format has', (sample) => {
    const { part, rtf, style } = sample;
    const layout = layoutWith({ [part]: { document: readDocumentText(plainFor(sample)) } });
    setPartStyles(layout, inParagraph({ [part]: style.id }), [style], files);
    expect(bodyOf(documentRtf(layout.formatting![part]!.document))).toBe(bodyOf(rtf));
  });

  const sample = PART_SAMPLES.find(({ format }) => format === 'Vellum-Export');
  const { style } = sample!;
  const char = { ...style, name: 'Span', id: 'SPAN', type: 'Char' };
  const other = { name: 'Other', id: 'OTHER', type: 'Para' };
  const formats = [style, char, other];
  it('changes that part alone, and leaves every other byte', () => {
    const layout = layoutWith({ metadata: inStyles('Ps'), titlePrefix: inStyles('Cs') });
    const was = heldBy(layout);
    const { partStyles, characterStyles } = partStylesDesign(layout);
    const changed = { partStyles: { ...partStyles, title: style.id }, characterStyles };
    setPartStyles(layout, changed, formats, files);
    const now = heldBy(layout);
    expect(now.title).not.toEqual(was.title);
    expect({ ...now, title: was.title }).toEqual(was);
  });

  it.each(PART_SAMPLES)('goes off the $part of $format with none, and leaves its look', (own) => {
    const { part, rtf, style: its } = own;
    const layout = scrivenersOwn(own);
    const lookOf = () => layoutStyles({ ...layout.formatting, override: true }, String)[part];
    const { paragraph, ...look } = lookOf()!;
    setPartStyles(layout, inParagraph({ [part]: '' }), [its], files);
    const left = layout.formatting![part]!;
    expect(left.styleIds).toBeUndefined();
    expect(documentRtf(left.document)).toBe(rtf.replaceAll(/<!?\$Scr_Ps::0>/g, ''));
    expect(paragraph).toBe(its.id);
    expect(lookOf() ?? {}).toEqual(look);
  });

  it('gives no design to a part in several styles of one kind or with no sample', () => {
    const layout = layoutWith({ title: inStyles('Cs'), text: inStyles('Ps', 'Ps') });
    delete layout.formatting!.titleSuffix;
    const none = { titlePrefix: '', metadata: '', synopsis: '', notes: '', subtitles: '' };
    expect(partStylesDesign(layout)).toEqual({
      partStyles: { ...none, title: '' },
      characterStyles: { ...none, title: 'FIRST' },
    });
    expect(partStylesDesign({ name: 'Bare', id: 'B' })).toEqual({
      partStyles: {},
      characterStyles: {},
    });
  });

  it('takes the place of several styles', () => {
    const layout = layoutWith({ title: inStyles('Ps', 'Ps') });
    setPartStyles(layout, inParagraph({ title: other.id }), formats, files);
    expect(layout.formatting!.title!.styleIds).toEqual([other.id]);
    const rtf = documentRtf(layout.formatting!.title!.document);
    expect(rtf.match(/Scr_[PC]s::\d/g)).toEqual(['Scr_Ps::0', 'Scr_Ps::0']);
  });

  it('goes around each paragraph of a sample, an empty one too', () => {
    const layout = layoutWith({ title: { document: readDocumentText('one\\par\\par two') } });
    setPartStyles(layout, inParagraph({ title: other.id }), formats, files);
    expect(partStylesDesign(layout).partStyles.title).toBe(other.id);
    expect(layout.formatting!.title!.document.paragraphs).toHaveLength(3);
  });

  it('leaves the other style of a part where one goes, by its new number', () => {
    const layout = layoutWith({ notes: inStyles('Ps', 'Cs') });
    dropPartStyle(layout, 'FIRST');
    expect(layout.formatting!.notes!.styleIds).toEqual(['SECOND']);
    const rtf = documentRtf(layout.formatting!.notes!.document);
    expect(rtf.match(/Scr_[PC]s::\d/g)).toEqual(['Scr_Cs::0', 'Scr_Cs::0']);
    dropPartStyle({ name: 'Bare', id: 'B' }, 'FIRST');
  });

  it('refuses a part with no sample, a style that the format lacks and one of characters', () => {
    const layout = layoutWith();
    const put = (id: string) => () =>
      setPartStyles(layout, inParagraph({ title: id }), formats, files);
    expect(put('GONE')).toThrow('The format has no style with the ID "GONE".');
    expect(put(char.id)).toThrow('styles only characters');
    delete layout.formatting!.title;
    expect(put(style.id)).toThrow('has no sample of that part');
  });
});

/** A layout whose synopsis Scrivener put in these styles. */
const synopsisIn = (sample: string, ...its: { id: string }[]) =>
  layoutWith({
    synopsis: { styleIds: its.map(({ id }) => id), document: readDocumentText(sample) },
  });
/** The RTF of the synopsis of a layout. */
const rtfOf = (layout: SectionLayoutModel) => documentRtf(layout.formatting!.synopsis!.document);

describe('the character style of a part of a layout', () => {
  const { paragraph, character, rtf } = BOTH_KINDS;
  const styles = [paragraph, character];
  const put = (layout: SectionLayoutModel, id: string) =>
    setPartStyles(layout, { partStyles: {}, characterStyles: { synopsis: id } }, styles, files);

  it('reads beside the paragraph style, as Scrivener holds both', () => {
    const layout = synopsisIn(rtf, ...styles);
    expect(partStylesDesign(layout).partStyles.synopsis).toBe(paragraph.id);
    expect(partStylesDesign(layout).characterStyles.synopsis).toBe(character.id);
  });

  it('goes off a part and back on alone, as Scrivener wrote it', () => {
    const layout = synopsisIn(CHARACTER_SAMPLE, ON_CHARACTERS);
    put(layout, '');
    expect(layout.formatting!.synopsis!.styleIds).toBeUndefined();
    expect(rtfOf(layout)).not.toContain('$Scr_');
    put(layout, character.id);
    expect(layout.formatting!.synopsis!.styleIds).toEqual([character.id]);
    expect(rtfOf(layout)).toBe(CHARACTER_SAMPLE);
  });

  it('goes off and back on around the paragraph style, as Scrivener wrote both', () => {
    const layout = synopsisIn(rtf, ...styles);
    put(layout, '');
    expect(layout.formatting!.synopsis!.styleIds).toEqual([paragraph.id]);
    expect(rtfOf(layout)).toBe(rtf.replaceAll(/<!?\$Scr_Cs::1>/g, ''));
    put(layout, character.id);
    expect(layout.formatting!.synopsis!.styleIds).toEqual([paragraph.id, character.id]);
    expect(rtfOf(layout)).toBe(rtf);
  });

  const OWN_LOOK =
    '{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;}\\pard\\sb480\\sa240\\qc\\f0\\b\\fs48 <$Scr_Ps::0>Title<!$Scr_Ps::0>}';
  it.each([
    ['of the type Paragraph', [paragraph, character]],
    ['of both types', [{ ...paragraph, type: 'Para+Char' }, character]],
    ['that is gone from the format', [character]],
  ])('changes nothing else of a part in a paragraph style %s', (_name, before) => {
    const layout = synopsisIn(OWN_LOOK, paragraph);
    const partOf = () => layout.formatting!.synopsis!;
    const looksOf = () =>
      partOf().document.paragraphs.map(({ format, content }) => ({
        format,
        text: content.filter(({ kind }) => kind === 'text'),
      }));
    const was = looksOf();
    const { partStyles } = partStylesDesign(layout);
    const characterStyles = { synopsis: character.id };
    setPartStyles(layout, { partStyles, characterStyles }, before, files);
    expect(partOf().styleIds).toEqual([paragraph.id, character.id]);
    expect(looksOf()).toEqual(was);
  });

  it('stays where the part takes another paragraph style, or none', () => {
    const layout = synopsisIn(CHARACTER_SAMPLE, ON_CHARACTERS);
    setPartStyles(layout, inParagraph({ synopsis: paragraph.id }), styles, files);
    expect(rtfOf(layout)).toBe(rtf);
    setPartStyles(layout, inParagraph({ synopsis: '' }), styles, files);
    expect(rtfOf(layout)).toBe(CHARACTER_SAMPLE);
  });

  it('takes the place of several styles of one kind', () => {
    const layout = layoutWith({ synopsis: inStyles('Ps', 'Ps') });
    put(layout, character.id);
    expect(layout.formatting!.synopsis!.styleIds).toEqual([character.id]);
    expect(rtfOf(layout).match(/Scr_[PC]s::\d/g)).toEqual(['Scr_Cs::0', 'Scr_Cs::0']);
  });

  it('refuses a paragraph style, and one that the format lacks', () => {
    const layout = layoutWith();
    expect(() => put(layout, paragraph.id)).toThrow('styles paragraphs');
    expect(() => put(layout, 'GONE')).toThrow('The format has no style with the ID "GONE".');
  });
});

const textOf = (found: FoundFormat) =>
  readFormatDesign(found).layouts.find(({ id }) => id === 'L-TEXT')!;
const titleOf = (found: FoundFormat) =>
  found.model.sectionLayouts.find(({ id }) => id === 'L-TEXT')!.formatting!.title!;

/** A project whose layout L-TEXT has Scrivener's samples and a title in the style Marked. */
async function styledProject() {
  const {
    dir: at,
    files: its,
    project,
  } = await opened({
    format: (format: Scrformat) => {
      const text = format.sectionLayouts.find(({ id }) => id === 'L-TEXT')!;
      text.formatting = newLayoutFormatting();
    },
  });
  const found = await formatOf(project);
  const marked = found.model.styles!.find(({ name }) => name === 'Marked')!.id;
  const change = withLayout({
    partStyles: { ...textOf(found).partStyles, title: marked },
  });
  await setFormatDesign(project, found, change(readFormatDesign(found)));
  const reread = async () => {
    await saveProject(project, { formats: [found] });
    return await formatOf(await openInMemory(at, its));
  };
  return { project, found, marked, reread };
}

describe("a format's design with the styles of a layout's parts", () => {
  it('is in the file that Scrivener reads, and comes back from it', async () => {
    const { marked, reread } = await styledProject();
    const now = await reread();
    expect(textOf(now).partStyles.title).toBe(marked);
    expect(titleOf(now).styleIds).toEqual([marked]);
    expect(documentRtf(titleOf(now).document)).toContain('<$Scr_Ps::0>');
  });

  it('follows a style to its new name', async () => {
    const { project, found, marked, reread } = await styledProject();
    const { styles } = readFormatDesign(found);
    await setFormatDesign(project, found, {
      styles: styles.map((each) => (each.id === marked ? { ...each, name: 'Renamed' } : each)),
    });
    const now = await reread();
    expect(textOf(now).partStyles.title).toBe(marked);
    expect(now.model.styles!.find(({ id }) => id === marked)!.name).toBe('Renamed');
  });

  it('loses a style that the format loses, with its codes', async () => {
    const { project, found, marked, reread } = await styledProject();
    const { styles } = readFormatDesign(found);
    await setFormatDesign(project, found, { styles: styles.filter(({ id }) => id !== marked) });
    const now = await reread();
    expect(textOf(now).partStyles.title).toBe('');
    expect(titleOf(now).styleIds).toBeUndefined();
    expect(documentRtf(titleOf(now).document)).not.toContain('$Scr_Ps');
  });

  it('gives a copy of a layout its styles, but for one that the format lacks', async () => {
    const { project, found, marked, reread } = await styledProject();
    const { layouts } = readFormatDesign(found);
    const copy = duplicateLayoutDesign(textOf(found));
    copy.partStyles.titlePrefix = 'GONE';
    await setFormatDesign(project, found, { layouts: [...layouts, copy] });
    const { partStyles } = readFormatDesign(await reread()).layouts.at(-1)!;
    expect(partStyles).toMatchObject({ title: marked, titlePrefix: '' });
  });
});
