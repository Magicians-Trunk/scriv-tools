import * as fs from 'node:fs';
import * as path from 'node:path';
import { compileXml, writeCompileXml } from '../src/compile/compile-xml.ts';
import type { CompileXml } from '../src/compile/compile-xml.ts';
import { readDocumentText } from '../src/document/document.ts';
import { writeStyles } from '../src/project/project-styles.ts';
import type { ProjectStyle, StyleType } from '../src/project/project-styles.ts';
import { writeScrformat } from '../src/compile/scrformat.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { SeparatorChoices } from '../src/compile/scrformat-layouts.ts';
import { scrivxFile, writeScrivx } from '../src/project/scrivx.ts';
import type { Scrivx } from '../src/project/scrivx.ts';
import { randomIds } from '../src/project/project-ids.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { xmlOf } from '../src/xml/xml.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { binderItem } from './binder-items.ts';
import { FIXTURE_FOLDER } from './fixture-folder.ts';
import { DISK_FOLDER, onDisk } from './memory-node-fs.ts';
import type { ItemSpec, PutFile } from './binder-items.ts';
import { rtfDocument } from './rtf-builder.ts';

/** A project style beyond the fixture's own: its name, ID and type, and a list's markers. */
export interface FixtureStyle {
  name: string;
  id: string;
  type: StyleType;
  lists?: string[];
  /** The ID of the style that the next paragraph takes. */
  next?: string;
  /** Its sample, where it has formatting of its own. */
  format?: ProjectStyle['format'];
}

export interface FixtureOptions {
  /** The Draft folder's children. */
  items: ItemSpec[];
  /** Items beside the Draft folder. */
  topLevel?: ItemSpec[];
  /** RTF body text of the Draft folder itself. */
  draftText?: string;
  /** Changes the project file from the fixture's. */
  scrivx?: (scrivx: Scrivx) => void;
  /** Changes the compile settings from the fixture's. */
  compile?: (settings: CompileXml) => void;
  /** Changes the compile format from the fixture's. */
  format?: (format: Scrformat) => void;
  /** Leaves out `Settings/compile.xml`. */
  neverCompiled?: boolean;
  /** Project styles beyond the fixture's own. */
  styles?: FixtureStyle[];
}

/** Fixture items name section types and styles by their IDs. */
const SAME_IDS = {
  section: (id: string) => id,
  style: (id: string) => id,
  item: randomIds,
};

export const STYLES = {
  heading: 'S-HEADING',
  codeSpan: 'S-CODESPAN',
  codeBlock: 'S-CODEBLOCK',
  blockQuote: 'S-QUOTE',
  bullets: 'S-BULLETS',
  marked: 'S-MARKED',
};

/** A project style with no formatting of its own. */
const projectStyle = (name: string, id: string, type: StyleType): ProjectStyle => ({
  name,
  id,
  type,
  format: readDocumentText(''),
});

const PROJECT_STYLES = [
  projectStyle('Heading 1', STYLES.heading, 'Para+Char'),
  projectStyle('Code Span', STYLES.codeSpan, 'Char'),
  projectStyle('Code Block', STYLES.codeBlock, 'Para+Char'),
  projectStyle('Block Quote', STYLES.blockQuote, 'Para'),
  projectStyle('Bullet List', STYLES.bullets, 'Para'),
  projectStyle('Marked', STYLES.marked, 'Para'),
];

/** The blank project, which every fixture's `.scrivx` starts from. */
const BLANK = path.join(import.meta.dirname, 'fixtures', 'blank.scriv', 'blank-scriv-doc.scrivx');

