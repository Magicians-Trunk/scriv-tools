/** The words of a block of Markdown: as a person reads them, and as the compile writes them. */
import { SMART_PUNCTUATION } from '../compile/compile-format.ts';
import { replacementsOf } from '../compile/text-steps.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { blocksByNode } from './classified-blocks.ts';
import type { CompileWriting } from './compile-writing.ts';
import { classifyFile } from './classify-folder.ts';
import type { FolderReading } from './classify-folder.ts';
import { markdownTree } from './markdown-tree.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import type { WrapReading } from './soft-wraps.ts';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import { ESCAPED, REFERENCE } from './meaning-kept.ts';
import type { Nodes, RootContent } from 'mdast';
import { plainText } from './typed-phrasing.ts';

/** What the comparison reads, the same for each file. */
export interface HeldReading {
  reading: FolderReading;
  writing: CompileWriting;
}

/** The compile's own changes to a text: its replacements, and smart punctuation made plain. */
export function compiledWords({ chain, model, replace }: FolderReading, words: string): string {
  let text = BoundText.of(words);
  for (const step of chain) {
    if (step === 'project-replacements' || step === 'format-replacements') {
      text = replace(text, replacementsOf(step, model));
    } else if (step === 'punctuation' && model.format.removeSmartPunctuation) {
      for (const [from, to] of SMART_PUNCTUATION) {
        text = text.replace(from, () => to);
      }
    }
  }
  return text.text;
}

/**
 * A block's atoms as they read. Where the text keeps its escapes, they go, since the uncompile leaves
 * one out where the text reads the same without it. A character reference reads as its character, as
 * the uncompile takes it in. Code and raw markup stay as they are.
 */
export function readAtoms({ atoms, shape, style }: TextBlock, reading: FolderReading): Atom[] {
  const { escapes, writing } = reading;
  if (shape.kind === 'code' || writing.keepsAsTyped(style)) {
    return atoms;
  }
  const read = (value: string) =>
    withoutReferences(escapes ? value : value.replaceAll(ESCAPED, '$1'));
  return atoms.map((atom) =>
    atom.code || writing.keepsAsTyped(atom.style) ? atom : { ...atom, value: read(atom.value) },
  );
}

