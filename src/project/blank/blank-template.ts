/**
 * The blank project template, which every new project starts from. It is made here from values, with
 * no stored file: the project holds what a blank project of Scrivener's does, and the styles and
 * compile formats that Markdown needs.
 */
import { compileXml } from '../../compile/compile-xml.ts';
import type { CompileXml } from '../../compile/compile-xml.ts';
import { DEFAULT_CHOICES } from '../../compile/compile-settings.ts';
import { newFormatModel, newPrintSettings } from '../../compile/new-format-model.ts';
import { writeScrformat } from '../../compile/scrformat.ts';
import type { Scrformat } from '../../compile/scrformat.ts';
import type { BinderItem, BinderItemType } from '../../binder/binder-item.ts';
import { sampleOf } from '../../document/sample-look.ts';
import { writeXml } from '../../xml/xml-write.ts';
import { writePlist } from '../../xml/plist.ts';
import { newUnread } from '../../xml/xml-codec.ts';
import { textBytes } from '../files.ts';
import { derivedIds } from '../project-ids.ts';
import type { IdSource } from '../project-ids.ts';
import { preferencesFile, templateInfoFile } from '../project-settings.ts';
import { writeStyles } from '../project-styles.ts';
import { SCRIVENER_NAMES } from '../scrub-scrivx.ts';
import { writeScrivx } from '../scrivx.ts';
import type { Scrivx, SectionTypes } from '../scrivx.ts';
import type { Template } from '../template.ts';
import { uiStateFile } from '../ui-state.ts';
import {
  FOLDER_TITLE,
  githubFormat,
  multiMarkdownFormat,
  TEXT_ONLY,
  TITLE_AND_TEXT,
} from './blank-formats.ts';
import { blankStyles, SPACED, TEXT_FONT } from './blank-styles.ts';
import { blankPanes, blankWindow } from './blank-window.ts';

/** The window state, with each part that a new project leaves out. */
type WindowState = Parameters<typeof uiStateFile.write>[0];

const NAME = 'Blank';

/** What the template says of itself. Its icon is one of Scrivener's own, by name. */
const INFO = { title: NAME, category: 'Miscellaneous', icon: { preset: 'TemplateBlank' } };

/** A date in the template, which each new project replaces with its own. */
const DATE = '2026-01-01 00:00:00 +0000';

/** The version of the project format in `Files/version.txt`. */
const FORMAT_VERSION = '23';

/** The version of the project file, and the Scrivener whose format it is in. */
const SCRIVX_VERSION = '2.0';
const CREATOR = 'SCRMAC-3.5.2-17487';

/** Each label's color: red, green and blue, each from 0 to 1. The first label has none. */
const LABEL_COLORS = [
  undefined,
  [0.993495, 0.701227, 0.732594],
  [0.995418, 0.790968, 0.65239],
  [0.99772, 0.892753, 0.652574],
  [0.715848, 0.948734, 0.697698],
  [0.702312, 0.888297, 0.97426],
  [0.957564, 0.766768, 0.999625],
];

/** The ID of a list's first entry, which stands for none: "No Label" and "No Status". */
const NONE_ID = -1;

/** The colors of the two collections that a project always has. */
const BINDER_COLOR = [0.112547, 0.112547, 0.112547];
const SEARCH_COLOR = [0.190666, 0.172707, 0.216531];

function item(type: BinderItemType, ids: IdSource, title?: string): BinderItem {
  return {
    id: ids(`item ${type}`),
    type,
    created: DATE,
    modified: DATE,
    ...(title === undefined ? {} : { title }),
    metadata: { includeInCompile: true, custom: {} },
    keywords: [],
    bookmarks: [],
    children: [],
  };
}

/** The section types: folders are headings, and every text is a section. */
function sectionTypes(ids: IdSource): SectionTypes {
  const definitions = SCRIVENER_NAMES.sectionTypes.map((name) => ({
    id: ids(`section type ${name}`),
    name,
  }));
  const [heading, , section] = definitions.map(({ id }) => id);
  return {
    definitions,
    levels: { folders: [heading!], containers: [section!], files: [section!] },
  };
}

