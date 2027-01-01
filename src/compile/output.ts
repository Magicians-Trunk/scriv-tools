import type { EscapedMarks } from '../rtf/markdown-escapes.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { imageAddress } from '../document/compiled-images.ts';
import type { CompiledImage } from '../document/compiled-images.ts';
import type { LinkEdgeNode } from '../document/resolve-markup.ts';
import type {
  IncludedText,
  IncludeEdge,
  Look,
  Remark,
  RemarkWords,
  StruckEdge,
} from '../rtf/bound-marks.ts';
import type { Shaper } from '../rtf/shaper.ts';
import { shapedBy } from './shapers.ts';

/** Bold or italics that a layout or a style gives a piece of text. */
export type GivenMarks = Omit<Look, 'kind' | 'start' | 'end'>;

/**
 * A document's compiled text as a tree. The compile builds it paragraph by paragraph and writes it
 * out once at the end, so that it never takes anything it wrote back out of a string.
 */
export type OutputNode =
  /**
   * The document's own text. `written` when the compile wrote it there, as a link's address, and
   * `typed` gives the marks that the compile escapes in it. `image` is the image that the text
   * refers to, `imageFile` the one whose file it names, and `imageAddress` the one whose file it
   * gives the address of.
   */
  | {
      kind: 'text';
      text: string;
      written?: true;
      typed?: EscapedMarks;
      image?: CompiledImage;
      imageFile?: CompiledImage;
      imageAddress?: CompiledImage;
    }
  /** The place where the text of a line starts. It writes nothing. */
  | { kind: 'line-start'; text: '' }
  /**
   * What the format adds around the text: style prefixes and suffixes, list markers. A `look` is
   * the bold or italics of the text that it goes around. The compile escapes a `typed` one. The
   * `shapers` are the settings that wrote it, in a compile that keeps them.
   */
  | {
      kind: 'markup';
      text: string;
      look?: GivenMarks;
      typed?: true;
      shapers?: readonly Shaper[];
    }
  /**
   * A character style's range, written between its prefix and suffix only when it has text. With
   * `spaceAfter`, the whitespace at the end of its text goes after its suffix. A `look` is bold or
   * italics that a layout or a style gives, whose marks the compile writes once the text is final.
   * An `endLook` is that of its prefix and suffix, and `typedEnds` has the compile escape them. The
   * `shapers` are the settings that shaped it, in a compile that keeps them.
   */
  | {
      kind: 'run';
      open: string;
      close: string;
      children: OutputNode[];
      spaceAfter?: true;
      look?: GivenMarks;
      endLook?: GivenMarks;
      typedEnds?: true;
      shapers?: readonly Shaper[];
    }
  /**
   * A footnote, written as its marker: inline, or `linked` from a comment. The compile leaves out
   * a note with nothing to write.
   */
  | { kind: 'footnote'; children: OutputNode[]; linked?: true }
  /** A comment or an annotation that the compile keeps, with what the format writes around it. */
  | { kind: 'remark'; children: OutputNode[]; words?: RemarkWords; shapers?: readonly Shaper[] }
  /**
   * An image's reference with its caption, which `children` hold. `source` is the document's
   * paragraph that the caption is, when it has one of its own.
   */
  | { kind: 'caption'; image: CompiledImage; children: OutputNode[]; source: number | undefined }
  /** Placeholder text that describes another binder item, the target of the link it was. */
  | { kind: 'bound'; text: string; item: string }
  /** One end of an included text. It writes nothing. */
  | { kind: 'include-edge'; text: ''; of: IncludedText; edge: IncludeEdge['edge'] }
  /** One end of struck-through text. It writes nothing. */
  | { kind: 'struck-edge'; text: ''; edge: StruckEdge['edge'] }
  /** One end of a document link, which the compile writes once headings are final. */
  | LinkEdgeNode;

/** Text in a look, whose marks the compile writes once the text is final. */
function lookText(content: BoundText, look: GivenMarks): BoundText {
  const mark: Look = { kind: 'look', start: 0, end: content.text.length, ...look };
  return new BoundText(content.text, [...content.marks, mark]);
}

/** A comment or an annotation that the compile keeps, or the words of one. */
function remarkText(content: BoundText, words: RemarkWords | undefined): BoundText {
  const mark: Remark = {
    kind: 'remark',
    start: 0,
    end: content.text.length,
    ...(words ? { words } : {}),
  };
  return new BoundText(content.text, [...content.marks, mark]);
}

export const text = (value: string): OutputNode => ({ kind: 'text', text: value });
export const markup = (
  value: string,
  look?: GivenMarks,
  typed = false,
): Extract<OutputNode, { kind: 'markup' }> => ({
  kind: 'markup',
  text: value,
  ...(look ? { look } : {}),
  ...(typed ? { typed } : {}),
});

/** What a format writes around text, in the look of that text, if it has one. */
function writtenEnd(value: string, look: GivenMarks | undefined, typed = false): BoundText {
  const end = typed && value !== '' ? BoundText.typed(value) : BoundText.of(value);
  return look && value !== '' ? lookText(end, look) : end;
}