function fixtureScrivx(project: string, options: FixtureOptions, put: PutFile): Scrivx {
  const draft: ItemSpec = {
    id: 'DRAFT',
    type: 'DraftFolder',
    title: 'Draft',
    children: options.items,
  };
  if (options.draftText !== undefined) {
    draft.text = options.draftText;
  }
  const scrivx = scrivxFile.read(
    xmlOf(BLANK, fs.readFileSync(BLANK), 'ScrivenerProject'),
    newUnread(),
  );
  scrivx.binder = [draft, ...(options.topLevel ?? [])].map((item) =>
    binderItem(project, item, SAME_IDS, put),
  );
  scrivx.labelSettings.labels = [
    { id: '-1', name: 'No Label' },
    { id: '1', name: 'Blue' },
  ];
  scrivx.statusSettings.statuses = [
    { id: '-1', name: 'No Status' },
    { id: '2', name: 'Done' },
  ];
  // A TargetFile field names the files of the project's compile, so only a project whose items
  // name files has one.
  const namesFiles = (items: ItemSpec[]): boolean =>
    items.some((item) => item.custom?.targetfile !== undefined || namesFiles(item.children ?? []));
  scrivx.customFields = [
    ...(namesFiles([draft, ...(options.topLevel ?? [])])
      ? [{ id: 'targetfile', type: 'Text', title: 'TargetFile' } as const]
      : []),
    { id: 'ready', type: 'Checkbox', title: 'Ready' },
    {
      id: 'place',
      type: 'List',
      title: 'Place',
      listOptions: { none: 'Unassigned', options: [{ id: '1', name: 'Renderer' }] },
    },
  ];
  scrivx.sectionTypes = {
    definitions: [
      { id: 'T-HEADING', name: 'Heading' },
      { id: 'T-SECTION', name: 'Section' },
    ],
    levels: { folders: ['T-HEADING'], containers: ['T-SECTION'], files: ['T-SECTION'] },
  };
  options.scrivx?.(scrivx);
  return scrivx;
}

/** The compile settings that every fixture's start from. */
const COMPILED = path.join(
  import.meta.dirname,
  'fixtures',
  'basic.scriv',
  'Settings',
  'compile.xml',
);

function fixtureCompileSettings(): CompileXml {
  const settings = compileXml.read(
    xmlOf(COMPILED, fs.readFileSync(COMPILED), 'CompileSettings'),
    newUnread(),
  );
  const { projectSettings } = settings;
  projectSettings.content = {
    scope: 'Included',
    filter: { state: 'Off', exclude: false, type: 'Label' },
  };
  projectSettings.replacements = [];
  Object.assign(projectSettings.options, {
    removeComments: true,
    removeAnnotations: true,
    removeFootnotes: true,
    convertTablesAndListsToMmd: true,
  });
  projectSettings.metadata = {
    ...projectSettings.metadata!,
    projectTitle: 'Fixture',
    abbreviatedTitle: 'Fix',
    mmd: [
      { key: 'Title', value: '<$projecttitle>' },
      { key: 'Author', value: '<$author>' },
    ],
  };
  settings.formats = [
    {
      id: 'FMT',
      sectionLayouts: [
        { typeId: 'T-HEADING', layoutId: 'L-HEADING' },
        { typeId: 'T-SECTION', layoutId: 'L-TEXT' },
      ],
    },
  ];
  settings.lastUsedFormats = { mmd: 'FMT' };
  return settings;
}

/** A layout prefix or suffix: RTF, as Scrivener stores it, read as a document. */
export const field = (body: string) => readDocumentText(rtfDocument(body));

/** Separators: before and between items of one kind, and the layout's own "after" one, unused. */
export const separators = (type: string): SeparatorChoices => ({
  before: { type, text: '' },
  between: { type, text: '' },
  afterOverride: { use: false, type: 'Single', text: '' },
});

function fixtureFormat(): Scrformat {
  return {
    name: 'Fixture Format',
    id: 'FMT',
    supportedTypes: ['mmd'],
    sectionLayouts: [
      {
        name: 'Heading',
        id: 'L-HEADING',
        include: { text: true },
        blankLineSeparator: { skipStyles: true, text: '' },
        prefix: { document: field('[<$title>]\\\n') },
        separators: { useDefault: true, ...separators('Single') },
      },
      {
        name: 'Text Section',
        id: 'L-TEXT',
        include: { text: true },
        prefix: { document: field('::: \\{file="<$custom:TargetFile>"\\}\\\n\\\n') },
        suffix: { document: field('\\\n\\\n:::') },
        separators: { useDefault: true, ...separators('Single') },
      },
    ],
    formattingOptions: { notesBeforeText: false, includeSubtitles: false },
    separatorSettings: {
      folderSeparators: separators('Double'),
      textSeparators: separators('Double'),
    },
    styles: [
      { name: 'Heading 1', id: 'F-HEADING', type: 'Para+Char', prefix: '# ' },
      { name: 'Code Span', id: 'F-CODESPAN', type: 'Char' },
      {
        name: 'Code Block',
        id: 'F-CODEBLOCK',
        type: 'Para+Char',
        rawMarkup: true,
        prefix: '```',
        suffix: '```',
      },
      { name: 'Block Quote', id: 'F-QUOTE', type: 'Para' },
      { name: 'Marked', id: 'F-MARKED', type: 'Para', paraPrefix: '| ' },
    ],
    transformations: {
      removeSmartPunctuation: true,
      plainTextConversion: { state: 'Off', conversion: 'Para' },
      underlineHyperlinks: true,
      outlineIndent: { state: 'Off', indent: '18.0' },
    },
    replacements: [],
    mmd: {
      metadata: [{ isProjectMetadataPlaceholder: true, value: '' }],
      blockQuoteStyleId: 'F-QUOTE',
      codeBlockStyleId: 'F-CODEBLOCK',
      codeSpanId: 'F-CODESPAN',
      latexDocumentClass: 'Memoir',
      usePandocSyntax: true,
    },
    postProcessing: { enabled: false },
  };
}