/** A character that means something in Markdown where it stands in text, and a space of any kind. */
const MARKS = /[\s<>\\`*_[\]#|~!]/;

/**
 * Text with each character reference as its character, as the uncompile takes text in. One stays
 * where its character would mean something else in Markdown.
 */
export const withoutReferences = (text: string): string =>
  text.replaceAll(new RegExp(REFERENCE, 'gi'), (reference, at: number) => {
    const value = plainText(markdownTree(reference));
    const isMarkup = MARKS.test(value) || REFERENCE.test(value + text.slice(at + reference.length));
    return isMarkup ? reference : value;
  });

/** The empty lines around raw markup, which are part of its paragraph, and no change to it. */
export const EMPTY_AROUND = /^\n+|\n+$/g;

/** The empty lines that a text starts with. */
const EMPTY_FIRST = /^(?:[ \t]*\n)+/;

/**
 * The text of a block without the white space around it. The spaces that indent code or HTML stay,
 * since the lines of a fence read by the spaces before its first.
 */
export const withoutEmpty = (text: string, type: RootContent['type']): string =>
  type === 'code' || type === 'html' ? text.trimEnd().replace(EMPTY_FIRST, '') : text.trim();

/** The spaces at the start of a line of a paragraph, which mean nothing. */
const LINE_START = /^[ \t]+/gm;

/** A list's mark with more spaces after it than one, which mean nothing where they are a few. */
const LIST_MARK = /^([ \t]*(?:[*+-]|\d+[.)])) {2,4}(?=\S)/gm;

/** Text of a block without what Markdown reads the same: the spaces that mean nothing. */
export function evenText(type: RootContent['type'], text: string): string {
  switch (type) {
    case 'paragraph':
      return text.replaceAll(LINE_START, '');
    case 'list':
      return text.replaceAll(LIST_MARK, '$1 ');
    default:
      return text;
  }
}

/** The nodes whose text Markdown reads no character reference in, or that hold markup of HTML. */
const LITERAL: ReadonlySet<Nodes['type']> = new Set(['code', 'inlineCode', 'html']);

/** Whether a node holds code or HTML. */
export const holdsLiteral = (node: Nodes): boolean =>
  LITERAL.has(node.type) || ('children' in node && node.children.some(holdsLiteral));

/** Whether a node holds HTML that goes over the end of a line, where the spaces of a line are its own. */
export const holdsLongHtml = (node: Nodes): boolean =>
  node.type === 'html'
    ? node.value.includes('\n')
    : 'children' in node && node.children.some(holdsLongHtml);

/** Whether the compile writes marks for bold or italic text, by the style that the look means. */
export const writesLook = (
  { marked, model }: Pick<FolderReading, 'marked' | 'model'>,
  role: string | undefined,
): boolean =>
  // With no style for it, the compile writes a look as marks only where it converts rich text.
  role === undefined ? model.settings.text.richText !== undefined : marked.has(role);

/** An atom without the styles that the format writes no marks for. */
function markedAtom(atom: Atom, reading: FolderReading): Atom {
  const { marked, roles, model, writing } = reading;
  const { style: held, code, bold: isBold, italic: isItalic, gap, ...rest } = atom;
  // The style of bold with italics means the two looks.
  const isBoth = held !== undefined && held === roles.looks?.boldItalic;
  const style = isBoth ? undefined : held;
  const bold = isBoth || isBold;
  const italic = isBoth || isItalic;
  return {
    ...rest,
    // Only marks that go around the whole of a look say that it goes on across white space.
    ...(gap && model.format.markdown?.looksAroundCode ? { gap } : {}),
    // A tag's style writes no marks, and says that its text is markup.
    ...(style !== undefined && (marked.has(style) || writing.keepsAsTyped(style)) ? { style } : {}),
    ...(code && marked.has(roles.codeSpan) ? { code } : {}),
    ...(bold && writesLook(reading, roles.strong) ? { bold: true } : {}),
    ...(italic && writesLook(reading, roles.emphasis) ? { italic: true } : {}),
  };
}

/** A block's atoms, each run of text with one look as one, with the compile's `changes` made. */
export function compiledAtoms(
  atoms: readonly Atom[],
  reading: FolderReading,
  changes: (words: string) => string,
): Atom[] {
  const joined: Atom[] = [];
  for (const atom of atoms) {
    const { value, ...look } = markedAtom(atom, reading);
    const last = joined.at(-1);
    const { value: _, ...lastLook } = last ?? { value: '' };
    if (last && JSON.stringify(look) === JSON.stringify(lastLook)) {
      last.value += value;
    } else {
      joined.push({ value, ...look });
    }
  }
  return joined.map((atom) => ({ ...atom, value: changes(atom.value) }));
}

/** The text of a block's paragraph alone. */
export const plainOf = ({ atoms }: TextBlock) => atoms.map(({ value }) => value).join('');

/** How each column of a table lines up. A column with no alignment of its own starts at the left. */
export const alignmentsOf = (node: RootContent): string[] =>
  node.type === 'table' ? node.align!.map((side) => side ?? 'left') : [];

/** The paragraphs that a part of a file comes in as, read alone. */
export function readAlone(
  { reading, writing }: HeldReading,
  file: string,
  part: string,
): TextBlock[] {
  const classified = classifyFile(reading, file, part, { notesAnywhere: true });
  const { blocks } = blocksByNode(part, classified, { start: 0, end: part.length }, writing);
  return blocks.flat().filter((block) => block.kind === 'text');
}

/** What the soft wraps of a file read of it, from the end of its front matter. */
export function wrapReading(
  text: string,
  from: number,
  constructs: readonly ClassifiedConstruct[],
  writing: CompileWriting,
): WrapReading {
  const byStart = new Map(constructs.map((each) => [each.place.start, each]));
  return { body: text.slice(from), from, constructAt: (place) => byStart.get(place), writing };
}