/** An end of a part of an included text, where the text is one that has its own placeholders. */
export const includeEnd = (of: IncludedText | undefined, edge: IncludeEdge['edge']): OutputNode[] =>
  of ? [{ kind: 'include-edge', text: '', of, edge }] : [];

/** Whether the nodes write nothing at all. */
export function isBlank(nodes: OutputNode[]): boolean {
  return nodes.every((node) => ('children' in node ? isBlank(node.children) : node.text === ''));
}

/** Whether a node is a place in the output, or what the compile writes around text. */
const isNoText = (
  node: OutputNode,
): node is Extract<
  OutputNode,
  { kind: 'markup' | 'line-start' | 'include-edge' | 'struck-edge' }
> =>
  node.kind === 'markup' ||
  node.kind === 'line-start' ||
  node.kind === 'include-edge' ||
  node.kind === 'struck-edge';

/** Whether a node holds any of the document's text. */
function nodeHasText(node: OutputNode) {
  if (node.kind === 'text' || node.kind === 'bound' || node.kind === 'edge') {
    return node.text !== '';
  }
  if (isNoText(node)) {
    return false;
  }
  if (node.kind === 'caption') {
    return true;
  }
  return node.kind === 'run' ? hasText(node.children) : !isBlank(node.children);
}

/** Whether the nodes hold any of the document's text, and a kept footnote counts as text. */
function hasText(nodes: OutputNode[]): boolean {
  return nodes.some(nodeHasText);
}

/** A footnote the compile keeps: inline or linked from a comment, its number, and its text. */
export interface Footnote {
  /** The note is a comment marked as a footnote, linked from the text. */
  linked: boolean;
  /** Its number among the notes of its kind, from 1. */
  number: number;
  /** The words of the note, in Markdown. */
  text: BoundText;
}

/** How many footnotes of each kind come before. */
export interface NoteCount {
  inline: number;
  linked: number;
}

/** No footnotes before. */
export const NO_NOTES: NoteCount = { inline: 0, linked: 0 };

/** The count of footnotes after `before` and then `notes`. */
export function countAfter(
  before: NoteCount,
  notes: readonly Pick<Footnote, 'linked'>[],
): NoteCount {
  const linked = notes.filter((note) => note.linked).length;
  return { inline: before.inline + notes.length - linked, linked: before.linked + linked };
}

/** What a footnote's label starts with, as Scrivener 3.5.2 writes it, by the kind of footnote. */
export const NOTE_LABELS = { inline: 'cf', linked: 'fn' } as const;

/**
 * A footnote's label, as Scrivener 3.5.2 writes it: `cf1` for an inline note and `fn1` for a
 * linked one, each kind numbered across the compile.
 */
const noteLabel = ({ linked, number }: Pick<Footnote, 'linked' | 'number'>) =>
  `${linked ? NOTE_LABELS.linked : NOTE_LABELS.inline}${number}`;

/** The reference to an image, with its caption between the first brackets. */
export const imageReference = (image: CompiledImage, caption: string | BoundText = ''): BoundText =>
  BoundText.join([
    '![',
    caption,
    '][',
    BoundText.marked(image.name, { kind: 'image', image, as: 'label' }),
    ']',
  ]);

/** The name of an image's file. */
const imageFileText = (image: CompiledImage): BoundText =>
  BoundText.marked(image.file, { kind: 'image', image, as: 'file' });

/** The address of an image's file. */
const imageAddressText = (image: CompiledImage): BoundText =>
  BoundText.marked(imageAddress(image), { kind: 'image', image, as: 'address' });

/** An image in its place, with the name of its file as its text. */
export const imageInPlace = (image: CompiledImage): BoundText =>
  BoundText.join(['![', imageFileText(image), '](', imageAddressText(image), ')']);

/** A footnote's marker in the text, such as `[^cf1]`. */
export const noteMarker = (note: Pick<Footnote, 'linked' | 'number'>): string =>
  `[^${noteLabel(note)}]`;

/**
 * Writes the nodes out, and each footnote kept, in order. A note's marker numbers it after the
 * notes of its kind in the compile's `notesBefore`. A note inside a note gets its number before
 * that note.
 */
