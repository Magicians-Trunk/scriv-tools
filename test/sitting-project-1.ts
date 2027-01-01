/**
 * Project 1 of the Scrivener sitting: one section for each case of its list, and the seven
 * formats of its compiles. Each format is a copy of Sitting MMD, the format that holds the layouts
 * and styles, with the options of its own compile.
 */
import { setItem } from '../src/binder/binder-edit.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { setCompileChoices } from '../src/compile/compile-choices.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import type { FoundFormat } from '../src/compile/compile-format.ts';
import {
  assignFormatLayout,
  changeFormatStyle,
  copyFormat,
  removeFormat,
  useFormat,
} from '../src/compile/format-changes.ts';
import { readFormatDesign } from '../src/compile/format-design.ts';
import { setDesign } from '../src/compile/format-edit.ts';
import { MULTIMARKDOWN } from '../src/compile/file-type.ts';
import { addFieldChoice } from '../src/binder/list-fields.ts';
import { setCompileSetting, setFormatSetting } from '../src/compile/register/setting-write.ts';
import type { SettingLocation } from '../src/compile/register/setting-write.ts';
import { SETTINGS } from '../src/compile/register/register.ts';
import type { SettingId } from '../src/compile/register/setting-id.ts';
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import { PARAGRAPH_SPACING } from '../src/compile/scrformat-parts.ts';
import { addCustomField } from '../src/project/project-lists.ts';
import { takeSnapshot } from '../src/project/snapshots.ts';
import {
  addSittingItem,
  draftOf,
  newSittingProject,
  saveStep,
  usePlainMarkdown,
} from './sitting-build.ts';
import type { Building, SittingDocuments } from './sitting-build.ts';
import {
  addCaseLayouts,
  addCaseSections,
  addLayouts,
  setCaseLayoutOptions,
  finishCaseLayouts,
} from './sitting-project-1-cases.ts';
import {
  addTextCases,
  INCLUDED,
  INCLUDING_LAYOUTS,
  TEXT_ALONE,
  WITH_METADATA,
} from './sitting-project-1-text.ts';
import { addPartLayouts, addPartSections, finishParts } from './sitting-project-1-parts.ts';
import { footnote, PARA, PLAIN, rtfDocument, table } from './rtf-builder.ts';
import { formatted, line, linesOf, plain, richText } from './sitting-text.ts';

/** The project's name, which its folder takes. */
const PROJECT_1 = 'sitting-1';

/** The depth of the folder of placeholders, so that each level placeholder shows each level. */
export const LEVELS = 5;

/** The List field, with its choices. The sitting adds the Checkbox and Date fields by hand. */
export const STAGE = { title: 'Stage', choices: ['Draft', 'Final'] } as const;

/** The layout of the placeholder items, and its section type. */
export const LEVEL_LAYOUT = 'Level Placeholders';

/** A line with an inline annotation, in Scrivener's default colour, for compile 4 to convert. */
const ANNOTATED = String.raw`An annotation{\Scrv_annot \color={\R=1.0\G=0.0\B=0.0} \text=The annotation.\end_Scrv_annot} in the text.`;

/** The format that holds the layouts and styles, which each format of a compile copies. */
export const BASE_FORMAT = 'Sitting MMD';

/** The paragraph style of the layouts' parts, with its prefix and suffix. */
export const PART_PARA = {
  name: 'Part Para',
  type: 'Para',
  prefix: '[P]',
  suffix: '[/P]',
} as const;

/** The character style of the layouts' parts, with its prefix and suffix. */
export const PART_CHAR = {
  name: 'Part Char',
  type: 'Char',
  prefix: '[C]',
  suffix: '[/C]',
} as const;

/**
 * The parts of a section whose style the formats that Scrivener ships show, each with its key in the
 * model. The sitting styles the metadata, the synopsis, the subtitles and the notes by hand.
 */
export const LAYOUT_PARTS = [
  { part: 'Title', key: 'title' },
  { part: 'Title Prefix', key: 'titlePrefix' },
  { part: 'Title Suffix', key: 'titleSuffix' },
  { part: 'Text', key: 'text' },
] as const;

/** The parts that the sitting styles by hand, each with the format style that is ready for it. */
export const HAND_PARTS = ['Metadata', 'Synopsis', 'Subtitles', 'Notes'] as const;

