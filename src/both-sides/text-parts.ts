/**
 * The parts of a Markdown file as a record keeps them: a hash of what each block means, and none of its
 * words. The compile and an editor can write one block in two forms, such as `*a*` and `_a_`, so the
 * hash is of the block as Markdown reads it.
 */
import type { Heading, Nodes, Paragraph, RootContent, TableCell } from 'mdast';
import { SMART_PUNCTUATION } from '../compile/compile-format.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { sealOf } from '../compile/item-compile.ts';
import { fileTree } from '../markdown/file-tree.ts';
import { frontMatter } from '../markdown/front-matter.ts';
import { spanOf } from '../markdown/typed-places.ts';

/** How many digits of its hash name a part, so that a record stays small. */
const HASH_DIGITS = 10;

/** What stands between the parts of a file in a record. */
const SPACE = ' ';
/** What stands between the hash of a paragraph and those of its lines. */
const LINES = ':';
/** What stands between the hashes of two lines. */
const LINE = ',';
/** What stands in a record for front matter that a file does not have. */
const NO_FRONT = '-';

/** What stands between the hash of a text as it is and that of the text with plain punctuation. */
const PLAIN = '~';

/** Any run of spaces and line ends that Markdown reads as one space. A no-break space is none of them. */
const SPACES = /[ \t\r\n]+/g;

/** A line end in a code span, which Markdown reads as a space. */
const LINE_END = /\r?\n/g;

/** The values of a node that say how it was written, and nothing of what it means. */
const WRITTEN: ReadonlySet<string> = new Set([
  'type',
  'position',
  'data',
  'spread',
  'label',
  'identifier',
  'referenceType',
  'children',
]);

/** Text with plain punctuation, as a compile can write it. */
const plainWords = (text: string): string =>
  SMART_PUNCTUATION.reduce((plain, [from, to]) => plain.replaceAll(from, to), text);

/** How a hash reads the nodes of a file. */
interface Meaning {
  /** What each footnote of the file says, by the name that its references give. */
  notes: ReadonlyMap<string, unknown>;
  /** Reads the words of a text. */
  words: (text: string) => string;
}

/** What a value of a node says. A column with no alignment of its own starts at the left. */
function meantValue(type: Nodes['type'], key: string, value: unknown, { words }: Meaning): unknown {
  if (type === 'text' && typeof value === 'string') {
    return words(value).replaceAll(SPACES, ' ');
  }
  if (type === 'inlineCode' && typeof value === 'string') {
    return value.replaceAll(LINE_END, ' ');
  }
  return key === 'align' && Array.isArray(value) ? value.map((side) => side ?? 'left') : value;
}

/** The name of a node that means something: that of a definition, and for a footnote, what it says. */
function nameOf(node: Nodes, { notes }: Meaning): unknown {
  if (node.type === 'footnoteReference') {
    return notes.get(node.identifier);
  }
  return node.type === 'definition' ? node.identifier : '';
}

/** The marks around some text, such as bold or a link, each with what it says. */
type Marks = Readonly<Record<string, unknown>>;

/** What stands in a line, with the marks around it. */
interface MarkedRun {
  marks: Marks;
  /** The words of a text, or what another node means. */
  means: unknown;
}

/** What the nodes of a line mean, each with the marks around it. A link with no text has empty words. */
function markedRuns(nodes: readonly Nodes[], as: Meaning, marks: Marks = {}): MarkedRun[] {
  return nodes.flatMap((node) => {
    if (node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete') {
      return markedRuns(node.children, as, { ...marks, [node.type]: true });
    }
    if (node.type === 'link') {
      const inLink = { ...marks, link: [node.url, node.title ?? ''] };
      return node.children.length === 0
        ? [{ marks: inLink, means: '' }]
        : markedRuns(node.children, as, inLink);
    }
    return [{ marks, means: node.type === 'text' ? node.value : meant(node, as) }];
  });
}

/** The entries of an object in the order of their names. */
const inOrder = (values: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(values).toSorted(([one], [other]) => (one < other ? -1 : 1)));

/**
 * What the text of a line means. Marks can stand inside a link or around it, and one stretch of bold text
 * can be two that touch, with the same look.
 */
function meantLine(nodes: readonly Nodes[], as: Meaning): unknown[] {
  const runs: { look: string; means: unknown }[] = [];
  for (const { marks, means } of markedRuns(nodes, as)) {
    const look = JSON.stringify(inOrder(marks));
    const last = runs.at(-1);
    if (typeof means === 'string' && typeof last?.means === 'string' && last.look === look) {
      last.means += means;
    } else {
      runs.push({ look, means });
    }
  }
  return runs.map(({ look, means }) => [
    look,
    typeof means === 'string' ? meantValue('text', 'value', means, as) : means,
  ]);
}

/** The nodes in a node. */
const childrenOf = (node: Nodes): readonly Nodes[] => ('children' in node ? node.children : []);

/** Whether a node holds a line of text. */
const isLine = (node: Nodes): node is Paragraph | Heading | TableCell =>
  node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell';

