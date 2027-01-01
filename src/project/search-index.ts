/**
 * `Files/search.indexes` and `Files/Data/docs.checksum`: what Scrivener keeps about each document.
 *
 * A save writes only the text elements of the entries it changed, over the index as Scrivener
 * wrote it. Every other byte stays as it was: the other entries, and in a changed entry all that
 * the model does not read. It leaves an index as it is when its bytes are not UTF-8, or when it
 * does not read. Scrivener rebuilds that index.
 *
 * In `docs.checksum`, a save, or a project made from a template, changes only the lines whose
 * sums changed. Every other line, even one that does not read, keeps its bytes, its line ending
 * and the final newline.
 */
import { sha1 } from '@noble/hashes/legacy.js';
import { hexOf, latin1Bytes, latin1Text, textBytes, utf8Text } from './files.ts';
import {
  attribute,
  element,
  newUnread,
  optionalChild,
  optionalTextChild,
  repeated,
  string,
} from '../xml/xml-codec.ts';
import type { Codec } from '../xml/xml-codec.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Kept } from '../xml/xml-kept.ts';
import { NOT_UTF8, parseXml } from '../xml/xml.ts';
import { stopOnUnknown } from './unsupported.ts';
import { ENTRY_TEXTS, spliceIndexEntries } from './search-index-splice.ts';

/** The search index's path inside a project. */
export const SEARCH_INDEX = 'Files/search.indexes';

/** The checksums' path inside a project. */
export const CHECKSUMS = 'Files/Data/docs.checksum';

/**
 * Scrivener's own records of a project's documents, each by its path inside the project: the
 * search index and the checksums. Scrivener rewrites them by itself.
 */
export const RECORD_FILES: readonly string[] = [SEARCH_INDEX, CHECKSUMS];

/** A document's entry in the search index. */
export interface SearchEntry {
  /** The document's binder ID. */
  id: string;
  /** Its title, as plain text. */
  title?: string;
  /** Its synopsis, as plain text. */
  synopsis?: string;
  /** Its text, as plain text. */
  text?: string;
  /** Its notes, as plain text. */
  notes?: string;
  /** Its comments, as plain text. */
  comments?: string;
  /** What Scrivener wrote in the entry that the model does not read, kept as it was. */
  kept?: Kept;
}

const entry = element<SearchEntry>('Document', {
  id: attribute('ID', string),
  title: optionalTextChild(ENTRY_TEXTS.title, string),
  synopsis: optionalTextChild(ENTRY_TEXTS.synopsis, string),
  text: optionalTextChild(ENTRY_TEXTS.text, string),
  notes: optionalTextChild(ENTRY_TEXTS.notes, string),
  comments: optionalTextChild(ENTRY_TEXTS.comments, string),
  kept: keptField(),
});

/** The search index, as its model reads it. */
export interface SearchIndex {
  /** The index's format version. */
  version: string;
  /** An entry for each document indexed. */
  documents: SearchEntry[];
  /** What Scrivener wrote in the index that the model does not read, kept as it was. */
  kept?: Kept;
  /** What Scrivener wrote among the entries that the model does not read, kept as it was. */
  documentsKept?: Kept;
}

/** The index's `<Documents>` element: its entries, and what else it holds. */
interface IndexDocuments {
  entries: SearchEntry[];
  kept?: Kept;
}

const indexElement = element<
  Omit<SearchIndex, 'documents' | 'documentsKept'> & {
    documents?: IndexDocuments;
  }
>('SearchIndexes', {
  version: attribute('Version', string),
  documents: optionalChild(
    element<IndexDocuments>('Documents', { entries: repeated(entry), kept: keptField() }),
  ),
  kept: keptField(),
});

/**
 * The `Files/search.indexes` file. Its model reads it from an element that the parser keeps in
 * order, so that the model keeps what it does not read. An index with no entries, and nothing
 * else among them, has no `<Documents>` when a save writes it.
 */