/** The format of the sitting's styles by hand, and its three layouts. */
export const PART_FORMAT = 'Part Styles';
export const PART_LAYOUTS = ['Four Parts', 'Characters', 'Two Styles'] as const;

/** The names in the compile's metadata, which the placeholders of the author write. */
export const NAMES = { author: 'Ada Example', forename: 'Ada', surname: 'Example' } as const;

/** The MultiMarkdown metadata, in an order that is not the alphabet's. */
export const METADATA = [
  { key: 'Subject', value: 'Samples' },
  { key: 'Affiliation', value: '<$projecttitle>' },
] as const;

/**
 * The replacements of the base format: each option once, two rows that change the same text, and a
 * RegEx row for each form that JavaScript has not or reads another way. Each row has a line of its
 * own in the item Replacements, and matches no other text of the project.
 */
export const FORMAT_REPLACEMENTS = [
  { replace: 'Crystal', with: 'CLEAR', caseSensitive: true },
  { replace: 'marble', with: 'STONE', wholeWord: true },
  { replace: 'first row', with: 'second row' },
  { replace: 'second row', with: 'third row' },
  { replace: 'skipped', with: 'SKIPPED', ignore: true },
  { replace: '[[$@]]', with: '{$@}' },
  { replace: 'digit (NUMBER)', with: '$1', regex: true, wholeWord: true },
  { replace: String.raw`possessive \w++`, with: 'POSSESSIVE', regex: true },
  { replace: String.raw`nickname (?<word>\w+)`, with: 'NICKNAME ${word}', regex: true },
  { replace: String.raw`quoted \Qa.b\E`, with: 'QUOTED', regex: true },
  { replace: String.raw`blank\hspace`, with: 'BLANK', regex: true },
];

/** The format with closing hashes that counts the main text alone, with no footnotes. The first counts all text. */
const MAIN_TEXT_FORMAT = 'Sitting 2 Rich Text';

/** The format whose Part Char is raw markup, with no style for captions, and with a separator after folders and after files. */
const RAW_SUFFIX_FORMAT = 'Sitting 3 Links Back';

/** The format of the sitting's ebooks, for the Table of Contents tab. */
export const EBOOK_FORMAT = 'Sitting Ebook';

/** The name of the format style for a part that the sitting styles by hand. */
export const handStyle = (part: string) => `On ${part}`;

/** The name of the layout, and of its section type, that gives a part a style. */
export const layoutName = (part: string, style: string, override: boolean) =>
  `${style} ${part} ${override ? 'Override' : 'Plain'}`;

