/**
 * The sections of project 1 of the sitting for the layout options, link targets, includes,
 * paragraph spacing and header levels, with the layouts and styles they use.
 */
import { setItem } from '../src/binder/binder-edit.ts';
import { addSectionType } from '../src/binder/list-names.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import type { FoundFormat } from '../src/compile/compile-format.ts';
import { changeFormatStyle } from '../src/compile/format-changes.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import type { LayoutDesign } from '../src/compile/format-design.ts';
import { setDesign } from '../src/compile/format-edit.ts';
import { assignLayout, layoutToChange, withLayout } from '../src/compile/format-names.ts';
import { setFormatSetting } from '../src/compile/register/setting-write.ts';
import type { SettingLocation } from '../src/compile/register/setting-write.ts';
import type { SettingId } from '../src/compile/register/setting-id.ts';
import { documentRtf } from '../src/document/document.ts';
import { changedBy } from '../src/edit/changed-by.ts';
import { addSittingItem, draftOf, saveStep } from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import { BULLET, LIST, listItem, PARA, PLAIN, rtfDocument, struck, table } from './rtf-builder.ts';
import { formatted, line, linesOf, plain, richText } from './sitting-text.ts';

/** Where the format's layouts are, in its file. */
const LAYOUT = 'CompileFormat/SectionLayouts/Layout';

/** The layout whose section prefix and suffix each hold a list and a table. */
export const PREFIX_BLOCKS = 'Option Prefix Blocks';

/** The layout whose section prefix ends in a list, with no paragraph after it. */
const PREFIX_LIST = 'Option Prefix List';

/** The layout whose section prefix and suffix have the spacing of Spacing Override. */
const SPACED_PREFIX = 'Option Spaced Prefix';

/** The layout whose title, title prefix and text samples are bold and italic. */
export const BOLD_PARTS = 'Option Bold Parts';

/** The layouts of the layout options, each with what it changes from a layout of title and text. */
export const OPTION_LAYOUTS: readonly { name: string; change?: Partial<LayoutDesign> }[] = [
  { name: 'Option Run-In', change: { runIn: true, titlePrefix: 'Run-in\n' } },
  { name: 'Option Padded' },
  { name: 'Option Separator' },
  { name: 'Option Section Prefix' },
  { name: 'Option Image Separator' },
  { name: PREFIX_BLOCKS },
  { name: PREFIX_LIST },
  {
    name: BOLD_PARTS,
    change: { titlePrefix: 'Bold ', overrideFormatting: true, synopsis: true },
  },
  { name: 'Option Closing Hashes', change: { titleSuffix: ' ##' } },
  { name: SPACED_PREFIX },
];

/** The layouts of the link targets, by what their titles have around them. */
export const LINK_LAYOUTS: readonly { name: string; change: Partial<LayoutDesign> }[] = [
  { name: 'Link Prefix Plain', change: { titlePrefix: 'Chapter ', titleSuffix: ' (end)' } },
  { name: 'Link Prefix Punctuation', change: { titlePrefix: 'Part 1:', titleSuffix: ' (end)' } },
  { name: 'Link Prefix Return', change: { titlePrefix: 'Part\n', titleSuffix: ' (end)' } },
  { name: 'Link Suffix Alone', change: { titleSuffix: ' (end)' } },
  {
    name: 'Link Hashes Outside',
    change: { titlePrefix: 'Above\n', titleSuffix: ' (end)', prefixInsideHashes: false },
  },
];

/** The format styles of the header levels: a plain one, one of raw markup, and one with a prefix. */
export const HEADING_STYLES = [
  { name: 'Plain Heading', change: {} },
  { name: 'Raw Heading', change: { rawMarkup: true } },
  { name: 'Prefixed Heading', change: { prefix: '## ' } },
] as const;

/** The style whose format sample has an HTML header level, which its text leaves to it. */
export const LEVEL_STYLE = 'Level Heading';

