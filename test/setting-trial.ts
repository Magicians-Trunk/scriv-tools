/**
 * A trial of one setting of the register: a project with the setting off, the same project with it on,
 * and what each compiles to. Each pane's trials are in a file of their own in `setting-trials/`.
 */
import * as path from 'node:path';
import { compileModel } from '../src/compile/compile.ts';
import type { CompileOptions } from '../src/compile/compile.ts';
import type { CompileWarning } from '../src/compile/compile-contents.ts';
import { readFormatFile } from '../src/compile/compile-format.ts';
import { compileXml } from '../src/compile/compile-xml.ts';
import { MULTIMARKDOWN } from '../src/compile/file-type.ts';
import type { FileType } from '../src/compile/file-type.ts';
import { scrformat } from '../src/compile/scrformat.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import type { XmlNode } from '../src/xml/xml-codec.ts';
import { readXmlAsync } from '../src/xml/xml.ts';
import { writeXml } from '../src/xml/xml-write.ts';
import type { ItemSpec } from './binder-items.ts';
import { fixtureFiles } from './fixture.ts';
import type { FixtureOptions } from './fixture.ts';

/** A project, as it differs from the one that every trial starts from. */
export interface Setup {
  /** Values of the two settings files, by the path of each in its schema, as the register has it. */
  set?: Record<string, string>;
  /** The text of the project's one document, in place of its usual items. */
  text?: string;
  /** What else that one document holds. */
  item?: Partial<ItemSpec>;
  /** The Draft folder's items, in place of the usual ones. */
  items?: ItemSpec[];
  /** Items beside the Draft folder. */
  topLevel?: ItemSpec[];
  /** Changes the compile format. */
  format?: (format: Scrformat) => void;
  /** Changes the compile settings. */
  compile?: FixtureOptions['compile'];
  /** Changes the project file. */
  scrivx?: FixtureOptions['scrivx'];
  /** Project styles beyond the fixture's own. */
  styles?: FixtureOptions['styles'];
  /** Files beside the project's own, by their paths in its folder. */
  files?: Record<string, string>;
  /** What the compile takes besides the project. */
  options?: CompileOptions;
}

/** The project of a trial with the setting on, and what it already holds with the setting off. */
export interface Trial extends Setup {
  /** What the project holds with the setting off too. */
  base?: Setup;
  /** Whether the compile stops with the setting off, so that only with it on there is a text. */
  stopsOff?: true;
  /** The placeholders that the text holds, which the compile leaves as written. */
  asWritten?: string[];
}

/** The trials of one pane, by the setting's name in the pane. */
export type PaneTrials = Readonly<Record<string, Trial>>;

/** What a project compiled to. */
export interface TrialResult {
  /** The text. */
  text: string;
  /** Each warning of the compile. */
  warnings: CompileWarning[];
  /** Each placeholder that it left as written. */
  leftAsWritten: string[];
}

/** The usual items: a folder with two documents, and a document that the compile leaves out. */
const ITEMS: ItemSpec[] = [
  {
    id: 'PART',
    type: 'Folder',
    title: 'Part',
    children: [
      {
        id: 'A',
        title: 'First',
        text: 'one two three',
        label: '1',
        synopsis: 'gist',
        notes: 'aside',
      },
      { id: 'B', title: 'Second', text: 'four', status: '2', synopsis: 'more', notes: 'note' },
    ],
  },
  { id: 'C', title: 'Third', text: 'five' },
  { id: 'OUT', title: 'Left out', text: 'six', include: false },
];

/** When the trials run: four minutes past one in the afternoon in New York. */
export const NOW = new Date('2026-10-31T13:04:05-04:00');

/** The format that every trial starts from: titles and text, and no change to either. */
function plainFormat(format: Scrformat): void {
  for (const layout of format.sectionLayouts) {
    layout.include = { titles: true, text: true };
    delete layout.prefix;
    delete layout.suffix;
  }
  format.transformations!.removeSmartPunctuation = false;
  format.mmd!.usePandocSyntax = false;
  format.statistics = { excludeFrontMatter: true, excludeBackMatter: true, countMainText: true };
}

