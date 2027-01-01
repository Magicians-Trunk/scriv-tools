/**
 * The annotations, comments and preserved text that a compile keeps, read back from a compiled file. The compile
 * writes each as text in the paragraph, and the item holds it as a note, or as a comment that words
 * link to. So the read takes that text for what the item holds, and never as words of the paragraph.
 */
import { commentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { commentTemplateText } from '../document/comment-template.ts';
import { annotationEnds, isAlone } from '../document/kept-annotation.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { placeholdersIn } from '../markdown/filled-text.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { NOTE_PLACE } from './captions-back.ts';
import type { ReadText } from './captions-back.ts';
import { readByLine } from './unconverted-back.ts';

/** The text that a compile wrote for a note, and what the read takes in its place. */
interface WrittenNote {
  written: string;
  place: string;
  /** Why a change stays out where the text that the compile wrote can't be told. */
  unclear: string;
}

/** Why a change beside an annotation or a comment stays out. */
const NOTE_UNCLEAR =
  'The change is beside an annotation or a comment that the compile keeps, and its text in the file is not the one that the compile wrote.';

/** Why a change beside preserved text stays out, with what to do. */
const PRESERVED_UNCLEAR =
  "The change is in or beside text in Preserve Formatting, and where that text stands in the file can't be told. To bring the change in, make it in the project.";

/** What a compile writes for a comment that words link to: its text, or with the words. */
function writtenComment(
  { target, content }: Extract<MarkupNode, { kind: 'link' }>,
  comments: DocumentText['comments'],
  { commentFormat }: Pick<ScrivenerModel['format'], 'commentFormat'>,
): WrittenNote[] {
  const linked =
    target.kind === 'comment' ? comments.find(({ id }) => id === target.id) : undefined;
  if (!linked || linked.footnote) {
    return [];
  }
  const words = markupText(content);
  const parts = commentFormat.map(
    (part) => commentTemplateText(part, { id: linked.id, text: commentText(linked) }) ?? words,
  );
  const [first, ...after] = parts;
  return first === words
    ? [{ written: after.join(''), place: '', unclear: NOTE_UNCLEAR }]
    : [{ written: parts.join(''), place: words, unclear: NOTE_UNCLEAR }];
}

/**
 * What a compile that keeps comments writes right before and right after the words of one, or nothing
 * where a placeholder in it takes its value from the whole compile.
 */
export function writtenAround(
  comment: DocumentText['comments'][number],
  { commentFormat }: Pick<ScrivenerModel['format'], 'commentFormat'>,
): { before: string; after: string } | undefined {
  const parts = commentFormat.map((part) =>
    commentTemplateText(part, { id: comment.id, text: commentText(comment) }),
  );
  const at = parts.indexOf(undefined);
  const [before, after] = [parts.slice(0, at), parts.slice(at + 1)].map((each) => each.join(''));
  return placeholdersIn(`${before}${after}`).length > 0
    ? undefined
    : { before: before!, after: after! };
}

/** What a compile writes for the annotations, comments and preserved text of a paragraph, in order. */
function notesOf(
  content: readonly MarkupNode[],
  isInline: boolean,
  comments: DocumentText['comments'],
  { format, settings }: Pick<ScrivenerModel, 'format' | 'settings'>,
): WrittenNote[] {
  const { removeAnnotations, removeComments } = settings.text;
  return content.flatMap((node): WrittenNote[] => {
    if (node.kind === 'annotation' && !removeAnnotations) {
      const isBlock = !isInline && isAlone(content);
      const { before, after } = annotationEnds(node, format, isBlock);
      const written = `${before}${markupText(node.content)}${after}`;
      return [
        {
          written: isBlock ? written.trim() : written,
          place: NOTE_PLACE,
          unclear: NOTE_UNCLEAR,
        },
      ];
    }
    if (node.kind === 'preserved') {
      const written = markupText(node.content);
      return [{ written, place: NOTE_PLACE, unclear: PRESERVED_UNCLEAR }];
    }
    return node.kind === 'link' && !removeComments ? writtenComment(node, comments, format) : [];
  });
}

/** Whether a node is one paragraph's part of an annotation that runs across paragraphs. */
const isPart = (node: MarkupNode): boolean =>
  node.kind === 'annotation' && !(node.open && node.close);

/** Whether a paragraph is an item of a list, or in a table. */
const isInline = ({ cell, list }: WrittenParagraph): boolean =>
  cell !== undefined || list !== undefined;

/**
 * Paragraphs that were read line by line, with those whose lines are side by side in the text as one
 * paragraph of several lines, as the read of a whole text gives them.
 */
function joinedLines(read: readonly WrittenParagraph[]): WrittenParagraph[] {
  const joined: WrittenParagraph[] = [];
  for (const paragraph of read) {
    const before = joined.at(-1);
    const isAfter = before !== undefined && before.text.length > 0 && paragraph.text.length > 0;
    if (isAfter && before.style === paragraph.style) {
      const pieces = [...before.text, { text: '\n' }, ...paragraph.text];
      joined.splice(-1, 1, { ...before, text: pieces });
    } else {
      joined.push(paragraph);
    }
  }
  return joined;
}

/** How many times a text holds another. */
const countIn = (text: string, part: string): number => text.split(part).length - 1;

/** Compiled text with each note's text as the read takes it. */
function withoutNotes(text: string, notes: readonly WrittenNote[]): string {
  const read: string[] = [];
  let from = 0;
  for (const { written, place, unclear } of notes) {
    const at = text.indexOf(written, from);
    const same = notes.filter((note) => note.written === written).length;
    if (at < 0 || countIn(text, written) !== same) {
      throw new EditError(unclear);
    }
    read.push(text.slice(from, at), place);
    from = at + written.length;
  }
  return [...read, text.slice(from)].join('');
}

/**
 * A read of compiled text that takes the text of each kept annotation and comment as the one that
 * the item holds there.
 *
 * @param asRead - Reads compiled text as paragraphs.
 * @param model - The project as git committed it.
 * @param document - The item's text as git committed it.
 * @param paragraphOf - The place in the document of each paragraph that the item shows.
 * @returns The read.
 * @throws {@link EditError} From the read, when the text of an annotation or a comment changed, or
 *   when other text of the stretch says the same.
 */
export const keptNotesRead =
  (
    asRead: ReadText,
    model: Pick<ScrivenerModel, 'format' | 'settings'>,
    { paragraphs, comments }: DocumentText,
    paragraphOf: ReadonlyMap<WrittenParagraph, number>,
  ): ReadText =>
  (text, held) => {
    if (text.trim() === '') {
      return asRead(text, held);
    }
    const contents = held.map((paragraph) => paragraphs[paragraphOf.get(paragraph)!]!.content);
    const notes = held.flatMap((paragraph, at) =>
      notesOf(contents[at]!, isInline(paragraph), comments, model),
    );
    const words = withoutNotes(text, notes);
    // Lines side by side read as one paragraph, which gives each part of a note no place.
    return contents.flat().some(isPart) && !held.some(isInline)
      ? joinedLines(readByLine(words, held, asRead))
      : asRead(words, held);
  };