/** The seven formats of the compiles of project 1, each with the settings of its compile. */
export const COMPILE_FORMATS: readonly {
  name: string;
  /** The settings of the format, each with its value as the file writes it. */
  format: readonly [SettingLocation, string][];
  /** The settings of the compile panel that the compile needs, as the sitting sets them. */
  panel: readonly [SettingLocation, string][];
}[] = [
  {
    name: 'Sitting 1 MultiMarkdown',
    format: [[{ id: 'statistics/all-text', at: 'CompileFormat/Statistics/CountAllText' }, 'Yes']],
    panel: [[option('text-to-markdown/bold-and-italic', 'ConvertRichTextToMMD'), 'No']],
  },
  {
    name: 'Sitting 2 Rich Text',
    format: [
      [
        {
          id: 'title-links/prefix-only',
          at: 'CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix@PrefixOnly',
        },
        'Yes',
      ],
      [{ id: 'statistics/main-text', at: 'CompileFormat/Statistics/CountMainText' }, 'Yes'],
    ],
    panel: [
      [option('text-to-markdown/bold-and-italic', 'ConvertRichTextToMMD'), 'Yes'],
      [option('text-to-markdown/preserve-as-raw', 'TreatPFAsRawMarkup'), 'Yes'],
    ],
  },
  {
    name: 'Sitting 3 Links Back',
    format: [
      [
        {
          id: 'title-links/override-separator',
          at: 'CompileFormat/TitleLinks/PrefixSeparator@Override',
        },
        'Yes',
      ],
      [
        { id: 'title-links/override-separator', at: 'CompileFormat/TitleLinks/PrefixSeparator' },
        ' - ',
      ],
    ],
    panel: [
      [option('text-to-markdown/lists', 'ConvertTablesAndListToMMD'), 'No'],
      [option('general-options/remove-trailing-whitespace', 'RemoveTrailingWhitespace'), 'Yes'],
      [option('general-options/back-links', 'InsertBackLinks'), 'Yes'],
    ],
  },
  {
    name: 'Sitting 4 Pandoc',
    format: [
      [{ id: 'markdown-options/pandoc-syntax', at: 'CompileFormat/MMD/UsePandocSyntax' }, 'Yes'],
      [
        {
          id: 'title-links/override-separator',
          at: 'CompileFormat/TitleLinks/PrefixSeparator@Override',
        },
        'Yes',
      ],
      [
        { id: 'title-links/override-separator', at: 'CompileFormat/TitleLinks/PrefixSeparator' },
        ' - ',
      ],
      [
        {
          id: 'title-links/newlines-only',
          at: 'CompileFormat/TitleLinks/PrefixSeparator@NewlinesOnly',
        },
        'Yes',
      ],
    ],
    panel: [[option('general-options/remove-annotations', 'RemoveAnnotations'), 'No']],
  },
  {
    name: 'Sitting 5 Paragraph Spacing',
    format: [
      [
        {
          id: 'transformations/paragraph-spacing',
          at: 'CompileFormat/Transformations/PlainTextConversion@State',
        },
        'On',
      ],
      [
        {
          id: 'transformations/paragraph-spacing',
          at: 'CompileFormat/Transformations/PlainTextConversion',
        },
        PARAGRAPH_SPACING,
      ],
    ],
    panel: [],
  },
  {
    name: 'Sitting 6 Plain Text Markup',
    format: [
      [
        {
          id: 'footnotes-comments/endnotes-by-section',
          at: 'CompileFormat/FootnotesAndComments/Footnotes/EndnotesArrangement/SectionGrouping@Group',
        },
        'Yes',
      ],
    ],
    panel: [],
  },
  {
    name: 'Sitting 7 Plain Text Whitespace',
    format: [
      [
        {
          id: 'transformations/all-whitespace-margin',
          at: 'CompileFormat/Transformations/PlainTextConversion@State',
        },
        'On',
      ],
      [
        {
          id: 'transformations/all-whitespace-margin',
          at: 'CompileFormat/Transformations/PlainTextConversion',
        },
        'Script+Margin',
      ],
      [
        {
          id: 'transformations/outline-indent',
          at: 'CompileFormat/Transformations/OutlineIndent@State',
        },
        'On',
      ],
    ],
    panel: [],
  },
];

/** A setting of the compile panel's Options, by its register entry and its element. */
function option(id: SettingId, element: string): SettingLocation {
  return { id, at: `CompileSettings/ProjectSettings/Options/${element}` };
}

/** The levels of the folder of placeholders, from the top. */
const LEVEL_NUMBERS = Array.from({ length: LEVELS }, (_, index) => index + 1);

/** A placeholder as a document's text writes it: one for each level, where its name takes one. */
const placeholderForms = (name: string): string[] =>
  (name.includes('#')
    ? LEVEL_NUMBERS.map((level) => name.replaceAll('#', String(level)))
    : [name]
  ).map((form) => `<$${form.replaceAll('*', 'Sample')}>`);

/** The names of the placeholders that the register names. */
const placeholderNames = () =>
  [...SETTINGS.values()].flatMap(({ placeholders = [] }) => placeholders);

/** Each placeholder that the register names, as a document's text writes it. */
export function everyPlaceholder(): string[] {
  return placeholderNames().flatMap(placeholderForms);
}

/** Each placeholder that names a level, once for each level, such as `<$hn_level3>`. */
function levelPlaceholders(): string[] {
  return placeholderNames()
    .filter((name) => name.includes('#'))
    .flatMap(placeholderForms);
}

/** The title prefix of the placeholder items' layout: each level placeholder, and `<$aon>`. */
export const levelPrefix = () => `${[...levelPlaceholders(), '<$aon>'].join(' ')} `;

/** A sample of a layout's part in a style, with the format style's ID. */
function styledSample(styleId: string, style: typeof PART_PARA | typeof PART_CHAR, part: string) {
  const marker = style.type === 'Para' ? 'Ps' : 'Cs';
  return {
    styleIds: [styleId],
    document: plainDocument(`<$Scr_${marker}::0>${part}<!$Scr_${marker}::0>`),
  };
}

