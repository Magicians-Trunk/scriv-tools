/** Whether a block of a file has a place in a project, as an import reads it. */
import type { RootContent } from 'mdast';
import { withoutMarks } from './character-runs.ts';
import type { FileReading } from './classify-constructs.ts';
import { characterConstructs, lineOf, lineStart } from './inline-constructs.ts';
import { tagStyleOf } from './inline-tags.ts';
import { tagPlaces } from './tag-places.ts';
import { markdownTree } from './markdown-tree.ts';
import type { Notes } from './markdown-tree.ts';
import { isPlaced } from './placed-blocks.ts';
import { spanOf } from './typed-places.ts';

/** Whether a paragraph or heading has a place once its character styles' text, such as HTML, is cut. */
function placedWithoutMarks(read: FileReading, node: RootContent, notes: Notes): boolean {
  if (node.type !== 'paragraph' && node.type !== 'heading') {
    return false;
  }
  const marks = characterConstructs(read, node).map(({ construct }) => construct);
  const { body, runs } = withoutMarks(lineOf(read, node), lineStart(read, node), marks);
  const begun = runs.map(({ start }) => start);
  return (
    marks.length > 0 &&
    markdownTree(body, false, begun).children.every((child) => isPlaced(child, notes))
  );
}

/**
 * Whether the part of a block that is an item's own text has a place without the text that a layout
 * writes after it on its last line. Such a part can be a block of another kind.
 */
function ownTextHasPlace(read: FileReading, node: RootContent, notes: Notes): boolean {
  const { start, end } = spanOf(node);
  const own = read.textAt(start);
  return (
    own.end <= start ||
    own.end >= end ||
    markdownTree(read.body.slice(start, own.end)).children.every((child) => isPlaced(child, notes))
  );
}

/** The places in the body of the tags of a block that come in as raw markup on their own. */
const rawTags = ({ body, reading }: FileReading, node: RootContent) =>
  tagStyleOf(reading.model.format) === undefined ? [] : tagPlaces(body, [node]);

/** Whether a top-level block has a place in a project, and so has the own text of its item in it. */
export const hasOwnPlace = (read: FileReading, node: RootContent, notes: Notes): boolean =>
  (isPlaced(node, notes, rawTags(read, node)) || placedWithoutMarks(read, node, notes)) &&
  ownTextHasPlace(read, node, notes);
