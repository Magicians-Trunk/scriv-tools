/**
 * The files of a project from a description of them. A description says what each file holds, as
 * what differs from the same file of our own blank project, and scriv-tools writes the file. No
 * description holds a file, or a part of one, as another program wrote it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { compileXml } from '../src/compile/compile-xml.ts';
import { newFormatModel } from '../src/compile/new-format-model.ts';
import { scrformat, writeScrformat } from '../src/compile/scrformat.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import {
  commentsXml,
  documentOf,
  documentRtf,
  readDocumentText,
} from '../src/document/document.ts';
import { githubFormat, multiMarkdownFormat } from '../src/project/blank/blank-formats.ts';
import { blankTemplate } from '../src/project/blank/blank-template.ts';
import { latin1Bytes, latin1Text, textBytes, utf8Text } from '../src/project/files.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { preferencesFile } from '../src/project/project-settings.ts';
import { stylesFile } from '../src/project/project-styles.ts';
import { scrivxFile } from '../src/project/scrivx.ts';
import { searchIndexFile } from '../src/project/search-index.ts';
import { isSittingFile } from '../src/project/sitting-files.ts';
import { snapshotIndexesFile, snapshotsFile } from '../src/project/snapshots.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import type { Codec } from '../src/xml/xml-codec.ts';
import { writeXml } from '../src/xml/xml-write.ts';
import { parseXml } from '../src/xml/xml.ts';
import { describedValue, describeValue, heldAs, Looks } from './described-values.ts';
import type { Json } from './described-values.ts';
import { baseFormat } from './fixture-blank.ts';
import { MEDIA_FILES } from './media-files.ts';

/** The folder of the descriptions, each named after what it describes. */
export const DESCRIBED_FOLDER = path.join(import.meta.dirname, 'fixtures', 'described');

/** A description of a project's files, or of some of them. */
export interface Description {
  /** The looks of the texts, each once. */
  looks: Json[];
  /** What each file holds, by its path. */
  files: Record<string, Json>;
}

/** A kind of file: what its description says of the bytes, and the bytes of its description. */
interface FileKind {
  describe: (bytes: Uint8Array, looks: Looks) => Json;
  make: (described: Json, looks: Looks) => Uint8Array;
}

/** What a description says of a media file, whatever bytes the described project has. */
const OUR_OWN = 'our own';

const BLANK = blankTemplate().files;

/** The model of an XML file. It stops on what the codec does not read, so no description loses it. */
function modelOf<T>(codec: Codec<T>, bytes: Uint8Array): T {
  const unread = newUnread();
  const root = parseXml(utf8Text(bytes).text, codec.name, codec.ordered)!;
  const model = codec.read(root, unread);
  if (unread.unknown.size > 0) {
    throw new Error(`The codec of ${codec.name} does not read ${[...unread.unknown].join(', ')}.`);
  }
  return model;
}

/** An XML file, from what sets it apart from the blank project's or from nothing. */
function xmlKind<T extends object>(codec: Codec<T>, blank?: string): FileKind {
  const base = () => heldAs<T>(blank === undefined ? {} : modelOf(codec, BLANK.get(blank)!));
  return {
    describe: (bytes, looks) => describeValue(base(), modelOf(codec, bytes), looks),
    make: (described, looks) =>
      textBytes(writeXml(codec.write(describedValue(base(), described, looks)))),
  };
}

/** The formats that a description can start from, by name. */
const FORMATS: Readonly<Record<string, () => Scrformat>> = {
  Default: () => newFormatModel('', ''),
  GitHub: () => githubFormat('', derivedIds('described')),
  MultiMarkdown: () => multiMarkdownFormat('', derivedIds('described')),
  Basic: () => baseFormat('', '', 'described'),
};

/** A compile format, from the one of ours that it differs least from. */
const FORMAT: FileKind = {
  describe(bytes, looks) {
    const model = modelOf(scrformat, bytes);
    // The CSS for scripts is Scrivener's own text, which no compile here reads.
    if (model.ebook?.scriptSettings) {
      model.ebook.scriptSettings.css = '';
    }
    // Scrivener leaves out the case that a title has by default.
    for (const { titles } of model.sectionLayouts) {
      if (titles?.titleCase === 'Normal') {
        delete titles.titleCase;
      }
    }
    const sizeOf = (name: string) =>
      JSON.stringify(describeValue(FORMATS[name]!(), model, new Looks())).length;
    const [from] = Object.keys(FORMATS).toSorted((one, other) => sizeOf(one) - sizeOf(other));
    return { from: from!, changes: describeValue(FORMATS[from!]!(), model, looks) };
  },
  make(described, looks) {
    const { from, changes } = heldAs<{ from: string; changes: Json }>(described);
    const model = describedValue(FORMATS[from]!(), changes, looks);
    return textBytes(writeScrformat(model));
  },
};

