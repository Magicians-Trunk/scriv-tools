/**
 * The footnotes that end a file. The compile writes the footnotes of every item there, so they
 * belong to the text that refers to them, and not to the section that they stand after.
 */
import type { RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { ClassifiedConstruct } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';

/** A file's text and its top-level nodes, without the footnotes that end it. */
export interface WithoutNotes {
  text: string;
  nodes: readonly RootContent[];
  /** The place of the footnotes, up to the end of the file. */
  notes: BlockPlace;
}

/**
 * A file without the footnotes that end it, or none where it ends in no footnote, or holds
 * nothing else.
 *
 * @param text - The file's text.
 * @param nodes - The top-level nodes of its Markdown.
 * @param from - Where its Markdown starts, after its front matter.
 */
export function withoutEndNotes(
  text: string,
  nodes: readonly RootContent[],
  from: number,
): WithoutNotes | undefined {
  const own = nodes.slice(0, nodes.findLastIndex(({ type }) => type !== 'footnoteDefinition') + 1);
  const first = nodes[own.length];
  if (own.length === 0 || first === undefined) {
    return undefined;
  }
  const notes = { start: from + first.position!.start.offset!, end: text.length };
  return {
    text: text.slice(0, from + own.at(-1)!.position!.end.offset!) + '\n',
    nodes: own,
    notes,
  };
}

/**
 * Whether a layout writes text after the last section of a file, right above the footnotes that end it.
 * The compile writes the footnotes last, and a project holds each of these with its text.
 *
 * @param sections - The sections of the file without those footnotes.
 * @param constructs - The constructs of the whole file.
 * @param notes - The place of the footnotes.
 */
export function standsAboveNotes(
  file: string,
  sections: readonly Pick<ClassifiedSection, 'place' | 'text'>[],
  constructs: readonly ClassifiedConstruct[],
  notes: BlockPlace,
): boolean {
  const { place, text } = sections.at(-1)!;
  return (
    text !== undefined &&
    file.slice(text.end, place.end).trim() !== '' &&
    constructs.every((each) => each.place.start < notes.start)
  );
}

/** Whether a construct is a footnote that only raw markup can hold, with no style there for it. */
export const isNoteWithNoPlace = ({ kind, style }: ClassifiedConstruct): boolean =>
  kind === 'footnoteDefinition' && !('style' in style);

/** Why each footnote that no item can hold keeps its file out: no style is there to hold it. */
export const notesWithNoPlace = (
  text: string,
  constructs: readonly ClassifiedConstruct[],
): string[] =>
  constructs
    .filter(isNoteWithNoPlace)
    .map(
      ({ place }) =>
        `The footnote "${text.slice(place.start, place.end).trimEnd()}" can't come in. A project holds a footnote of plain text, in the text that refers to it, and the format has no raw markup style to keep another one as it stands.`,
    );