/** What a node means, without how it was written. The tree has a link by a definition with its address. */
function meant(node: Nodes, as: Meaning): unknown {
  const own = Object.entries(node)
    .filter(([key, value]) => !WRITTEN.has(key) && value != null)
    .map(([key, value]): [string, unknown] => [key, meantValue(node.type, key, value, as)]);
  return [
    node.type,
    nameOf(node, as),
    inOrder(Object.fromEntries(own)),
    isLine(node) ? meantLine(node.children, as) : childrenOf(node).map((child) => meant(child, as)),
  ];
}

const hashOf = (data: unknown): string => sealOf(data).slice(0, HASH_DIGITS);

/** A part of a file: a block of it, or a line of a paragraph. */
export interface TextPart extends BlockPlace {
  /** The hash of what it means, or of that with plain punctuation where the compile writes no other. */
  hash: string;
  /** What a record keeps of it. */
  recorded: string;
  /** Whether it is a heading, which can start a page. */
  isHeading: boolean;
}

/** A version of a page, with its parts after the front matter, in order. */
export interface PageVersion {
  text: string;
  parts: TextPart[];
}

/** The lines of a paragraph, each by its place in the text. */
function linesOf(text: string, node: Paragraph, from: number): BlockPlace[] {
  const { start, end } = spanOf(node);
  let at = from + start;
  return text
    .slice(at, from + end)
    .split('\n')
    .map((line) => {
      const place = { start: at, end: at + line.length };
      at = place.end + 1;
      return place;
    });
}

/** The hash of some blocks as they are, and that of the same blocks with plain punctuation. */
interface Hashes {
  exact: string;
  plain: string;
}

/** What the footnotes among some blocks say. */
const notesIn = (blocks: readonly RootContent[], words: Meaning['words']) =>
  new Map(
    blocks.flatMap((node) =>
      node.type === 'footnoteDefinition'
        ? [[node.identifier, node.children.map((each) => meant(each, { notes: new Map(), words }))]]
        : [],
    ),
  );

/** Reads the hashes of blocks of a file, whose footnotes `all` its blocks have. */
function hashesBy(
  all: readonly RootContent[],
  isPlain: boolean,
): (blocks: readonly RootContent[]) => Hashes {
  const by = (words: Meaning['words']) => {
    const as = { words, notes: notesIn(all, words) };
    return (blocks: readonly RootContent[]) => hashOf(blocks.map((node) => meant(node, as)));
  };
  const exactly = by((text) => text);
  // A second hash takes as long again, and most files have plain punctuation alone.
  const plainly = isPlain ? undefined : by(plainWords);
  return (blocks) => {
    const exact = exactly(blocks);
    return { exact, plain: plainly?.(blocks) ?? exact };
  };
}

/** The hash of front matter, with no line end after it counted. Empty text is none. */
export const frontHash = (front: string): string =>
  front === '' ? NO_FRONT : hashOf(front.trimEnd());

/** A block of a file, or a line of a paragraph, with both of its hashes. */
interface HashedPart extends BlockPlace, Hashes {
  isHeading: boolean;
}

/** A block of a file, with each line of a paragraph of more lines than one. */
interface TextBlock {
  own: HashedPart;
  lines: HashedPart[];
}

/** The blocks of a file after its front matter. */
function textBlocks(file: string, text: string): TextBlock[] {
  const { end: from } = frontMatter(text);
  const { children } = fileTree(file, text.slice(from));
  const hashes = hashesBy(children, plainWords(text) === text);
  return children.map((node) => {
    const { start, end } = spanOf(node);
    const lines = node.type === 'paragraph' ? linesOf(text, node, from) : [];
    return {
      own: {
        start: from + start,
        end: from + end,
        ...hashes([node]),
        isHeading: node.type === 'heading',
      },
      lines: (lines.length < 2 ? [] : lines).map((place) => ({
        ...place,
        ...hashes(fileTree(file, text.slice(place.start, place.end)).children),
        isHeading: false,
      })),
    };
  });
}

/** Both hashes as a record has them: the second only where it is another. */
const recordedHash = ({ exact, plain }: Hashes): string =>
  exact === plain ? exact : `${exact}${PLAIN}${plain}`;

/** What a record keeps of a block. */
const recordedBlock = ({ own, lines }: TextBlock): string =>
  lines.length === 0
    ? recordedHash(own)
    : `${recordedHash(own)}${LINES}${lines.map(recordedHash).join(LINE)}`;

/**
 * What a record keeps of a file: the hash of its front matter, and then of each block. A paragraph of
 * more lines than one has the hash of each line too, since a compile can write each as a paragraph. A
 * text with curly quotes or the like has a second hash, for a compile that writes them plain.
 *
 * @param file - Its path, which says whether it is MDX.
 * @param text - Its text, as `readMarkdown` gives it.
 */
export function textRecord(file: string, text: string): string {
  const { end } = frontMatter(text);
  const hashes = textBlocks(file, text).map(recordedBlock);
  return [frontHash(text.slice(0, end)), ...hashes].join(SPACE);
}