/** Settings that keep the notes, comments and annotations of the text. */
const keepNotes: NonNullable<FixtureOptions['compile']> = ({ projectSettings: { options } }) => {
  options.removeAnnotations = false;
  options.removeComments = false;
  options.removeFootnotes = false;
};

/** Where a format holds the file types that it is for. */
const TYPE = 'CompileFormat/SupportedTypes/Type';

/**
 * The element that a path names inside `node`, made where it is missing. Each one, where several are.
 * A `*` in the path is the element of the file type.
 */
function elementsAt(node: XmlNode, names: readonly string[], fileType: FileType): XmlNode[] {
  const [name, ...rest] = names;
  if (name === undefined) {
    return [node];
  }
  const held = Array.isArray(node.content) ? node.content : [];
  const tag = name === '*' ? fileType : name;
  const found = held.filter((child) => 'name' in child).filter((child) => child.name === tag);
  if (found.length === 0) {
    const made: XmlNode = { name: tag, attributes: [] };
    node.content = [...held, made];
    found.push(made);
  }
  return found.flatMap((child) => elementsAt(child, rest, fileType));
}

/** Sets the attribute or the element's text that a path names. */
function setAt(root: XmlNode, at: string, value: string, fileType: FileType): void {
  const [element = '', attribute] = at.split('@');
  for (const node of elementsAt(root, element.split('/').slice(1), fileType)) {
    if (attribute === undefined) {
      node.content = value;
      continue;
    }
    node.attributes = node.attributes.filter(([name]) => name !== attribute);
    node.attributes.push([attribute, value]);
  }
}

/** Whether a path is in the settings file with this root: inside the root, or an attribute of it. */
const isIn = (at: string, { name }: XmlNode) =>
  at.startsWith(`${name}/`) || at.startsWith(`${name}@`);

/** Sets, in one of the settings files, each value whose path starts at its root. */
function setAll(root: XmlNode, set: Record<string, string>, fileType: FileType): string {
  for (const [at, value] of Object.entries(set)) {
    if (isIn(at, root)) {
      setAt(root, at, value, fileType);
    }
  }
  return writeXml(root);
}

/** Each change that there is, run one after another. */
export function both<T>(...changes: (((held: T) => void) | undefined)[]): (held: T) => void {
  return (held) => {
    for (const change of changes) {
      change?.(held);
    }
  };
}

/** A text file's bytes. */
const bytes = (written: string) => new TextEncoder().encode(written);

/** A project with the setting on, over what it holds with the setting off. */
const withSetting = ({ base = {}, ...on }: Trial): Setup => ({
  ...base,
  ...on,
  set: { ...base.set, ...on.set },
  format: both(base.format, on.format),
  compile: both(base.compile, on.compile),
  scrivx: both(base.scrivx, on.scrivx),
});

/** A setup's project in memory, with its two settings files as read, and no value of its `set`. */
async function readSetup(setup: Setup) {
  const { set: _set, text, item, files: _files, options: _options, ...rest } = setup;
  const alone = text !== undefined || item !== undefined;
  const { dir, files } = fixtureFiles({
    ...rest,
    items: alone
      ? [{ id: 'A', title: 'First', text: text ?? 'one', ...item }]
      : (rest.items ?? ITEMS),
    format: both(plainFormat, rest.format),
    compile: both(keepNotes, rest.compile),
  });
  const formatFile = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat');
  const settingsFile = path.join(dir, 'Settings', 'compile.xml');
  const { model } = await readFormatFile(formatFile, files.promises);
  const settings = compileXml.read(
    await readXmlAsync(settingsFile, compileXml.name, files.promises),
    newUnread(),
  );
  return { dir, files, formatFile, settingsFile, model, settings };
}

/** The project of a setup as read, with each value of its `set` in its place, and its own files. */
async function writtenOver(
  read: Awaited<ReturnType<typeof readSetup>>,
  { set = {}, files: added = {} }: Setup,
  fileType: FileType = MULTIMARKDOWN,
) {
  const { dir, formatFile } = read;
  const files = read.files.copy();
  await files.writeAll([
    [formatFile, bytes(setAll(scrformat.write(read.model), set, fileType))],
    [read.settingsFile, bytes(setAll(compileXml.write(read.settings), set, fileType))],
    ...Object.entries(added).map(([at, held]): [string, Uint8Array] => [
      path.join(dir, at),
      bytes(held),
    ]),
  ]);
  return { dir, files, formatFile };
}

