/** Bare sections whose layout has lists, tables, links, pictures or styles in its prefix or suffix. */
import type { DocumentText } from '../src/document/document.ts';
import type { CompileWarning } from '../src/compile/compile-contents.ts';
import { compileModel } from '../src/compile/compile.ts';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import { readModel } from '../src/project/model.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from '../src/compile/scrformat-layouts.ts';
import { compile, layouts, linkTo } from './compile-project.ts';
import type { FixtureOptions } from './fixture.ts';
import { field, fixtureProject } from './fixture.ts';
import { bare } from './round-trip.ts';
import { link, LIST, listItem, PARA, PLAIN, table } from './rtf-builder.ts';
import { inStyle, PICTURE } from './setting-trial.ts';

/** Two items with a text each. */
export const ITEMS = [
  { id: 'A', title: 'Alpha', text: 'One' },
  { id: 'B', title: 'Beta', text: 'Two' },
];

/** The text of a layout's prefix or suffix, whose style markers number these styles. */
export const own = (rtf: string, styleIds: string[] = []): DocumentText => ({
  ...field(rtf),
  styleIds,
});

/** Bare sections, whose text layout this changes. */
export const changed =
  (change: (layout: SectionLayoutModel, format: Scrformat) => void) => (format: Scrformat) => {
    bare(format);
    change(layouts(format).textSection, format);
  };

/** Bare sections with this prefix. */
export const prefixed = (rtf: string, styleIds?: string[]) =>
  changed((layout) => void (layout.prefix = { document: own(rtf, styleIds) }));

/** Bare sections with this suffix. */
export const suffixed = (rtf: string, styleIds?: string[]) =>
  changed((layout) => void (layout.suffix = { document: own(rtf, styleIds) }));

/** A format whose prefix has the text `red` in a style of its own, with these options. */
export const ownStyle = (over: Partial<FormatStyleModel>) =>
  changed((layout, format) => {
    layout.prefix = { document: own(`${inStyle('red')} blue${PARA}`, ['F-OWN']) };
    const ends = { prefix: '[', suffix: ']', paraPrefix: '>', paraSuffix: '<' };
    format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', ...ends, ...over });
  });

/** The compile of the two items. */
export const written = (
  format: (format: Scrformat) => void,
  options: Partial<FixtureOptions> = {},
) => compile({ items: ITEMS, format, ...options });

/** A list with a list in it. */
export const BULLETS = `${LIST}${listItem(1, 0, '-', 'red')}${listItem(1, 1, '-', 'blue')}`;
/** A numbered list. */
export const NUMBERS = `${LIST}${listItem(2, 0, '1.', 'red')}${listItem(2, 0, '2.', 'blue')}`;
/** A table whose cell has a placeholder. */
export const TABLE = table([
  [{ text: 'a' }, { text: 'b' }],
  [{ text: '<$title>' }, { text: 'd' }],
]);

/** Rich text converted to Markdown. */
export const converting = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = { convert: true });

/** A list whose last item has no paragraph break. */
export const OPEN_LIST = `${LIST}${listItem(1, 0, '-', 'red').slice(0, -PARA.length)}`;

/** A layout that writes the text alone, with this change. */
export const untitled = (change: (layout: SectionLayoutModel) => void) =>
  changed((layout) => {
    layout.include = { text: true };
    change(layout);
  });

/** The compile of the first item, with each warning that it gives. */
export async function warned(
  format: (format: Scrformat) => void,
  options: Partial<FixtureOptions> = {},
): Promise<{ text: string; warnings: string[] }> {
  const project = await fixtureProject({ items: [ITEMS[0]!], format, ...options });
  const warnings: string[] = [];
  const onWarning = ({ message }: CompileWarning) => void warnings.push(message);
  const text = await compileModel(await readModel(project, undefined, onWarning), { onWarning });
  return { text, warnings };
}

/** A list, and a paragraph after it. */
export const LISTED = `${BULLETS}${PLAIN}`;

/** Bare sections with this suffix after the subdocuments. */
export const afterSubdocuments = (rtf: string, styleIds?: string[]) =>
  changed((layout) => void (layout.suffix = { afterSubdocs: true, document: own(rtf, styleIds) }));

/** What a prefix or suffix can hold besides text. */
export interface Kind {
  kind: string;
  rtf: string;
  ids?: string[];
}

/** One of each. */
export const KINDS: Kind[] = [
  { kind: 'a list', rtf: LISTED },
  { kind: 'a table', rtf: `${TABLE}${PLAIN}` },
  { kind: 'a web link', rtf: `${link('https://example.com', 'on')}${PARA}` },
  { kind: 'a document link', rtf: `see ${linkTo('A', 'on')}${PARA}` },
  { kind: 'a picture', rtf: `${PICTURE}${PARA}` },
  { kind: 'a style', rtf: `${inStyle('red')}${PARA}`, ids: ['F-MARKED'] },
];

/** Each place where a layout writes text of its own, with a paragraph break between it and the item. */
export const PLACES = [
  { place: 'a prefix', format: ({ rtf, ids }: Kind) => prefixed(rtf, ids) },
  { place: 'a suffix', format: ({ rtf, ids }: Kind) => suffixed(`${PARA}${rtf}`, ids) },
  {
    place: 'a suffix after the subdocuments',
    format: ({ rtf, ids }: Kind) => afterSubdocuments(`${PARA}${rtf}`, ids),
  },
];