/** The hashes of a file as a record has them. */
export interface RecordedParts {
  /** The hash of its front matter, or `NO_FRONT` where it has none. */
  front: string;
  parts: string[];
  /** What the record keeps of each part, by its hash. */
  recorded: ReadonlyMap<string, string>;
}

/** Both versions of a page and its record, in parts that compare with each other. */
export interface SharedParts {
  versions: Record<'project' | 'file', PageVersion>;
  was: RecordedParts | undefined;
}

/** Which of its hashes a part goes by. */
type HashKind = keyof Hashes;

/** A block of a version or of a record: its own part, and each line of a paragraph of more lines. */
interface SharedBlock<Part> {
  own: Part;
  lines: Part[];
}

/** The hash of a record that a comparison goes by. */
function recordedAs(kind: HashKind, recorded: string): string {
  const [exact, plain] = recorded.split(PLAIN);
  return kind === 'plain' ? (plain ?? exact!) : exact!;
}

/** A part of a record, with the hash that a comparison goes by. */
interface RecordedPart {
  hash: string;
  recorded: string;
}

/** The blocks of a record. */
const recordedBlocks = (kind: HashKind, recorded: readonly string[]): SharedBlock<RecordedPart>[] =>
  recorded.map((block) => {
    const [own, lines] = block.split(LINES);
    return {
      own: { hash: recordedAs(kind, own!), recorded: block },
      lines: (lines?.split(LINE) ?? []).map((line) => ({
        hash: recordedAs(kind, line),
        recorded: line,
      })),
    };
  });

/** The blocks of a version, each part with the hash that the comparison goes by. */
function versionBlocks(kind: HashKind, file: string, text: string): SharedBlock<TextPart>[] {
  const part = ({ start, end, isHeading, [kind]: hash }: HashedPart, recorded: string) => ({
    start,
    end,
    isHeading,
    hash,
    recorded,
  });
  return textBlocks(file, text).map((block) => ({
    own: part(block.own, recordedBlock(block)),
    lines: block.lines.map((line) => part(line, recordedHash(line))),
  }));
}

const ownHashes = (blocks: readonly SharedBlock<TextPart>[]) =>
  new Set(blocks.map(({ own }) => own.hash));

/** The parts of a version: each block that one of the others has too, and else each of its lines. */
const partsIn = (
  blocks: readonly SharedBlock<TextPart>[],
  others: ReadonlySet<string>,
): TextPart[] =>
  blocks.flatMap(({ own, lines }) => (lines.length === 0 || others.has(own.hash) ? [own] : lines));

/**
 * The parts of both versions of a page, and of its record. A compile can write each paragraph on its own
 * line, which Markdown reads as one paragraph. So a paragraph of more lines than one is one part only
 * where another version or the record has the same one, and else each of its lines is a part.
 *
 * @param file - The path of the file, which says whether it is MDX.
 * @param texts - The text of each version.
 * @param record - What `textRecord` gave for the file, where a record has it.
 * @param isPlain - Whether the compile writes plain punctuation alone. A file with curly quotes then has
 *   the same text as the compile.
 */
export function sharedParts(
  file: string,
  texts: Record<'project' | 'file', string>,
  record: string | undefined,
  isPlain: boolean,
): SharedParts {
  const kind = isPlain ? 'plain' : 'exact';
  const project = versionBlocks(kind, file, texts.project);
  const inFile = versionBlocks(kind, file, texts.file);
  const [front, ...recorded] = record?.split(SPACE) ?? [];
  const were = recordedBlocks(kind, recorded);
  const [ofProject, ofFile] = [ownHashes(project), ownHashes(inFile)];
  const ofRecord = new Set(were.map(({ own }) => own.hash));
  const was = were.flatMap(({ own, lines }) =>
    lines.length === 0 || ofProject.has(own.hash) || ofFile.has(own.hash) ? [own] : lines,
  );
  return {
    versions: {
      project: { text: texts.project, parts: partsIn(project, new Set([...ofFile, ...ofRecord])) },
      file: { text: texts.file, parts: partsIn(inFile, new Set([...ofProject, ...ofRecord])) },
    },
    was:
      front === undefined
        ? undefined
        : {
            front,
            parts: was.map(({ hash }) => hash),
            recorded: new Map(was.map(({ hash, recorded: kept }) => [hash, kept])),
          },
  };
}

/** What a record has of a place whose text of before nothing knows. It is no hash, so no text is like it. */
export const UNKNOWN_PART = '?';

/** The hashes of each block of a page and of each of its lines, as `sharedParts` gives them. */
export const partHashes = (file: string, text: string, isPlain: boolean): Set<string> =>
  new Set(
    versionBlocks(isPlain ? 'plain' : 'exact', file, text).flatMap(({ own, lines }) =>
      [own, ...lines].map(({ hash }) => hash),
    ),
  );

/** A record from what it keeps of the front matter and of each part. */
export const recordFrom = (front: string, parts: readonly string[]): string =>
  [front, ...parts].join(SPACE);

/** The front matter of a page. Empty where it has none. */
export const frontIn = (text: string): string => text.slice(0, frontMatter(text).end);