/** A setup's project in memory, with each value of its `set` in its place. */
const writtenSetup = async (setup: Setup, fileType?: FileType) =>
  await writtenOver(await readSetup(setup), setup, fileType);

/** The project that holds no setting of a trial, read once. */
const plainSetup = readSetup({});

/** All that a setup gives a compile: each file of its project, and what the compile takes besides. */
async function givenBy(setup: Setup): Promise<string> {
  const { files } = await writtenSetup(setup);
  const held = [...files.all()].map(([file, content]) => [
    file,
    Buffer.from(content).toString('latin1'),
  ]);
  return JSON.stringify([held, setup.options]);
}

/** Whether a trial's setting changes the project's files, or what the compile takes besides them. */
export const isInProject = async (trial: Trial): Promise<boolean> =>
  (await givenBy(withSetting(trial))) !== (await givenBy(trial.base ?? {}));

/**
 * Each Yes or No setting that the files hold another value in, with a value at a path, said as the
 * read names it. A Yes or No setting holds only `Yes` or `No`.
 */
export async function oddYesOrNo(at: string, value: string): Promise<string[]> {
  const { dir, files, formatFile } = await writtenOver(await plainSetup, { set: { [at]: value } });
  const project = await openInMemory(dir, files);
  const { unsupported } = await readFormatFile(formatFile, files.promises);
  const unknown = [...project.unsupported.compileSettings.unknown, ...unsupported.unknown];
  return unknown.filter((said) => said.startsWith('the Yes or No value '));
}

/** Opens a project in memory and compiles it. */
async function compileSetup(setup: Setup, fileType?: FileType): Promise<TrialResult> {
  const { options = {} } = setup;
  const typed = fileType ? { ...setup, set: { ...setup.set, [TYPE]: fileType } } : setup;
  const { dir, files } = await writtenSetup(typed, fileType);
  const warnings: CompileWarning[] = [];
  const leftAsWritten: string[] = [];
  const onWarning = (warning: CompileWarning) => void warnings.push(warning);
  const project = await openInMemory(dir, files);
  const compiled = await compileModel(await readModel(project, undefined, onWarning), {
    author: 'Ada Quill',
    forename: 'Ada',
    surname: 'Quill',
    now: NOW,
    onWarning,
    onLeftAsWritten: (placeholder) => void leftAsWritten.push(placeholder),
    ...options,
  });
  return { text: compiled, warnings, leftAsWritten };
}

/**
 * Compiles a trial's project with the setting off.
 *
 * @param trial - The trial.
 * @param fileType - The file type of the format, in place of the trial's own.
 */
export const compileOff = ({ base = {} }: Trial, fileType?: FileType): Promise<TrialResult> =>
  compileSetup(base, fileType);

/**
 * Compiles a trial's project with the setting on.
 *
 * @param trial - The trial.
 * @param fileType - The file type of the format, in place of the trial's own.
 */
export const compileOn = (trial: Trial, fileType?: FileType): Promise<TrialResult> =>
  compileSetup(withSetting(trial), fileType);

/** Text in a character style of the document, by its place in the document's list of styles. */
export const inStyle = (text: string, index = 0) =>
  `<$Scr_Cs::${index}>${text}<!$Scr_Cs::${index}>`;

/** A paragraph in a paragraph style of the document, by its place in the list of styles. */
export const inParagraphStyle = (text: string, index = 0) =>
  `<$Scr_Ps::${index}>${text}<!$Scr_Ps::${index}>`;

/**
 * An embedded picture of 4 by 4 pixels, shown at a size in points.
 *
 * @param points - The width and the height that it shows at.
 */
export const pictureAt = (points: number) =>
  String.raw`{\pict {\*\nisusfilename shot}\picw4\pich4\picwgoal${points * 20}\pichgoal${points * 20}\pngblip ffd8}`;

/** An embedded picture that shows at its own size. */
export const PICTURE = pictureAt(4);