/** Nothing read, so no write to refuse. */
const READ_WHOLE = { scrivx: newUnread(), styles: newUnread(), compileSettings: newUnread() };

/** A text file's bytes, as Node writes a string. */
const utf8 = (text: string) => new TextEncoder().encode(text);

/** Puts each file of a fixture project into the `.scriv` folder `project`, with `put`. */
function putFixture(project: string, options: FixtureOptions, put: PutFile): void {
  const scrivx = writeScrivx(fixtureScrivx(project, options, put));
  put(path.join(project, 'Fixture.scrivx'), utf8(scrivx));
  const added = (options.styles ?? []).map(({ name, id, type, ...more }) => ({
    ...projectStyle(name, id, type),
    ...more,
  }));
  const styles = writeStyles({ styles: [...PROJECT_STYLES, ...added], unsupported: READ_WHOLE });
  put(path.join(project, 'Files', 'styles.xml'), utf8(styles));
  if (!options.neverCompiled) {
    const settings = fixtureCompileSettings();
    options.compile?.(settings);
    put(path.join(project, 'Settings', 'compile.xml'), utf8(writeCompileXml(settings, READ_WHOLE)));
  }
  const format = fixtureFormat();
  options.format?.(format);
  put(
    path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat'),
    utf8(writeScrformat(format)),
  );
}

/** A fixture project in memory: its `.scriv` folder, and its files under that folder. */
export interface FixtureFiles {
  /** The project's `.scriv` folder, {@link FIXTURE_FOLDER} unless the test names another. */
  dir: string;
  /** The project's files, for the code to open the project from. */
  files: MemoryFiles;
}

/**
 * Makes a fixture project in memory, and writes nothing to the disk.
 *
 * @param options - What the project holds.
 * @param dir - Its made-up `.scriv` folder, for a test that needs two projects.
 *
 * @example
 * ```ts
 * const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
 * const project = await openInMemory(dir, files);
 * ```
 */
export function fixtureFiles(options: FixtureOptions, dir = FIXTURE_FOLDER): FixtureFiles {
  const held = new Map<string, Uint8Array>();
  putFixture(dir, options, (file, bytes) => held.set(file, bytes));
  return { dir, files: memoryFiles(held) };
}

/**
 * Opens a fixture project in memory, and writes nothing to the disk: the project's `files` are
 * the {@link fixtureFiles} it was made in.
 *
 * @param options - What the project holds.
 */
export async function fixtureProject(options: FixtureOptions): Promise<Project> {
  const { dir, files } = fixtureFiles(options);
  return await openInMemory(dir, files);
}

/** The count of fixture projects made on the disk in memory, which gives each a folder of its own. */
let onTheDisk = 0;

/**
 * Makes a fixture project on the disk in memory of `memory-node-fs.ts`, in a made-up folder of its
 * own: for a test of the command line, whose file puts that disk in the place of `node:fs`.
 *
 * @param options - What the project holds.
 * @returns Its `.scriv` folder.
 */
export function fixtureOnDisk(options: FixtureOptions): string {
  onTheDisk += 1;
  const dir = path.join(DISK_FOLDER, `project-${onTheDisk}`, 'Fixture.scriv');
  return onDisk(fixtureFiles(options, dir));
}
