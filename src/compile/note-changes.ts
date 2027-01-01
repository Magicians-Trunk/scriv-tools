/**
 * The changes to the definitions of a file's footnotes. A definition is no text of the place that
 * it stands at: its footnote is where its marker is. So definitions pair by their labels, in any
 * order, and one that came belongs to the text that its marker came in.
 */
import type { RootContent } from 'mdast';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { blockPlace, ownerOf } from './compiled-changes.ts';
import type { BlockPlace, CompiledChange, CompiledPart } from './compiled-changes.ts';
import type { FileBlocks } from './compiled-joins.ts';
import { partAt } from './compiled-parts.ts';

/** A definition, and where it is. */
interface Definition extends BlockPlace {
  /** The footnote's marker, such as `[^cf1]`. */
  marker: string;
}

/** The definitions of a file's footnotes. */
export interface Definitions {
  /** Those that the compile wrote. */
  was: Definition[];
  /** Those that the file holds now. */
  now: Definition[];
  /** Those of `now` that the compile wrote too. */
  held: Definition[];
}

/** The definition that a block is, or none for any other block. */
function definitionOf(node: RootContent): Definition[] {
  return node.type === 'footnoteDefinition'
    ? [{ ...blockPlace(node), marker: `[^${node.label!}]` }]
    : [];
}

/**
 * A file's blocks without the definitions of its footnotes, and the definitions. One that an
 * item's own text holds as typed stays a block.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param blocks - The blocks of the compiled text, and of the changed file.
 */
export function withoutNotes(
  compiled: BoundText,
  { was, now, filled }: FileBlocks,
): FileBlocks & { notes: Definitions } {
  const made = new Set(compiled.marks.filter(ofKind('definition')).map(({ marker }) => marker));
  const old = was.flatMap(definitionOf);
  const typed = new Set(old.filter(({ marker }) => !made.has(marker)).map(({ marker }) => marker));
  const isNote = (node: RootContent) => definitionOf(node).some(({ marker }) => !typed.has(marker));
  const found = now.filter(isNote).flatMap(definitionOf);
  return {
    was: was.filter((node) => !isNote(node)),
    now: now.filter((node) => !isNote(node)),
    filled,
    notes: {
      was: old.filter(({ marker }) => made.has(marker)),
      now: found,
      held: found.filter(({ marker }) => made.has(marker)),
    },
  };
}

/** What a definition that came belongs to: the item whose changed text holds its marker. */
function partOfNew(
  marker: string,
  markdown: string,
  changes: readonly CompiledChange[],
): CompiledPart {
  const holder = changes.find(
    ({ now }) => now !== undefined && markdown.slice(now.start, now.end).includes(marker),
  );
  if (holder === undefined) {
    return { kind: 'layout', from: 'after-footnotes' };
  }
  const item = ownerOf(holder.part);
  if (item === undefined) {
    return holder.part;
  }
  return holder.part.kind === 'text'
    ? { kind: 'footnote', item, marker }
    : { kind: 'layout', item, from: 'footnote' };
}

/** Where a definition is. */
const placeIn = ({ start, end }: Definition): BlockPlace => ({ start, end });

/** A definition as a text holds it. */
const says = (text: string, { start, end }: Definition) => text.slice(start, end);

/**
 * The changes to the definitions of a file's footnotes.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param markdown - The compiled file, as it is now.
 * @param notes - The definitions, as `withoutNotes` gives them.
 * @param changes - The file's other changes.
 * @returns A change for each definition that changed, went or came.
 */
export function noteChanges(
  compiled: BoundText,
  markdown: string,
  { was, now }: Definitions,
  changes: readonly CompiledChange[],
): CompiledChange[] {
  const nowBy = new Map(now.toReversed().map((each) => [each.marker, each]));
  const old = was.flatMap((each): CompiledChange[] => {
    const held = nowBy.get(each.marker);
    if (held !== undefined && says(markdown, held) === says(compiled.text, each)) {
      return [];
    }
    const part = partAt(compiled, each);
    return [{ part, was: placeIn(each), ...(held && { now: placeIn(held) }) }];
  });
  const known = new Set(was.map(({ marker }) => marker));
  const came = now
    .filter(({ marker }) => !known.has(marker))
    .map((each) => ({
      part: partOfNew(each.marker, markdown, changes),
      now: placeIn(each),
      at: compiled.text.length,
    }));
  return [...old, ...came];
}