export const searchIndexFile: Codec<SearchIndex> = {
  ...indexElement,
  read: (found, unread) => {
    const { documents, ...index } = indexElement.read(found, unread);
    const among = documents?.kept ? { documentsKept: documents.kept } : {};
    return { ...index, documents: documents?.entries ?? [], ...among };
  },
  write: ({ documents, documentsKept, ...index }) => {
    const among = documentsKept ? { kept: documentsKept } : {};
    const held = documents.length > 0 || documentsKept;
    return indexElement.write({
      ...index,
      ...(held ? { documents: { entries: documents, ...among } } : {}),
    });
  },
};

/**
 * The search index some bytes hold, or why they do not read as one. Scrivener rebuilds an index
 * that has gone awry by itself. So the library leaves an index as it is when it does not read. It
 * also leaves an index that holds what its model cannot keep, such as bytes that are not UTF-8,
 * because a write would lose that.
 */
export type IndexReading = { index: SearchIndex } | { unread: unknown };

/**
 * Reads the search index from its bytes, or says why it does not read. A write splices entries
 * into the index's text, which keeps all that the model does not read. So only bytes that are not
 * UTF-8 stop the read, besides XML that does not read.
 */
export function readSearchIndex(bytes: Uint8Array): IndexReading {
  try {
    const { text, utf8 } = utf8Text(bytes);
    const root = parseXml(text, searchIndexFile.name, true);
    if (!root) {
      return { unread: new Error(`${SEARCH_INDEX} has no <${searchIndexFile.name}> element.`) };
    }
    const unread = newUnread();
    if (!utf8) {
      unread.unknown.add(NOT_UTF8);
    }
    const index = searchIndexFile.read(root, newUnread());
    stopOnUnknown(SEARCH_INDEX, unread);
    return { index };
  } catch (error) {
    return { unread: error };
  }
}

/** The search index the last save wrote: its text, and the model read from it. */
let lastSaved: { text: string; index: SearchIndex } | undefined;

/**
 * The search index a save starts from, and its text. When the bytes are what the last save
 * wrote, as they are for each save after the first, it is the index that save wrote. Otherwise
 * the function reads it from the bytes. The function never changes the model given.
 */
export function readIndexToSave(
  bytes: Uint8Array,
): { index: SearchIndex; text: string } | { unread: unknown } {
  const { text, utf8 } = utf8Text(bytes);
  if (utf8 && lastSaved?.text === text) {
    return { index: lastSaved.index, text };
  }
  const reading = readSearchIndex(bytes);
  if ('unread' in reading) {
    return reading;
  }
  return { index: reading.index, text };
}

/**
 * The index with the entries given in place of the ones it has, the others added, and the ones given
 * as `undefined` taken out.
 */
function withEntries(
  index: SearchIndex,
  entries: ReadonlyMap<string, SearchEntry | undefined>,
): SearchIndex {
  let documents = [...index.documents];
  for (const [id, laid] of entries) {
    const at = documents.findIndex((each) => each.id === id);
    if (laid === undefined) {
      documents = documents.filter((each) => each.id !== id);
    } else if (at < 0) {
      documents.push(laid);
    } else {
      documents[at] = withKept(laid, documents[at]);
    }
  }
  return { ...index, documents };
}

/**
 * The search index's text with the entries given laid over it, as {@link spliceIndexEntries}
 * writes them. The function keeps the text with its model for the next save.
 *
 * @param source - The index's text, as {@link readIndexToSave} gave it.
 * @param index - The index that text holds.
 * @param entries - The entries that changed, by binder ID.
 * @returns The index's text, to save.
 */
export function writeSavedIndex(
  source: string,
  index: SearchIndex,
  entries: ReadonlyMap<string, SearchEntry | undefined>,
): string {
  if (entries.size === 0) {
    return source;
  }
  const text = spliceIndexEntries(source, index.documents, entries, entry.write);
  lastSaved = { text, index: withEntries(index, entries) };
  return text;
}

/** Each file's checksum, by `<lowercase id>/<file>`, in the file's order. */
export type Checksums = Map<string, string>;

/** A line of `docs.checksum` as its key, what follows the key, and its line ending. */
const CHECKSUM_LINE = /^(?<key>.*)=(?<sum>[^=\r\n]*)(?<end>\r?\n)?$/s;

