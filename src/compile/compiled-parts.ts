/** What a place in the compiled text belongs to, as the marks of the compile that wrote it say. */
import type { MarkOf } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { BlockPlace, CompiledPart } from './compiled-changes.ts';

/** What a block after the metadata block belongs to. */
export type BlockPart = Exclude<CompiledPart, { kind: 'metadata' }>;

/** The paragraph of an item's text that holds a footnote's marker, if one does. */
export function noteSource(compiled: BoundText, marker: string): MarkOf<'source'> | undefined {
  const note = marksOf(compiled).notes.get(marker);
  return (
    note &&
    marksOf(compiled)
      .of('source')
      .touching(note)
      .find((mark) => mark.start <= note.start && note.end <= mark.end)
  );
}

/**
 * What a place in the compiled text belongs to: the title whose mark it touches, else the item
 * whose paragraph it touches, else the item whose synopsis or notes it touches, else the footnote
 * whose definition it touches, else the layout, in the section that holds it if one does. A
 * subtitle is the layout's.
 */
export function partAt(compiled: BoundText, place: BlockPlace): BlockPart {
  const marks = marksOf(compiled);
  const title = marks.titles.touching(place)[0];
  if (title) {
    return { kind: 'title', item: title.heading, exact: title.letters === undefined };
  }
  const paragraph = marks.of('source').touching(place)[0];
  if (paragraph) {
    return { kind: 'text', item: paragraph.item };
  }
  const field = marks.of('field').touching(place)[0];
  if (field) {
    return { kind: field.field, item: field.item };
  }
  const section = marks.of('section').touching(place)[0];
  const definition = marks.of('definition').touching(place)[0];
  if (definition) {
    const { from, marker } = definition;
    const item = (from ?? noteSource(compiled, marker))?.item;
    return item === undefined
      ? { kind: 'layout', item: section!.item, from: 'footnote' }
      : { kind: 'footnote', item, marker };
  }
  const written = marks.of('format').touching(place)[0];
  if (written && !section) {
    return { kind: 'layout', from: written.from };
  }
  if (!section) {
    return { kind: 'layout' };
  }
  const subtitle = marks.of('subtitle').touching(place).length > 0;
  return subtitle
    ? { kind: 'layout', item: section.item, subtitle }
    : { kind: 'layout', item: section.item };
}