/** The custom separator of Option Separator, with a placeholder of the item and one of a counter. */
export const CUSTOM_SEPARATOR = '* <$title> <$n> *';

/** The custom separator of Option Image Separator, with an image tag. */
export const IMAGE_SEPARATOR = '<$img:sitting-image;w=60>';

/** The blank lines that Option Padded puts at the top of a page. */
export const PADDING = '3';

/** The overriding layout of the item Paragraph Spacing, whose title and text samples have spacing. */
export const SPACING_LAYOUT = 'Spacing Override';

/** The spacing of the paragraphs of the item Paragraph Spacing, in twips: 14 points and 7. */
export const EDITOR_SPACING = { spaceBefore: 280, spaceAfter: 140 } as const;

/** The font size of the text of the item Paragraph Spacing, in points. */
export const EDITOR_SIZE = 18;

/** The spacing of the samples of Spacing Override, in twips: 6 points and 18. */
export const LAYOUT_SPACING = { spaceBefore: 120, spaceAfter: 360 } as const;

/** A layout that the builder adds: its name, and what it changes from a new layout. */
interface AddedLayout {
  name: string;
  change: Partial<LayoutDesign>;
}

/**
 * Adds layouts to a format, each with a section type of its name that takes it, in one save.
 *
 * @param building - The project.
 * @param layouts - The layouts to add, in order.
 * @param format - The format's name.
 */
export async function addLayouts(
  building: Building,
  layouts: readonly AddedLayout[],
  format: string,
): Promise<void> {
  const { project } = building;
  const found = await findFormatFile(project, format);
  for (const { name, change } of layouts) {
    const design = readFormatDesign(found);
    const added = changedBy(
      layoutToChange(design, name, { add: true }, project.newFrom?.ids),
      change,
    );
    setDesign(project, found, withLayout(design, added));
    addSectionType(project, name);
    assignLayout(project, found, name, name);
  }
  await saveStep(building, { formats: [found] });
}

/**
 * Adds the layouts of the layout options and link targets to the base format, each with a section
 * type of its name, and the format styles of the header levels.
 */
export async function addCaseLayouts(building: Building, format: string): Promise<void> {
  const spacing = {
    name: SPACING_LAYOUT,
    change: {
      overrideFormatting: true,
      synopsis: true,
      notes: true,
      titlePrefix: 'Before ',
      titleSuffix: ' After',
    },
  };
  const layouts = [...OPTION_LAYOUTS, ...LINK_LAYOUTS, spacing].map(({ name, change }) => ({
    name,
    change: { titles: true, text: true, ...change },
  }));
  await addLayouts(building, layouts, format);
  for (const { name, change } of [...HEADING_STYLES, { name: LEVEL_STYLE, change: {} }]) {
    await saveStep(
      building,
      await changeFormatStyle(building.project, name, { add: 'Para', ...change }, format),
    );
  }
}

/** A setting of one layout of the format. */
const inLayout = (id: SettingId, at: string, layout: string): SettingLocation => ({
  id,
  at: `${LAYOUT}/${at}`,
  named: { Layout: layout },
});

/** RTF of a list and a table, after this line where there is one. */
const blocks = (first?: string): string =>
  rtfDocument(
    [
      first === undefined ? '' : `${first}${PARA}`,
      LIST,
      listItem(1, 0, BULLET, 'Prefix item one'),
      listItem(1, 0, BULLET, 'Prefix item two'),
      PLAIN,
      table([[{ text: 'Cell one' }, { text: 'Cell two' }]]),
      String.raw`${PLAIN}The \f1\b end\f0\b0 .`,
    ].join(''),
  );

/**
 * Sets the layout options that the library writes only at their place in the file, and reads: the
 * padding, the custom separator and the section suffix.
 */