/** Adds Part Para and Part Char to the base format, and so to the project. */
async function addPartStyles(building: Building) {
  for (const { name, type, prefix, suffix } of [PART_PARA, PART_CHAR]) {
    await saveStep(
      building,
      await changeFormatStyle(building.project, name, { add: type, prefix, suffix }, BASE_FORMAT),
    );
  }
}

/** Adds the layouts that give each part Part Para or Part Char, with Override on and off. */
async function addStyleLayouts(building: Building) {
  const layouts = [];
  for (const { part } of LAYOUT_PARTS) {
    for (const style of [PART_PARA, PART_CHAR]) {
      for (const override of [true, false]) {
        const change = {
          titles: true,
          metadata: true,
          synopsis: true,
          notes: true,
          text: true,
          titlePrefix: 'Prefix ',
          titleSuffix: ' Suffix',
          overrideFormatting: override,
        };
        layouts.push({ name: layoutName(part, style.name, override), change });
      }
    }
  }
  await addLayouts(building, layouts, BASE_FORMAT);
}

/** Sets the layout options in the base format, which each copy of it takes. */
async function setLayoutOptions(building: Building) {
  const base = await findFormatFile(building.project, BASE_FORMAT);
  setFormatSetting(
    base,
    { id: 'section-layouts/subtitles', at: 'CompileFormat/FormattingOptions/IncludeSubtitles' },
    'Yes',
  );
  setCaseLayoutOptions(base);
  base.model.replacements.push(...FORMAT_REPLACEMENTS);
  await saveStep(building, { formats: [base] });
}

/**
 * Gives each part of the layout-style layouts its style, and finishes the layouts of the cases, in a
 * format. The library reads no format whose overriding layout gives a part a style, or whose layout
 * has a link in its prefix, so the base format takes this after every copy of it.
 */
function finishLayouts(found: FoundFormat) {
  const styleId = (name: string) => found.model.styles!.find((each) => each.name === name)!.id;
  for (const { part, key } of LAYOUT_PARTS) {
    for (const style of [PART_PARA, PART_CHAR]) {
      for (const override of [true, false]) {
        const name = layoutName(part, style.name, override);
        const layout = found.model.sectionLayouts.find((each) => each.name === name)!;
        layout.formatting = {
          ...layout.formatting,
          [key]: styledSample(styleId(style.name), style, part),
        };
      }
    }
  }
  finishCaseLayouts(found);
  finishParts(found);
}

/** Adds the section of the layout styles: one item for each layout, of its section type. */
function addStyleSection(building: Building, documents: SittingDocuments) {
  const folder = addSittingItem(building, draftOf(building), 'Layout Styles', 'Folder');
  for (const { part } of LAYOUT_PARTS) {
    for (const style of [PART_PARA, PART_CHAR]) {
      for (const override of [true, false]) {
        const name = layoutName(part, style.name, override);
        const item = addSittingItem(building, folder, name);
        setItem(building.project, item, { section: name, label: 'Red', status: 'To Do' });
        documents.set(item.id, {
          content: linesOf(`The text of ${name}.`),
          synopsis: `The synopsis of ${name}.`,
          notes: linesOf(`The notes of ${name}.`),
        });
      }
    }
  }
  for (const { name } of [PART_PARA, PART_CHAR]) {
    const texts = {
      Footnote: `Text with a footnote${footnote('A footnote in a styled text.')} in it.`,
      Table: `Before.${PARA}${table([[{ text: 'Cell one' }, { text: 'Cell two' }]])}${PLAIN}After.`,
    };
    for (const [holds, body] of Object.entries(texts)) {
      const item = addSittingItem(building, folder, `${name} with a ${holds}`);
      setItem(building.project, item, { section: layoutName('Text', name, true) });
      documents.set(item.id, { content: readDocumentText(rtfDocument(body)) });
    }
  }
}