/** A text, its comments, and plain words. */
const RTF: FileKind = {
  describe: (bytes, looks) =>
    describeValue({}, { text: readDocumentText(latin1Text(bytes)) }, looks),
  make: (described, looks) =>
    latin1Bytes(documentRtf(describedValue({ text: readDocumentText('') }, described, looks).text)),
};
const COMMENTS: FileKind = {
  describe(bytes, looks) {
    const { comments, commentsVersion } = documentOf('', 'ITEM', 'content', [
      undefined,
      undefined,
      bytes,
    ]);
    return describeValue({}, { comments, commentsVersion }, looks);
  },
  make: (described, looks) =>
    textBytes(commentsXml(describedValue({ comments: [] }, described, looks))),
};
const WORDS: FileKind = {
  describe: (bytes) => utf8Text(bytes).text,
  make: (described) => textBytes(heldAs(described)),
};

/** A picture or a page, in place of which each project holds the smallest one of our own. */
const mediaKind = (extension: string): [RegExp, FileKind] => [
  new RegExp(`\\.${extension}$`),
  { describe: () => OUR_OWN, make: MEDIA_FILES[extension]! },
];

/** Each kind of file, by the names that end its path. */
const KINDS: readonly [RegExp, FileKind][] = [
  [/\.scrivx$/, xmlKind(scrivxFile, 'Blank.scrivx')],
  [/\bstyles\.xml$/, xmlKind(stylesFile, 'Files/styles.xml')],
  [/\bcompile\.xml$/, xmlKind(compileXml, 'Settings/compile.xml')],
  [/\bprojectpreferences\.xml$/, xmlKind(preferencesFile, 'Settings/projectpreferences.xml')],
  [/\.scrformat$/, FORMAT],
  [/\bsnapshot\.indexes$/, xmlKind(snapshotIndexesFile)],
  [/\.indexes$/, xmlKind(searchIndexFile)],
  [/\bindex\.xml$/, xmlKind(snapshotsFile)],
  [/\.rtf$/, RTF],
  [/\.comments$/, COMMENTS],
  [/\.(?:styles|txt|checksum)$/, WORDS],
  ...Object.keys(MEDIA_FILES).map(mediaKind),
];

/** The kind of a file, by its path. */
function kindOf(file: string): FileKind {
  const found = KINDS.find(([name]) => name.test(file));
  if (!found) {
    throw new Error(`No description holds a file such as ${path.basename(file)}.`);
  }
  return found[1];
}

/** Whether a description holds a file: not the Markdown beside a project, which is a compile of it. */
const isDescribed = (file: string) => path.extname(file) !== '.md' && !isSittingFile(file);

/**
 * Describes files, such as those of a project that a person saved in Scrivener.
 *
 * @param files - The files, by their paths.
 */
export function describeFiles(files: Iterable<readonly [string, Uint8Array]>): Description {
  const looks = new Looks();
  const described = [...files]
    .filter(([file]) => isDescribed(file))
    .toSorted(([one], [other]) => (one < other ? -1 : 1))
    .map(([file, bytes]) => [file, kindOf(file).describe(bytes, looks)] as const);
  return { looks: looks.list, files: Object.fromEntries(described) };
}

/** The description of a name. */
export const descriptionOf = (name: string) =>
  heldAs<Description>(
    JSON.parse(fs.readFileSync(path.join(DESCRIBED_FOLDER, `${name}.json`), 'utf8')),
  );

/** Makes the files of a description, by their paths. */
export function makeFiles({ looks, files }: Description): Map<string, Uint8Array> {
  const held = new Looks(looks);
  return new Map(
    Object.entries(files).map(([file, described]) => [file, kindOf(file).make(described, held)]),
  );
}

/**
 * Makes the files of a description in the repository, by their paths.
 *
 * @param name - The description's name.
 */
export const makeDescribed = (name: string) => makeFiles(descriptionOf(name));
