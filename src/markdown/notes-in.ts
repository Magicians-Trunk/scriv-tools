/** The text of the footnotes that a Markdown defines. */
import type { BlockContent, DefinitionContent, FootnoteDefinition, RootContent } from 'mdast';
import { linkTarget } from '../rtf/link-target.ts';
import type { TextLink } from '../rtf/text-links.ts';
import { MarkdownError, orStop, readAtoms } from './markdown-tree.ts';
import type { Notes, NoteText } from './markdown-tree.ts';
import { UNSTYLED } from './styled-text.ts';

/** The text of a paragraph in a footnote. */
function footnoteAtoms(child: BlockContent | DefinitionContent) {
  if (child.type === 'paragraph') {
    return readAtoms(child.children, new Map(), UNSTYLED);
  }
  throw new MarkdownError(`A ${child.type} in a footnote has no place in a project.`);
}

/**
 * A footnote's text, its paragraphs one after another, with the links in it. An address on its own
 * is its words, and no link.
 */
export function noteText({ children }: FootnoteDefinition): NoteText {
  let value = '';
  const found: (TextLink & { address: string })[] = [];
  for (const { value: words, link: address } of children.flatMap(footnoteAtoms)) {
    const start = value.length;
    value += words;
    const last = found.at(-1);
    if (address !== undefined && last?.end === start && last.address === address) {
      last.end = value.length;
    } else if (address !== undefined) {
      found.push({ start, end: value.length, link: linkTarget(address), address });
    }
  }
  const links = found.flatMap(({ address, ...link }) =>
    value.slice(link.start, link.end) === address ? [] : [link],
  );
  return { value, ...(links.length === 0 ? {} : { links }) };
}

/** The text of each footnote a Markdown's top-level nodes define, or what stops it. */
export function notesIn(children: RootContent[]): Notes {
  const notes: Notes = new Map();
  for (const node of children) {
    if (node.type === 'footnoteDefinition') {
      orStop(
        () => notes.set(node.identifier, noteText(node)),
        (message) => notes.set(node.identifier, new MarkdownError(message)),
      );
    }
  }
  return notes;
}