/** The layouts of text alone, and of the layouts that include a document in a prefix. */
async function addTextLayouts(building: Building) {
  const [inPrefix, inTitlePrefix] = INCLUDING_LAYOUTS;
  const include = `<$include:${INCLUDED}>`;
  await addLayouts(
    building,
    [
      { name: TEXT_ALONE, change: { titles: false, text: true } },
      { name: WITH_METADATA, change: { titles: true, metadata: true, text: true } },
      { name: inPrefix, change: { titles: true, text: true, prefix: include } },
      { name: inTitlePrefix, change: { titles: true, text: true, titlePrefix: `${include} ` } },
    ],
    BASE_FORMAT,
  );
  await saveStep(
    building,
    await changeFormatStyle(building.project, 'Caption', { suffix: ' (cap)' }, BASE_FORMAT),
  );
  await saveStep(
    building,
    await changeFormatStyle(
      building.project,
      'Block Quote',
      { paraPrefix: '[quote] ' },
      BASE_FORMAT,
    ),
  );
  const found = await findFormatFile(building.project, BASE_FORMAT);
  const design = readFormatDesign(found);
  setDesign(building.project, found, {
    ...design,
    styles: design.styles.map((style) =>
      style.name === 'Block Quote' ? { ...style, bold: true } : style,
    ),
  });
  await saveStep(building, { formats: [found] });
  for (const type of ['Heading', 'Section']) {
    await saveStep(
      building,
      await assignFormatLayout(building.project, type, 'Title and Text', BASE_FORMAT),
    );
  }
}

/**
 * Makes the format whose layouts the sitting styles by hand: its styles, and three layouts that write
 * every part. The samples of the parts are as Scrivener makes them.
 */