function scrivxOf(ids: IdSource): Scrivx {
  const { binder, collections, labelTitle, labels, statusTitle, statuses } = SCRIVENER_NAMES;
  const draft = item('DraftFolder', ids, binder.DraftFolder);
  draft.children = [{ ...item('Text', ids), textSettings: { textSelection: [0, 0] } }];
  const [binderTitle, searchTitle] = collections;
  return {
    identifier: ids('identifier'),
    version: SCRIVX_VERSION,
    creator: CREATOR,
    device: 'Mac',
    author: '',
    modified: DATE,
    modId: ids('modId'),
    binder: [
      draft,
      item('ResearchFolder', ids, binder.ResearchFolder),
      item('TrashFolder', ids, binder.TrashFolder),
    ],
    collections: [
      { type: 'Binder', id: ids('collection binder'), color: BINDER_COLOR, title: binderTitle },
      {
        type: 'RecentSearch',
        id: ids('collection search'),
        color: SEARCH_COLOR,
        title: searchTitle,
      },
    ],
    sectionTypes: sectionTypes(ids),
    labelSettings: {
      title: labelTitle,
      defaultId: `${NONE_ID}`,
      labels: labels.map((name, index) => ({
        id: `${index + NONE_ID}`,
        ...(LABEL_COLORS[index] ? { color: LABEL_COLORS[index] } : {}),
        name,
      })),
    },
    statusSettings: {
      title: statusTitle,
      defaultId: `${NONE_ID}`,
      statuses: statuses.map((name, index) => ({ id: `${index + NONE_ID}`, name })),
    },
    customFields: [],
    targets: {
      notify: false,
      draft: {
        type: 'Words',
        countIncludedOnly: true,
        currentCompileGroupOnly: false,
        deadline: DATE,
        ignoreDeadline: true,
        count: 0,
      },
      session: {
        type: 'Words',
        countDraftOnly: true,
        allowNegatives: true,
        nextResetDate: DATE,
        resetType: 'Time',
        resetTime: '00:00',
        determinedFromDeadline: false,
        writingDays: '',
        canWriteOnDeadlineDate: false,
        count: 0,
      },
      previousSession: { words: 0, characters: 0, date: DATE },
    },
    writingHistory: {
      date: DATE,
      draftWordCount: 0,
      draftCharCount: 0,
      otherWordCount: 0,
      otherCharCount: 0,
    },
    printSettings: newPrintSettings(),
  };
}

/** The layout of a format for each section type: one for folders, and one for every text. */
function choicesOf(format: Scrformat, types: SectionTypes, folders: string, texts: string) {
  const idOf = (name: string) => format.sectionLayouts.find((layout) => layout.name === name)!.id;
  return {
    id: format.id,
    sectionLayouts: types.definitions.map(({ id }) => ({
      typeId: id,
      layoutId: idOf(types.levels.folders.includes(id) ? folders : texts),
    })),
  };
}