/**
 * The `Files/Data/docs.checksum` file's text with only the checksums given changed, and every other
 * line kept as it is, character for character, whether or not it reads as `<id>/<file>=<sha1>`.
 *
 * @param source - The file's text, as Scrivener wrote it.
 * @param changed - Each checksum to change, by its key. `undefined` takes its line out. A key the
 *   file has no line for goes on a new line at the end.
 * @returns The file's text with those changes.
 */
export function updateChecksums(source: string, changed: Map<string, string | undefined>): string {
  const there = new Set<string>();
  const kept = source.split(/(?<=\n)/).flatMap((line) => {
    const { key, end = '' } = CHECKSUM_LINE.exec(line)?.groups ?? {};
    if (key === undefined || !changed.has(key)) {
      return [line];
    }
    there.add(key);
    const sum = changed.get(key);
    return sum === undefined ? [] : [`${key}=${sum}${end}`];
  });
  const added = [...changed].filter(([key, sum]) => sum !== undefined && !there.has(key));
  const text = kept.join('');
  if (added.length === 0) {
    return text;
  }
  const lead = text === '' || text.endsWith('\n') ? '' : '\n';
  return `${text}${lead}${added.map(([key, sum]) => `${key}=${sum}`).join('\n')}`;
}

/** A line's item key and checksum, or nothing for a line that is not one. */
function checksumEntry(line: string): [string, string][] {
  const { key, sum } = CHECKSUM_LINE.exec(line)?.groups ?? {};
  return key === undefined ? [] : [[key, sum!]];
}

/**
 * The checksums in the `Files/Data/docs.checksum` file's text: each line that reads as
 * `<id>/<file>=<sha1>`, whatever its line ending. The read leaves out a line that does not.
 */
export function readChecksums(source: string): Checksums {
  const entries = source.split(/(?<=\n)/).flatMap(checksumEntry);
  return new Map(entries);
}

/**
 * The `Files/Data/docs.checksum` file's text with the checksums given in place of those it holds.
 * The function changes a line whose checksum changed, takes out a line whose key is gone, and puts
 * a new key on a new line at the end. Every other line stays as it is, as {@link updateChecksums}
 * keeps it.
 *
 * @param source - The file's text, as Scrivener wrote it, or `''` for a file not there.
 * @param checksums - Every checksum the file is to hold.
 * @returns The file's text holding them.
 */
export function layChecksums(source: string, checksums: Checksums): string {
  const held = readChecksums(source);
  const changed = new Map<string, string | undefined>(
    [...held.keys()].filter((key) => !checksums.has(key)).map((key) => [key, undefined]),
  );
  for (const [key, sum] of checksums) {
    if (held.get(key) !== sum) {
      changed.set(key, sum);
    }
  }
  return updateChecksums(source, changed);
}

/** An entry with what `there` holds that the model does not read, in place of its own. */
export function withKept(changed: SearchEntry, there?: SearchEntry): SearchEntry {
  const { kept: _, ...fields } = changed;
  return there?.kept ? { ...fields, kept: there.kept } : fields;
}

/** The key a document's file has among the checksums. */
export const checksumKey = (id: string, file: string) => `${id.toLowerCase()}/${file}`;

/** A file's checksum, of its bytes. */
export const checksumOf = (bytes: Uint8Array) => hexOf(sha1(bytes));

/** The entries of Scrivener's records that a save changed, by the record file they are in. */
export interface RecordChanges {
  /** `docs.checksum`: each line changed, by `<lowercase id>/<file>`. `undefined` takes it out. */
  checksums: Map<string, string | undefined>;
  /**
   * `search.indexes`: each document's entry as the file holds it, by binder ID. `undefined` takes it
   * out.
   */
  index: Map<string, SearchEntry | undefined>;
}

/** The entries of a search index, by binder ID, or nothing for one that is not there or does not read. */
function entriesIn(bytes: Uint8Array | undefined): Map<string, SearchEntry> | undefined {
  const read = bytes === undefined ? undefined : readSearchIndex(bytes);
  return read !== undefined && 'index' in read
    ? new Map(read.index.documents.map((document) => [document.id, document]))
    : undefined;
}