async function addPartFormat(building: Building) {
  await saveStep(building, await copyFormat(building.project, PART_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, PART_FORMAT);
  for (const part of HAND_PARTS) {
    const name = handStyle(part);
    const change = { add: 'Para', prefix: `[${name}]`, suffix: '[end]' } as const;
    await saveStep(building, await changeFormatStyle(building.project, name, change, PART_FORMAT));
  }
  const characters = { add: 'Char', prefix: '<c>', suffix: '</c>' } as const;
  await saveStep(
    building,
    await changeFormatStyle(building.project, handStyle('Characters'), characters, PART_FORMAT),
  );
  const more = { add: 'Char', prefix: '<m>', suffix: '</m>' } as const;
  await saveStep(
    building,
    await changeFormatStyle(building.project, handStyle('More Characters'), more, PART_FORMAT),
  );
  const change = {
    titles: true,
    metadata: true,
    synopsis: true,
    notes: true,
    text: true,
    overrideFormatting: true,
  };
  await addLayouts(
    building,
    PART_LAYOUTS.map((name) => ({ name, change })),
    PART_FORMAT,
  );
  const found = await findFormatFile(building.project, PART_FORMAT);
  setFormatSetting(
    found,
    { id: 'section-layouts/subtitles', at: 'CompileFormat/FormattingOptions/IncludeSubtitles' },
    'Yes',
  );
  await saveStep(building, { formats: [found] });
}

/** Adds an item for each layout of the format that the sitting styles by hand. */
function addPartSection(building: Building, documents: SittingDocuments) {
  const folder = addSittingItem(building, draftOf(building), 'Part Styles', 'Folder');
  for (const name of PART_LAYOUTS) {
    const item = addSittingItem(building, folder, name);
    setItem(building.project, item, { section: name, label: 'Red', status: 'To Do' });
    documents.set(item.id, {
      content: linesOf(`The text of ${name}.`),
      synopsis: `The synopsis of ${name}.`,
      notes: linesOf(`The notes of ${name}.`),
    });
  }
}

/** Adds the layout of the placeholder items, whose title prefix holds the level placeholders. */
async function addLevelLayout(building: Building) {
  const change = { titles: true, text: true, titlePrefix: levelPrefix() };
  await addLayouts(building, [{ name: LEVEL_LAYOUT, change }], BASE_FORMAT);
}

/**
 * Adds a folder of items five levels deep, each with every placeholder in its text and in its
 * layout's title prefix, so that the level placeholders show each level.
 */
function addPlaceholderSection(building: Building, documents: SittingDocuments) {
  const placeholders = everyPlaceholder();
  let parent: BinderItem = addSittingItem(
    building,
    draftOf(building),
    'Every Placeholder',
    'Folder',
  );
  for (const level of LEVEL_NUMBERS) {
    const item = addSittingItem(building, parent, `Level ${level}`);
    setItem(building.project, item, { section: LEVEL_LAYOUT });
    documents.set(item.id, { content: linesOf(`Level ${level}.`, ...placeholders) });
    parent = item;
  }
}

/** Adds the items of the placeholder values: keywords, targets, snapshots and custom fields. */
function addValueSection(building: Building, documents: SittingDocuments): BinderItem {
  const { project } = building;
  const folder = addSittingItem(building, draftOf(building), 'Placeholder Values', 'Folder');
  const colour = [0.5, 0.5, 0.5];
  const nested = { id: '1', title: 'Nested', color: colour, children: [] };
  project.keywords = [
    { id: '0', title: 'Outer', color: colour, children: [nested] },
    { id: '2', title: 'Plain', color: colour, children: [] },
  ];
  const keyworded = addSittingItem(building, folder, 'Two Keywords');
  keyworded.keywords = ['2', nested.id];
  documents.set(keyworded.id, { content: linesOf('Keywords: <$keywords>.') });
  const none = addSittingItem(building, folder, 'No Keywords');
  documents.set(none.id, { content: linesOf('Keywords: <$keywords>. Target: <$docTarget>.') });
  const target = addSittingItem(building, folder, 'With Target');
  documents.set(target.id, { content: linesOf('Target: <$docTarget>.') });
  const snapshot = addSittingItem(building, folder, 'Snapshot Item');
  documents.set(snapshot.id, { content: linesOf('Revision: <$revision>.') });
  const stage = addCustomField(project, STAGE.title, 'List');
  for (const choice of STAGE.choices) {
    addFieldChoice(project, stage, choice);
  }
  return snapshot;
}

/**
 * Adds the section of marked text: struck and underlined words, and the rest. The sitting raises and
 * lowers a word by hand, since no file of Scrivener's shows how it writes one.
 */
function addTextSection(building: Building, documents: SittingDocuments) {
  const item = addSittingItem(building, draftOf(building), 'Text');
  documents.set(item.id, {
    content: richText([
      {
        runs: [
          formatted('struck', { strike: { style: 'strike' } }),
          plain(', raised, lowered and '),
          formatted('underlined', { underline: { style: 'ul' } }),
          plain(' words.'),
        ],
      },
      line(
        'Marks that Markdown reads: *one*, **two**, `three`, ~~four~~ and [five](https://example.com).',
      ),
      line('{\\Scrv_ps=A Preserve Formatting block.\\end_Scrv_ps}'),
      line('A footnote{\\Scrv_fn=The footnote.\\end_Scrv_fn} in the text.'),
      line(ANNOTATED),
    ]),
  });
}

/** Adds the section of the project's replacements, with the options beyond the usual three. */
async function addReplacements(building: Building, documents: SittingDocuments) {
  const item = addSittingItem(building, draftOf(building), 'Replacements');
  documents.set(item.id, {
    content: linesOf(
      'variable one.',
      'whole word, wholesome.',
      'digit 42.',
      'tag <<x:value>>.',
      'Crystal and crystal.',
      'marble and marbles.',
      'first row.',
      'skipped row.',
      '[[wild card]].',
      'possessive word, nickname word, quoted a.b, quoted axb, blank space.',
      // The words of the rows that the sitting types, each with a wildcard at one end.
      'the weekend, the moonlight, the lamp black.',
    ),
  });
  await setCompileChoices(building.project, {
    ...NAMES,
    metadata: [...METADATA],
    removeAnnotations: false,
    removeComments: false,
    replacements: [
      { replace: 'variable', with: 'constant' },
      { replace: 'constant', with: 'changed twice' },
      { replace: 'whole', with: 'WHOLE', wholeWord: true },
      { replace: String.raw`digit \d+`, with: 'digit NUMBER', wholeWord: true, regex: true },
      { replace: '<<x:$@>>', with: '[$@]', wholeWord: true },
      { replace: '&', with: 'and' },
      { replace: 'pepper ->', with: 'pepper to' },
    ],
  });
}

/**
 * Makes some of the seven formats, each a copy of the base format with the settings of its compile, and
 * its layouts finished.
 */
async function addCompileFormats(building: Building, formats: typeof COMPILE_FORMATS) {
  for (const { name, format } of formats) {
    await saveStep(building, await copyFormat(building.project, name, BASE_FORMAT));
    const found = await findFormatFile(building.project, name);
    for (const [place, value] of format) {
      setFormatSetting(found, place, value);
    }
    finishLayouts(found);
    // A compile to Plain Text shows only the formats of its type.
    if (name.includes('Plain Text')) {
      found.model.supportedTypes = ['txt', MULTIMARKDOWN];
    }
    const { statistics } = found.model;
    if (name !== COMPILE_FORMATS[0]!.name) {
      delete statistics!.countAllText;
    }
    if (name === RAW_SUFFIX_FORMAT) {
      const styled = found.model.styles!.find((style) => style.name === PART_CHAR.name)!;
      styled.rawMarkup = true;
      delete found.model.mmd!.captionStyleId;
      const { folderSeparators, textSeparators } = found.model.separatorSettings;
      folderSeparators.afterOverride = { type: 'Double', text: '', use: true };
      textSeparators.afterOverride = { type: 'PageBreak', text: '', use: true };
    }
    if (name === MAIN_TEXT_FORMAT) {
      delete statistics!.includeFootnotes;
      found.model.mmd!.addClosingHashesToTitles = true;
    }
    await saveStep(building, { formats: [found] });
  }
}

/** Compiles the project with the first of the seven formats, with the settings of its panel. */
async function compileWithFirst(building: Building) {
  const [first] = COMPILE_FORMATS;
  for (const [place, value] of first!.panel) {
    setCompileSetting(building.project, place, value);
  }
  await saveStep(building, await useFormat(building.project, first!.name));
}

/** Makes project 1 of the sitting, in files in memory, with the first layouts of its base format. */
export async function startProject1(): Promise<Building> {
  const building = await newSittingProject(PROJECT_1);
  await saveStep(building, await copyFormat(building.project, BASE_FORMAT, 'MultiMarkdown'));
  await usePlainMarkdown(building, BASE_FORMAT);
  await addPartStyles(building);
  await addStyleLayouts(building);
  await addCaseLayouts(building, BASE_FORMAT);
  await addPartLayouts(building, BASE_FORMAT);
  return building;
}

/** Adds the other layouts, the format of the parts, and the items with their text. */
async function addItems(building: Building) {
  await addLevelLayout(building);
  await addTextLayouts(building);
  await addPartFormat(building);
  const documents: SittingDocuments = new Map();
  addStyleSection(building, documents);
  addPlaceholderSection(building, documents);
  const snapshot = addValueSection(building, documents);
  addTextSection(building, documents);
  await addReplacements(building, documents);
  addCaseSections(building, documents);
  addPartSections(building, documents);
  addPartSection(building, documents);
  await addTextCases(building, documents);
  await saveStep(building, { documents });
  await takeSnapshot(
    building.project.dir,
    snapshot.id,
    'Before',
    building.newFrom.now,
    building.files.promises,
    building.newFrom.offset,
  );
}

/** How many of the seven formats one stage makes. */
const FORMATS_AT_ONCE = 3;

/** Adds the last formats, and takes GitHub's out. */
async function finishFormats(building: Building) {
  await saveStep(building, await copyFormat(building.project, EBOOK_FORMAT, BASE_FORMAT));
  const ebook = await findFormatFile(building.project, EBOOK_FORMAT);
  finishLayouts(ebook);
  ebook.model.supportedTypes = ['epub3'];
  await saveStep(building, { formats: [ebook] });
  await saveStep(building, await useFormat(building.project, COMPILE_FORMATS[0]!.name));
  const base = await findFormatFile(building.project, BASE_FORMAT);
  finishLayouts(base);
  await saveStep(building, { formats: [base] });
  await saveStep(building, await removeFormat(building.project, 'GitHub'));
}

/** What builds the rest of project 1, in stages, since the whole takes longer than one hook of a test. */
export const PROJECT_1_STAGES: readonly ((building: Building) => Promise<void>)[] = [
  addItems,
  setLayoutOptions,
  (building) => addCompileFormats(building, COMPILE_FORMATS.slice(0, FORMATS_AT_ONCE)),
  (building) => addCompileFormats(building, COMPILE_FORMATS.slice(FORMATS_AT_ONCE)),
  compileWithFirst,
  finishFormats,
];