export function setCaseLayoutOptions(found: FoundFormat): void {
  const separators = [
    ['Option Separator', CUSTOM_SEPARATOR],
    ['Option Image Separator', IMAGE_SEPARATOR],
  ] as const;
  const settings: [SettingLocation, string][] = [
    [inLayout('section-layouts/page-padding', 'PagePadding', 'Option Padded'), PADDING],
    ...separators.flatMap(([layout, text]): [SettingLocation, string][] => [
      [inLayout('separators/use-default', 'Separators@UseDefault', layout), 'No'],
      [inLayout('separators/layout-before', 'Separators/Before@Type', layout), 'Custom'],
      [inLayout('separators/layout-before', 'Separators/Before', layout), text],
    ]),
    [
      inLayout('section-layouts/prefix', 'Prefix', PREFIX_BLOCKS),
      blocks(String.raw`A \f1\b bold\f0\b0  prefix, ${struck('struck')}.`),
    ],
    [inLayout('section-layouts/suffix', 'Suffix', PREFIX_BLOCKS), blocks()],
    [
      inLayout('section-layouts/prefix', 'Prefix', PREFIX_LIST),
      rtfDocument(`${LIST}${listItem(1, 0, BULLET, 'Prefix item alone')}`.slice(0, -PARA.length)),
    ],
    [
      inLayout('section-layouts/suffix', 'Suffix', 'Option Section Prefix'),
      documentRtf(linkedSentence('A suffix. It has a ')),
    ],
    [
      inLayout('section-layouts/prefix', 'Prefix', SPACED_PREFIX),
      documentRtf(spacedSample('A prefix with spacing.')),
    ],
    [
      inLayout('section-layouts/suffix', 'Suffix', SPACED_PREFIX),
      documentRtf(spacedSample('A suffix with spacing.')),
    ],
  ];
  for (const [place, value] of settings) {
    setFormatSetting(found, place, value);
  }
}

/**
 * Gives Option Section Prefix its prefix, whose link the library reads in no format, and the title
 * and text samples of Spacing Override their spacing.
 */
export function finishCaseLayouts(found: FoundFormat): void {
  setFormatSetting(
    found,
    inLayout('section-layouts/prefix', 'Prefix', 'Option Section Prefix'),
    documentRtf(linkedSentence('A prefix with a ')),
  );
  const bold = found.model.sectionLayouts.find(({ name }) => name === BOLD_PARTS)!;
  const look = { bold: true, italic: true };
  const lookSample = (text: string) => ({
    document: richText([{ runs: [formatted(text, look)] }]),
  });
  bold.formatting = {
    ...bold.formatting,
    title: lookSample('Title'),
    titlePrefix: lookSample('Prefix'),
    subtitles: lookSample('Subtitles'),
    text: lookSample('Text'),
  };
  const layout = found.model.sectionLayouts.find(({ name }) => name === SPACING_LAYOUT)!;
  layout.formatting = {
    ...layout.formatting,
    title: { document: spacedSample('Title') },
    titlePrefix: { document: spacedSample('Prefix') },
    titleSuffix: { document: spacedSample('Suffix') },
    subtitles: { document: spacedSample('Subtitles') },
    text: { document: spacedSample('Text') },
  };
}

/** A sentence that starts with these words and ends in a link. */
const linkedSentence = (start: string) =>
  richText([
    {
      runs: [
        plain(start),
        formatted('link', { field: 'HYPERLINK "https://example.com"' }),
        plain('.'),
      ],
    },
  ]);

/** A formatting sample of one paragraph with the spacing of Spacing Override. */
const spacedSample = (text: string) => richText([{ runs: [plain(text)], format: LAYOUT_SPACING }]);

/** A link to an item, as Scrivener writes one in the text. */
const linkTo = (id: string, text: string) =>
  formatted(text, { field: `HYPERLINK "scrivlnk://${id}"` });