/** The entries that came, changed or went. An index that is no longer there took no entry out. */
function entriesBetween(
  before: ReadonlyMap<string, SearchEntry> = new Map(),
  after: ReadonlyMap<string, SearchEntry> = before,
): RecordChanges['index'] {
  const ids = new Set([...before.keys(), ...after.keys()]);
  return new Map(
    [...ids]
      .filter((id) => JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id)))
      .map((id) => [id, after.get(id)]),
  );
}

/** The checksums that a file holds. None for a file that is not there. */
const sumsIn = (bytes: Uint8Array | undefined): Checksums =>
  bytes === undefined ? new Map() : readChecksums(utf8Text(bytes).text);

/**
 * The entries of Scrivener's records that differ between two copies of a project's files, as a save
 * gives those that it changed.
 *
 * @param was - The bytes of each record file before, by its path in the project.
 * @param now - The bytes of each record file after.
 */
export function recordsBetween(
  was: ReadonlyMap<string, Uint8Array>,
  now: ReadonlyMap<string, Uint8Array>,
): RecordChanges {
  const sumsWas = sumsIn(was.get(CHECKSUMS));
  const sums = sumsIn(now.get(CHECKSUMS));
  const keys = new Set([...sumsWas.keys(), ...sums.keys()]);
  return {
    checksums: new Map(
      [...keys]
        .filter((key) => sumsWas.get(key) !== sums.get(key))
        .map((key) => [key, sums.get(key)]),
    ),
    index: entriesBetween(entriesIn(was.get(SEARCH_INDEX)), entriesIn(now.get(SEARCH_INDEX))),
  };
}

/**
 * One of Scrivener's records with the entries a save changed laid over it. For a search index that
 * does not read, it is the reason, and the index stays as it is.
 */
export type LaidRecord =
  | {
      /** The record's bytes with the entries laid over it, to write in its place. */
      bytes: Uint8Array;
    }
  | {
      /** The error that says why the search index does not read. */
      unread: unknown;
    };

/**
 * The search index with the entries given in place of the ones it has, the others added, and the
 * ones given as `undefined` taken out. An entry laid over one keeps what that one holds that the model does not read.
 */
function layIndex(
  bytes: Uint8Array,
  entries: ReadonlyMap<string, SearchEntry | undefined>,
): LaidRecord {
  const reading = readSearchIndex(bytes);
  if ('unread' in reading) {
    return reading;
  }
  const { text } = utf8Text(bytes);
  return {
    bytes: textBytes(spliceIndexEntries(text, reading.index.documents, entries, entry.write)),
  };
}

/**
 * One of Scrivener's records, as another copy holds it, with the entries a save changed laid over
 * it. The checksums keep every other byte and line ending as they are. The search index comes
 * from its model, as a save writes it. With no entries for that file, its bytes come back as they
 * are. A search index that does not read is Scrivener's to rebuild. So the function lays nothing
 * over it, and gives back the reason that it does not read.
 *
 * @param file - The record's path inside the project, one of {@link RECORD_FILES}.
 * @param bytes - The record as that copy holds it, such as Scrivener's rewrite on disk.
 * @param changes - The entries to lay over it, as a save reports them in its `records`.
 * @returns The record's bytes with those entries in, or why the search index does not read.
 * @throws Error When `file` is not one of the records.
 *
 * @example
 * ```ts
 * const { records } = await saveProject(project, changes);
 * const laid = layRecords('Files/Data/docs.checksum', theirs, records);
 * if ('bytes' in laid) write(laid.bytes);
 * ```
 */
export function layRecords(file: string, bytes: Uint8Array, changes: RecordChanges): LaidRecord {
  if (file === CHECKSUMS) {
    if (changes.checksums.size === 0) {
      return { bytes };
    }
    return { bytes: latin1Bytes(updateChecksums(latin1Text(bytes), changes.checksums)) };
  }
  if (file !== SEARCH_INDEX) {
    throw new Error(`${file} is not one of Scrivener's records.`);
  }
  return changes.index.size === 0 ? { bytes } : layIndex(bytes, changes.index);
}