export function serialize(
  nodes: OutputNode[],
  notesBefore: NoteCount,
  sourced: (content: BoundText, source: number | undefined) => BoundText,
): { text: BoundText; notes: Footnote[] } {
  const notes: Footnote[] = [];
  const write = (written: OutputNode[]): BoundText =>
    BoundText.join(
      written.map((node) => {
        if (node.kind === 'text') {
          if (node.typed) {
            return BoundText.own(BoundText.typed(node.text, node.typed));
          }
          if (node.image !== undefined) {
            return imageReference(node.image);
          }
          if (node.imageFile !== undefined) {
            return imageFileText(node.imageFile);
          }
          if (node.imageAddress !== undefined) {
            return imageAddressText(node.imageAddress);
          }
          return node.written ? node.text : BoundText.own(node.text);
        }
        if (node.kind === 'line-start') {
          return BoundText.lineStart();
        }
        if (node.kind === 'markup') {
          return shapedBy(writtenEnd(node.text, node.look, node.typed), node.shapers);
        }
        if (node.kind === 'bound') {
          return BoundText.bound(node.text, node.item);
        }
        if (node.kind === 'include-edge') {
          const { of, edge } = node;
          return new BoundText('', [{ kind: 'include', start: 0, end: 0, of, edge }]);
        }
        if (node.kind === 'struck-edge') {
          return new BoundText('', [{ kind: 'struck', start: 0, end: 0, edge: node.edge }]);
        }
        if (node.kind === 'edge') {
          return BoundText.linkEdge(node.text, node.link, node.edge, node.plain);
        }
        if (node.kind === 'run') {
          if (!hasText(node.children)) {
            return write(node.children);
          }
          const { inside, after } = node.spaceAfter
            ? endSpace(node.children)
            : { inside: node.children, after: [] };
          const content = node.look ? lookText(write(inside), node.look) : write(inside);
          const run = BoundText.join([
            writtenEnd(
              node.open,
              node.endLook && { ...node.endLook, side: 'open' },
              node.typedEnds,
            ),
            content,
            writtenEnd(
              node.close,
              node.endLook && { ...node.endLook, side: 'close' },
              node.typedEnds,
            ),
            write(after),
          ]);
          return shapedBy(run, node.shapers);
        }
        if (node.kind === 'caption') {
          const caption = sourced(write(node.children), node.source);
          return imageReference(node.image, caption);
        }
        const inner = write(node.children);
        if (node.kind === 'remark') {
          return shapedBy(remarkText(inner, node.words), node.shapers);
        }
        if (isBlank(node.children)) {
          return '';
        }
        const linked = node.linked === true;
        const count = countAfter(notesBefore, notes);
        const note = { linked, number: (linked ? count.linked : count.inline) + 1, text: inner };
        notes.push(note);
        return BoundText.noteMarker(noteMarker(note));
      }),
    );
  return { text: write(nodes), notes };
}

/**
 * Whitespace at either end of text, and the text between. All whitespace is all `lead`. It is the
 * one rule for whitespace that goes outside markup: bold and italic markers, and a code span's
 * backticks.
 */
export function ends(segment: string): { lead: string; core: string; trail: string } {
  const start = segment.length - segment.trimStart().length;
  const core = segment.trim();
  return { lead: segment.slice(0, start), core, trail: segment.slice(start + core.length) };
}

/**
 * A run's nodes, without the whitespace at the end of its last text, and that whitespace. A run
 * with text ends in text, or in a node that holds it, which keeps its whitespace.
 */
function endSpace(nodes: OutputNode[]): { inside: OutputNode[]; after: OutputNode[] } {
  const last = nodes.at(-1)!;
  if (last.kind === 'remark' || (last.kind === 'run' && last.spaceAfter)) {
    const { inside, after } = endSpace(last.children);
    return { inside: [...nodes.slice(0, -1), { ...last, children: inside }], after };
  }
  if (last.kind !== 'text') {
    return { inside: nodes, after: [] };
  }
  const { lead, core, trail } = ends(last.text);
  const inside = [...nodes.slice(0, -1), { ...last, text: lead + core }];
  return { inside, after: [{ ...last, text: trail }] };
}

/** The nodes without `target`, wherever it sits in the tree. */
export function without(nodes: OutputNode[], target: OutputNode): OutputNode[] {
  return nodes
    .filter((node) => node !== target)
    .map((node) =>
      node.kind === 'run' || node.kind === 'footnote'
        ? { ...node, children: without(node.children, target) }
        : node,
    );
}

/** Puts `node` just after `target`, wherever it sits in the tree. False when it is not there. */
export function insertAfter(nodes: OutputNode[], target: OutputNode, node: OutputNode): boolean {
  const index = nodes.indexOf(target);
  if (index !== -1) {
    nodes.splice(index + 1, 0, node);
    return true;
  }
  return nodes.some(
    (each) =>
      (each.kind === 'run' || each.kind === 'footnote') && insertAfter(each.children, target, node),
  );
}

/**
 * Sets the first `count` words of the text in capitals, in text nodes and style runs only, so
 * format markup and footnotes keep their case. Returns how many words are still to go.
 */
export function uppercaseWords(nodes: OutputNode[], count: number): number {
  let left = count;
  for (const node of nodes) {
    if (left <= 0) {
      break;
    }
    if (node.kind === 'text') {
      node.text = node.text.replace(/\S+/g, (word) => {
        if (left === 0) {
          return word;
        }
        left -= 1;
        return word.toUpperCase();
      });
    } else if (node.kind === 'run' || node.kind === 'remark') {
      left = uppercaseWords(node.children, left);
    }
  }
  return left;
}