/** Adds the sections of the layout options and link targets, each item of its layout's type. */
function addLayoutSections(building: Building, documents: SittingDocuments) {
  const { project } = building;
  const options = addSittingItem(building, draftOf(building), 'Layout Options', 'Folder');
  for (const { name } of OPTION_LAYOUTS) {
    const item = addSittingItem(building, options, name);
    setItem(project, item, { section: name });
    documents.set(item.id, {
      content: linesOf(`The text of ${name}.`),
      ...(name === BOLD_PARTS ? { synopsis: `The synopsis of ${name}.` } : {}),
    });
  }
  const untitled = draftOf(building).children[0]!;
  documents.set(untitled.id, {
    content: linesOf('An item with no title, for placeholder titles.'),
  });

  const links = addSittingItem(building, draftOf(building), 'Link Targets', 'Folder');
  const targets = LINK_LAYOUTS.map(({ name }) => {
    const item = addSittingItem(building, links, name);
    setItem(project, item, { section: name });
    documents.set(item.id, { content: linesOf(`The target ${name}.`) });
    return item;
  });
  const linking = addSittingItem(building, links, 'Links');
  documents.set(linking.id, {
    content: richText(
      targets.map(({ id, title }) => ({ runs: [plain('See '), linkTo(id, title!), plain('.')] })),
    ),
  });
}

/** Adds the sections of includes, paragraph spacing and header levels. */
function addTextSections(building: Building, documents: SittingDocuments) {
  const { project } = building;
  const includes = addSittingItem(building, draftOf(building), 'Includes');
  documents.set(includes.id, {
    content: linesOf('Included: <$include:Level 1>', 'A page number: <$np>.'),
  });

  const spacing = addSittingItem(building, draftOf(building), 'Paragraph Spacing');
  setItem(project, spacing, { section: SPACING_LAYOUT });
  const sized = { size: EDITOR_SIZE };
  const quote = project.styles.find(({ name }) => name === 'Block Quote')!;
  const heading = project.styles.find(({ name }) => name === 'Heading 1')!;
  documents.set(spacing.id, {
    content: richText(
      [
        {
          runs: [formatted('Text in no style, 14 points before and 7 after.', sized)],
          format: EDITOR_SPACING,
        },
        {
          runs: [plain('<$Scr_Ps::0>Text in a style, with its own spacing.<!$Scr_Ps::0>')],
          format: EDITOR_SPACING,
        },
        {
          runs: [plain('<$Scr_Ps::1>Text in a style with no formatting.<!$Scr_Ps::1>')],
          format: EDITOR_SPACING,
        },
        { runs: [plain('The end.')] },
      ],
      [quote.id, heading.id],
    ),
    synopsis: 'The synopsis of Paragraph Spacing.',
    notes: richText([{ runs: [formatted('Notes with spacing.', sized)], format: EDITOR_SPACING }]),
  });

  const headings = addSittingItem(building, draftOf(building), 'Header Levels');
  const styleIds = [...HEADING_STYLES.map(({ name }) => name), LEVEL_STYLE].map(
    (name) => project.styles.find((style) => style.name === name)!.id,
  );
  documents.set(headings.id, {
    content: richText(
      [
        ...HEADING_STYLES.map(
          ({ name }, index) =>
            `<$Scr_H::2><$Scr_Ps::${index}>A paragraph in ${name}<!$Scr_H::2><!$Scr_Ps::${index}>`,
        ),
        `<$Scr_Ps::${HEADING_STYLES.length}>A paragraph in ${LEVEL_STYLE}<!$Scr_Ps::${HEADING_STYLES.length}>`,
        '<$Scr_H::3>A paragraph in no style<!$Scr_H::3>',
        'The end.',
      ].map(line),
      styleIds,
    ),
  });
}

/** Adds the sections of the cases of this module. */
export function addCaseSections(building: Building, documents: SittingDocuments): void {
  addLayoutSections(building, documents);
  addTextSections(building, documents);
}