/** The compile settings, which compile the whole Draft folder with the GitHub format. */
function settingsOf(types: SectionTypes, github: Scrformat, multiMarkdown: Scrformat): CompileXml {
  const [folder] = types.levels.folders;
  const [text] = types.levels.files;
  return {
    projectSettings: {
      content: {
        scope: 'Included',
        filter: {
          state: 'Off',
          exclude: false,
          type: 'Label',
          label: `${NONE_ID}`,
          status: `${NONE_ID}`,
        },
      },
      replacements: [],
      options: {
        removeComments: true,
        removeAnnotations: true,
        resampleImages: { dpi: 72, resample: false },
        convertTablesAndListsToMmd: true,
        convertLinksToMmd: true,
        pdf: {
          cover: { bleed: 9, bleedUnits: 'pt' },
          compression: {
            enabled: false,
            imageResolutionCompressionType: 'Set',
            imageResolution: 150,
            compressionQuality: 0.5,
          },
        },
        scriptwriting: {
          includeTitles: true,
          includeSynopses: true,
          commentsAsScriptNotes: true,
        },
        ebook: {
          startAfterFrontMatter: true,
          cover: {
            imageDocument: { source: 'FrontMatter' },
            title: 'Cover',
            svg: { width: 600, height: 800, content: '' },
          },
          toc: {
            flat: false,
            pandocDepth: 3,
            html: { generate: true, boldTopLevel: false, title: 'Contents' },
          },
        },
      },
      metadata: {
        projectTitle: NAME,
        abbreviatedTitle: NAME,
        authors: [{ role: 'aut', name: '' }],
        ebookLanguage: 'en',
        fountainTitlePage: [
          { key: 'Title', value: '<$projecttitle>' },
          { key: 'Author', value: '<$author>' },
        ],
        mmd: [],
      },
    },
    currentFileType: 'mmd',
    formats: [
      {
        // The layouts of Scrivener's own Default format, by its fixed IDs.
        id: DEFAULT_CHOICES,
        sectionLayouts: [
          { typeId: folder!, layoutId: 'NEW-PAGE-HEADER-WITH-TEXT' },
          { typeId: text!, layoutId: 'TEXT-SECTION' },
        ],
      },
      choicesOf(github, types, FOLDER_TITLE, TEXT_ONLY),
      choicesOf(multiMarkdown, types, TITLE_AND_TEXT, TEXT_ONLY),
    ],
    lastUsedFormats: { mmd: github.id },
  };
}

/** The IDs of one format, apart from those of the others. */
const formatIds =
  (ids: IdSource, name: string): IdSource =>
  (of) =>
    ids(`${name} ${of}`);

/** The IDs of the blank project, each from what it is for, such as `item DraftFolder`. */
export const BLANK_IDS = derivedIds('scriv-tools blank project');

/** The blank project template. Its IDs are the same each time. */
export function blankTemplate(): Template {
  const ids = BLANK_IDS;
  const scrivx = scrivxOf(ids);
  const github = githubFormat('GitHub', formatIds(ids, 'GitHub'));
  const multiMarkdown = multiMarkdownFormat('MultiMarkdown', formatIds(ids, 'MultiMarkdown'));
  const formats = [newFormatModel('Default', ids('Default format')), github, multiMarkdown];
  const [draft] = scrivx.binder;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the write leaves out each part that the state does not hold.
  const window = blankWindow(draft!.id, draft!.children[0]!.id) as WindowState;
  const unsupported = { scrivx: newUnread(), styles: newUnread(), compileSettings: newUnread() };
  const settings = settingsOf(scrivx.sectionTypes, github, multiMarkdown);
  const preferences = preferencesFile.write({
    version: '1.0',
    useProjectPreferences: false,
    textFormat: sampleOf({ ...TEXT_FONT, paragraph: SPACED }),
    useCustomFootnotesFont: undefined,
    footnotesFont: undefined,
    footnoteMarker: undefined,
  });
  const info = templateInfoFile.write({
    version: '1.0',
    title: INFO.title,
    category: { custom: undefined, name: INFO.category },
    imageName: INFO.icon.preset,
    includeStyles: true,
    customImage: undefined,
  });
  const texts: [string, string][] = [
    [`${NAME}.scrivx`, writeScrivx(scrivx)],
    ['Files/Data/docs.checksum', ''],
    ['Files/styles.xml', writeStyles({ styles: blankStyles(ids), unsupported })],
    ['Files/version.txt', FORMAT_VERSION],
    ...formats.map((format): [string, string] => [
      `Settings/Compile Formats/${format.name}.scrformat`,
      writeScrformat(format),
    ]),
    ['Settings/compile.xml', writeXml(compileXml.write(settings))],
    ['Settings/projectpreferences.xml', writeXml(preferences)],
    ['Settings/templateinfo.xml', writeXml(info)],
    ['Settings/ui-common.xml', writeXml(uiStateFile.write(window))],
    ['Settings/ui.plist', writePlist(blankPanes())],
  ];
  return {
    ...INFO,
    includeStyles: true,
    name: NAME,
    files: new Map(texts.map(([file, text]) => [file, textBytes(text)])),
  };
}
